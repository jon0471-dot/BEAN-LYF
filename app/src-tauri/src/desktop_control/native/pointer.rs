//! Targeted Win32 operations. Only a deliberate pointer move uses the system
//! cursor. All other input goes to the named control's own client window.
use super::{
    control,
    target::{class, owner},
    Report, Session,
};
use windows::Win32::{
    Foundation::{HWND, LPARAM, POINT, RECT, WPARAM},
    Graphics::Gdi::ScreenToClient,
    UI::{
        Controls::{EM_CANUNDO, EM_GETSEL, EM_SETSEL},
        Input::KeyboardAndMouse::*,
        WindowsAndMessaging::*,
    },
};

const CHANGED: &str = "The selected control changed, moved or became unavailable. Stopped.";
const UNCERTAIN: &str = "Windows did not confirm delivery. Check the app before retrying.";

fn center(bounds: RECT) -> Result<POINT, String> {
    if bounds.left >= bounds.right || bounds.top >= bounds.bottom {
        return Err(CHANGED.into());
    }
    // Half-open rectangles can be one pixel wide on a negative-coordinate monitor.
    let mid = |a: i32, b: i32| (i64::from(a) + (i64::from(b) - i64::from(a)) / 2) as i32;
    Ok(POINT {
        x: mid(bounds.left, bounds.right),
        y: mid(bounds.top, bounds.bottom),
    })
}

fn pack(point: POINT) -> Result<isize, String> {
    let x = i16::try_from(point.x).map_err(|_| CHANGED)? as u16;
    let y = i16::try_from(point.y).map_err(|_| CHANGED)? as u16;
    Ok((u32::from(y) << 16 | u32::from(x)) as isize)
}

fn client_point(hwnd: HWND, mut point: POINT) -> Result<POINT, String> {
    let mut bounds = RECT::default();
    unsafe {
        GetClientRect(hwnd, &mut bounds).map_err(|_| CHANGED)?;
        ScreenToClient(hwnd, &mut point).ok().map_err(|_| CHANGED)?;
    }
    if point.x < 0 || point.y < 0 || point.x >= bounds.right || point.y >= bounds.bottom {
        return Err("Only controls inside the app's client area are supported.".into());
    }
    Ok(point)
}

fn send(hwnd: HWND, msg: u32, w: usize, l: isize) -> Result<usize, String> {
    let mut result = 0;
    let sent = unsafe {
        SendMessageTimeoutW(
            hwnd,
            msg,
            WPARAM(w),
            LPARAM(l),
            SMTO_BLOCK | SMTO_ABORTIFHUNG | SMTO_ERRORONEXIT,
            200,
            Some(&mut result),
        )
    };
    if sent.0 == 0 {
        return Err(UNCERTAIN.into());
    }
    Ok(result)
}

fn foreground() -> Result<GUITHREADINFO, String> {
    let mut gui = GUITHREADINFO {
        cbSize: std::mem::size_of::<GUITHREADINFO>() as u32,
        ..Default::default()
    };
    unsafe { GetGUIThreadInfo(0, &mut gui) }.map_err(|_| CHANGED)?;
    Ok(gui)
}

// The same bounded sequence runs against a recording sink in tests. Never
// retry a partly delivered gesture or fall back to system-wide injection.
fn sequence(
    verb: &str,
    start: POINT,
    destination: Option<POINT>,
    mut step: impl FnMut(u32, usize, POINT) -> Result<(), String>,
) -> Result<(), String> {
    const LEFT: usize = 1;
    const RIGHT: usize = 2;
    match (verb, destination) {
        ("rightClick", None) => {
            step(WM_RBUTTONDOWN, RIGHT, start)?;
            step(WM_RBUTTONUP, 0, start)
        }
        ("doubleClick", None) => {
            step(WM_LBUTTONDOWN, LEFT, start)?;
            step(WM_LBUTTONUP, 0, start)?;
            step(WM_LBUTTONDBLCLK, LEFT, start)?;
            step(WM_LBUTTONUP, 0, start)
        }
        ("drag", Some(end)) if end != start => {
            pack(start)?;
            pack(end)?;
            step(WM_LBUTTONDOWN, LEFT, start)?;
            for i in 1..=8 {
                let advance = |a: i32, b: i32| a + (b - a) * i / 8;
                let point = POINT {
                    x: advance(start.x, end.x),
                    y: advance(start.y, end.y),
                };
                step(WM_MOUSEMOVE, LEFT, point)?;
            }
            step(WM_LBUTTONUP, 0, end)
        }
        _ => Err("Unsupported gesture or missing distinct destination.".into()),
    }
}

struct Control<'a> {
    name: &'a str,
    bounds: RECT,
    root: HWND,
    pid: u32,
    hwnd: HWND,
    screen: POINT,
    client: POINT,
}

impl<'a> Control<'a> {
    fn resolve(name: &'a str, (root, bounds): (HWND, RECT)) -> Result<Self, String> {
        let screen = center(bounds)?;
        let hwnd = unsafe { WindowFromPoint(screen) };
        let pid = owner(root);
        if pid == 0 || owner(hwnd) != pid {
            return Err(CHANGED.into());
        }
        Ok(Self {
            name,
            bounds,
            root,
            pid,
            hwnd,
            screen,
            client: client_point(hwnd, screen)?,
        })
    }

    fn owns(&self, hwnd: HWND) -> bool {
        owner(self.root) == self.pid
            && owner(hwnd) == self.pid
            && (hwnd == self.root || unsafe { IsChild(self.root, hwnd) }.as_bool())
    }

    fn check(&self, session: &Session<'_>, keyboard: bool, pressed: bool) -> Result<(), String> {
        session.check()?;
        let gui = foreground()?;
        if gui.hwndActive != self.root
            || (keyboard && gui.hwndFocus != self.hwnd)
            || (!gui.hwndCapture.is_invalid() && (!pressed || gui.hwndCapture != self.hwnd))
            || (gui.flags & (GUI_INMOVESIZE | GUI_INMENUMODE)).0 != 0
            || !self.owns(self.hwnd)
            || !unsafe { IsWindowEnabled(self.root) }.as_bool()
            || !unsafe { IsWindowEnabled(self.hwnd) }.as_bool()
            || !unsafe { IsWindowVisible(self.hwnd) }.as_bool()
            || unsafe { WindowFromPoint(self.screen) } != self.hwnd
            || client_point(self.hwnd, self.screen)? != self.client
        {
            return Err(CHANGED.into());
        }
        // Keys held during app selection can precede the session input timestamp.
        if [
            VK_ESCAPE,
            VK_CONTROL,
            VK_SHIFT,
            VK_MENU,
            VK_LWIN,
            VK_RWIN,
            VK_LBUTTON,
            VK_RBUTTON,
            VK_MBUTTON,
            VK_XBUTTON1,
            VK_XBUTTON2,
        ]
        .iter()
        .any(|key| unsafe { GetAsyncKeyState(i32::from(key.0)) } < 0)
        {
            return Err("Release held keys and mouse buttons before requesting control.".into());
        }
        session.check()
    }

    fn confirm_name(&self, session: &Session<'_>) -> Result<(), String> {
        if control::locate(self.name, session)? != (self.root, self.bounds) {
            return Err(CHANGED.into());
        }
        Ok(())
    }

    fn gesture(
        &self,
        session: &Session<'_>,
        verb: &str,
        end: Option<&Control<'_>>,
    ) -> Result<Report, String> {
        // No shell or OLE drag, cross-window drop or release over another client.
        if let Some(end) = end {
            if end.hwnd != self.hwnd || end.root != self.root {
                return Err("Drag requires two controls on one app surface.".into());
            }
            self.confirm_name(session)?;
        }
        let mut held = false;
        let result = sequence(
            verb,
            self.client,
            end.map(|e| e.client),
            |msg, buttons, point| {
                if msg == WM_MOUSEMOVE {
                    session.wait()?;
                    let mut screen = point;
                    unsafe {
                        windows::Win32::Graphics::Gdi::ClientToScreen(self.hwnd, &mut screen)
                    }
                    .ok()
                    .map_err(|_| CHANGED)?;
                    if unsafe { WindowFromPoint(screen) } != self.hwnd {
                        return Err(CHANGED.into());
                    }
                }
                if msg == WM_LBUTTONDBLCLK {
                    self.confirm_name(session)?;
                }
                if let Some(end) = end {
                    if msg == WM_LBUTTONUP {
                        end.confirm_name(session)?;
                    }
                    if unsafe { WindowFromPoint(end.screen) } != end.hwnd
                        || client_point(end.hwnd, end.screen)? != end.client
                    {
                        return Err(CHANGED.to_string());
                    }
                }
                let lparam = pack(point)?;
                self.check(session, false, held)?;
                // Even a timed-out down message might already have been received.
                held = true;
                let delivered = send(self.hwnd, msg, buttons, lparam);
                // A context menu may run a modal loop inside WM_RBUTTONUP.
                // Confirm that the selected app owns the menu before accepting it.
                if delivered.is_err() && msg == WM_RBUTTONUP {
                    let gui = foreground()?;
                    if gui.hwndActive == self.root
                        && gui.flags.contains(GUI_INMENUMODE)
                        && self.owns(gui.hwndMenuOwner)
                    {
                        held = false;
                        return Ok(());
                    }
                }
                delivered?;
                held = !matches!(msg, WM_LBUTTONUP | WM_RBUTTONUP);
                Ok(())
            },
        );
        if held && self.owns(self.hwnd) {
            // A normal mouse-up could commit a drop or click after Stop.
            // Cancel capture on the original window instead. Never replay input.
            let _ = send(self.hwnd, WM_CANCELMODE, 0, 0);
        }
        result?;
        session.check()?;
        Ok(Report::delivered(
            "Delivered the pointer messages. Check the app for the result.",
        ))
    }

    fn shortcut(&self, session: &Session<'_>, value: &str) -> Result<Report, String> {
        let guard = || self.check(session, true, false);
        guard()?;
        let report = match value {
            "selectAll" | "undo" => edit(self.hwnd, value, guard)?,
            "next" | "previous" => {
                let back = value == "previous";
                if class(self.root) != "#32770" {
                    return Err("Tab navigation requires a native Windows dialog.".into());
                }
                let next = unsafe { GetNextDlgTabItem(self.root, Some(self.hwnd), back) }
                    .map_err(|_| CHANGED)?;
                if next == self.hwnd
                    || !self.owns(next)
                    || !unsafe { IsWindowVisible(next) }.as_bool()
                    || !unsafe { IsWindowEnabled(next) }.as_bool()
                {
                    return Err(CHANGED.into());
                }
                guard()?;
                send(self.root, WM_NEXTDLGCTL, usize::from(back), 0)?;
                if foreground()?.hwndFocus != next {
                    return Err("Couldn't verify the requested focus change.".into());
                }
                Report::verified("Verified the dialog moved focus to the requested control.")
            }
            "find" | "escape" => {
                // No modifier emulation, character insertion or global input.
                let key = if value == "find" { VK_F3 } else { VK_ESCAPE };
                let scan = unsafe { MapVirtualKeyW(u32::from(key.0), MAPVK_VK_TO_VSC) };
                let down = 1 | ((scan & 0xff) << 16);
                guard()?;
                send(self.hwnd, WM_KEYDOWN, usize::from(key.0), down as isize)?;
                guard()?;
                send(
                    self.hwnd,
                    WM_KEYUP,
                    usize::from(key.0),
                    (down | 0xc0000000) as isize,
                )?;
                Report::delivered("Delivered the key messages. The app may ignore them.")
            }
            _ => return Err("Unsupported shortcut.".into()),
        };
        session.check()?;
        Ok(report)
    }
}

fn edit(hwnd: HWND, value: &str, guard: impl Fn() -> Result<(), String>) -> Result<Report, String> {
    let style = unsafe { GetWindowLongW(hwnd, GWL_STYLE) };
    if !matches!(
        class(hwnd).as_str(),
        "Edit" | "RICHEDIT50W" | "RichEditD2DPT" | "RichEdit20W"
    ) || style & ES_PASSWORD != 0
    {
        return Err("Choose a standard, non-password Windows text control.".into());
    }
    guard()?;
    match value {
        "selectAll" => {
            let length = send(hwnd, WM_GETTEXTLENGTH, 0, 0)?;
            guard()?;
            send(hwnd, EM_SETSEL, 0, -1)?;
            guard()?;
            let selection = send(hwnd, EM_GETSEL, 0, 0)?;
            if length > 0 && length < 65535 && selection == length << 16 {
                Ok(Report::verified(
                    "Verified selection of all text in the control.",
                ))
            } else {
                Ok(Report::delivered(
                    "Delivered Select All. Couldn't verify the full selection.",
                ))
            }
        }
        "undo" => {
            if style & ES_READONLY != 0 || send(hwnd, EM_CANUNDO, 0, 0)? == 0 {
                return Err("This text control has no available undo.".into());
            }
            guard()?;
            if send(hwnd, WM_UNDO, 0, 0)? == 0 {
                return Err("The text control did not confirm undo.".into());
            }
            Ok(Report::verified("The text control confirmed undo."))
        }
        _ => Err("Unsupported edit shortcut.".into()),
    }
}

pub(super) fn run(
    verb: &str,
    name: &str,
    value: &str,
    session: &Session<'_>,
) -> Result<Report, String> {
    if name.trim().is_empty() {
        return Err("A named control is required.".into());
    }
    if verb == "shortcut" {
        return Control::resolve(name, control::focused(name, session)?)?.shortcut(session, value);
    }
    let source = Control::resolve(name, control::locate(name, session)?)?;
    match verb {
        "pointer" => {
            source.check(session, false, false)?;
            unsafe { SetCursorPos(source.screen.x, source.screen.y) }.map_err(|_| UNCERTAIN)?;
            let mut actual = POINT::default();
            unsafe { GetCursorPos(&mut actual) }.map_err(|_| UNCERTAIN)?;
            source.check(session, false, false)?;
            if actual != source.screen {
                return Err("Couldn't verify the pointer position.".into());
            }
            Ok(Report::verified(
                "Verified the pointer at the named control.",
            ))
        }
        "doubleClick" | "rightClick" => source.gesture(session, verb, None),
        "drag" if !value.trim().is_empty() => {
            let end = Control::resolve(value, control::locate(value, session)?)?;
            end.check(session, false, false)?;
            source.gesture(session, verb, Some(&end))
        }
        _ => Err("Unsupported or incomplete pointer action.".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;
    use windows::core::w;

    #[test]
    fn hidden_receiver_observes_targeted_pointer_messages_and_interruption() {
        use std::cell::RefCell;
        use windows::Win32::{
            Foundation::LRESULT,
            UI::Shell::{DefSubclassProc, SetWindowSubclass},
        };
        thread_local! {
            static MESSAGES: RefCell<Vec<(u32,usize,isize)>> = const { RefCell::new(Vec::new()) };
        }
        // Intercept every gesture before the static control's default handler
        // could request focus or capture. No window becomes visible.
        unsafe extern "system" fn receive(
            hwnd: HWND,
            msg: u32,
            w: WPARAM,
            l: LPARAM,
            _id: usize,
            _data: usize,
        ) -> LRESULT {
            if matches!(
                msg,
                WM_LBUTTONDOWN
                    | WM_LBUTTONUP
                    | WM_LBUTTONDBLCLK
                    | WM_RBUTTONDOWN
                    | WM_RBUTTONUP
                    | WM_MOUSEMOVE
            ) {
                MESSAGES.with_borrow_mut(|log| log.push((msg, w.0, l.0)));
                return LRESULT(77);
            }
            unsafe { DefSubclassProc(hwnd, msg, w, l) }
        }
        struct Hidden(HWND);
        impl Drop for Hidden {
            fn drop(&mut self) {
                let _ = unsafe { DestroyWindow(self.0) };
            }
        }
        let fixture = Hidden(
            unsafe {
                CreateWindowExW(
                    WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW,
                    w!("STATIC"),
                    w!("Target"),
                    WS_POPUP,
                    0,
                    0,
                    180,
                    96,
                    None,
                    None,
                    None,
                    None,
                )
            }
            .unwrap(),
        );
        let hwnd = fixture.0;
        assert!(!unsafe { IsWindowVisible(hwnd) }.as_bool());
        assert!(unsafe { SetWindowSubclass(hwnd, Some(receive), 1, 0) }.as_bool());
        let start = POINT { x: 16, y: 24 };
        let end = POINT { x: 80, y: 72 };
        let deliver = |msg, buttons, point| {
            assert_eq!(send(hwnd, msg, buttons, pack(point)?)?, 77);
            Ok(())
        };
        let received = || MESSAGES.with_borrow_mut(std::mem::take);
        sequence("rightClick", start, None, deliver).unwrap();
        assert_eq!(
            received(),
            [(WM_RBUTTONDOWN, 2, 0x180010), (WM_RBUTTONUP, 0, 0x180010)]
        );
        sequence("doubleClick", start, None, deliver).unwrap();
        assert_eq!(
            received(),
            [
                (WM_LBUTTONDOWN, 1, 0x180010),
                (WM_LBUTTONUP, 0, 0x180010),
                (WM_LBUTTONDBLCLK, 1, 0x180010),
                (WM_LBUTTONUP, 0, 0x180010),
            ]
        );
        sequence("drag", start, Some(end), deliver).unwrap();
        let drag = received();
        assert_eq!(drag.len(), 10);
        assert_eq!(drag[0], (WM_LBUTTONDOWN, 1, 0x180010));
        assert_eq!(drag[4], (WM_MOUSEMOVE, 1, 0x300030));
        assert_eq!(drag[9], (WM_LBUTTONUP, 0, 0x480050));
        // Stop after the first down message. No final drop or second attempt.
        let op = super::super::Operation(std::sync::Arc::default());
        assert!(sequence("drag", start, Some(end), |msg, buttons, point| {
            op.check()?;
            deliver(msg, buttons, point)?;
            op.0.stop.store(true, std::sync::atomic::Ordering::Release);
            Ok(())
        })
        .is_err());
        assert_eq!(received(), [(WM_LBUTTONDOWN, 1, 0x180010)]);
        assert!(!unsafe { IsWindowVisible(hwnd) }.as_bool());
    }

    #[test]
    fn bounds_and_mouse_coordinates_cannot_wrap() {
        assert!(center(RECT::default()).is_err());
        assert_eq!(
            center(RECT {
                left: -31,
                top: -21,
                right: -30,
                bottom: -15
            })
            .unwrap(),
            POINT { x: -31, y: -18 }
        );
        assert_eq!(pack(POINT { x: 42, y: 13 }).unwrap(), (13 << 16) | 42);
        assert!(pack(POINT { x: 32768, y: 1 }).is_err());
        assert!(pack(POINT { x: 1, y: -32769 }).is_err());
    }

    #[test]
    fn pointer_sequences_are_bounded_and_never_drop_after_interruption() {
        let start = POINT { x: 20, y: 80 };
        let end = POINT { x: 46, y: 2 };
        let mut events = Vec::new();
        for verb in ["rightClick", "doubleClick"] {
            sequence(verb, start, None, |m, b, p| {
                assert_eq!(p, start);
                events.push((m, b));
                Ok(())
            })
            .unwrap();
        }
        assert_eq!(
            events,
            [
                (WM_RBUTTONDOWN, 2),
                (WM_RBUTTONUP, 0),
                (WM_LBUTTONDOWN, 1),
                (WM_LBUTTONUP, 0),
                (WM_LBUTTONDBLCLK, 1),
                (WM_LBUTTONUP, 0)
            ]
        );
        for invalid in [None, Some(start), Some(POINT { x: i32::MAX, y: 0 })] {
            assert!(sequence("drag", start, invalid, |_, _, _| unreachable!()).is_err());
        }
        let mut delivered = vec![];
        sequence("drag", start, Some(end), |m, b, p| {
            delivered.push((m, b, p));
            Ok(())
        })
        .unwrap();
        assert_eq!(delivered.len(), 10);
        assert_eq!(delivered[0], (WM_LBUTTONDOWN, 1, start));
        assert_eq!(delivered[8], (WM_MOUSEMOVE, 1, end));
        assert_eq!(delivered[9], (WM_LBUTTONUP, 0, end));
        for stop in 0..10 {
            let mut partial = vec![];
            assert!(sequence("drag", start, Some(end), |m, b, p| {
                if partial.len() == stop {
                    return Err("Stop".into());
                }
                partial.push((m, b, p));
                Ok(())
            })
            .is_err());
            assert_eq!(partial, delivered[..stop]);
        }
    }

    #[test]
    fn hidden_edit_verifies_select_all_undo_and_takeover_without_input_injection() {
        use windows::Win32::UI::Controls::EM_REPLACESEL;
        // Hidden, nonactivating, same-thread control. No UIA enumeration,
        // cursor motion, system key events, focus changes or other applications.
        unsafe {
            let hwnd = CreateWindowExW(
                WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW,
                w!("EDIT"),
                w!("Original"),
                WS_POPUP,
                0,
                0,
                240,
                96,
                None,
                None,
                None,
                None,
            )
            .unwrap();
            assert!(!IsWindowVisible(hwnd).as_bool());
            assert!(edit(hwnd, "run", || Ok(())).is_err());
            assert!(edit(hwnd, "undo", || Ok(())).is_err());
            let before = send(hwnd, EM_GETSEL, 0, 0).unwrap();
            let calls = Cell::new(0);
            assert!(edit(hwnd, "selectAll", || {
                if calls.replace(1) == 0 {
                    Ok(())
                } else {
                    Err("Takeover".into())
                }
            })
            .is_err());
            assert_eq!(send(hwnd, EM_GETSEL, 0, 0).unwrap(), before);
            assert!(edit(hwnd, "selectAll", || Ok(()))
                .unwrap()
                .summary
                .starts_with("Verified"));
            assert_eq!(send(hwnd, EM_GETSEL, 0, 0).unwrap(), 8 << 16);
            send(hwnd, EM_REPLACESEL, 1, w!("Test").as_ptr() as isize).unwrap();
            assert_eq!(send(hwnd, WM_GETTEXTLENGTH, 0, 0).unwrap(), 4);
            edit(hwnd, "undo", || Ok(())).unwrap();
            assert_eq!(send(hwnd, WM_GETTEXTLENGTH, 0, 0).unwrap(), 8);
            DestroyWindow(hwnd).unwrap();
        }
    }
}
