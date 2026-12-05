# Database design — active desktop store

The standalone desktop app uses SQLite as its authoritative local companion store through Rust and `rusqlite`.

## Current schema

- `companions`: stable UUID, name, appearance notes, personality, purpose, accent colour, active flag and timestamps.
- `activity`: append-only companion creation/activity summary with an optional companion foreign key.
- `settings`: key/value settings with update timestamp.

Foreign keys are enabled on the connection, WAL journaling is enabled, schema version is tracked through `PRAGMA user_version`, and all values are passed as bound SQL parameters. Companion creation and active selection use transactions. A partial unique index enforces at most one active companion.

## Data safety requirements

The database is stored under the operating system's application data directory, separate from the application binary. Future schema upgrades must use ordered migrations and must create a verified backup before changing or dropping data. Unknown newer schema versions must fail closed instead of being silently downgraded.

The JSON companion package is a portable export format, not a replacement for the SQLite database. Backup/restore must validate format version, field bounds, asset references and ownership before importing.

Existing Godot `user://` data directories are not located or deleted by this migration. A separate, explicit importer can be added only after inspecting actual owner-selected data and verifying a safe round trip.
