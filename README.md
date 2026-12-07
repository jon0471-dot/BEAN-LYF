# BEAN LYF

BEAN LYF is a Windows-first, local-first personal desktop companion platform. Users imagine a creature, give it an identity and personality, and keep it as a living 2D companion on the desktop.

**BEAN LYF is not a game, game engine, 3D editor, or modelling application.** The user experience is a normal desktop application. Creative AI systems work behind the scenes and never require the user to operate separate creative software.

## Active application

The standalone desktop app is built in `app/` with:

- Tauri 2 for the native Windows desktop shell and floating companion window.
- TypeScript, Vite, HTML and CSS for the application interface.
- Rust for native desktop controls and bounded commands.
- SQLite for local companion identities and activity.
- The existing `bean_ai/` Python package as an independent local AI platform foundation.

The old Godot/game-engine application, scenes, scripts, engine-specific test suite, feasibility project and Godot CI workflow have been removed from the active repository tree. The previous versions remain recoverable from Git history; they are not application dependencies.

## Desktop foundation

- Connected Home, Create, My Companions, AI Team, Library and Settings sections.
- Local companion identity creation and selection.
- SQLite-backed identity records and transactional active-companion selection.
- A separate transparent, always-on-top floating 2D companion window.
- Lightweight starter illustration, idle animation and pointer reactions.
- Portable JSON export of companion identity records.
- Data stored in the operating-system application data directory.
- No mandatory cloud, analytics, external fonts, local HTTP service or network listener in the desktop shell.

The starter illustration is interface artwork, **not** LAXII-generated output. Specialist cards describe responsibilities; they do not claim that production AI inference is connected.

## Build on Windows

Required development tools:

1. Node.js LTS and npm.
2. Rust stable with the MSVC toolchain.
3. Microsoft C++ Build Tools with **Desktop development with C++**.
4. Microsoft Edge WebView2 Runtime.

From the repository root:

```powershell
cd app
npm install
npm run tauri -- dev
```

Build the Windows NSIS installer:

```powershell
npm run build:windows
```

The NSIS installer is configured to use the installed WebView2 runtime rather than downloading one during installation. Windows build, graphical launch, floating-window behaviour and restart acceptance must still be run on a real Windows environment.

## Existing local AI platform

`bean_ai/` remains a separately testable Python 3.11+ local AI platform. It contains model registry, runtime contracts, specialist routing, memory, resource management and bounded tool foundations. Production RIISHE, LAXII, GIFTZ, JAZMII, NIIKI and GANGZII inference is not yet claimed by the desktop application. Integration must use a private bounded process protocol rather than a public network listener.

## Data safety

The desktop database is stored in the operating-system application data directory, separate from the application binary. Companion backups are exported as versioned JSON packages. No migration should delete or overwrite existing owner data. Historical Godot data, if the owner chooses to import it later, requires a separate explicit and verified import tool.

## Status

Active desktop migration foundation; not yet a release. TypeScript and native build checks, Windows launch, floating-window testing, restart persistence, installer validation, security review and real local AI inference evidence remain acceptance requirements.

## M6 RIISHE desktop bridge (candidate)

The active Tauri app now has a private JSON Lines Python child bridge and a chat page. The bridge uses the existing `LocalAIPlatform` and consent-gated conversation service; it does not start an application HTTP listener. Model-backed inference remains unproven without a verified local GGUF model and llama-cli runtime. Windows worker/installer packaging is described in [app/README.md](app/README.md); it has not been run here. The UI never labels missing model responses as generated text.


## Universal Creation System 1.0

BEAN LYF is expanding into a cross-platform character creation studio for animals, original fictional characters and user-owned human avatars. See the [Universal Creation System 1.0](UNIVERSAL_CREATION_SYSTEM_1_0.md), [creator data contract](CREATOR_DATA_CONTRACT.md), and [platform and GitHub distribution plan](PLATFORM_DISTRIBUTION.md). These documents define the next implementation stages; they do not claim that image/video generation or mobile builds are already complete.


## Pet Life and transparent companion

The first Pet Life milestone adds locally persisted needs, moods, care activities, daily routine preferences, home themes, accessory progression, friendships, memories and a companion diary. The floating Tauri companion surface is configured as a transparent native window with transparent web content and controls. See [Pet Life system and transparent companion](docs/PET_LIFE_SYSTEM_AND_TRANSPARENT_COMPANION.md) for implemented scope and current boundaries.


## Pet Home and interactive toys

The next Pet Life stage adds a dedicated Pet Home page with a lightweight illustrated room, selectable furnishings, and five interactive toys. Toy sessions update locally saved needs, bond, experience, favourite toy, play count, memory and diary. Room furnishings are saved per companion. The room appears only inside the main app; the floating desktop companion remains a separate transparent window.
