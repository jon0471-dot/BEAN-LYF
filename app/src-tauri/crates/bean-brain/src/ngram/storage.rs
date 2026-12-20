//! Local operator paths only. Publish a verified complete checkpoint without
//! ever opening the requested destination for writing.
use super::*;
use std::{
    fs::{self, File, OpenOptions},
    io::{Read, Write},
    path::{Component, PathBuf},
};

fn checked(path: &Path) -> Result<PathBuf> {
    let path = std::path::absolute(path)?;
    #[cfg(windows)]
    ensure!(
        matches!(path.components().next(),Some(Component::Prefix(p)) if matches!(p.kind(),std::path::Prefix::Disk(_) | std::path::Prefix::VerbatimDisk(_))),
        "expected a local disk path"
    );
    for c in path.components() {
        ensure!(c != Component::ParentDir, "parent traversal is unsupported");
        #[cfg(windows)]
        if let Component::Normal(name) = c {
            ensure!(
                !name.to_string_lossy().contains(':'),
                "alternate data stream"
            );
        }
    }
    for p in path
        .ancestors()
        .skip(1)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
    {
        let md = p.symlink_metadata()?;
        ensure!(md.is_dir() && !linked(&md), "invalid parent directory");
    }
    Ok(path)
}
fn linked(md: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        md.file_attributes() & 0x400 != 0
    }
    #[cfg(not(windows))]
    {
        md.is_symlink()
    }
}
pub(super) fn read(path: &Path, max: usize) -> Result<Vec<u8>> {
    let path = checked(path)?;
    let md = path.symlink_metadata()?;
    ensure!(
        md.is_file() && !linked(&md) && md.len() <= max as u64,
        "expected bounded regular file"
    );
    let mut opts = OpenOptions::new();
    opts.read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        opts.custom_flags(0x0020_0000).share_mode(1);
    }
    let file = opts.open(&path)?;
    let actual = file.metadata()?;
    ensure!(
        actual.is_file() && !linked(&actual) && actual.len() == md.len(),
        "input changed"
    );
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        ensure!(
            (actual.dev(), actual.ino()) == (md.dev(), md.ino()),
            "input replaced"
        );
    }
    let mut data = Vec::with_capacity(md.len() as usize);
    file.take(max as u64 + 1).read_to_end(&mut data)?;
    ensure!(data.len() == md.len() as usize, "input changed");
    Ok(data)
}

struct Staging(PathBuf);
impl Drop for Staging {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

pub(super) fn publish(path: &Path, bytes: &[u8], cancel: &AtomicBool) -> Result<()> {
    let destination = checked(path)?;
    ensure!(!destination.try_exists()?, "checkpoint already exists");
    let pending = destination.with_file_name(format!(
        ".ngram-{}-{}.pending",
        std::process::id(),
        time::OffsetDateTime::now_utc().unix_timestamp_nanos()
    ));
    let mut file = File::create_new(&pending)?;
    let cleanup = Staging(pending);
    file.write_all(bytes)?;
    file.sync_all()?;
    drop(file);
    ensure!(
        read(&cleanup.0, MAX_FILE)? == bytes,
        "checkpoint readback failure"
    );
    checkpoint(cancel)?;
    // Hard linking within the destination directory is atomic and fails if
    // another process published the destination after the existence check.
    fs::hard_link(&cleanup.0, &destination)?;
    Ok(())
}
