//! A finite, local grammar. Only the owner's submitted goal can become actions.
//! Quoted text, retrieved documents and observed UI content cannot add steps.
use super::*;
const HELP: &str =
    "Use up to five steps in one app separated by “then”. Put appended text in double quotes.";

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
            "compare screen changes" if i == 0 && last => Action::WatchScreen,
            "map visible controls" if i == 0 && last => Action::MapWindow,
            _ if normalized.starts_with("control ") => {
                let payload = phrase[8..].trim();
                let selector = Selector::parse(payload)?;
                text = Some(payload.to_owned());
                selector.action()
            }
            "list windows" if i == 0 && last => Action::Windows,
            "capture primary display" if i == 0 && last => Action::Screen,
            "show export button" if i == 0 && last => Action::GuideExport,
            "open blender" if i == 0 && last => Action::OpenBlender,
            "open notepad" | "launch notepad" if i == 0 => Action::Open,
            "focus notepad" | "switch to notepad" => Action::Focus,
            "read visible text" | "read notepad" | "show visible text" => Action::Observe,
            "scroll up" => Action::ScrollUp,
            "scroll down" => Action::ScrollDown,
            "show file menu" | "highlight file menu" if last => Action::GuideFile,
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
            app: action.application(),
            action,
            text,
        };
        request.validate()?;
        requests.push(request);
    }
    // A plan never crosses an app boundary implicitly. Each accessibility
    // action asks for the foreground target and its own scoped permission.
    if requests.iter().any(|r| r.app == Application::Desktop)
        && requests.len() > 1
        && !requests.iter().all(|r| {
            matches!(
                r.action,
                Action::UseControl | Action::InspectControl | Action::ShowControl
            )
        })
    {
        return Err("Request each application separately.".into());
    }
    Ok(requests)
}
fn label(step: &Request) -> String {
    match step.action {
        Action::WatchScreen => "Compare six snapshots locally over five seconds",
        Action::MapWindow => "Map named controls on one local capture of the selected window",
        Action::UseControl
        | Action::InspectControl
        | Action::ShowControl
        | Action::SwitchWindow => {
            return Selector::parse(step.text.as_deref().unwrap_or_default())
                .expect("validated selector")
                .describe()
        }
        Action::Windows => "Read the active and visible window titles once",
        Action::Screen => "Preview one snapshot of the primary display",
        Action::GuideExport => "Point to Export in the foreground window",
        Action::OpenBlender => "Open the installed Blender application",
        Action::Open => "Open Notepad",
        Action::Focus => "Bring Notepad to the foreground",
        Action::Observe => "Read visible text",
        Action::ScrollUp => "Scroll up",
        Action::ScrollDown => "Scroll down",
        Action::SaveCopy => "Save and verify a new local copy",
        Action::FileMenu => "Open the File menu",
        Action::GuideFile => "Point to the File menu without opening it",
        Action::Close => "Close Notepad only if already saved",
        Action::Append => return format!("Append {:?}", step.text.as_deref().unwrap_or_default()),
    }
    .into()
}
#[derive(Serialize)]
pub(crate) struct Preview {
    steps: Vec<String>,
    modes: Vec<&'static str>,
}

#[tauri::command]
pub(crate) fn desktop_plan(goal: String) -> Result<Preview, String> {
    let requests = parse(&goal)?;
    Ok(Preview {
        steps: requests.iter().map(label).collect(),
        modes: requests
            .iter()
            .map(|request| request.action.mode())
            .collect(),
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
    let cross_app = steps.iter().any(|step| step.app == Application::Desktop);
    let mut summary = Vec::new();
    let mut saved = None;
    let mut delivery_only = false;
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
        if report.delivery_only {
            delivery_only = true;
            if i + 1 < count {
                summary.push(format!("Skipped {} remaining steps.", count - i - 1));
            }
            break;
        }
    }
    Ok(Report {
        delivery_only,
        summary: if delivery_only {
            "I stopped after sending input. Check the app for its effect before continuing."
        } else if cross_app {
            "Desktop steps finished. Review each result in your local preview."
        } else {
            "Verified all Notepad steps."
        },
        text: Some(summary.join("\n")),
        path: saved,
        snapshot: None,
        markers: vec![],
    })
}

pub(super) async fn execute(window: WebviewWindow, steps: Vec<Request>) -> Result<Report, String> {
    if !matches!(window.label(), "main" | "companion") {
        return Err("Use the main or companion window to request desktop access.".into());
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
            let result: Result<Report, String> =
                Err("Desktop control requires Windows.".to_string());
            audit(
                &state,
                action,
                match &result {
                    Ok(report) if report.delivery_only => "delivered, effect unverified",
                    Ok(_) => "verified",
                    Err(_) => "not verified",
                },
            )
            .map_err(|_| "Desktop history unavailable. Inspect the application before retrying.")?;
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
    fn pointing_is_a_terminal_step_and_does_not_expand_the_menu() {
        let preview =
            desktop_plan("focus Notepad then read visible text then show file menu".into())
                .unwrap();
        assert_eq!(preview.modes, ["Assist", "Observe", "Guide"]);
        assert_eq!(
            parse("show file menu").unwrap()[0].action,
            Action::GuideFile
        );
        assert!(parse("show file menu then open file menu").is_err());
        assert!(parse("click it").is_err());
    }

    #[test]
    fn desktop_observation_and_blender_are_standalone_actions() {
        for (goal, expected) in [
            ("list windows", "Observe"),
            ("capture primary display", "Observe"),
            ("map visible controls", "Observe"),
            ("show export button", "Guide"),
            ("open blender", "Assist"),
        ] {
            assert_eq!(desktop_plan(goal.into()).unwrap().modes, [expected]);
            assert!(parse(&format!("open Notepad then {goal}")).is_err());
            assert!(parse(&format!("{goal} then read notepad")).is_err());
        }
        for bad in [
            "open blender --python bad.py",
            "list windows now",
            "capture screen forever",
            "click export",
        ] {
            assert!(parse(bad).is_err());
        }
    }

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
    fn literal_field_values_and_unverified_clicks_cannot_trigger_later_actions() {
        let goal = r#"control {"verb":"click","name":"Add"} then control {"verb":"type","name":"Search","value":"A then B"}"#;
        let preview = desktop_plan(goal.to_string()).unwrap();
        assert_eq!(preview.modes, ["Assist", "Assist"]);
        let op = Operation(Arc::default());
        let mut calls = 0;
        let report = sequence(parse(goal).unwrap(), &op, |_| {
            calls += 1;
            Ok(Report {
                summary: "Delivered",
                delivery_only: true,
                text: None,
                path: None,
                snapshot: None,
                markers: vec![],
            })
        })
        .unwrap();
        assert!(report.delivery_only);
        assert_eq!(calls, 1);
        assert!(report.text.unwrap().contains("Skipped 1"));
    }
    #[test]
    fn decline_interruption_or_failed_verification_blocks_following_steps() {
        // This fixture does not acquire the global operation slot or invoke Windows.
        for manual_stop in [true, false] {
            let op = Operation(Arc::default());
            let mut calls = 0;
            let result = sequence(
                parse("focus Notepad then save a copy").unwrap(),
                &op,
                |_| {
                    calls += 1;
                    if !manual_stop {
                        return Err("Permission declined".into());
                    }
                    op.0.stop.store(true, Ordering::Release);
                    Ok(Report {
                        summary: "Verified",
                        delivery_only: false,
                        text: None,
                        path: None,
                        snapshot: None,
                        markers: vec![],
                    })
                },
            );
            assert!(result.is_err());
            assert_eq!(calls, 1);
        }
    }
}
