//! Opt-in, per-user Windows login startup for this installation only.
//! Never accept executable names or command-line text from a webview.
use std::{io::ErrorKind, path::Path};
use winreg::{
    enums::{HKEY_CURRENT_USER, KEY_QUERY_VALUE, KEY_SET_VALUE},
    RegKey,
};

const KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const NAME: &str = "BEAN LYF";
pub(super) const FLAG: &str = "--bean-pet";

fn launch_command(executable: &Path) -> Result<String, String> {
    let path = executable
        .to_str()
        .ok_or("Windows cannot read this installation path.")?;
    let command = format!(r#""{path}" {FLAG}"#);
    if !executable.is_absolute()
        || path.contains(['"', '\0'])
        || command.encode_utf16().count() > 260
    {
        return Err("Install BEAN LYF in a shorter local path to start with Windows.".into());
    }
    Ok(command)
}

fn current() -> Result<String, String> {
    launch_command(&std::env::current_exe().map_err(|e| e.to_string())?)
}

fn owned(entry: Option<&str>, current: &str) -> Result<bool, String> {
    match entry {
        None => Ok(false),
        Some(value) if value == current => Ok(true),
        _ => Err("A different installation owns the BEAN LYF startup entry.".into()),
    }
}

fn read_entry(key: &RegKey, command: &str) -> Result<bool, String> {
    match key.get_value::<String, _>(NAME) {
        Ok(value) => owned(Some(&value), command),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(false),
        Err(error) => Err(error.to_string()),
    }
}

pub(super) fn enabled() -> Result<bool, String> {
    let command = current()?;
    match RegKey::predef(HKEY_CURRENT_USER).open_subkey_with_flags(KEY, KEY_QUERY_VALUE) {
        Ok(key) => read_entry(&key, &command),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(false),
        Err(error) => Err(error.to_string()),
    }
}

pub(super) fn set(enable: bool) -> Result<(), String> {
    let command = current()?;
    if enabled()? == enable {
        return Ok(());
    }
    let (key, _) = RegKey::predef(HKEY_CURRENT_USER)
        .create_subkey_with_flags(KEY, KEY_QUERY_VALUE | KEY_SET_VALUE)
        .map_err(|e| e.to_string())?;
    if read_entry(&key, &command)? == enable {
        return Ok(());
    }
    if enable {
        key.set_value(NAME, &command)
    } else {
        key.delete_value(NAME)
    }
    .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quotes_paths_and_never_replaces_someone_elses_entry() {
        let command = launch_command(Path::new(r"C:\Program Files\BEAN LYF\bean.exe")).unwrap();
        assert_eq!(
            command,
            r#""C:\Program Files\BEAN LYF\bean.exe" --bean-pet"#
        );
        assert!(owned(Some(&command), &command).unwrap());
        assert!(!owned(None, &command).unwrap());
        assert!(owned(Some("another.exe"), &command).is_err());
        assert!(launch_command(Path::new(r#"C:\a".exe"#)).is_err());
        assert!(launch_command(Path::new("relative.exe")).is_err());
        assert!(launch_command(Path::new(&format!(r"C:\{}.exe", "a".repeat(260)))).is_err());
    }
}
