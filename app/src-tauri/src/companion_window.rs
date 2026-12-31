//! Desktop coordinates stay in physical pixels, including negative monitor origins.
//! The persistent pet size is logical. Opening chat must not overwrite either preference.
#[cfg(windows)]
use super::pet_desktop::Corner;
use super::{timestamp, AppState, COMPANION_POSITION};
use rusqlite::{params, Connection};
use std::{
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
    time::Duration,
};
use tauri::{
    AppHandle, LogicalSize, Manager, Monitor, PhysicalPosition, PhysicalSize, WebviewWindow,
    Window, WindowEvent,
};

#[cfg(windows)]
mod display_events;
#[cfg(windows)]
pub(super) mod perch;
#[cfg(all(test, windows))]
pub(super) mod test_displays;

const SIZE_KEY: &str = "companion.window.logical_size";
const DEFAULT_SIZE: LogicalSize<f64> = LogicalSize::new(340., 390.);

#[derive(Clone, Copy, Debug)]
struct Collapsed {
    origin: PhysicalPosition<i32>,
    size: LogicalSize<f64>,
    left: bool,
}

// The pet can sit anywhere inside an expanded window after work-area clamping.
// Preserve that actual offset when the user drags the open chat between displays.
#[derive(Clone, Copy, Debug)]
struct Expanded {
    pet: Collapsed,
    origin: PhysicalPosition<i32>,
    scale: f64,
}

impl Expanded {
    fn compact_at(self, point: PhysicalPosition<i32>, scale: f64) -> Collapsed {
        let offset = |pet: i32, window: i32| {
            ((f64::from(pet) - f64::from(window)) * scale / self.scale).round() as i32
        };
        Collapsed {
            origin: PhysicalPosition::new(
                point
                    .x
                    .saturating_add(offset(self.pet.origin.x, self.origin.x)),
                point
                    .y
                    .saturating_add(offset(self.pet.origin.y, self.origin.y)),
            ),
            ..self.pet
        }
    }
}

#[derive(Clone, Copy, Default)]
enum View {
    #[default]
    Compact,
    // A small work area may cap the window. The cap is temporary and must
    // never replace the user's preferred size in SQLite.
    Fitted {
        preferred: LogicalSize<f64>,
        applied: LogicalSize<f64>,
    },
    Chat(Expanded),
}

impl View {
    fn compact(area: WorkArea, preferred: LogicalSize<f64>) -> Self {
        let fitted = area.fit(preferred);
        if fitted == preferred.to_physical::<u32>(area.scale) {
            Self::Compact
        } else {
            Self::Fitted {
                preferred,
                applied: fitted.to_logical(area.scale),
            }
        }
    }

    fn measured(&mut self, physical: PhysicalSize<u32>, scale: f64) -> LogicalSize<f64> {
        if let Self::Fitted { preferred, applied } = *self {
            if applied.to_physical::<u32>(scale) == physical {
                return preferred;
            }
            // Resizing the compact window manually sets a new preference.
            *self = Self::Compact;
        }
        physical.to_logical(scale)
    }
}

#[derive(Default)]
struct Layout {
    #[cfg(windows)]
    perch: Mutex<Option<perch::Session>>,
    #[cfg(windows)]
    manual_move: std::sync::atomic::AtomicUsize,
    view: Mutex<View>,
    #[cfg(windows)]
    automatic: Mutex<Option<(PhysicalPosition<i32>, [u32; 2])>>,
    queued: AtomicBool,
    #[cfg(windows)]
    reflow: AtomicBool,
}

pub(super) fn prepare(app: &AppHandle) -> Result<(), String> {
    app.manage(Layout::default());
    let layout = app.state::<Layout>();
    #[cfg(windows)]
    if let Ok(mut session) = layout.perch.lock() {
        *session = None;
    }
    layout.queued.store(false, Ordering::Relaxed);
    #[cfg(windows)]
    layout.reflow.store(false, Ordering::Relaxed);
    #[cfg(windows)]
    if let Ok(mut last) = layout.automatic.lock() {
        *last = None;
    }
    *layout
        .view
        .lock()
        .map_err(|_| "Companion layout unavailable")? = View::Compact;
    Ok(())
}

fn valid_size(width: u32, height: u32) -> bool {
    (280..=4096).contains(&width) && (320..=4096).contains(&height)
}

pub(super) fn saved_size(db: &Connection) -> LogicalSize<f64> {
    db.query_row(
        "SELECT value FROM settings WHERE key=?1",
        [SIZE_KEY],
        |row| row.get::<_, String>(0),
    )
    .ok()
    .and_then(|s| serde_json::from_str::<[u32; 2]>(&s).ok())
    .filter(|[width, height]| valid_size(*width, *height))
    .map(|[width, height]| LogicalSize::new(width as f64, height as f64))
    .unwrap_or(DEFAULT_SIZE)
}

#[derive(Clone, Copy, Debug)]
struct WorkArea {
    origin: PhysicalPosition<i32>,
    size: PhysicalSize<u32>,
    scale: f64,
}

impl From<&Monitor> for WorkArea {
    fn from(monitor: &Monitor) -> Self {
        let area = monitor.work_area();
        Self {
            origin: area.position,
            size: area.size,
            scale: monitor.scale_factor(),
        }
    }
}

impl WorkArea {
    fn contains(self, point: PhysicalPosition<i32>) -> bool {
        point.x >= self.origin.x
            && point.y >= self.origin.y
            && point.x < self.origin.x.saturating_add_unsigned(self.size.width)
            && point.y < self.origin.y.saturating_add_unsigned(self.size.height)
    }

    fn fit(self, size: LogicalSize<f64>) -> PhysicalSize<u32> {
        let logical_pixels = size.to_physical::<u32>(self.scale);
        PhysicalSize::new(
            logical_pixels.width.min(self.size.width),
            logical_pixels.height.min(self.size.height),
        )
    }

    fn clamp(self, point: PhysicalPosition<i32>, size: PhysicalSize<u32>) -> PhysicalPosition<i32> {
        let limit = |value: i32, start: i32, span: u32, length: u32| {
            value.clamp(
                start,
                start.saturating_add_unsigned(span.saturating_sub(length)),
            )
        };
        PhysicalPosition::new(
            limit(point.x, self.origin.x, self.size.width, size.width),
            limit(point.y, self.origin.y, self.size.height, size.height),
        )
    }

    #[cfg(windows)]
    fn step(
        self,
        point: PhysicalPosition<i32>,
        size: PhysicalSize<u32>,
        cursor: Option<PhysicalPosition<i32>>,
        edge: bool,
    ) -> PhysicalPosition<i32> {
        let mut next = point;
        if let Some(mouse) = cursor {
            // Stay on the chosen display. Let the user catch, drag and open the pet.
            let inside = WorkArea {
                origin: point,
                size,
                scale: self.scale,
            }
            .contains(mouse);
            if self.contains(mouse) && !inside {
                let stride = (self.scale * 28.).round() as i32;
                let approach = |start: i32, target: i32, extent: u32| {
                    let delta = target.saturating_sub(start.saturating_add_unsigned(extent / 2));
                    let gap =
                        (delta.unsigned_abs().saturating_sub(extent / 2 + 24)).min(stride as u32);
                    start.saturating_add(delta.signum() * gap as i32)
                };
                next.x = approach(point.x, mouse.x, size.width);
                next.y = approach(point.y, mouse.y, size.height);
            }
        }
        if edge {
            next.y = i32::MAX;
        }
        self.clamp(next, size)
    }

    #[cfg(windows)]
    fn corner(self, corner: Corner, size: PhysicalSize<u32>) -> PhysicalPosition<i32> {
        let x = if matches!(corner, Corner::TopLeft | Corner::BottomLeft) {
            self.origin.x
        } else {
            self.origin.x.saturating_add_unsigned(self.size.width)
        };
        let y = if matches!(corner, Corner::TopLeft | Corner::TopRight) {
            self.origin.y
        } else {
            self.origin.y.saturating_add_unsigned(self.size.height)
        };
        self.clamp(PhysicalPosition::new(x, y), size)
    }

    fn expand(
        self,
        mut pet: Collapsed,
        side: &str,
    ) -> (Expanded, PhysicalPosition<i32>, PhysicalSize<u32>) {
        let size = self.fit(LogicalSize::new(740., 560.));
        let compact_size = self.fit(pet.size);
        pet.origin = self.clamp(pet.origin, compact_size);
        let pet_width = compact_size.width;
        let left_room = pet.origin.x.saturating_sub(self.origin.x);
        let right_room = self
            .origin
            .x
            .saturating_add_unsigned(self.size.width)
            .saturating_sub(pet.origin.x.saturating_add_unsigned(pet_width));
        pet.left = match side {
            "left" => true,
            "right" => false,
            _ => left_room >= right_room,
        };
        let mut origin = pet.origin;
        if pet.left {
            origin.x = origin
                .x
                .saturating_add_unsigned(pet_width)
                .saturating_sub_unsigned(size.width);
        }
        let origin = self.clamp(origin, size);
        (
            Expanded {
                pet,
                origin,
                scale: self.scale,
            },
            origin,
            size,
        )
    }
}

// Prefer the work area that needs the smallest correction to fit the whole pet.
// This handles a drag straddling a seam, a taskbar or an unplugged display.
fn best_area(areas: impl Iterator<Item = WorkArea>, pet: Collapsed) -> Option<WorkArea> {
    areas
        .filter(|area| {
            area.size.width > 0 && area.size.height > 0 && area.scale.is_finite() && area.scale > 0.
        })
        .min_by_key(|area| {
            let placed = area.clamp(pet.origin, area.fit(pet.size));
            let dx = i128::from(placed.x) - i128::from(pet.origin.x);
            let dy = i128::from(placed.y) - i128::from(pet.origin.y);
            (dx * dx + dy * dy, !area.contains(pet.origin))
        })
}

fn areas(app: &AppHandle) -> Result<Vec<WorkArea>, String> {
    #[cfg(all(test, windows))]
    if let Some(stub) = app.try_state::<test_displays::Screens>() {
        if let Some(screens) = stub.0.lock().unwrap().clone() {
            return Ok(screens);
        }
    }
    let monitors = app.available_monitors().map_err(|e| e.to_string())?;
    Ok(monitors.iter().map(WorkArea::from).collect())
}

fn area_for(window: &WebviewWindow, pet: Collapsed) -> Result<WorkArea, String> {
    best_area(areas(window.app_handle())?.into_iter(), pet)
        .ok_or_else(|| "No desktop monitor available".into())
}

fn compact_bounds(window: &WebviewWindow, view: &mut View) -> Result<Collapsed, String> {
    let origin = window.outer_position().map_err(|e| e.to_string())?;
    let scale = window.scale_factor().map_err(|e| e.to_string())?;
    Ok(match *view {
        View::Chat(chat) => chat.compact_at(origin, scale),
        _ => Collapsed {
            origin,
            size: view.measured(window.outer_size().map_err(|e| e.to_string())?, scale),
            left: false,
        },
    })
}

fn apply_bounds(
    window: &WebviewWindow,
    origin: PhysicalPosition<i32>,
    size: PhysicalSize<u32>,
) -> Result<(), String> {
    window.set_position(origin).map_err(|e| e.to_string())?;
    window.set_size(size).map_err(|e| e.to_string())
}

pub(super) fn restore(
    window: &WebviewWindow,
    saved: Option<(i32, i32)>,
    size: LogicalSize<f64>,
) -> Result<(), String> {
    #[cfg(windows)]
    display_events::install(window);
    let layout = window.state::<Layout>();
    let mut view = layout
        .view
        .try_lock()
        .map_err(|_| "Companion layout is busy")?;
    let origin = match saved {
        Some((x, y)) => PhysicalPosition::new(x, y),
        None => window.outer_position().map_err(|e| e.to_string())?,
    };
    let area = area_for(
        window,
        Collapsed {
            origin,
            size,
            left: false,
        },
    )?;
    let physical = area.fit(size);
    apply_bounds(window, area.clamp(origin, physical), physical)?;
    *view = View::compact(area, size);
    Ok(())
}

#[cfg(windows)]
pub(super) fn follow(
    window: &WebviewWindow,
    track: bool,
    edge: bool,
    motion: Option<&str>,
    phase: u32,
) -> Result<(), String> {
    if !window.is_visible().unwrap_or(false) || window.is_minimized().unwrap_or(true) {
        return Ok(());
    }
    let layout = window.state::<Layout>();
    let Ok(mut view) = layout.view.try_lock() else {
        return Ok(());
    };
    let expanded = matches!(*view, View::Chat(_));
    if expanded && motion.is_none() {
        return Ok(());
    }
    let pet = compact_bounds(window, &mut view)?;
    let area = area_for(window, pet)?;
    // Explicit travel uses the entire expanded window as its footprint.
    // Automatic pointer following stays suspended while someone is typing.
    let pet = if expanded {
        let scale = window.scale_factor().map_err(|e| e.to_string())?;
        Collapsed {
            origin: window.outer_position().map_err(|e| e.to_string())?,
            size: window
                .outer_size()
                .map_err(|e| e.to_string())?
                .to_logical(scale),
            ..pet
        }
    } else {
        pet
    };
    let mouse = if track {
        let p = window.cursor_position().map_err(|e| e.to_string())?;
        Some(PhysicalPosition::new(
            p.x.round() as i32,
            p.y.round() as i32,
        ))
    } else {
        None
    };
    let size = area.fit(pet.size);
    let origin = match motion {
        Some("bottomRight") => area.corner(Corner::BottomRight, size),
        Some("bottomLeft") => area.corner(Corner::BottomLeft, size),
        Some("topRight") => area.corner(Corner::TopRight, size),
        Some("topLeft") => area.corner(Corner::TopLeft, size),
        Some("away") => {
            let cursor = window.cursor_position().map_err(|e| e.to_string())?;
            let left = area.corner(Corner::BottomLeft, size);
            let right = area.corner(Corner::BottomRight, size);
            if (cursor.x - left.x as f64).abs()
                > (cursor.x - right.x as f64 - size.width as f64).abs()
            {
                left
            } else {
                right
            }
        }
        Some(kind @ ("walk" | "run" | "fly")) => {
            let first = area.corner(Corner::TopLeft, size);
            let last = area.corner(Corner::BottomRight, size);
            let t = f64::from(phase % 180) * std::f64::consts::TAU / 180.;
            let stride = if kind == "run" {
                18.
            } else if kind == "fly" {
                22.
            } else {
                8.
            };
            let approach = |start: i32, min: i32, max: i32, p: f64| {
                let target = min as f64 + (max as f64 - min as f64) * p;
                start.saturating_add((target - start as f64).clamp(-stride, stride).round() as i32)
            };
            area.clamp(
                PhysicalPosition::new(
                    approach(pet.origin.x, first.x, last.x, 0.5 + 0.45 * t.cos()),
                    approach(
                        pet.origin.y,
                        first.y,
                        last.y,
                        if kind == "fly" {
                            0.5 + 0.36 * t.sin()
                        } else {
                            1.
                        },
                    ),
                ),
                size,
            )
        }
        None | Some("follow" | "return") => area.step(pet.origin, size, mouse, edge),
        _ => return Err("Unknown desktop motion.".into()),
    };
    if origin != pet.origin {
        window.set_position(origin).map_err(|e| e.to_string())?;
        if motion.is_some() && window.outer_position().map_err(|e| e.to_string())? != origin {
            return Err("The desktop did not accept the new position.".into());
        }
        if let Ok(mut last) = layout.automatic.lock() {
            *last = Some((
                origin,
                [
                    pet.size.width.round() as u32,
                    pet.size.height.round() as u32,
                ],
            ));
        }
    }
    Ok(())
}

// A compact pet and its expanded chat share one native window. Keep the
// collapsed anchor even when the user repositions it with the chat open.
#[cfg(windows)]
pub(super) fn place(
    app: &AppHandle,
    screen: [i32; 2],
    corner: Option<Corner>,
    size: [u32; 2],
) -> Result<(), String> {
    let [width, height] = size;
    if !valid_size(width, height) {
        return Err("Invalid pet size".into());
    }
    let area = areas(app)?
        .into_iter()
        .find(|area| [area.origin.x, area.origin.y] == screen)
        .ok_or("The display changed. Reopen desktop settings.")?;
    let window = app.get_webview_window("companion");
    let layout = app.try_state::<Layout>();
    let mut lock = layout
        .as_ref()
        .map(|l| l.view.try_lock())
        .transpose()
        .map_err(|_| "Pet is moving")?;
    let expanded = match (lock.as_deref_mut(), &window) {
        (Some(view @ View::Chat(_)), Some(w)) => Some(compact_bounds(w, view)?),
        _ => None,
    };
    let logical = LogicalSize::new(width as f64, height as f64);
    let physical = area.fit(logical);
    let origin = if let Some(corner) = corner {
        area.corner(corner, physical)
    } else {
        let position = match (expanded, &window) {
            (Some(pet), _) => pet.origin,
            (_, Some(w)) => w.outer_position().map_err(|e| e.to_string())?,
            _ => {
                let state = app.state::<AppState>();
                let db = state
                    .connection
                    .lock()
                    .map_err(|_| "Database unavailable")?;
                super::companion_position(&db)
                    .map(|(x, y)| PhysicalPosition::new(x, y))
                    .unwrap_or_else(|| area.corner(Corner::BottomRight, physical))
            }
        };
        area.clamp(position, physical)
    };
    let mut updated = View::compact(area, logical);
    if let Some(window) = &window {
        let (point, bounds) = match expanded {
            Some(pet) => {
                let (pet, point, bounds) = area.expand(
                    Collapsed {
                        origin,
                        size: logical,
                        ..pet
                    },
                    if pet.left { "left" } else { "right" },
                );
                updated = View::Chat(pet);
                (point, bounds)
            }
            None => (origin, physical),
        };
        apply_bounds(window, point, bounds)?;
    }
    if let Some(lock) = lock.as_deref_mut() {
        *lock = updated;
    }
    let state = app.state::<AppState>();
    let db = state
        .connection
        .lock()
        .map_err(|_| "Database unavailable")?;
    save_bounds(&db, origin, size).map_err(|e| e.to_string())?;
    Ok(())
}

fn save_bounds(
    db: &Connection,
    origin: PhysicalPosition<i32>,
    size: [u32; 2],
) -> rusqlite::Result<usize> {
    db.execute(
        "INSERT INTO settings(key,value,updated_at) VALUES (?1,?2,?5),(?3,?4,?5)
         ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at
         WHERE settings.value <> excluded.value",
        params![
            SIZE_KEY,
            serde_json::json!(size).to_string(),
            COMPANION_POSITION,
            serde_json::json!([origin.x, origin.y]).to_string(),
            timestamp()
        ],
    )
}

pub(super) fn set_layout(
    window: &WebviewWindow,
    expanded: bool,
    side: &str,
) -> Result<String, String> {
    if window.label() != "companion" || !matches!(side, "auto" | "left" | "right") {
        return Err("Invalid companion window layout".into());
    }
    let layout = window.state::<Layout>();
    let mut locked = layout
        .view
        .try_lock()
        .map_err(|_| "Companion layout is busy")?;
    let pet = compact_bounds(window, &mut locked)?;
    let area = area_for(window, pet)?;
    let (chat, origin, size) = if expanded {
        let (chat, point, size) = area.expand(pet, side);
        (Some(chat), point, size)
    } else {
        let size = area.fit(pet.size);
        let point = area.clamp(pet.origin, size);
        if !matches!(*locked, View::Chat(_))
            && point == pet.origin
            && window.outer_size().map_err(|e| e.to_string())? == size
        {
            return Ok("right".into());
        }
        (None, point, size)
    };
    if let Err(error) = apply_bounds(window, origin, size) {
        if !matches!(*locked, View::Chat(_)) {
            drop(locked);
            let _ = restore(window, Some((pet.origin.x, pet.origin.y)), pet.size);
        }
        return Err(error);
    }
    *locked = chat.map_or_else(|| View::compact(area, pet.size), View::Chat);
    Ok(if chat.map_or(pet.left, |v| v.pet.left) {
        "left"
    } else {
        "right"
    }
    .into())
}

// Native drag and DPI transitions deliver bursts of move and resize messages.
// Sample the final bounds together, without blocking a synchronous event on a lock.
fn schedule_save(app: &AppHandle) {
    let Some(layout) = app.try_state::<Layout>() else {
        return;
    };
    if layout.queued.swap(true, Ordering::Relaxed) {
        return;
    }
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(150)).await;
        let app = handle.clone();
        if handle
            .run_on_main_thread(move || {
                let layout = app.state::<Layout>();
                if layout.queued.swap(false, Ordering::Relaxed) && !persist(&app) {
                    schedule_save(&app);
                }
            })
            .is_err()
        {
            handle
                .state::<Layout>()
                .queued
                .store(false, Ordering::Relaxed);
        }
    });
}

// A busy lock can be retried on the next sample. Hidden or minimized windows
// can report placeholder bounds and must never replace the last visible ones.
fn persist(app: &AppHandle) -> bool {
    let Some(window) = app.get_webview_window("companion") else {
        return true;
    };
    if !window.is_visible().unwrap_or(false) || window.is_minimized().unwrap_or(true) {
        return true;
    }
    let layout = app.state::<Layout>();
    let mut lock = match layout.view.try_lock() {
        Ok(lock) => lock,
        Err(e) => return !matches!(e, std::sync::TryLockError::WouldBlock),
    };
    let Ok(pet) = compact_bounds(&window, &mut lock) else {
        return true;
    };
    let size = [
        pet.size.width.round() as u32,
        pet.size.height.round() as u32,
    ];
    if !valid_size(size[0], size[1])
        || !(-20000..=20000).contains(&pet.origin.x)
        || !(-20000..=20000).contains(&pet.origin.y)
    {
        return true;
    }
    let Ok(area) = area_for(&window, pet) else {
        return true;
    };
    let origin = area.clamp(pet.origin, area.fit(pet.size));
    // Windows may leave the old physical coordinates in place on an unplug
    // or a work-area resize. Reposition the live window, including open chat,
    // without closing it or acquiring focus. Never snap ordinary mid-drag moves.
    #[cfg(windows)]
    if layout.reflow.swap(false, Ordering::AcqRel) {
        let (point, bounds, view) = match *lock {
            View::Chat(_) => {
                let side = if pet.left { "left" } else { "right" };
                let (chat, point, bounds) = area.expand(pet, side);
                (point, bounds, View::Chat(chat))
            }
            _ => (origin, area.fit(pet.size), View::compact(area, pet.size)),
        };
        if let Err(error) = apply_bounds(&window, point, bounds) {
            eprintln!("Could not fit pet to display: {error}");
            return true;
        }
        *lock = view;
    }
    // Autonomous movement is transient. Only remember a manual drag or resize.
    #[cfg(windows)]
    if let Ok(mut last) = layout.automatic.lock() {
        if *last == Some((origin, size)) {
            return true;
        }
        *last = None;
    }
    let state = app.state::<AppState>();
    let db = match state.connection.try_lock() {
        Ok(db) => db,
        Err(e) => return !matches!(e, std::sync::TryLockError::WouldBlock),
    };
    if let Err(error) = save_bounds(&db, origin, size) {
        eprintln!("Could not persist companion bounds: {error}");
    }
    true
}

pub(super) fn on_event(window: &Window, event: &WindowEvent) {
    #[cfg(windows)]
    if window.label() == "main" && matches!(event, WindowEvent::Resized(_)) {
        super::pet_desktop::minimize_if_enabled(window);
    }
    if window.label() != "companion" {
        return;
    }
    match event {
        WindowEvent::Moved(_)
        | WindowEvent::Resized(_)
        | WindowEvent::ScaleFactorChanged { .. } => schedule_save(window.app_handle()),
        WindowEvent::CloseRequested { .. } => {
            if let Some(layout) = window.try_state::<Layout>() {
                if layout.queued.swap(false, Ordering::Relaxed) {
                    persist(window.app_handle());
                }
            }
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const LEFT: WorkArea = WorkArea {
        origin: PhysicalPosition::new(-1920, -200),
        size: PhysicalSize::new(1920, 1040),
        scale: 1.5,
    };

    const RIGHT: WorkArea = WorkArea {
        origin: PhysicalPosition::new(0, 0),
        size: PhysicalSize::new(1920, 1040),
        scale: 1.,
    };

    #[test]
    #[cfg(windows)]
    fn tracking_is_bounded_per_display_and_perching_respects_work_area() {
        let size = LEFT.fit(DEFAULT_SIZE);
        let at = PhysicalPosition::new(-1300, 30);
        let to = |x, y| Some(PhysicalPosition::new(x, y));
        assert_eq!(
            LEFT.step(at, size, to(-1, -200), false),
            PhysicalPosition::new(-1258, -12)
        );
        assert_eq!(LEFT.step(at, size, to(100, 300), false), at);
        assert_eq!(LEFT.step(at, size, to(-1270, 120), false), at);
        assert_eq!(
            LEFT.step(at, size, None, true),
            PhysicalPosition::new(-1300, 255)
        );
        assert_eq!(
            LEFT.step(at, size, to(-1900, 700), true),
            PhysicalPosition::new(-1342, 255)
        );
    }

    fn pet_at(x: i32, y: i32) -> Collapsed {
        Collapsed {
            origin: PhysicalPosition::new(x, y),
            size: DEFAULT_SIZE,
            left: false,
        }
    }

    #[test]
    fn temporary_display_limits_preserve_size_across_scale_changes_until_manual_resize() {
        let small = WorkArea {
            size: PhysicalSize::new(480, 528),
            ..LEFT
        };
        let mut view = View::compact(small, DEFAULT_SIZE);
        assert_eq!(view.measured(small.size, 1.5), DEFAULT_SIZE);
        assert_eq!(view.measured(PhysicalSize::new(320, 352), 1.), DEFAULT_SIZE);
        assert_eq!(
            view.measured(PhysicalSize::new(300, 330), 1.),
            LogicalSize::new(300., 330.)
        );
        assert_eq!(
            view.measured(PhysicalSize::new(320, 352), 1.),
            LogicalSize::new(320., 352.)
        );
    }

    #[test]
    fn monitor_seams_choose_the_smallest_visible_correction() {
        for monitors in [[LEFT, RIGHT], [RIGHT, LEFT]] {
            for (x, y, expected) in [
                (-12, 100, RIGHT),
                (-482, -100, LEFT),
                (0, 0, RIGHT),
                (-510, 255, LEFT),
            ] {
                let selected = best_area(monitors.into_iter(), pet_at(x, y)).unwrap();
                assert_eq!(selected.origin, expected.origin);
            }
        }
    }

    #[test]
    fn unplug_and_restore_recovers_nearest_screen_at_its_own_scale() {
        let upper = WorkArea {
            origin: PhysicalPosition::new(200, -1080),
            size: PhysicalSize::new(1360, 1040),
            scale: 1.25,
        };
        let stale = pet_at(420, -1900);
        let nearest = best_area([RIGHT, LEFT, upper].into_iter(), stale).unwrap();
        assert_eq!(nearest.origin, upper.origin);
        let bounds = nearest.fit(stale.size);
        assert_eq!(bounds, PhysicalSize::new(425, 488));
        assert_eq!(
            nearest.clamp(stale.origin, bounds),
            PhysicalPosition::new(420, -1080)
        );
        let removed = WorkArea {
            size: PhysicalSize::new(0, 0),
            ..LEFT
        };
        let invalid = WorkArea {
            scale: f64::NAN,
            ..LEFT
        };
        let pet = pet_at(-600, 100);
        assert!(best_area([removed, invalid].into_iter(), pet).is_none());
        let remaining = best_area([removed, invalid, RIGHT].into_iter(), pet).unwrap();
        assert_eq!(remaining.fit(pet.size), PhysicalSize::new(340, 390));
        assert_eq!(
            remaining.clamp(pet.origin, remaining.fit(pet.size)),
            PhysicalPosition::new(0, 100)
        );
    }

    #[test]
    fn dragging_expanded_chat_rescales_clamped_offsets_without_compounding() {
        let start = pet_at(-600, 100);
        let (chat, origin, _) = LEFT.expand(start, "auto");
        let moved = chat.compact_at(PhysicalPosition::new(80, 120), RIGHT.scale);
        assert_eq!(moved.origin, PhysicalPosition::new(480, 187));
        assert_eq!(moved.size, DEFAULT_SIZE);
        assert!(moved.left);
        assert_eq!(chat.compact_at(origin, LEFT.scale).origin, start.origin);
        let (chat, _, _) = RIGHT.expand(pet_at(0, 0), "right");
        let moved = chat.compact_at(PhysicalPosition::new(-1700, -150), LEFT.scale);
        assert_eq!(moved.origin, PhysicalPosition::new(-1700, -150));
        assert_eq!(LEFT.fit(moved.size), PhysicalSize::new(510, 585));
    }

    #[test]
    fn preferences_store_compact_coordinates_once_after_expanded_drag() {
        let db = Connection::open_in_memory().unwrap();
        db.execute(
            "CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT, updated_at TEXT)",
            [],
        )
        .unwrap();
        let (chat, _, _) = LEFT.expand(pet_at(-600, 100), "auto");
        let moved = chat.compact_at(PhysicalPosition::new(-1400, -80), LEFT.scale);
        let size = [moved.size.width as u32, moved.size.height as u32];
        assert_eq!(save_bounds(&db, moved.origin, size).unwrap(), 2);
        assert_eq!(save_bounds(&db, moved.origin, size).unwrap(), 0);
        assert_eq!(saved_size(&db), DEFAULT_SIZE);
        assert_eq!(super::super::companion_position(&db), Some((-800, 20)));
        assert_eq!(save_bounds(&db, chat.pet.origin, size).unwrap(), 1);
        assert_eq!(super::super::companion_position(&db), Some((-600, 100)));
    }

    #[test]
    fn restores_physical_origin_and_scales_only_dimensions() {
        let size = LEFT.fit(DEFAULT_SIZE);
        assert_eq!(size, PhysicalSize::new(510, 585));
        let origin = PhysicalPosition::new(-1200, 0);
        assert_eq!(LEFT.clamp(origin, size), origin);
        assert!(LEFT.contains(origin));
        assert!(!LEFT.contains(PhysicalPosition::new(0, 0)));
        assert_eq!(
            LEFT.clamp(PhysicalPosition::new(1700, 1200), size),
            PhysicalPosition::new(-510, 255)
        );
        assert_eq!(
            LEFT.clamp(PhysicalPosition::new(i32::MIN, -500), size),
            LEFT.origin
        );
    }

    #[cfg(windows)]
    #[test]
    fn four_corners_respect_negative_display_origin_dpi_and_taskbar() {
        let size = LEFT.fit(DEFAULT_SIZE);
        for (corner, x, y) in [
            (Corner::TopLeft, -1920, -200),
            (Corner::BottomLeft, -1920, 255),
            (Corner::TopRight, -510, -200),
            (Corner::BottomRight, -510, 255),
        ] {
            assert_eq!(LEFT.corner(corner, size), PhysicalPosition::new(x, y));
            assert_eq!(LEFT.corner(corner, LEFT.size), LEFT.origin);
        }
    }

    #[test]
    fn expansion_selects_roomier_side_and_retains_collapsed_anchor() {
        let pet = Collapsed {
            origin: PhysicalPosition::new(-600, 100),
            size: DEFAULT_SIZE,
            left: false,
        };
        let (expanded, point, size) = LEFT.expand(pet, "auto");
        assert!(expanded.pet.left);
        assert_eq!(expanded.pet.origin, pet.origin);
        assert_eq!(size, PhysicalSize::new(1110, 840));
        assert_eq!(point, PhysicalPosition::new(-1200, 0));
        let (forced, point, _) = LEFT.expand(expanded.pet, "right");
        assert!(!forced.pet.left);
        assert_eq!(point, PhysicalPosition::new(-1110, 0));
        let compact = WorkArea {
            size: PhysicalSize::new(750, 640),
            ..LEFT
        };
        assert_eq!(compact.expand(pet, "auto").2, compact.size);
    }

    #[test]
    fn invalid_or_corrupt_sizes_never_replace_default() {
        let db = Connection::open_in_memory().unwrap();
        db.execute(
            "CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT)",
            [],
        )
        .unwrap();
        for value in ["bad", "[0,320]", "[320,9999999]", "[-1,400]"] {
            db.execute(
                "INSERT OR REPLACE INTO settings VALUES(?1,?2)",
                params![SIZE_KEY, value],
            )
            .unwrap();
            assert_eq!(saved_size(&db), DEFAULT_SIZE);
        }
        db.execute("UPDATE settings SET value='[430,470]'", [])
            .unwrap();
        assert_eq!(saved_size(&db), LogicalSize::new(430., 470.));
    }
}
