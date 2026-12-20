//! Reopen only the fixed outputs produced by the local project builder.
//! A pinned digest binds preview and export to the manifest the user selected.
use super::*;
use crate::recovery::checked_directory;
use std::io::Read;

const INVALID: &str = "The project is incomplete, changed or unsupported. Refresh the list and check the original files.";
const LIMIT: usize = 100;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Manifest {
    schema: u32,
    id: String,
    kind: Kind,
    created: String,
    sha256: HashMap<String, String>,
    executed: bool,
}

fn valid_id(id: &str) -> bool {
    id.len() == 36 && Uuid::parse_str(id).is_ok_and(|u| u.to_string() == id)
}

fn read_file(dir: &Path, filename: &str, limit: usize) -> Result<Vec<u8>, String> {
    checked_directory(dir)?;
    let path = dir.join(filename);
    safe_path(&path).map_err(|_| INVALID)?;
    let before = path.symlink_metadata().map_err(|_| INVALID)?;
    if !before.is_file() || before.len() == 0 || before.len() > limit as u64 {
        return Err(INVALID.into());
    }
    let mut options = fs::OpenOptions::new();
    options.read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        // Open reparse points themselves and exclude other writers.
        options.custom_flags(0x0020_0000).share_mode(1);
    }
    let file = options.open(path).map_err(|_| INVALID)?;
    let opened = file.metadata().map_err(|_| INVALID)?;
    if !opened.is_file() || before.len() != opened.len() {
        return Err(INVALID.into());
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if opened.file_attributes() & 0x400 != 0 {
            return Err(INVALID.into());
        }
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if (before.dev(), before.ino()) != (opened.dev(), opened.ino()) {
            return Err(INVALID.into());
        }
    }
    let mut data = Vec::with_capacity(opened.len() as usize);
    file.take(limit as u64 + 1)
        .read_to_end(&mut data)
        .map_err(|_| INVALID)?;
    if data.len() as u64 != opened.len() {
        return Err(INVALID.into());
    }
    Ok(data)
}

fn manifest(dir: &Path, id: &str) -> Result<(Manifest, Vec<u8>), String> {
    let bytes = read_file(dir, "project.json", 4096)?;
    let m: Manifest = serde_json::from_slice(&bytes).map_err(|_| INVALID)?;
    let names = match m.kind {
        Kind::RustFunction => ["Cargo.toml", "lib.rs"],
        Kind::Narration => ["narration.wav", "script.txt"],
    };
    if m.schema != 1
        || m.id != id
        || m.executed
        || m.sha256.len() != 2
        || names.iter().any(|&name| !m.sha256.contains_key(name))
        || m.created.len() != 24
        || !m.created.ends_with('Z')
        || time::OffsetDateTime::parse(&m.created, &time::format_description::well_known::Rfc3339)
            .is_err()
    {
        return Err(INVALID.into());
    }
    Ok((m, bytes))
}

fn checkpoint(cancel: &AtomicBool) -> Result<(), String> {
    if cancel.load(Ordering::Acquire) {
        Err("Stopped".into())
    } else {
        Ok(())
    }
}

pub(super) fn list(root: &Path, page: u32, cancel: &AtomicBool) -> Result<Value, String> {
    checked_directory(root)?;
    let dir = root.join("projects");
    if matches!(dir.symlink_metadata(), Err(e) if e.kind() == std::io::ErrorKind::NotFound) {
        return Ok(json!({"items":[],"skipped":0,"total":0,"pageSize":LIMIT}));
    }
    checked_directory(&dir)?;
    let mut items = Vec::new();
    let mut skipped = 0usize;
    for entry in fs::read_dir(&dir).map_err(|_| INVALID)? {
        checkpoint(cancel)?;
        let entry = entry.map_err(|_| INVALID)?;
        let Ok(id) = entry.file_name().into_string() else {
            continue;
        };
        if !valid_id(&id) {
            continue;
        }
        match manifest(&entry.path(), &id) {
            Ok((m, bytes)) => items.push((m.created, id, m.kind, bean_brain::digest(&bytes))),
            Err(_) => skipped += 1,
        }
    }
    items.sort_unstable_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
    let total = items.len();
    let items: Vec<_> = items
        .into_iter()
        .skip((page as usize).saturating_mul(LIMIT))
        .take(LIMIT)
        .map(|(created, id, kind, digest)| {
            json!({"created":created,"id":id,"kind":kind,"digest":digest})
        })
        .collect();
    Ok(json!({"items":items,"skipped":skipped,"total":total,"pageSize":LIMIT}))
}

/// Only names hardcoded here are ever used for filesystem access.
pub(super) fn access(
    root: &Path,
    id: &str,
    digest: &str,
    downloads: Option<&Path>,
    cancel: &AtomicBool,
) -> Result<Value, String> {
    checkpoint(cancel)?;
    if !valid_id(id) || digest.len() != 64 {
        return Err(INVALID.into());
    }
    let dir = root.join("projects").join(id);
    let (m, bytes) = manifest(&dir, id)?;
    if bean_brain::digest(&bytes) != digest {
        return Err(INVALID.into());
    }
    let checked = |name: &'static str, limit| {
        checkpoint(cancel)?;
        let data = read_file(&dir, name, limit)?;
        if m.sha256.get(name) != Some(&bean_brain::digest(&data)) {
            return Err(INVALID.to_owned());
        }
        Ok((name, data))
    };
    let (text, companion) = match m.kind {
        Kind::RustFunction => (checked("lib.rs", 2048)?, checked("Cargo.toml", 1024)?),
        Kind::Narration => (
            checked("script.txt", 8000)?,
            checked("narration.wav", MAX_WAV)?,
        ),
    };
    let preview = std::str::from_utf8(&text.1).map_err(|_| INVALID)?;
    match m.kind {
        Kind::RustFunction => {
            if companion.1 != CARGO_TEMPLATE
                || bean_models::validate_rust_draft(preview)? != preview
            {
                return Err(INVALID.into());
            }
        }
        Kind::Narration => {
            if preview.trim().is_empty() || preview.contains('\0') || preview.chars().count() > 2000
            {
                return Err(INVALID.into());
            }
            verify_audio(&companion.1)?;
        }
    }
    checkpoint(cancel)?;
    let mut path = dir;
    if let Some(downloads) = downloads {
        checked_directory(downloads)?;
        let staging = tempfile::Builder::new()
            .prefix(".pending-bean-")
            .tempdir_in(downloads)
            .map_err(|_| "Cannot stage the project in Downloads.")?;
        for (name, data) in [&text, &companion, &("project.json", bytes)] {
            checkpoint(cancel)?;
            crate::write_backup_file(staging.path(), name, data)?;
            if read_file(staging.path(), name, data.len())? != *data {
                return Err("Could not verify the exported project.".into());
            }
        }
        checkpoint(cancel)?;
        path = downloads.join(format!("BEAN-LYF-{}-{}", &id[..8], Uuid::new_v4()));
        if path.try_exists().map_err(|_| INVALID)? {
            return Err(INVALID.into());
        }
        fs::rename(staging.path(), &path).map_err(|_| "Could not publish the exported project.")?;
    }
    let sandbox = match m.kind {
        Kind::RustFunction => bean_models::sandbox_signature(preview).ok(),
        Kind::Narration => None,
    };
    Ok(json!({"path":path,"preview":preview,"manifest":{"sha256":m.sha256},"sandbox":sandbox}))
}

/// The UI may supply test values but never supplies executable source or paths.
/// Recheck the selected manifest and project bytes for every example.
pub(super) fn check(
    root: &Path,
    id: &str,
    digest: &str,
    arguments: &[String],
    expected: &str,
    cancel: &AtomicBool,
) -> Result<Value, String> {
    let project = access(root, id, digest, None, cancel)?;
    if !project["sandbox"].is_object() {
        return Err("This project does not support expression tests.".into());
    }
    let source = project["preview"].as_str().ok_or(INVALID)?;
    checkpoint(cancel)?;
    let result = bean_models::sandbox_check(source, arguments, expected)?;
    checkpoint(cancel)?;
    serde_json::to_value(result).map_err(|_| INVALID.into())
}

#[cfg(test)]
mod tests {
    use super::*;
    const SOURCE: &[u8] = b"fn square(x: i32) -> i32 { x * x }";

    fn draft(root: &Path, source: &[u8], cargo: &[u8]) -> (String, String, PathBuf) {
        let id = Uuid::new_v4().to_string();
        let folder = root.join("projects").join(&id);
        fs::create_dir_all(&folder).unwrap();
        let manifest = json!({
            "id":id,"schema":1,"kind":"rust_function","created":crate::timestamp(),"executed":false,
            "sha256":{"Cargo.toml":bean_brain::digest(cargo),"lib.rs":bean_brain::digest(source)}
        })
        .to_string();
        fs::write(folder.join("project.json"), &manifest).unwrap();
        fs::write(folder.join("lib.rs"), source).unwrap();
        fs::write(folder.join("Cargo.toml"), cargo).unwrap();
        (id, bean_brain::digest(manifest.as_bytes()), folder)
    }

    #[test]
    fn expression_check_requires_the_original_verified_project_and_no_filesystem_output() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path();
        let cancel = AtomicBool::new(false);
        let (id, digest, folder) = draft(root, SOURCE, CARGO_TEMPLATE);
        let open = access(root, &id, &digest, None, &cancel).unwrap();
        assert_eq!(
            open["sandbox"],
            json!({"parameters":["x: i32"],"returns":"i32"})
        );
        let run =
            |n: &str, expected: &str| check(root, &id, &digest, &[n.into()], expected, &cancel);
        assert_eq!(
            run("-7", "49").unwrap(),
            json!({"actual":"49","passed":true})
        );
        assert_eq!(run("3", "6").unwrap(), json!({"actual":"9","passed":false}));
        assert!(run("true", "0").is_err());
        assert!(run("99999", "0").is_err());
        assert!(run("3; panic!()", "9").is_err());
        assert_eq!(fs::read_dir(root).unwrap().count(), 1);
        assert_eq!(fs::read_dir(&folder).unwrap().count(), 3);
        fs::write(folder.join("lib.rs"), b"fn square(x:i32)->i32 { x+x }").unwrap();
        assert!(run("2", "4").is_err());
        let (id, digest, _) = draft(root, b"fn half(x:f32)->f32 { x/2.0 }", CARGO_TEMPLATE);
        let reopened = access(root, &id, &digest, None, &cancel).unwrap();
        assert!(reopened["sandbox"].is_null());
        assert!(check(root, &id, &digest, &["6".into()], "3", &cancel).is_err());
    }

    #[test]
    fn list_open_and_export_only_the_verified_files_without_overwrite() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path();
        let cancel = AtomicBool::new(false);
        assert_eq!(list(root, 0, &cancel).unwrap()["total"], 0);
        let (id, digest, folder) = draft(root, SOURCE, CARGO_TEMPLATE);
        fs::write(folder.join("build.rs"), "never copy me").unwrap();
        fs::create_dir(root.join("projects").join(Uuid::new_v4().to_string())).unwrap();
        let page = list(root, 0, &cancel).unwrap();
        assert_eq!(page["total"], 1);
        assert_eq!(page["skipped"], 1);
        assert_eq!(page["items"][0]["digest"], digest);
        assert_eq!(list(root, 1, &cancel).unwrap()["items"], json!([]));
        let preview = access(root, &id, &digest, None, &cancel).unwrap();
        assert_eq!(preview["preview"], std::str::from_utf8(SOURCE).unwrap());
        let copy = || access(root, &id, &digest, Some(root), &cancel).unwrap();
        let first = copy();
        assert_ne!(first["path"], copy()["path"]);
        let exported = Path::new(first["path"].as_str().unwrap());
        assert_eq!(fs::read_dir(exported).unwrap().count(), 3);
        for name in ["lib.rs", "Cargo.toml", "project.json"] {
            assert_eq!(
                fs::read(exported.join(name)).unwrap(),
                fs::read(folder.join(name)).unwrap()
            );
        }
        assert!(!exported.join("build.rs").exists());
        assert!(folder.join("build.rs").exists());
    }

    #[test]
    fn reject_changed_sources_changed_manifest_path_selection_and_cancel() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path();
        let (id, digest, folder) = draft(root, SOURCE, CARGO_TEMPLATE);
        let cancel = AtomicBool::new(false);
        let export = |id: &str, digest: &str| access(root, id, digest, Some(root), &cancel);
        assert!(export("../project", &digest).is_err());
        assert!(export(&id, &"0".repeat(64)).is_err());
        cancel.store(true, Ordering::Release);
        assert!(export(&id, &digest).is_err());
        cancel.store(false, Ordering::Release);
        fs::write(folder.join("lib.rs"), b"fn change() -> i32 { 1 }").unwrap();
        assert!(export(&id, &digest).is_err());
        fs::write(folder.join("lib.rs"), SOURCE).unwrap();
        let path = folder.join("project.json");
        let mut manifest: Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
        manifest["sha256"]["../extra"] = json!("extra");
        let bytes = manifest.to_string();
        fs::write(path, &bytes).unwrap();
        assert!(export(&id, &bean_brain::digest(bytes.as_bytes())).is_err());
        assert_eq!(fs::read_dir(root).unwrap().count(), 1);
    }

    #[test]
    fn matching_hash_alone_cannot_authorize_new_rust_operations_or_build_settings() {
        let temp = tempfile::tempdir().unwrap();
        for (source, cargo) in [
            (SOURCE, b"[build-dependencies]" as &[u8]),
            (
                b"fn arbitrary() -> i32 { compute() }" as &[u8],
                CARGO_TEMPLATE,
            ),
        ] {
            let (id, digest, _) = draft(temp.path(), source, cargo);
            assert!(access(temp.path(), &id, &digest, None, &AtomicBool::new(false)).is_err());
        }
    }

    #[test]
    fn malformed_pcm_headers_and_silence_are_rejected() {
        let wav = b"RIFF&\0\0\0WAVEfmt \x10\0\0\0\x01\0\x01\0\x22\x56\0\0\x44\xac\0\0\x02\0\x10\0data\x02\0\0\0\xff\x7f";
        verify_audio(wav).unwrap();
        for i in 0..44 {
            let mut damaged = *wav;
            damaged[i] ^= 1;
            assert!(verify_audio(&damaged).is_err());
        }
        let mut silent = *wav;
        silent[44..].fill(0);
        assert!(verify_audio(&silent).is_err());
    }
}
