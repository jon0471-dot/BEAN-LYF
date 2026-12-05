# Foundation Phase 2 — persistence hardening (incremental, not complete)

Baseline: merged Foundation Phase 1 `e02b23d962ea0281887daef3b6387f758c8d4db0`.
M5.2.3 remains IN PROGRESS; these local deterministic checks do not accept its guest recovery matrix.

## Ownership and recovery matrix

| Store (source) | Authoritative owner and location | Write / failure boundary | Current recovery / evidence |
|---|---|---|---|
| Typed archive + catalog (`creature_catalog.gd`) | Godot; `user://creatures/<id>.json`, `catalog.json` | Archive temp/flush/rename and separate derived index rename; no cross-file atomicity, no fsync proof | This change validates outer schema/revision and catalog before write/delete; deletion publishes validated index before removing archive. Failed index publication retains archive. Interrupted removal can leave an unlisted archive; retry same ID after validating it. Concurrent writers and power loss are NOT proven. |
| Forge blueprints (`blueprint_store.gd`), life (`life_store.gd`), habitat (`env_store.gd`), projects (`creature_project_store.gd`) | Godot; numbered snapshots under `user://` | Per-store lock, temp, flush, rename; independent stores | Latest invalid snapshot blocks save; abandoned temp/lock requires explicit review; no atomic multi-store save or host power-loss guarantee. |
| Studio drafts (`imagination_draft_store.gd`) | Godot; revisioned `user://imagination_drafts` | Helper-backed no-overwrite fsync/publish; deletion currently removes files one by one | Publication preserves interrupted temp; deletion is NOT recoverably journaled; partially deleted latest can expose older revision. Do not interpret deletion as a Phase 2 guarantee. |
| Approval journal/claims (`approval_journal.gd`, `approval_recovery.gd`) | Godot; `user://approval_operations` | Unique temp, validated plan digest, sync helper, claim identity, sequential projections | Invalid intents/unknown owners preserved; not a distributed transaction with physical stores/receiver. M5.2.3 acceptance outstanding. |
| Outbox (`creature_brain_client.gd`) | Godot; `user://ai/creature-outbox` | `.tmp`/`.bak` renames, flush; missing-primary backup recovery | Primary-corrupt/backup-valid and post-promotion verification still need design and Godot tests. Do not change stable event ID/sequence/payload while repairing. |
| Cognitive brain and receipts (`creature_platform.py`) | Python; `bean-ai.sqlite3`, WAL FULL | Single `BEGIN IMMEDIATE`, brain upsert, receipt insert, COMMIT | Existing trigger test proves receipt insertion fault rolls back brain. This change validates stored duplicate response against event identity/sequence and cursor before replay. A corrupt receipt is preserved and rejected, not fabricated as success. Filesystem honoring SQLite sync is not established. |
| Conversation/memory (`memory.py`) | Python SQLite | Per-method commits, separate from creature transaction | Not a whole-creature delete or cross-store atomic backup. |
| Assets (`asset_store.gd`) and settings (`settings_store.gd`) | Godot local files | Asset bytes/meta separately; settings numbered snapshots | Metadata/asset split and settings lock/recovery are independent of approval receipt. |
| Backup copy (`verify_backup.py`) | User-supplied directory, not an authoritative store | SHA-256 manifest for copied files | This change rejects unexpected extras, includes nested manifest names, uses a synced no-overwrite manifest publication and preserves interrupted temp. Hash match means COPY FIDELITY ONLY, not coherent live snapshot or restorable creature. No restore tool is implemented. |

## Established guarantees and limits

- A malformed typed catalog cannot be treated as an empty catalog by deletion. An unsupported outer archive schema or invalid revision fails closed. Catalog staging failure keeps the archive. Archive/index are still two independent publications; an interrupted operation can leave an unlisted archive. Repeated same-ID deletion can resume while the archive remains, but no atomic cross-store deletion is claimed.
- Python duplicate replay now checks the stored response shape/contract/event/creature/sequence and current cursor; malformed receipts raise an explicit repair-required error and remain unmodified. The existing atomic brain/receipt transaction is unchanged. Python tests inject brain-insert failure and demonstrate restart/replay on a disposable SQLite database.
- Backup verifier success requires an exact set of listed files. An interrupted manifest temp blocks publication until manual review. On POSIX the manifest file and parent directory are fsynced; Windows parent-directory durability and physical power loss remain unverified. An already installed manifest is never overwritten.
- Godot `FileAccess.flush()` and rename alone do not establish power-loss durability. The existing draft/intent helper has its own POSIX sync protocol and explicit weaker Windows caveat; it does not apply automatically to catalog, outbox, life or habitat.
- No receiver receipt is proof that Godot's independent acknowledgement/outbox cleanup survived a crash. The optional local Python service remains optional for routine life simulation; no new server or storage dependency is added.

## Outstanding Phase 2 work and validation

The catalog deletion path still needs a dedicated durable tombstone/quarantine and concurrency protocol; this incremental change only removes the catalog-corruption/data-loss window and changes interruption ordering. Draft deletion, outbox `.bak` recovery, deterministic legacy memory-ID migration, coherent SQLite-plus-Godot backup/restore, full creature export/deletion and Windows durability remain deferred. They must be developed with disposable Godot and Windows fault-injection fixtures. The new catalog GDScript suite is registered but could not be run locally without a verified Godot 4.7.2 executable. No guest VM, physical power-loss or Windows-native test ran here. Do not label the entire Phase 2 complete based on this increment.

## Local verification evidence for this increment

`PYTHONDONTWRITEBYTECODE=1 python -m unittest discover -s tests -q`: 154 tests, four skipped, success. The targeted receiver and backup suites are included, including injected manifest file-sync/link/directory-sync failures. Godot 4.7.2, Windows/Pester, guest VM and physical power-loss testing did not run locally. `PYTHONDONTWRITEBYTECODE=1 python -m unittest discover -s app/tests -v`: 12 passed. Python syntax compilation of changed Python paths and `git diff --check` passed before publication.
