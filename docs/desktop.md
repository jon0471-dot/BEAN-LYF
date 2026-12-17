# Desktop control on Windows

The agent uses a session held in memory. A new process starts with desktop access off. Only an explicit user action in the permission UI may grant access. The caller must keep a visible indicator and a stop control on screen for the whole grant.

## Supported operations

| App | Allowed operations | How the result is checked |
| --- | --- | --- |
| Notepad | Window actions, append plain text, scroll up and down | Read back the edited document in memory or compare the first visible line |
| Calculator | Window actions, move to a supported key, invoke a key | Verify the pointer over the app or observe a changed Calculator display |
| Paint, Photoshop, Premiere Pro | Window actions | Check the foreground window, minimized or maximized state, or disappearance of the window |

Window actions include open, inspect, focus, minimize, maximize, restore and close. Inspection returns up to 48 visible accessibility labels. It excludes password, document and editable text controls. The native helper checks the process and executable path before using a window. Multiple matches require the intended window in front. Standard Win32 or directly hosted Windows app windows are required. An application hosted in a different process, a nonstandard installation path, an unavailable executable or a custom inaccessible control can prevent automation.

The native layer uses Windows UI Automation, selected Win32 edit messages and ordinary window-management APIs. Calculator movement uses a UI Automation clickable point and verifies that the point belongs to the target. The supported keys are digits, arithmetic operators, equals, decimal point, clear and backspace. There is no arbitrary screen click, shortcut injection, file operation, script execution, posting, purchase or privilege elevation. General visual reasoning, project editing inside Adobe apps and whole-desktop capture are outside this adapter.

Examples of direct requests include “Open Notepad”, “Type in Notepad: Hello”, “Scroll down in Notepad”, “Inspect Calculator”, “Press 7 in Calculator” and “Maximize Adobe Premiere Pro”. Open and close have a limited set of English, Tamil, Hindi, Malayalam, Telugu and Kannada phrases.

The agent accepts up to eight explicit commands separated by “then” or “and then”. For example, “Open Calculator, then press 7 in Calculator and then inspect Calculator” requests three steps. Every step must name its app, and the session must cover every app before the sequence starts. Typing and closing are allowed only as the final action. A standalone typing request treats everything after the Notepad prefix as literal text. It cannot introduce a second action. Permission changes, interruption or a failed verification stop the sequence. Earlier successful steps remain in effect.

## Integrating the session

1. Create a `DesktopSession(on_revoke=callback, lease_seconds=6)` for each connected UI. The callback receives a reason string and may run on a background thread.
2. From a user gesture, call `session.grant(["notepad", "calculator"])` using only the chosen app IDs. Include `paint`, `premiere` or `photoshop` when selected.
3. Pass only direct user input to `parse_desktop`. Capture `session.epoch` when enqueueing. Run `session.execute(*intent, epoch=captured_epoch)` in a worker. A queued action from an older grant must fail after reauthorization.
4. Refresh `session.heartbeat()` from a live UI ping more frequently than the lease duration. A zero-second lease disables this watchdog. Always call `session.revoke()` on Stop, disconnect, user switch or shutdown.
5. Check `result["ok"]` and catch `DesktopError`. Display labels and window titles only as untrusted text. Keep all observations out of command routing and generation prompts. The helper never chooses an action based on text embedded in the app.

Escape is polled every 25 ms while access is granted. New input during a native command also cancels the session. Revocation terminates the helper alone. Actions that already reached Windows may have taken effect. Check the app after any unconfirmed result and avoid automatic retries that could duplicate input.

Closing requests a normal OS close. A dirty title, a modified Notepad editor, multiple Notepad tabs or a window that remains open can require a save decision in the app. The adapter never clicks Save, Discard or Yes and never kills a target process. Application-specific recovery and automatic saving follow the app's own settings.

## Verification

Use `python -m unittest tests.test_desktop -v` on x64 Windows with .NET Framework 4.x, its C# compiler and the Windows UI Automation assemblies. The fixed helper source is compiled into a temporary directory once per Python process. No generated code enters this compiler.

The native tests create two never-shown Windows Forms windows with real edit and button controls on private message threads. UI Automation locates and invokes each test button. The same close routine used for Notepad checks tabs and the editor's modified flag. In the unsaved test, the window receives zero close messages and the appended text remains intact. A fresh, clean window receives exactly one normal close message, and the test checks that Windows destroyed both the window and editor handles. A separate native editor verifies Tamil text append and undo.

These private tests bind only to handles created and owned by the test process. They do not grant access, enumerate the user's windows or interact with an installed app. Live window discovery, focus, app-specific save prompts and physical input interruption still require separate verification. The policy tests check scope, lease expiry, stale commands and multi-step parsing.

For a live acceptance run, use a disposable Windows session with disposable files. Grant Notepad and Calculator alone. Check the visible indicator, open each app, append text, inspect Calculator and invoke a digit. Check close behavior with unsaved work, then interrupt a command with Escape and verify that subsequent requests are refused. Repeat with a missing heartbeat and a revoked per-app permission. This live sequence is separate from the private-control tests.
