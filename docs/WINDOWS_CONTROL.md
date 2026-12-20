# Windows controls and local recovery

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

The desktop command accepts a fixed application and action list. It has no shell, external path, arbitrary window handle, global typing or screenshot interface. It reads accessibility text and sends targeted editor messages. Text returned by Read visible text stays in the UI until cleared or navigation. The local activity log records action and outcome without document text, window titles or exported paths. The exported text file remains on disk.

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
