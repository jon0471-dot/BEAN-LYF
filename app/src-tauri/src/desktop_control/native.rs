//! No global keystrokes, clipboard, shell or arbitrary window handles. Only the
//! system or installed Store Notepad may receive a targeted message.

mod editor;
mod indicator;
mod target;

use super::{Action, Operation, Report, Request};
use std::{
    fs,
    path::Path,
    process::Command,
    thread,
    time::{Duration, Instant},
};
use target::Target;
use windows::{
    core::{w, HSTRING},
    Win32::UI::{
        Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO},
        WindowsAndMessaging::*,
    },
};

impl Report {
    fn verified(summary: &'static str) -> Self {
        Self {
            summary,
            text: None,
            path: None,
        }
    }
}

fn last_input() -> Result<u32, String> {
    let mut input = LASTINPUTINFO {
        cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32,
        dwTime: 0,
    };
    if !unsafe { GetLastInputInfo(&mut input) }.as_bool() {
        return Err("Can't detect manual override.".into());
    }
    Ok(input.dwTime)
}

fn check_input(approved: u32, current: u32, until: Instant) -> Result<(), String> {
    if approved != current {
        return Err("Manual input detected. Desktop control stopped.".into());
    }
    if Instant::now() >= until {
        return Err("Desktop action timed out. Check Notepad before retrying.".into());
    }
    Ok(())
}

struct Session<'a> {
    input: u32,
    operation: &'a Operation,
    until: Instant,
}

impl Session<'_> {
    fn check(&self) -> Result<(), String> {
        self.operation.check()?;
        check_input(self.input, last_input()?, self.until)
    }

    fn wait(&self) -> Result<(), String> {
        thread::sleep(Duration::from_millis(30));
        self.check()
    }
}

/// Hold the original process handle across prompts to prevent PID reuse.
#[derive(Default)]
pub(super) struct Continuity(Option<Target>);
impl Continuity {
    fn bind(&mut self, next: Target) -> Result<&Target, String> {
        if let Some(old) = &self.0 {
            if old.hwnd != next.hwnd || old.pid != next.pid {
                return Err("The target Notepad window changed.".into());
            }
        }
        Ok(self.0.get_or_insert(next))
    }
}
pub(super) fn run(
    request: Request,
    operation: &Operation,
    data_dir: &Path,
    continuity: &mut Continuity,
) -> Result<Report, String> {
    // Consent comes from native Windows UI, never a boolean supplied by AI or the webview.
    let answer = unsafe {
        MessageBoxW(
            None,
            &HSTRING::from(request.prompt()),
            w!("BEAN LYF · Notepad permission"),
            MB_YESNOCANCEL | MB_ICONQUESTION | MB_DEFBUTTON2 | MB_SETFOREGROUND | MB_TOPMOST,
        )
    };
    if answer != IDYES {
        return Err("Permission declined. No desktop action taken.".into());
    }
    operation.check()?;
    let _indicator = indicator::Indicator::show(operation.0.clone())?;
    let session = Session {
        input: last_input()?,
        operation,
        until: Instant::now() + Duration::from_secs(8),
    };
    session.check()?;
    if request.action == Action::Open {
        return launch(&session, continuity);
    }

    let target = continuity.bind(Target::find()?.ok_or("Open one Notepad window first.")?)?;
    target.focus(&session)?;
    if request.action == Action::Focus {
        return Ok(Report::verified("Verified Notepad is in the foreground."));
    }
    let editor = editor::Editor::locate(target, &session)?;
    let guard = || target.check(&session);
    let report = match request.action {
        Action::FileMenu => {
            editor.file_menu(&session, &guard)?;
            Report::verified("Verified the Notepad File menu is expanded.")
        }
        Action::Observe => {
            let text = editor.visible_text(&guard)?;
            Report {
                text: Some(text),
                ..Report::verified("Read the visible Notepad text, limited to 2,048 characters.")
            }
        }
        Action::Append => {
            editor.append(request.text.as_deref().ok_or("Missing text.")?, &guard)?;
            Report::verified("Verified the appended text and the existing document.")
        }
        Action::ScrollUp | Action::ScrollDown => {
            editor.scroll(request.action == Action::ScrollDown, &guard)?;
            Report::verified("Verified that the first visible line moved.")
        }
        Action::SaveCopy => {
            let text = editor.document(&guard)?;
            guard()?;
            let path = save_copy(data_dir, &text)?;
            Report {
                path: Some(path),
                ..Report::verified("Saved a new text copy and verified its bytes.")
            }
        }
        Action::Close => {
            editor.ensure_clean(&guard)?;
            return target.close(&session);
        }
        Action::Open | Action::Focus => return Err("Unexpected Notepad operation.".into()),
    };
    guard()?;
    Ok(report)
}

fn launch(session: &Session<'_>, continuity: &mut Continuity) -> Result<Report, String> {
    if Target::find()?.is_some() {
        return Err("Notepad is already open. Choose Focus instead.".into());
    }
    let program = target::system_notepad()?;
    session.check()?;
    // Store Notepad may forward activation from the System32 launcher to a new PID.
    let mut child = Command::new(program)
        .spawn()
        .map_err(|_| "Couldn't launch Windows Notepad.")?;
    loop {
        session.check()?;
        if let Some(window) = Target::find()? {
            continuity.bind(window)?.focus(session)?;
            return Ok(Report::verified(
                "Verified a new Notepad window is in the foreground.",
            ));
        }
        if child
            .try_wait()
            .map_err(|_| "Couldn't verify Notepad startup.")?
            .is_some_and(|exit| !exit.success())
        {
            return Err("The Notepad launcher failed.".into());
        }
        session.wait()?;
    }
}

fn save_copy(data_dir: &Path, text: &str) -> Result<String, String> {
    crate::recovery::checked_directory(data_dir)?;
    let name = format!("Notepad-{}.txt", uuid::Uuid::new_v4());
    let path = crate::write_backup_file(data_dir, &name, text.as_bytes())?;
    if fs::read(&path).map_err(|_| "Couldn't verify the Notepad copy.")? != text.as_bytes() {
        return Err("The saved copy did not match the document.".into());
    }
    Ok(path.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn manual_input_or_timeout_ends_an_approved_session() {
        let future = Instant::now() + Duration::from_secs(8);
        assert!(check_input(123, 123, future).is_ok());
        assert!(check_input(123, 124, future).is_err());
        assert!(check_input(u32::MAX, 0, future).is_err());
        assert!(check_input(123, 123, Instant::now()).is_err());
    }

    #[test]
    fn export_never_reuses_or_overwrites_a_previous_file() {
        let dir = tempfile::tempdir().unwrap();
        let first = save_copy(dir.path(), "Original 🐾").unwrap();
        let second = save_copy(dir.path(), "Updated").unwrap();
        assert_ne!(first, second);
        assert_eq!(fs::read_to_string(first).unwrap(), "Original 🐾");
        assert_eq!(fs::read_to_string(second).unwrap(), "Updated");
        assert!(save_copy(&dir.path().join("missing"), "anything").is_err());
    }
}
