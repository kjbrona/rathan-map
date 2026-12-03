// RedM Explorer. Application version is defined in config.js.

const MARKER_STORAGE_KEY = "rosalitarp-explorer-markers";
const FILTER_STORAGE_KEY = "rosalitarp-explorer-filters";
// Stable backup format identifier: keep legacy exports compatible after UI renaming.
const STORAGE_APPLICATION = "RosalitaRP Explorer";
const STORAGE_VERSION = APP_VERSION;
const SUPPORTED_IMPORT_VERSIONS = [
  "0.7.0",
  "0.8.0",
  "0.8.1",
  "0.8.2",
  "0.9.0",
  "1.0.0",
  "1.1.0",
  "1.1.1",
  "1.2.0",
  "1.2.1",
  "1.2.2",
  "1.2.3",
  "1.2.4",
  "1.2.5",
  "1.2.6",
  "1.2.7",
  "1.2.8",
  "1.3.0",
  "1.3.1",
  "1.3.2",
  "1.3.3",
  "1.3.4",
  "1.3.5",
  "1.3.6",
  "1.3.7",
  "1.3.8",
  "1.3.9",
  "1.3.10",
  "1.3.11",
  "1.3.12",
  "1.3.13",
  "1.3.14",
  "1.3.15",
  "1.3.16",
  "1.3.17",
  "1.3.18",
  "1.3.19",
  "1.3.20",
  "1.3.21",
  "1.3.22",
  "1.3.23",
  "1.3.24",
  "1.3.25",
  "1.3.26",
  "1.3.27",
  "1.3.28",
  "1.3.29",
  "1.3.30",
  "1.3.31",
  "1.3.32",
  "1.3.33",
  "1.3.34",
  "1.3.35",
  "1.3.36",
  "1.3.37",
  "1.3.38",
  "1.3.39",
  "1.3.40",
  "1.3.41",
  "1.3.42",
  "1.3.43",
  "1.3.44",
  "1.3.45",
  "1.3.46",
  "1.3.47",
  "1.3.48",
  "1.3.49",
  "1.3.50",
  "1.3.51",
  "1.3.52",
  "1.3.53",
  "1.3.54",
  "1.3.55",
  "1.3.56",
  "1.3.57",
  "1.3.58",
  "1.3.59",
  "1.3.60",
  "1.3.61",
  "1.3.62",
  "1.3.63",
  "1.3.64",
  "1.3.65",
  "1.3.66",
  "1.3.67",
  "1.3.68",
  "1.3.69",
  "1.3.70",
  "1.3.71",
  "1.3.72",
  "1.3.73",
  "1.3.74",
  "1.3.75",
  "1.3.76",
  "1.3.77",
  "1.3.78",
  "1.3.79",
  "1.3.80",
  "1.3.81",
  "1.3.82",
  "1.3.83",
];

const MARKER_STORAGE_FIELDS = [
  "id",
  "name",
  "category",
  "type",
  "status",
  "confidence",
  "knownBy",
  "state",
  "stateAuto",
  "stateOverride",
  "worldPosition",
  "uses",
  "notes",
  ...ITEM_DISCOVERY_FIELDS.map((field) => field.id),
  "dangerRadius",
  "fields",
  "templateData",
  "x",
  "y",
  "createdAt",
  "modifiedAt",
];

const DUPLICATED_TEMPLATE_FIELDS_BY_CATEGORY = {
  mining: ["primaryOutput", "excludedDrops"],
  herbs: ["herbName", "herbSpecies", "herbSubcategory"],
  fishing: ["fishSpecies"],
  trees: ["treeType"],
  npcs: ["profession"],
  "crafting-benches": ["benchType"],
  camps: ["campType"],
};

const TYPE_MIGRATION_FIELDS_BY_CATEGORY = {
  mining: ["primaryOutput"],
  fishing: ["fishSpecies"],
  trees: ["treeType"],
  npcs: ["profession"],
  "crafting-benches": ["benchType"],
  camps: ["campType"],
};

const GENERIC_TYPE_IDS_BY_CATEGORY = {
  npcs: ["npc"],
  "crafting-benches": ["general-bench"],
  camps: ["camp"],
};

const TYPE_ID_ALIASES = {
  "lady-slipper-orchid": "ladys-slipper-orchid",
  "lady-s-slipper-orchid": "ladys-slipper-orchid",
  "acuna-s-star-orchid": "acunas-star-orchid",
  "spider-s-orchid": "spiders-orchid",
  "dragon-s-mouth-orchid": "dragons-mouth-orchid",
  "queen-s-orchid": "queens-orchid",
  "sparrow-s-egg-orchid": "sparrows-egg-orchid",
  "gold-flakes": "gold",
  "gatherable-saplings": "tree",
  "harietum-officinalis": "harrietum-officinalis",
  "harrietum-officianalis": "harrietum-officinalis",
  "harrietum-officinialis": "harrietum-officinalis",
  "harrietum-officinales": "harrietum-officinalis",
  "harrietum-officinalus": "harrietum-officinalis",
};

const CATEGORY_ID_ALIASES = {
  "dangerous-animals": "animals",
};

const CORRECTED_TYPE_NAMES = {
  "harrietum-officinalis": "Harrietum Officinalis",
};


function saveMarkers(markerData, { deleteMissing = true, localSnapshot = markerData } = {}) {
  const snapshot = sanitizeMarkers(JSON.parse(JSON.stringify(markerData)));
  const localData = sanitizeMarkers(JSON.parse(JSON.stringify(localSnapshot)));
  return queueServerWrite(() => saveMarkersForSession(snapshot, deleteMissing, localData));
}

async function saveMarkersForSession(markerData, deleteMissing = true, localSnapshot = markerData) {
  const generation = accountGeneration;
  if (!hasEditorAccess()) return { ok: false };
  if (!deleteMissing && hasPendingLocalMarkers()) return savePendingLocalMarkers(localSnapshot);
  if (isFirebaseStorageAvailable()) {
    const firebaseSaved = await saveMarkersToFirebase(markerData, deleteMissing);

    if (firebaseSaved) {
      saveMarkersToLocalStorage(localSnapshot);
      clearPendingLocalMarkers();
      return {
        ok: true,
        markerCount: localSnapshot.length,
      };
    }
  }

  if (!hasEditorAccess() || generation !== accountGeneration) return { ok: false, message: "Account changed during save." };
  return savePendingLocalMarkers(localSnapshot);
}

function saveMarker(markerData, markerCollectionData, relatedMarkers = []) {
  const marker = JSON.parse(JSON.stringify(markerData));
  const snapshot = JSON.parse(JSON.stringify(markerCollectionData));
  const related = JSON.parse(JSON.stringify(relatedMarkers));
  return queueServerWrite(() => saveMarkerForSession(marker, snapshot, related));
}

async function saveMarkerForSession(markerData, markerCollectionData, relatedMarkers = []) {
  const generation = accountGeneration;
  if (!hasEditorAccess()) return { ok: false };
  // Offline datasets need an explicit merge; a routine edit must not replace
  // cloud-only markers or apply stale local deletions upon reconnecting.
  if (hasPendingLocalMarkers()) return savePendingLocalMarkers(markerCollectionData);
  if (isFirebaseStorageAvailable()) {
    const firebaseSaved = relatedMarkers.length
      ? await saveMarkersToFirebase([markerData, ...relatedMarkers], false)
      : await saveMarkerToFirebase(markerData);

    if (firebaseSaved) {
      saveMarkersToLocalStorage(markerCollectionData);
      clearPendingLocalMarkers();
      return {
        ok: true,
        markerCount: sanitizeMarkers(markerCollectionData).length,
      };
    }
  }

  if (!hasEditorAccess() || generation !== accountGeneration) return { ok: false, message: "Account changed during save." };
  return savePendingLocalMarkers(markerCollectionData);
}

function deleteStoredMarker(markerId, markerCollectionData) {
  const snapshot = JSON.parse(JSON.stringify(markerCollectionData));
  return queueServerWrite(() => deleteStoredMarkerForSession(markerId, snapshot));
}

async function deleteStoredMarkerForSession(markerId, markerCollectionData) {
  const generation = accountGeneration;
  if (!hasEditorAccess()) return { ok: false };
  if (hasPendingLocalMarkers()) return savePendingLocalMarkers(markerCollectionData);
  if (isFirebaseStorageAvailable()) {
    const firebaseDeleted = await deleteMarkerFromFirebase(markerId);

    if (firebaseDeleted) {
      saveMarkersToLocalStorage(markerCollectionData);
      clearPendingLocalMarkers();
      return {
        ok: true,
        markerCount: sanitizeMarkers(markerCollectionData).length,
      };
    }
  }

  if (!hasEditorAccess() || generation !== accountGeneration) return { ok: false, message: "Account changed during save." };
  return savePendingLocalMarkers(markerCollectionData);
}

function hasPendingLocalMarkers() {
  try { return localStorage.getItem(serverStorageKey("explorer-pending-local-markers")) === "true"; }
  catch (_) { return false; }
}

function clearPendingLocalMarkers() {
  try { localStorage.removeItem(serverStorageKey("explorer-pending-local-markers")); }
  catch (_) { /* Retain local backup. */ }
}

function savePendingLocalMarkers(markerData) {
  if (!hasEditorAccess() || isServerArchived()) return { ok: false, message: "Server is read only." };
  const result = saveMarkersToLocalStorage(markerData);
  if (result.ok) {
    try { localStorage.setItem(serverStorageKey("explorer-pending-local-markers"), "true"); }
    catch (_) { return { ok: false, message: "Could not record offline save state. Export a backup." }; }
    updateDataSourceStatus("Local changes awaiting cloud save");
  }
  return result;
}

async function loadMarkers() {
  const firebaseReady = await initializeFirebaseStorage();

  // Do not overwrite offline edits with a stale cloud snapshot on next launch.
  // A subsequent explicit edit/import retries saving this server's full local dataset.
  if (hasPendingLocalMarkers()) {
    updateDataSourceStatus("Local changes awaiting cloud save");
    return loadMarkersFromLocalStorage();
  }

  if (firebaseReady) {
    const firebaseMarkers = await loadMarkersFromFirebase();

    if (firebaseMarkers) {
      saveMarkersToLocalStorage(firebaseMarkers);
      subscribeToFirebaseMarkers(applyRemoteMarkers);
      updateDataSourceStatus("Firebase Connected");
      return sanitizeMarkers(firebaseMarkers);
    }
  }

  updateDataSourceStatus(
    firebaseReady ? "Firebase Offline" : "Local Browser Storage"
  );
  return loadMarkersFromLocalStorage();
}

function saveMarkersToLocalStorage(markerData) {
  if (isServerArchived()) return { ok: false, message: "Archived server is read only." };
  if (!canUseLocalStorage()) {
    return {
      ok: false,
      message: "Local Storage is not available in this browser.",
    };
  }

  try {
    const storedMarkers = sanitizeMarkers(markerData);
    localStorage.setItem(serverStorageKey(MARKER_STORAGE_KEY), JSON.stringify(storedMarkers));

    return {
      ok: true,
      markerCount: storedMarkers.length,
    };
  } catch (error) {
    console.warn("Marker data could not be saved.", error);

    return {
      ok: false,
      message: "Marker data could not be saved.",
    };
  }
}

function loadMarkersFromLocalStorage() {
  if (!canUseLocalStorage()) {
    return [];
  }

  try {
    const storedValue = localStorage.getItem(serverStorageKey(MARKER_STORAGE_KEY));

    if (!storedValue) {
      return [];
    }

    const parsedMarkers = JSON.parse(storedValue);
    const markerList = Array.isArray(parsedMarkers)
      ? parsedMarkers
      : parsedMarkers.markers;

    if (!Array.isArray(markerList)) {
      console.warn("Saved marker data is not a valid marker list.");
      return [];
    }

    return sanitizeMarkers(markerList);
  } catch (error) {
    console.warn("Saved marker data contains invalid JSON.", error);
    return [];
  }
}

function updateDataSourceStatus(statusText) {
  const dataSourceStatus = document.getElementById("data-source-status");

  if (dataSourceStatus) {
    dataSourceStatus.textContent = statusText;
  }
}

function createMarkerExport(markerData) {
  const markersForExport = sanitizeMarkers(markerData);

  return {
    version: STORAGE_VERSION,
    server: getActiveServer(),
    application: STORAGE_APPLICATION,
    created: new Date().toISOString(),
    ...(typeof fenceTracking !== "undefined" && fenceTracking ? { fenceTracking: fenceClone(fenceTracking) } : {}),
    markerCount: markersForExport.length,
    markers: markersForExport,
  };
}

function stringifyMarkerExport(markerData) {
  return JSON.stringify(createMarkerExport(markerData), null, 2);
}

function getMarkerExportFilename(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");

  return `Explorer_${getActiveServer().name.replace(/[^a-z0-9-]/gi, "_")}_${year}-${month}-${day}_${hours}${minutes}.json`;
}

function validateMarkerImport(importData) {
  if (!importData || typeof importData !== "object") {
    return {
      ok: false,
      message: "The selected file is empty or is not a valid marker backup.",
    };
  }

  if (!importData.version) {
    return {
      ok: false,
      message: "The selected file is missing a backup version.",
    };
  }

  if (importData.application !== STORAGE_APPLICATION) {
    return {
      ok: false,
      message: `The selected file is not a compatible ${APP_NAME} backup.`,
    };
  }

  if (!isSupportedImportVersion(importData.version)) {
    return {
      ok: false,
      message: `Backup version ${importData.version} is not supported.`,
    };
  }

  if (importData.server !== undefined && !validServerProfile(importData.server)) {
    return { ok: false, message: "The backup has invalid server identification." };
  }

  if (!Array.isArray(importData.markers)) {
    return {
      ok: false,
      message: "The selected file does not contain a markers array.",
    };
  }

  const importedMarkers = sanitizeMarkers(importData.markers);
  const ids = new Set(importedMarkers.map(marker => marker.id));
  if (importedMarkers.length !== importData.markers.length || ids.size !== importedMarkers.length ||
      importedMarkers.some(marker => typeof marker.id !== "string" || marker.id.includes("/") ||
        ["__proto__", "constructor", "prototype"].includes(marker.id))) {
    return { ok: false, message: "The backup contains invalid or duplicate markers. No markers were imported." };
  }
  try {
    if (importData.fenceTracking) validateFenceTracking(importData.fenceTracking, importData.server?.id || DEFAULT_SERVER.id);
  } catch (error) { return { ok: false, message: error.message }; }
  return {
    ok: true,
    fenceTracking: importData.fenceTracking || null,
    server: importData.server ? { id: importData.server.id, name: importData.server.name } : { ...DEFAULT_SERVER },
    markers: importedMarkers,
  };
}

function parseMarkerImportFile(fileText) {
  if (!fileText || !fileText.trim()) {
    return {
      ok: false,
      message: "The selected file is empty.",
    };
  }

  try {
    return validateMarkerImport(JSON.parse(fileText));
  } catch (error) {
    console.warn("Imported marker file contains invalid JSON.", error);

    return {
      ok: false,
      message: "The selected file is not valid JSON.",
    };
  }
}

function mergeMarkerCollections(existingMarkers, importedMarkers) {
  const mergedMarkers = sanitizeMarkers(existingMarkers);
  const existingIds = new Set(mergedMarkers.map((marker) => marker.id));
  const markersToImport = sanitizeMarkers(importedMarkers);

  markersToImport.forEach((marker) => {
    if (!existingIds.has(marker.id)) {
      mergedMarkers.push(marker);
      existingIds.add(marker.id);
    }
  });

  return mergedMarkers;
}

function sanitizeMarkers(markerData) {
  if (!Array.isArray(markerData)) {
    return [];
  }

  return markerData.map(normalizeStoredMarker).filter(Boolean);
}

function canUseLocalStorage() {
  try {
    return typeof localStorage !== "undefined";
  } catch (error) {
    return false;
  }
}

function isSupportedImportVersion(version) {
  return SUPPORTED_IMPORT_VERSIONS.includes(version);
}

function loadSavedFilterState() {
  if (!canUseLocalStorage()) {
    return null;
  }

  try {
    const storedValue = localStorage.getItem(serverStorageKey(FILTER_STORAGE_KEY));

    if (!storedValue) {
      return null;
    }

    const parsedFilters = JSON.parse(storedValue);

    if (!parsedFilters || typeof parsedFilters !== "object") {
      return null;
    }

    return parsedFilters;
  } catch (error) {
    console.warn("Saved filter data could not be loaded.", error);
    return null;
  }
}

function saveFilterStateToStorage(filterState) {
  if (!canUseLocalStorage()) {
    return;
  }

  try {
    localStorage.setItem(serverStorageKey(FILTER_STORAGE_KEY), JSON.stringify(filterState));
  } catch (error) {
    console.warn("Filter data could not be saved.", error);
  }
}

function normalizeKnownBy(value) {
  const characters = Array.isArray(value)
    ? ["jim", "tom"].filter((id) => value.includes(id)) : [];
  // Markers predating character assignments belong to Tom.
  return characters.length ? characters : ["tom"];
}

function normalizeStoredMarker(markerData) {
  if (!markerData || typeof markerData !== "object") {
    return null;
  }

  if (
    !markerData.id ||
    !markerData.name ||
    !markerData.category ||
    !markerData.type
  ) {
    return null;
  }

  const x = Number(markerData.x);
  const y = Number(markerData.y);

  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return null;
  }

  const storedMarker = { ...markerData };

  MARKER_STORAGE_FIELDS.forEach((fieldName) => {
    storedMarker[fieldName] = markerData[fieldName] || "";
  });

  storedMarker.category = getMigratedCategoryId(markerData.category);
  storedMarker.status = markerData.status || "unverified";
  if (storedMarker.category === "abandoned-wagons") {
    storedMarker.status = markerData.status === "found" ? "found" : "unknown";
  }
  storedMarker.confidence = markerData.confidence || "guess";
  storedMarker.knownBy = normalizeKnownBy(markerData.knownBy);
  const calculatedState = getStateIdForCoordinates(x, y);
  const savedState = markerData.state || "";
  const savedStateAuto = markerData.stateAuto || calculatedState;
  const hasStateOverride = Object.prototype.hasOwnProperty.call(
    markerData,
    "stateOverride"
  );

  storedMarker.stateAuto = savedStateAuto;
  storedMarker.stateOverride = hasStateOverride
    ? Boolean(markerData.stateOverride)
    : Boolean(savedState && savedState !== savedStateAuto);
  storedMarker.state = storedMarker.stateOverride
    ? savedState || savedStateAuto
    : savedStateAuto;
  const hasWorldPosition = Object.prototype.hasOwnProperty.call(
    markerData,
    "worldPosition"
  );

  if (hasWorldPosition && markerData.worldPosition !== "") {
    const normalizedWorldPosition = normalizeWorldPosition(
      markerData.worldPosition
    );

    if (!normalizedWorldPosition) {
      return null;
    }

    storedMarker.worldPosition = normalizedWorldPosition;
  } else {
    delete storedMarker.worldPosition;
  }

  storedMarker.uses = normalizeUses(
    markerData.uses ||
      (markerData.templateData && markerData.templateData.uses) ||
      (markerData.fields && markerData.fields.uses)
  );
  storedMarker.notes = markerData.notes || "";
  ITEM_DISCOVERY_FIELDS.forEach((field) => {
    storedMarker[field.id] = markerData[field.id] || "";
  });
  storedMarker.fields =
    markerData.fields && typeof markerData.fields === "object"
      ? { ...markerData.fields }
      : {};
  storedMarker.templateData =
    markerData.templateData && typeof markerData.templateData === "object"
      ? { ...markerData.templateData }
      : { ...storedMarker.fields };
  storedMarker.x = x;
  storedMarker.y = y;

  migrateMarkerTemplateData(storedMarker);
  storedMarker.dangerRadius = getDangerRadiusValue(
    storedMarker.category,
    markerData.dangerRadius,
    storedMarker
  );
  migrateCorrectedTypeDisplayNames(storedMarker);
  migrateMarkerUses(storedMarker, markerData);

  return storedMarker;
}

function migrateMarkerUses(storedMarker, sourceMarker) {
  if (storedMarker.uses.length > 0) {
    return;
  }

  const legacySubcategory =
    sourceMarker.herbSubcategory ||
    (sourceMarker.templateData && sourceMarker.templateData.herbSubcategory) ||
    (sourceMarker.fields && sourceMarker.fields.herbSubcategory) ||
    "";
  const migratedUse = getUseFromLegacyHerbSubcategory(legacySubcategory);

  storedMarker.uses = migratedUse ? [migratedUse] : [];
}

function getUseFromLegacyHerbSubcategory(value) {
  const normalizedValue = String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const legacyUseMap = {
    "food-seasoning": "Cooking",
    food: "Cooking",
    seasoning: "Cooking",
    medicinal: "Medicine",
    medicine: "Medicine",
    unknown: "Research Needed",
  };

  return legacyUseMap[normalizedValue] || "";
}

function migrateMarkerTemplateData(markerData) {
  markerData.type = getMigratedTypeId(markerData.type);
  migrateTypeFromTemplateData(markerData);

  removeDuplicatedTemplateFields(markerData.category, markerData.fields);
  removeDuplicatedTemplateFields(markerData.category, markerData.templateData);
}

function migrateTypeFromTemplateData(markerData) {
  const genericTypeIds = GENERIC_TYPE_IDS_BY_CATEGORY[markerData.category] || [];

  if (genericTypeIds.length > 0 && !genericTypeIds.includes(markerData.type)) {
    return;
  }

  const migrationFields =
    TYPE_MIGRATION_FIELDS_BY_CATEGORY[markerData.category] || [];
  const templateSources = [markerData.templateData, markerData.fields];

  for (const source of templateSources) {
    if (!source || typeof source !== "object") {
      continue;
    }

    for (const fieldId of migrationFields) {
      const migratedTypeId = getMigratedTypeId(source[fieldId]);

      if (migratedTypeId) {
        markerData.type = migratedTypeId;
        return;
      }
    }
  }
}

function getMigratedTypeId(value) {
  const typeId = slugifyTypeValue(value);

  if (!typeId) {
    return "";
  }

  return TYPE_ID_ALIASES[typeId] || typeId;
}

function getMigratedCategoryId(value) {
  const categoryId = String(value || "").trim();

  return CATEGORY_ID_ALIASES[categoryId] || categoryId;
}

function migrateCorrectedTypeDisplayNames(markerData) {
  if (!markerData || markerData.category !== "herbs") {
    return;
  }

  const correctedName = CORRECTED_TYPE_NAMES[markerData.type];

  if (!correctedName) {
    return;
  }

  const markerNameSlug = slugifyTypeValue(markerData.name);

  if (
    markerNameSlug === markerData.type ||
    markerNameSlug.includes("officinal") && markerNameSlug.includes("har")
  ) {
    markerData.name = correctedName;
  }
}

function slugifyTypeValue(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function removeDuplicatedTemplateFields(categoryId, templateValues) {
  if (!templateValues || typeof templateValues !== "object") {
    return;
  }

  (DUPLICATED_TEMPLATE_FIELDS_BY_CATEGORY[categoryId] || []).forEach(
    (fieldId) => {
      delete templateValues[fieldId];
    }
  );
}

function isDangerousAnimalMarker(markerData = {}) {
  return isDangerousAnimalType(markerData.category, markerData.type);
}

function isDangerousAnimalType(categoryId, typeId) {
  if (getMigratedCategoryId(categoryId) !== "animals") {
    return false;
  }

  const group = getTypeGroupForType("animals", getMigratedTypeId(typeId));

  return Boolean(group && group.id === "dangerous");
}

function getDangerRadiusValue(categoryId, value, markerData = {}) {
  if (
    !isDangerousAnimalType(
      getMigratedCategoryId(categoryId),
      markerData.type
    )
  ) {
    return "";
  }

  const radius = Number(value);

  if (!Number.isFinite(radius) || radius <= 0) {
    return DEFAULT_DANGER_RADIUS;
  }

  return radius;
}
