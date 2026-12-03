// Shared links are a temporary view override; saved category/character filters stay intact.
let sharedMarkerId = null;
const DUPLICATE_LOCATION_DISTANCE = 50; // Map image units, not game metres.
const MARKER_RECOVERY_KEY = "explorer-marker-recovery";
const MARKER_RECOVERY_LIMIT = 30;
let markerRecoveryBusy = false;

function locationLink(markerId) {
  const url = new URL(location.href);
  url.search = ""; url.hash = "";
  url.searchParams.set("server", activeServerId);
  url.searchParams.set("marker", markerId);
  return url.href;
}

async function copyLocationLink(markerId = selectedMarkerId) {
  if (!getMarkerById(markerId)) return;
  const link = locationLink(markerId);
  try {
    await navigator.clipboard.writeText(link);
    document.getElementById("location-tools-status").textContent = "Location link copied. Recipients open this server and marker.";
  } catch (_) { prompt("Copy this location link:", link); }
}

function showSharedLocation() {
  if (!sharedLocationTarget) return;
  const status = document.getElementById("location-tools-status");
  if (sharedLocationTarget.serverId !== activeServerId) {
    status.textContent = "The linked server could not be loaded. Check the link and your connection."; return;
  }
  const marker = getMarkerById(sharedLocationTarget.markerId);
  if (!marker) { status.textContent = "The linked marker was not found on this server. It may have been deleted or not synced yet."; return; }
  sharedMarkerId = marker.id;
  selectMarker(marker.id); centerOnMarker(marker.id, 1);
  status.textContent = "Showing shared location. Changing filters returns to your normal filtered view.";
}

function nearbyDuplicateLocations(candidate, allMarkers = markers) {
  return allMarkers.filter(marker => marker.id !== candidate.id && marker.category === candidate.category && marker.type === candidate.type &&
    Math.hypot(Number(marker.x) - Number(candidate.x), Number(marker.y) - Number(candidate.y)) <= DUPLICATE_LOCATION_DISTANCE);
}

function confirmNearbyLocation(candidate) {
  const nearby = nearbyDuplicateLocations(candidate);
  if (!nearby.length) return true;
  return confirm(`Possible duplicate on ${getActiveServer().name}:\n${nearby.slice(0, 5).map(marker => `• ${marker.name} (X ${Math.round(marker.x)}, Y ${Math.round(marker.y)})`).join("\n")}\n${nearby.length > 5 ? `And ${nearby.length - 5} more.\n` : ""}Same marker type within ${DUPLICATE_LOCATION_DISTANCE} map units. Nearby distinct locations are allowed. Save anyway?`);
}

function loadMarkerRecovery() {
  const raw = localStorage.getItem(serverStorageKey(MARKER_RECOVERY_KEY));
  if (!raw) return [];
  const records = JSON.parse(raw);
  if (!Array.isArray(records) || records.some(record => !record || record.serverId !== activeServerId ||
    !Array.isArray(record.before) || !Array.isArray(record.after))) throw new Error("Recovery data could not be read. Export a backup before clearing browser storage.");
  return records;
}

function recordMarkerRecovery(before, after, kind) {
  const records = loadMarkerRecovery();
  const record = { id: crypto.randomUUID(), serverId: activeServerId, kind, name: before[0].name,
    at: new Date().toISOString(), before: JSON.parse(JSON.stringify(before)), after: JSON.parse(JSON.stringify(after)) };
  localStorage.setItem(serverStorageKey(MARKER_RECOVERY_KEY), JSON.stringify([record, ...records].slice(0, MARKER_RECOVERY_LIMIT)));
  return record;
}

function markerFingerprint(marker) {
  if (!marker) return "missing";
  const sorted = value => Array.isArray(value) ? value.map(sorted) : value && typeof value === "object"
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, sorted(value[key])])) : value;
  return JSON.stringify(sorted(normalizeStoredMarker(marker)));
}

function verifyRecoveryState(record, current) {
  for (const before of record.before) {
    const expected = record.after.find(marker => marker.id === before.id);
    if (markerFingerprint(current.find(marker => marker.id === before.id)) !== markerFingerprint(expected))
      throw new Error("This marker has changed since that action. Recovery was cancelled to protect newer work.");
  }
}

async function recoverMarkerChange(recordId) {
  if (!canEditServer() || markerRecoveryBusy || pendingServerWrites) return;
  const record = loadMarkerRecovery().find(item => item.id === recordId);
  if (!record || record.recoveredAt) return;
  if (!confirm(`Recover ${record.kind === "delete" ? "deleted marker" : "previous marker values"} for "${record.name}" on ${getActiveServer().name}?${record.before.length > 1 ? `\nIncludes ${record.before.length} related herb markers.` : ""}`)) return;
  markerRecoveryBusy = true;
  applyServerReadOnlyUI();
  const generation = accountGeneration;
  try {
    const result = await queueServerWrite(async () => {
      try {
        const ids = new Set(record.before.map(marker => marker.id));
        const restored = sanitizeMarkers(record.before);
        if (restored.length !== record.before.length) throw new Error("Recovery contains invalid marker data.");
        verifyRecoveryState(record, markers);
        if (hasPendingLocalMarkers() || !isFirebaseStorageAvailable()) {
          const next = [...markers.filter(marker => !ids.has(marker.id)), ...restored];
          const saved = savePendingLocalMarkers(next);
          if (!saved.ok) throw new Error(saved.message);
          markers = next;
        } else {
          await firebaseDb.runTransaction(async tx => {
            const collection = getServerMarkerCollection(firebaseDb);
            const profile = await tx.get(firebaseDb.collection("serverProfiles").doc(activeServerId));
            const current = [];
            for (const marker of restored) {
              const snapshot = await tx.get(collection.doc(marker.id));
              if (snapshot.exists) current.push({ ...snapshot.data(), id: marker.id });
            }
            if (!hasEditorAccess() || generation !== accountGeneration || isServerArchived() || profile.data()?.status === "archived")
              throw new Error("Server or account changed. Recovery cancelled.");
            verifyRecoveryState(record, current);
            for (const marker of restored) tx.set(collection.doc(marker.id), marker);
          });
          markers = [...markers.filter(marker => !ids.has(marker.id)), ...restored];
          saveMarkersToLocalStorage(markers);
        }
        return { ok: true };
      } catch (error) { return { ok: true, recoveryError: error.message }; } // No optimistic changes to flush after a rejected recovery.
    });
    if (!result.ok || result.recoveryError) throw new Error(result.recoveryError || result.message || "Recovery failed.");
    try {
      const records = loadMarkerRecovery();
      const saved = records.find(item => item.id === recordId);
      if (saved) saved.recoveredAt = new Date().toISOString();
      localStorage.setItem(serverStorageKey(MARKER_RECOVERY_KEY), JSON.stringify(records));
    } catch (_) { alert("Marker recovered, but its recovery receipt could not be saved. Do not repeat this recovery."); }
    selectedMarkerId = null; refreshMarkers(); renderMarkerDetails(null);
    document.getElementById("location-tools-status").textContent = hasPendingLocalMarkers() ? "Recovered locally; use Sync Local Markers to publish." : "Marker recovered.";
  } catch (error) { alert(error.message); }
  finally { markerRecoveryBusy = false; applyServerReadOnlyUI(); }
}

function renderMarkerRecovery() {
  const list = document.getElementById("marker-recovery-list");
  if (!list) return;
  list.replaceChildren();
  try {
    const records = loadMarkerRecovery();
    if (!records.length) list.textContent = "No edits or deletions recorded in this browser for this server yet.";
    for (const record of records) {
      const row = document.createElement("div"); row.className = "marker-recovery-row";
      const label = document.createElement("div");
      label.textContent = `${record.kind === "delete" ? "Deleted" : "Edited"}: ${record.name} — ${new Date(record.at).toLocaleString()}`;
      const button = document.createElement("button"); button.type = "button";
      button.textContent = record.recoveredAt ? "Recovered" : "Recover";
      button.disabled = !!record.recoveredAt || !canEditServer() || markerRecoveryBusy || pendingServerWrites > 0;
      button.addEventListener("click", () => recoverMarkerChange(record.id).catch(error => alert(error.message)));
      row.append(label, button); list.appendChild(row);
    }
  } catch (error) { list.textContent = error.message; }
}

function initializeMarkerTools() {
  document.getElementById("copy-location-link").addEventListener("click", () => copyLocationLink());
  document.getElementById("marker-recovery-panel").addEventListener("toggle", renderMarkerRecovery);
  renderMarkerRecovery();
}
