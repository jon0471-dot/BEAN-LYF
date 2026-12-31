//! A single approved window's geometry can move the companion, never the target.
//! Keep handles, owners and coordinates out of chat, logs and the webview.
use super::*;
use windows::{
    core::w,
    Win32::{
        Foundation::{HWND, RECT},
        UI::{
            Input::KeyboardAndMouse::{GetAsyncKeyState, VK_ESCAPE},
            WindowsAndMessaging::*,
        },
    },
};

const END: &str = "Window tracking ended. Choose a visible application and try again.";
const CANCELLED: &str = "Window tracking stopped.";

#[derive(Clone, Copy, PartialEq, Debug)]
struct Target {
    handle: usize,
    process: u32,
    thread: u32,
}

impl Target {
    fn identify(hwnd: HWND) -> Result<Self, String> {
        let mut process = 0;
        unsafe {
            let thread = GetWindowThreadProcessId(hwnd, Some(&mut process));
            if thread == 0
                || process <= 4
                || process == std::process::id()
                || hwnd == GetShellWindow()
                || hwnd == GetDesktopWindow()
                || !IsWindowVisible(hwnd).as_bool()
                || IsIconic(hwnd).as_bool()
                || GetAncestor(hwnd, GA_ROOT) != hwnd
            {
                return Err(END.into());
            }
            Ok(Self {
                handle: hwnd.0 as usize,
                process,
                thread,
            })
        }
    }
    fn bounds(self) -> Result<RECT, String> {
        let hwnd = HWND(self.handle as *mut _);
        if Self::identify(hwnd)? != self {
            return Err(END.into());
        }
        let mut bounds = RECT::default();
        unsafe { GetWindowRect(hwnd, &mut bounds) }.map_err(|_| END)?;
        if Self::identify(hwnd)? != self
            || bounds.left >= bounds.right
            || bounds.top >= bounds.bottom
        {
            return Err(END.into());
        }
        Ok(bounds)
    }
}

pub(super) struct Session {
    pet: String,
    token: String,
    manual_move: usize,
    target: Option<Target>,
}
impl Session {
    fn owns(&self, pet: &str, token: &str) -> bool {
        self.pet == pet && self.token == token
    }
    fn active(&self, pet: &str, token: &str, manual_move: usize) -> bool {
        self.owns(pet, token) && self.manual_move == manual_move
    }
}

fn escape() -> bool {
    unsafe { GetAsyncKeyState(VK_ESCAPE.0 as i32) < 0 }
}

fn choose() -> Result<(), String> {
    let answer = unsafe {
        MessageBoxW(None,
        w!("Allow this pet to follow one window’s position and size? Switch to the intended application within 3 seconds after choosing Yes.\n\nNo window contents, titles or screenshots are collected. Use Stop, Esc or drag the pet to end tracking."),
        w!("BEAN LYF · Stay beside a window"),
        MB_YESNOCANCEL|MB_ICONQUESTION|MB_DEFBUTTON2|MB_SETFOREGROUND|MB_TOPMOST)
    };
    if answer != IDYES {
        return Err("Window tracking was not enabled.".into());
    }
    for _ in 0..60 {
        if escape() {
            return Err(CANCELLED.into());
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    Ok(())
}

// Pick the work area with the largest intersection, including work areas to
// the left of the primary display. Never switch to an unrelated display.
fn monitor(displays: Vec<WorkArea>, rect: RECT) -> Option<WorkArea> {
    displays
        .into_iter()
        .filter_map(|area| {
            let x = area.origin.x.max(rect.left);
            let y = area.origin.y.max(rect.top);
            let right = area
                .origin
                .x
                .saturating_add_unsigned(area.size.width)
                .min(rect.right);
            let bottom = area
                .origin
                .y
                .saturating_add_unsigned(area.size.height)
                .min(rect.bottom);
            let visible = i64::from(right.saturating_sub(x).max(0))
                * i64::from(bottom.saturating_sub(y).max(0));
            (visible > 0 && area.scale.is_finite() && area.scale > 0.).then_some((visible, area))
        })
        .max_by_key(|(visible, _)| *visible)
        .map(|(_, area)| area)
}

fn adjacent(area: WorkArea, size: PhysicalSize<u32>, rect: RECT) -> (PhysicalPosition<i32>, bool) {
    let gap = (area.scale * 6.).round() as i32;
    let left = rect.left.saturating_sub(area.origin.x);
    let right = area
        .origin
        .x
        .saturating_add_unsigned(area.size.width)
        .saturating_sub(rect.right);
    let x = if right >= left {
        rect.right.saturating_add(gap)
    } else {
        rect.left
            .saturating_sub(gap)
            .saturating_sub_unsigned(size.width)
    };
    let y = rect.bottom.saturating_sub_unsigned(size.height);
    let point = area.clamp(PhysicalPosition::new(x, y), size);
    (
        point,
        point.x < rect.right && point.x.saturating_add_unsigned(size.width) > rect.left,
    )
}

fn align(
    window: &WebviewWindow,
    layout: &Layout,
    target: Target,
    manual_move: usize,
) -> Result<bool, String> {
    let rect = target.bounds()?;
    let area = monitor(areas(window.app_handle())?, rect).ok_or(END)?;
    let mut view = layout
        .view
        .try_lock()
        .map_err(|_| "Companion layout is busy.")?;
    let mut pet = compact_bounds(window, &mut view)?;
    let (origin, overlap) = adjacent(area, area.fit(pet.size), rect);
    pet.origin = origin;
    let (next, position, size) = if matches!(*view, View::Chat(_)) {
        let side = if pet.left { "left" } else { "right" };
        let (chat, position, size) = area.expand(pet, side);
        (View::Chat(chat), position, size)
    } else {
        (View::compact(area, pet.size), origin, area.fit(pet.size))
    };
    if !window.is_visible().unwrap_or(false)
        || window.is_minimized().unwrap_or(true)
        || manual_move != layout.manual_move.load(Ordering::Acquire)
        || escape()
    {
        return Err(CANCELLED.into());
    }
    if window.outer_position().map_err(|e| e.to_string())? != position
        || window.outer_size().map_err(|e| e.to_string())? != size
    {
        apply_bounds(window, position, size)?;
        if window.outer_position().map_err(|e| e.to_string())? != position {
            return Err("Windows did not accept this placement.".into());
        }
    }
    *view = next;
    if let Ok(mut last) = layout.automatic.lock() {
        *last = Some((
            origin,
            [
                pet.size.width.round() as u32,
                pet.size.height.round() as u32,
            ],
        ));
    }
    Ok(overlap)
}

fn active_pet(window: &WebviewWindow, id: &str) -> Result<(), String> {
    let state = window.state::<AppState>();
    let db = state
        .connection
        .try_lock()
        .map_err(|_| "Pet database busy.")?;
    let found: bool = db
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM pet_profiles p JOIN companions c ON c.id=p.companion_id
         WHERE c.id=?1 AND c.is_active=1 AND p.archived=0 AND p.hidden=0)",
            [id],
            |row| row.get(0),
        )
        .map_err(|_| "Cannot confirm the active pet.")?;
    if found {
        Ok(())
    } else {
        Err("The active companion changed.".into())
    }
}

pub(crate) async fn run(
    window: WebviewWindow,
    id: String,
    token: String,
    action: String,
) -> Result<bool, String> {
    if window.label() != "companion" || !(16..=64).contains(&token.len()) || id.len() > 256 {
        return Err(CANCELLED.into());
    }
    let layout = window.state::<Layout>();
    let lock = || layout.perch.lock().map_err(|_| CANCELLED);
    match action.as_str() {
        "stop" => {
            let mut current = lock()?;
            if current.as_ref().is_some_and(|s| s.owns(&id, &token)) {
                *current = None;
            }
            return Ok(false);
        }
        "start" => {
            active_pet(&window, &id)?;
            *lock()? = Some(Session {
                pet: id.clone(),
                token: token.clone(),
                manual_move: layout.manual_move.load(Ordering::Acquire),
                target: None,
            });
            tauri::async_runtime::spawn_blocking(choose)
                .await
                .map_err(|_| CANCELLED)??;
        }
        "step" => {}
        _ => return Err(CANCELLED.into()),
    }
    active_pet(&window, &id)?;
    let mut current = lock()?;
    let session = current
        .as_mut()
        .filter(|s| s.active(&id, &token, layout.manual_move.load(Ordering::Acquire)))
        .ok_or(CANCELLED)?;
    if action == "start" {
        session.target = Some(Target::identify(unsafe { GetForegroundWindow() })?);
        return Ok(false);
    }
    let result = align(
        &window,
        &layout,
        session.target.ok_or(CANCELLED)?,
        session.manual_move,
    );
    if result.is_err() {
        *current = None;
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    fn area(x: i32, width: u32, scale: f64) -> WorkArea {
        WorkArea {
            origin: PhysicalPosition::new(x, 20),
            size: PhysicalSize::new(width, 1000),
            scale,
        }
    }
    #[test]
    fn perches_on_most_visible_monitor_and_avoids_taskbar() {
        let rect = RECT {
            left: -1200,
            top: -90,
            right: 150,
            bottom: 1600,
        };
        let a = monitor(vec![area(0, 1920, 1.), area(-1920, 1920, 1.5)], rect).unwrap();
        let (pos, overlap) = adjacent(a, a.fit(DEFAULT_SIZE), rect);
        assert_eq!(pos, PhysicalPosition::new(-1719, 435));
        assert!(!overlap);
        assert!(monitor(vec![area(200, 1000, 1.)], rect).is_none());
    }
    #[test]
    fn overlapped_maximized_window_is_reported() {
        let a = area(0, 800, 1.);
        let (pos, overlap) = adjacent(
            a,
            a.fit(DEFAULT_SIZE),
            RECT {
                left: 0,
                right: 800,
                top: 0,
                bottom: 1020,
            },
        );
        assert_eq!(pos, PhysicalPosition::new(460, 630));
        assert!(overlap);
    }
    #[test]
    fn manual_drag_new_pet_and_stale_requests_end_tracking() {
        let s = Session {
            pet: "a".into(),
            token: "b".into(),
            manual_move: 4,
            target: None,
        };
        assert!(s.active("a", "b", 4));
        assert!(!s.active("a", "b", 5));
        assert!(!s.active("x", "b", 4));
        assert!(!s.active("a", "expired", 4));
    }
}
