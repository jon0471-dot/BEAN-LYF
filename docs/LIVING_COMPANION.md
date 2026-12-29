# Living companions on Windows

## Build and review a character

In **Create a Companion**, select **Choose automatically**, **2D companion**, or **3D companion**. Enter a description. For example, request a purple dragon that flies. A conflicting format request prompts for clarification. A 3D request needs a matching skinned character. The built-in procedural models cover Dragon and Creature. For other shapes, start with a draft, open **Runtime assets**, and supply your own matching model. Review its appearance before approving the revision.

The stage identifies the active renderer. A 2D comparison and a mesh inspection are separate views. Return to the live stage to save. Use the action selector and Replay to test an action. Observe the actual character before approval. The program checks that a scene rendered. It cannot judge visual likeness or the artistic quality of a motion.

- **2D** uses a transparent SVG with articulated parts, expression and speech layers and procedural effects. A flat PNG or GIF remains a reference. For a frame sequence attach a transparent horizontal PNG or WebP sheet, enter 2–32 equal frames and 1–24 FPS in Runtime assets, and select Use sheet. WebP is decoded into PNG. Every frame must have transparent space and visible pixels. At least two frames must differ. Sprite playback uses the approved sheet and its expression mappings. A single frame cannot supply a new gesture. Existing profiles and original artwork remain available in Pet Manager.
- **3D** renders an animated skeleton on a transparent canvas. Import self-contained skinned GLB or glTF files up to 4 MiB. External resources are rejected. Alt-drag rotates the camera, Alt-scroll changes zoom, and shadow visibility is a revision setting. WebGL2 supports embedded textures. The CPU fallback supports untextured models up to 25,000 triangles. An imported character may lack some clips. A missing model or unsupported track is reported. The approved imported asset is stored separately from the editable project in the profile database. Deleting the creation session leaves the approved pet intact.
- **Export project ZIP** includes the runtime manifest, asset, motion settings, behavior, provenance, history and applicable sounds, references and concept art. Treat it as private. Procedural clips require BEAN LYF's player. The ZIP is a project archive, not a standalone executable.

## Live interaction

Activate the saved pet in Pet Manager. Use its floating Chat or Voice button. Try “Fly around my screen”, “Now breathe blue fire”, “Wave then jump”, “Do that again”, or “Stop”. Use the floating chat for desktop travel. Pointer-relative movement asks before using the pointer location. Movement stays in the current work area. Manual dragging and the display settings move the pet between displays. The toolbar can pause or stop an action. Open Companion Studio from More.

Commands are matched locally against supported actions. Unsupported combinations do not run a partial sequence. A follow-up repeats only the current companion's last successful action in that session. Commands do not permanently change appearance or personality. Desktop actions and their replies are kept out of model context. The existing per-pet conversation settings control ordinary chat history. Response accuracy and recognition vary by language and model.

Voice requires the local speech components. Talk starts a visible capture. An optional checkbox listens for “Hey” followed by the pet name and instruction in that chat. It needs explicit confirmation and stops on cancellation, leaving the chat, a hidden window, or a silence timeout. Longer speech can display provisional local recognition. Only a final transcript can trigger a command, subject to the selected review policy. Spoken replies use the configured local voice. Existing viseme timing drives supported mouths. This is a foreground listening mode, without a background wake daemon.

## Desktop permissions and limits

Use “What windows are open?” or “Capture my screen” for an explicitly approved local observation. Review the temporary result privately. Screen capture is one-shot. “Show me where the File menu is in Notepad” can be followed by “Click it for me”. “Show me where the export button is” is guidance only. “Open Notepad then append \"Hello\"” uses the existing per-step approval and verification workflow. “Open Blender” requires a supported machine-wide installation. Use Stop or Escape to interrupt. Pausing while a step is already in progress can interrupt it safely instead of replaying a potentially sensitive action. See [Windows controls](WINDOWS_CONTROL.md) for scope and recovery.

The agent does not provide general-purpose control of arbitrary applications, continuous screen recording, unrestricted synthetic keyboard and mouse operations, arbitrary scripts or automatic publication, payment or deletion. It cannot yet automate arbitrary video editing or manufacture arbitrary new abilities. Describing a new action does not install code.

## Reproduce verification

Run `npm run test:ui --prefix app` and `npm run build --prefix app`. Within `app/src-tauri` run `cargo test --workspace --locked` and `cargo clippy --workspace --locked --all-targets -- -D warnings`. The isolated Windows test `windows_webview_launch` exercises the real WebView2 surfaces, sprite alpha, the approved 3D model on the desktop, natural-language flight and fire, multi-step gestures, stop and revision recovery. Run it with `--features tauri/custom-protocol -- --ignored --test-threads=1` after building the frontend. Tests of speech use synthetic inputs and injected transcripts. Live microphones, physical second displays and approvals in external applications require separate validation.
