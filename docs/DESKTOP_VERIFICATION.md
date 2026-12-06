# Desktop verification strategy

## Automated source checks

- TypeScript strict type-check and Vite production build.
- Rust formatting, unit tests and dependency audit.
- Python AI platform tests, specialist ownership tests, model-manifest validation, local inference adapter tests and persistence recovery tests.
- Validate backup integrity and restore only into disposable profiles.

## Windows desktop checks

- Generate and review npm and Cargo lockfiles, then build the NSIS installer on a clean Windows x64 runner.
- Install into a clean Windows profile and launch the application.
- Create companion profiles using normal, boundary-length and invalid inputs.
- Confirm SQLite persistence and active-companion uniqueness.
- Open, move, resize, hide and reopen the transparent companion window.
- Test pointer reactions and reduced-motion behavior.
- Close and restart the app; verify identities and active selection remain unchanged.
- Create a portable backup and restore it into a disposable profile.
- Test while offline and monitor unexpected outbound traffic and local listeners.
- Check idle CPU/memory use and animation smoothness on integrated graphics.

## AI acceptance

For each specialist, record model source, license, exact version, SHA-256, compatible runtime and actual inference result. File hash verification alone is not inference evidence. Imported assets, authored fallback artwork and AI-generated outputs must be visibly and internally distinguished.

## Evidence rules

A source tree, static parser, type-check or headless unit test does not demonstrate a desktop launch. Preserve exact command output, Windows version, screenshots and restart observations. Mark unrun checks as pending.
