use super::Action;
use std::{
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc, Arc,
    },
    thread,
    time::Duration,
};
use windows::{
    core::{w, HSTRING},
    Win32::{
        Foundation::{HWND, RECT},
        Graphics::Gdi::{GetMonitorInfoW, MonitorFromRect, MONITORINFO, MONITOR_DEFAULTTONULL},
        UI::{
            Input::KeyboardAndMouse::{GetAsyncKeyState, VK_ESCAPE},
            WindowsAndMessaging::*,
        },
    },
};

/// Independent message pump so the Stop control works even during slow UIA calls.
pub(super) struct Indicator {
    done: Arc<AtomicBool>,
    worker: Option<thread::JoinHandle<()>>,
}

impl Indicator {
    pub(super) fn show(stop: Arc<AtomicBool>, action: Action) -> Result<Self, String> {
        let (sender, receiver) = mpsc::sync_channel(1);
        let done = Arc::new(AtomicBool::new(false));
        let closed = done.clone();
        let worker = thread::Builder::new()
            .name("desktop-stop".into())
            .spawn(move || {
                let target = match action {
                    Action::Screen => "One screen capture",
                    Action::Windows => "Window titles",
                    Action::GuideExport
                    | Action::MapWindow
                    | Action::UseControl
                    | Action::InspectControl
                    | Action::ShowControl => "Switch to your app within 3 seconds",
                    Action::WatchScreen => "Comparing six screen samples",
                    _ => action.target(),
                };
                let title = HSTRING::from(format!(
                    "BEAN LYF · {} · {target} · Click or Esc to STOP",
                    action.mode()
                ));
                // This thread owns, pumps and destroys its only HWND. WS_EX_NOACTIVATE
                // keeps observation from stealing keyboard focus from the checked target.
                unsafe {
                    let Ok(hwnd) = CreateWindowExW(
                        WS_EX_TOPMOST | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW,
                        w!("BUTTON"),
                        &title,
                        WS_POPUP | WS_VISIBLE | WS_BORDER,
                        16,
                        (GetSystemMetrics(SM_CYSCREEN) - 96).max(0),
                        560,
                        48,
                        None,
                        None,
                        None,
                        None,
                    ) else {
                        return;
                    };
                    let _ = sender.send(());
                    let mut message = MSG::default();
                    while !closed.load(Ordering::Acquire) {
                        while PeekMessageW(&mut message, None, 0, 0, PM_REMOVE).as_bool() {
                            if matches!(message.message, WM_CLOSE | WM_LBUTTONDOWN | WM_QUIT) {
                                stop.store(true, Ordering::Release);
                                continue;
                            }
                            let _ = TranslateMessage(&message);
                            DispatchMessageW(&message);
                        }
                        if GetAsyncKeyState(VK_ESCAPE.0 as i32) < 0
                            || !IsWindowVisible(hwnd).as_bool()
                        {
                            stop.store(true, Ordering::Release);
                        }
                        thread::sleep(Duration::from_millis(12));
                    }
                    let _ = DestroyWindow(hwnd);
                }
            })
            .map_err(|_| "Couldn't start the desktop Stop control.")?;
        let indicator = Self {
            done,
            worker: Some(worker),
        };
        receiver
            .recv_timeout(Duration::from_secs(2))
            .map_err(|_| "Can't show observation status. Desktop control blocked.")?;
        Ok(indicator)
    }
}

impl Drop for Indicator {
    fn drop(&mut self) {
        self.done.store(true, Ordering::Release);
        if let Some(worker) = self.worker.take() {
            let _ = worker.join();
        }
    }
}

// A non-activating label sits adjacent to the checked UIA rectangle. No
// synthetic input, clipboard access or focus steal is needed to point at it.
pub(super) struct Guide {
    label: HWND,
    ring: HWND,
}

// The hollow region keeps the target itself visible. The outline has no
// activation or input surface over the centre of the selected control.
fn create_outline(bounds: RECT) -> Result<HWND, String> {
    use windows::Win32::Graphics::Gdi::{
        CombineRgn, CreateRoundRectRgn, DeleteObject, SetWindowRgn, RGN_DIFF, RGN_ERROR,
    };
    let (w, h) = (
        bounds.right.saturating_sub(bounds.left),
        bounds.bottom.saturating_sub(bounds.top),
    );
    if !(1..=16384).contains(&w) || !(1..=16384).contains(&h) {
        return Err("Invalid guide area.".into());
    }
    let (width, height) = (w + 14, h + 14);
    let radius = (width.min(height) / 2).clamp(8, 32);
    unsafe {
        let hwnd = CreateWindowExW(
            WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_TOPMOST | WS_EX_TRANSPARENT,
            w!("STATIC"),
            w!(""),
            WS_POPUP | WINDOW_STYLE(6), // SS_WHITERECT
            bounds.left.saturating_sub(7),
            bounds.top.saturating_sub(7),
            width,
            height,
            None,
            None,
            None,
            None,
        )
        .map_err(|_| "Could not create the control outline.")?;
        let outer = CreateRoundRectRgn(0, 0, width, height, radius, radius);
        let inner = CreateRoundRectRgn(3, 3, width - 3, height - 3, radius - 5, radius - 5);
        let visible = !outer.is_invalid()
            && !inner.is_invalid()
            && CombineRgn(Some(outer), Some(outer), Some(inner), RGN_DIFF) != RGN_ERROR
            && SetWindowRgn(hwnd, Some(outer), false) != 0;
        if !inner.is_invalid() {
            let _ = DeleteObject(inner.into());
        }
        if !visible {
            if !outer.is_invalid() {
                let _ = DeleteObject(outer.into());
            }
            let _ = DestroyWindow(hwnd);
            return Err("Could not draw the control outline.".into());
        }
        // Windows owns the outer region after SetWindowRgn succeeds.
        Ok(hwnd)
    }
}

const WIDTH: i32 = 136;
const HEIGHT: i32 = 36;

fn placement(bounds: RECT, work: RECT) -> Result<(i32, i32, bool), String> {
    let x = bounds
        .left
        .saturating_add(bounds.right.saturating_sub(bounds.left) / 2);
    if bounds.right <= bounds.left
        || bounds.bottom <= bounds.top
        || x < work.left
        || x >= work.right
        || bounds.top < work.top
        || bounds.bottom > work.bottom
        || work.right.saturating_sub(work.left) < WIDTH
    {
        return Err("The control is outside the visible workspace.".into());
    }
    let below = bounds.bottom.saturating_add(HEIGHT + 6) <= work.bottom;
    let y = if below {
        bounds.bottom + 6
    } else {
        bounds.top.saturating_sub(HEIGHT + 6)
    };
    if y < work.top {
        return Err("There is no room to point to this control.".into());
    }
    Ok((
        x.saturating_sub(WIDTH / 2)
            .clamp(work.left, work.right - WIDTH),
        y,
        below,
    ))
}

impl Guide {
    pub(super) fn show(bounds: RECT, label: &str) -> Result<Self, String> {
        let mut monitor = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        let display = unsafe { MonitorFromRect(&bounds, MONITOR_DEFAULTTONULL) };
        if !unsafe { GetMonitorInfoW(display, &mut monitor) }.as_bool() {
            return Err("Cannot locate the guide display.".into());
        }
        let (x, y, below) = placement(bounds, monitor.rcWork)?;
        let arrow = if below { "↑" } else { "↓" };
        let title = HSTRING::from(format!("{arrow}  {label}  {arrow}"));
        let hwnd = unsafe {
            CreateWindowExW(
                WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_TOPMOST | WS_EX_TRANSPARENT,
                // SS_CENTER | SS_CENTERIMAGE for the built-in static text class.
                w!("STATIC"),
                &title,
                WS_POPUP | WS_VISIBLE | WS_BORDER | WINDOW_STYLE(0x201),
                x,
                y,
                WIDTH,
                HEIGHT,
                None,
                None,
                None,
                None,
            )
        }
        .map_err(|_| "Couldn't display the on-screen guide.")?;
        let mut guide = Self {
            label: hwnd,
            ring: HWND::default(),
        };
        guide.ring = create_outline(bounds)?;
        unsafe {
            let _ = ShowWindow(guide.ring, SW_SHOWNOACTIVATE);
            let _ = windows::Win32::Graphics::Gdi::UpdateWindow(guide.ring);
        }
        if !unsafe { windows::Win32::Graphics::Gdi::UpdateWindow(hwnd) }.as_bool()
            || !unsafe { IsWindowVisible(hwnd) }.as_bool()
            || !unsafe { IsWindowVisible(guide.ring) }.as_bool()
        {
            return Err("The guide could not be drawn.".into());
        }
        Ok(guide)
    }
}

impl Drop for Guide {
    fn drop(&mut self) {
        if !self.ring.is_invalid() {
            let _ = unsafe { DestroyWindow(self.ring) };
        }
        let _ = unsafe { DestroyWindow(self.label) };
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn hidden_native_outline_keeps_center_clear_and_is_destroyed() {
        use windows::Win32::Graphics::Gdi::{
            CreateRectRgn, DeleteObject, GetWindowRgn, PtInRegion, RGN_ERROR,
        };
        let bounds = RECT {
            left: 110,
            top: 110,
            right: 210,
            bottom: 150,
        };
        let ring = create_outline(bounds).unwrap();
        let guide = Guide {
            label: HWND::default(),
            ring,
        };
        unsafe {
            assert!(!IsWindowVisible(ring).as_bool());
            let styles = GetWindowLongW(ring, GWL_EXSTYLE) as u32;
            let required = (WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WS_EX_TRANSPARENT).0;
            assert_eq!(styles & required, required);
            let region = CreateRectRgn(0, 0, 0, 0);
            assert!(!region.is_invalid());
            let shape = GetWindowRgn(ring, region);
            let edge = PtInRegion(region, 1, 27).as_bool();
            let center = PtInRegion(region, 57, 27).as_bool();
            let _ = DeleteObject(region.into());
            assert_ne!(shape, RGN_ERROR);
            assert!(edge && !center);
            drop(guide);
            assert!(!IsWindow(Some(ring)).as_bool());
        }
        assert!(create_outline(RECT::default()).is_err());
    }

    #[test]
    fn pointers_stay_on_the_same_display_and_avoid_invalid_rectangles() {
        let work = RECT {
            left: -1600,
            top: 0,
            right: 0,
            bottom: 900,
        };
        let mut item = RECT {
            left: -1595,
            top: 1,
            right: -1560,
            bottom: 25,
        };
        assert_eq!(placement(item, work).unwrap(), (-1600, 31, true));
        item.top = 865;
        item.bottom = 895;
        assert!(!placement(item, work).unwrap().2);
        item.right = item.left;
        assert!(placement(item, work).is_err());
    }
}
