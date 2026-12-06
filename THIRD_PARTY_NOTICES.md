# Third-party notices

The active desktop stack is Tauri 2, Rust crates, TypeScript/Vite, SQLite via rusqlite, and the existing Python standard-library AI core.

Before distribution, generate and review the exact JavaScript and Cargo dependency lockfiles, include upstream license notices for every bundled component, and audit native Windows dependencies. The SQLite bundled source and all transitive Rust crates require their applicable notices. Microsoft Edge WebView2 is a separately maintained Windows runtime and is not redistributed by the current installer configuration.

No model weights, external fonts, art packs, sound packs or third-party creative binaries are bundled. Model weights have separate provenance and license requirements. A dependency or model listed in a manifest is not approved for redistribution until its exact version and license are reviewed.
