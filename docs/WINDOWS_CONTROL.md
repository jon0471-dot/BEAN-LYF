# Windows controls and local recovery

## Use the companion in another application

### Visual control map

Use **Window map** in the companion’s abilities dialog, or say “Map visible controls”. **Video tools** starts the same observation with editing terms prioritized in the local results. The first prompt explains the capture. Switch to the application within three seconds and review the title and process in the second prompt. The preview captures the visible rectangle on screen. This can include other windows, overlays or private details. Decline if anything sensitive is visible.

The native worker compares the target and accessible controls before and after capture. It clips locations to the visible window area and returns up to 48 names with the reduced PNG. Filtering and highlighting stay local. The map expires after one minute and clears when the view is hidden. The **Point** button starts a new guide for a unique enabled name. It resolves the control again because the screen can change. The image and names are excluded from narration, model requests and the activity log.

### Individual operations

Open the floating pet's chat. After approval, switch to your intended window within three seconds. Leave the keyboard and pointer still while the step runs. Assist actions on named controls require a second native prompt showing the window title, process ID, control and operation. Review any text to be entered and the consequences of pressing a button before approving. A field edit replaces the entire value.

After a verified single-field replacement, you can say “Undo the last action” to the same pet within one minute. This offers one request to undo the most recent edit in the named field. Confirm only if it is still your intended window and no intervening edits occurred. Check the title, process and field in the fresh Windows prompt. The app remembers the field label for the follow-up and relies on the control’s own undo support. Some controls clear their undo history on replacement. Undo cannot roll back a whole workflow.

Use “Use Premiere Pro instead” or `Use "Project - Edit" instead` to switch to a matching open window. The full title must match exactly except for ASCII letter case, and the match must be unique. This neither launches an editor nor repeats a previous action. To redirect an active task, enter the new instruction in its task bar, then review and send the draft after the current step stops.

| Mode | Try saying | Expected behavior |
| --- | --- | --- |
| Observe | “List visible controls” or “Inspect the Zoom slider” | Show accessible names and roles in the local preview. Password fields are excluded. |
| Observe | “Capture my screen” or “Watch my screen for changes” | Preview the primary screen once or compare six reduced samples over five seconds. Changes alone cannot prove task success. |
| Guide | “Show me where the Zoom button is” | Outline the unique visible control and show a pointer. No click. |
| Assist | “Click it for me” | Reuse the last guided name for this pet for up to a minute. Select and approve the application again. |
| Assist | “Select the Blue item”, “Expand the View menu”, “Toggle the Grid checkbox” | Request the matching accessibility operation and verify its reported state. |
| Assist | “Enter \"Pip\" into the Search field”, “Press Ctrl+A in the Search field” | Replace a writable value or use a focused native edit control. Ctrl+Z requests that control's undo. |
| Assist | “Move the pointer to the Zoom slider”, “Double click the Blue item”, “Right click the Blue item” | Resolve the accessible control again before moving the pointer or sending targeted messages. |
| Assist | “Drag the Blue item to the Red item” | Require two unique targets on one native client surface. |
| Assist | “Switch to window \"Image editor\"” | Use the full title of one visible window. |

The agent rejects ambiguous names, unavailable accessibility providers, elevated processes, shells and protected system windows. Support depends on the application's accessibility implementation. Named steps cannot be mixed with the Notepad workflow. If only input delivery can be confirmed, the agent stops before the next step and records the unverified effect. Check that app before continuing.

Use Pause, Resume, Stop or Escape. During a task, type “Wait” or “Don't click that” in the task controls. Entering a revised instruction stops the previous task and leaves the new instruction as a draft for review. Manual input after target selection may interrupt the operation first. Approval cannot be reused. Earlier changes can remain.

## Preview a Notepad plan

Use the plan field on Desktop actions to preview up to five English steps. Try `Open Notepad then append "Hello" then save a copy`. The parser recognizes a fixed set of phrases, and the quoted text stays literal. Reviewing the plan grants no access. Starting it brings up one native prompt per action. The app holds the original process handle and checks the target window and process again at every step. A denial, changed target, verification failure or interruption stops the sequence. Previous edits remain in place. Close is restricted to a final step on a saved document and is excluded after Append.

## Approve one Notepad action

Open **Desktop actions** in the installed app. Choose an operation and select **Run once**. The native Windows permission dialog shows the operation and, for Append, the exact text with escaped control characters. **No** is the default. **Yes** authorizes that one request. Cancel or Escape declines it. The app remembers no desktop access grant.

A topmost Stop button appears before observation begins. Click it, press Escape or use **Stop** in BEAN LYF. Manual input during the operation also invalidates the session. The Rust command checks cancellation between actions, including before sending changes. A message already delivered to Windows can take effect. Inspect the document before retrying a failed or interrupted action, especially Append.

Only one desktop operation can be active. A second request is rejected. The application requires one visible Notepad window with one document. It verifies the process against System32 Notepad or the Windows Notepad Store package. Ambiguous windows or editors, detected extra tabs, dialogs, changed focus, protected controls and missing accessibility information can block an action. Use an ordinary, non-elevated Notepad window. There is no elevation or permission bypass.

| Action | What BEAN LYF checks |
| --- | --- |
| Open or bring to front | Starts the system launcher only when no visible Notepad window exists. Verifies the resulting foreground window and process. |
| Open File menu | Expands an accessible menu item named **File** and checks its expanded state. Localized menu names and different UI Automation trees may be unsupported. |
| Read visible text | Queries the editor's visible UI Automation text ranges. Displays up to 2,048 characters from at most 32 ranges in the main window. |
| Append text | Accepts up to 512 characters. Reads the document, moves the caret to the end, checks the selection, appends text and compares the result with the original plus the addition. |
| Scroll | Checks that the first visible line moved in the requested direction. A document already at its limit can produce a failure. |
| Save a local copy | Reads plain text, creates a new UUID-named UTF-8 file in the app data directory and compares its bytes. The source document and its saved state stay under the user's control. |
| Close if saved | Rejects dirty editor state, an ambiguous title or an asterisk in the title. Sends one normal close request and verifies window disappearance. A save prompt requires manual handling. |

Full-document operations support up to 32,768 UTF-16 units. The inspection budget is 128 accessibility controls. The eight-second session starts after consent. UI Automation calls use 750 ms connection and transaction timeouts and editor messages use a 500 ms timeout. These checks are cooperative. A blocked OS call or disk write may delay the response.

The Notepad workflow uses a fixed action list, accessibility text and targeted editor messages. Text returned by Read visible text stays in the UI until cleared or navigation. The local activity log records action and outcome without document text, window titles or exported paths. The exported text file remains on disk.

## Restore a separate database copy

In **Settings**, choose **Find snapshots**, select a snapshot, confirm the selected copy and choose **Restore copy**. Each request creates a fresh `recovery-<UUID>/bean-lyf.sqlite3` under the app data directory. The current profile continues using the live database. The app shows the recovery directory after verification.

Only standard application snapshot filenames in `backups` qualify. The restore code checks the directory chain and rejects symbolic links, Windows reparse points, alternate streams, path traversal and unsupported database versions. A staged copy must match the source length and SHA-256 digest and pass SQLite integrity, foreign key and required-table checks for schema versions 1–4. Matching the digest proves copy fidelity only. Use snapshots from a trusted local source.

This snapshot covers the companion SQLite database. For generated portraits, knowledge, saved AI conversations, projects and local outputs, use the [offline profile backup](PROFILE_BACKUP.md) after closing the app. Preserve models and externally stored assets separately. Portable JSON companion exports are a different format.

## Check resources

Select **Check resources** in Settings for an on-demand sample. The app measures available CPU parallelism, CPU activity over roughly 150 ms, physical memory, free space on the application drive and available DXGI graphics adapters. DXGI local memory usage and budget describe the desktop process on adapter node zero. Inference subprocess allocations and total GPU utilization are outside that reading. Missing readings remain unavailable. Recommendations are conservative starting points and do not certify model compatibility.

## Validation

From the repository root on Windows with dependencies cached, run the focused suite and lint check.

```powershell
Set-Location app/src-tauri
cargo test --offline --locked -p bean-lyf-desktop --lib -- desktop_control recovery:: hardware:: --nocapture
cargo clippy --offline --locked -p bean-lyf-desktop --all-targets -- -D warnings
```

The suite uses a hidden disposable Win32 editor with real UI Automation and window messages. It exercises Unicode append, preservation of existing text, scrolling, dirty-close refusal, cancellation, process and protected-control rejection, verified text export, local counters and isolated SQLite restore. Link tests use temporary folders. The Windows junction test creates a real junction with the local Windows PowerShell installation. The symbolic-link test reports a skip if the account lacks permission to create links.

The suite does not grant desktop access or operate on a user's open applications. End-to-end acceptance with genuine Notepad, the permission prompt, Stop overlay, visible-range extraction and menu navigation still requires an interactive Windows session and the user's approval of each action.
