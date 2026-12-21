//! Opt-in, per-user Windows login startup for this installation only.
//! Never accept executable names or command-line text from a webview.
use bean_models::Registry;
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    ffi::OsString,
    io::ErrorKind,
    path::{Path, PathBuf},
};
use winreg::{
    enums::{HKEY_CURRENT_USER, KEY_QUERY_VALUE, KEY_SET_VALUE, REG_BINARY},
    types::ToRegValue,
    RegKey, RegValue,
};

const NAME: &str = "BEAN LYF";
pub(super) const FLAG: &str = "--bean-pet";

fn exact_request(args: impl Iterator<Item = OsString>) -> bool {
    args.eq([OsString::from(FLAG)])
}

pub(super) fn requested() -> bool {
    let args = std::env::args_os().skip(1);
    // The WebView2 test passes the real flag after the test harness arguments.
    #[cfg(test)]
    let args = args.skip_while(|a| a != "--").skip(1);
    exact_request(args)
}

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

struct Entry {
    run: String,
    settings: String,
    command: String,
}

impl Entry {
    fn current() -> Result<Self, String> {
        #[cfg(not(test))]
        let (run, settings) = (
            r"Software\Microsoft\Windows\CurrentVersion\Run".to_owned(),
            r"Software\BEAN LYF\SignIn".to_owned(),
        );
        // Test binaries have no access path to the user's real Run entry.
        #[cfg(test)]
        let (run, settings) = {
            static ID: std::sync::OnceLock<uuid::Uuid> = std::sync::OnceLock::new();
            let id = ID.get_or_init(uuid::Uuid::new_v4);
            (
                format!(r"Software\BEAN-LYF-test-{id}-run"),
                format!(r"Software\BEAN-LYF-test-{id}-paths"),
            )
        };
        Ok(Self {
            run,
            settings,
            command: launch_command(&std::env::current_exe().map_err(|e| e.to_string())?)?,
        })
    }

    fn read_entry(&self, key: &RegKey) -> Result<bool, String> {
        match key.get_raw_value(NAME) {
            Ok(value) if value == self.command.to_reg_value() => Ok(true),
            Ok(_) => Err("A different installation owns the BEAN LYF startup entry.".into()),
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(false),
            Err(error) => Err(error.to_string()),
        }
    }

    fn enabled(&self) -> Result<bool, String> {
        match RegKey::predef(HKEY_CURRENT_USER).open_subkey_with_flags(&self.run, KEY_QUERY_VALUE) {
            Ok(key) => self.read_entry(&key),
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(false),
            Err(error) => Err(error.to_string()),
        }
    }

    // The launcher supplies local file locations in process-scoped variables.
    // Windows sign-in does not inherit them. Keep hints separate from the Run
    // command, credentials, the app database and exported pet backups.
    fn paths_name(&self) -> String {
        format!("paths-{:x}", Sha256::digest(self.command.as_bytes()))
    }

    fn saved_paths(&self) -> Option<BTreeMap<String, PathBuf>> {
        if !self.enabled().ok()? {
            return None;
        }
        let key = RegKey::predef(HKEY_CURRENT_USER)
            .open_subkey_with_flags(&self.settings, KEY_QUERY_VALUE)
            .ok()?;
        let data = key.get_raw_value(self.paths_name()).ok()?;
        if data.vtype != REG_BINARY || data.bytes.len() > 64 * 1024 {
            return None;
        }
        serde_json::from_slice(&data.bytes).ok()
    }

    fn clear_paths(&self) -> Result<(), String> {
        match RegKey::predef(HKEY_CURRENT_USER)
            .open_subkey_with_flags(&self.settings, KEY_SET_VALUE)
            .and_then(|key| key.delete_value(self.paths_name()))
        {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
            Err(error) => Err(error.to_string()),
        }
    }

    fn save_paths(&self, registry: &Registry) -> Result<(), String> {
        let paths = registry.startup_paths();
        if paths.is_empty() {
            return self.clear_paths();
        }
        let bytes = serde_json::to_vec(&paths).map_err(|e| e.to_string())?;
        if bytes.len() > 64 * 1024 {
            return Err("The local model paths are too long to save for sign-in.".into());
        }
        let (key, _) = RegKey::predef(HKEY_CURRENT_USER)
            .create_subkey_with_flags(&self.settings, KEY_SET_VALUE)
            .map_err(|e| e.to_string())?;
        key.set_raw_value(
            self.paths_name(),
            &RegValue {
                vtype: REG_BINARY,
                bytes: bytes.into(),
            },
        )
        .map_err(|e| e.to_string())
    }

    fn set(&self, enable: bool, registry: &Registry) -> Result<(), String> {
        if self.enabled()? == enable {
            return if enable { Ok(()) } else { self.clear_paths() };
        }
        let (key, _) = RegKey::predef(HKEY_CURRENT_USER)
            .create_subkey_with_flags(&self.run, KEY_QUERY_VALUE | KEY_SET_VALUE)
            .map_err(|e| e.to_string())?;
        if !enable {
            if self.read_entry(&key)? {
                key.delete_value(NAME).map_err(|e| e.to_string())?;
            }
            return self.clear_paths();
        }
        self.save_paths(registry)?;
        let result = self.read_entry(&key).and_then(|already_enabled| {
            if already_enabled {
                return Ok(());
            }
            key.set_value(NAME, &self.command)
                .map_err(|e| e.to_string())
        });
        if result.is_err() {
            self.clear_paths()?;
        }
        result
    }
}

pub(super) fn enabled() -> Result<bool, String> {
    Entry::current()?.enabled()
}

pub(super) fn set(enable: bool, registry: &Registry) -> Result<(), String> {
    Entry::current()?.set(enable, registry)
}

pub(crate) fn model_registry(ai_dir: &Path) -> Registry {
    if requested() {
        if let Some(paths) = Entry::current().ok().and_then(|entry| entry.saved_paths()) {
            return Registry::discover_with_paths(ai_dir, &paths);
        }
    }
    Registry::discover(ai_dir)
}

#[cfg(test)]
mod tests;
