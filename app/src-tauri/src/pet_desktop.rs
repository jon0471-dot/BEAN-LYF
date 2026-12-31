//! Window preferences are device-local. Start with Windows is always read
//! from the current user, never imported from a profile backup.
use tauri::AppHandle;

#[cfg(windows)]
use crate::{
    companion_on_top, companion_position, companion_window, timestamp, AppState, COMPANION_TOP,
};
#[cfg(windows)]
use rusqlite::{params, Connection, OptionalExtension};
#[cfg(windows)]
use std::sync::atomic::{AtomicBool, Ordering};
#[cfg(windows)]
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Emitter, Manager,
};

#[cfg(windows)]
mod depth;
#[cfg(windows)]
mod startup;
#[cfg(windows)]
pub(crate) use startup::model_registry;

#[cfg(windows)]
const LOW_RESOURCE: &str = "companion.window.low_resource";
#[cfg(windows)]
const MINIMIZE: &str = "companion.window.minimize_to_tray";
#[cfg(windows)]
const TRAY: &str = "bean-lyf-tray";

#[cfg(windows)]
struct MinimizeEnabled(AtomicBool);

#[cfg(windows)]
#[derive(Debug, Clone, Copy, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Corner {
    TopLeft,
    TopRight,
    BottomLeft,
    BottomRight,
}

#[cfg(windows)]
#[derive(serde::Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub(crate) enum Action {
    AlwaysOnTop {
        enabled: bool,
    },
    LowResource {
        enabled: bool,
    },
    MinimizeToTray {
        enabled: bool,
    },
    Startup {
        enabled: bool,
    },
    Placement {
        screen: [i32; 2],
        corner: Option<Corner>,
        size: [u32; 2],
    },
}

#[cfg(windows)]
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DesktopSettings {
    pub(crate) size: [u32; 2],
    pub(crate) displays: Vec<Display>,
    pub(crate) always_on_top: bool,
    pub(crate) low_resource: bool,
    pub(crate) minimize_to_tray: bool,
    pub(crate) tray_available: bool,
    pub(crate) startup: Option<bool>,
    startup_error: Option<String>,
}

#[cfg(windows)]
#[derive(serde::Serialize)]
pub(crate) struct Display {
    pub(crate) origin: [i32; 2],
    size: [u32; 2],
    selected: bool,
}

#[cfg(windows)]
fn enabled(db: &Connection, key: &str) -> Result<bool, String> {
    db.query_row("SELECT value FROM settings WHERE key=?1", [key], |row| {
        row.get::<_, String>(0)
    })
    .optional()
    .map(|value| value.as_deref() == Some("true"))
    .map_err(|e| e.to_string())
}

#[cfg(windows)]
fn save(db: &Connection, key: &str, value: bool) -> Result<(), String> {
    db.execute(
        "INSERT INTO settings(key,value,updated_at) VALUES (?1,?2,?3)
         ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at",
        params![key, value.to_string(), timestamp()],
    )
    .map(|_| ())
    .map_err(|e| e.to_string())
}

#[cfg(windows)]
#[tauri::command]
pub(crate) fn pet_desktop_settings(app: AppHandle) -> Result<DesktopSettings, String> {
    let (size, position, always_on_top, low_resource, minimize_to_tray) = {
        let state = app.state::<AppState>();
        let db = state
            .connection
            .lock()
            .map_err(|_| "Database unavailable")?;
        (
            companion_window::saved_size(&db),
            companion_position(&db),
            companion_on_top(&db),
            enabled(&db, LOW_RESOURCE)?,
            enabled(&db, MINIMIZE)?,
        )
    };
    let displays = app
        .available_monitors()
        .map_err(|e| e.to_string())?
        .iter()
        .map(|monitor| {
            let area = monitor.work_area();
            let (x, y) = (area.position.x, area.position.y);
            let (w, h) = (area.size.width, area.size.height);
            Display {
                origin: [x, y],
                size: [w, h],
                selected: position.is_some_and(|(left, top)| {
                    (x..x.saturating_add_unsigned(w)).contains(&left)
                        && (y..y.saturating_add_unsigned(h)).contains(&top)
                }),
            }
        })
        .collect();
    let (startup, startup_error) = match startup::enabled() {
        Ok(value) => (Some(value), None),
        Err(error) => (None, Some(error)),
    };
    let tray_available = app.tray_by_id(TRAY).is_some();
    Ok(DesktopSettings {
        size: [size.width as u32, size.height as u32],
        displays,
        always_on_top,
        low_resource,
        tray_available,
        minimize_to_tray: tray_available && minimize_to_tray,
        startup,
        startup_error,
    })
}

#[cfg(windows)]
#[tauri::command]
pub(crate) fn pet_desktop_update(app: AppHandle, action: Action) -> Result<(), String> {
    let persist = |key, value| {
        let state = app.state::<AppState>();
        let db = state
            .connection
            .lock()
            .map_err(|_| "Database unavailable")?;
        save(&db, key, value)
    };
    match action {
        Action::Placement {
            screen,
            corner,
            size,
        } => companion_window::place(&app, screen, corner, size)?,
        Action::LowResource { enabled } => persist(LOW_RESOURCE, enabled)?,
        Action::MinimizeToTray { enabled } => {
            if enabled && app.tray_by_id(TRAY).is_none() {
                return Err("The Windows tray is unavailable".into());
            }
            persist(MINIMIZE, enabled)?;
            app.state::<MinimizeEnabled>()
                .0
                .store(enabled, Ordering::Relaxed);
        }
        Action::AlwaysOnTop { enabled } => {
            if app.get_webview_window("companion").is_some() {
                crate::set_companion_always_on_top(enabled, app.clone(), app.state())?;
            } else {
                persist(COMPANION_TOP, enabled)?;
            }
        }
        Action::Startup { enabled } => startup::set(
            enabled,
            &app.state::<crate::agent::Runtime>().pet_registry(),
        )?,
    }
    // Other open surfaces can update without tearing down chat or recording.
    let _ = app.emit("pet-desktop-changed", ());
    Ok(())
}

// Only the approved active profile can enable tracking. There is no API for
// returning pointer coordinates to the webview or specifying a target point.
#[cfg(windows)]
#[tauri::command]
pub(crate) fn pet_desktop_step(
    window: tauri::WebviewWindow,
    id: String,
    motion: Option<String>,
    phase: Option<u32>,
) -> Result<(), String> {
    if window.label() != "companion" {
        return Err("Open the desktop pet first.".into());
    }
    let state = window.state::<AppState>();
    let (track, edge) = {
        let Ok(db) = state.connection.try_lock() else {
            return Ok(());
        };
        db.query_row("SELECT json_extract(p.config,'$.follow') IS 'yes', json_extract(p.config,'$.perch') IS 'edge'
             FROM pet_profiles p JOIN companions c ON c.id=p.companion_id
             WHERE c.is_active=1 AND c.id=?1 AND p.archived=0 AND p.hidden=0",
             [id], |row|Ok((row.get::<_,bool>(0)?,row.get::<_,bool>(1)?)))
            .optional().map_err(|e|e.to_string())?.ok_or("The active pet changed.")?
    };
    if track || edge || motion.is_some() {
        let command = motion.as_deref();
        companion_window::follow(
            &window,
            command.map_or(track, |m| matches!(m, "follow" | "return")),
            command.is_none() && edge,
            command,
            phase.unwrap_or_default(),
        )?;
    }
    Ok(())
}

#[cfg(not(windows))]
#[tauri::command]
pub(crate) fn pet_desktop_step() -> Result<(), String> {
    Err("Desktop movement requires Windows.".into())
}

#[tauri::command]
pub(crate) async fn pet_desktop_perch(
    window: tauri::WebviewWindow,
    id: String,
    token: String,
    action: String,
) -> Result<bool, String> {
    #[cfg(windows)]
    {
        companion_window::perch::run(window, id, token, action).await
    }
    #[cfg(not(windows))]
    {
        let _ = (window, id, token, action);
        Err("Window tracking requires the Windows desktop app.".into())
    }
}

#[tauri::command]
pub(crate) async fn pet_desktop_behind(
    window: tauri::WebviewWindow,
    stop: bool,
) -> Result<(), String> {
    #[cfg(windows)]
    {
        if window.label() != "companion" {
            return Err("Open the desktop pet first.".into());
        }
        if stop {
            depth::stop();
            return Ok(());
        }
        tauri::async_runtime::spawn_blocking(move || depth::fly(&window))
            .await
            .map_err(|_| "Depth change interrupted.")?
    }
    #[cfg(not(windows))]
    {
        let _ = (window, stop);
        Err("Desktop movement requires Windows.".into())
    }
}

#[cfg(not(windows))]
#[tauri::command]
pub(crate) fn pet_desktop_settings(_app: AppHandle) -> Result<(), String> {
    Err("These preferences require the Windows desktop app.".into())
}

#[cfg(not(windows))]
#[tauri::command]
pub(crate) fn pet_desktop_update(_app: AppHandle) -> Result<(), String> {
    Err("These preferences require the Windows desktop app.".into())
}

#[cfg(windows)]
pub(super) fn minimize_if_enabled(window: &tauri::Window) {
    if window
        .try_state::<MinimizeEnabled>()
        .is_some_and(|s| s.0.load(Ordering::Relaxed))
        && window.is_minimized().unwrap_or(false)
        && window.is_visible().unwrap_or(false)
        && window.app_handle().tray_by_id(TRAY).is_some()
    {
        let _ = window.hide();
    }
}

#[cfg(windows)]
fn restore_pet(app: &AppHandle, at_sign_in: bool) {
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(error) = crate::show_companion_window(handle.clone(), handle.state(), at_sign_in)
        {
            eprintln!("Could not restore pet: {error}");
            let _ = crate::open_main_window(handle, None);
        }
    });
}

#[cfg(windows)]
fn create_tray(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let item = |id: &str, title: &str| MenuItem::with_id(app, id, title, true, None::<&str>);
    let main = item("bean.main", "Open BEAN LYF")?;
    let pet = item("bean.restore", "Show pet and enable clicks")?;
    let hide = item("bean.hide", "Hide pet")?;
    let quit = item("bean.exit", "Quit BEAN LYF")?;
    let menu = Menu::with_items(app, &[&main, &pet, &hide, &quit])?;
    let icon = app.default_window_icon().ok_or("Missing desktop icon")?;
    TrayIconBuilder::with_id(TRAY)
        .tooltip("BEAN LYF")
        .icon(icon.clone())
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| {
            if matches!(
                event,
                TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                }
            ) {
                let _ = crate::open_main_window(tray.app_handle().clone(), None);
            }
        })
        .on_menu_event(|app, event| match event.id.as_ref() {
            "bean.main" => {
                let _ = crate::open_main_window(app.clone(), None);
            }
            "bean.restore" => restore_pet(app, false),
            "bean.hide" => {
                let _ = crate::close_companion_window(app.clone());
            }
            "bean.exit" => app.exit(0),
            _ => (),
        })
        .build(app)?;
    Ok(())
}

#[cfg(windows)]
pub(super) fn setup(app: &tauri::App) {
    let minimize = app
        .state::<AppState>()
        .connection
        .lock()
        .ok()
        .and_then(|db| enabled(&db, MINIMIZE).ok())
        .unwrap_or(false);
    app.manage(MinimizeEnabled(AtomicBool::new(minimize)));
    // Never strand a user without a restore path if the shell isn't ready.
    if let Err(error) = create_tray(app) {
        eprintln!("Tray unavailable: {error}");
    }
}

// Windows creates configured windows before calling Tauri setup. Avoid showing
// or focusing the full workspace while the sign-in destination is determined.
#[cfg(windows)]
pub(super) fn launch_context(
    mut context: tauri::Context<tauri::Wry>,
) -> tauri::Context<tauri::Wry> {
    if startup::requested() {
        if let Some(main) = context
            .config_mut()
            .app
            .windows
            .iter_mut()
            .find(|w| w.label == "main")
        {
            main.visible = false;
            main.focus = false;
        }
    }
    context
}

// A second WebView2 window must not race initialization of the first. Tauri
// delivers Ready after setup, when its window and tray handlers are installed.
#[cfg(windows)]
pub(super) fn on_run_event(app: &AppHandle, event: tauri::RunEvent) {
    if !matches!(event, tauri::RunEvent::Ready) || !startup::requested() {
        return;
    }
    let visible = app.tray_by_id(TRAY).is_some()
        && app
            .state::<AppState>()
            .connection
            .lock()
            .ok()
            .is_some_and(|db| {
                db.query_row(
                    "SELECT EXISTS(SELECT 1 FROM companions c
                LEFT JOIN pet_profiles p ON p.companion_id=c.id
                WHERE c.is_active=1 AND COALESCE(p.hidden,0)=0 AND COALESCE(p.archived,0)=0)",
                    [],
                    |row| row.get::<_, bool>(0),
                )
                .unwrap_or(false)
            });
    if visible {
        restore_pet(app, true);
    } else if let Some(main) = app.get_webview_window("main") {
        let _ = main.show();
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    #[test]
    fn profile_persists_only_display_preferences() {
        let root = tempfile::tempdir().unwrap();
        let db = crate::open_database(root.path()).unwrap();
        assert!(!enabled(&db, MINIMIZE).unwrap());
        assert!(!enabled(&db, LOW_RESOURCE).unwrap());
        save(&db, MINIMIZE, true).unwrap();
        save(&db, LOW_RESOURCE, true).unwrap();
        save(&db, MINIMIZE, false).unwrap();
        drop(db);
        let db = crate::open_database(root.path()).unwrap();
        assert!(!enabled(&db, MINIMIZE).unwrap());
        assert!(enabled(&db, LOW_RESOURCE).unwrap());
    }

    #[test]
    fn startup_commands_reject_paths_and_arbitrary_arguments() {
        for input in [
            r#"{"kind":"startup","enabled":true,"path":"another.exe"}"#,
            r#"{"kind":"startup","enabled":true,"args":["--exec"]}"#,
            r#"{"kind":"startup","enabled":"yes"}"#,
            r#"{"kind":"placement","size":[-1,320],"screen":[0,0]}"#,
        ] {
            assert!(serde_json::from_str::<Action>(input).is_err());
        }
    }
}
