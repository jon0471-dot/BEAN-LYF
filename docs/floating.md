# Floating companion

In compact mode, drag the character to move it. Click the character or name to return to the main window. The Stop button stays visible even with a long name. Esc also stops the current operation when the compact window has focus. Closing the compact window asks the main window to reopen.

## Integration

`godot/floating.gd` creates a native 242 × 288 window in the existing Godot process. The window uses the same rig, identity specification, expression vocabulary and speech envelope as the main view. It creates no worker, microphone session or desktop grant. The host owns permissions and must revoke desktop access before minimizing the main window.

* Add one instance to the host. Connect `return_requested` to the host's restore handler and `stop_requested` to its task and audio stop handler.
* Call `show_companion(spec, companion_name)` before minimizing the main window. The window starts near the lower-right corner of the current usable display and keeps its position during the session.
* Forward `react(emotion, duration)` and `set_speech(amount)` as they change. A speech amount of zero closes the mouth.
* Call `hide_companion()` when returning to the main view. This also disables the hidden rig's per-frame updates.

The project enables per-pixel transparency. The child window is native and non-transient so it can stay visible while the parent is minimized. The application does not enable global keyboard monitoring for the compact window.

## Integration check

From the project root, run on Windows with a real graphics driver.

```powershell
& ".\.tools\Godot_v4.7.2-stable_win64_console.exe" --path godot --position "-32000,-32000" --resolution 32x32 --audio-driver Dummy --disable-vsync --script res://floating_test.gd
```

All eleven assertions passed with Godot 4.7.2 and the OpenGL compatibility renderer on an RTX A4000. The test reads the rendered window's alpha channel, checks the mouth morph and verifies that the child remains drawable after minimizing the real main window. Local Godot input events exercise both buttons and the character click. The test sends no pointer or keyboard input to Windows. Native mouse dragging, monitor changes and display scaling remain manual checks.
