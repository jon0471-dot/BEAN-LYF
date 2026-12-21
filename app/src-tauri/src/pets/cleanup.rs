//! Verified removal of an owned, content-addressed LAXII PNG and sidecar.
//! File paths are always derived from a checked digest in private storage.
use anyhow::{ensure, Result};
use sha2::{Digest, Sha256};
#[cfg(windows)]
use std::os::windows::{
    fs::{MetadataExt, OpenOptionsExt},
    io::AsRawHandle,
};
use std::{
    fs::{self, File, OpenOptions},
    io::Read,
    path::Path,
};
#[cfg(windows)]
use windows::Win32::{
    Foundation::HANDLE,
    Storage::FileSystem::{
        FileDispositionInfo, GetFileInformationByHandle, SetFileInformationByHandle,
        BY_HANDLE_FILE_INFORMATION, FILE_DISPOSITION_INFO,
    },
};

pub(super) struct Portrait {
    pub(super) owner: String,
    manifest: VerifiedFile,
    image: Option<VerifiedFile>,
    #[cfg(windows)]
    _directories: Vec<File>,
}

impl Portrait {
    pub(super) fn open(root: &Path, id: &str, digest: &str) -> Result<Option<Self>> {
        let (json, png) = crate::artwork::cleanup_paths(root, id, digest)?;
        if !json.try_exists()? && !png.try_exists()? {
            return Ok(None);
        }
        #[cfg(windows)]
        let directories = pin_directories(&json)?;
        let (manifest, bytes) = VerifiedFile::open(&json, 8192, digest)?;
        let owner = crate::artwork::cleanup_owner(&bytes, id)?;
        let image = if png.try_exists()? {
            Some(VerifiedFile::open(&png, 16 * 1024 * 1024, id)?.0)
        } else {
            None
        };
        Ok(Some(Self {
            owner,
            manifest,
            image,
            #[cfg(windows)]
            _directories: directories,
        }))
    }

    pub(super) fn remove(self) -> Result<()> {
        // Keep the manifest as proof of ownership until the PNG is gone.
        // Retrying after a crash between these operations is idempotent.
        if let Some(image) = self.image {
            image.remove()?;
        }
        self.manifest.remove()
    }
}

// Refuse to follow a junction or to let a parent directory be replaced while
// a verified Windows file is open for deletion. FILE_SHARE_DELETE is excluded.
#[cfg(windows)]
fn pin_directories(path: &Path) -> Result<Vec<File>> {
    let mut handles = Vec::new();
    for parent in path
        .ancestors()
        .skip(1)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
    {
        let handle = OpenOptions::new()
            .read(true)
            .share_mode(3)
            .custom_flags(0x02200000) // BACKUP_SEMANTICS | OPEN_REPARSE_POINT
            .open(parent)?;
        let metadata = handle.metadata()?;
        ensure!(
            metadata.is_dir() && metadata.file_attributes() & 0x400 == 0,
            "Linked artwork directory"
        );
        handles.push(handle);
    }
    Ok(handles)
}

struct VerifiedFile {
    file: File,
    #[cfg(not(windows))]
    path: std::path::PathBuf,
}
impl VerifiedFile {
    fn open(path: &Path, limit: u64, digest: &str) -> Result<(Self, Vec<u8>)> {
        crate::agent::safe_path(path)?;
        let before = fs::symlink_metadata(path)?;
        ensure!(
            before.is_file() && before.len() <= limit,
            "Invalid artwork file"
        );
        let mut options = OpenOptions::new();
        options.read(true);
        #[cfg(windows)]
        options
            .access_mode(0x80010000) // GENERIC_READ | DELETE
            .share_mode(1)
            .custom_flags(0x00200000); // OPEN_REPARSE_POINT
        let file = options.open(path)?;
        let after = file.metadata()?;
        ensure!(
            after.is_file() && after.len() == before.len(),
            "Artwork changed during cleanup"
        );
        #[cfg(windows)]
        {
            let mut info = BY_HANDLE_FILE_INFORMATION::default();
            // SAFETY: File holds the handle open and info is a writable stack value.
            unsafe { GetFileInformationByHandle(HANDLE(file.as_raw_handle()), &mut info) }?;
            ensure!(
                info.nNumberOfLinks == 1 && info.dwFileAttributes & 0x400 == 0,
                "Linked artwork file"
            );
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::MetadataExt;
            ensure!(
                after.nlink() == 1 && after.ino() == before.ino() && after.dev() == before.dev(),
                "Linked or replaced artwork"
            );
        }
        let mut bytes = Vec::new();
        (&file).take(limit + 1).read_to_end(&mut bytes)?;
        ensure!(
            bytes.len() as u64 == after.len() && format!("{:x}", Sha256::digest(&bytes)) == digest,
            "Portrait data changed"
        );
        Ok((
            Self {
                file,
                #[cfg(not(windows))]
                path: path.to_owned(),
            },
            bytes,
        ))
    }
    #[cfg(windows)]
    fn remove(self) -> Result<()> {
        let info = FILE_DISPOSITION_INFO { DeleteFile: true };
        // SAFETY: The handle is still the verified file. The pointer and size
        // describe the same live FILE_DISPOSITION_INFO for this synchronous call.
        unsafe {
            SetFileInformationByHandle(
                HANDLE(self.file.as_raw_handle()),
                FileDispositionInfo,
                std::ptr::from_ref(&info).cast(),
                std::mem::size_of_val(&info) as u32,
            )
        }?;
        Ok(())
    }
    #[cfg(not(windows))]
    fn remove(self) -> Result<()> {
        crate::agent::safe_path(&self.path)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::MetadataExt;
            let opened = self.file.metadata()?;
            let current = fs::symlink_metadata(&self.path)?;
            ensure!(
                current.nlink() == 1
                    && current.ino() == opened.ino()
                    && current.dev() == opened.dev(),
                "Artwork changed during cleanup"
            );
        }
        fs::remove_file(self.path)?;
        Ok(())
    }
}
