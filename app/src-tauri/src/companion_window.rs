//! Desktop coordinates stay in physical pixels, including negative monitor origins.
//! The persistent pet size is logical. Opening chat must not overwrite either preference.
use super::{timestamp, AppState, COMPANION_POSITION};
use rusqlite::{params, Connection};
use std::sync::Mutex;
use tauri::{
    AppHandle, LogicalSize, Manager, Monitor, PhysicalPosition, PhysicalSize, WebviewWindow,
    Window, WindowEvent,
};

const SIZE_KEY: &str = "companion.window.logical_size";
const DEFAULT_SIZE: LogicalSize<f64> = LogicalSize::new(340., 390.);

#[derive(Clone, Copy, Debug)]
struct Collapsed {
    origin: PhysicalPosition<i32>,
    size: LogicalSize<f64>,
    left: bool,
}

#[derive(Default)]
struct Layout(Mutex<Option<Collapsed>>);

pub(super) fn prepare(app: &AppHandle) -> Result<(), String> {
    app.manage(Layout::default());
    *app.state::<Layout>()
        .0
        .lock()
        .map_err(|_| "Companion layout unavailable")? = None;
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

    fn expand(
        self,
        mut pet: Collapsed,
        side: &str,
    ) -> (Collapsed, PhysicalPosition<i32>, PhysicalSize<u32>) {
        let size = self.fit(LogicalSize::new(740., 560.));
        let pet_width = self.fit(pet.size).width;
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
        (pet, self.clamp(origin, size), size)
    }
}

fn area_for(window: &WebviewWindow, point: PhysicalPosition<i32>) -> Result<WorkArea, String> {
    let monitors = window.available_monitors().map_err(|e| e.to_string())?;
    if let Some(area) = monitors
        .iter()
        .map(WorkArea::from)
        .find(|area| area.contains(point))
    {
        return Ok(area);
    }
    window
        .current_monitor()
        .map_err(|e| e.to_string())?
        .as_ref()
        .or_else(|| monitors.first())
        .map(WorkArea::from)
        .ok_or_else(|| "No desktop monitor available".into())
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
    let origin = match saved {
        Some((x, y)) => PhysicalPosition::new(x, y),
        None => window.outer_position().map_err(|e| e.to_string())?,
    };
    let area = area_for(window, origin)?;
    let physical = area.fit(size);
    apply_bounds(window, area.clamp(origin, physical), physical)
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
        .0
        .try_lock()
        .map_err(|_| "Companion layout is busy")?;
    if !expanded && locked.is_none() {
        return Ok("right".into());
    }
    let pet = match *locked {
        Some(pet) => pet,
        None => Collapsed {
            origin: window.outer_position().map_err(|e| e.to_string())?,
            size: window
                .outer_size()
                .map_err(|e| e.to_string())?
                .to_logical(window.scale_factor().map_err(|e| e.to_string())?),
            left: false,
        },
    };
    let area = area_for(window, pet.origin)?;
    let (pet, origin, size) = if expanded {
        area.expand(pet, side)
    } else {
        let size = area.fit(pet.size);
        (pet, area.clamp(pet.origin, size), size)
    };
    if let Err(error) = apply_bounds(window, origin, size) {
        if locked.is_none() {
            let _ = restore(window, Some((pet.origin.x, pet.origin.y)), pet.size);
        }
        return Err(error);
    }
    *locked = expanded.then_some(pet);
    Ok(if pet.left { "left" } else { "right" }.into())
}

pub(super) fn on_event(window: &Window, event: &WindowEvent) {
    if window.label() != "companion"
        || !matches!(event, WindowEvent::Moved(_) | WindowEvent::Resized(_))
    {
        return;
    }
    // Window operations can synchronously deliver events. Never wait on the layout or SQLite lock here.
    let Some(layout) = window.try_state::<Layout>() else {
        return;
    };
    let Ok(cloud) = layout.0.try_lock() else {
        return;
    };
    if cloud.is_some() || !window.is_visible().unwrap_or(false) {
        return;
    }
    let (key, value) = match event {
        WindowEvent::Moved(p)
            if (-20000..=20000).contains(&p.x) && (-20000..=20000).contains(&p.y) =>
        {
            (COMPANION_POSITION, serde_json::json!([p.x, p.y]))
        }
        WindowEvent::Resized(size) => {
            let Ok(scale) = window.scale_factor() else {
                return;
            };
            let logical = size.to_logical::<u32>(scale);
            if !valid_size(logical.width, logical.height) {
                return;
            }
            (SIZE_KEY, serde_json::json!([logical.width, logical.height]))
        }
        _ => return,
    };
    let Some(state) = window.try_state::<AppState>() else {
        return;
    };
    let Ok(db) = state.connection.try_lock() else {
        return;
    };
    if let Err(error) = db.execute(
        "INSERT INTO settings(key,value,updated_at) VALUES (?1,?2,?3)
         ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at
         WHERE settings.value <> excluded.value",
        params![key, value.to_string(), timestamp()],
    ) {
        eprintln!("Could not persist companion bounds: {error}");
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

    #[test]
    fn expansion_selects_roomier_side_and_retains_collapsed_anchor() {
        let pet = Collapsed {
            origin: PhysicalPosition::new(-600, 100),
            size: DEFAULT_SIZE,
            left: false,
        };
        let (expanded, point, size) = LEFT.expand(pet, "auto");
        assert!(expanded.left);
        assert_eq!(expanded.origin, pet.origin);
        assert_eq!(size, PhysicalSize::new(1110, 840));
        assert_eq!(point, PhysicalPosition::new(-1200, 0));
        let (forced, point, _) = LEFT.expand(expanded, "right");
        assert!(!forced.left);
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
