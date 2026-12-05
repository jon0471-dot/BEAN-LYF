# Standalone desktop migration

## Baseline

Migration branch: `migration/standalone-desktop-companion`

Starting main commit: `4807509b5cf3bf5c7a516bc6e269b3afe474aefc`

The former Godot project, GDScript scenes, engine-specific feasibility project and Godot-only verification workflow have been removed from the active tree. Earlier commits retain the former source in Git history, but the active product has no Godot runtime or build dependency.

## First desktop foundation

The new `app/` directory is a Tauri 2 desktop application. It contains a connected multi-section UI, typed Rust commands, an SQLite companion store, a transparent floating companion window and versioned companion identity backups.

## Not yet accepted

No Tauri build or Windows launch is claimed by this source migration. The next verification run must:

1. Install dependencies on an approved Windows runner or workstation.
2. Run TypeScript type-check and Vite production build.
3. Run Cargo tests and Tauri bundle build.
4. Launch the native desktop app and create a companion.
5. Open, move, resize, show and close the floating window.
6. Restart the app and verify SQLite persistence.
7. Verify the installer on a clean Windows account/profile.
8. Inspect network activity and confirm the UI does not start a listener.

AI specialist inference is a separate acceptance gate. No generated artwork, audio, video or behaviour may be claimed without model provenance and a successful inference record.

## Data safety

The source migration does not attempt to locate, read or delete any existing owner data directory. A future data import must be a separately reviewed and user-selected operation; the original source data must remain untouched.
