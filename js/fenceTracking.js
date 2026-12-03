/* Rotating NPC tracking. All mutations use one per-server transaction; marker
   autosaves never write this document. Search resets are explicit, never timed. */
const FENCE_SCHEDULE = Object.freeze({ weekday: 5, hour: 8, minute: 0 });
const FENCE_LABELS = { current: "Current Location", known: "Known Location", searched: "Not Found", unconfirmed: "Unconfirmed Location" };
const FENCE_CACHE_KEY = "explorer-fence-tracking";
let fenceTracking = null;
let fenceTrackingReady = false;
let fenceTrackingMessage = "Loading Fence tracking…";
let fenceTrackingBusy = false;
let fenceStateFilter = "";
let fenceUncheckedOnly = false;
// Tracking snapshots are replaced after writes. Index history once per snapshot
// instead of scanning every observation for every marker, filter and popup.
const fenceHistoryIndexes = new WeakMap();

function getFenceHistoryIndex(data) {
  if (!data) return { records: new Map(), positions: new Map(), latestFound: null };
  if (fenceHistoryIndexes.has(data)) return fenceHistoryIndexes.get(data);
  const index = { records: new Map(), positions: new Map(), latestFound: null };
  const searchId = activeFenceSearchId(data);
  (data.observations || []).forEach((record, position) => {
    if (!index.records.has(record.markerId)) index.records.set(record.markerId, []);
    index.records.get(record.markerId).push(record);
    index.positions.set(record, position);
    if (!record.invalidated && record.rotationId === searchId && record.result === "found") index.latestFound = record;
  });
  fenceHistoryIndexes.set(data, index);
  return index;
}

// Retain the old UTC helper only to validate historical weekly backups.
function activeFenceSearchId(data) {
  if (data?.mode === "manual") return data.searchId;
  return [...(data?.observations || [])].map(o => o.rotationId).sort().at(-1) || "manual-initial";
}

function manualFenceTracking(data) {
  const next = fenceClone(data);
  if (next.mode === "manual" || !next.schedule) return next;
  next.mode = "manual";
  next.searchId = activeFenceSearchId(data);
  next.searches = [{id:next.searchId,startedAt:null,by:"",...(next.searchId === "manual-initial" ? {} : {legacy:true})}];
  return next;
}

function applyFenceReset(data, now, id, contributor) {
  const next = manualFenceTracking(data);
  next.revision = (data.revision || 0) + 1;
  next.searchId = `manual-${id}`;
  next.searches.push({id:next.searchId,startedAt:new Date(now).toISOString(),by:contributor});
  next.current = null;
  return validateFenceTracking(next, next.serverId);
}

function rotatingNpcBoundary(time, schedule) {
  const date = new Date(time);
  const boundary = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), schedule.hour, schedule.minute);
  let start = boundary - ((date.getUTCDay() - schedule.weekday + 7) % 7) * 86400000;
  if (start > date.getTime()) start -= 604800000;
  return { id: new Date(start).toISOString(), start, next: start + 604800000 };
}

function fenceScheduleForServer(id = activeServerId) {
  const profile = serverProfiles.find(p => p.id === id);
  // Never infer a weekly schedule for legacy Rosalita or unrelated profiles.
  return profile?.status !== "archived" && profile?.name.trim().toLowerCase() === "ranch roleplay" ? { ...FENCE_SCHEDULE } : null;
}

function emptyFenceTracking(id = activeServerId) {
  return manualFenceTracking({ schemaVersion: 1, revision: 0, serverId: id, npcType: "fence", schedule: fenceScheduleForServer(id), locations: {}, observations: [], current: null });
}

function isFenceMarker(marker) { return marker?.category === "npcs" && marker.type === "fence"; }
function isTrackedFence(marker) { return isFenceMarker(marker) && !!fenceTracking?.schedule; }
function fenceDocument(id = activeServerId) { return firebaseDb.collection("servers").doc(id).collection("rotatingNpcs").doc("fence"); }
function fenceClone(value) { return JSON.parse(JSON.stringify(value)); }

function fenceLocationInfo(marker, data = fenceTracking, time = Date.now()) {
  const history = getFenceHistoryIndex(data);
  const records = history.records.get(marker.id) || [];
  const valid = records.filter(o => !o.invalidated);
  const found = valid.filter(o => o.result === "found");
  const confirmed = data?.locations?.[marker.id]?.confirmed === true || marker.fenceConfirmed === true ||
    found.length > 0 || (marker.fenceConfirmed !== false && data?.locations?.[marker.id]?.confirmed !== false);
  const rotation = data?.schedule ? activeFenceSearchId(data) : null;
  const searchRecords = valid.filter(o => o.rotationId === rotation);
  const latest = searchRecords[searchRecords.length - 1];
  // A confirmed sighting rules out other known spawns without inventing visits.
  // Keep this tied to the saved observation so corrections and resets undo it.
  const latestFound = history.latestFound;
  const ruledOut = data?.mode === "manual" && confirmed && latestFound && latestFound.markerId !== marker.id &&
    (!latest || history.positions.get(latestFound) > history.positions.get(latest));
  const searched = !!ruledOut || (!!latest && ["found", "not-found"].includes(latest.result));
  const current = data?.current?.rotationId === rotation && data.current.markerId === marker.id &&
    latest?.id === data.current.observationId && latest?.result === "found";
  const state = current ? "current" : ruledOut || latest?.result === "not-found" ? "searched" : confirmed ? "known" : "unconfirmed";
  const datedFound = found.slice().sort((a,b) => a.observedAt.localeCompare(b.observedAt));
  const searches = valid.filter(o => o.result !== "clear");
  return { state, confirmed, searched, notFoundAt: ruledOut ? latestFound.observedAt : latest?.result === "not-found" ? latest.observedAt : null, ruledOut: !!ruledOut, latest, records, first: datedFound[0], last: datedFound[datedFound.length-1],
    lastSearch: searches[searches.length-1], count: new Set(found.map(o => o.rotationId)).size };
}

function validateFenceTracking(value, serverId) {
  const fail = () => { throw new Error("Invalid Fence tracking data or server/rotation identification."); };
  if (!value || value.schemaVersion !== 1 || value.serverId !== serverId || value.npcType !== "fence") fail();
  if (value.revision !== undefined && (!Number.isSafeInteger(value.revision) || value.revision < 0)) fail();
  const schedule = value.schedule;
  if (schedule !== null && (!schedule || !Number.isInteger(schedule.weekday) || schedule.weekday < 0 || schedule.weekday > 6 ||
    !Number.isInteger(schedule.hour) || schedule.hour < 0 || schedule.hour > 23 || !Number.isInteger(schedule.minute) || schedule.minute < 0 || schedule.minute > 59)) fail();
  const safeId = id => typeof id === "string" && id.length > 0 && id.length <= 200 && !["__proto__", "constructor", "prototype"].includes(id) && !id.includes("/");
  if (!value.locations || typeof value.locations !== "object" || Array.isArray(value.locations) || !Array.isArray(value.observations)) fail();
  for (const [id, loc] of Object.entries(value.locations)) if (!safeId(id) || !loc || typeof loc.confirmed !== "boolean") fail();
  const ids = new Set();
  const searches = new Map();
  if (value.mode !== undefined && value.mode !== "manual") fail();
  if (value.mode === "manual") {
    if (!Array.isArray(value.searches) || !safeId(value.searchId)) fail();
    for (const search of value.searches) {
      const legacy = search?.legacy === true && schedule && Number.isFinite(Date.parse(search.id)) && rotatingNpcBoundary(Date.parse(search.id),schedule).id === search.id;
      if (!search || !safeId(search.id) || (!search.id.startsWith("manual-") && !legacy) || searches.has(search.id) ||
        typeof search.by !== "string" || search.by.length > 120 ||
        (search.startedAt === null ? search.id !== "manual-initial" && !legacy : !Number.isFinite(Date.parse(search.startedAt)))) fail();
      searches.set(search.id,search);
    }
    if (!searches.has(value.searchId)) fail();
  }
  for (const o of value.observations) {
    if (!o || !safeId(o.id) || ids.has(o.id) || !safeId(o.markerId) || o.serverId !== serverId || !schedule ||
      !["found", "not-found", "clear"].includes(o.result) || typeof o.contributor !== "string" || o.contributor.length > 120 ||
      typeof o.observedAt !== "string" || !Number.isFinite(Date.parse(o.observedAt)) ||
      (searches.has(o.rotationId)
        ? searches.get(o.rotationId).startedAt !== null && Date.parse(o.observedAt) < Date.parse(searches.get(o.rotationId).startedAt)
        : rotatingNpcBoundary(Date.parse(o.observedAt), schedule).id !== o.rotationId)) fail();
    if (o.invalidated && (typeof o.invalidated.reason !== "string" || !o.invalidated.reason.trim() ||
      !Number.isFinite(Date.parse(o.invalidated.at)) || typeof o.invalidated.by !== "string")) fail();
    ids.add(o.id);
  }
  if (value.current) {
    const o = value.observations.find(o => o.id === value.current.observationId);
    if (!o || o.invalidated || o.result !== "found" || o.markerId !== value.current.markerId || o.rotationId !== value.current.rotationId) fail();
  }
  return value;
}

function applyFenceObservation(data, marker, result, contributor, now, observationId, correction) {
  const next = manualFenceTracking(data);
  next.revision = (data.revision || 0) + 1;
  if (!next.schedule) throw new Error("Fence tracking is not configured for this server.");
  const info = fenceLocationInfo(marker, next, now);
  next.locations[marker.id] = { confirmed: info.confirmed || result === "found" || result === "known" };
  if (correction) {
    const record = next.observations.find(o => o.id === correction.id && o.markerId === marker.id);
    if (!record || record.invalidated) throw new Error("This observation has already been corrected or no longer exists.");
    record.invalidated = { at: new Date(now).toISOString(), by: contributor, reason: correction.reason };
    if (next.current?.observationId === record.id) next.current = null;
  } else if (result !== "known" && result !== "unconfirmed") {
    const rotationId = next.searchId;
    if (next.observations.some(o => o.id === observationId)) return next;
    next.observations.push({ id: observationId, markerId: marker.id, serverId: next.serverId,
      rotationId, result, observedAt: new Date(now).toISOString(), contributor });
    if (result === "found") next.current = { markerId: marker.id, rotationId, observationId };
    else if (next.current?.markerId === marker.id && next.current.rotationId === rotationId) next.current = null;
  }
  fenceHistoryIndexes.delete(next);
  return validateFenceTracking(next, next.serverId);
}

function cacheFenceTracking(data) {
  try { localStorage.setItem(serverStorageKey(FENCE_CACHE_KEY, data.serverId), JSON.stringify(data)); }
  catch (_) { console.warn("Fence history could not be cached; cloud data remains authoritative."); }
}

function loadFenceCache(id = activeServerId) {
  const text = localStorage.getItem(serverStorageKey(FENCE_CACHE_KEY, id));
  return text ? validateFenceTracking(JSON.parse(text), id) : null;
}

async function initializeFenceTracking() {
  try { fenceTracking = manualFenceTracking(loadFenceCache() || emptyFenceTracking()); }
  catch (_) { fenceTracking = emptyFenceTracking(); }
  initializeFenceUI();
  if (firebaseDb) {
    try {
    fenceDocument().onSnapshot({ includeMetadataChanges: true }, snapshot => {
      try {
        const incoming = snapshot.exists ? manualFenceTracking(validateFenceTracking(snapshot.data(), activeServerId)) : emptyFenceTracking();
        if ((incoming.revision || 0) >= (fenceTracking?.revision || 0)) fenceTracking = incoming;
        fenceTrackingReady = !snapshot.metadata.fromCache;
        fenceTrackingMessage = fenceTrackingReady ? "Shared Fence tracking connected" : "Cached history — connect to record observations";
        if (snapshot.exists) cacheFenceTracking(fenceTracking);
        refreshFenceViews();
      } catch (error) { fenceTrackingReady = false; fenceTrackingMessage = error.message; renderFencePanel(); }
    }, error => {
      fenceTrackingReady = false;
      fenceTrackingMessage = "Fence sync unavailable. History is cached; observations are not saved. Check connection and tracking permissions.";
      console.warn("Fence tracking sync unavailable", error); renderFencePanel();
    });
    } catch (error) { fenceTrackingMessage = "Fence sync unavailable — no observations will be saved."; console.warn(error); }
  } else { fenceTrackingMessage = "Cached history only — Firebase is unavailable"; }
  refreshFenceViews();
}

function refreshFenceViews() {
  if (typeof refreshMarkers === "function") refreshMarkers();
  const detail = document.getElementById("fence-marker-details");
  if (detail) detail.innerHTML = fenceMarkerHtml(getMarkerById(selectedMarkerId));
  renderFencePanel();
}

async function commitFenceObservation(marker, result, options = {}) {
  if (!canEditServer() || fenceTrackingBusy) throw new Error("Fence tracking is read only or another observation is saving.");
  if (!firebaseDb || !fenceTrackingReady) throw new Error("Connect to shared Fence tracking before saving. No observation was saved.");
  const generation = accountGeneration;
  const serverId = activeServerId;
  const observationId = crypto.randomUUID();
  const contributor = String(options.contributor || "").trim().slice(0,120);
  const previousWrites = serverWriteQueue;
  let releaseWrite;
  const completion = new Promise(resolve => { releaseWrite = resolve; });
  serverWriteQueue = previousWrites.then(() => completion);
  fenceTrackingBusy = true;
  pendingServerWrites += 1;
  renderFencePanel();
  try {
    await previousWrites;
    const saved = await firebaseDb.runTransaction(async tx => {
      const ref = fenceDocument(serverId);
      const profileRef = firebaseDb.collection("serverProfiles").doc(serverId);
      const markerRef = result === "reset" ? null : getServerMarkerCollection(firebaseDb, serverId).doc(marker.id);
      const snapshot = await tx.get(ref);
      const profile = await tx.get(profileRef);
      const existingMarker = markerRef ? await tx.get(markerRef) : null;
      if (!hasEditorAccess() || accountGeneration !== generation || serverSwitching || serverLifecycleBusy || isServerArchived() || profile.data()?.status === "archived")
        throw new Error("Server or account changed. No observation saved.");
      if (result !== "reset" && !options.create && (!existingMarker.exists || !isFenceMarker(existingMarker.data()))) throw new Error("Save this Fence marker to the cloud first.");
      if (options.create && existingMarker?.exists) throw new Error("Marker ID already exists.");
      const currentMarker = result === "reset" ? null : options.create ? marker : { ...existingMarker.data(), id: marker.id };
      const data = snapshot.exists ? validateFenceTracking(snapshot.data(), serverId) : emptyFenceTracking(serverId);
      const now = Date.now(); // Recalculate within every retry, after all network reads.
      if (result === "not-found" && fenceLocationInfo(currentMarker, data, now).state === "current" && options.confirmedCurrent !== data.current?.observationId)
        throw new Error("CURRENT_CONFLICT");
      if (result === "reset" && options.expectedRevision !== (data.revision || 0)) throw new Error("Fence information changed while you were confirming the reset. Review it and try again.");
      const next = result === "reset" ? applyFenceReset(data, now, observationId, contributor)
        : applyFenceObservation(data, currentMarker, result, contributor, now, observationId, options.correction);
      // Fail safely well before Firestore's document limit. Never trim history.
      if (new TextEncoder().encode(JSON.stringify(next)).length > 750000) throw new Error("Fence history is approaching the document limit. Export a full backup and contact the maintainer; no history was removed.");
      tx.set(ref, next);
      if (options.create) tx.set(markerRef, sanitizeMarkers([marker])[0]);
      return next;
    });
    if ((saved.revision || 0) >= (fenceTracking?.revision || 0)) fenceTracking = saved;
    cacheFenceTracking(fenceTracking);
    if (options.create && !markers.some(m => m.id === marker.id)) {
      markers.push(marker);
      saveMarkersToLocalStorage(markers);
    }
    fenceTrackingMessage = result === "reset" ? "New Fence search started — history preserved" : "Observation saved to shared Fence tracking";
    return saved;
  } finally {
    pendingServerWrites -= 1;
    fenceTrackingBusy = false;
    // A failed transaction has no unsaved optimistic observation to flush.
    releaseWrite({ ok: true });
    refreshFenceViews();
  }
}

async function runFenceAction(markerId, result, correctionId) {
  const marker = getMarkerById(markerId);
  if (!isTrackedFence(marker)) return;
  let correction;
  if (correctionId) {
    const reason = prompt("Why is this observation incorrect? It will remain in history as invalidated.");
    if (!reason?.trim()) return;
    correction = { id: correctionId, reason: reason.trim().slice(0,500) };
  }
  const contributor = "";
  let confirmedCurrent;
  if (result === "not-found" && fenceLocationInfo(marker).state === "current") {
    if (!confirm("This is the confirmed Current Location. Record Not Found and clear its current designation? History and permanent confirmation will be retained.")) return;
    confirmedCurrent = fenceTracking.current.observationId;
  }
  try { await commitFenceObservation(marker, result, { contributor, correction, confirmedCurrent }); }
  catch (error) {
    alert(error.message === "CURRENT_CONFLICT" ? "Another player confirmed this location. Review its current state and try again; explicit confirmation is required." : `${error.message}\nNo observation was reported as saved. Review the location status before retrying.`);
  }
}

async function resetFenceSearch() {
  if (!canEditServer() || !fenceTrackingReady || fenceTrackingBusy) return;
  const expectedRevision = fenceTracking.revision || 0;
  if (!confirm(`Start a new Fence search for ${getActiveServer().name}?\nThis clears the current location and all searched statuses for everyone on this server. Confirmed spawn locations and every historical observation remain saved.`)) return;
  const contributor = "";
  try { await commitFenceObservation(null, "reset", {expectedRevision,contributor}); }
  catch (error) { alert(`${error.message}\nReset was not reported as saved. Review the shared search before retrying.`); }
}

function fencePassesFilter(marker) {
  if (!isTrackedFence(marker)) return true;
  const info = fenceLocationInfo(marker);
  return (!fenceStateFilter || info.state === fenceStateFilter) && (!fenceUncheckedOnly || !info.searched);
}

function fenceIconPath(marker) {
  return isTrackedFence(marker) ? `images/icons/fence-${fenceLocationInfo(marker).state}.svg?v=${APP_VERSION}` : null;
}

function fenceDate(value) { return value ? new Date(value).toISOString().replace("T", " ").replace(/\.\d{3}Z$/, " UTC") : "Not recorded"; }

function lastConfirmedFence() {
  const byId = new Map(markers.filter(isFenceMarker).map(marker => [marker.id, marker]));
  const observation = (fenceTracking?.observations || []).filter(record =>
    record.result === "found" && !record.invalidated && byId.has(record.markerId))
    .reduce((latest, record) => !latest || record.observedAt >= latest.observedAt ? record : latest, null);
  return observation ? { marker: byId.get(observation.markerId), observation } : null;
}

function fenceMarkerHtml(marker) {
  if (!isTrackedFence(marker)) return "";
  const info = fenceLocationInfo(marker);
  const disabled = !canEditServer() || !fenceTrackingReady || fenceTrackingBusy ? "disabled" : "";
  const button = (action, text) => `<button type="button" data-fence-action="${action}" data-fence-marker="${escapeHtml(marker.id)}" ${disabled}>${text}</button>`;
  return `<section class="fence-marker-info"><strong>${FENCE_LABELS[info.state]}</strong>
    <div>Known spawn location: ${info.confirmed ? "Yes" : "Not yet confirmed"}</div>
    <div>Last confirmed here: ${fenceDate(info.last?.observedAt)}</div>
    ${info.state === "searched" ? `<div>Not Found: ${fenceDate(info.notFoundAt)}${info.ruledOut ? " — Fence confirmed elsewhere; this location was not individually checked." : ""}</div>` : ""}
    <p>${escapeHtml(marker.notes || "")}</p>
    ${marker.description ? `<p>${escapeHtml(marker.description)}</p>` : ""}
    ${button("found", "Fence Found Here")}${button("not-found", "Searched — Not Found")}${button("clear", "Clear Search Status")}
    ${!info.confirmed ? button("known", "Mark as Historical Known Location") : ""}
    </section>`;
}

function fenceSearchSummary(allMarkers, data = fenceTracking, now = Date.now()) {
  const rows = allMarkers.filter(isFenceMarker).map(marker => ({marker, ...fenceLocationInfo(marker, data, now)}));
  const known = rows.filter(r => r.confirmed), unconfirmed = rows.filter(r => !r.confirmed);
  const knownSearched = known.filter(r => r.searched).length, unconfirmedSearched = unconfirmed.filter(r => r.searched).length;
  return { known:known.length, unconfirmed:unconfirmed.length, knownSearched, unconfirmedSearched,
    searched:knownSearched+unconfirmedSearched, remaining:known.length-knownSearched,
    percent:known.length ? Math.round(knownSearched/known.length*100) : 0, current:rows.find(r => r.state === "current")?.marker };
}

function renderFencePanel() {
  const panel = document.getElementById("fence-panel");
  if (!panel) return;
  document.querySelectorAll("[data-fence-action]").forEach(button => { button.disabled = !canEditServer() || !fenceTrackingReady || fenceTrackingBusy; });
  panel.hidden = !fenceTracking?.schedule || !activeFilters.categories.has("npcs") || !activeFilters.types.get("npcs")?.has("fence");
  if (panel.hidden) return;
  const last = lastConfirmedFence();
  document.getElementById("fence-summary").textContent = last ? "Last sighting recorded" : "No sighting recorded";
  document.getElementById("fence-sync-status").textContent = fenceTrackingBusy ? "Saving observation…" : fenceTrackingMessage;
  document.getElementById("fence-current").textContent = last ? `Last confirmed: ${last.marker.name} — ${fenceDate(last.observation.observedAt)}. Last sighting only; the Fence may have moved.` : "No confirmed sighting recorded yet. Known spawn locations remain on the map.";
  document.getElementById("fence-center").disabled = !last;
  document.getElementById("fence-schedule").textContent = "The Fence moves unpredictably. Statuses remain until you update them or start a new search.";
  document.getElementById("fence-reset").disabled = !canEditServer() || !fenceTrackingReady || fenceTrackingBusy;
}

function updateFenceCreationControl() {
  const field = document.getElementById("fence-create-field");
  if (field) field.hidden = !isTrackedFence({category:document.getElementById("marker-category").value,type:document.getElementById("marker-type").value});
}

function initializeFenceUI() {
  document.getElementById("fence-reset").addEventListener("click", resetFenceSearch);
  const savedFilters = loadSavedFilterState() || {};
  fenceStateFilter = Object.hasOwn(FENCE_LABELS, savedFilters.fenceState) ? savedFilters.fenceState : "";
  fenceUncheckedOnly = savedFilters.fenceUnchecked === true;
  document.getElementById("fence-state-filter").value = fenceStateFilter;
  document.getElementById("fence-unchecked").checked = fenceUncheckedOnly;
  document.getElementById("fence-create-state").addEventListener("change", renderPendingMarkerPreview);
  document.getElementById("fence-state-filter").addEventListener("change", e => { fenceStateFilter=e.target.value; applyFilterChange(); });
  document.getElementById("fence-unchecked").addEventListener("change", e => { fenceUncheckedOnly=e.target.checked; applyFilterChange(); });
  document.getElementById("fence-center").addEventListener("click", () => {
    const marker=lastConfirmedFence()?.marker;
    if (marker) { map.setView([marker.y,marker.x],Math.max(map.getZoom(),0)); selectMarker(marker.id); }
  });
  document.addEventListener("click", event => {
    const button=event.target.closest("[data-fence-action]");
    if (button && !button.disabled) runFenceAction(button.dataset.fenceMarker, button.dataset.fenceAction, button.dataset.fenceObservation);
  });
  for (const id of ["marker-category","marker-type"]) document.getElementById(id).addEventListener("change", () => setTimeout(updateFenceCreationControl,0));
}

async function exportFenceTracking(id = activeServerId) {
  if (firebaseDb) {
    try {
      const snapshot = await withFirebaseReadTimeout(fenceDocument(id).get({source:"server"}));
      return snapshot.exists ? fenceClone(validateFenceTracking(snapshot.data(),id)) : null;
    } catch (error) {
      const cached=loadFenceCache(id);
      if (cached) throw new Error("Complete Fence history could not be verified with Firebase. Retry online; cached history remains in browser storage.");
      if (serverProfiles.find(p => p.id === id)?.name.trim().toLowerCase() === "ranch roleplay") throw error;
    }
  }
  const cached=loadFenceCache(id);
  if (cached) return fenceClone(cached);
  if (serverProfiles.find(p => p.id === id)?.name.trim().toLowerCase() === "ranch roleplay") throw new Error("Connect to Firebase before exporting this server's Fence history.");
  return null;
}

async function importFenceTracking(data, replace = false, duringRestore = false) {
  if (!data) return; // Old backups do not erase tracking history.
  validateFenceTracking(data, activeServerId);
  data = manualFenceTracking(data);
  if (!hasEditorAccess() || isServerArchived() || serverSwitching || (!duringRestore && serverLifecycleBusy) || !firebaseDb)
    throw new Error("Connect with editing access before importing Fence history.");
  const generation=accountGeneration;
  const saved=await firebaseDb.runTransaction(async tx => {
    const ref=fenceDocument(); const snapshot=await tx.get(ref);
    const profile=await tx.get(firebaseDb.collection("serverProfiles").doc(activeServerId));
    if (!hasEditorAccess() || generation!==accountGeneration || serverSwitching || profile.data()?.status==="archived") throw new Error("Server/account changed during Fence import.");
    const old=snapshot.exists?manualFenceTracking(validateFenceTracking(snapshot.data(),activeServerId)):emptyFenceTracking();
    let next=fenceClone(data);
    if (!replace) {
      if (old.observations.length && JSON.stringify(old.schedule)!==JSON.stringify(data.schedule)) throw new Error("Fence schedules differ; restore a complete archive to change the schedule.");
      next=fenceClone(old); next.schedule=data.schedule;
      const searches=new Map((old.searches || []).map(s=>[s.id,s]));
      for (const search of data.searches || []) {
        if (searches.has(search.id) && JSON.stringify(searches.get(search.id))!==JSON.stringify(search)) throw new Error("Conflicting Fence search IDs.");
        searches.set(search.id,search);
      }
      next.mode=data.mode;next.searches=[...searches.values()];
      next.searchId=snapshot.exists?old.searchId:data.searchId;
      for (const [id,loc] of Object.entries(data.locations)) next.locations[id]={confirmed:!!(loc.confirmed || old.locations[id]?.confirmed)};
      const ids=new Map(old.observations.map(o=>[o.id,o]));
      for (const o of data.observations) {
        if (ids.has(o.id) && JSON.stringify(ids.get(o.id))!==JSON.stringify(o)) throw new Error("Conflicting Fence observation IDs. Use a reviewed complete archive restore.");
        if (!ids.has(o.id)) next.observations.push(o);
      }
      next.observations.sort((a,b)=>a.observedAt.localeCompare(b.observedAt));
      // Importing history never supersedes a current shared confirmation.
      next.current=old.current?.rotationId===next.searchId ? old.current : data.current?.rotationId===next.searchId ? data.current : null;
    }
    next.revision=(old.revision || 0)+1;
    validateFenceTracking(next,activeServerId);
    if (new TextEncoder().encode(JSON.stringify(next)).length>750000) throw new Error("Fence history import exceeds the safe document size; no history was imported.");
    tx.set(ref,next); return next;
  });
  fenceTracking=saved;cacheFenceTracking(saved);refreshFenceViews();
}
