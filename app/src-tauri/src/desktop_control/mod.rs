//! One user request, one native permission prompt, one bounded desktop operation.
//! The AI bridge cannot authorize actions or provide window handles, paths or key codes.

use crate::AppState;
use serde::{Deserialize, Serialize};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use tauri::{Emitter, State, WebviewWindow};

#[cfg(windows)]
mod native;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Request {
    app: Application,
    action: Action,
    text: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
enum Application {
    Notepad,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
enum Action {
    Open,
    Focus,
    Observe,
    FileMenu,
    Append,
    ScrollUp,
    ScrollDown,
    SaveCopy,
    Close,
}

#[derive(Serialize)]
pub(super) struct Report {
    summary: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    path: Option<String>,
}

impl Request {
    fn validate(&self) -> Result<(), String> {
        match (&self.app, self.action, &self.text) {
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
            Action::Open => "Launch Windows Notepad if no Notepad window is open.",
            Action::Focus => "Bring the only Notepad window to the foreground.",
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
            .map(|s| format!("\n\nText (escaped): {s:?}"))
            .unwrap_or_default();
        format!("{operation}{content}\n\nThis permits one operation on the only visible Notepad window. Press Esc to stop. Allow once?")
    }
}

static ACTIVE: Mutex<Option<Arc<AtomicBool>>> = Mutex::new(None);

struct Operation(Arc<AtomicBool>);

impl Operation {
    fn begin() -> Result<Self, String> {
        let mut active = ACTIVE.lock().map_err(|_| "Desktop control unavailable.")?;
        if active.is_some() {
            return Err("A desktop request is already in progress.".into());
        }
        let stop = Arc::new(AtomicBool::new(false));
        *active = Some(stop.clone());
        Ok(Self(stop))
    }

    fn check(&self) -> Result<(), String> {
        if self.0.load(Ordering::Acquire) {
            return Err("Stopped. Check the document before trying another action.".into());
        }
        Ok(())
    }
}

impl Drop for Operation {
    fn drop(&mut self) {
        if let Ok(mut active) = ACTIVE.lock() {
            *active = None;
        }
    }
}

#[tauri::command]
pub(super) fn desktop_stop() -> bool {
    if let Ok(active) = ACTIVE.lock() {
        if let Some(stop) = active.as_ref() {
            stop.store(true, Ordering::Release);
            return true;
        }
    }
    false
}

// Existing SQLite activity records contain no document text, window title or destination.
fn audit(state: &AppState, action: Action, outcome: &str) -> Result<(), String> {
    let db = state
        .connection
        .lock()
        .map_err(|_| "Desktop history unavailable.")?;
    db.execute(
        "INSERT INTO activity(kind, summary, created_at) VALUES ('desktop_control', ?1, ?2)",
        rusqlite::params![format!("Notepad {action:?} {outcome}"), crate::timestamp()],
    )
    .map_err(|_| "Couldn't record desktop history.")?;
    Ok(())
}

#[tauri::command]
pub(super) async fn desktop_action(
    window: WebviewWindow,
    request: Request,
    state: State<'_, AppState>,
) -> Result<Report, String> {
    let action = request.action;
    if window.label() != "main" {
        audit(&state, action, "rejected")?;
        return Err("Desktop requests can only start in the main window.".into());
    }
    let operation = request
        .validate()
        .and_then(|_| Operation::begin())
        .inspect_err(|_| {
            let _ = audit(&state, action, "rejected");
        })?;
    audit(&state, action, "requested")?;
    window
        .emit("desktop-progress", true)
        .map_err(|_| "Can't announce desktop request.")?;
    let data_dir = state.data_dir.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let result = operation.check().and_then(|_| {
            #[cfg(windows)]
            return native::run(request, &operation, &data_dir);
            #[cfg(not(windows))]
            {
                let _ = (request, data_dir);
                Err("Desktop control is only available on Windows.".to_owned())
            }
        });
        let _ = window.emit("desktop-progress", false);
        result
    })
    .await
    .map_err(|_| "Desktop control was interrupted.".to_owned())
    .and_then(|v| v);
    audit(
        &state,
        action,
        if result.is_ok() {
            "verified"
        } else {
            "not verified"
        },
    )
    .map_err(|_| "Desktop history unavailable. Check Notepad before trying again.")?;
    result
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
        assert!(operation.check().is_ok());
        assert!(desktop_stop());
        assert!(operation.check().is_err());
        assert!(Operation::begin().is_err());
        drop(operation);
        assert!(!desktop_stop());
        assert!(Operation::begin().unwrap().check().is_ok());
    }
}
