//! Import a reviewed registry from an offline staging directory. The registry
//! selects a digest, never a path. One bad batch cannot be partly admitted.
use anyhow::{ensure, Context, Result};
use bean_brain::{Brain, Source};
use std::{
    collections::HashSet,
    fs,
    io::Read,
    path::{Component, Path},
};

fn check_path(path: &Path) -> Result<()> {
    ensure!(
        !path.components().any(|c| matches!(c, Component::ParentDir)),
        "parent path in input"
    );
    for part in path.ancestors().filter(|p| !p.as_os_str().is_empty()) {
        let info = part.symlink_metadata()?;
        ensure!(!info.is_symlink(), "linked input");
        #[cfg(windows)]
        {
            use std::os::windows::fs::MetadataExt;
            ensure!(
                info.file_attributes() & 0x400 == 0,
                "reparse point in input"
            );
        }
    }
    Ok(())
}
pub(super) fn bounded(path: &str, max: u64) -> Result<Vec<u8>> {
    read_file(Path::new(path), max)
}
fn read_file(path: &Path, max: u64) -> Result<Vec<u8>> {
    check_path(path)?;
    let metadata = path.symlink_metadata()?;
    ensure!(
        metadata.is_file() && metadata.len() <= max,
        "expected a bounded regular file"
    );
    let mut file = fs::OpenOptions::new();
    file.read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        file.custom_flags(0x00200000).share_mode(1);
    }
    let input = file.open(path)?;
    ensure!(input.metadata()?.is_file(), "expected a regular file");
    let mut bytes = Vec::new();
    input.take(max + 1).read_to_end(&mut bytes)?;
    ensure!(
        bytes.len() as u64 == metadata.len(),
        "input changed during read"
    );
    Ok(bytes)
}
pub(super) fn acquire(brain: &mut Brain, registry: &str, incoming: &Path) -> Result<usize> {
    let sources: Vec<Source> = serde_json::from_slice(&bounded(registry, 256 * 1024)?)?;
    ensure!(
        (1..=128).contains(&sources.len()),
        "registry requires 1–128 batch descriptors"
    );
    check_path(incoming)?;
    ensure!(incoming.is_dir(), "expected a staging directory");
    let mut seen = HashSet::new();
    for source in &sources {
        let hash = &source.sha256;
        ensure!(
            hash.len() == 64
                && hash
                    .bytes()
                    .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
                && seen.insert(hash),
            "invalid or repeated batch hash"
        );
    }
    let mut count = 0;
    for source in sources {
        let path = incoming.join(format!("{}.jsonl", source.sha256));
        let bytes = read_file(&path, 16 * 1024 * 1024)
            .with_context(|| format!("unavailable batch {}", source.sha256))?;
        count += brain
            .import(&source, &bytes)
            .with_context(|| format!("rejected batch {}", source.sha256))?;
    }
    Ok(count)
}

#[cfg(test)]
mod tests {
    use super::*;
    use bean_brain::digest;
    use serde_json::json;
    #[test]
    fn only_registered_pinned_batches_are_read_and_restarts_are_idempotent() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join("inbox");
        fs::create_dir(&dir).unwrap();
        let registry = tmp.path().join("reviewed.json");
        let file = registry.to_str().unwrap();
        let mut brain = Brain::in_memory().unwrap();
        let row=json!({"record_id":"local-test","content":"This test checks admission of a reviewed offline staging batch.","title":"Import test","domain":"shared","source_title":"Test","source_class":"internal","publisher":"Test","license_id":"CC0-1.0","status":"verified","sensitivity":"public","license_reviewed":true,"language":"en","kind":"reference","allowed_specialists":[],"canonical_url":"https://fixture.invalid/test","retrieved_at":"2026-01-01T00:00:00Z","reviewed_by":"fixture","purpose":"shared_capability"}).to_string();
        let hash = digest(row.as_bytes());
        let mut policy = json!({"dataset":"test","version":"1","license":"CC0-1.0","host":"fixture.invalid","reviewer":"fixture","sha256":hash});
        fs::write(file, json!([policy]).to_string()).unwrap();
        fs::write(dir.join("other.jsonl"), "untrusted").unwrap();
        assert!(acquire(&mut brain, file, &dir).is_err());
        let path = dir.join(format!("{hash}.jsonl"));
        fs::write(&path, "changed").unwrap();
        assert!(acquire(&mut brain, file, &dir).is_err());
        fs::write(&path, row).unwrap();
        assert_eq!(acquire(&mut brain, file, &dir).unwrap(), 1);
        assert_eq!(acquire(&mut brain, file, &dir).unwrap(), 0);
        policy["sha256"] = "../outside".into();
        fs::write(file, json!([policy]).to_string()).unwrap();
        assert!(acquire(&mut brain, file, &dir).is_err());
        assert_eq!(brain.counts().unwrap(), (166, 43));
    }
}
