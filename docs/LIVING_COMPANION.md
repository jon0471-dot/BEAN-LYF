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

## Teach the companion

Open chat and select the sparkle button beside the message field. The **Companion abilities** dialog lists saved routines for the current pet and offers movement, window and video tools. Choosing a tool or submitting the form puts a draft in chat. Read the draft and send it to proceed. You can also type or speak requests directly.

### Design a movement

Try “Sway while nodding twice”, “Bounce while raising a paw” or “Bow gently then wave”. The offline composer combines motion channels, pace and repetitions. To keep a movement, choose **Design a new gesture**, enter a name such as Ripple, and describe how it should move. You can also say “Design a move called ripple: sway while nodding twice”.

For other descriptions, local RIISHE proposes keyframes when its model is installed. It can move the body horizontally and vertically, lean, angle the head and lift one paw. The model is restricted to numeric poses or an unsupported response. The player checks timing and joint limits, adds rest poses and interpolates the movement on the active skeleton. It verifies that the renderer sampled a changing pose and reached the end. Review how the result looks before saving. The same description can produce different results on different rigs.

Ask “Design a gesture: a slow sideways dip with the head lowered” to preview without saving. A sprite sheet cannot acquire new joint motion from this procedure. New anatomy, props, imported model clips or sounds require matching assets. Reduced motion can prevent a preview. An incomplete preview does not save a new motion.

Reopen the pet in Studio after teaching it. The selected revision’s project ZIP includes `abilities.json` when routines are present, with named steps and editable numeric poses. The routines use the BEAN LYF runtime. Duplicating a companion excludes its saved routines and reactions.

### Position and gestures

“Stay beside this window” asks before reading the position and size of a selected application. Switch to it within three seconds. The pet tracks that window within the monitor’s work area and can overlap a maximized window at the edge. Stop, Escape, manual dragging or losing the target ends tracking. No screen content is needed for positioning.

Try “Make a little magic portal” on a vector or 3D pet. A sprite sheet needs a portal frame. In floating chat, “Let it fly behind the active window” moves only the companion behind other windows for three seconds, then restores its stacking preference. A full-screen app may hide the flight.

Say “Teach me victory: jump then wave” and review the prompt before saving. Say “Victory” to run it, “List abilities” to inspect it or “Forget ability victory” to remove it. “Call that encore” saves the last repeatable gesture sequence. Each profile supports up to twelve routines, each with up to six supported steps, subject to the profile size limit. Teaching a name again requires approval to replace its steps.

Try “Make it wave whenever someone opens the app” or “Let it celebrate whenever I finish a task”. The first runs once on floating companion launch. The second follows a verified desktop operation or the explicit message “I finished a task”. The companion does not monitor other apps for completion. Use “Forget on launch” or “Forget on success” to remove a reaction. Automatic routines are limited to short gestures. A saved routine cannot issue desktop commands.

## Desktop permissions and limits

“Help me edit this video” or “Help me with my project” starts an approved window map. Choose the editor and confirm the displayed title and process. Filter the controls by name. Select a row to see its location on the local image. Use **Point** for a separate, approved guide. Follow up with an explicit action for a supported control. Editing tools depend on what the selected application exposes. There is no automatic timeline edit or publication.

Ask “What windows are open?”, “Capture my screen” or “Watch my screen for changes”. The last option compares six local samples over five seconds. Review results privately in the temporary preview. “List visible controls” helps identify exact names. Try “Show me where the Export button is” followed by “Click it for me”. Each step needs fresh approval. “Open Notepad then append \"Hello\"” uses verified Notepad operations. “Open Blender” requires a supported machine-wide installation. Use Stop or Escape to interrupt. See [Windows controls](WINDOWS_CONTROL.md) for permissions, steering and recovery.

The agent does not provide general-purpose control of arbitrary applications, continuous screen recording, unrestricted synthetic keyboard and mouse operations, arbitrary scripts or automatic publication, payment or deletion. It cannot yet automate arbitrary video editing or manufacture arbitrary new abilities. Describing a new action does not install code.

## Reproduce verification

The speech tests include short synthetic wake and motion requests. Some non-English phrases are transcribed incorrectly. Use **Always review** for spoken instructions. [Talk mode](PET_CHAT.md) offers manual gesture corrections and local acoustic suggestions as editable drafts. Suggestions and partial recognition never authorize desktop access.

The Windows map tests use an in-memory bitmap and synthetic control bounds. They verify clipped markers and every pixel of the scaled PNG, including negative display coordinates, and reject interrupted or changed maps. No physical screen or external application is needed for those checks.

Run `npm run test:ui --prefix app` and `npm run build --prefix app`. Within `app/src-tauri` run `cargo test --workspace --locked` and `cargo clippy --workspace --locked --all-targets -- -D warnings`. The isolated Windows test `windows_webview_launch` exercises the real WebView2 surfaces, sprite alpha, the approved 3D model on the desktop, natural-language flight and fire, multi-step gestures, stop and revision recovery. Run it with `--features tauri/custom-protocol -- --ignored --test-threads=1` after building the frontend. Tests of speech use synthetic inputs and injected transcripts. Live microphones, physical second displays and approvals in external applications require separate validation.
