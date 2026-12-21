//! Local, explicitly reviewed companion artwork. No image generation happens here.
use base64::{engine::general_purpose::STANDARD, Engine as _};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::Cursor,
    path::{Path, PathBuf},
};

const MAX_PNG: u64 = 16 * 1024 * 1024;
fn hex64(s: &str) -> bool {
    s.len() == 64
        && s.bytes()
            .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
}
fn hex40(s: &str) -> bool {
    s.len() == 40
        && s.bytes()
            .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Provenance {
    prompt: String,
    model_id: String,
    model_version: String,
    model_sha256: String,
    runtime_revision: String,
    seed: i64,
    steps: i64,
    generated_unix: f64,
    brief_companion_id: Option<String>,
    reference_sha256: Option<String>,
    reference_strength: Option<f64>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct AssetManifest {
    asset_id: String,
    relative_path: String,
    sha256: String,
    width: u32,
    height: u32,
    size_bytes: u64,
    origin: String,
    provenance: Option<Provenance>,
}
struct Validated {
    bytes: Vec<u8>,
    metadata_hash: String,
    width: u32,
    height: u32,
    prompt: String,
    generated_unix: f64,
}
fn hash(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

fn asset_folder(root: &Path) -> Result<PathBuf, String> {
    crate::agent::safe_path(&root.join("ai/platform/assets/generated/laxii"))
        .map_err(|_| "Unsafe artwork path")?;
    let mut path = root.to_path_buf();
    for part in ["ai", "platform", "assets", "generated", "laxii"] {
        path.push(part);
        if path.is_symlink() {
            return Err("Artwork storage contains a symlink".into());
        }
    }
    Ok(path)
}
// The cleanup journal contains only content hashes. Recheck the manifest's
// owner, dimensions and filename before accepting a journal entry for replay.
pub(super) fn cleanup_paths(
    root: &Path,
    id: &str,
    digest: &str,
) -> anyhow::Result<(PathBuf, PathBuf)> {
    anyhow::ensure!(hex64(id) && hex64(digest), "Invalid gallery reference");
    let folder = asset_folder(root).map_err(anyhow::Error::msg)?;
    Ok((
        folder.join(format!("{id}.json")),
        folder.join(format!("{id}.png")),
    ))
}

pub(super) fn cleanup_owner(metadata: &[u8], id: &str) -> anyhow::Result<String> {
    let record: AssetManifest = serde_json::from_slice(metadata)?;
    anyhow::ensure!(
        record.asset_id == id
            && record.sha256 == id
            && record.origin == "generated-unapproved"
            && record.relative_path == format!("generated/laxii/{id}.png")
            && record.size_bytes <= MAX_PNG
            && (64..=1024).contains(&record.width)
            && (64..=1024).contains(&record.height),
        "Invalid portrait metadata"
    );
    record
        .provenance
        .and_then(|p| p.brief_companion_id)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| anyhow::anyhow!("Missing portrait owner"))
}

fn regular_bytes(path: &Path, limit: u64) -> Result<Vec<u8>, String> {
    crate::agent::safe_path(path).map_err(|_| "Unsafe artwork path")?;
    let meta = fs::symlink_metadata(path).map_err(|_| "Artwork file is missing".to_string())?;
    if !meta.file_type().is_file() || meta.len() > limit {
        return Err("Artwork is not a bounded regular file".into());
    }
    let bytes = fs::read(path).map_err(|_| "Artwork could not be read".to_string())?;
    let after =
        fs::symlink_metadata(path).map_err(|_| "Artwork moved during validation".to_string())?;
    if !after.file_type().is_file()
        || after.len() != bytes.len() as u64
        || bytes.len() as u64 > limit
    {
        return Err("Artwork changed during validation".into());
    }
    Ok(bytes)
}
fn validate(root: &Path, id: &str, companion: &str) -> Result<Validated, String> {
    if !hex64(id) {
        return Err("Invalid artwork ID".into());
    }
    let folder = asset_folder(root)?;
    let metadata = regular_bytes(&folder.join(format!("{id}.json")), 8192)?;
    let record: AssetManifest =
        serde_json::from_slice(&metadata).map_err(|_| "Invalid artwork metadata".to_string())?;
    let expected = format!("generated/laxii/{id}.png");
    if record.asset_id != id
        || record.sha256 != id
        || record.relative_path != expected
        || record.origin != "generated-unapproved"
        || record.size_bytes > MAX_PNG
        || !(64..=1024).contains(&record.width)
        || !(64..=1024).contains(&record.height)
        || record.width as u64 * record.height as u64 > 1_048_576
    {
        return Err("Artwork metadata or storage path is invalid".into());
    }
    let provenance = record
        .provenance
        .ok_or("Artwork has no verified generation provenance")?;
    match (&provenance.reference_sha256, provenance.reference_strength) {
        (None, None) => (),
        (Some(digest), Some(0.55)) if hex64(digest) => (),
        _ => return Err("Invalid reference image provenance".into()),
    }
    if provenance.brief_companion_id.as_deref() != Some(companion)
        || !hex64(&provenance.model_sha256)
        || !hex40(&provenance.runtime_revision)
        || provenance.model_id.is_empty()
        || provenance.model_id.len() > 96
        || provenance.model_version.is_empty()
        || provenance.model_version.len() > 96
        || provenance.prompt.trim().is_empty()
        || provenance.prompt.len() > 4096
        || provenance.seed < 0
        || !(1..=50).contains(&provenance.steps)
        || !provenance.generated_unix.is_finite()
        || provenance.generated_unix <= 0.0
    {
        return Err("Artwork provenance does not match the companion".into());
    }
    let image_path = folder.join(format!("{id}.png"));
    let bytes = regular_bytes(&image_path, MAX_PNG)?;
    if bytes.len() as u64 != record.size_bytes || hash(&bytes) != id {
        return Err("Artwork checksum or size changed".into());
    }
    validate_png(&bytes, Some((record.width, record.height)))?;
    Ok(Validated {
        bytes,
        metadata_hash: hash(&metadata),
        width: record.width,
        height: record.height,
        prompt: provenance.prompt,
        generated_unix: provenance.generated_unix,
    })
}

pub(crate) fn validate_png(bytes: &[u8], expected: Option<(u32, u32)>) -> Result<(), String> {
    // Enforce complete PNG structure, exact EOF and RGB/RGBA 8-bit pixels.
    if !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Err("Artwork is not PNG".into());
    }
    let mut offset = 8usize;
    let mut ended = false;
    let mut header = false;
    let mut image_data = false;
    while offset < bytes.len() {
        if bytes.len() - offset < 12 {
            return Err("Truncated PNG chunk".into());
        }
        let length = u32::from_be_bytes(bytes[offset..offset + 4].try_into().unwrap()) as usize;
        let end = offset
            .checked_add(12)
            .and_then(|x| x.checked_add(length))
            .ok_or("PNG chunk overflow")?;
        if end > bytes.len() {
            return Err("Truncated PNG chunk".into());
        }
        let kind = &bytes[offset + 4..offset + 8];
        let checksum = u32::from_be_bytes(bytes[end - 4..end].try_into().unwrap());
        if crc32fast::hash(&bytes[offset + 4..end - 4]) != checksum {
            return Err("PNG chunk checksum failed".into());
        }
        if !header && kind != b"IHDR" {
            return Err("PNG header is missing".into());
        }
        if kind == b"IHDR" {
            if header || length != 13 {
                return Err("Invalid PNG header".into());
            }
            header = true;
        } else if kind == b"IDAT" {
            image_data = true;
        } else if kind == b"IEND" {
            if !image_data || length != 0 || end != bytes.len() {
                return Err("PNG has trailing data".into());
            }
            ended = true;
        } else if kind[0] & 32 == 0 {
            return Err("Unsupported PNG critical chunk".into());
        }
        offset = end;
    }
    if !ended {
        return Err("PNG has no end marker".into());
    }
    let decoder = png::Decoder::new(Cursor::new(bytes));
    let mut reader = decoder
        .read_info()
        .map_err(|_| "PNG header failed decoding")?;
    let info = reader.info();
    if !(64..=1024).contains(&info.width)
        || !(64..=1024).contains(&info.height)
        || info.animation_control.is_some()
        || expected.is_some_and(|dims| dims != (info.width, info.height))
        || info.bit_depth != png::BitDepth::Eight
        || !matches!(info.color_type, png::ColorType::Rgb | png::ColorType::Rgba)
        || info.interlaced
    {
        return Err("PNG dimensions or encoding are unsupported".into());
    }
    let capacity = reader.output_buffer_size();
    if capacity > 4 * 1_048_576 {
        return Err("PNG decoded pixels exceed limit".into());
    }
    let mut pixels = vec![0; capacity];
    reader
        .next_frame(&mut pixels)
        .map_err(|_| "PNG pixels failed decoding")?;
    Ok(())
}

pub fn migrate(conn: &Connection) -> Result<(), String> {
    // A version marker is committed only after validating the existing and new
    // table shapes. CREATE IF NOT EXISTS alone can accept an incompatible table.
    let outcome = (|| -> Result<(), String> {
        conn.execute_batch("BEGIN IMMEDIATE;")
            .map_err(|e| e.to_string())?;
        conn.execute_batch("CREATE TABLE IF NOT EXISTS artwork_reviews (
            asset_id TEXT PRIMARY KEY, companion_id TEXT NOT NULL REFERENCES companions(id),
            metadata_sha256 TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected')),
            created_at TEXT NOT NULL, reviewed_at TEXT
        );
        CREATE TABLE IF NOT EXISTS companion_portraits (
            companion_id TEXT PRIMARY KEY REFERENCES companions(id),
            asset_id TEXT REFERENCES artwork_reviews(asset_id), revision INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS portrait_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT, companion_id TEXT NOT NULL REFERENCES companions(id),
            previous_asset_id TEXT, new_asset_id TEXT, action TEXT NOT NULL, created_at TEXT NOT NULL
        );").map_err(|e| e.to_string())?;
        for (table, required) in [
            (
                "artwork_reviews",
                &[
                    "asset_id",
                    "companion_id",
                    "metadata_sha256",
                    "status",
                    "created_at",
                    "reviewed_at",
                ][..],
            ),
            (
                "companion_portraits",
                &["companion_id", "asset_id", "revision"][..],
            ),
            (
                "portrait_history",
                &[
                    "id",
                    "companion_id",
                    "previous_asset_id",
                    "new_asset_id",
                    "action",
                    "created_at",
                ][..],
            ),
        ] {
            // Table names are constants, never interpolated from external input.
            let mut stmt = conn
                .prepare(&format!("PRAGMA table_info({table})"))
                .map_err(|e| e.to_string())?;
            let columns = stmt
                .query_map([], |r| r.get::<_, String>(1))
                .map_err(|e| e.to_string())?
                .collect::<Result<Vec<_>, _>>()
                .map_err(|e| e.to_string())?;
            if required
                .iter()
                .any(|field| !columns.iter().any(|name| name.as_str() == *field))
            {
                return Err(format!("Incompatible pre-existing artwork table: {table}"));
            }
        }
        conn.execute_batch("PRAGMA user_version = 3; COMMIT;")
            .map_err(|e| e.to_string())
    })();
    if outcome.is_err() {
        let _ = conn.execute_batch("ROLLBACK;");
    }
    outcome
}

fn exists(conn: &Connection, companion: &str) -> Result<(), String> {
    let found: bool = conn
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM companions WHERE id=?1)",
            [companion],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    if found {
        Ok(())
    } else {
        Err("Companion not found".into())
    }
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtworkSummary {
    pub asset_id: String,
    pub status: String,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtworkState {
    pub pending: Vec<ArtworkSummary>,
    pub current_asset_id: Option<String>,
    pub revision: i64,
    pub can_rollback: bool,
}

fn next_revision(current: i64) -> Result<i64, String> {
    if current < 0 {
        return Err("Portrait revision is invalid".into());
    }
    current
        .checked_add(1)
        .ok_or_else(|| "Portrait revision overflow".into())
}

fn portrait(conn: &Connection, companion: &str) -> Result<(Option<String>, i64), String> {
    conn.query_row(
        "SELECT asset_id,revision FROM companion_portraits WHERE companion_id=?1",
        [companion],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )
    .optional()
    .map_err(|e| e.to_string())
    .map(|r| r.unwrap_or((None, 0)))
}
// Generation can finish before the owner opens Gallery for the first time.
// Discover these files inside the deletion transaction too, so they cannot
// survive as unregistered proposals when the companion is removed.
pub(super) fn register_proposals(
    conn: &Connection,
    root: &Path,
    companion: &str,
    reviewing: bool,
) -> Result<(), String> {
    let folder = asset_folder(root)?;
    if folder.is_dir() {
        for (index, entry) in fs::read_dir(folder).map_err(|e| e.to_string())?.enumerate() {
            if reviewing && index >= 128 {
                return Err("Artwork library exceeds the bounded review scan".into());
            }
            let path = entry.map_err(|e| e.to_string())?.path();
            let Some(name) = path.file_name().and_then(|s| s.to_str()) else {
                continue;
            };
            let Some(id) = name.strip_suffix(".json") else {
                continue;
            };
            if !hex64(id) {
                continue;
            }
            if conn
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM artwork_reviews WHERE asset_id=?1)",
                    [id],
                    |r| r.get::<_, bool>(0),
                )
                .map_err(|e| e.to_string())?
            {
                continue;
            }
            if let Ok(image) = validate(root, id, companion) {
                // Only register validated, companion-bound proposals; a rejection is never reset.
                conn.execute(
                    "INSERT OR IGNORE INTO artwork_reviews
                    (asset_id,companion_id,metadata_sha256,status,created_at)
                    VALUES (?1,?2,?3,'pending',?4)",
                    params![id, companion, image.metadata_hash, crate::timestamp()],
                )
                .map_err(|e| e.to_string())?;
            }
        }
    }
    Ok(())
}
pub fn state(conn: &mut Connection, root: &Path, companion: &str) -> Result<ArtworkState, String> {
    exists(conn, companion)?;
    register_proposals(conn, root, companion, true)?;
    let mut stmt = conn
        .prepare(
            "SELECT asset_id,status FROM artwork_reviews
        WHERE companion_id=?1 AND status='pending' ORDER BY created_at,asset_id",
        )
        .map_err(|e| e.to_string())?;
    let pending = stmt
        .query_map([companion], |r| {
            Ok(ArtworkSummary {
                asset_id: r.get(0)?,
                status: r.get(1)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    let (current_asset_id, revision) = portrait(conn, companion)?;
    let last: Option<Option<String>> = conn
        .query_row(
            "SELECT previous_asset_id FROM portrait_history
        WHERE companion_id=?1 ORDER BY id DESC LIMIT 1",
            [companion],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    Ok(ArtworkState {
        pending,
        current_asset_id,
        revision,
        can_rollback: last.is_some(),
    })
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtworkPreview {
    pub asset_id: String,
    pub data_uri: String,
    pub width: u32,
    pub height: u32,
    pub prompt: String,
    pub generated_unix: f64,
}
pub fn preview(
    conn: &Connection,
    root: &Path,
    companion: &str,
    id: &str,
) -> Result<ArtworkPreview, String> {
    exists(conn, companion)?;
    let status: Option<(String,String)> = conn.query_row("SELECT status,metadata_sha256 FROM artwork_reviews WHERE asset_id=?1 AND companion_id=?2",
        params![id, companion], |r| Ok((r.get(0)?,r.get(1)?))).optional().map_err(|e| e.to_string())?;
    if !matches!(
        status.as_ref().map(|(s, _)| s.as_str()),
        Some("pending") | Some("approved")
    ) {
        return Err("Artwork is not eligible for preview".into());
    }
    let v = validate(root, id, companion)?;
    if status.unwrap().1 != v.metadata_hash {
        return Err("Artwork metadata changed since registration".into());
    }
    Ok(ArtworkPreview {
        asset_id: id.to_string(),
        data_uri: format!("data:image/png;base64,{}", STANDARD.encode(v.bytes)),
        width: v.width,
        height: v.height,
        prompt: v.prompt,
        generated_unix: v.generated_unix,
    })
}
pub fn current_preview(
    conn: &Connection,
    root: &Path,
    companion: &str,
) -> Result<Option<ArtworkPreview>, String> {
    exists(conn, companion)?;
    match portrait(conn, companion)?.0 {
        Some(id) => preview(conn, root, companion, &id).map(Some),
        None => Ok(None),
    }
}
pub fn approve(
    conn: &mut Connection,
    root: &Path,
    companion: &str,
    id: &str,
    expected_revision: i64,
    now: &str,
) -> Result<ArtworkState, String> {
    exists(conn, companion)?;
    let v = validate(root, id, companion)?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let (old, revision) = portrait(&tx, companion)?;
    if revision != expected_revision || revision < 0 {
        return Err("Portrait changed; reload before approving".into());
    }
    let next_revision = next_revision(revision)?;
    if let Some(ref previous) = old {
        let saved: Option<String> = tx
            .query_row(
                "SELECT metadata_sha256 FROM artwork_reviews
            WHERE asset_id=?1 AND companion_id=?2 AND status='approved'",
                params![previous, companion],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        if saved.as_deref() != Some(validate(root, previous, companion)?.metadata_hash.as_str()) {
            return Err("Previous portrait cannot be safely retained".into());
        }
    }
    let changed = tx
        .execute(
            "UPDATE artwork_reviews SET status='approved', reviewed_at=?4
        WHERE asset_id=?1 AND companion_id=?2 AND status='pending' AND metadata_sha256=?3",
            params![id, companion, v.metadata_hash, now],
        )
        .map_err(|e| e.to_string())?;
    if changed != 1 {
        return Err("Artwork was rejected, changed or already reviewed".into());
    }
    tx.execute(
        "INSERT INTO companion_portraits(companion_id,asset_id,revision) VALUES (?1,?2,?3)
        ON CONFLICT(companion_id) DO UPDATE SET asset_id=excluded.asset_id, revision=excluded.revision",
        params![companion, id, next_revision],
    )
    .map_err(|e| e.to_string())?;
    tx.execute("INSERT INTO portrait_history(companion_id,previous_asset_id,new_asset_id,action,created_at)
        VALUES (?1,?2,?3,'approve',?4)", params![companion,old,id,now]).map_err(|e| e.to_string())?;
    if validate(root, id, companion)?.metadata_hash != v.metadata_hash {
        return Err("Artwork changed during approval".into());
    }
    tx.commit().map_err(|e| e.to_string())?;
    state(conn, root, companion)
}
pub fn reject(
    conn: &mut Connection,
    root: &Path,
    companion: &str,
    id: &str,
    now: &str,
) -> Result<ArtworkState, String> {
    exists(conn, companion)?;
    if !hex64(id) {
        return Err("Invalid artwork ID".into());
    }
    let changed = conn
        .execute(
            "UPDATE artwork_reviews SET status='rejected', reviewed_at=?3
        WHERE asset_id=?1 AND companion_id=?2 AND status='pending'",
            params![id, companion, now],
        )
        .map_err(|e| e.to_string())?;
    if changed != 1 {
        return Err("Artwork was already reviewed or does not belong to companion".into());
    }
    state(conn, root, companion)
}
pub fn rollback(
    conn: &mut Connection,
    root: &Path,
    companion: &str,
    expected_revision: i64,
    now: &str,
) -> Result<ArtworkState, String> {
    exists(conn, companion)?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let (current, revision) = portrait(&tx, companion)?;
    if revision != expected_revision || revision < 1 {
        return Err("Portrait changed; reload before restoring".into());
    }
    let next_revision = next_revision(revision)?;
    let (previous, latest): (Option<String>, Option<String>) = tx
        .query_row(
            "SELECT previous_asset_id,new_asset_id
        FROM portrait_history WHERE companion_id=?1 ORDER BY id DESC LIMIT 1",
            [companion],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(|_| "No previous portrait to restore".to_string())?;
    if current != latest {
        return Err("Portrait history is stale".into());
    }
    if let Some(ref id) = previous {
        let saved: Option<String> = tx
            .query_row(
                "SELECT metadata_sha256 FROM artwork_reviews
            WHERE asset_id=?1 AND companion_id=?2 AND status='approved'",
                params![id, companion],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        if saved.as_deref() != Some(validate(root, id, companion)?.metadata_hash.as_str()) {
            return Err("Previous portrait cannot be safely restored".into());
        }
    }
    tx.execute(
        "UPDATE companion_portraits SET asset_id=?2, revision=?3 WHERE companion_id=?1",
        params![companion, previous, next_revision],
    )
    .map_err(|e| e.to_string())?;
    tx.execute("INSERT INTO portrait_history(companion_id,previous_asset_id,new_asset_id,action,created_at)
        VALUES (?1,?2,?3,'rollback',?4)", params![companion,current,previous,now]).map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    state(conn, root, companion)
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;
    // PNG bytes here are synthetic fixtures, not model-generated evidence.

    fn fixture() -> (tempfile::TempDir, Connection, String) {
        let root = tempfile::tempdir().unwrap();
        let data_dir = root.path().to_path_buf();
        let conn = crate::open_database(&data_dir).unwrap();
        conn.execute("INSERT INTO companions(id,name,appearance,personality,purpose,accent,is_active,created_at,updated_at)
            VALUES ('creature-1','Miso','fox','gentle','company','#c99b52',1,'now','now')", []).unwrap();
        conn.execute("INSERT INTO companions(id,name,appearance,personality,purpose,accent,is_active,created_at,updated_at)
            VALUES ('creature-2','Nori','cat','calm','company','#c99b52',0,'now','now')", []).unwrap();
        (root, conn, "creature-1".into())
    }
    fn png_bytes() -> Vec<u8> {
        png_with_color(128)
    }
    pub(crate) fn png_with_color(color: u8) -> Vec<u8> {
        let mut bytes = Vec::new();
        {
            let mut encoder = png::Encoder::new(&mut bytes, 64, 64);
            encoder.set_color(png::ColorType::Rgb);
            encoder.set_depth(png::BitDepth::Eight);
            let mut writer = encoder.write_header().unwrap();
            writer.write_image_data(&vec![color; 64 * 64 * 3]).unwrap();
        }
        bytes
    }
    pub(crate) fn add(root: &Path, companion: &str, bytes: &[u8]) -> String {
        let id = hash(bytes);
        let folder = asset_folder(root).unwrap();
        fs::create_dir_all(&folder).unwrap();
        fs::write(folder.join(format!("{id}.png")), bytes).unwrap();
        let document = serde_json::json!({
            "asset_id": id, "relative_path": format!("generated/laxii/{id}.png"),
            "sha256": id, "width": 64, "height": 64, "size_bytes": bytes.len(),
            "origin": "generated-unapproved", "provenance": {
                "prompt": "small cloud fox", "model_id": "sd1-test", "model_version": "1",
                "model_sha256": "a".repeat(64), "runtime_revision": "b".repeat(40),
                "seed": 42, "steps": 5, "generated_unix": 123456.0,
                "brief_companion_id": companion,
            }
        });
        fs::write(
            folder.join(format!("{id}.json")),
            serde_json::to_vec(&document).unwrap(),
        )
        .unwrap();
        id
    }
    #[test]
    fn review_approval_rejection_restart_and_rollback() {
        let (root, mut db, companion) = fixture();
        let bytes = png_bytes();
        let id = add(root.path(), &companion, &bytes);
        let pending = state(&mut db, root.path(), &companion).unwrap();
        assert_eq!(pending.pending.len(), 1);
        assert!(pending.current_asset_id.is_none());
        assert!(preview(&db, root.path(), &companion, &id)
            .unwrap()
            .data_uri
            .starts_with("data:image/png;base64,"));
        assert!(preview(&db, root.path(), "creature-2", &id).is_err());
        assert!(approve(&mut db, root.path(), "creature-2", &id, 0, "now").is_err());
        let approved = approve(&mut db, root.path(), &companion, &id, 0, "now").unwrap();
        assert_eq!(approved.current_asset_id.as_deref(), Some(id.as_str()));
        assert_eq!(approved.revision, 1);
        assert!(approve(&mut db, root.path(), &companion, &id, 1, "now").is_err());
        assert!(approve(&mut db, root.path(), &companion, &id, 0, "now").is_err());
        let old_name: String = db
            .query_row(
                "SELECT name FROM companions WHERE id='creature-1'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(old_name, "Miso");
        drop(db);
        let mut reopened = crate::open_database(root.path()).unwrap();
        assert_eq!(
            state(&mut reopened, root.path(), &companion)
                .unwrap()
                .current_asset_id
                .as_deref(),
            Some(id.as_str())
        );
        let restored = rollback(&mut reopened, root.path(), &companion, 1, "later").unwrap();
        assert!(restored.current_asset_id.is_none());
        assert_eq!(restored.revision, 2);
        assert!(rollback(&mut reopened, root.path(), &companion, 1, "later").is_err());
        let second = png_bytes()
            .into_iter()
            .enumerate()
            .map(|(i, b)| if i == 100 { b ^ 1 } else { b })
            .collect::<Vec<_>>();
        // The modified compressed PNG must fail validation, not produce a proposal.
        let invalid = add(root.path(), &companion, &second);
        assert!(validate(root.path(), &invalid, &companion).is_err());
        assert!(preview(&reopened, root.path(), &companion, &invalid).is_err());
        assert!(state(&mut reopened, root.path(), &companion)
            .unwrap()
            .pending
            .is_empty());
    }
    #[test]
    fn replacement_preserves_previous_and_rejects_stale_revision() {
        let (root, mut db, companion) = fixture();
        let first = add(root.path(), &companion, &png_bytes());
        let second = add(root.path(), &companion, &png_with_color(77));
        assert_ne!(first, second);
        assert_eq!(
            state(&mut db, root.path(), &companion)
                .unwrap()
                .pending
                .len(),
            2
        );
        approve(&mut db, root.path(), &companion, &first, 0, "first").unwrap();
        assert!(approve(&mut db, root.path(), &companion, &second, 0, "stale").is_err());
        let updated = approve(&mut db, root.path(), &companion, &second, 1, "second").unwrap();
        assert_eq!(updated.current_asset_id.as_deref(), Some(second.as_str()));
        assert_eq!(updated.revision, 2);
        assert!(asset_folder(root.path())
            .unwrap()
            .join(format!("{first}.png"))
            .exists());
        drop(db);
        let mut reopened = crate::open_database(root.path()).unwrap();
        assert_eq!(
            rollback(&mut reopened, root.path(), &companion, 2, "restore")
                .unwrap()
                .current_asset_id
                .as_deref(),
            Some(first.as_str())
        );
        assert!(preview(&reopened, root.path(), &companion, &second).is_ok());
    }
    #[test]
    fn tauri_mock_ipc_reaches_real_artwork_commands_and_sqlite() {
        use std::sync::Mutex;
        use tauri::test::{get_ipc_response, mock_builder, mock_context, noop_assets, INVOKE_KEY};
        let (root, db, companion) = fixture();
        let id = add(root.path(), &companion, &png_bytes());
        drop(db);
        let make_app = || {
            mock_builder()
                .manage(crate::AppState {
                    connection: Mutex::new(crate::open_database(root.path()).unwrap()),
                    data_dir: root.path().to_path_buf(),
                })
                .invoke_handler(tauri::generate_handler![
                    crate::artwork_state,
                    crate::artwork_preview,
                    crate::approve_artwork,
                    crate::reject_artwork,
                    crate::restore_previous_portrait,
                    crate::portrait_preview
                ])
                .build(mock_context(noop_assets()))
                .unwrap()
        };
        let call = |window: &tauri::WebviewWindow<tauri::test::MockRuntime>,
                    cmd: &str,
                    arguments: serde_json::Value|
         -> Result<serde_json::Value, serde_json::Value> {
            get_ipc_response(
                window,
                tauri::webview::InvokeRequest {
                    cmd: cmd.into(),
                    callback: tauri::ipc::CallbackFn(0),
                    error: tauri::ipc::CallbackFn(1),
                    url: if cfg!(windows) {
                        "http://tauri.localhost"
                    } else {
                        "tauri://localhost"
                    }
                    .parse()
                    .unwrap(),
                    body: tauri::ipc::InvokeBody::Json(arguments),
                    headers: Default::default(),
                    invoke_key: INVOKE_KEY.to_string(),
                },
            )
            .map(|body| body.deserialize::<serde_json::Value>().unwrap())
        };
        let app = make_app();
        let window = tauri::WebviewWindowBuilder::new(&app, "main", Default::default())
            .build()
            .unwrap();
        let pending = call(
            &window,
            "artwork_state",
            serde_json::json!({"companionId": companion}),
        )
        .unwrap();
        assert_eq!(pending["pending"][0]["assetId"], id);
        let preview = call(
            &window,
            "artwork_preview",
            serde_json::json!({"companionId": companion,"assetId": id}),
        )
        .unwrap();
        assert!(preview["dataUri"]
            .as_str()
            .unwrap()
            .starts_with("data:image/png;base64,"));
        let approved = call(
            &window,
            "approve_artwork",
            serde_json::json!({
                "companionId": companion,"assetId": id,"expectedRevision": 0
            }),
        )
        .unwrap();
        assert_eq!(approved["currentAssetId"], id);
        assert!(call(
            &window,
            "approve_artwork",
            serde_json::json!({
                "companionId": companion,"assetId": id,"expectedRevision": 0
            })
        )
        .is_err());
        let second = add(root.path(), &companion, &png_with_color(77));
        let state = call(
            &window,
            "artwork_state",
            serde_json::json!({"companionId": companion}),
        )
        .unwrap();
        assert_eq!(state["pending"][0]["assetId"], second);
        call(
            &window,
            "reject_artwork",
            serde_json::json!({"companionId": companion,"assetId": second}),
        )
        .unwrap();
        assert!(call(
            &window,
            "approve_artwork",
            serde_json::json!({
                "companionId": companion,"assetId": second,"expectedRevision": 1
            })
        )
        .is_err());
        assert_eq!(
            call(
                &window,
                "portrait_preview",
                serde_json::json!({"companionId": companion})
            )
            .unwrap()["assetId"],
            id
        );
        drop(window);
        drop(app);
        let reopened = make_app();
        let view = tauri::WebviewWindowBuilder::new(&reopened, "main", Default::default())
            .build()
            .unwrap();
        assert_eq!(
            call(
                &view,
                "artwork_state",
                serde_json::json!({"companionId": companion})
            )
            .unwrap()["currentAssetId"],
            id
        );
        assert_eq!(
            call(
                &view,
                "restore_previous_portrait",
                serde_json::json!({
                    "companionId": companion,"expectedRevision": 1
                })
            )
            .unwrap()["currentAssetId"],
            serde_json::Value::Null
        );
    }

    #[test]
    fn sqlite_failure_rolls_back_review_and_portrait_together() {
        let (root, mut db, companion) = fixture();
        let id = add(root.path(), &companion, &png_bytes());
        state(&mut db, root.path(), &companion).unwrap();
        db.execute_batch(
            "CREATE TRIGGER deny_portrait BEFORE INSERT ON companion_portraits
            BEGIN SELECT RAISE(ABORT, 'injected failure'); END;",
        )
        .unwrap();
        assert!(approve(&mut db, root.path(), &companion, &id, 0, "now").is_err());
        let status: String = db
            .query_row(
                "SELECT status FROM artwork_reviews WHERE asset_id=?1",
                [&id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(status, "pending");
        assert!(portrait(&db, &companion).unwrap().0.is_none());
        db.execute_batch("DROP TRIGGER deny_portrait").unwrap();
        assert_eq!(
            approve(&mut db, root.path(), &companion, &id, 0, "later")
                .unwrap()
                .revision,
            1
        );
    }
    #[test]
    fn two_concurrent_approvals_only_one_can_win() {
        let (root, mut db, companion) = fixture();
        let id = add(root.path(), &companion, &png_bytes());
        state(&mut db, root.path(), &companion).unwrap();
        drop(db);
        let barrier = std::sync::Arc::new(std::sync::Barrier::new(2));
        let path = root.path().to_path_buf();
        let handles = (0..2)
            .map(|_| {
                let path = path.clone();
                let id = id.clone();
                let companion = companion.clone();
                let barrier = barrier.clone();
                std::thread::spawn(move || {
                    let mut conn = crate::open_database(&path).unwrap();
                    barrier.wait();
                    approve(&mut conn, &path, &companion, &id, 0, "concurrent").is_ok()
                })
            })
            .collect::<Vec<_>>();
        assert_eq!(
            handles
                .into_iter()
                .map(|handle| handle.join().unwrap())
                .filter(|won| *won)
                .count(),
            1
        );
        let mut reopened = crate::open_database(&path).unwrap();
        assert_eq!(state(&mut reopened, &path, &companion).unwrap().revision, 1);
    }
    #[test]
    fn rejection_missing_corruption_and_symlink_never_change_portrait() {
        let (root, mut db, companion) = fixture();
        assert!(state(&mut db, root.path(), &companion)
            .unwrap()
            .pending
            .is_empty());
        assert!(preview(&db, root.path(), &companion, "../secret").is_err());
        let id = add(root.path(), &companion, &png_bytes());
        state(&mut db, root.path(), &companion).unwrap();
        reject(&mut db, root.path(), &companion, &id, "now").unwrap();
        assert!(approve(&mut db, root.path(), &companion, &id, 0, "now").is_err());
        assert!(reject(&mut db, root.path(), &companion, &id, "now").is_err());
        assert!(portrait(&db, &companion).unwrap().0.is_none());
        let file = asset_folder(root.path()).unwrap().join(format!("{id}.png"));
        assert!(file.exists()); // reject never deletes artwork
        fs::remove_file(&file).unwrap();
        assert!(validate(root.path(), &id, &companion).is_err());
        fs::write(&file, b"corrupt").unwrap();
        assert!(validate(root.path(), &id, &companion).is_err());
        assert!(approve(&mut db, root.path(), &companion, &id, 0, "now").is_err());
        assert!(preview(&db, root.path(), &companion, &"f".repeat(64)).is_err());
        #[cfg(unix)]
        {
            use std::os::unix::fs::symlink;
            fs::remove_file(&file).unwrap();
            symlink(root.path().join("outside"), &file).unwrap();
            assert!(validate(root.path(), &id, &companion).is_err());
        }
    }
    #[test]
    fn portrait_revision_increment_rejects_overflow_and_invalid_values() {
        assert_eq!(next_revision(0).unwrap(), 1);
        assert_eq!(next_revision(i64::MAX - 1).unwrap(), i64::MAX);
        assert!(next_revision(i64::MAX).unwrap_err().contains("overflow"));
        assert!(next_revision(-1).unwrap_err().contains("invalid"));
    }
}
