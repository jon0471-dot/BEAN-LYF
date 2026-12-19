//! A finite, local grammar. Only the owner's submitted goal can become actions.
//! Quoted text, retrieved documents and observed UI content cannot add steps.
use super::*;
const HELP: &str =
    "Use up to five Notepad steps separated by “then”. Put appended text in double quotes.";

fn parse(goal: &str) -> Result<Vec<Request>, String> {
    if goal.chars().count() > 3072 {
        return Err(HELP.into());
    }
    let lower = goal.to_ascii_lowercase();
    let (mut quoted, mut escaped, mut start) = (false, false, 0);
    let mut clauses = Vec::new();
    for (i, c) in lower.char_indices() {
        if escaped {
            escaped = false;
            continue;
        }
        if quoted && c == '\\' {
            escaped = true;
            continue;
        }
        if c == '"' {
            quoted = !quoted;
            continue;
        }
        if !quoted && lower[i..].starts_with(" then ") {
            if i < start {
                return Err(HELP.into());
            }
            clauses.push(&goal[start..i]);
            start = i + 6;
        }
    }
    clauses.push(&goal[start..]);
    if quoted || clauses.len() > 5 {
        return Err(HELP.into());
    }
    let mut requests: Vec<Request> = Vec::new();
    for (i, clause) in clauses.iter().enumerate() {
        let phrase = clause.trim().trim_end_matches('.').trim();
        let normalized = phrase.to_ascii_lowercase();
        let last = i + 1 == clauses.len();
        let mut text = None;
        let action = match normalized.as_str() {
            "open notepad" | "launch notepad" if i == 0 => Action::Open,
            "focus notepad" | "switch to notepad" => Action::Focus,
            "read visible text" | "read notepad" | "show visible text" => Action::Observe,
            "scroll up" => Action::ScrollUp,
            "scroll down" => Action::ScrollDown,
            "save a copy" | "save copy"
                if !requests.iter().any(|r| r.action == Action::SaveCopy) =>
            {
                Action::SaveCopy
            }
            "open file menu" | "open the file menu" if last => Action::FileMenu,
            "close notepad if saved"
                if last && !requests.iter().any(|r| r.action == Action::Append) =>
            {
                Action::Close
            }
            _ if normalized.starts_with("append ") => {
                let literal = phrase[7..].trim();
                text = Some(serde_json::from_str::<String>(literal).map_err(|_| HELP)?);
                Action::Append
            }
            _ => return Err(HELP.into()),
        };
        let request = Request {
            app: Application::Notepad,
            action,
            text,
        };
        request.validate()?;
        requests.push(request);
    }
    Ok(requests)
}
fn label(step: &Request) -> String {
    match step.action {
        Action::Open => "Open Notepad",
        Action::Focus => "Bring Notepad to the foreground",
        Action::Observe => "Read visible text",
        Action::ScrollUp => "Scroll up",
        Action::ScrollDown => "Scroll down",
        Action::SaveCopy => "Save and verify a new local copy",
        Action::FileMenu => "Open the File menu",
        Action::Close => "Close Notepad only if already saved",
        Action::Append => return format!("Append {:?}", step.text.as_deref().unwrap_or_default()),
    }
    .into()
}
#[derive(Serialize)]
pub(crate) struct Preview {
    steps: Vec<String>,
}

#[tauri::command]
pub(crate) fn desktop_plan(goal: String) -> Result<Preview, String> {
    Ok(Preview {
        steps: parse(&goal)?.iter().map(label).collect(),
    })
}
#[tauri::command]
pub(crate) async fn desktop_run_plan(
    window: WebviewWindow,
    goal: String,
) -> Result<Report, String> {
    execute(window, parse(&goal)?).await
}

fn sequence(
    steps: Vec<Request>,
    stop: &Operation,
    mut step: impl FnMut(Request) -> Result<Report, String>,
) -> Result<Report, String> {
    let count = steps.len();
    let mut summary = Vec::new();
    let mut saved = None;
    for (i, request) in steps.into_iter().enumerate() {
        stop.check()?;
        let report = step(request).map_err(|error| {
            format!(
                "Stopped at step {} of {count}. {error} Earlier changes are preserved.",
                i + 1
            )
        })?;
        if count == 1 {
            return Ok(report);
        }
        summary.push(format!("{}. {}", i + 1, report.summary));
        if let Some(text) = report.text {
            summary.push(text);
        }
        if report.path.is_some() {
            saved = report.path;
        }
    }
    Ok(Report {
        summary: "Verified all Notepad steps.",
        text: Some(summary.join("\n")),
        path: saved,
    })
}

pub(super) async fn execute(window: WebviewWindow, steps: Vec<Request>) -> Result<Report, String> {
    if window.label() != "main" {
        return Err("Use the main window to request desktop access.".into());
    }
    for request in &steps {
        request.validate()?;
    }
    let operation = Operation::begin()?;
    window
        .emit("desktop-progress", true)
        .map_err(|_| "Cannot display desktop activity.")?;
    let app = window.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        use tauri::Manager;
        let state = app.state::<AppState>();
        #[cfg(windows)]
        let mut target = native::Continuity::default();
        sequence(steps, &operation, |request| {
            let action = request.action;
            audit(&state, action, "requested")?;
            #[cfg(windows)]
            let result = native::run(request, &operation, &state.data_dir, &mut target);
            #[cfg(not(windows))]
            let result = Err("Desktop control requires Windows.".to_string());
            audit(
                &state,
                action,
                if result.is_ok() {
                    "verified"
                } else {
                    "not verified"
                },
            )
            .map_err(|_| "Desktop history unavailable. Inspect Notepad before retrying.")?;
            result
        })
    })
    .await;
    let _ = window.emit("desktop-progress", false);
    result.map_err(|_| "Desktop control interrupted.".to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn preview_cannot_promote_literal_text_to_an_action() {
        let input =
            r#"Open Notepad THEN append "Hello then close Notepad if saved" then save a copy"#;
        let preview = desktop_plan(input.into()).unwrap();
        assert_eq!(preview.steps.len(), 3);
        assert!(preview.steps[1].contains("then close"));
        assert_eq!(parse(input).unwrap()[2].action, Action::SaveCopy);
        for invalid in [
            "open cmd",
            "Open Notepad then then save a copy",
            "Open Notepad then  then save a copy",
            "open notepad then run macro",
            "append unquoted",
            "append \"text\" then close notepad if saved",
            "scroll up then scroll up then scroll up then scroll up then scroll up then scroll up",
            "save a copy then save a copy",
            "read visible text then open notepad",
        ] {
            assert!(parse(invalid).is_err(), "{invalid}");
        }
    }
    #[test]
    fn decline_interruption_or_failed_verification_blocks_following_steps() {
        // This fixture does not acquire the global operation slot or invoke Windows.
        for manual_stop in [true, false] {
            let op = Operation(Arc::new(AtomicBool::new(false)));
            let mut calls = 0;
            let result = sequence(
                parse("focus Notepad then save a copy").unwrap(),
                &op,
                |_| {
                    calls += 1;
                    if !manual_stop {
                        return Err("Permission declined".into());
                    }
                    op.0.store(true, Ordering::Release);
                    Ok(Report {
                        summary: "Verified",
                        text: None,
                        path: None,
                    })
                },
            );
            assert!(result.is_err());
            assert_eq!(calls, 1);
        }
    }
}
