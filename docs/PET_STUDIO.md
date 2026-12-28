# Companion Creation Studio

The installed app has five primary destinations. **Home** shows the active pet, recent companions, previous sessions and local model availability. **Create a Companion** opens the conversation workspace. **My Companions** opens saved projects. **Pet Manager** handles individual pets and their detailed appearance, voice and memory. **Settings** controls the application and defaults for new creations. Use the sidebar toggle on narrow screens and the preview toggle at the upper right.

## Create with RIISHE

BEAN LYF keeps the original text, the source revision, and a checklist of requirements for each Studio turn. Open **Requirements** under a response or in the preview. The task counter measures work performed. The checklist reports what was verified. A returned picture alone cannot establish a visual match.

Try “Create a small midnight-blue cosmic fox with cyan eyes, golden stars across its body and a galaxy-patterned tail. No scarf and no sound.” The vector renderer has a dedicated fox silhouette, paws, muzzle, fur, stars and patterned tail. “Change only the eyes to gold” preserves the other settings and reuses unaffected files. Asking for a dragon no longer adds an unsolicited mesh. Ask for a 3D model or skeleton explicitly.

**Reject & correct** marks a draft as rejected and retains the last saved companion. Describe the correction in the same conversation. A correction gets a new revision linked to the rejected draft. “Make it better” asks for details. “Surprise me” and “Add your own ideas” allow model suggestions within the supported controls.

The [instruction and verification guide](CREATION_FIDELITY.md) describes evidence, what needs review, and how to run the isolated tests.

1. Choose **New creation**. Enter a description or select a suggestion to edit it. Attach a PNG or GIF to use as the draft's artwork. The local import limit is 4 MiB and 2,048 pixels per side. Enter submits and Shift+Enter adds a line.
2. Try “Create a cute purple dragon named Cinder that flies, roars and breathes fire.” Expand the task log to inspect real outcomes. **Stop** interrupts the run. A retry starts from that instruction's input revision. Editing an instruction sends a new request and preserves earlier results.
3. The vector character supports expressions, motion and click reactions. Use **Test** for its action and sound. A generated PNG is a concept until you choose **Use concept**. Choose vector artwork for articulated features. A still image does not gain a skeleton. GIF playback uses the browser decoder.
4. Try “Change the dragon's eyes to gold”, “Make it fly faster”, “Add a lightning attack” or “Replace the old roar with a deeper one”. Use the revision selector to return to an earlier draft. Select **3D** and drag to rotate the mesh. Ask for a skeleton to enable animation and glTF export. Pause and resume the rig in the preview.
5. Inspect **behavior.json** for motion, reaction, sound, local pointer tracking and speed. Only listed string values and speeds from 0.3 through 3 are accepted. **Validate & stage** creates a revision. The application never evaluates free-form scripts. **Sources & history** links generated assets to a task, input and revision.
6. Name the draft and select **Save companion**. Inspect changes before **Approve & save**. The active pet updates on the desktop. Use Pet Manager to activate another saved pet. Deleting a session removes that local revision history and leaves the saved companion in place. Permanently deleting the pet also removes its linked sessions. Unlinked drafts remain independent.

## Create a variation from a reference

With LAXII installed, attach a static RGB or RGBA PNG, 64–1,024 pixels per side and at most 4 MiB. Check **Use once to guide a LAXII concept** before sending your instruction. The local generator uses the selected pixels for that request and returns a private PNG. The current artwork stays in place until you adopt the result. A new guided attempt needs your permission again. Without this choice the attachment becomes the draft artwork directly.

The session stores your attachments and generated previews. **Export project ZIP** includes the selected revision's configuration, motion, behavior rules, sources and available artwork, sounds and 3D files. Both the archive and standalone JSON include the full project history, including private prompts and images. Store them privately. Use **Recent sessions** to resume a project or restore a previous version. A retry can reuse a finished concept after an interruption.

## Interactive behavior

| Request | How to try it |
| --- | --- |
| “Make it breathe fire when I click its head” | Click the head on vector artwork. **Test** plays the action directly. Flat images do not have separate head geometry. |
| “Make it jump when I tap it” | Tap the preview to interrupt the normal loop with a short jump. A tap can also start a short dance. |
| “Make it dance when I play music” | Choose **Play local track** in the 2D preview or **Play local music** in the desktop menu. Bass onsets trigger alternating steps. Stop playback from the same window. The app never records system audio or includes your track in exports. |
| “Make it follow the mouse” | After approval, the active Windows pet follows the pointer within its display, leaving room for clicks. The preview follows within its stage. Opening chat suspends desktop movement. |
| “Sit on the edge of the screen” | The Windows pet moves to the bottom of the work area when opened. A vector pet also takes a seated pose. Drag the pet to move it manually. |

## Runtime boundaries

The Windows workspace runs inside the installed Tauri shell. Its session record is limited to 16 MiB. Local SQLite stores revisions, task outcomes, input images and replayable configuration. Procedural assets are reconstructed for preview and export. RIISHE and GIFTZ use the installed chat model when available. Local rules handle known requests when the model is missing or its output cannot be validated. **Settings → AI routing** can select lightweight rules. Android retains its touch navigation.

JAZMII uses procedural animation and effects. NIIKI generates a colored low-poly OBJ and, when requested, a skinned glTF 2.0 model with six joints, or nine for a dragon. The glTF embeds a looping animation for the selected motion. The rig is specific to the built-in geometry. GANGZII synthesizes short reaction sounds. GIFTZ edits the validated controller. Arbitrary scripts, automatic rigging of uploaded meshes and neural video generation are outside this runtime.

For an installed-model acceptance run set the existing [runtime paths](NATIVE_MODELS.md), set `BEAN_STUDIO_MODELS=1`, then run the WebView2 test below. This additionally requires the model planner, PNG generation and compatible model-produced behavior rules. All tests use disposable profiles.

## Manual editor and floating companion

Open **Pet Manager** in the installed Windows app or extracted portable build. The original identity form, character studio, free creatures, Pet Life and gallery remain available. Pet Manager works with existing companions, including those created before this update.

## Create and customize

1. Choose **Create Pet Studio** and enter a name. For a quick start, try “a small blue robot with glowing cyan eyes, headphones and a cute personality” and press **Apply description**. The offline phrase matcher fills in the details it recognizes. Review the result and adjust it.
2. **Design** offers nine starting species. Changing species replaces the palette and parts in the draft. Shape the head and body, pick eyes, hair, clothes and accessories, and adjust height and proportions. **Motion** sets the animation, backdrop and effect. Select any of the eight expressions below the preview to see it in motion.
3. **Artwork** accepts a PNG with optional transparency, a GIF, or an evenly spaced horizontal PNG strip. Each file can be up to 4 MiB and 2048 pixels per side. GIFs are limited to 300 frames and 64 million cumulative canvas pixels. For a strip, set 2–32 equal frames and 1–24 frames per second. Assign a frame per expression or use the loop. An imported picture replaces the drawn parts. Switch back to a drawn pet to edit them.
4. When the configured LAXII image route is available, request a local preview. The desktop app checks the runtime and model before generating. Choose **Use picture** to accept an import or generated preview into the draft. You can discard it instead. Saving stores a private copy in SQLite and never writes over the source file.
5. Under **Personality**, choose a preset or Custom. Set a greeting, language, speaking style, favourite topics, behaviour rules, reactions and instructions. **Save pet** commits the draft. Choose **Make active** if another pet is active, then **Show on desktop**.

Profile options also open **Portrait tools** for the existing artwork review workflow. JAZMII can render a short camera move over an approved gallery portrait. NIIKI can produce an OBJ relief mesh from the portrait. These operations have their own input and runtime checks. An imported sprite or a Studio preview does not grant gallery approval.

## Day-to-day controls

- Click the pet or choose **Chat**. Choose **Voice** for turn-based speech. Chat settings select RIISHE or GIFTZ when locally available and configure memory, language, voice, speed and pitch. Each pet starts with session-only memory. Choose **Save on device** for history across restarts. [Pet chat and voice](PET_CHAT.md) explains clearing history, microphone controls and local requirements.
- **Inbox** shows recent activity for this pet. **Edit** opens its settings. **More** includes pet interactions, rest, the workspace assistant, standalone voice tools and click-through.
- Drag the portrait or name grip. **Pet Manager → Desktop settings** controls size, display, screen corner, always-on-top, low-resource mode, minimizing to the tray and sign-in startup. Window position and size are device preferences. Low-resource mode pauses decorative CSS motion. GIFs retain their own playback.
- To recover from click-through or hiding, right-click the BEAN LYF tray icon and choose **Show pet and enable clicks**. You can also open the pet from the main window.
- To launch at sign-in, put a portable build in its final folder first. Open it with `Start-Local.ps1` if using external model files. Enabling **Start with Windows** registers this executable and remembers available model and runtime paths in the current Windows user's registry for sign-in only. The files still undergo the usual verification. Normal launches use regular model discovery. Disabling startup removes the saved paths. After moving your models, turn startup off and re-enable it from a launch with the new paths. Disable startup before moving the executable.
- Dragging with chat open also moves the compact pet. When the available display area changes, BEAN LYF fits the window to a reachable screen, keeping chat and unsent text intact. The pet remembers its preferred size if a small work area temporarily limits it. To try this, move the pet onto a second display, open chat, type a draft, then disconnect that display. Check the draft and close chat to return to compact mode.
- To check audio without sending messages, use the sliders in Pet Chat. **Test mic** displays an input meter and, with Whisper installed, a temporary transcript. **Preview voice** plays a sample using unsaved settings. **Stop** cancels either check.

## Manage data

**Duplicate** creates an independent identity with the same design and preferences. Chats, interactions and Pet Life data start fresh. **Deactivate** clears the current selection. **Hide** keeps the identity available. **Archive Pet** removes it from the active list, preserving conversations, preferences and artwork for **Restore**.

**Delete Pet** is available from profile options in Pet Manager, the pet settings editor and the floating profile menu. Review the pet’s name and picture, type its exact name and choose **Delete Permanently**. Cancel or Escape leaves the pet untouched. Deleting or archiving the current pet selects another visible, unarchived pet if available.

The app checks the saved revision and deletes only that identity’s rows in one SQLite transaction, including chat, diary, private image and profile settings. Verified, exclusively owned gallery files are queued in that transaction and removed after commit. File cleanup can retry on restart. Original uploads, shared assets, other pets, independent projects, exported files and existing backups remain separate. Deletion does not securely erase previous backups or exported copies. Use a [full profile backup](PROFILE_BACKUP.md) to preserve the database and gallery. The legacy identity JSON export does not contain Studio images or chat.

## Verification

From the repository root, run `npm run build --prefix app` followed by `npm run test:ui --prefix app`. In `app/src-tauri`, run `cargo test --locked --workspace`. For the isolated WebView2 test on Windows, build the UI first and run the following in `app/src-tauri`.

```powershell
cargo test --locked --features tauri/custom-protocol --lib windows_webview_launch -- --ignored --nocapture --test-threads=1
cargo test --locked --features tauri/custom-protocol --lib windows_sign_in -- --ignored --nocapture --test-threads=1
```

The first test opens a temporary profile and exercises actual WebView2 controls, including PNG review, activation, toolbar, movement with chat open, settings, archive, restore, confirmation, deletion and database reopening. On a sufficiently large screen it also simulates two work areas and sends display and taskbar notifications only to the test window. Look for the confirmation of simulated display removal in the log. The second checks separate WebView2 launches for visible, hidden and archived pets, an empty profile and an unexpected extra argument. It uses private temporary registry keys and test model paths. Neither test changes the user's sign-in settings or opens a live microphone. For model checks see [local models](NATIVE_MODELS.md) and [Windows acceptance](WINDOWS_NATIVE_ACCEPTANCE.md).
