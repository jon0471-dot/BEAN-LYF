//! Restore a local SQLite snapshot to a new directory only. Neither the live
//! database nor the selected backup is ever opened for writing during recovery.

use crate::{publish_pending_backup, AppState, RemoveFileOnDrop};
use rusqlite::{Connection, OpenFlags};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File, Metadata, OpenOptions},
    io::{self, Read, Seek},
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
};
use tauri::{State, WebviewWindow};
use uuid::Uuid;

const BAD_FILE: &str = "Select a regular BEAN LYF database snapshot from local backups.";
const BAD_FOLDER: &str =
    "The application and backup folders must be local directories without links.";
const BAD_DB: &str = "Backup failed SQLite integrity, foreign key or schema checks.";

fn linked(metadata: &Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        // All reparse points, including directory junctions.
        metadata.file_attributes() & 0x400 != 0
    }
    #[cfg(not(windows))]
    metadata.is_symlink()
}

pub(super) fn checked_directory(dir: &Path) -> Result<(), String> {
    // Reject network and device namespaces before the first filesystem query.
    #[cfg(windows)]
    {
        use std::path::{Component, Prefix};
        if !matches!(dir.components().next(), Some(Component::Prefix(prefix))
            if matches!(prefix.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_)))
        {
            return Err(BAD_FOLDER.into());
        }
    }
    if !dir.is_absolute()
        || dir
            .components()
            .any(|c| c == std::path::Component::ParentDir)
    {
        return Err(BAD_FOLDER.into());
    }
    // Check from the volume root down. Looking up a child under an unchecked
    // junction could otherwise follow the junction before rejecting the path.
    for component in dir.ancestors().collect::<Vec<_>>().into_iter().rev() {
        let metadata = fs::symlink_metadata(component).map_err(|_| BAD_FOLDER)?;
        if !metadata.is_dir() || linked(&metadata) {
            return Err(BAD_FOLDER.into());
        }
    }
    Ok(())
}

pub(super) fn backup_directory(data: &Path) -> Result<PathBuf, String> {
    checked_directory(data)?;
    let dir = data.join("backups");
    match fs::create_dir(&dir) {
        Ok(()) => {}
        Err(err) if err.kind() == io::ErrorKind::AlreadyExists => {}
        Err(_) => return Err(BAD_FOLDER.into()),
    }
    checked_directory(&dir)?;
    Ok(dir)
}

// Both the previous chrono implementation and current time formatter produce
// YYYYMMDD-HHMMSS-nnnnnnnnn-UUID. Never accept a path, alternate stream or URI.
fn valid_name(filename: &str) -> bool {
    let Some(stem) = filename
        .strip_prefix("bean-lyf-database-")
        .and_then(|s| s.strip_suffix(".sqlite3"))
    else {
        return false;
    };
    let mut parts = stem.splitn(4, '-');
    for length in [8, 6, 9] {
        if !parts
            .next()
            .is_some_and(|part| part.len() == length && part.bytes().all(|c| c.is_ascii_digit()))
        {
            return false;
        }
    }
    parts
        .next()
        .is_some_and(|id| Uuid::parse_str(id).is_ok_and(|parsed| parsed.to_string() == id))
}

fn snapshots(dir: &Path) -> Result<Vec<String>, String> {
    checked_directory(dir)?;
    let mut names = Vec::new();
    for entry in fs::read_dir(dir).map_err(|_| BAD_FOLDER)? {
        let entry = entry.map_err(|_| BAD_FOLDER)?;
        let Ok(name) = entry.file_name().into_string() else {
            continue;
        };
        if valid_name(&name)
            && fs::symlink_metadata(entry.path()).is_ok_and(|m| m.is_file() && !linked(&m))
        {
            names.push(name);
        }
    }
    names.sort_unstable_by(|a, b| b.cmp(a));
    Ok(names)
}

fn open_snapshot(dir: &Path, filename: &str) -> Result<File, String> {
    if !valid_name(filename) {
        return Err(BAD_FILE.into());
    }
    checked_directory(dir)?;
    let path = dir.join(filename);
    let metadata = fs::symlink_metadata(&path).map_err(|_| BAD_FILE)?;
    if !metadata.is_file() || linked(&metadata) {
        return Err(BAD_FILE.into());
    }
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        // FILE_FLAG_OPEN_REPARSE_POINT and FILE_SHARE_READ.
        options.custom_flags(0x0020_0000).share_mode(1);
    }
    let file = options.open(&path).map_err(|_| BAD_FILE)?;
    let opened = file.metadata().map_err(|_| BAD_FILE)?;
    if !opened.is_file() || linked(&opened) || opened.len() == 0 {
        return Err(BAD_FILE.into());
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if (opened.dev(), opened.ino()) != (metadata.dev(), metadata.ino()) {
            return Err(BAD_FILE.into());
        }
    }
    Ok(file)
}

// Compare each generation of BEAN tables against the running app's own column
// contracts. This permits older snapshots without modifying or upgrading them.
type Schema = Vec<(u32, String, Vec<String>)>;

fn schema(live: &Connection) -> rusqlite::Result<Schema> {
    let mut result = Vec::new();
    for (version, table) in [
        (1, "companions"),
        (1, "activity"),
        (1, "settings"),
        (2, "companion_state"),
        (3, "artwork_reviews"),
        (3, "companion_portraits"),
        (3, "portrait_history"),
        (4, "creator_characters"),
        (4, "creator_character_versions"),
        (4, "creator_assets"),
        (4, "creator_briefs"),
        (4, "creator_asset_consents"),
        (4, "creator_character_references"),
        (4, "creator_asset_sources"),
        (4, "companion_life"),
        (4, "collection_adoptions"),
        // Additive Pet Studio tables. Pre-Studio v4 profiles lack them.
        (u32::MAX, "pet_profiles"),
        (u32::MAX, "pet_turns"),
        (u32::MAX, "pet_art_cleanup"),
    ] {
        let columns = live
            .prepare("SELECT name FROM pragma_table_info(?1)")?
            .query_map([table], |row| row.get(0))?
            .collect::<rusqlite::Result<Vec<String>>>()?;
        if columns.is_empty() {
            return Err(rusqlite::Error::InvalidQuery);
        }
        result.push((version, table.into(), columns));
    }
    Ok(result)
}

fn verify_snapshot(pending: &Path, expected: &Schema) -> rusqlite::Result<()> {
    let db = Connection::open_with_flags(
        pending,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NOFOLLOW,
    )?;
    db.execute_batch("PRAGMA trusted_schema = OFF; PRAGMA query_only = ON;")?;
    let version: u32 = db.query_row("PRAGMA user_version", [], |row| row.get(0))?;
    let integrity: String = db.query_row("PRAGMA integrity_check", [], |row| row.get(0))?;
    if !(1..=4).contains(&version)
        || integrity != "ok"
        || db.prepare("PRAGMA foreign_key_check")?.exists([])?
    {
        return Err(rusqlite::Error::InvalidQuery);
    }
    let mut ordinary_table = db.prepare(
        "SELECT 1 FROM pragma_table_list WHERE schema='main' AND name=?1 AND type='table'",
    )?;
    let mut columns = db.prepare("SELECT name FROM pragma_table_info(?1)")?;
    let mut present = db.prepare("SELECT 1 FROM main.sqlite_schema WHERE name=?1")?;
    for (introduced, table, required) in expected {
        if *introduced > version && !present.exists([table])? {
            continue;
        }
        let names = columns
            .query_map([table], |row| row.get(0))?
            .collect::<rusqlite::Result<Vec<String>>>()?;
        if !ordinary_table.exists([table])? || required.iter().any(|key| !names.contains(key)) {
            return Err(rusqlite::Error::InvalidQuery);
        }
    }
    Ok(())
}

fn digest(file: &mut File, length: u64) -> Result<[u8; 32], String> {
    file.rewind().map_err(|_| BAD_FILE)?;
    let mut sha = Sha256::new();
    let count =
        io::copy(&mut file.take(length.saturating_add(1)), &mut sha).map_err(|_| BAD_FILE)?;
    if count != length {
        return Err(BAD_FILE.into());
    }
    Ok(sha.finalize().into())
}

fn publish_copy(dir: &Path, source: &mut File, expected: &Schema) -> Result<(), String> {
    checked_directory(dir)?;
    let pending = dir.join(format!(".{}.pending", Uuid::new_v4()));
    let mut out = OpenOptions::new()
        .create_new(true)
        .read(true)
        .write(true)
        .open(&pending)
        .map_err(|_| "Can't stage a new recovery file.")?;
    let _cleanup = RemoveFileOnDrop::new(pending.clone());
    let length = source.metadata().map_err(|_| BAD_FILE)?.len();
    io::copy(
        &mut source.by_ref().take(length.saturating_add(1)),
        &mut out,
    )
    .and_then(|_| out.sync_all())
    .map_err(|_| "Can't write the recovery copy.")?;
    if digest(&mut out, length)? != digest(source, length)? {
        return Err("The recovery copy differs from the backup.".into());
    }
    drop(out);
    verify_snapshot(&pending, expected).map_err(|_| BAD_DB)?;
    publish_pending_backup(&pending, &dir.join("bean-lyf.sqlite3"))
}

fn restore(data: &Path, filename: &str, expected: &Schema) -> Result<PathBuf, String> {
    let mut source = open_snapshot(&data.join("backups"), filename)?;
    let dir = data.join(format!("recovery-{}", Uuid::new_v4()));
    fs::create_dir(&dir).map_err(|_| "Can't create a new recovery directory.")?;
    if let Err(err) = publish_copy(&dir, &mut source, expected) {
        // Only remove the empty directory created by this request.
        let _ = fs::remove_dir(&dir);
        return Err(err);
    }
    Ok(dir)
}

#[tauri::command]
pub(super) async fn list_backups(
    window: WebviewWindow,
    state: State<'_, AppState>,
) -> Result<Vec<String>, String> {
    if window.label() != "main" {
        return Err("Use Settings to inspect backups.".into());
    }
    let data = state.data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || snapshots(&backup_directory(&data)?))
        .await
        .map_err(|_| "Backup list interrupted.")?
}

static RESTORING: AtomicBool = AtomicBool::new(false);
struct RestoreGuard;
impl Drop for RestoreGuard {
    fn drop(&mut self) {
        RESTORING.store(false, Ordering::Release);
    }
}

#[tauri::command]
pub(super) async fn restore_backup(
    window: WebviewWindow,
    filename: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    if window.label() != "main" {
        return Err("Use Settings to recover a backup.".into());
    }
    if RESTORING.swap(true, Ordering::AcqRel) {
        return Err("Another recovery is in progress.".into());
    }
    let guard = RestoreGuard;
    let expected = {
        let live = state
            .connection
            .lock()
            .map_err(|_| "Database unavailable.")?;
        schema(&live).map_err(|_| "Could not inspect the current database schema.")?
    };
    let data = state.data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = guard;
        restore(&data, &filename, &expected).map(|path| path.to_string_lossy().into_owned())
    })
    .await
    .map_err(|_| "Backup recovery interrupted.")?
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::{create_database_snapshot, open_database};

    const NAME: &str =
        "bean-lyf-database-20261217-165320-000123456-b59bff6e-1adb-46cd-b54e-e472f17136c0.sqlite3";

    #[test]
    fn accepts_pre_studio_snapshots_but_checks_extensions_when_present() {
        let temp = tempfile::tempdir().unwrap();
        let live = open_database(temp.path()).unwrap();
        let expected = schema(&live).unwrap();
        let snapshot =
            create_database_snapshot(&live, &backup_directory(temp.path()).unwrap()).unwrap();
        Connection::open(&snapshot)
            .unwrap()
            .execute_batch(
                "DROP TABLE pet_turns; DROP TABLE pet_profiles; DROP TABLE pet_art_cleanup;",
            )
            .unwrap();
        verify_snapshot(&snapshot, &expected).unwrap();
        Connection::open(&snapshot)
            .unwrap()
            .execute_batch("CREATE TABLE pet_profiles (companion_id TEXT)")
            .unwrap();
        assert!(verify_snapshot(&snapshot, &expected).is_err());
    }

    #[test]
    fn restores_committed_state_twice_without_overwriting_live_data_or_source() {
        let temp = tempfile::tempdir().unwrap();
        let data = temp.path();
        let live = open_database(data).unwrap();
        live.execute(
            "INSERT INTO settings VALUES ('name', 'first', 'created')",
            [],
        )
        .unwrap();
        let dir = backup_directory(data).unwrap();
        let snapshot = create_database_snapshot(&live, &dir).unwrap();
        let original = fs::read(&snapshot).unwrap();
        let name = snapshot.file_name().unwrap().to_str().unwrap();
        fs::write(dir.join("unrelated.sqlite3"), "unrelated").unwrap();
        fs::create_dir(dir.join(NAME)).unwrap();
        assert_eq!(snapshots(&dir).unwrap(), vec![name]);
        live.execute("UPDATE settings SET value='updated' WHERE key='name'", [])
            .unwrap();
        let expected = schema(&live).unwrap();
        let first = restore(data, name, &expected).unwrap();
        let second = restore(data, name, &expected).unwrap();
        assert_ne!(first, second);
        for restored in [&first, &second] {
            assert_eq!(
                fs::read(restored.join("bean-lyf.sqlite3")).unwrap(),
                original
            );
            let db = open_database(restored).unwrap();
            let value: String = db
                .query_row("SELECT value FROM settings WHERE key='name'", [], |row| {
                    row.get(0)
                })
                .unwrap();
            assert_eq!(value, "first");
        }
        assert_eq!(fs::read(snapshot).unwrap(), original);
        let value: String = live
            .query_row("SELECT value FROM settings WHERE key='name'", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(value, "updated");
    }

    #[test]
    fn refuses_paths_corrupt_or_incompatible_snapshots_and_cleans_pending_copies() {
        let temp = tempfile::tempdir().unwrap();
        let data = temp.path();
        let live = open_database(data).unwrap();
        let expected = schema(&live).unwrap();
        let dir = backup_directory(data).unwrap();
        let selected = dir.join(NAME);
        for name in [
            "../x",
            "bean-lyf.sqlite3",
            "C:\\outside",
            &format!("..\\{NAME}"),
            &format!("{NAME}:data"),
            &format!("{NAME}/"),
        ] {
            assert!(!valid_name(name));
        }
        fs::write(&selected, "corrupt").unwrap();
        assert!(restore(data, NAME, &expected).is_err());
        fs::remove_file(&selected).unwrap();
        let db = Connection::open(&selected).unwrap();
        db.execute_batch("CREATE TABLE unrelated(key TEXT); PRAGMA user_version = 4;")
            .unwrap();
        drop(db);
        assert!(restore(data, NAME, &expected).is_err());
        let future = create_database_snapshot(&live, &dir).unwrap();
        let db = Connection::open(&future).unwrap();
        db.pragma_update(None, "user_version", 99).unwrap();
        drop(db);
        assert!(restore(
            data,
            future.file_name().unwrap().to_str().unwrap(),
            &expected
        )
        .is_err());
        assert!(!fs::read_dir(data)
            .unwrap()
            .flatten()
            .any(|e| e.file_name().to_string_lossy().starts_with("recovery-")));
    }

    #[test]
    fn refuses_files_in_place_of_backup_directories() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("backups");
        fs::write(&path, "owner data").unwrap();
        assert!(backup_directory(temp.path()).is_err());
        assert_eq!(fs::read_to_string(path).unwrap(), "owner data");
    }

    #[cfg(windows)]
    #[test]
    fn rejects_a_real_windows_backup_junction_and_its_descendants() {
        use std::os::windows::process::CommandExt;
        use windows::Win32::System::SystemInformation::GetSystemDirectoryW;
        let data = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let link = data.path().join("backups");
        fs::create_dir(outside.path().join("child")).unwrap();
        let mut buffer = [0u16; 512];
        let count = unsafe { GetSystemDirectoryW(Some(&mut buffer)) } as usize;
        assert!(count > 0 && count < buffer.len());
        let powershell = PathBuf::from(String::from_utf16(&buffer[..count]).unwrap())
            .join(r"WindowsPowerShell\v1.0\powershell.exe");
        // Test fixture only. Static command, two fresh temp directories, no shell interpolation.
        let result = std::process::Command::new(powershell)
            .args(["-NoProfile", "-NonInteractive", "-Command",
                "New-Item -ItemType Junction -Path $env:BEAN_TEST_LINK -Target $env:BEAN_TEST_TARGET -ErrorAction Stop | Out-Null"])
            .creation_flags(0x08000000)
            .env("BEAN_TEST_LINK", &link)
            .env("BEAN_TEST_TARGET", outside.path())
            .output().unwrap();
        assert!(
            result.status.success(),
            "{}",
            String::from_utf8_lossy(&result.stderr)
        );
        assert!(linked(&link.symlink_metadata().unwrap()));
        assert!(backup_directory(data.path()).is_err());
        assert!(checked_directory(&link.join("child")).is_err());
        assert!(snapshots(&link).is_err());
        assert!(open_snapshot(&link, NAME).is_err());
        fs::remove_dir(&link).unwrap();
        assert!(outside.path().join("child").is_dir());
    }

    #[cfg(any(unix, windows))]
    #[test]
    fn rejects_linked_backup_file_and_directory() {
        #[cfg(unix)]
        use std::os::unix::fs::{symlink as link_file, symlink as link_dir};
        #[cfg(windows)]
        use std::os::windows::fs::{symlink_dir as link_dir, symlink_file as link_file};
        let temp = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let target = outside.path().join("other.sqlite3");
        fs::write(&target, "other").unwrap();
        let dir = backup_directory(temp.path()).unwrap();
        if let Err(error) = link_file(target, dir.join(NAME)) {
            if cfg!(windows) && error.raw_os_error() == Some(1314) {
                eprintln!("Skipped symlink exercise: Windows symlink privilege unavailable.");
                return;
            }
            panic!("{error}");
        }
        assert!(snapshots(&dir).unwrap().is_empty());
        assert!(open_snapshot(&dir, NAME).is_err());
        let linked = temp.path().join("redirected");
        link_dir(outside.path(), &linked).unwrap();
        assert!(backup_directory(&linked).is_err());
        assert!(!outside.path().join("backups").exists());
    }
}
