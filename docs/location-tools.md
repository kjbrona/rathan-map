# Location tools — v1.3.81

## Share a location

Select a marker and choose **Copy Location Link**, or right-click it and choose that action. The link contains the current site's address, server ID and marker ID. A recipient opens that server and marker, including archived servers in read-only mode. A copied link does not grant editing access or include marker notes in its URL.

The linked marker is temporarily shown even if category, character or Fence filters would hide it. Saved filters remain unchanged; changing filters ends the exception. Selecting another server removes the link parameters. Missing/unsynced markers or unavailable server profiles display a message rather than choosing a same-ID marker on another server. Local-only markers and profiles must be synced before other browsers can resolve their links. Links copied on a localhost preview point to that preview; use the live site for group sharing.

## Possible duplicates

The Add Marker form warns if a marker of the same category and type is within **50 map image units**. These are map coordinates, not game metres. Moving a marker or changing its category/type runs the same check. The check covers the active server's loaded markers, including ones hidden by filters, and excludes the marker itself.

Cancel leaves an add form open, or leaves an existing marker unchanged. Choose **Save anyway** in the confirmation to allow genuinely distinct nearby spots. Different marker types are not duplicates. Imports retain their existing ID-based merge/replacement behavior and do not open proximity prompts for each imported record. The warning is advisory and cannot guarantee another editor will not simultaneously add a marker.

## Undo / Recover Markers

Expand **Management → Undo / Recover Markers**. Each entry shows an edit or deletion, its marker name and time. Choose **Recover** and confirm the named server. An edit restores previous values/coordinates; a deletion restores the original marker ID and metadata. Related same-type herb updates are recovered together.

- Records are kept **in this browser, separately per server**, across reloads. The latest 30 actions are retained; older entries are automatically replaced. They are not shared across devices or included in normal marker exports/server archives. Clearing site/browser storage removes these records.
- Editors can recover only on active servers. Signed-out viewers and archived servers remain read-only.
- Online recovery checks the current cloud records inside a transaction. If any affected marker changed since the recorded action, recovery stops instead of overwriting newer work. A restored deletion will not replace a reused marker ID.
- With pending offline data or unavailable Firebase, recovery checks the local state and saves locally. **Sync Local Markers** remains an explicit action. Its existing confirmation explains that local versions overwrite matching cloud IDs; offline recovery cannot verify other players' newer cloud work.
- If a recovery snapshot cannot be saved (for example, storage is full), the edit/deletion is cancelled. Export a backup before clearing storage.
- Creation, bulk import/replacement, server archive operations, Fence sightings and Fence resets are not undo entries. Use existing backups and Fence history for those operations. Restoring a Fence marker does not reset or rewrite Fence tracking.
- Recovery is an extra safety net, not a substitute for exported backups. Completed entries are marked Recovered and cannot be applied twice through the UI.

No Firebase rules changes or new cloud collections are required. No production data was used by the automated tests.

## Verification

`node tests/marker-tools.test.cjs` covers URL routing, cloud profile discovery, manual switching, duplicate radius/type checks, edit/deletion restoration, original metadata, concurrent cloud changes, archive guards, pending offline recovery, per-server separation, storage failure and retention.

`node tests/server-archives.browser.cjs` invokes the new location-tools browser checks alongside existing UI checks: duplicate cancel/override, recovery buttons, clipboard links, a fresh signed-out shared view, hidden filters and manual server switching. It uses local fixtures and blocks external traffic.
