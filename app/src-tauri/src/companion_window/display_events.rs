//! Windows sends display and taskbar changes to top-level windows, even
//! when no move, resize or Tauri scale event is generated for the pet.
use super::{schedule_save, AppHandle, Layout, Manager, Ordering, View, WebviewWindow};
use std::{
    cell::RefCell,
    panic::{catch_unwind, AssertUnwindSafe},
};
use windows::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, WPARAM},
    UI::{
        Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass},
        WindowsAndMessaging::{
            SPI_SETWORKAREA, WM_DISPLAYCHANGE, WM_DPICHANGED, WM_ENTERSIZEMOVE, WM_EXITSIZEMOVE,
            WM_NCDESTROY, WM_SETTINGCHANGE,
        },
    },
};

const SUBCLASS: usize = 1;

// There is one companion per app. Keep the listener on its owning UI thread
// and never pass Rust pointers or borrowed state through Windows messages.
struct Listener {
    hwnd: HWND,
    app: AppHandle,
    moving: bool,
    pending: bool,
}

thread_local! {
    static LISTENER: RefCell<Option<Listener>> = const { RefCell::new(None) };
}

pub(super) fn install(window: &WebviewWindow) {
    let pet = window.clone();
    let _ = window.run_on_main_thread(move || {
        let Ok(hwnd) = pet.hwnd() else { return };
        // SAFETY: pet owns this live HWND, we are on its UI thread, and the
        // callback has static lifetime. Its reference-data argument is unused.
        if unsafe { SetWindowSubclass(hwnd, Some(callback), SUBCLASS, 0) }.as_bool() {
            LISTENER.set(Some(Listener {
                hwnd,
                app: pet.app_handle().clone(),
                moving: false,
                pending: false,
            }));
        }
    });
}

unsafe extern "system" fn callback(
    hwnd: HWND,
    message: u32,
    wp: WPARAM,
    lp: LPARAM,
    id: usize,
    _: usize,
) -> LRESULT {
    // Only defer changes to the existing coalesced Tauri bounds handler.
    // No window movement, file access or database work in the window proc.
    if matches!(
        message,
        WM_DISPLAYCHANGE | WM_DPICHANGED | WM_ENTERSIZEMOVE | WM_EXITSIZEMOVE | WM_NCDESTROY
    ) || (message == WM_SETTINGCHANGE && wp.0 == SPI_SETWORKAREA.0 as usize)
    {
        let _ = catch_unwind(AssertUnwindSafe(|| {
            if message == WM_NCDESTROY {
                // SAFETY: removing this same subclass on its own UI thread
                // before forwarding the final destruction message.
                let _ = unsafe { RemoveWindowSubclass(hwnd, Some(callback), id) };
            }
            let notify = LISTENER.try_with(|cell| {
                let mut slot = cell.try_borrow_mut().ok()?;
                let listener = slot.as_mut().filter(|listener| listener.hwnd == hwnd)?;
                match message {
                    WM_NCDESTROY => {
                        *slot = None;
                        return None;
                    }
                    WM_ENTERSIZEMOVE => {
                        if let Some(layout) = listener.app.try_state::<Layout>() {
                            layout.manual_move.fetch_add(1, Ordering::AcqRel);
                        }
                        listener.moving = true;
                    }
                    WM_EXITSIZEMOVE => listener.moving = false,
                    _ => listener.pending = true,
                }
                if listener.moving {
                    return None;
                }
                Some((listener.app.clone(), std::mem::take(&mut listener.pending)))
            });
            if let Ok(Some((app, changed))) = notify {
                if let Some(layout) = app.try_state::<Layout>() {
                    // Dropping onto a larger monitor at the same DPI sends
                    // no scale event. Release any temporary size cap then.
                    if changed
                        || layout
                            .view
                            .try_lock()
                            .is_ok_and(|view| matches!(*view, View::Fitted { .. }))
                    {
                        layout.reflow.store(true, Ordering::Release);
                        schedule_save(&app);
                    }
                }
            }
        }));
    }
    // SAFETY: forward each message and its original arguments exactly once.
    unsafe { DefSubclassProc(hwnd, message, wp, lp) }
}
