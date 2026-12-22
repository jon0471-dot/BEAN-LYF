# Create Pet Studio and the floating companion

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
