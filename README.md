# BEAN LYF

Create a digital companion, review its 3D appearance and voice, then talk to it or ask it to produce local files. The Windows app uses Godot 4.7.2, two private Python workers and a local SQLite library. This is a working development build.

[Watch Pip's narrated introduction](examples/Pip/project/introduction.mp4) · [Inspect the animated model](examples/Pip/identity/character.glb) · [Open the sample export](examples/Pip/)

## Start on Windows

If setup has already been run, double-click **Start BEAN LYF.cmd**. Use **System** to see which local tools are present.

For a fresh checkout, install x64 Python 3.12, FFmpeg with the Whisper audio filter, FFprobe and llama-completion on PATH. Run the following in PowerShell in this folder.

```powershell
.\Setup.ps1
.\Setup.ps1 -Check
& '.\Start BEAN LYF.cmd'
```

The full setup downloads roughly 3.5 GB into the project. Use `.\Setup.ps1 -CoreOnly` for Godot, procedural 3D and local voice synthesis. The [setup guide](docs/setup.md) covers dependencies, version pins, storage, external tools and model sources. Model weights, executables, user identities and local test outputs are excluded from Git.

## Create and review

1. Start from the editable Pip example or describe a different being. The starter preview demonstrates the rig before generation. A body-color swatch overrides the described body color.
2. Add up to 12 references, totaling at most 250 MB. Use media you have permission to process. A first photo guides image generation, multiple views contribute colors, motion clips influence speed and a voice example can influence pitch. See [reference processing](docs/references.md).
3. Select **Generate preview**. Under **Options** you can skip language or image inference and enable additional model-planned geometry. The generator saves an unapproved draft.
4. Drag to rotate. Try **Expressions**, **Hear voice** and **2D concept**. The concept and the procedural 3D rig can differ. Inspect the generated files and review notes before choosing **Approve & bring to life**.
5. Choose **Profile → Refine** to make a new version. Change appearance and motion, voice alone, or the concept alone. Previous versions remain in **Library**. Approval changes the active revision. Conversation memory stays with its owner.

## Talk and create

Use the composer for natural conversation. Enter sends a message, Shift+Enter inserts a new line. The microphone button records five seconds for review. **Voice chat** is a separate opt-in loop. Familiar social phrases can get spoken replies automatically. Commands and other transcripts wait for review. Press Esc to stop. See [audio results](docs/voice.md) and [hands-free boundaries](docs/dialogue.md).

| Try this request | Local result |
| --- | --- |
| Generate an image of a misty mountain at dawn | A Stable Diffusion PNG |
| Create a 3D model of yourself | A rigged GLB, idle animation and three PNG views |
| Create a 3D lighthouse with a red roof | A solid assembly in its own GLB and three views |
| Create a 5 second introduction video with a voice saying “Hello, I am Pip.” | An H.264 turntable and a separate narration WAV |
| Create a happy sound effect | A short character-specific chime |
| Write and test a Python function to square a number | Source and evidence from the restricted numeric interpreter |
| Build a website for a coastal bookshop | A local, self-contained single-page HTML file |

**Redirect** cancels the active task and submits a replacement. Include the full revised instruction. **Stop** also revokes desktop permission. The app never executes unrestricted generated programs. Unsupported Python stays as unverified text. Read the [code checker boundaries](docs/codecheck.md).

Use **Open folder** on a result to see its files. **Export** writes a checked copy in a new directory of your choice. **Tools → Export lifeform files** saves the approved character without a project. [Exports](docs/export.md) omit private source references, prompts and conversation history by default. Generated media may still contain recognizable information.

**Float** places the character in a transparent always-on-top window. Clicking the character restores the studio. See [floating mode](docs/floating.md).

## Desktop permission

Access starts off. Select **Desktop off**, choose applications and click **Allow selected apps**. Only use this feature while present. Try “Open Calculator, then press 7 in Calculator” or “Inspect Notepad”. Each supported action checks its result. A blocked or unverified step stops the chain. Press Esc, click Stop or use manual input during an action to revoke access. The app leaves save decisions to the owner. See [Windows controls and restrictions](docs/desktop.md).

## Scope and privacy

The six BEAN names are specialist roles over installed local engines. RIISHE and GIFTZ share Qwen. LAXII uses Stable Diffusion. JAZMII combines motion measurements, Godot and FFmpeg. NIIKI builds geometry procedurally. GANZII uses eSpeak NG, Whisper and a sound synthesizer. These are not six independently trained proprietary models.

The 3D system produces stylized figures and simple solid objects. It does not reconstruct arbitrary likenesses from photographs, capture full skeletal motion or generate general cinematic scenes. Speech recognition varies by language and speaker. Desktop control is limited to specific Windows UI Automation and Win32 actions. General screen reasoning, full Adobe editing, unrestricted coding environments, purchases, posting and sending messages are unavailable.

The default data directory is `%LOCALAPPDATA%\BEAN LYF Studio`. It contains local references, versions, project files, conversation messages and the latest synthesized reply. It is not encrypted by the app. Choose **Tools → Clear conversation** to remove saved messages after confirmation. Project files and character assets are retained. No network service or cloud account is needed after setup.

[Architecture and protocol](docs/runtime.md) · [Rig](docs/rig.md) · [Rendering](docs/render.md) · [Acceptance evidence](docs/acceptance.md)
