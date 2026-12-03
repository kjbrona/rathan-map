/* Server IDs are stable; a page session is permanently bound to one server. */
const DEFAULT_SERVER = { id: "rosalitarp", name: "RosalitaRP" };
const SERVER_PROFILES_KEY = "explorer-server-profiles";
const ACTIVE_SERVER_KEY = "explorer-active-server";
const SERVER_SWITCH_TARGET_KEY = "explorer-explicit-server-switch";
const sharedLocationTarget = readSharedLocationTarget();
const explicitServerTarget = consumeServerSwitchTarget();
let serverProfiles = readServerProfiles();
const activeServerId = readActiveServerId();
let serverSwitching = false;
let serverWriteQueue = Promise.resolve({ ok: true });
let serverWriteFailed = false;
let pendingServerWrites = 0;
let serverLifecycleBusy = false;

function readSharedLocationTarget() {
  try {
    const url = new URL(location.href);
    const serverId = url.searchParams.get("server");
    const markerId = url.searchParams.get("marker");
    return /^[a-z0-9-]{1,80}$/.test(serverId || "") && markerId && markerId.length <= 200 && !markerId.includes("/")
      ? { serverId, markerId } : null;
  } catch (_) { return null; }
}

function hasServerCharacters() {
  return activeServerId === DEFAULT_SERVER.id;
}

function isServerArchived(id = activeServerId) {
  return serverProfiles.find(p => p.id === id)?.status === "archived";
}

function canEditServer() {
  return hasEditorAccess() && !isServerArchived() && !serverLifecycleBusy && !serverSwitching &&
    !(typeof markerRecoveryBusy !== "undefined" && markerRecoveryBusy);
}

function validServerProfile(profile) {
  return profile && typeof profile.id === "string" &&
    /^[a-z0-9-]{1,80}$/.test(profile.id) &&
    typeof profile.name === "string" && profile.name.trim().length > 0 &&
    profile.name.length <= 80 &&
    (profile.status === undefined || ["active", "archived"].includes(profile.status)) &&
    (profile.archivedAt == null || (typeof profile.archivedAt === "string" && Number.isFinite(Date.parse(profile.archivedAt))));
}

function readServerProfiles() {
  try {
    const saved = JSON.parse(localStorage.getItem(SERVER_PROFILES_KEY) || "[]");
    const profiles = new Map([[DEFAULT_SERVER.id, DEFAULT_SERVER]]);
    if (Array.isArray(saved)) saved.filter(validServerProfile).forEach(p => profiles.set(p.id, p));
    return Array.from(profiles.values());
  } catch (_) { return [{ ...DEFAULT_SERVER }]; }
}

function consumeServerSwitchTarget() {
  try {
    const id = sessionStorage.getItem(SERVER_SWITCH_TARGET_KEY);
    sessionStorage.removeItem(SERVER_SWITCH_TARGET_KEY);
    return id;
  } catch (_) { return null; }
}

function getLandingServer() {
  return serverProfiles.find(p => p.status !== "archived" && p.name.trim().toLowerCase() === "ranch roleplay");
}

async function publishMissingLandingProfile() {
  const profile = getLandingServer();
  if (!isOwner() || !firebaseDb || !profile) return false;
  const generation = accountGeneration;
  const ref = firebaseDb.collection("serverProfiles").doc(profile.id);
  // Older versions could save profiles only in one browser after a denied write.
  // Create only the missing registry entry, never overwrite cloud lifecycle data.
  return firebaseDb.runTransaction(async transaction => {
    const existing = await transaction.get(ref);
    if (!isOwner() || generation !== accountGeneration) throw new Error("Account changed during profile sync.");
    if (existing.exists) return false;
    transaction.set(ref, { ...profile, updatedAt: new Date().toISOString() });
    return true;
  });
}

function readActiveServerId() {
  if (serverProfiles.some(p => p.id === sharedLocationTarget?.serverId)) return sharedLocationTarget.serverId;
  if (serverProfiles.some(p => p.id === explicitServerTarget)) return explicitServerTarget;
  return getLandingServer()?.id || DEFAULT_SERVER.id;
}

async function selectLandingServer() {
  if (sharedLocationTarget) {
    if (serverProfiles.some(p => p.id === sharedLocationTarget.serverId) && sharedLocationTarget.serverId !== activeServerId) {
      await switchServer(sharedLocationTarget.serverId, true);
      return serverSwitching;
    }
    return false;
  }
  // Resolve the existing profile ID after cloud discovery; never duplicate its dataset.
  const landing = getLandingServer();
  if (!explicitServerTarget && landing && landing.id !== activeServerId) {
    await switchServer(landing.id);
    return serverSwitching;
  }
  return false;
}

function getActiveServer() {
  return { ...serverProfiles.find(p => p.id === activeServerId) };
}

function serverStorageKey(key, id = activeServerId) {
  return id === DEFAULT_SERVER.id ? key : `${key}:server:${id}`;
}

function getServerMarkerCollection(db, id = activeServerId) {
  return id === DEFAULT_SERVER.id
    ? db.collection("markers")
    : db.collection("servers").doc(id).collection("markers");
}

// Snapshot arguments at the caller; serialize full-collection writes in this session.
function queueServerWrite(operation) {
  if (!hasEditorAccess() || isServerArchived() || serverLifecycleBusy) return Promise.resolve({ ok: false, message: "Server is read only." });
  if (serverSwitching) return Promise.resolve({ ok: false, message: "Server switch in progress." });
  const generation = accountGeneration;
  pendingServerWrites += 1;
  const result = serverWriteQueue.then(() => !hasEditorAccess() || generation !== accountGeneration || isServerArchived()
    ? { ok: false, message: "Server is archived." } : operation()).catch(error => {
    console.error("Server save failed", error);
    return { ok: false, message: "Server save failed." };
  }).then(value => {
    if (!value.ok) serverWriteFailed = true;
    pendingServerWrites -= 1;
    return value;
  });
  serverWriteQueue = result;
  return result;
}

async function refreshServerProfiles() {
  // Registry synchronization is optional; marker storage has its own availability.
  if (firebaseDb) {
    try {
      const snapshot = await withFirebaseReadTimeout(firebaseDb.collection("serverProfiles").get());
      snapshot.docs.forEach(doc => {
        const profile = { ...doc.data(), id: doc.id };
        if (!validServerProfile(profile)) return;
        const index = serverProfiles.findIndex(p => p.id === profile.id);
        if (index < 0) serverProfiles.push(profile);
        else if ((Date.parse(profile.updatedAt) || 0) >= (Date.parse(serverProfiles[index].updatedAt) || 0)) serverProfiles[index] = profile;
      });
      localStorage.setItem(SERVER_PROFILES_KEY, JSON.stringify(serverProfiles));
    } catch (error) { console.warn("Server profiles are using browser-local storage.", error); }
  }
}

async function initializeServerControls() {
  renderServerControls();
  document.getElementById("server-selector").addEventListener("change", event => switchServer(event.target.value));
  document.getElementById("server-create").addEventListener("click", () => editServerProfile(true));
  document.getElementById("server-rename").addEventListener("click", () => editServerProfile(false));
  initializeServerManagement();
  applyServerReadOnlyUI();
}

function renderServerControls() {
  const summary = document.getElementById("server-summary");
  if (summary) {
    summary.textContent = getActiveServer().name + (isServerArchived() ? " — Archived" : "");
    summary.title = summary.textContent;
  }
  const select = document.getElementById("server-selector");
  select.innerHTML = "";
  if (isServerArchived()) {
    const placeholder = document.createElement("option");
    placeholder.textContent = "Select an active server";
    placeholder.value = "";
    placeholder.selected = true;
    placeholder.disabled = true;
    select.appendChild(placeholder);
  }
  serverProfiles.filter(p => p.status !== "archived").forEach(profile => {
    const option = document.createElement("option");
    option.value = profile.id;
    option.textContent = profile.name;
    option.selected = profile.id === activeServerId;
    select.appendChild(option);
  });
  document.getElementById("app-subtitle").textContent = `${getActiveServer().name} — ${APP_SUBTITLE}`;
}

async function editServerProfile(create) {
  if (!isOwner()) return;
  if (serverSwitching || serverLifecycleBusy) return;
  const name = prompt(create ? "New server name:" : "Rename this server:", create ? "" : getActiveServer().name);
  if (name === null) return;
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 80) { alert("Enter a server name of 1–80 characters."); return; }
  if (serverProfiles.some(p => p.name.toLowerCase() === trimmed.toLowerCase() && (create || p.id !== activeServerId))) {
    alert("A server with that name already exists. Select it from the server list."); return;
  }
  const profile = { ...(create ? { id: crypto.randomUUID(), status: "active", archivedAt: null } : getActiveServer()), name: trimmed, updatedAt: new Date().toISOString() };
  const next = create ? [...serverProfiles, profile] : serverProfiles.map(p => p.id === profile.id ? profile : p);
  try { localStorage.setItem(SERVER_PROFILES_KEY, JSON.stringify(next)); }
  catch (_) { alert("Unable to save the server profile. Check browser storage."); return; }
  serverProfiles = next;
  renderServerControls();
  if (firebaseDb) {
    try { await firebaseDb.collection("serverProfiles").doc(profile.id).set(profile); }
    catch (_) { alert("Profile saved in this browser only. Firestore profile access is unavailable."); }
  }
  if (create) await switchServer(profile.id);
}

async function switchServer(id, preserveSharedLink = false) {
  if (serverSwitching || serverLifecycleBusy || id === activeServerId || !serverProfiles.some(p => p.id === id)) return;
  serverSwitching = true;
  const overlay = document.getElementById("server-switch-overlay");
  overlay.hidden = false;
  document.getElementById("sidebar").inert = true;
  try {
    await serverWriteQueue;
    if (serverWriteFailed) throw new Error("A save failed. Export a backup before reloading or switching servers.");
    const center = map.getCenter();
    sessionStorage.setItem("explorer-switch-map-view", JSON.stringify({ lat: center.lat, lng: center.lng, zoom: map.getZoom() }));
    localStorage.setItem(ACTIVE_SERVER_KEY, id);
    sessionStorage.setItem(SERVER_SWITCH_TARGET_KEY, id);
    if (!preserveSharedLink && sharedLocationTarget) {
      const url = new URL(location.href);
      url.searchParams.delete("server"); url.searchParams.delete("marker");
      history.replaceState(null, "", url);
    }
    // Reload instead of rebinding mutable globals: old async work cannot target the next server.
    location.reload();
  } catch (error) {
    serverSwitching = false;
    overlay.hidden = true;
    document.getElementById("sidebar").inert = false;
    renderServerControls();
    alert(error.message || "Unable to switch servers.");
  }
}

function restoreServerMapView() {
  try {
    const value = sessionStorage.getItem("explorer-switch-map-view");
    sessionStorage.removeItem("explorer-switch-map-view");
    if (!value) return;
    const view = JSON.parse(value);
    if ([view.lat, view.lng, view.zoom].every(Number.isFinite)) map.setView([view.lat, view.lng], view.zoom);
  } catch (_) { /* Keep the normal map view. */ }
}

window.addEventListener("beforeunload", event => {
  if (pendingServerWrites > 0 || serverWriteFailed) { event.preventDefault(); event.returnValue = ""; }
});
