//! Launch only a standard machine-wide installation. Never use PATH, user
//! registry entries, downloaded files or arguments supplied by the caller.
use super::{target, Report, Session};
use crate::recovery::checked_directory;
use std::{
    ffi::OsString,
    fs,
    os::windows::{ffi::OsStringExt, fs::MetadataExt, io::AsRawHandle},
    path::{Path, PathBuf},
    process::Command,
};
use windows::{
    core::{BOOL, PWSTR},
    Win32::{
        Foundation::{HANDLE, HWND, LPARAM},
        System::{
            Com::CoTaskMemFree,
            Threading::{QueryFullProcessImageNameW, PROCESS_NAME_WIN32},
        },
        UI::{
            Shell::{FOLDERID_ProgramFiles, SHGetKnownFolderPath, KF_FLAG_DEFAULT_PATH},
            WindowsAndMessaging::{EnumWindows, IsWindowVisible},
        },
    },
};

const UNAVAILABLE: &str =
    "I need one standard Blender installation in Program Files / Blender Foundation.";
const CHECK: &str = "I couldn't verify Blender startup. Please check before retrying.";

fn program_files() -> Result<PathBuf, String> {
    let location =
        unsafe { SHGetKnownFolderPath(&FOLDERID_ProgramFiles, KF_FLAG_DEFAULT_PATH, None) }
            .map_err(|_| UNAVAILABLE)?;
    let path = PathBuf::from(unsafe { OsString::from_wide(location.as_wide()) });
    unsafe { CoTaskMemFree(Some(location.0.cast())) };
    Ok(path)
}

fn valid_version(name: &str) -> bool {
    let Some((major, minor)) = name
        .strip_prefix("Blender ")
        .and_then(|s| s.split_once('.'))
    else {
        return false;
    };
    [major, minor]
        .iter()
        .all(|s| (1..=2).contains(&s.len()) && s.bytes().all(|c| c.is_ascii_digit()))
}

fn installation(root: &Path) -> Result<PathBuf, String> {
    let directory = root.join("Blender Foundation");
    checked_directory(&directory).map_err(|_| UNAVAILABLE)?;
    let mut found = None;
    for entry in fs::read_dir(directory).map_err(|_| UNAVAILABLE)? {
        let entry = entry.map_err(|_| UNAVAILABLE)?;
        if !valid_version(&entry.file_name().to_string_lossy()) {
            continue;
        }
        checked_directory(&entry.path()).map_err(|_| UNAVAILABLE)?;
        let path = entry.path().join("blender.exe");
        let Ok(metadata) = fs::symlink_metadata(&path) else {
            continue;
        };
        if !metadata.is_file()
            || metadata.file_attributes() & 0x400 != 0
            || found.replace(path).is_some()
        {
            return Err(UNAVAILABLE.into());
        }
    }
    found.ok_or_else(|| UNAVAILABLE.into())
}

pub(super) fn launch(session: &Session<'_>) -> Result<Report, String> {
    let path = installation(&program_files()?)?;
    session.check()?;
    let mut process = Command::new(&path)
        .arg("--disable-autoexec")
        .current_dir(path.parent().ok_or(UNAVAILABLE)?)
        .spawn()
        .map_err(|_| "Couldn't start Blender.")?;
    let mut buf = [0u16; 1024];
    let mut count = buf.len() as u32;
    unsafe {
        QueryFullProcessImageNameW(
            HANDLE(process.as_raw_handle()),
            PROCESS_NAME_WIN32,
            PWSTR(buf.as_mut_ptr()),
            &mut count,
        )
    }
    .map_err(|_| CHECK)?;
    if !OsString::from_wide(&buf[..count as usize]).eq_ignore_ascii_case(path.as_os_str()) {
        return Err(CHECK.into());
    }
    unsafe extern "system" fn find(hwnd: HWND, data: LPARAM) -> BOOL {
        let (pid, visible) = unsafe { &mut *(data.0 as *mut (u32, bool)) };
        if target::owner(hwnd) == *pid && unsafe { IsWindowVisible(hwnd) }.as_bool() {
            *visible = true;
        }
        BOOL(1)
    }
    loop {
        session.check()?;
        let mut status = (process.id(), false);
        unsafe {
            EnumWindows(
                Some(find),
                LPARAM((&mut status as *mut (u32, bool)) as isize),
            )
        }
        .map_err(|_| CHECK)?;
        if process.try_wait().map_err(|_| CHECK)?.is_some() {
            return Err(CHECK.into());
        }
        session.check()?;
        if status.1 {
            return Ok(Report::verified(
                "I verified a visible window in the Blender process I launched.",
            ));
        }
        session.wait()?;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_arbitrary_or_ambiguous_installations_without_launching() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().join("Blender Foundation");
        let fixture = |version| {
            let dir = root.join(version);
            fs::create_dir_all(&dir).unwrap();
            let path = dir.join("blender.exe");
            fs::write(&path, b"test data").unwrap();
            path
        };
        fixture("Blender 4.5 extra");
        assert!(installation(temp.path()).is_err());
        let only = fixture("Blender 4.5");
        assert_eq!(installation(temp.path()).unwrap(), only);
        fixture("Blender 5.0");
        assert!(installation(temp.path()).is_err());
    }
}
