//! Each bounded desktop operation requires a separate native permission prompt.
//! The AI bridge cannot authorize actions or provide window handles, paths or key codes.

use crate::AppState;
use serde::{Deserialize, Serialize};
use std::sync::{
    atomic::{AtomicBool, AtomicUsize, Ordering},
    Arc, Mutex,
};
use tauri::{Emitter, WebviewWindow};
pub(crate) mod plan;
mod selector;
use selector::Selector;

#[cfg(windows)]
mod native;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Request {
    app: Application,
    action: Action,
    text: Option<String>,
}

#[derive(Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
enum Application {
    Notepad,
    Desktop,
    Blender,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
enum Action {
    MapWindow,
    InspectControl,
    ShowControl,
    UseControl,
    WatchScreen,
    SwitchWindow,
    Windows,
    Screen,
    GuideExport,
    OpenBlender,
    Open,
    Focus,
    Observe,
    GuideFile,
    FileMenu,
    Append,
    ScrollUp,
    ScrollDown,
    SaveCopy,
    Close,
}

impl Action {
    fn mode(self) -> &'static str {
        match self {
            Self::Observe
            | Self::MapWindow
            | Self::Screen
            | Self::Windows
            | Self::InspectControl
            | Self::WatchScreen => "Observe",
            Self::GuideFile | Self::GuideExport | Self::ShowControl => "Guide",
            _ => "Assist",
        }
    }

    fn application(self) -> Application {
        match self {
            Self::Screen
            | Self::MapWindow
            | Self::Windows
            | Self::GuideExport
            | Self::InspectControl
            | Self::ShowControl
            | Self::UseControl
            | Self::WatchScreen
            | Self::SwitchWindow => Application::Desktop,
            Self::OpenBlender => Application::Blender,
            _ => Application::Notepad,
        }
    }

    fn target(self) -> &'static str {
        match self.application() {
            Application::Notepad => "Notepad",
            Application::Desktop => "Desktop",
            Application::Blender => "Blender",
        }
    }
}

#[derive(Serialize, PartialEq)]
struct Marker {
    name: String,
    role: &'static str,
    enabled: bool,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

#[derive(Serialize)]
pub(super) struct Report {
    summary: &'static str,
    #[serde(rename = "deliveryOnly")]
    delivery_only: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    snapshot: Option<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    markers: Vec<Marker>,
}

impl Request {
    fn validate(&self) -> Result<(), String> {
        if self.app != self.action.application() {
            return Err("This action is not available for the requested application.".into());
        }
        match (&self.app, self.action, &self.text) {
            (
                _,
                Action::InspectControl
                | Action::ShowControl
                | Action::UseControl
                | Action::SwitchWindow,
                _,
            ) => {
                let selector = Selector::parse(self.text.as_deref().unwrap_or(""))?;
                if selector.action() != self.action {
                    return Err("Action mode does not match the request.".into());
                }
                Ok(())
            }
            (Application::Notepad, Action::Append, Some(text))
                if !text.is_empty()
                    && text.chars().count() <= 512
                    && !text.chars().any(|c| {
                        (c.is_control() && !matches!(c, '\r' | '\n' | '\t'))
                            || matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
                    }) =>
            {
                Ok(())
            }
            (_, Action::Append, _) => Err("Enter 1–512 plain text characters.".into()),
            (_, _, None) => Ok(()),
            _ => Err("Only Append accepts text.".into()),
        }
    }

    #[cfg(windows)]
    fn prompt(&self) -> String {
        let operation = match self.action {
            Action::Windows => "Read the active window title and up to 40 visible window titles once. These may contain private information. The list is displayed temporarily on this device.",
            Action::Screen => "Capture the primary display ONCE, including visible private information. Show a reduced preview locally for up to one minute. Nothing is saved or sent to AI.",
            Action::MapWindow => "Select your app within three seconds after approval. Confirm the title and process again before reading control names and capturing the visible screen area of that window once. Private content and overlapping windows may appear. No image or names are saved or sent to AI.",
            Action::GuideExport => "Switch to the intended app within three seconds of approval. Inspect the foreground window’s accessibility controls to point to a single Export button. This cannot click or export.",
            Action::OpenBlender => "Launch the only Blender installation in Program Files / Blender Foundation, without opening a file. Automatic Python execution will be disabled.",
            Action::WatchScreen=>"Compare six reduced snapshots of your primary display over five seconds. Only a local change summary is shown. No images are saved.",
            Action::SwitchWindow=>"Bring one visible application with this exact window title to the foreground.",
            Action::InspectControl=>"Read visible accessible control names in the app you select over the next 3 seconds. No values are read.",
            Action::ShowControl=>"Point to a named control in the app you select over the next 3 seconds. No click will occur.",
            Action::UseControl=>"Select the intended app within 3 seconds after approving. You must confirm the target window and exact action again before it runs.",
            Action::Open => "Launch Windows Notepad if no Notepad window is open.",
            Action::Focus => "Bring the only Notepad window to the foreground.",
            Action::GuideFile => "Locate the File menu using accessibility data and point to it for three seconds without opening it.",
            Action::FileMenu => "Expand the Notepad File menu. You choose what happens next.",
            Action::Observe => "Show up to 2,048 characters of visible Notepad text in BEAN LYF.",
            Action::Append => "Read the document and append this text to it. This changes your open document.",
            Action::ScrollUp => "Scroll the Notepad document up.",
            Action::ScrollDown => "Scroll the Notepad document down.",
            Action::SaveCopy => "Read the entire Notepad document and save a new plain-text copy in BEAN LYF's local data folder.",
            Action::Close => "Request a normal close of Notepad only if the document is unmodified. Save prompts stay under your control.",
        };
        let content = self
            .text
            .as_deref()
            .map(|s| {
                if self.app == Application::Desktop {
                    Selector::parse(s)
                        .map(|target| format!("\n\n{}", target.describe()))
                        .unwrap_or_default()
                } else {
                    format!("\n\nText (escaped): {s:?}")
                }
            })
            .unwrap_or_default();
        let scope = if self.app == Application::Notepad {
            "Only one visible, verified Windows Notepad may be targeted. It may be brought to the foreground.\n"
        } else {
            ""
        };
        format!(
            "{} · {}\n\n{operation}{content}\n\n{scope}Press Esc to stop. Allow once?",
            self.action.mode(),
            self.action.target()
        )
    }
}

static ACTIVE: Mutex<Option<Arc<Controls>>> = Mutex::new(None);

#[derive(Default)]
struct Controls {
    stop: Arc<AtomicBool>,
    // Odd values are paused. A completed pause/resume cycle also invalidates
    // a still-visible permission prompt, even if its answer arrives much later.
    pause_epoch: AtomicUsize,
}

impl Controls {
    fn set_paused(&self, paused: bool) {
        // ACTIVE serializes writers. Workers read the epoch without that lock.
        if (self.pause_epoch.load(Ordering::Acquire) % 2 == 1) != paused {
            self.pause_epoch.fetch_add(1, Ordering::AcqRel);
        }
    }
}

struct Operation(Arc<Controls>);

impl Operation {
    fn begin() -> Result<Self, String> {
        let mut active = ACTIVE.lock().map_err(|_| "Desktop control unavailable.")?;
        if active.is_some() {
            return Err("A desktop request is already in progress.".into());
        }
        let controls = Arc::new(Controls::default());
        *active = Some(controls.clone());
        Ok(Self(controls))
    }

    fn check(&self) -> Result<(), String> {
        if self.0.stop.load(Ordering::Acquire) {
            return Err("Stopped. Check the application before trying another action.".into());
        }
        Ok(())
    }

    fn permission_epoch(&self) -> Result<usize, String> {
        let started = std::time::Instant::now();
        loop {
            self.check()?;
            let epoch = self.0.pause_epoch.load(Ordering::Acquire);
            if epoch.is_multiple_of(2) {
                return Ok(epoch);
            }
            if started.elapsed().as_secs() >= 120 {
                return Err("Paused desktop action expired. Start a new request.".into());
            }
            std::thread::sleep(std::time::Duration::from_millis(30));
        }
    }
}

impl Drop for Operation {
    fn drop(&mut self) {
        if let Ok(mut active) = ACTIVE.lock() {
            if active
                .as_ref()
                .is_some_and(|stop| Arc::ptr_eq(stop, &self.0))
            {
                *active = None;
            }
        }
    }
}

#[tauri::command]
pub(super) fn desktop_stop() -> bool {
    if let Ok(active) = ACTIVE.lock() {
        if let Some(controls) = active.as_ref() {
            controls.stop.store(true, Ordering::Release);
            return true;
        }
    }
    false
}

fn set_paused(paused: bool) -> bool {
    let Ok(active) = ACTIVE.lock() else {
        return false;
    };
    let Some(controls) = active.as_ref() else {
        return false;
    };
    if controls.stop.load(Ordering::Acquire) {
        return false;
    }
    controls.set_paused(paused);
    true
}

#[tauri::command]
pub(super) fn desktop_pause() -> bool {
    set_paused(true)
}

#[tauri::command]
pub(super) fn desktop_resume() -> bool {
    set_paused(false)
}

// Existing SQLite activity records contain no document text, window title or destination.
fn audit(state: &AppState, action: Action, outcome: &str) -> Result<(), String> {
    let db = state
        .connection
        .lock()
        .map_err(|_| "Desktop history unavailable.")?;
    db.execute(
        "INSERT INTO activity(kind, summary, created_at) VALUES ('desktop_control', ?1, ?2)",
        rusqlite::params![
            format!("{} {action:?} {outcome}", action.target()),
            crate::timestamp()
        ],
    )
    .map_err(|_| "Couldn't record desktop history.")?;
    Ok(())
}

#[tauri::command]
pub(super) async fn desktop_action(
    window: WebviewWindow,
    request: Request,
) -> Result<Report, String> {
    if window.label() != "main" {
        return Err("Use the main window to request a single desktop action.".into());
    }
    if request.app != Application::Notepad {
        return Err("Use a reviewed desktop plan for this operation.".into());
    }
    plan::execute(window, vec![request]).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn request_rejects_arbitrary_programs_paths_and_controls() {
        for json in [
            r#"{"app":"shell","action":"open"}"#,
            r#"{"app":"notepad","action":"execute"}"#,
            r#"{"app":"notepad","action":"saveCopy","path":"outside"}"#,
            r#"{"app":"notepad","action":"open","approved":true}"#,
            r#"{"app":"notepad","action":"observe","hwnd":1234}"#,
        ] {
            assert!(serde_json::from_str::<Request>(json).is_err());
        }
        let mut request = Request {
            app: Application::Notepad,
            action: Action::Append,
            text: None,
        };
        assert!(request.validate().is_err());
        for invalid in ["a\0b", "b\u{202e}a", "", &"a".repeat(513)] {
            request.text = Some(invalid.to_owned());
            assert!(request.validate().is_err());
        }
        request.text = Some("Hello\nவணக்கம் 🐾".into());
        request.validate().unwrap();
        request.action = Action::Open;
        assert!(request.validate().is_err());
    }

    #[test]
    fn stop_is_independent_and_does_not_authorize_a_queued_operation() {
        let operation = Operation::begin().unwrap();
        assert!(Operation::begin().is_err());
        let prompt = operation.permission_epoch().unwrap();
        assert!(desktop_pause());
        assert!(desktop_pause());
        assert!(desktop_resume());
        assert_ne!(operation.permission_epoch().unwrap(), prompt);
        assert!(operation.check().is_ok());
        assert!(desktop_pause());
        assert!(desktop_stop());
        assert!(!desktop_resume());
        assert!(operation.permission_epoch().is_err());
        assert!(operation.check().is_err());
        assert!(Operation::begin().is_err());
        drop(operation);
        assert!(!desktop_stop());
        assert!(Operation::begin().unwrap().check().is_ok());
    }
}
