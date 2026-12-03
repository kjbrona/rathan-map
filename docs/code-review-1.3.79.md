# Repository review — December 3, 2026

Reviewed the first-party browser modules, HTML/CSS integration, catalogs and icon references, persistence and import paths, server lifecycle, authentication guards, Fence tracking, local preview, and supporting survey/calibration tooling. This is a source and local regression review, not certification of the deployed Firebase project or a complete security audit of vendored libraries.

## Fixed

- Normal marker create/edit/move operations unnecessarily replaced the entire collection. They now upsert the affected marker and same-type herbs whose shared fields are synchronized. Tests demonstrate that remote-only markers and newer unrelated remote edits survive. Merge imports now write only new IDs, preserving newer existing cloud records; explicit replacement imports retain their existing replacement behavior.
- Ordinary edits/deletes with pending offline data no longer upload a whole stale collection on reconnect. They remain local until the user confirms **Sync Local Markers**. That existing sync retains cloud-only markers and does not propagate local deletions. The status label now explicitly reports pending cloud saves.
- Bulk marker saves now use the same 400-operation batch convention as archive restoration. Upserts skip the collection-wide read. Multi-batch operations are not atomic; failures retain the complete pending local snapshot for recovery/export.
- Independent catalogs load concurrently. Fence history is indexed once per immutable tracking snapshot, avoiding a full-history scan for every displayed marker/filter/popup. History and reset/correction behavior remain unchanged.
- Import validation rejects duplicate IDs and invalid markers before destructive replacement, rather than silently filtering them out.
- Legacy survey decisions no longer re-hide points after an explicit restore-to-empty decision. Counts ignore deleted IDs absent from the current survey dataset.
- Removed unused category/state/template helpers, the duplicate category-toggle helper, unused context-menu marker state, the empty promotion hook, duplicate filter pointer/click processing and duplicate Escape handling. Corrected the old layer-summary label check and malformed disclosure-state handling.
- Replaced misleading historic JS file-version banners with a reference to the authoritative config. Version/cache keys and changelog are now 1.3.79.

## Intentionally retained

- Legacy Rosalita storage keys, export application identifier, marker/type aliases and saved character assignments protect existing data. Hidden character inputs still carry those assignments during edits.
- The old Fence `rotationId` and schedule fields and boundary validator are required to read historical backups. They no longer trigger automatic resets.
- Calibration console functions and Python survey tools are maintainer tooling, not orphaned app features. Historical datasets, backups, old icon assets and vendor files were not deleted solely because the current page does not reference them. Data-generating Python workflows were not executed because they overwrite reviewed survey outputs.
- Existing persisted disclosure/filter keys remain readable. The active Server profile remains fixed for a page session; switching reloads the page to isolate asynchronous operations.

## Configuration and remaining limitations

1. **Rules mismatch resolved.** After this review, the owner supplied the current live rules on December 3, 2026; they already contained Fence tracking permissions. The repository's `firestore.rules` now matches that supplied configuration, apart from an updated Fence comment. The separate Fence rules file is a reference excerpt. No live rules, Authentication settings, App Check settings, or production data were changed; deployed behavior was not independently tested.
2. The default landing server and initial Fence eligibility are resolved by the name **Ranch Roleplay**. Renaming that profile can affect default selection and initial eligibility. This is existing behavior, not a general configurable default-server feature.
3. Normal edits to the *same marker* still use last-write-wins. Whole-dataset replacement imports and complete archive restores are deliberate overwrite operations; large restores/imports span batches and are not globally atomic. Review/export backups before these operations. Offline sync likewise replaces matching IDs with local versions after confirmation.
4. Marker rendering still rebuilds visible Leaflet markers on filter/selection changes. Fence indexing reduces history processing, but very large maps may warrant incremental rendering or clustering after profiling a representative dataset. No claim is made about a production-scale frame rate.
5. Fence history remains one document with the existing 750,000-byte safety cap; it is never silently trimmed. Longer-term growth requires a separately planned history-storage change.
6. Survey decisions and local fallback data are browser-local and server-scoped. Archive exports include them, but they do not automatically synchronize across browsers. Archived data remains read-only.
7. Browser tests use mocked Firebase and isolated storage. They do not validate real Google login, deployed rules, live network outages, or all mobile layouts. Vendor dependencies were not upgraded speculatively.

## Verification

- All first-party JavaScript parses. HTML IDs and local referenced assets/cache versions checked.
- All 10 categories, 121 marker types and 50 group-icon paths validated, with unique IDs and valid group references.
- New regression: `node tests/repository-audit.test.cjs` verifies scoped edits, shared herbs, unrelated cloud data, pending offline edits, malformed imports, 805 writes split into 400/400/5, and survey recovery.
- Existing suites pass: auth, landing server, local preview, server profiles, server archives and Fence tracking.
- Isolated Edge/Playwright suites pass: Fence UI/actions/reset/history/export/import; Hidden/NPC controls/icons/search/storage; sidebar Save reachability; archive/read-only/restore; startup with stalled, denied and connected mocked Firestore.

Changes are local repository changes and require normal review/deployment to reach the live site.
