# BEAN LYF desktop stack

## Active desktop application

| Layer | Choice | Responsibility |
|---|---|---|
| Desktop shell | Tauri 2 | Native Windows application, window lifecycle and packaging |
| Interface | TypeScript + Vite + HTML/CSS | Home, creation, companion, team, library and settings |
| Native runtime | Rust | Window controls, input validation and local data access |
| Durable data | SQLite via rusqlite | Companion identity, active selection, activity and settings |
| Local AI foundation | Existing Python 3.11+ `bean_ai/` package | Model registry, inference adapters, specialist routing, memory and resource limits |

The desktop app uses the Microsoft Edge WebView2 runtime. The NSIS installer is configured to use the existing Evergreen runtime and will not download it during installation. The required runtime must therefore be present on the target Windows machine.

## Explicit product exclusions

Godot, GDScript, game-engine project files, game scenes and engine-specific test runners are not part of BEAN LYF. The previous Godot application was removed from the active repository tree; its prior versions remain available in Git history only.

Blender and other 3D authoring tools are not user requirements and are not part of the product workflow. BEAN LYF prioritises a lightweight 2D desktop creature.

## License review

- Tauri, Rust crates, JavaScript packages, SQLite and all transitive dependencies must be reviewed against their actual locked versions before distribution.
- Keep upstream license texts and notices for bundled dependencies.
- The `rusqlite` `bundled` feature builds SQLite from the crate's bundled source; preserve applicable SQLite and wrapper notices.
- AI model weights and model-specific licenses are separate from application code and must be verified for each imported model.
- Do not add a model, font, image pack, sound pack or native binary without recording its source, hash, version and license.

## Distribution gate

This file records the selected architecture, not proof of a successful Windows build. The exact package lock, Cargo lock, native build toolchain, WebView2 installation path, installer contents, update policy and dependency notices must be reviewed before release.
