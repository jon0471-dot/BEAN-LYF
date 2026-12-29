//! No global keystrokes, clipboard, shell or arbitrary window handles. Only the
//! system or installed Store Notepad may receive a targeted message.

mod blender;
mod editor;
mod indicator;
mod observation;
mod target;

use super::{Action, Operation, Report, Request};
use std::{
    fs,
    path::Path,
    process::Command,
    sync::{atomic::Ordering, mpsc},
    thread,
    time::{Duration, Instant},
};
use target::Target;
use windows::{
    core::{w, BOOL, HSTRING},
    Win32::{
        Foundation::{HWND, LPARAM, WPARAM},
        System::Threading::GetCurrentThreadId,
        UI::{
            Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO},
            WindowsAndMessaging::*,
        },
    },
};

impl Report {
    fn verified(summary: &'static str) -> Self {
        Self {
            summary,
            text: None,
            path: None,
            snapshot: None,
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
        return Err("Desktop action timed out. Check the application before retrying.".into());
    }
    Ok(())
}

struct Session<'a> {
    input: u32,
    operation: &'a Operation,
    permission_epoch: usize,
    until: Instant,
}

impl Session<'_> {
    fn check(&self) -> Result<(), String> {
        self.operation.check()?;
        if self.operation.0.pause_epoch.load(Ordering::Acquire) != self.permission_epoch {
            // Never replay a possibly delivered action after pausing. At permission
            // boundaries the worker can safely wait and ask for renewed consent.
            return Err(
                "Interrupted during an approved action. Check the application before retrying."
                    .into(),
            );
        }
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

// Only this worker's modal permission dialog can be withdrawn. Never close
// another application's window or synthesize a positive response.
unsafe extern "system" fn dismiss_prompt(hwnd: HWND, _: LPARAM) -> BOOL {
    if target::class(hwnd) == "#32770" {
        let _ = unsafe { PostMessageW(Some(hwnd), WM_CLOSE, WPARAM(0), LPARAM(0)) };
    }
    BOOL(1)
}

fn approve(request: &Request, operation: &Operation) -> Result<usize, String> {
    let worker = unsafe { GetCurrentThreadId() };
    let message = HSTRING::from(request.prompt());
    loop {
        let epoch = operation.permission_epoch()?;
        let (done, pending) = mpsc::channel::<()>();
        let answer = thread::scope(|scope| {
            scope.spawn(move || {
                while let Err(mpsc::RecvTimeoutError::Timeout) =
                    pending.recv_timeout(Duration::from_millis(30))
                {
                    if operation.0.stop.load(Ordering::Acquire)
                        || operation.0.pause_epoch.load(Ordering::Acquire) != epoch
                    {
                        let _ =
                            unsafe { EnumThreadWindows(worker, Some(dismiss_prompt), LPARAM(0)) };
                    }
                }
            });
            let answer = unsafe {
                MessageBoxW(
                    None,
                    &message,
                    w!("BEAN LYF · Desktop permission"),
                    MB_YESNOCANCEL
                        | MB_ICONQUESTION
                        | MB_DEFBUTTON2
                        | MB_SETFOREGROUND
                        | MB_TOPMOST,
                )
            };
            let _ = done.send(());
            answer
        });
        operation.check()?;
        if answer == IDCANCEL && operation.0.pause_epoch.load(Ordering::Acquire) != epoch {
            // A resumed operation must request fresh permission for this step.
            continue;
        }
        if answer != IDYES {
            return Err("Permission declined. No desktop action taken.".into());
        }
        return Ok(epoch);
    }
}

pub(super) fn run(
    request: Request,
    operation: &Operation,
    data_dir: &Path,
    continuity: &mut Continuity,
) -> Result<Report, String> {
    // Consent comes from native Windows UI, never a boolean supplied by AI or the webview.
    let permission_epoch = approve(&request, operation)?;
    operation.check()?;
    let _indicator = indicator::Indicator::show(operation.0.stop.clone(), request.action)?;
    if request.action == Action::GuideExport {
        // Only this preparation period permits input so the user can pick the
        // intended foreground app. No observation takes place until it ends.
        let start = Instant::now();
        while start.elapsed() < Duration::from_secs(3) {
            operation.check()?;
            thread::sleep(Duration::from_millis(30));
        }
    }
    let session = Session {
        input: last_input()?,
        operation,
        permission_epoch,
        until: Instant::now() + Duration::from_secs(8),
    };
    session.check()?;
    match request.action {
        Action::Windows => return observation::windows(&session),
        Action::Screen => return observation::screen(&session),
        Action::GuideExport => return editor::guide_export(&session),
        Action::OpenBlender => return blender::launch(&session),
        Action::Open => return launch(&session, continuity),
        _ => {}
    }

    let target = continuity.bind(Target::find()?.ok_or("Open one Notepad window first.")?)?;
    target.focus(&session)?;
    if request.action == Action::Focus {
        return Ok(Report::verified("Verified Notepad is in the foreground."));
    }
    let editor = editor::Editor::locate(target, &session)?;
    let guard = || target.check(&session);
    let report = match request.action {
        Action::GuideFile => {
            let bounds = editor.file_menu_bounds(&guard)?;
            let _guide = indicator::Guide::show(bounds, "File menu")?;
            let until = Instant::now() + Duration::from_secs(3);
            while Instant::now() < until {
                guard()?;
                session.wait()?;
            }
            if editor.file_menu_bounds(&guard)? != bounds {
                return Err("The File menu moved. Request a new guide.".into());
            }
            Report::verified(
                "I pointed to Notepad’s File menu. Say “click it” to request opening it.",
            )
        }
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
        _ => return Err("Unexpected Notepad operation.".into()),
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
