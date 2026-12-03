# Fence Search — v1.3.80

Fence movements have no schedule. Current and Not Found statuses stay in place until someone changes them or an editor chooses **Start New Search / Reset Statuses**. The confirmation names the active server; the reset applies to everyone viewing that server. Known spawn locations, observations, corrections, and contributor history remain saved.

**Fence Found Here** designates the current location and sets other known locations to Not Found. These derived statuses explain that the Fence was confirmed elsewhere; they do not invent visits or contributor records. Unconfirmed candidate locations are unchanged. A later individual status update overrides this result; correcting the sighting removes its derived effect. Starting a new search clears both explicit and derived statuses.

Tracking still uses the existing per-server `servers/{serverId}/rotatingNpcs/fence` document and server-scoped local cache. Updates and resets use the existing online transaction. Reset revision checks prevent clearing observations submitted during confirmation. Offline tracking remains read-only.

The schema retains version 1 and historical `schedule` and `rotationId` fields for backup compatibility. New `mode`, `searchId`, and `searches` fields identify manual searches. Legacy data continues its last recorded search in memory, without modifying observation IDs or dates; the next explicit save persists this extension. No destructive migration or automatic cloud write occurs. Imports, exports, and archives preserve search history. Existing document size limits remain in effect.

Reload older open tabs after deployment so all editors use manual searches. No production security rules or data are changed by this code update.

Sidebar controls now place Server inside Management, and Quick Filters and Map Layers share the **Filters & Layers** disclosure.

The simplified interface shows known spawn status, the last confirmed location and time, and Not Found timestamps. A last sighting remains visible after a reset and is not a guarantee that the Fence is still there. Counts, contributor names/prompts, and detailed history are hidden; previous names, sightings, corrections and searches remain in stored data and backups. Detailed correction controls are no longer exposed in the interface.
