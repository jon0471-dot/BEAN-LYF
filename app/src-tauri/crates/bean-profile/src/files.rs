//! Only absolute local paths, regular single-link files and ordinary directories.
//! On Windows keep source directories pinned while reading, never follow reparse points.
use anyhow::{bail, ensure, Result};
use std::fs::{self, File, Metadata, OpenOptions};
use std::path::{Component, Path};

pub(crate) fn local(path: &Path) -> Result<()> {
    ensure!(
        path.is_absolute() && !path.components().any(|part| part == Component::ParentDir),
        "Use an absolute local folder without parent traversal"
    );
    #[cfg(windows)]
    {
        use std::path::Prefix;
        ensure!(
            matches!(path.components().next(),Some(Component::Prefix(p))
            if matches!(p.kind(),Prefix::Disk(_) | Prefix::VerbatimDisk(_))),
            "Network paths and device namespaces are unsupported"
        );
        for part in path.components() {
            if let Component::Normal(name) = part {
                let name = name.to_string_lossy();
                ensure!(
                    !name.contains(':') && !name.ends_with([' ', '.']),
                    "Ambiguous Windows path"
                );
            }
        }
    }
    Ok(())
}

fn ordinary(metadata: &Metadata) -> Result<()> {
    ensure!(!metadata.is_symlink(), "Linked paths cannot be backed up");
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        ensure!(
            metadata.file_attributes() & 0x400 == 0,
            "Reparse points are unsupported"
        );
    }
    Ok(())
}

pub(crate) fn directory(path: &Path) -> Result<Vec<File>> {
    local(path)?;
    #[allow(unused_mut)]
    let mut handles = Vec::new();
    for parent in path.ancestors().collect::<Vec<_>>().into_iter().rev() {
        let metadata = parent.symlink_metadata()?;
        ordinary(&metadata)?;
        ensure!(metadata.is_dir(), "Expected a local directory");
        #[cfg(windows)]
        {
            use std::os::windows::fs::OpenOptionsExt;
            // FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT.
            let handle = OpenOptions::new()
                .read(true)
                .share_mode(3)
                .custom_flags(0x02200000)
                .open(parent)?;
            let after = handle.metadata()?;
            ordinary(&after)?;
            ensure!(after.is_dir(), "Directory changed while opening it");
            handles.push(handle);
        }
    }
    Ok(handles)
}

pub(crate) fn metadata(path: &Path) -> Result<Option<Metadata>> {
    let item = match fs::symlink_metadata(path) {
        Ok(m) => m,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e.into()),
    };
    ordinary(&item)?;
    Ok(Some(item))
}

pub(crate) fn read(path: &Path, maximum: u64) -> Result<File> {
    let Some(before) = metadata(path)? else {
        bail!("Missing required file")
    };
    ensure!(
        before.is_file() && before.len() <= maximum,
        "Unexpected file type or size"
    );
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        options.share_mode(1).custom_flags(0x00200000);
    }
    let file = options.open(path)?;
    let after = file.metadata()?;
    ordinary(&after)?;
    ensure!(
        after.is_file() && after.len() == before.len(),
        "Source file changed"
    );
    #[cfg(windows)]
    {
        use std::os::windows::io::AsRawHandle;
        use windows_sys::Win32::Storage::FileSystem::{
            GetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION,
        };
        let mut info = BY_HANDLE_FILE_INFORMATION::default();
        // SAFETY: File owns a live handle and the API writes to our local structure.
        let ok = unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) };
        ensure!(
            ok != 0 && info.nNumberOfLinks == 1,
            "Cannot verify single-link file"
        );
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        ensure!(
            after.nlink() == 1 && before.ino() == after.ino() && before.dev() == after.dev(),
            "Cannot verify single-link file"
        );
    }
    Ok(file)
}
