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
npm run dev:desktop
```

## Production build

```powershell
npm run build
npm run tauri -- build
```

The Tauri bundler is configured for a Windows NSIS installer. It assumes WebView2 is installed on the target system. The active companion window is transparent, frameless and always-on-top.

The starter portrait is authored CSS artwork, not an AI generation result. The desktop uses a private, bounded JSONL Python child process and does not start a desktop HTTP listener. Pet Creation and Imagination Cloud share the specialist catalog and text-chat gateway. RIISHE remains bound to its approved local model lock; GIFTZ is text-chat-capable only when its own compatible model manifest and backend route are installed. LAXII, JAZMII, NIIKI and GANGZII are listed by their owned modalities but are not accepted by the text-chat endpoint. A model route is not described as operational until real local inference completes and records proof. No real RIISHE or GIFTZ model inference is claimed by this milestone.


## Companion state

SQLite schema version 2 adds a separate `companion_state` table for each companion's resting state, interaction count and last-interacted timestamp. The migration preserves existing companion identity rows. Hello/pet interactions wake a resting companion and are recorded in the local activity history. Browser preview interactions use localStorage and are not the desktop database.

## Private RIISHE runtime (M6)

Development: install `bean_ai` in the chosen local Python environment (`python -m pip install -e .` at repository root), set `BEAN_RIISHE_DEV_PYTHON` to its absolute Python executable **only for a debug Tauri build**, and run `npm run dev:desktop`. The desktop child gets separate pipes for stdin, stdout and stderr, forces the local provider, and does not start the legacy loopback RPC server. No model, runtime or cloud key is bundled by development mode. The app's local data folder contains `ai/platform/bean-ai.sqlite3` and `ai/models/`; existing desktop companion data stays in its own `bean-lyf.sqlite3`. To enable the CLI route, provide an explicitly trusted `ai/runtime/llama-cli.exe` and an integrity-checked compatible `llama.cpp-cli` model manifest under `ai/models/`. Check model/runtime licensing and compatibility yourself; installing bytes is not proof of inference. User chat history is accessed or stored only when its consent checkbox is enabled for that turn.

Windows packaging: on Windows with Python, `pip install pyinstaller==6.16.0`, then `npm run build:windows` from `app/`. This builds the local `riishe-worker.exe` with PyInstaller, places it under the ignored `src-tauri/resources` folder, and bundles it into the NSIS installer via Tauri resources. A release build never accepts the development Python override. No production installer or Python sidecar was built or tested in this Linux sandbox; Rust/Cargo and the Windows/MSVC/WebView2 environment are unavailable. Do not ship an installer until its local worker, cancellation and restart behavior are verified on Windows.
