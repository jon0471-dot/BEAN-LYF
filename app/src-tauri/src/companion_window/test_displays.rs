//! Per-app work areas for isolated Windows acceptance only.
use super::{Manager, Mutex, PhysicalPosition, PhysicalSize, WebviewWindow, WorkArea};
use windows::Win32::{
    Foundation::{LPARAM, WPARAM},
    UI::WindowsAndMessaging::{
        SendMessageTimeoutW, SMTO_ABORTIFHUNG, SPI_SETWORKAREA, WM_DISPLAYCHANGE, WM_EXITSIZEMOVE,
        WM_SETTINGCHANGE,
    },
};

#[derive(Default)]
pub(super) struct Screens(pub(super) Mutex<Option<Vec<WorkArea>>>);

// Fit the virtual work areas inside the real monitor. The WebView2 window and
// its native coordinates and DPI remain real throughout the exercise.
pub(crate) fn set(pet: &WebviewWindow, areas: &[([i32; 2], [u32; 2])]) {
    let app = pet.app_handle();
    app.manage(Screens::default());
    let scale = pet.scale_factor().unwrap();
    let screens = areas
        .iter()
        .map(|&([x, y], [w, h])| WorkArea {
            origin: PhysicalPosition::new(x, y),
            size: PhysicalSize::new(w, h),
            scale,
        })
        .collect();
    *app.state::<Screens>().0.lock().unwrap() = (!areas.is_empty()).then_some(screens);
}

pub(crate) enum Change {
    Unplug,
    WorkArea,
    EndMove,
}

pub(crate) fn notify(pet: &WebviewWindow, change: Change) {
    let hwnd = pet.hwnd().unwrap();
    let (message, wp, lp) = match change {
        Change::Unplug => {
            let monitor = pet.current_monitor().unwrap().unwrap();
            let size = monitor.size();
            (WM_DISPLAYCHANGE, 32, size.width | (size.height << 16))
        }
        Change::WorkArea => (WM_SETTINGCHANGE, SPI_SETWORKAREA.0, 0),
        Change::EndMove => (WM_EXITSIZEMOVE, 0, 0),
    };
    // SAFETY: notify only the isolated test window. No broadcast, pointer
    // parameters, changes to Windows settings, or calls to change displays.
    let delivered = unsafe {
        SendMessageTimeoutW(
            hwnd,
            message,
            WPARAM(wp as usize),
            LPARAM(lp as isize),
            SMTO_ABORTIFHUNG,
            2_000,
            None,
        )
    };
    assert_ne!(delivered.0, 0, "Display notification timed out");
}
