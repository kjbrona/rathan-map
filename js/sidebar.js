// RedM Explorer. Application version is defined in config.js.

const expandedCategoryFilters = new Set();
const FILTER_STATUS_LABELS = {
  unknown: "Unknown",
  found: "Found",
  unverified: "Unverified",
  verified: "Verified",
  invalid: "Invalid",
};
const FILTER_CONFIDENCE_LABELS = {
  guess: "Guess",
  approximate: "Approximate",
  exact: "Exact",
};
const FILTER_DISCLOSURE_STORAGE_KEY = "rosalitarp-filter-disclosure-state";

function initializeSidebar() {
  document.getElementById("app-title").textContent = APP_NAME;
  document.getElementById("app-subtitle").textContent = APP_SUBTITLE;
  document.getElementById("app-version").textContent = APP_VERSION;
  document.getElementById("app-creator").textContent = APP_CREATOR;

  renderCategoryList();
  initializeFilterControls();
  initializeStateFilterControl();
  initializeMarkerDetailsPanel();
  initializeSearch();

  const addMarkerButton = document.getElementById("add-marker-btn");

  addMarkerButton.addEventListener("click", () => {
    currentMode = MODES.ADD_MARKER;
    addMarkerButton.classList.add("active");
  });

  initializeMarkerBackupControls();
  updateMarkerStats();
}

function initializeFilterControls() {
  document.getElementById("character-filter").addEventListener("change", function () {
    setCharacterFilter(this.value);
    updateFilterControls();
  });
  const filterPanel = document.querySelector(".sidebar-filter-panel");
  const statusFilter = document.getElementById("status-filter");
  const confidenceFilter = document.getElementById("confidence-filter");
  const usesFilterMenu = document.getElementById("uses-filter-menu");
  const stateZoneToggle = document.getElementById("show-state-zones");

  if (filterPanel) {
    filterPanel.addEventListener("click", handleFilterResetAction);
  }



  if (statusFilter) {
    statusFilter.addEventListener("change", function () {
      setStatusFilter(this.value ? [this.value] : []);
      updateFilterControls();
    });
  }

  if (confidenceFilter) {
    confidenceFilter.addEventListener("change", function () {
      setConfidenceFilter(this.value ? [this.value] : []);
      updateFilterControls();
    });
  }

  buildUsesFilterOptions();

  if (usesFilterMenu) {
    usesFilterMenu.addEventListener("toggle", updateFilterHeaderHeight);
  }

  if (stateZoneToggle) {
    stateZoneToggle.addEventListener("change", function () {
      updateMapLayerSummary();
      updateFilterHeaderHeight();
    });
  }

  updateFilterControls();
  updateMapLayerSummary();
}

function handleFilterResetAction(event) {
  const clickedElement =
    event.target instanceof Element ? event.target : event.target.parentElement;

  if (!clickedElement) {
    return;
  }

  if (clickedElement.closest("#clear-category-filters")) {
    setAllFilters(true);
    renderCategoryList();
    updateFilterControls();
    return;
  }

  if (clickedElement.closest("#clear-all-filters")) {
    resetAllFilters();
    renderCategoryList();
    updateFilterControls();
  }
}

function buildUsesFilterOptions() {
  const usesOptionsContainer = document.getElementById("uses-filter-options");

  if (!usesOptionsContainer) {
    return;
  }

  usesOptionsContainer.innerHTML = "";

  getUseOptions().forEach((use) => {
    const label = document.createElement("label");
    label.className = "uses-filter-option";

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.value = use.id;
    checkbox.addEventListener("change", function () {
      const selectedUses = Array.from(
        usesOptionsContainer.querySelectorAll("input:checked")
      ).map((input) => input.value);

      setUsesFilter(selectedUses);
      updateFilterControls();
    });

    const text = document.createElement("span");
    text.textContent = use.label;

    label.appendChild(checkbox);
    label.appendChild(text);
    usesOptionsContainer.appendChild(label);
  });
}

function initializeFilterDisclosures() {
  const disclosureState = loadFilterDisclosureState();

  [
    ["account", "account-disclosure"],
    ["server", "server-disclosure"],
    ["quickFilters", "quick-filters-disclosure"],

  ].forEach(([key, elementId]) => {
    const disclosure = document.getElementById(elementId);

    if (!disclosure) {
      return;
    }

    disclosure.open = Boolean(disclosureState[key]);
    disclosure.addEventListener("toggle", function () {
      saveFilterDisclosureState({
        ...loadFilterDisclosureState(),
        [key]: disclosure.open,
      });
      updateFilterHeaderHeight();
    });
  });
}

function loadFilterDisclosureState() {
  try {
    const state = JSON.parse(
      localStorage.getItem(FILTER_DISCLOSURE_STORAGE_KEY) || "{}"
    );
    return state && typeof state === "object" && !Array.isArray(state) ? state : {};
  } catch (error) {
    return {};
  }
}

function saveFilterDisclosureState(disclosureState) {
  try {
    localStorage.setItem(
      FILTER_DISCLOSURE_STORAGE_KEY,
      JSON.stringify(disclosureState)
    );
  } catch (error) {
    console.warn("Filter disclosure state could not be saved.", error);
  }
}

function initializeStateFilterControl() {
  buildStateFilterDropdown("state-filter", getStateFilter());

  const stateFilter = document.getElementById("state-filter");

  if (!stateFilter) {
    return;
  }

  stateFilter.addEventListener("change", function () {
    setStateFilter(this.value);
    updateFilterControls();
  });
}

function updateFilterControls() {
  const filterState = getActiveFilterState();
  document.getElementById("character-filter-control").hidden = !hasServerCharacters();
  document.getElementById("character-filter").disabled = !hasServerCharacters();
  document.getElementById("character-filter").value = hasServerCharacters() ? filterState.character || "" : "";
  const stateFilter = document.getElementById("state-filter");
  const statusFilter = document.getElementById("status-filter");
  const confidenceFilter = document.getElementById("confidence-filter");

  if (stateFilter) {
    stateFilter.value = filterState.state || "";
  }

  if (statusFilter) {
    statusFilter.value = filterState.statuses[0] || "";
  }

  if (confidenceFilter) {
    confidenceFilter.value = filterState.confidences[0] || "";
  }

  updateUsesFilterControl(filterState.uses);
  updateActiveFiltersSummary(filterState);
  updateFilterHeaderHeight();
}

function updateUsesFilterControl(activeUses) {
  const usesOptionsContainer = document.getElementById("uses-filter-options");
  const usesSummary = document.getElementById("uses-filter-summary");
  const activeUseSet = new Set(activeUses || []);

  if (usesOptionsContainer) {
    usesOptionsContainer
      .querySelectorAll("input[type='checkbox']")
      .forEach((checkbox) => {
        checkbox.checked = activeUseSet.has(checkbox.value);
      });
  }

  if (!usesSummary) {
    return;
  }

  const labels = getUseLabels(activeUses);
  usesSummary.textContent =
    labels.length > 0 ? labels.join(", ") : "Any Uses";
}

function updateActiveFiltersSummary(filterState = getActiveFilterState()) {
  const quickFilterSummary = document.getElementById("quick-filter-summary");

  if (!quickFilterSummary) {
    return;
  }

  const activeItems = [];
  if (hasServerCharacters() && filterState.character) activeItems.push(["Character", filterState.character === "jim" ? "Jim" : "Tom"]);

  if (filterState.state) {
    activeItems.push(["State", getStateName(filterState.state) || "Unknown"]);
  }

  if (filterState.statuses.length > 0) {
    activeItems.push([
      "Status",
      filterState.statuses
        .map((status) => FILTER_STATUS_LABELS[status] || status)
        .join(", "),
    ]);
  }

  if (filterState.confidences.length > 0) {
    activeItems.push([
      "Confidence",
      filterState.confidences
        .map((confidence) => FILTER_CONFIDENCE_LABELS[confidence] || confidence)
        .join(", "),
    ]);
  }

  if (filterState.uses.length > 0) {
    activeItems.push(["Uses", getUseLabels(filterState.uses).join(", ")]);
  }

  if (hasCategoryTypeFilterRestrictions(filterState)) {
    activeItems.push(["Categories", "Custom"]);
  }

  if (activeItems.length === 0) {
    quickFilterSummary.textContent = "None";
    quickFilterSummary.classList.add("empty");
    return;
  }

  quickFilterSummary.classList.remove("empty");
  quickFilterSummary.textContent = activeItems
    .map(([label, value]) => `${label}: ${value}`)
    .join(" · ");
}

function updateMapLayerSummary() {
  const mapLayerSummary = document.getElementById("map-layer-summary");
  const stateZoneToggle = document.getElementById("show-state-zones");

  if (!mapLayerSummary || !stateZoneToggle) {
    return;
  }

  const summaryItems = [];

  if (stateZoneToggle.checked) {
    summaryItems.push("Zones On");
  }

  if (typeof getCandidateLayerSummary === "function") {
    const candidateSummary = getCandidateLayerSummary();

    if (candidateSummary && candidateSummary !== "Locations Off") {
      summaryItems.push(candidateSummary);
    }
  }

  mapLayerSummary.textContent =
    summaryItems.length > 0 ? summaryItems.join(" · ") : "Layers Off";
  mapLayerSummary.classList.toggle("empty", summaryItems.length === 0);
}

function hasCategoryTypeFilterRestrictions(filterState = getActiveFilterState()) {
  return CATEGORIES.some((category) => {
    const types = TYPE_DATA[category.id] || [];
    const activeTypes = filterState.types[category.id] || [];

    if (!filterState.categories.includes(category.id)) {
      return true;
    }

    return activeTypes.length !== types.length;
  });
}

function initializeMarkerBackupControls() {
  document
    .getElementById("export-markers-btn")
    .addEventListener("click", exportMarkersToFile);

  document
    .getElementById("import-markers-btn")
    .addEventListener("click", function () {
      document.getElementById("import-markers-file").click();
    });

  document
    .getElementById("import-markers-file")
    .addEventListener("change", importMarkersFromFile);
}

async function exportMarkersToFile() {
  let exportText;
  try {
    const backup = createMarkerExport(getMarkersForExport());
    backup.fenceTracking = await exportFenceTracking();
    exportText = JSON.stringify(backup, null, 2);
  } catch (error) { alert(error.message); return; }
  const fileBlob = new Blob([exportText], { type: "application/json" });
  const downloadUrl = URL.createObjectURL(fileBlob);
  const downloadLink = document.createElement("a");

  downloadLink.href = downloadUrl;
  downloadLink.download = getMarkerExportFilename();
  document.body.appendChild(downloadLink);
  downloadLink.click();
  downloadLink.remove();
  URL.revokeObjectURL(downloadUrl);

  updateMarkerStats();
}

async function importMarkersFromFile(event) {
  if (!canEditServer()) { event.target.value = ""; return; }
  const fileInput = event.target;
  const selectedFile = fileInput.files[0];
  const targetServer = getActiveServer();

  if (!selectedFile) {
    return;
  }

  try {
    const importResult = parseMarkerImportFile(await selectedFile.text());

    if (serverSwitching || targetServer.id !== activeServerId) return;

    if (!importResult.ok) {
      alert(importResult.message);
      return;
    }

    if (importResult.fenceTracking && importResult.server.id !== activeServerId) {
      alert("Fence history belongs to another server. Select its original server before importing."); return;
    }
    const importMode = await requestImportMode();

    if (!canEditServer() || !importMode || serverSwitching || targetServer.id !== activeServerId) {
      return;
    }

    if (!confirm(
      'Import ' + importResult.markers.length + ' markers from "' + importResult.server.name +
      '" (' + importResult.server.id + ') into "' + targetServer.name + '" (' + targetServer.id + ')?\n' +
      (importMode === 'replace' ? 'This replaces ALL existing markers on the destination server.' : 'This merges new marker IDs into the destination server; existing IDs are kept.')
    )) return;

    if (importResult.fenceTracking) await importFenceTracking(importResult.fenceTracking);
    const importSummary =
      importMode === "replace"
        ? await replaceMarkers(importResult.markers)
        : await mergeMarkers(importResult.markers);

    alert(
      `Imported ${importSummary.imported} marker(s).` +
        (importSummary.skipped
          ? ` Skipped ${importSummary.skipped} duplicate marker(s).`
          : "")
    );
    renderCategoryList();
    updateMarkerStats();
  } catch (error) {
    console.warn("Marker import failed.", error);
    alert("Import did not finish: " + error.message + " Review the current markers and Fence history before retrying.");
  } finally {
    fileInput.value = "";
  }
}

function requestImportMode() {
  const dialog = document.getElementById("import-mode-dialog");
  const form = document.getElementById("import-mode-form");
  const closeButton = document.getElementById("import-mode-close");
  const cancelButton = document.getElementById("import-mode-cancel");

  dialog.classList.remove("hidden");

  return new Promise((resolve) => {
    function closeDialog(importMode = null) {
      dialog.classList.add("hidden");
      form.removeEventListener("submit", handleSubmit);
      closeButton.removeEventListener("click", handleCancel);
      cancelButton.removeEventListener("click", handleCancel);
      resolve(importMode);
    }

    function handleSubmit(event) {
      event.preventDefault();

      const selectedMode = form.querySelector(
        "input[name='import-mode']:checked"
      );

      closeDialog(selectedMode ? selectedMode.value : null);
    }

    function handleCancel() {
      closeDialog(null);
    }

    form.addEventListener("submit", handleSubmit);
    closeButton.addEventListener("click", handleCancel);
    cancelButton.addEventListener("click", handleCancel);
  });
}

function renderCategoryList() {
  const list = document.getElementById("category-list");
  list.innerHTML = "";

  const priority = id => id === "npcs" ? 0 : id === "hidden" ? 1 : 2;
  const filterCategories = [...CATEGORIES].sort((a, b) => priority(a.id) - priority(b.id));
  filterCategories.forEach((category) => {
    const types = TYPE_DATA[category.id] || [];
    const isExpanded = expandedCategoryFilters.has(category.id);

    list.appendChild(createCategoryFilter(category, types, isExpanded));
  });

  updateActiveFiltersSummary();
  updateFilterHeaderHeight();
}

function createCategoryFilter(category, types, isExpanded) {
  const categoryItem = document.createElement("div");
  categoryItem.className = "category-filter";

  const categoryRow = document.createElement("div");
  categoryRow.className = "category-filter-row";

  const categoryState = getCategoryFilterState(category.id);
  const categoryCheckbox = createCheckbox({
    className: "category-checkbox",
    checked: categoryState.checked,
    indeterminate: categoryState.indeterminate,
    onChange: (checked) => {
      setCategoryAndTypeFilters(category.id, checked);
      renderCategoryList();
      updateFilterControls();
    },
  });

  const categoryToggle = document.createElement("button");
  categoryToggle.type = "button";
  categoryToggle.className = "category-filter-toggle";
  categoryToggle.setAttribute("aria-expanded", String(isExpanded));
  categoryToggle.textContent = `${isExpanded ? "v" : ">"} ${category.name}`;

  categoryRow.appendChild(categoryCheckbox);
  categoryRow.appendChild(categoryToggle);
  categoryItem.appendChild(categoryRow);

  const typeList = document.createElement("div");
  typeList.className = isExpanded
    ? "type-filter-list"
    : "type-filter-list hidden";

  appendGroupedTypeFilters(typeList, category.id, types);

  categoryToggle.addEventListener("click", function () {
    toggleCategoryExpansion(category.id, categoryToggle, typeList, category);
  });

  categoryItem.appendChild(typeList);

  return categoryItem;
}

function appendGroupedTypeFilters(typeList, categoryId, types) {
  const groupedTypes = getGroupedTypesForDropdown(types, categoryId);

  groupedTypes.forEach((groupData) => {
    if (groupData.group) {
      const groupHeading = document.createElement("div");
      groupHeading.className = "type-filter-group-heading";
      groupHeading.textContent = groupData.group.name;
      typeList.appendChild(groupHeading);
    }

    groupData.types.forEach((type) => {
      typeList.appendChild(createTypeFilter(categoryId, type));
    });
  });
}

function createTypeFilter(categoryId, type) {
  const typeLabel = document.createElement("label");
  typeLabel.className = "type-filter-label";

  const typeCheckbox = createCheckbox({
    checked: isTypeFilterActive(categoryId, type.id),
    onChange: (checked) => {
      setTypeFilter(categoryId, type.id, checked);
      renderCategoryList();
      updateFilterControls();
    },
  });

  const typeName = document.createElement("span");
  typeName.textContent = type.name;

  typeLabel.appendChild(typeCheckbox);
  typeLabel.insertAdjacentHTML(
    "beforeend",
    createTypeGroupIconHtml(categoryId, type.id, "type-filter-icon")
  );
  typeLabel.appendChild(typeName);

  return typeLabel;
}

function createCheckbox({ className = "", checked, indeterminate, onChange }) {
  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.className = className;
  checkbox.checked = checked;
  checkbox.indeterminate = Boolean(indeterminate);

  checkbox.addEventListener("change", function () {
    onChange(this.checked);
  });

  return checkbox;
}

function toggleCategoryExpansion(categoryId, toggle, typeList, category) {
  const isExpanded = expandedCategoryFilters.has(categoryId);

  if (isExpanded) {
    expandedCategoryFilters.delete(categoryId);
    typeList.classList.add("hidden");
  } else {
    expandedCategoryFilters.add(categoryId);
    typeList.classList.remove("hidden");
  }

  const nextExpanded = !isExpanded;
  toggle.setAttribute("aria-expanded", String(nextExpanded));
  toggle.textContent = `${nextExpanded ? "v" : ">"} ${category.name}`;
}

function clearAddMarkerMode() {
  currentMode = MODES.BROWSE;

  const addMarkerButton = document.getElementById("add-marker-btn");
  addMarkerButton.classList.remove("active");
}

async function initializeMarkerDetailsPanel() {
  await buildCategoryDropdown("edit-marker-category");

  const initialCategory = document.getElementById("edit-marker-category").value;
  const initialAnimalGroup = await buildAnimalGroupDropdown(
    "edit-marker-animal-group",
    initialCategory
  );
  await buildTypeDropdown(
    "edit-marker-type",
    initialCategory,
    null,
    initialAnimalGroup
  );
  updateTypeIconPreview(
    "edit-marker-type-icon",
    initialCategory,
    document.getElementById("edit-marker-type").value
  );
  updateTypeGroupHelper(
    "edit-marker-type-group",
    initialCategory,
    document.getElementById("edit-marker-type").value
  );

  document
    .getElementById("edit-marker-category")
    .addEventListener("change", async function () {
      buildMarkerStatusDropdown("edit-marker-status", this.value, document.getElementById("edit-marker-status").value);
      const animalGroupId = await buildAnimalGroupDropdown(
        "edit-marker-animal-group",
        this.value
      );
      await buildTypeDropdown(
        "edit-marker-type",
        this.value,
        null,
        animalGroupId
      );
      const selectedType = document.getElementById("edit-marker-type").value;
      updateTypeIconPreview(
        "edit-marker-type-icon",
        this.value,
        selectedType
      );
      updateTypeGroupHelper(
        "edit-marker-type-group",
        this.value,
        selectedType
      );
      renderTemplateFields("edit-marker-template-fields", this.value, {
        notes: "",
        dangerRadius: DEFAULT_DANGER_RADIUS,
        fields: {},
        templateData: {},
      }, selectedType);
    });

  document
    .getElementById("edit-marker-animal-group")
    .addEventListener("change", async function () {
      const categoryId = document.getElementById("edit-marker-category").value;

      await buildTypeDropdown("edit-marker-type", categoryId, null, this.value);
      const selectedType = document.getElementById("edit-marker-type").value;
      updateTypeIconPreview(
        "edit-marker-type-icon",
        categoryId,
        selectedType
      );
      updateTypeGroupHelper(
        "edit-marker-type-group",
        categoryId,
        selectedType
      );
      renderTemplateFields(
        "edit-marker-template-fields",
        categoryId,
        getMarkerById(selectedMarkerId) || {},
        selectedType
      );
    });

  document
    .getElementById("edit-marker-type")
    .addEventListener("change", function () {
      updateTypeIconPreview(
        "edit-marker-type-icon",
        document.getElementById("edit-marker-category").value,
        this.value
      );
      updateTypeGroupHelper(
        "edit-marker-type-group",
        document.getElementById("edit-marker-category").value,
        this.value
      );
      renderTemplateFields(
        "edit-marker-template-fields",
        document.getElementById("edit-marker-category").value,
        getMarkerById(selectedMarkerId) || {},
        this.value
      );
    });

  document
    .getElementById("edit-marker-state")
    .addEventListener("change", updateEditMarkerStateHelper);

  document
    .getElementById("edit-marker-game-vector")
    .addEventListener("input", function () {
      validateGameVectorField(
        "edit-marker-game-vector",
        "edit-marker-game-vector-error"
      );
    });

  document
    .getElementById("marker-details-form")
    .addEventListener("submit", async function (event) {
      event.preventDefault();

      if (!selectedMarkerId) {
        return;
      }

      const categoryId = document.getElementById("edit-marker-category").value;
      const typeId = document.getElementById("edit-marker-type").value;
      const existingMarker = getMarkerById(selectedMarkerId);

      if (!existingMarker) {
        return;
      }

      const templateValues = collectTemplateFieldValues(
        "edit-marker-template-fields",
        categoryId,
        typeId
      );
      const hasTemplateNotes = Object.prototype.hasOwnProperty.call(
        templateValues.shared,
        "notes"
      );
      const stateAuto = getStateIdForCoordinates(
        existingMarker.x,
        existingMarker.y
      );
      const selectedState = document.getElementById("edit-marker-state").value;
      const worldPositionResult = getWorldPositionFromField(
        "edit-marker-game-vector",
        "edit-marker-game-vector-error"
      );

      if (!worldPositionResult.ok) {
        return;
      }

      const markerUpdates = {
        name: document.getElementById("edit-marker-name").value.trim(),
        category: categoryId,
        type: typeId,
        status: document.getElementById("edit-marker-status").value,
        confidence: document.getElementById("edit-marker-confidence").value,
        knownBy: getKnownByFromControl("edit-marker-known-by"),
        state: selectedState,
        stateAuto,
        stateOverride: selectedState !== "" && selectedState !== stateAuto,
        uses: normalizeUses(templateValues.shared.uses),
        notes: hasTemplateNotes
          ? templateValues.shared.notes
          : (existingMarker && existingMarker.notes) || "",
        ...collectItemDiscoveryValues("edit-marker", existingMarker),
        fields: templateValues.templateData,
        templateData: templateValues.templateData,
        dangerRadius: getDangerRadiusValue(
          categoryId,
          templateValues.shared.dangerRadius,
          { ...existingMarker, category: categoryId, type: typeId }
        ),
      };

      if (worldPositionResult.worldPosition) {
        markerUpdates.worldPosition = worldPositionResult.worldPosition;
      } else {
        markerUpdates.worldPosition = null;
      }

      await updateMarker(selectedMarkerId, markerUpdates);
      saveLastUsedMarkerDefaults({
        foundBy: markerUpdates.foundBy,
      });
    });

  document
    .getElementById("edit-marker-delete")
    .addEventListener("click", async function () {
      if (!selectedMarkerId) {
        return;
      }

      if (confirm("Delete this marker?")) {
        await deleteMarker(selectedMarkerId);
      }
    });

  document
    .getElementById("edit-marker-move")
    .addEventListener("click", enterMoveMarkerMode);

  document
    .getElementById("edit-marker-cancel-move")
    .addEventListener("click", cancelMoveMarkerMode);
}

async function renderMarkerDetails(markerData) {
  const shareButton = document.getElementById("copy-location-link");
  if (shareButton) {
    shareButton.disabled = !markerData;
    shareButton.hidden = !markerData;
  }
  const fenceDetails = document.getElementById("fence-marker-details");
  if (fenceDetails && typeof fenceMarkerHtml === "function") fenceDetails.innerHTML = fenceMarkerHtml(markerData);
  const detailsSection = document.getElementById("marker-details-section");
  const empty = document.getElementById("marker-details-empty");
  const form = document.getElementById("marker-details-form");

  if (!markerData) {
    cancelMoveMarkerMode();
    detailsSection.classList.add("no-marker-selected");
    empty.style.display = "block";
    form.classList.add("hidden");
    return;
  }

  detailsSection.classList.remove("no-marker-selected");
  empty.style.display = "none";
  form.classList.remove("hidden");

  document.getElementById("edit-marker-name").value = markerData.name;
  document.getElementById("edit-marker-known-by").value = getKnownByControlValue(markerData);
  buildMarkerStatusDropdown("edit-marker-status", markerData.category, markerData.status);
  document.getElementById("edit-marker-confidence").value =
    markerData.confidence || "guess";
  populateItemDiscoveryFields("edit-marker", markerData);

  const itemDiscoverySection = document.getElementById(
    "edit-item-discovery-section"
  );

  if (itemDiscoverySection) {
    itemDiscoverySection.open = markerHasItemDiscoveryData(markerData);
  }

  await buildCategoryDropdown("edit-marker-category", markerData.category);
  const animalGroupId = await buildAnimalGroupDropdown(
    "edit-marker-animal-group",
    markerData.category,
    getTypeGroupIdForType(markerData.category, markerData.type)
  );
  await buildTypeDropdown(
    "edit-marker-type",
    markerData.category,
    markerData.type,
    animalGroupId
  );
  updateTypeIconPreview(
    "edit-marker-type-icon",
    markerData.category,
    document.getElementById("edit-marker-type").value
  );
  updateTypeGroupHelper(
    "edit-marker-type-group",
    markerData.category,
    document.getElementById("edit-marker-type").value
  );

  renderTemplateFields(
    "edit-marker-template-fields",
    markerData.category,
    markerData,
    markerData.type
  );
  document.getElementById("edit-marker-x-display").textContent = markerData.x;
  document.getElementById("edit-marker-y-display").textContent = markerData.y;
  document.getElementById("edit-marker-game-vector").value = formatGameVector(
    markerData.worldPosition
  );
  validateGameVectorField(
    "edit-marker-game-vector",
    "edit-marker-game-vector-error"
  );
  buildStateDropdown("edit-marker-state", markerData.state);
  updateEditMarkerStateHelper();
  applyServerReadOnlyUI();
}

function updateEditMarkerStateHelper() {
  const stateSelect = document.getElementById("edit-marker-state");
  const stateHelper = document.getElementById("edit-marker-state-helper");

  if (!stateSelect || !stateHelper || !selectedMarkerId) {
    return;
  }

  const markerData = getMarkerById(selectedMarkerId);

  if (!markerData) {
    stateHelper.textContent = "";
    stateHelper.classList.add("hidden");
    return;
  }

  const stateAuto = getStateIdForCoordinates(markerData.x, markerData.y);
  const selectedState = stateSelect.value;

  if (selectedState && selectedState !== stateAuto) {
    stateHelper.textContent = `Auto-detected: ${getStateName(stateAuto) || "Unknown"}`;
    stateHelper.classList.remove("hidden");
  } else {
    stateHelper.textContent = "";
    stateHelper.classList.add("hidden");
  }
}

function enterMoveMarkerMode() {
  if (!canEditServer()) return;
  if (!getSelectedMarkerId()) {
    return;
  }

  currentMode = MODES.MOVE_MARKER;
  updateMoveMarkerModeUI();
}

function cancelMoveMarkerMode() {
  if (currentMode === MODES.MOVE_MARKER) {
    currentMode = MODES.BROWSE;
  }

  updateMoveMarkerModeUI();
}

function updateMoveMarkerModeUI() {
  const detailsSection = document.getElementById("marker-details-section");
  const moveButton = document.getElementById("edit-marker-move");
  const cancelButton = document.getElementById("edit-marker-cancel-move");
  const isMoving = currentMode === MODES.MOVE_MARKER;

  if (!detailsSection || !moveButton || !cancelButton) {
    return;
  }

  detailsSection.classList.toggle("move-marker-active", isMoving);
  document.body.classList.toggle("move-marker-mode", isMoving);
  moveButton.classList.toggle("active", isMoving);
  cancelButton.classList.toggle("hidden", !isMoving);
  moveButton.textContent = isMoving ? "Click Map To Move" : "Move Marker";
}

function updateMarkerStats() {
  const total = document.getElementById("marker-count-total");

  if (total) {
    total.textContent = markers.length;
  }

  const visible = document.getElementById("marker-count-visible");

  if (visible) {
    visible.textContent = getVisibleMarkerCount();
  }
}
