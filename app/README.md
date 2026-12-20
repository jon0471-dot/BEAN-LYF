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
npm ci
npm run dev:desktop
```

## Production build

```powershell
npm run build
npm run tauri -- build
```

The Tauri bundler is configured for a Windows NSIS installer. It assumes WebView2 is installed on the target system. The active companion window is transparent, frameless and always-on-top.

## Run locally

Set up the [model files and pinned native runtimes](../docs/NATIVE_MODELS.md). Python is only needed for legacy tools and their regression tests. The packaged Windows application has no Python worker resource. Keep existing installation files in place when switching model profiles.

1. Adopt a starter companion or save a new identity. Open the floating companion for chat, microphone and speech controls. Voice offers reviewed dictation and an optional hands-free conversation with automatic replies. Click-through can be cleared by reopening the companion from the main window.
2. Use the artwork page to generate a candidate with LAXII. Optionally authorize a PNG reference for one generation. The stored provenance includes its digest. Review it before adoption. Approved portraits can be exported as a motion clip or a relief mesh.
3. Open Desktop actions for a single permission-gated Notepad operation or a preview of up to five steps. A separate local project form creates a Rust function draft or narrated WAV. In Saved projects, load the list and choose **Verify and open**. Supported integer and Boolean drafts include [a local example checker](../docs/NATIVE_MODELS.md#checking-a-saved-draft). Export rechecks the files against the selected manifest and creates a fresh folder in Downloads. The original stays in app data.
4. Use Library to search the local reviewed knowledge index. Use Settings for resource checks, snapshots and separate recovery copies.

## Acceptance

Run the following in PowerShell in the app directory. The Windows launch test uses a temporary profile and compiled WebView2 assets. The installed model tests require the optional artifacts listed in the model guide.

~~~powershell
npm ci
npm run build
npm run test:ui
cd src-tauri
cargo fmt --all --check
cargo check --locked --workspace
cargo clippy --workspace --locked --all-targets -- -D warnings
cargo test --workspace --locked
cargo audit
cargo test --workspace --locked --offline --features tauri/custom-protocol -- --ignored --test-threads=1 --nocapture
~~~

The webview can also run in browser preview. Browser storage, simulated UI fixtures and standalone packaging tools are separate from the production SQLite profile and model inference.
