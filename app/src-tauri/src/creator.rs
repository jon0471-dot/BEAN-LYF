//! UCS 1.0-A local creator contracts and additive SQLite schema migration.
//! JSON payloads are versioned by the shared TypeScript contract. This module creates
//! persistence foundations only; it does not create media or claim AI inference.

use rusqlite::Connection;

const REQUIRED_COLUMNS: &[(&str, &[&str])] = &[
    (
        "creator_characters",
        &[
            "id",
            "schema_version",
            "name",
            "kind",
            "profile_json",
            "current_version",
            "created_at",
            "updated_at",
        ],
    ),
    (
        "creator_character_versions",
        &[
            "character_id",
            "version",
            "profile_snapshot_json",
            "review_state",
            "created_at",
            "approved_at",
        ],
    ),
    (
        "creator_assets",
        &[
            "id",
            "schema_version",
            "character_id",
            "origin",
            "relative_path",
            "media_type",
            "byte_length",
            "sha256",
            "width",
            "height",
            "prompt_or_edit_notes",
            "source_asset_ids_json",
            "provenance_json",
            "review_state",
            "created_at",
        ],
    ),
    (
        "creator_briefs",
        &[
            "id",
            "schema_version",
            "character_id",
            "brief_json",
            "review_state",
            "created_at",
            "updated_at",
        ],
    ),
    (
        "creator_asset_consents",
        &[
            "asset_id",
            "consent_version",
            "consented_at",
            "permission_confirmed",
        ],
    ),
    (
        "creator_character_references",
        &["character_id", "asset_id", "ordinal"],
    ),
    (
        "creator_asset_sources",
        &["asset_id", "source_asset_id", "ordinal"],
    ),
];

fn verify_table_shapes(conn: &Connection) -> Result<(), String> {
    for (table, required) in REQUIRED_COLUMNS {
        let mut statement = conn
            .prepare(&format!("PRAGMA table_info({table})"))
            .map_err(|error| error.to_string())?;
        let columns = statement
            .query_map([], |row| row.get::<_, String>(1))
            .map_err(|error| error.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|error| error.to_string())?;
        if required
            .iter()
            .any(|field| !columns.iter().any(|name| name.as_str() == *field))
        {
            return Err(format!("Incompatible pre-existing creator table: {table}"));
        }
    }
    Ok(())
}

pub fn migrate(conn: &Connection) -> Result<(), String> {
    conn.execute_batch("BEGIN IMMEDIATE;")
        .map_err(|error| error.to_string())?;
    let outcome = (|| -> Result<(), String> {
        conn.execute_batch(
            r#"
            CREATE TABLE IF NOT EXISTS creator_characters (
                id TEXT PRIMARY KEY NOT NULL CHECK(length(id) BETWEEN 1 AND 128),
                schema_version INTEGER NOT NULL CHECK(schema_version = 1),
                name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 80),
                kind TEXT NOT NULL CHECK(kind IN ('animal','creature','fictional','human_avatar')),
                profile_json TEXT NOT NULL CHECK(json_valid(profile_json)
                    AND json_type(profile_json) = 'object'
                    AND json_extract(profile_json, '$.schemaVersion') = 1),
                current_version INTEGER NOT NULL DEFAULT 1 CHECK(current_version >= 1),
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS creator_character_versions (
                character_id TEXT NOT NULL REFERENCES creator_characters(id) ON DELETE CASCADE,
                version INTEGER NOT NULL CHECK(version >= 1),
                profile_snapshot_json TEXT NOT NULL CHECK(json_valid(profile_snapshot_json)
                    AND json_type(profile_snapshot_json) = 'object'
                    AND json_extract(profile_snapshot_json, '$.schemaVersion') = 1),
                review_state TEXT NOT NULL CHECK(review_state IN
                    ('draft','pending_review','approved','rejected','archived')),
                created_at TEXT NOT NULL,
                approved_at TEXT,
                PRIMARY KEY(character_id, version),
                CHECK((review_state = 'approved' AND approved_at IS NOT NULL)
                    OR (review_state <> 'approved' AND approved_at IS NULL))
            );

            CREATE TABLE IF NOT EXISTS creator_assets (
                id TEXT PRIMARY KEY NOT NULL CHECK(length(id) BETWEEN 1 AND 128),
                schema_version INTEGER NOT NULL CHECK(schema_version = 1),
                character_id TEXT NOT NULL REFERENCES creator_characters(id) ON DELETE CASCADE,
                origin TEXT NOT NULL CHECK(origin IN ('user_import','local_generated','edited','bundled')),
                relative_path TEXT NOT NULL UNIQUE CHECK(
                    length(relative_path) BETWEEN 1 AND 512
                    AND substr(relative_path,1,1) <> '/'
                    AND instr(relative_path, char(92)) = 0
                    AND instr(relative_path, ':') = 0
                    AND instr(relative_path, char(0)) = 0
                    AND relative_path <> '..'
                    AND relative_path <> '.'
                    AND relative_path NOT LIKE '../%'
                    AND relative_path NOT LIKE './%'
                    AND instr(relative_path, '/../') = 0
                    AND instr(relative_path, '/./') = 0
                    AND substr(relative_path, -3) <> '/..'
                    AND substr(relative_path, -2) <> '/.'
                ),
                media_type TEXT NOT NULL CHECK(media_type IN
                    ('image/png','image/jpeg','image/webp','image/svg+xml')),
                byte_length INTEGER NOT NULL CHECK(byte_length BETWEEN 1 AND 67108864),
                sha256 TEXT NOT NULL CHECK(length(sha256) = 64 AND sha256 NOT GLOB '*[^0-9a-f]*'),
                width INTEGER NOT NULL CHECK(width BETWEEN 1 AND 8192),
                height INTEGER NOT NULL CHECK(height BETWEEN 1 AND 8192),
                prompt_or_edit_notes TEXT CHECK(prompt_or_edit_notes IS NULL OR length(prompt_or_edit_notes) <= 4096),
                source_asset_ids_json TEXT NOT NULL DEFAULT '[]' CHECK(
                    json_valid(source_asset_ids_json) AND json_type(source_asset_ids_json) = 'array'),
                provenance_json TEXT CHECK(provenance_json IS NULL OR
                    (json_valid(provenance_json) AND json_type(provenance_json) = 'object')),
                review_state TEXT NOT NULL CHECK(review_state IN
                    ('draft','pending_review','approved','rejected','archived')),
                created_at TEXT NOT NULL,
                CHECK(width * height <= 40000000),
                CHECK(origin <> 'local_generated' OR provenance_json IS NOT NULL),
                CHECK(origin <> 'edited' OR json_array_length(source_asset_ids_json) > 0)
            );

            CREATE TABLE IF NOT EXISTS creator_briefs (
                id TEXT PRIMARY KEY NOT NULL CHECK(length(id) BETWEEN 1 AND 128),
                schema_version INTEGER NOT NULL CHECK(schema_version = 1),
                character_id TEXT REFERENCES creator_characters(id) ON DELETE SET NULL,
                brief_json TEXT NOT NULL CHECK(json_valid(brief_json)
                    AND json_type(brief_json) = 'object'
                    AND json_extract(brief_json, '$.schemaVersion') = 1),
                review_state TEXT NOT NULL CHECK(review_state IN
                    ('draft','pending_review','approved','rejected','archived')),
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS creator_asset_consents (
                asset_id TEXT PRIMARY KEY NOT NULL REFERENCES creator_assets(id) ON DELETE CASCADE,
                consent_version TEXT NOT NULL CHECK(length(consent_version) BETWEEN 1 AND 64),
                consented_at TEXT NOT NULL,
                permission_confirmed INTEGER NOT NULL CHECK(permission_confirmed = 1)
            );

            CREATE TABLE IF NOT EXISTS creator_character_references (
                character_id TEXT NOT NULL REFERENCES creator_characters(id) ON DELETE CASCADE,
                asset_id TEXT NOT NULL REFERENCES creator_assets(id) ON DELETE CASCADE,
                ordinal INTEGER NOT NULL CHECK(ordinal >= 0),
                PRIMARY KEY(character_id, asset_id),
                UNIQUE(character_id, ordinal)
            );

            CREATE TABLE IF NOT EXISTS creator_asset_sources (
                asset_id TEXT NOT NULL REFERENCES creator_assets(id) ON DELETE CASCADE,
                source_asset_id TEXT NOT NULL REFERENCES creator_assets(id) ON DELETE RESTRICT,
                ordinal INTEGER NOT NULL CHECK(ordinal >= 0),
                PRIMARY KEY(asset_id, source_asset_id),
                UNIQUE(asset_id, ordinal),
                CHECK(asset_id <> source_asset_id)
            );

            CREATE INDEX IF NOT EXISTS creator_assets_by_character
                ON creator_assets(character_id, created_at);
            CREATE INDEX IF NOT EXISTS creator_briefs_by_state
                ON creator_briefs(review_state, updated_at);
            CREATE INDEX IF NOT EXISTS creator_versions_by_character
                ON creator_character_versions(character_id, version DESC);
            "#,
        )
        .map_err(|error| error.to_string())?;

        verify_table_shapes(conn)?;

        conn.execute_batch(
            r#"
            CREATE TRIGGER IF NOT EXISTS creator_asset_origin_is_immutable
            BEFORE UPDATE OF origin ON creator_assets
            WHEN NEW.origin <> OLD.origin
            BEGIN
                SELECT RAISE(ABORT, 'asset origin is immutable');
            END;

            CREATE TRIGGER IF NOT EXISTS creator_reference_same_character
            BEFORE INSERT ON creator_character_references
            WHEN (SELECT character_id FROM creator_assets WHERE id = NEW.asset_id) <> NEW.character_id
                OR (SELECT review_state FROM creator_assets WHERE id = NEW.asset_id) <> 'approved'
            BEGIN
                SELECT RAISE(ABORT, 'reference asset must be approved and belong to the same character');
            END;

            CREATE TRIGGER IF NOT EXISTS creator_reference_human_consent
            BEFORE INSERT ON creator_character_references
            WHEN (SELECT kind FROM creator_characters WHERE id = NEW.character_id) = 'human_avatar'
                AND (SELECT origin FROM creator_assets WHERE id = NEW.asset_id) = 'user_import'
                AND NOT EXISTS (SELECT 1 FROM creator_asset_consents WHERE asset_id = NEW.asset_id
                    AND permission_confirmed = 1)
            BEGIN
                SELECT RAISE(ABORT, 'human image ownership or permission confirmation is required');
            END;

            CREATE TRIGGER IF NOT EXISTS creator_asset_source_same_character
            BEFORE INSERT ON creator_asset_sources
            WHEN (SELECT character_id FROM creator_assets WHERE id = NEW.asset_id)
                <> (SELECT character_id FROM creator_assets WHERE id = NEW.source_asset_id)
            BEGIN
                SELECT RAISE(ABORT, 'source assets must belong to the same character');
            END;

            CREATE TRIGGER IF NOT EXISTS creator_asset_approval_human_consent
            BEFORE UPDATE OF review_state ON creator_assets
            WHEN NEW.review_state = 'approved'
                AND (SELECT kind FROM creator_characters WHERE id = NEW.character_id) = 'human_avatar'
                AND NEW.origin = 'user_import'
                AND NOT EXISTS (SELECT 1 FROM creator_asset_consents WHERE asset_id = NEW.id
                    AND permission_confirmed = 1)
            BEGIN
                SELECT RAISE(ABORT, 'human image ownership or permission confirmation is required');
            END;

            PRAGMA user_version = 4;
            COMMIT;
            "#,
        )
        .map_err(|error| error.to_string())
    })();

    if outcome.is_err() {
        let _ = conn.execute_batch("ROLLBACK;");
    }
    outcome
}

#[cfg(test)]
mod tests {
    use super::migrate;
    use rusqlite::Connection;

    fn seed_human_avatar_asset(conn: &Connection, asset_id: &str, review_state: &str) {
        conn.execute(
            "INSERT INTO creator_characters
             (id,schema_version,name,kind,profile_json,current_version,created_at,updated_at)
             VALUES ('human-owner',1,'Owner Avatar','human_avatar',?1,1,'created','updated')",
            [r#"{"schemaVersion":1}"#],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO creator_assets
             (id,schema_version,character_id,origin,relative_path,media_type,byte_length,sha256,width,height,source_asset_ids_json,review_state,created_at)
             VALUES (?1,1,'human-owner','user_import',?2,'image/png',1024,?3,512,512,'[]',?4,'created')",
            rusqlite::params![
                asset_id,
                format!("characters/human-owner/assets/{asset_id}.png"),
                "a".repeat(64),
                review_state
            ],
        )
        .unwrap();
    }

    #[test]
    fn migration_is_additive_idempotent_and_preserves_companions() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE companions(id TEXT PRIMARY KEY, name TEXT NOT NULL);
             INSERT INTO companions(id,name) VALUES ('existing-owner','Miso');
             PRAGMA user_version = 3;",
        )
        .unwrap();

        migrate(&conn).unwrap();
        migrate(&conn).unwrap();

        let version: i64 = conn
            .query_row("PRAGMA user_version", [], |row| row.get(0))
            .unwrap();
        let count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM companions WHERE id='existing-owner' AND name='Miso'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(version, 4);
        assert_eq!(count, 1);

        let tables: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type='table'
                 AND name IN ('creator_characters','creator_character_versions','creator_assets',
                    'creator_briefs','creator_asset_consents','creator_character_references','creator_asset_sources')",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(tables, 7);
    }

    #[test]
    fn malformed_existing_creator_table_fails_without_advancing_schema_version() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE creator_assets(id TEXT PRIMARY KEY);
             PRAGMA user_version = 3;",
        )
        .unwrap();

        assert!(migrate(&conn).is_err());
        let version: i64 = conn
            .query_row("PRAGMA user_version", [], |row| row.get(0))
            .unwrap();
        let characters_table: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='creator_characters'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(version, 3);
        assert_eq!(characters_table, 0);
    }

    #[test]
    fn human_avatar_user_import_requires_explicit_consent_before_approval() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("PRAGMA foreign_keys = ON;").unwrap();
        migrate(&conn).unwrap();
        seed_human_avatar_asset(&conn, "human-pending", "pending_review");

        let denied = conn
            .execute(
                "UPDATE creator_assets SET review_state='approved' WHERE id='human-pending'",
                [],
            )
            .unwrap_err();
        assert!(denied
            .to_string()
            .contains("human image ownership or permission confirmation is required"));

        conn.execute(
            "INSERT INTO creator_asset_consents(asset_id,consent_version,consented_at,permission_confirmed)
             VALUES ('human-pending','v1','consented',1)",
            [],
        )
        .unwrap();
        conn.execute(
            "UPDATE creator_assets SET review_state='approved' WHERE id='human-pending'",
            [],
        )
        .unwrap();
        let state: String = conn
            .query_row(
                "SELECT review_state FROM creator_assets WHERE id='human-pending'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(state, "approved");
    }

    #[test]
    fn human_avatar_reference_requires_consent_and_asset_origin_is_immutable() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("PRAGMA foreign_keys = ON;").unwrap();
        migrate(&conn).unwrap();
        seed_human_avatar_asset(&conn, "human-approved", "approved");

        let denied = conn
            .execute(
                "INSERT INTO creator_character_references(character_id,asset_id,ordinal)
                 VALUES ('human-owner','human-approved',0)",
                [],
            )
            .unwrap_err();
        assert!(denied
            .to_string()
            .contains("human image ownership or permission confirmation is required"));

        conn.execute(
            "INSERT INTO creator_asset_consents(asset_id,consent_version,consented_at,permission_confirmed)
             VALUES ('human-approved','v1','consented',1)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO creator_character_references(character_id,asset_id,ordinal)
             VALUES ('human-owner','human-approved',0)",
            [],
        )
        .unwrap();
        assert!(conn
            .execute(
                "UPDATE creator_assets SET origin='bundled' WHERE id='human-approved'",
                [],
            )
            .is_err());
    }
}
