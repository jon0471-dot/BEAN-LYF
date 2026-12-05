# Desktop module contracts

The active application is a Tauri desktop shell.

- **UI:** TypeScript renders product surfaces and calls only the typed native command allowlist.
- **Native commands:** Rust validates bounded input and owns SQLite, window lifecycle and local application data.
- **Persistence:** SQLite is authoritative; companion identity and active selection are transactional.
- **AI runtime:** the independent Python platform remains isolated from the UI and is intended to be hosted as a private child process using bounded JSONL. This integration is not yet connected.
- **Specialist tasks:** each task has an owner, model manifest, runtime, output validator and evidence record. No specialist is treated as operational without real local inference evidence.

UI code cannot execute shell commands, access arbitrary host paths, or write the database directly. Model-generated content is untrusted and must pass deterministic validation before any side effect. There is no public API or local HTTP listener in the active desktop shell.
