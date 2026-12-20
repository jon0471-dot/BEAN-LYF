//! Cold backup for the native data owned by BEAN LYF. The application and
//! source connectors must be closed. No implicit installation or overwrite.
mod database;
mod files;
mod layout;

use anyhow::{ensure, Context, Result};
use database::DATABASES;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeSet,
    fs::{self, File},
    io::{Read, Write},
    path::{Path, PathBuf},
};
use uuid::Uuid;

const MANIFEST: &str = "bean-profile-v1.json";
const MAX_FILES: usize = 10_000;
const MAX_TOTAL: u64 = 32 << 30;
const MAX_MANIFEST: u64 = 4 << 20;
const MAX_DB: u64 = 8 << 30;

#[derive(PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Entry {
    path: String,
    bytes: u64,
    sha256: String,
}
#[derive(PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Inventory {
    schema: u32,
    entries: Vec<Entry>,
}

#[derive(Debug, Serialize)]
pub struct Receipt {
    pub folder: PathBuf,
    pub files: usize,
    pub bytes: u64,
    pub manifest_sha256: String,
}

fn limit(name: &str) -> Option<u64> {
    if DATABASES.contains(&name) {
        Some(MAX_DB)
    } else {
        layout::classify(name)
    }
}

// Resolve fixed subpaths in order, before inspecting any child of a directory.
fn exists(root: &Path, relative: &str) -> Result<bool> {
    let mut path = root.to_owned();
    for component in relative.split('/') {
        path.push(component);
        if files::metadata(&path)?.is_none() {
            return Ok(false);
        }
    }
    Ok(true)
}

fn scan(dir: &Path, prefix: &str, names: &mut BTreeSet<String>, visited: &mut usize) -> Result<()> {
    let _guard = files::directory(dir)?;
    for item in fs::read_dir(dir)? {
        *visited += 1;
        ensure!(*visited <= 50_000, "Too many directory entries");
        let item = item?;
        let Ok(name) = item.file_name().into_string() else {
            continue;
        };
        let relative = if prefix.is_empty() {
            name
        } else {
            format!("{prefix}/{name}")
        };
        if layout::classify(&relative).is_some() {
            names.insert(relative);
            ensure!(names.len() <= MAX_FILES, "Backup file count exceeds limit");
        } else if prefix == "projects"
            && relative
                .strip_prefix("projects/")
                .is_some_and(|id| Uuid::parse_str(id).is_ok_and(|u| u.to_string() == id))
        {
            scan(&item.path(), &relative, names, visited)?;
        }
    }
    Ok(())
}

fn discover(root: &Path) -> Result<BTreeSet<String>> {
    let mut names = BTreeSet::new();
    for db in DATABASES {
        for suffix in ["-journal", "-wal", "-shm"] {
            ensure!(
                !exists(root, &format!("{db}{suffix}"))?,
                "Database sidecar present. Close BEAN LYF and let SQLite finish before backing up"
            );
        }
        if exists(root, db)? {
            names.insert(db.to_owned());
        }
    }
    ensure!(
        names.contains(DATABASES[0]),
        "No BEAN LYF companion database in this folder"
    );
    let mut visited = 0;
    scan(root, "", &mut names, &mut visited)?;
    for tree in layout::TREES {
        if exists(root, tree)? {
            scan(&root.join(tree), tree, &mut names, &mut visited)?;
        }
    }
    Ok(names)
}

fn write_new(file: &Path) -> Result<File> {
    let mut options = fs::OpenOptions::new();
    options.create_new(true).write(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    Ok(options.open(file)?)
}

fn transfer(source: &Path, name: &str, staging: Option<&Path>, remaining: u64) -> Result<Entry> {
    let max = limit(name)
        .context("Unsupported profile path")?
        .min(remaining);
    let path = source.join(name);
    let _pin = files::directory(path.parent().context("Missing file parent")?)?;
    let mut input = files::read(&path, max).with_context(|| {
        format!("Cannot read {name}. Check the file and close any active writer")
    })?;
    let size = input.metadata()?.len();
    let mut output = if let Some(root) = staging {
        let to = root.join(name);
        let parent = to.parent().context("Missing destination parent")?;
        let mut current = root.to_owned();
        for component in parent.strip_prefix(root)?.components() {
            current.push(component);
            if files::metadata(&current)?.is_none() {
                fs::create_dir(&current)?;
            }
        }
        let _guard = files::directory(parent)?;
        Some(write_new(&to)?)
    } else {
        None
    };
    let mut hash = Sha256::new();
    let mut bytes = 0;
    let mut buf = vec![0u8; 128 * 1024];
    loop {
        let n = input.read(&mut buf)?;
        if n == 0 {
            break;
        }
        bytes += n as u64;
        ensure!(bytes <= size, "Source grew while copying");
        hash.update(&buf[..n]);
        if let Some(out) = output.as_mut() {
            out.write_all(&buf[..n])?;
        }
    }
    if let Some(out) = output {
        out.sync_all()?;
    }
    ensure!(bytes == size, "Source changed while copying");
    Ok(Entry {
        path: name.into(),
        bytes,
        sha256: format!("{:x}", hash.finalize()),
    })
}

fn snapshot(root: &Path, staging: Option<&Path>) -> Result<Inventory> {
    let names = discover(root)?;
    let mut entries = Vec::new();
    let mut remaining = MAX_TOTAL;
    for name in names {
        let entry = transfer(root, &name, staging, remaining)?;
        remaining -= entry.bytes;
        entries.push(entry);
    }
    Ok(Inventory { schema: 1, entries })
}

fn digest(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

fn manifest(root: &Path, expected: &str) -> Result<Inventory> {
    let input = files::read(&root.join(MANIFEST), MAX_MANIFEST)?;
    let mut bytes = Vec::new();
    input.take(MAX_MANIFEST + 1).read_to_end(&mut bytes)?;
    ensure!(
        (bytes.len() as u64) <= MAX_MANIFEST && digest(&bytes) == expected,
        "Backup manifest digest differs from receipt"
    );
    let inventory: Inventory = serde_json::from_slice(&bytes)?;
    ensure!(
        inventory.schema == 1 && inventory.entries.len() <= MAX_FILES,
        "Unsupported backup version or size"
    );
    // Never use manifest strings to choose source or destination paths.
    ensure!(
        inventory == snapshot(root, None)?,
        "Profile files differ from the manifest"
    );
    Ok(inventory)
}

fn validate(root: &Path, inventory: &Inventory) -> Result<()> {
    for name in DATABASES {
        if inventory.entries.iter().any(|e| e.path == name) {
            let path = root.join(name);
            database::verify_database(&path, name)
                .with_context(|| format!("Invalid database {name}"))?;
        }
    }
    Ok(())
}

fn receipt(root: &Path, inventory: &Inventory, digest: &str) -> Receipt {
    Receipt {
        folder: root.into(),
        files: inventory.entries.len(),
        bytes: inventory.entries.iter().map(|f| f.bytes).sum(),
        manifest_sha256: digest.into(),
    }
}

pub fn verify(source: &Path, expected: &str) -> Result<Receipt> {
    let _input = files::directory(source)?;
    let inventory = manifest(source, expected)?;
    validate(source, &inventory)?;
    Ok(receipt(source, &inventory, expected))
}

fn publish(source: &Path, parent: &Path, expected: Option<&str>) -> Result<Receipt> {
    let _input = files::directory(source)?;
    let _parent = files::directory(parent)?;
    let source_real = source.canonicalize()?;
    let parent_real = parent.canonicalize()?;
    ensure!(
        !parent_real.starts_with(&source_real),
        "Select an output folder outside the source"
    );
    let original = expected.map(|hash| manifest(source, hash)).transpose()?;
    let pending = tempfile::Builder::new()
        .prefix(".bean-copy-")
        .tempdir_in(parent)?;
    let inventory = snapshot(source, Some(pending.path()))?;
    if let Some(saved) = original {
        ensure!(saved == inventory, "Backup changed while restoring");
    }
    ensure!(
        inventory == snapshot(source, None)?,
        "Source changed while copying"
    );
    validate(pending.path(), &inventory)?;
    ensure!(
        inventory == snapshot(pending.path(), None)?,
        "Staged files failed verification"
    );
    let bytes = serde_json::to_vec(&inventory)?;
    ensure!(
        (bytes.len() as u64) <= MAX_MANIFEST,
        "Manifest exceeds limit"
    );
    let hash = digest(&bytes);
    let kind = if let Some(expected) = expected {
        ensure!(hash == expected, "Unexpected manifest encoding");
        "recovered"
    } else {
        let mut output = write_new(&pending.path().join(MANIFEST))?;
        output.write_all(&bytes)?;
        output.sync_all()?;
        drop(output);
        ensure!(
            fs::read(pending.path().join(MANIFEST))? == bytes,
            "Cannot verify manifest"
        );
        "backup"
    };
    let folder = parent.join(format!("bean-{kind}-{}", Uuid::new_v4()));
    ensure!(
        !folder.try_exists()?,
        "Refusing to replace an existing directory"
    );
    fs::rename(pending.path(), &folder)?;
    Ok(receipt(&folder, &inventory, &hash))
}

pub fn backup(source: &Path, parent: &Path) -> Result<Receipt> {
    publish(source, parent, None)
}

pub fn restore(source: &Path, parent: &Path, expected: &str) -> Result<Receipt> {
    publish(source, parent, Some(expected))
}
