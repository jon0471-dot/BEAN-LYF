//! Read-only validation of a closed, staged profile. No migrations, extensions
//! or SQL from the backup manifest run during validation.
use anyhow::{ensure, Context, Result};
use rusqlite::{config::DbConfig, Connection, OpenFlags};
use std::{collections::BTreeMap, fs, path::Path};

pub(crate) const DATABASES: [&str; 3] = [
    "bean-lyf.sqlite3",
    "ai/platform/bean-ai.sqlite3",
    "ai/platform/brain-v1.sqlite3",
];

// Version introducing the table, SQL name and required columns. Additional
// legacy columns are permitted, like the desktop's additive migrations.
type Table = (u32, &'static str, &'static str);
const COMPANION: &[Table] = &[
    (1, "companions", "id name appearance personality purpose accent is_active created_at updated_at"),
    (1, "activity", "id companion_id kind summary created_at"),
    (1, "settings", "key value updated_at"),
    (2, "companion_state", "companion_id resting interaction_count last_interacted_at updated_at"),
    (3, "artwork_reviews", "asset_id companion_id metadata_sha256 status created_at reviewed_at"),
    (3, "companion_portraits", "companion_id asset_id revision"),
    (3, "portrait_history", "id companion_id previous_asset_id new_asset_id action created_at"),
    (4, "creator_characters", "id schema_version name kind profile_json current_version created_at updated_at"),
    (4, "creator_character_versions", "character_id version profile_snapshot_json review_state created_at approved_at"),
    (4, "creator_assets", "id schema_version character_id origin relative_path media_type byte_length sha256 width height prompt_or_edit_notes source_asset_ids_json provenance_json review_state created_at"),
    (4, "creator_briefs", "id schema_version character_id brief_json review_state created_at updated_at"),
    (4, "creator_asset_consents", "asset_id consent_version consented_at permission_confirmed"),
    (4, "creator_character_references", "character_id asset_id ordinal"),
    (4, "creator_asset_sources", "asset_id source_asset_id ordinal"),
    (4, "companion_life", "companion_id state_json updated_at"),
    (4, "collection_adoptions", "preset_id companion_id favorite"),
    // Optional for all earlier schema versions. Validate them whenever present.
    (u32::MAX, "pet_profiles", "companion_id config image revision archived hidden"),
    (u32::MAX, "pet_turns", "id companion_id question answer created_at"),
    (u32::MAX, "studio_sessions", "id companion_id title data revision updated_at"),
    (u32::MAX, "pet_art_cleanup", "asset_id manifest_digest"),
];
const MEMORY: &[Table] = &[
    (
        0,
        "conversation_messages",
        "message_id conversation_id role content created_unix",
    ),
    // Older Python profiles do not have the Rust job table.
    (
        1,
        "native_jobs_v1",
        "id specialist started outcome elapsed_ms",
    ),
];
const KNOWLEDGE: &[Table] = &[
    (1, "sources", "hash dataset version acquired manifest"),
    (
        1,
        "records",
        "id source row_hash body_hash owner purpose searchable quality title body vector raw",
    ),
    (1, "keywords", "id title body"),
    (
        1,
        "checkpoints",
        "id task manifest weights accuracy created",
    ),
    (1, "releases", "seq task id previous changed"),
];

fn immutable(path: &Path) -> Result<Connection> {
    // SQLite can create -shm and -wal files on a read-only WAL connection.
    // immutable=1 is safe only for the caller's closed, sidecar-free copies.
    for suffix in ["-shm", "-wal", "-journal"] {
        let mut sibling = path.as_os_str().to_owned();
        sibling.push(suffix);
        ensure!(
            matches!(fs::symlink_metadata(sibling), Err(e) if e.kind()==std::io::ErrorKind::NotFound),
            "Unexpected database sidecar"
        );
    }
    let name = path.to_str().context("Invalid database path encoding")?;
    #[cfg(windows)]
    let name = {
        let disk = name.strip_prefix(r"\\?\").unwrap_or(name);
        ensure!(
            disk.as_bytes().first().is_some_and(u8::is_ascii_alphabetic)
                && matches!(disk.get(1..3), Some(":\\") | Some(":/"))
                && !disk[3..].contains(':'),
            "Expected a local drive database"
        );
        format!("/{}", disk.replace('\\', "/"))
    };
    let escaped = name
        .replace('%', "%25")
        .replace('?', "%3F")
        .replace('#', "%23");
    let db = Connection::open_with_flags(
        format!("file:{escaped}?mode=ro&immutable=1"),
        OpenFlags::SQLITE_OPEN_READ_ONLY
            | OpenFlags::SQLITE_OPEN_NOFOLLOW
            | OpenFlags::SQLITE_OPEN_URI,
    )?;
    db.set_db_config(DbConfig::SQLITE_DBCONFIG_DEFENSIVE, true)?;
    db.set_db_config(DbConfig::SQLITE_DBCONFIG_TRUSTED_SCHEMA, false)?;
    db.set_db_config(DbConfig::SQLITE_DBCONFIG_ENABLE_TRIGGER, false)?;
    db.set_db_config(DbConfig::SQLITE_DBCONFIG_ENABLE_VIEW, false)?;
    db.execute_batch("PRAGMA query_only=ON; PRAGMA cell_size_check=ON;")?;
    Ok(db)
}

pub(crate) fn verify_database(path: &Path, relative: &str) -> Result<()> {
    crate::files::local(path)?;
    let _parents = crate::files::directory(path.parent().context("Expected database folder")?)?;
    let guard = crate::files::read(path, u64::MAX)?;
    ensure!(guard.metadata()?.len() >= 512, "Invalid database file");
    let db = immutable(path)?;
    let version: u32 = db.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    let contract = match relative {
        s if s == DATABASES[0] && (1..=4).contains(&version) => COMPANION,
        s if s == DATABASES[1] && version == 0 => MEMORY,
        s if s == DATABASES[2] && version == 1 => KNOWLEDGE,
        _ => anyhow::bail!("Unexpected profile database or unsupported schema version"),
    };
    let mut triggers =
        db.prepare("SELECT name,tbl_name FROM main.sqlite_schema WHERE type='trigger'")?;
    let mut rows = triggers.query([])?;
    while let Some(row) = rows.next()? {
        let name: String = row.get(0)?;
        let table: String = row.get(1)?;
        // The creator has five integrity triggers. None run while validating.
        ensure!(
            version == 4
                && matches!(
                    (name.as_str(), table.as_str()),
                    (
                        "creator_asset_origin_is_immutable"
                            | "creator_asset_approval_human_consent",
                        "creator_assets"
                    ) | (
                        "creator_reference_same_character" | "creator_reference_human_consent",
                        "creator_character_references"
                    ) | (
                        "creator_asset_source_same_character",
                        "creator_asset_sources"
                    )
                ),
            "Unexpected database trigger"
        );
    }
    let tables = db
        .prepare("PRAGMA main.table_list")?
        .query_map([], |r| Ok((r.get(1)?, r.get(2)?)))?
        .collect::<rusqlite::Result<BTreeMap<String, String>>>()?;
    for (name, kind) in &tables {
        ensure!(kind != "view", "Unexpected database view");
        if kind == "virtual" {
            let sql: String = db.query_row(
                "SELECT sql FROM main.sqlite_schema WHERE type='table' AND name=?1",
                [name],
                |r| r.get(0),
            )?;
            let compact: String = sql.split_ascii_whitespace().collect();
            ensure!(
                relative == DATABASES[2]
                    && name == "keywords"
                    && compact.eq_ignore_ascii_case(
                        "CREATEVIRTUALTABLEkeywordsUSINGfts5(idUNINDEXED,title,body)"
                    ),
                "Unexpected virtual table"
            );
        }
    }
    for &(since, name, columns) in contract {
        if since > version && !tables.contains_key(name) {
            continue;
        }
        let kind = if name == "keywords" {
            "virtual"
        } else {
            "table"
        };
        ensure!(
            tables.get(name).is_some_and(|k| k == kind),
            "Missing or invalid {name} table"
        );
        // Only hardcoded identifiers above are interpolated into these SQL statements.
        let actual = db
            .prepare(&format!("PRAGMA main.table_info({name})"))?
            .query_map([], |r| r.get(1))?
            .collect::<rusqlite::Result<Vec<String>>>()?;
        ensure!(
            columns
                .split_ascii_whitespace()
                .all(|field| actual.iter().any(|found| found == field)),
            "Missing columns in {name}"
        );
    }
    let integrity: String = db.query_row("PRAGMA integrity_check(1)", [], |r| r.get(0))?;
    ensure!(integrity == "ok", "Database integrity check failed");
    ensure!(
        !db.prepare("PRAGMA foreign_key_check")?.exists([])?,
        "Database foreign key check failed"
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn companion(path: &Path) {
        let db = Connection::open(path).unwrap();
        db.execute_batch("PRAGMA journal_mode=WAL;
            CREATE TABLE companions(id TEXT PRIMARY KEY,name,appearance,personality,purpose,accent,is_active,created_at,updated_at);
            CREATE TABLE activity(id,companion_id REFERENCES companions(id),kind,summary,created_at);
            CREATE TABLE settings(key,value,updated_at);
            PRAGMA user_version=1;").unwrap();
    }

    #[test]
    fn closed_wal_is_unchanged_and_invalid_versions_and_orphans_fail() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("a # %23 தமிழ்.sqlite3");
        companion(&path);
        let original = fs::read(&path).unwrap();
        verify_database(&path, DATABASES[0]).unwrap();
        assert_eq!(fs::read(&path).unwrap(), original);
        assert_eq!(fs::read_dir(root.path()).unwrap().count(), 1);
        assert!(verify_database(&path, DATABASES[2]).is_err());
        for sql in ["PRAGMA user_version=5", "PRAGMA user_version=4",
            "PRAGMA user_version=1; PRAGMA foreign_keys=OFF; INSERT INTO activity(companion_id) VALUES('absent')"] {
            Connection::open(&path).unwrap().execute_batch(sql).unwrap();
            assert!(verify_database(&path,DATABASES[0]).is_err());
        }
    }

    #[test]
    fn rejects_malformed_optional_pet_tables() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("app.sqlite3");
        companion(&path);
        verify_database(&path, DATABASES[0]).unwrap();
        Connection::open(&path)
            .unwrap()
            .execute_batch("CREATE TABLE pet_turns(id,companion_id,question,answer,created_at)")
            .unwrap();
        verify_database(&path, DATABASES[0]).unwrap();
        Connection::open(&path)
            .unwrap()
            .execute_batch("CREATE TABLE pet_art_cleanup(asset_id)")
            .unwrap();
        assert!(verify_database(&path, DATABASES[0]).is_err());
    }

    #[test]
    fn rejects_linked_corrupt_or_unexpected_active_schema() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("app.sqlite3");
        companion(&path);
        let linked = root.path().join("alias.sqlite3");
        fs::hard_link(&path, &linked).unwrap();
        assert!(verify_database(&linked, DATABASES[0]).is_err());
        fs::remove_file(linked).unwrap();
        Connection::open(&path).unwrap().execute_batch(
            "CREATE TRIGGER foreign_trigger AFTER INSERT ON activity BEGIN SELECT custom_function(); END;"
        ).unwrap();
        assert!(verify_database(&path, DATABASES[0]).is_err());
        fs::write(&path, [0_u8; 4096]).unwrap();
        assert!(verify_database(&path, DATABASES[0]).is_err());
    }

    #[test]
    fn memory_accepts_legacy_messages_but_rejects_substitutes_and_sidecars() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("memory.sqlite3");
        Connection::open(&path).unwrap().execute_batch(
            "CREATE TABLE conversation_messages(message_id,conversation_id,role,content,created_unix);").unwrap();
        verify_database(&path, DATABASES[1]).unwrap();
        let sidecar = path.with_extension("sqlite3-wal");
        fs::write(&sidecar, []).unwrap();
        assert!(verify_database(&path, DATABASES[1]).is_err());
        fs::remove_file(sidecar).unwrap();
        Connection::open(&path)
            .unwrap()
            .execute_batch(
                "ALTER TABLE conversation_messages RENAME TO shadow_messages;
             CREATE VIEW conversation_messages AS SELECT * FROM shadow_messages;",
            )
            .unwrap();
        assert!(verify_database(&path, DATABASES[1]).is_err());
    }

    #[test]
    fn knowledge_requires_the_search_index() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("brain.sqlite3");
        Connection::open(&path).unwrap().execute_batch(
            "PRAGMA user_version=1;
             CREATE TABLE sources(hash,dataset,version,acquired,manifest);
             CREATE TABLE records(id,source,row_hash,body_hash,owner,purpose,searchable,quality,title,body,vector,raw);
             CREATE VIRTUAL TABLE keywords USING fts5(id UNINDEXED,title,body);
             CREATE TABLE checkpoints(id,task,manifest,weights,accuracy,created);
             CREATE TABLE releases(seq,task,id,previous,changed);").unwrap();
        verify_database(&path, DATABASES[2]).unwrap();
        Connection::open(&path)
            .unwrap()
            .execute_batch("DROP TABLE keywords; CREATE TABLE keywords(id,title,body);")
            .unwrap();
        assert!(verify_database(&path, DATABASES[2]).is_err());
    }
}
