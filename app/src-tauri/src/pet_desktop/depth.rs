//! Change only our own stacking position. The timer belongs to the native
//! worker so closing or reloading the web view cannot strand the pet.
use std::sync::atomic::{AtomicU8, Ordering};
use std::time::{Duration, Instant};
use tauri::WebviewWindow;
use windows::Win32::{Foundation::HWND, UI::WindowsAndMessaging::*};

const IDLE: u8 = 0;
const BEHIND: u8 = 1;
const STOPPING: u8 = 2;
static STATE: AtomicU8 = AtomicU8::new(IDLE);
pub(super) fn stop() {
    let _ = STATE.compare_exchange(BEHIND, STOPPING, Ordering::AcqRel, Ordering::Acquire);
}

fn place(pet: HWND, after: HWND) -> Result<(), String> {
    unsafe {
        SetWindowPos(
            pet,
            Some(after),
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOOWNERZORDER,
        )
    }
    .map_err(|_| "Windows refused to change the pet's stacking position.".to_string())
}
fn on_top(hwnd: HWND) -> bool {
    unsafe { GetWindowLongW(hwnd, GWL_EXSTYLE) as u32 & WS_EX_TOPMOST.0 != 0 }
}

pub(super) fn fly(window: &WebviewWindow) -> Result<(), String> {
    let hwnd = window.hwnd().map_err(|e| e.to_string())?;
    STATE
        .compare_exchange(IDLE, BEHIND, Ordering::AcqRel, Ordering::Acquire)
        .map_err(|_| "A background flight is already active.")?;
    let result = (|| {
        let top = on_top(hwnd);
        place(hwnd, HWND_BOTTOM)?;
        let lowered = !on_top(hwnd) && unsafe { GetWindow(hwnd, GW_HWNDPREV) }.is_ok();
        let start = Instant::now();
        while lowered
            && STATE.load(Ordering::Acquire) == BEHIND
            && start.elapsed() < Duration::from_secs(3)
        {
            std::thread::sleep(Duration::from_millis(30));
        }
        if window.hwnd().ok() != Some(hwnd) {
            return Err("The companion window closed.".into());
        }
        place(hwnd, if top { HWND_TOPMOST } else { HWND_TOP })?;
        if top != on_top(hwnd) {
            return Err("Check Stay on top in the pet settings.".into());
        }
        if !lowered {
            return Err("Could not verify the pet behind other windows.".into());
        }
        if STATE.load(Ordering::Acquire) == STOPPING {
            return Err("Background flight stopped.".into());
        }
        Ok(())
    })();
    STATE.store(IDLE, Ordering::Release);
    result
}
