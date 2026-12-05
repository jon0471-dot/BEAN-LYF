# BEAN LYF desktop application

This folder contains the active standalone desktop application.

## Windows prerequisites

- Node.js LTS and npm
- Rust stable with the MSVC toolchain
- Microsoft C++ Build Tools with the Desktop development with C++ workload
- Microsoft Edge WebView2 Evergreen Runtime

## Development

From this folder:

```powershell
npm install
npm run tauri -- dev
```

## Production build

```powershell
npm run build
npm run tauri -- build
```

The Tauri bundler is configured for a Windows NSIS installer. It assumes WebView2 is installed on the target system. The active companion window is transparent, frameless and always-on-top.

The starter portrait is authored CSS artwork, not an AI generation result. RIISHE and the other specialist systems are not connected to the desktop app yet; do not report model inference as complete.


## Companion state

SQLite schema version 2 adds a separate `companion_state` table for each companion's resting state, interaction count and last-interacted timestamp. The migration preserves existing companion identity rows. Hello/pet interactions wake a resting companion and are recorded in the local activity history. Browser preview interactions use localStorage and are not the desktop database.
