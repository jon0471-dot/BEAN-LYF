//! Hidden Win32 fixture. Never enumerate, activate or type into a user's windows.
use super::*;
use std::{sync::mpsc, thread, time::Duration};
use windows::core::{w, PCWSTR};

// Both fixtures register providers in this process. Keep their COM apartments
// from shutting down while another fixture is discovering a control.
pub(in super::super) static UIA: std::sync::Mutex<()> = std::sync::Mutex::new(());

pub(in super::super) struct Fixture {
    pub(in super::super) hwnd: HWND,
    worker: Option<thread::JoinHandle<()>>,
}

impl Fixture {
    fn create(style: i32) -> Self {
        Self::popup(|| (w!("EDIT"), w!("Original")), style)
    }

    pub(in super::super) fn button() -> Self {
        Self::popup(|| (w!("BUTTON"), w!("Export…")), 0)
    }

    fn popup(labels: fn() -> (PCWSTR, PCWSTR), style: i32) -> Self {
        let (send, recv) = mpsc::sync_channel(1);
        let worker = thread::spawn(move || unsafe {
            let (class_name, caption) = labels();
            let hwnd = CreateWindowExW(
                WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW,
                class_name,
                caption,
                WS_POPUP | WS_VSCROLL | WINDOW_STYLE(style as u32),
                0,
                0,
                320,
                96,
                None,
                None,
                None,
                None,
            )
            .unwrap();
            // Exercise fallback font loading on the owning thread before the
            // timed, cross-thread edit. A fresh runner may need to build its
            // font cache for the first Tamil and supplementary-plane glyphs.
            if style & ES_MULTILINE != 0 && style & ES_READONLY == 0 {
                SetWindowTextW(hwnd, w!("நன்றி 🐾")).unwrap();
                SetWindowTextW(hwnd, w!("Original")).unwrap();
            }
            send.send(hwnd.0 as usize).unwrap();
            let mut message = MSG::default();
            while GetMessageW(&mut message, None, 0, 0).0 > 0 {
                if message.message == WM_CLOSE {
                    break;
                }
                let _ = TranslateMessage(&message);
                DispatchMessageW(&message);
            }
            let _ = DestroyWindow(hwnd);
        });
        let hwnd = HWND(recv.recv_timeout(Duration::from_secs(3)).unwrap() as _);
        assert!(!unsafe { IsWindowVisible(hwnd) }.as_bool());
        Self {
            hwnd,
            worker: Some(worker),
        }
    }

    fn editor(&self) -> Editor {
        let apartment = Apartment::begin().unwrap();
        let automation = automation().unwrap();
        Editor {
            file_menu: None,
            hwnd: self.hwnd,
            root: self.hwnd,
            pid: std::process::id(),
            element: self.element(&automation),
            _apartment: apartment,
        }
    }

    pub(in super::super) fn element(&self, automation: &IUIAutomation2) -> IUIAutomationElement {
        // The HWND exists before its owner begins pumping accessibility
        // messages. Retry only discovery, never a write or an assertion.
        let deadline = std::time::Instant::now() + Duration::from_secs(2);
        loop {
            match unsafe { automation.ElementFromHandle(self.hwnd) } {
                Ok(element) => return element,
                Err(err)
                    if err.code() == windows::Win32::Foundation::E_FAIL
                        && std::time::Instant::now() < deadline =>
                {
                    thread::sleep(Duration::from_millis(25));
                }
                Err(err) => panic!("UI Automation could not locate the fixture: {err}"),
            }
        }
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = unsafe { PostMessageW(Some(self.hwnd), WM_CLOSE, WPARAM(0), LPARAM(0)) };
        self.worker.take().unwrap().join().unwrap();
    }
}

#[test]
fn native_edit_verifies_append_scroll_and_dirty_close_guard() {
    let _guard = UIA.lock().unwrap();
    let fixture = Fixture::create(ES_MULTILINE | ES_AUTOVSCROLL);
    let editor = fixture.editor();
    let guard = || Ok(());
    assert_eq!(editor.document(&guard).unwrap(), "Original");
    editor.ensure_clean(&guard).unwrap();
    editor.message(EM_SETSEL, 0, 5).unwrap();
    let text = "\nநன்றி 🐾".repeat(20);
    editor.append(&text, &guard).unwrap();
    assert_eq!(
        editor.document(&guard).unwrap().replace("\r\n", "\n"),
        format!("Original{text}")
    );
    assert!(editor.ensure_clean(&guard).is_err());
    let first_line = editor.message(EM_GETFIRSTVISIBLELINE, 0, 0).unwrap();
    editor.scroll(first_line == 0, &guard).unwrap();
    editor.scroll(first_line != 0, &guard).unwrap();
    assert!(editor
        .append("should not run", &|| Err("Stop".into()))
        .is_err());
    assert!(!editor.document(&guard).unwrap().contains("should not run"));
}

#[test]
fn native_edit_rejects_protected_controls_and_wrong_process() {
    let _guard = UIA.lock().unwrap();
    let readonly = Fixture::create(ES_MULTILINE | ES_READONLY);
    assert!(!supported(readonly.hwnd));
    let password = Fixture::create(ES_PASSWORD);
    assert!(!supported(password.hwnd));
    let fixture = Fixture::create(ES_MULTILINE);
    let mut editor = fixture.editor();
    editor.pid = 0;
    assert!(editor.document(&|| Ok(())).is_err());
}
