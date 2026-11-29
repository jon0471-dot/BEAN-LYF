# SQLite evaluation — provisional JSON snapshots retained

SQLite remains the intended authoritative store (see `DATABASE_DESIGN.md`).
This note records why the current implementation keeps provisional JSON
snapshots instead, and what must happen before SQLite is adopted.

## Current state

Creature drafts are stored as numbered JSON snapshots under
`user://creature_drafts/<entity-uuid>/snapshot_*.json` with:

- revision conflict detection (stale saves are rejected),
- atomic temp-file-then-rename promotion,
- retention of every snapshot (no silent overwrite),
- damaged-latest blocking (saving is disabled rather than replacing data),
- portable JSON export/import with validation and round-trip tests.

This is **not** the planned relational entity database. It has no foreign
keys, no multi-record transactions, and no query layer.

## Why SQLite is not integrated yet

Godot 4.7.2 standard has no built-in SQLite driver. Using SQLite requires a
GDExtension binding (for example a community `godot-sqlite` build), which
means shipping native binaries per platform. That raises unresolved
questions that must be answered before adoption:

- **Source and licence:** which binding, which version, what licence, and
  whether its SQLite amalgamation version is acceptable.
- **Windows compatibility:** the binding must be built and tested for the
  Windows x86-64 target with the official Godot 4.7.2 export templates.
  No such binary has been obtained or tested here.
- **Binary provenance:** no unverified placeholder DLLs are shipped. Any
  native binary must be checksum-verified against its official release.
- **Migration safety:** existing JSON snapshots must be migrated with UUIDs
  preserved, every record validated, and a verified backup taken first.
  No migration is implemented.
- **Durability:** transactions, foreign keys, WAL mode, interruption and
  power-loss behaviour must be tested on the target filesystem before any
  durability claim is made.

None of these have been verified. Shipping an untested binding would be
worse than the current honest provisional store.

## Backup verification (available now)

Full user-data backup remains manual (close the app, copy the `BEAN LYF`
directory), but copy fidelity can now be checked with:

```sh
python3 tools/verify_backup.py /path/to/backup-copy
python3 tools/verify_backup.py /path/to/restored-copy --manifest /path/to/backup-copy/SHA256SUMS.txt
```

The tool writes and verifies SHA-256 manifests. It proves the copy matches,
not that restoration works; test restoration on a disposable profile by
launching BEAN LYF against the restored copy.

## Decision

Keep JSON snapshots as the provisional store. Revisit SQLite when a binding
meets the criteria above and passes interruption, concurrency, migration
and Windows tests. Do not claim durability beyond what has been tested.
