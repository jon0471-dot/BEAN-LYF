use bean_profile::{backup, restore, verify};
use rusqlite::Connection;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
};
use tempfile::TempDir;

const DB: &str = "bean-lyf.sqlite3";
const NOTE: &str = "Notepad-5b2da083-96cd-46be-a207-25843b10a796.txt";
const MANIFEST: &str = "bean-profile-v1.json";

fn setup() -> (TempDir, PathBuf) {
    let base = tempfile::tempdir().unwrap();
    let path = base.path().join("நண்பன் #1%");
    fs::create_dir_all(&path).unwrap();
    let db = Connection::open(path.join(DB)).unwrap();
    db.execute_batch("PRAGMA journal_mode=WAL;
    CREATE TABLE companions(id TEXT PRIMARY KEY,name,appearance,personality,purpose,accent,is_active,created_at,updated_at);
    CREATE TABLE activity(id,companion_id,kind,summary,created_at);
    CREATE TABLE settings(key,value,updated_at);
    PRAGMA user_version=1;").unwrap();
    fs::write(path.join(NOTE), "hello உலகம்").unwrap();
    (base, path)
}

fn run(args: &[&Path]) -> Value {
    let output = Command::new(env!("CARGO_BIN_EXE_bean-profile"))
        .args(args)
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    serde_json::from_slice(&output.stdout).unwrap()
}

#[test]
fn cli_copies_only_application_outputs_and_restores_twice_without_overwriting() {
    let (base, source) = setup();
    let hash = "a".repeat(64);
    let model = source.join("ai/models");
    let portrait = source.join("ai/platform/assets/generated/laxii");
    fs::create_dir_all(&model).unwrap();
    fs::create_dir_all(&portrait).unwrap();
    fs::write(
        portrait.join(format!("{hash}.png")),
        b"preserve raw selected bytes",
    )
    .unwrap();
    fs::write(portrait.join(format!("{hash}.json")), b"{}").unwrap();
    fs::write(model.join("secret.gguf"), b"external model").unwrap();
    fs::write(source.join("unrelated.txt"), b"private unrelated data").unwrap();
    let receipt = run(&[Path::new("backup"), &source, base.path()]);
    assert_eq!(receipt["files"], 4);
    let folder = Path::new(receipt["folder"].as_str().unwrap());
    let sha = Path::new(receipt["manifest_sha256"].as_str().unwrap());
    assert_eq!(run(&[Path::new("verify"), folder, sha]), receipt);
    let unpack = || run(&[Path::new("restore"), folder, base.path(), sha]);
    let first = unpack();
    let second = unpack();
    assert_ne!(first["folder"], second["folder"]);
    let out = Path::new(first["folder"].as_str().unwrap());
    assert_eq!(
        fs::read(out.join(DB)).unwrap(),
        fs::read(source.join(DB)).unwrap()
    );
    assert_eq!(fs::read_to_string(out.join(NOTE)).unwrap(), "hello உலகம்");
    for file in ["ai/models", "unrelated.txt", MANIFEST] {
        assert!(!out.join(file).exists());
    }
    assert!(source.join("unrelated.txt").is_file());
}

#[test]
fn changed_bytes_wrong_receipt_and_manifest_traversal_never_publish() {
    let (base, source) = setup();
    let saved = backup(&source, base.path()).unwrap();
    let parent = base.path().join("out");
    fs::create_dir(&parent).unwrap();
    let attempt = |hash: &str| {
        assert!(verify(&saved.folder, hash).is_err());
        assert!(restore(&saved.folder, &parent, hash).is_err());
        assert_eq!(fs::read_dir(&parent).unwrap().count(), 0);
    };
    attempt(&"f".repeat(64));
    fs::write(saved.folder.join(NOTE), "changed").unwrap();
    attempt(&saved.manifest_sha256);
    fs::copy(source.join(NOTE), saved.folder.join(NOTE)).unwrap();
    let meta = saved.folder.join(MANIFEST);
    let bad = fs::read_to_string(&meta)
        .unwrap()
        .replace(NOTE, "../other.txt");
    fs::write(meta, &bad).unwrap();
    attempt(&format!("{:x}", Sha256::digest(bad.as_bytes())));
    assert!(!base.path().join("other.txt").exists());
}

#[test]
fn refuses_live_databases_links_oversized_files_and_nested_destinations() {
    let (base, source) = setup();
    let parent = base.path().join("out");
    fs::create_dir(&parent).unwrap();
    let refuse = || {
        assert!(backup(&source, &parent).is_err());
        assert_eq!(fs::read_dir(&parent).unwrap().count(), 0);
    };
    assert!(backup(&source, &source).is_err());
    assert!(backup(Path::new("."), &parent).is_err());
    for suffix in ["-journal", "-wal", "-shm"] {
        let file = source.join(format!("{DB}{suffix}"));
        fs::write(&file, "busy").unwrap();
        refuse();
        fs::remove_file(file).unwrap();
    }
    let link = base.path().join("other");
    fs::hard_link(source.join(NOTE), &link).unwrap();
    refuse();
    fs::remove_file(link).unwrap();
    fs::write(source.join(NOTE), vec![1; 100_000]).unwrap();
    refuse();
    fs::write(source.join(NOTE), b"").unwrap();
    fs::write(source.join(DB), vec![0; 4096]).unwrap();
    refuse();
}

#[cfg(windows)]
#[test]
fn junction_in_application_tree_is_rejected_before_reading_children() {
    let (base, source) = setup();
    let link = source.join("ai");
    let victim = base.path().join("elsewhere");
    fs::create_dir(&victim).unwrap();
    let result=Command::new("powershell.exe").args(["-NonInteractive","-NoProfile","-Command",
        "$ErrorActionPreference='Stop'; New-Item -ItemType Junction -Path $env:BEAN_TEST_LINK -Target $env:BEAN_TEST_TARGET | Out-Null"])
        .env("BEAN_TEST_LINK",&link).env("BEAN_TEST_TARGET",&victim).status().unwrap();
    assert!(result.success());
    assert!(backup(&source, base.path()).is_err());
    fs::remove_dir(&link).unwrap();
    assert!(victim.is_dir());
}
