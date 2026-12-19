use super::{Report, Session};
use std::{
    ffi::OsString,
    os::windows::ffi::OsStringExt,
    path::{Path, PathBuf},
};
use windows::{
    core::{BOOL, PWSTR},
    Win32::{
        Foundation::{CloseHandle, ERROR_SUCCESS, HANDLE, HWND, LPARAM, WPARAM},
        Storage::Packaging::Appx::GetPackageFamilyName,
        System::{SystemInformation::GetSystemDirectoryW, Threading::*},
        UI::{Input::KeyboardAndMouse::IsWindowEnabled, WindowsAndMessaging::*},
    },
};

pub(super) fn system_notepad() -> Result<PathBuf, String> {
    let mut buffer = [0u16; 512];
    let count = unsafe { GetSystemDirectoryW(Some(&mut buffer)) } as usize;
    if count == 0 || count >= buffer.len() {
        return Err("Can't resolve the Windows system directory.".into());
    }
    Ok(PathBuf::from(OsString::from_wide(&buffer[..count])).join("notepad.exe"))
}

pub(super) fn class(hwnd: HWND) -> String {
    let mut buffer = [0u16; 128];
    let count = unsafe { GetClassNameW(hwnd, &mut buffer) };
    String::from_utf16_lossy(&buffer[..count as usize])
}

pub(super) fn owner(hwnd: HWND) -> u32 {
    let mut pid = 0;
    unsafe { GetWindowThreadProcessId(hwnd, Some(&mut pid)) };
    pid
}

struct Process(HANDLE);

impl Drop for Process {
    fn drop(&mut self) {
        unsafe {
            let _ = CloseHandle(self.0);
        }
    }
}

fn approved_image(process: HANDLE, system: &Path) -> bool {
    let mut image = [0u16; 1024];
    let mut size = image.len() as u32;
    if unsafe {
        QueryFullProcessImageNameW(
            process,
            PROCESS_NAME_WIN32,
            PWSTR(image.as_mut_ptr()),
            &mut size,
        )
    }
    .is_err()
    {
        return false;
    }
    let image = PathBuf::from(OsString::from_wide(&image[..size as usize]));
    if image.as_os_str().eq_ignore_ascii_case(system.as_os_str()) {
        return true;
    }
    let mut family = [0u16; 128];
    let mut size = family.len() as u32;
    let result =
        unsafe { GetPackageFamilyName(process, &mut size, Some(PWSTR(family.as_mut_ptr()))) };
    result == ERROR_SUCCESS
        && size > 1
        && String::from_utf16_lossy(&family[..size as usize - 1])
            == "Microsoft.WindowsNotepad_8wekyb3d8bbwe"
        && image
            .file_name()
            .is_some_and(|name| name.eq_ignore_ascii_case("notepad.exe"))
}

pub(super) struct Target {
    pub(super) hwnd: HWND,
    pub(super) pid: u32,
    // Hold the checked process object for the entire operation to prevent PID reuse.
    _process: Process,
}

impl Target {
    pub(super) fn find() -> Result<Option<Self>, String> {
        unsafe extern "system" fn collect(hwnd: HWND, param: LPARAM) -> BOOL {
            // EnumWindows invokes synchronously and does not retain this pointer.
            let windows = unsafe { &mut *(param.0 as *mut Vec<HWND>) };
            if windows.len() < 2
                && unsafe { IsWindowVisible(hwnd) }.as_bool()
                && class(hwnd) == "Notepad"
            {
                windows.push(hwnd);
            }
            BOOL(1)
        }
        let mut windows: Vec<HWND> = Vec::with_capacity(2);
        unsafe {
            EnumWindows(
                Some(collect),
                LPARAM((&mut windows as *mut Vec<HWND>) as isize),
            )
        }
        .map_err(|_| "Couldn't identify the Notepad window.")?;
        let hwnd = match windows.as_slice() {
            [] => return Ok(None),
            [hwnd] => *hwnd,
            _ => {
                return Err("Multiple Notepad windows. Keep only the intended window open.".into())
            }
        };
        let pid = owner(hwnd);
        let process = Process(
            unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) }
                .map_err(|_| "Couldn't verify the Notepad process.")?,
        );
        if !approved_image(process.0, &system_notepad()?) {
            return Err("This window isn't a supported Windows Notepad installation.".into());
        }
        Ok(Some(Self {
            hwnd,
            pid,
            _process: process,
        }))
    }

    fn identity(&self) -> Result<(), String> {
        if owner(self.hwnd) != self.pid
            || class(self.hwnd) != "Notepad"
            || !unsafe { IsWindowVisible(self.hwnd) }.as_bool()
        {
            return Err("The Notepad target changed.".into());
        }
        let popup = unsafe { GetLastActivePopup(self.hwnd) };
        if !unsafe { IsWindowEnabled(self.hwnd) }.as_bool()
            || (popup != self.hwnd && unsafe { IsWindowVisible(popup) }.as_bool())
        {
            return Err("Notepad has a dialog open. Resolve it manually.".into());
        }
        Ok(())
    }

    pub(super) fn check(&self, session: &Session<'_>) -> Result<(), String> {
        session.check()?;
        self.identity()?;
        if unsafe { GetForegroundWindow() } != self.hwnd {
            return Err("Focus changed. Stopped desktop control.".into());
        }
        Ok(())
    }

    pub(super) fn focus(&self, session: &Session<'_>) -> Result<(), String> {
        session.check()?;
        self.identity()?;
        if unsafe { IsIconic(self.hwnd) }.as_bool() {
            let _ = unsafe { ShowWindowAsync(self.hwnd, SW_RESTORE) };
        }
        if unsafe { GetForegroundWindow() } != self.hwnd
            && !unsafe { SetForegroundWindow(self.hwnd) }.as_bool()
        {
            return Err("Windows declined focus. Activate Notepad and try again.".into());
        }
        self.check(session)
    }

    pub(super) fn close(&self, session: &Session<'_>) -> Result<Report, String> {
        self.check(session)?;
        // Never kill a process, dismiss a dialog, or send a second close.
        unsafe { PostMessageW(Some(self.hwnd), WM_CLOSE, WPARAM(0), LPARAM(0)) }
            .map_err(|_| "Notepad rejected the close request.")?;
        loop {
            session.wait()?;
            if !unsafe { IsWindow(Some(self.hwnd)) }.as_bool() {
                return Ok(Report::verified("Verified the Notepad window closed."));
            }
            self.identity()?;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_approved_windows_notepad_can_receive_actions() {
        let path = system_notepad().unwrap();
        assert!(path.is_absolute());
        assert_eq!(path.file_name().unwrap(), "notepad.exe");
        assert!(!approved_image(unsafe { GetCurrentProcess() }, &path));
    }
}
