# BEAN LYF

BEAN LYF is a Windows-first, local-first personal desktop companion platform. Users imagine a creature, give it an identity and personality, and keep it as a living 2D companion on the desktop.

The floating companion provides access to chat, speech and local creative tools. The main window handles identity review, projects, resources and permissions.

## Make your first desktop pet

Choose **Create a Companion** for the conversation workspace. Describe a pet, review the live preview and select **Save companion → Approve & save**. Return through **My Companions** to continue editing. The [Studio guide](docs/PET_STUDIO.md) covers sessions, project files, local model routing and supported effects.

Open **Pet Manager → Create Pet Studio** in the Windows app. Describe your pet and choose **Apply description**, or start with a species and adjust the design. Review a PNG, GIF, sprite strip or local LAXII preview before using it. Save your pet, make it active and choose **Show on desktop**.

The [Pet Studio guide](docs/PET_STUDIO.md) covers the floating toolbar, tray recovery, display settings, archiving and permanent deletion. [Pet chat and voice](docs/PET_CHAT.md) explains local engine requirements, turn-based speech and the per-pet history setting.

## Active application

The standalone desktop app is built in `app/` with:

- Tauri 2 for the native Windows desktop shell and floating companion window.
- TypeScript, Vite, HTML and CSS for the application interface.
- Rust for RIISHE 0611, local inference, desktop controls, data validation, knowledge retrieval and project exports.
- SQLite for local companion identities and activity.
- The Rust workspace in [app/src-tauri](app/src-tauri/) contains the desktop, bean-models, bean-brain and bean-profile crates. Python remains available for the existing data connectors and legacy tools.

The old Godot/game-engine application, scenes, scripts, engine-specific test suite, feasibility project and Godot CI workflow have been removed from the active repository tree. The previous versions remain recoverable from Git history; they are not application dependencies.

## Desktop foundation

- A five-destination workspace: Home, Create a Companion, My Companions, Pet Manager (native desktop), and Settings.
- Fourteen original built-in companions, with local artwork and explicit preview-before-adoption.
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
npm ci
npm run dev:desktop
```

Build the Windows NSIS installer:

```powershell
npm run build:windows
```

The x64 installer expects WebView2 to be present. It omits model weights and external inference binaries. Configure those separately as described in [Local Windows inference](docs/NATIVE_MODELS.md). On a workstation with the earlier asset layout, the following launcher reuses the local files. Run from the repository root.

~~~powershell
.\tools\windows\Start-BeanLyf.ps1 -AssetRoot '..\BEAN Lyf' -CheckOnly
.\tools\windows\Start-BeanLyf.ps1 -AssetRoot '..\BEAN Lyf'
~~~

## Native runtime and current scope

The [Windows desktop workflow](https://github.com/jon0471-dot/BEAN-LYF/actions/workflows/windows-desktop.yml) builds two artifacts. Choose `bean-lyf-windows-x64-nsis` for the installer or `bean-lyf-windows-x64-portable` for the desktop, launcher, knowledge and recovery utilities, documentation and SHA-256 checksums. Extract the portable folder before opening `START-HERE.txt`. Both require WebView2 and separately configured inference files.

See [Windows acceptance results](docs/WINDOWS_NATIVE_ACCEPTANCE.md) for measured results and remaining release gates. Use [the Windows setup guide](app/README.md), [migration inventory](docs/RUST_MIGRATION.md), [knowledge guide](docs/BRAIN.md) and [desktop permissions and recovery](docs/WINDOWS_CONTROL.md). The installed app talks to Rust through Tauri IPC. The earlier Python JSONL worker is retained for compatibility testing only. No Python interpreter is needed to launch the application.

The compact Qwen profile serves both RIISHE and GIFTZ. LAXII uses SD 1.5. GANZII uses Whisper and eSpeak NG. JAZMII's camera motion and NIIKI's relief export are deterministic tools. Full video diffusion, general-purpose 3D generation, human speech accuracy and unrestricted desktop autonomy are outside this build's verified capabilities.

## Data safety

The application stores SQLite databases and media outside its binary directory. Local history requires explicit opt-in. Database recovery creates a separate copy. The in-app companion snapshot covers only the main database. The [offline profile tool](docs/PROFILE_BACKUP.md) can also preserve saved conversations, knowledge, generated portraits, projects and local exports. Its backups are unencrypted and may contain private documents.

## Universal Creation System 1.0

BEAN LYF is expanding into a cross-platform character creation studio for animals, original fictional characters and user-owned human avatars. See the [Universal Creation System 1.0](UNIVERSAL_CREATION_SYSTEM_1_0.md), [creator data contract](CREATOR_DATA_CONTRACT.md), and [platform and GitHub distribution plan](PLATFORM_DISTRIBUTION.md). These documents define the next implementation stages; they do not claim that image/video generation or mobile builds are already complete.


## Pet Life and transparent companion

The first Pet Life milestone adds locally persisted needs, moods, care activities, daily routine preferences, home themes, accessory progression, friendships, memories and a companion diary. The floating Tauri companion surface is configured as a transparent native window with transparent web content and controls. See [Pet Life system and transparent companion](docs/PET_LIFE_SYSTEM_AND_TRANSPARENT_COMPANION.md) for implemented scope and current boundaries.


## Pet Home and interactive toys

The next Pet Life stage adds a dedicated Pet Home page with a lightweight illustrated room, selectable furnishings, and five interactive toys. Toy sessions update locally saved needs, bond, experience, favourite toy, play count, memory and diary. Room furnishings are saved per companion. The room appears only inside the main app; the floating desktop companion remains a separate transparent window.
