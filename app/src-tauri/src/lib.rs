use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::Mutex,
};

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
#[cfg(desktop)]
use tauri::{webview::WebviewWindowBuilder, WebviewUrl};
use tauri::{AppHandle, Manager, State};
use uuid::Uuid;
mod artwork;
mod collection;
mod creator;
mod creator_store;
mod desktop_control;
mod expressions;
mod pet_chat;
mod pet_desktop;
mod pet_life;
mod pets;
mod studio_sessions;

mod agent;
mod hardware;
#[cfg(test)]
mod legacy_protocol;
mod recovery;

const AI_ALLOWED_METHODS: &[&str] = &[
    "status",
    "specialists.list",
    "chat.start",
    "specialist.chat.start",
    "chat.poll",
    "chat.cancel",
    "chat.close",
    "history.list",
    "history.get",
    "history.delete",
    "context.clear",
    "creation.propose",
    "image.generate.start",
    "image.poll",
    "image.cancel",
    "image.close",
];
struct AppState {
    connection: Mutex<Connection>,
    data_dir: PathBuf,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Companion {
    id: String,
    name: String,
    appearance: String,
    personality: String,
    purpose: String,
    accent: String,
    is_active: bool,
    created_at: String,
    updated_at: String,
    resting: bool,
    interaction_count: u64,
    last_interacted_at: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CompanionDraft {
    name: String,
    appearance: String,
    personality: String,
    purpose: String,
    accent: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct LocalStatus {
    app_version: &'static str,
    data_directory: String,
    database_file: String,
    companion_count: usize,
    companion_always_on_top: bool,
}

fn timestamp() -> String {
    time::OffsetDateTime::now_utc()
        .format(time::macros::format_description!(
            "[year]-[month]-[day]T[hour]:[minute]:[second].[subsecond digits:3]Z"
        ))
        .expect("UTC time is representable")
}

fn bounded_text(value: String, field: &str, max_chars: usize) -> Result<String, String> {
    let value = value.trim().to_string();
    if value.is_empty() {
        return Err(format!("{field} cannot be empty"));
    }
    if value.chars().count() > max_chars {
        return Err(format!(
            "{field} is too long (maximum {max_chars} characters)"
        ));
    }
    Ok(value)
}

fn validate_accent(value: String) -> Result<String, String> {
    let value = value.trim();
    let bytes = value.as_bytes();
    if bytes.len() != 7 || bytes[0] != b'#' || !bytes[1..].iter().all(u8::is_ascii_hexdigit) {
        return Err("accent must be a six-digit hex colour".to_string());
    }
    Ok(value.to_ascii_lowercase())
}

/// Validate the minimum column contract for an existing SQLite table.
/// Callers must pass only hard-coded schema identifiers, never user input.
pub(crate) fn validate_required_columns(
    connection: &Connection,
    table: &str,
    required: &[&str],
) -> Result<(), String> {
    let mut statement = connection
        .prepare(&format!("PRAGMA table_info({table})"))
        .map_err(|error| error.to_string())?;
    let columns = statement
        .query_map([], |row| row.get::<_, String>(1))
        .map_err(|error| error.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|error| error.to_string())?;
    let missing = required
        .iter()
        .filter(|column| !columns.iter().any(|found| found.as_str() == **column))
        .copied()
        .collect::<Vec<_>>();
    if !missing.is_empty() {
        return Err(format!(
            "Incompatible SQLite table '{table}'; missing required columns: {}",
            missing.join(", ")
        ));
    }
    Ok(())
}

fn open_database(data_dir: &Path) -> Result<Connection, Box<dyn std::error::Error>> {
    agent::safe_path(data_dir)?;
    fs::create_dir_all(data_dir)?;
    for suffix in ["", "-journal", "-wal", "-shm"] {
        agent::safe_path(&data_dir.join(format!("bean-lyf.sqlite3{suffix}")))?;
    }
    let database_path = data_dir.join("bean-lyf.sqlite3");
    let connection = Connection::open_with_flags(
        database_path,
        rusqlite::OpenFlags::default() | rusqlite::OpenFlags::SQLITE_OPEN_NOFOLLOW,
    )?;
    connection.execute_batch("PRAGMA trusted_schema=OFF;")?;
    let schema_version: i64 = connection.query_row("PRAGMA user_version", [], |row| row.get(0))?;
    if schema_version > 4 {
        return Err(
            format!("Database schema {schema_version} is newer than this app supports").into(),
        );
    }
    connection.execute_batch(
        "
        PRAGMA foreign_keys = ON;
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS companions (
            id TEXT PRIMARY KEY NOT NULL,
            name TEXT NOT NULL,
            appearance TEXT NOT NULL,
            personality TEXT NOT NULL,
            purpose TEXT NOT NULL,
            accent TEXT NOT NULL,
            is_active INTEGER NOT NULL DEFAULT 0 CHECK (is_active IN (0, 1)),
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE UNIQUE INDEX IF NOT EXISTS one_active_companion
          ON companions(is_active) WHERE is_active = 1;
        CREATE TABLE IF NOT EXISTS activity (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            companion_id TEXT,
            kind TEXT NOT NULL,
            summary TEXT NOT NULL,
            created_at TEXT NOT NULL,
            FOREIGN KEY (companion_id) REFERENCES companions(id) ON DELETE SET NULL
        );
        CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY NOT NULL,
            value TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS companion_state (
            companion_id TEXT PRIMARY KEY NOT NULL,
            resting INTEGER NOT NULL DEFAULT 0 CHECK (resting IN (0, 1)),
            interaction_count INTEGER NOT NULL DEFAULT 0 CHECK (interaction_count >= 0),
            last_interacted_at TEXT,
            updated_at TEXT NOT NULL,
            FOREIGN KEY (companion_id) REFERENCES companions(id) ON DELETE CASCADE
        );
        ",
    )?;

    // CREATE TABLE IF NOT EXISTS does not validate an older table with the same
    // name. Check core table contracts before advancing any schema version.
    for (table, required) in [
        (
            "companions",
            &[
                "id",
                "name",
                "appearance",
                "personality",
                "purpose",
                "accent",
                "is_active",
                "created_at",
                "updated_at",
            ][..],
        ),
        (
            "activity",
            &["id", "companion_id", "kind", "summary", "created_at"][..],
        ),
        ("settings", &["key", "value", "updated_at"][..]),
        (
            "companion_state",
            &[
                "companion_id",
                "resting",
                "interaction_count",
                "last_interacted_at",
                "updated_at",
            ][..],
        ),
    ] {
        validate_required_columns(&connection, table, required)?;
    }

    if schema_version < 2 {
        connection.execute_batch("PRAGMA user_version = 2;")?;
    }
    if schema_version < 3 {
        artwork::migrate(&connection)?;
    }
    collection::migrate(&connection)?;
    pet_life::migrate(&connection)?;
    creator::migrate(&connection)?;
    pets::install(&connection)?;
    pet_chat::install(&connection)?;
    studio_sessions::install(&connection)?;
    if pets::cleanup(&connection, data_dir).is_err() {
        eprintln!("Some deleted pet artwork is still awaiting verified cleanup.");
    }
    Ok(connection)
}

fn read_companions(connection: &Connection) -> Result<Vec<Companion>, String> {
    let mut statement = connection
        .prepare(
            "SELECT c.id, c.name, c.appearance, c.personality, c.purpose, c.accent, c.is_active,
                    c.created_at, c.updated_at, COALESCE(s.resting, 0), COALESCE(s.interaction_count, 0),
                    s.last_interacted_at
             FROM companions c LEFT JOIN companion_state s ON s.companion_id = c.id
             WHERE NOT EXISTS (SELECT 1 FROM pet_profiles p WHERE p.companion_id=c.id AND p.archived=1)
             ORDER BY c.is_active DESC, c.updated_at DESC"
        )
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([], |row| {
            Ok(Companion {
                id: row.get(0)?,
                name: row.get(1)?,
                appearance: row.get(2)?,
                personality: row.get(3)?,
                purpose: row.get(4)?,
                accent: row.get(5)?,
                is_active: row.get::<_, i64>(6)? == 1,
                created_at: row.get(7)?,
                updated_at: row.get(8)?,
                resting: row.get::<_, i64>(9)? == 1,
                interaction_count: row.get::<_, i64>(10)? as u64,
                last_interacted_at: row.get(11)?,
            })
        })
        .map_err(|error| error.to_string())?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn list_companions(state: State<'_, AppState>) -> Result<Vec<Companion>, String> {
    let connection = state
        .connection
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    read_companions(&connection)
}

#[tauri::command]
fn active_companion(state: State<'_, AppState>) -> Result<Option<Companion>, String> {
    let connection = state
        .connection
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    connection
        .query_row(
            "SELECT c.id, c.name, c.appearance, c.personality, c.purpose, c.accent, c.is_active,
                    c.created_at, c.updated_at, COALESCE(s.resting, 0), COALESCE(s.interaction_count, 0),
                    s.last_interacted_at
             FROM companions c LEFT JOIN companion_state s ON s.companion_id = c.id
             WHERE c.is_active = 1 LIMIT 1",
            [],
            |row| {
                Ok(Companion {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    appearance: row.get(2)?,
                    personality: row.get(3)?,
                    purpose: row.get(4)?,
                    accent: row.get(5)?,
                    is_active: row.get::<_, i64>(6)? == 1,
                    created_at: row.get(7)?,
                    updated_at: row.get(8)?,
                    resting: row.get::<_, i64>(9)? == 1,
                    interaction_count: row.get::<_, i64>(10)? as u64,
                    last_interacted_at: row.get(11)?,
                })
            },
        )
        .optional()
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn save_companion(draft: CompanionDraft, state: State<'_, AppState>) -> Result<Companion, String> {
    let name = bounded_text(draft.name, "name", 48)?;
    let appearance = bounded_text(draft.appearance, "appearance", 1200)?;
    let personality = bounded_text(draft.personality, "personality", 500)?;
    let purpose = bounded_text(draft.purpose, "purpose", 500)?;
    let accent = validate_accent(draft.accent)?;
    let id = Uuid::new_v4().to_string();
    let now = timestamp();

    let mut connection = state
        .connection
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    let transaction = connection
        .transaction()
        .map_err(|error| error.to_string())?;
    let existing: i64 = transaction
        .query_row(
            "SELECT COUNT(*) FROM companions WHERE is_active=1",
            [],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())?;
    let is_active = existing == 0;
    transaction
        .execute(
            "INSERT INTO companions
             (id, name, appearance, personality, purpose, accent, is_active, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)",
            params![
                id,
                name,
                appearance,
                personality,
                purpose,
                accent,
                (if is_active { 1_i64 } else { 0_i64 }),
                now
            ],
        )
        .map_err(|error| error.to_string())?;
    transaction
        .execute(
            "INSERT INTO activity (companion_id, kind, summary, created_at)
             VALUES (?1, 'companion.created', ?2, ?3)",
            params![
                id,
                format!("{name} was added to your companion library"),
                now
            ],
        )
        .map_err(|error| error.to_string())?;
    transaction.commit().map_err(|error| error.to_string())?;

    Ok(Companion {
        id,
        name,
        appearance,
        personality,
        purpose,
        accent,
        is_active,
        created_at: now.clone(),
        updated_at: now,
        resting: false,
        interaction_count: 0,
        last_interacted_at: None,
    })
}

fn set_resting_state(connection: &mut Connection, id: &str, resting: bool) -> Result<(), String> {
    let transaction = connection
        .transaction()
        .map_err(|error| error.to_string())?;
    let exists: bool = transaction
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM companions WHERE id = ?1)",
            params![id],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())?;
    if !exists {
        return Err("companion not found".to_string());
    }
    let previous: Option<i64> = transaction
        .query_row(
            "SELECT resting FROM companion_state WHERE companion_id = ?1",
            params![id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|error| error.to_string())?;
    let was_resting = previous.unwrap_or(0) == 1;
    let now = timestamp();
    transaction.execute(
        "INSERT INTO companion_state (companion_id, resting, interaction_count, last_interacted_at, updated_at)
         VALUES (?1, ?2, 0, NULL, ?3)
         ON CONFLICT(companion_id) DO UPDATE SET resting = excluded.resting, updated_at = excluded.updated_at",
        params![id, if resting { 1_i64 } else { 0_i64 }, now],
    ).map_err(|error| error.to_string())?;
    if was_resting != resting {
        let summary = if resting {
            "Companion entered rest mode"
        } else {
            "Companion left rest mode"
        };
        transaction.execute(
            "INSERT INTO activity (companion_id, kind, summary, created_at) VALUES (?1, 'companion.resting', ?2, ?3)",
            params![id, summary, now],
        ).map_err(|error| error.to_string())?;
    }
    transaction.commit().map_err(|error| error.to_string())
}

fn record_interaction_state(connection: &mut Connection, id: &str) -> Result<(), String> {
    let transaction = connection
        .transaction()
        .map_err(|error| error.to_string())?;
    let exists: bool = transaction
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM companions WHERE id = ?1)",
            params![id],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())?;
    if !exists {
        return Err("companion not found".to_string());
    }
    let now = timestamp();
    transaction.execute(
        "INSERT INTO companion_state (companion_id, resting, interaction_count, last_interacted_at, updated_at)
         VALUES (?1, 0, 1, ?2, ?2)
         ON CONFLICT(companion_id) DO UPDATE SET
           resting = 0,
           interaction_count = CASE
             WHEN companion_state.interaction_count < 9223372036854775807
             THEN companion_state.interaction_count + 1
             ELSE companion_state.interaction_count
           END,
           last_interacted_at = excluded.last_interacted_at,
           updated_at = excluded.updated_at",
        params![id, now],
    ).map_err(|error| error.to_string())?;
    transaction.execute(
        "INSERT INTO activity (companion_id, kind, summary, created_at) VALUES (?1, 'companion.interaction', 'Companion received a hello or pet interaction', ?2)",
        params![id, now],
    ).map_err(|error| error.to_string())?;
    transaction.commit().map_err(|error| error.to_string())
}

#[tauri::command]
fn set_companion_resting(
    id: String,
    resting: bool,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let mut connection = state
        .connection
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    set_resting_state(&mut connection, &id, resting)
}

#[tauri::command]
fn record_companion_interaction(id: String, state: State<'_, AppState>) -> Result<(), String> {
    let mut connection = state
        .connection
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    record_interaction_state(&mut connection, &id)
}

const PREVIOUS_COMPANION: &str = "collection.previous_companion_id";

fn activate_companion(tx: &rusqlite::Transaction<'_>, id: &str) -> Result<(), String> {
    let archived: bool = tx
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM pet_profiles WHERE companion_id=?1 AND archived=1)",
            [id],
            |row| row.get(0),
        )
        .map_err(|e| e.to_string())?;
    if archived {
        return Err("Restore this pet in Pet Manager before activating it".into());
    }
    tx.execute(
        "UPDATE pet_profiles SET hidden=0,revision=revision+1 WHERE companion_id=?1 AND hidden=1",
        [id],
    )
    .map_err(|e| e.to_string())?;
    let exists: bool = tx
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM companions WHERE id=?1)",
            [id],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    if !exists {
        return Err("Companion not found".into());
    }
    let previous: Option<String> = tx
        .query_row("SELECT id FROM companions WHERE is_active=1", [], |r| {
            r.get(0)
        })
        .optional()
        .map_err(|e| e.to_string())?;
    if previous.as_deref() == Some(id) {
        return Ok(());
    }
    if let Some(old) = previous {
        tx.execute(
            "INSERT INTO settings(key,value,updated_at) VALUES (?1,?2,?3)
            ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at",
            params![PREVIOUS_COMPANION, old, timestamp()],
        )
        .map_err(|e| e.to_string())?;
    }
    tx.execute("UPDATE companions SET is_active=0 WHERE is_active=1", [])
        .map_err(|e| e.to_string())?;
    tx.execute(
        "UPDATE companions SET is_active=1,updated_at=?2 WHERE id=?1",
        params![id, timestamp()],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

fn refresh_floating(app: &AppHandle) {
    if let Some(widget) = app.get_webview_window("companion") {
        #[cfg(desktop)]
        let _ = companion_window::set_layout(&widget, false, "auto");
        let _ = widget.eval("window.location.reload()");
    }
}

#[tauri::command]
fn set_active_companion(
    id: String,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<(), String> {
    let mut db = state
        .connection
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    let tx = db.transaction().map_err(|e| e.to_string())?;
    activate_companion(&tx, &id)?;
    tx.commit().map_err(|e| e.to_string())?;
    drop(db);
    refresh_floating(&app);
    Ok(())
}

#[tauri::command]
fn restore_previous_companion(state: State<'_, AppState>, app: AppHandle) -> Result<(), String> {
    let mut db = state
        .connection
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    let tx = db.transaction().map_err(|e| e.to_string())?;
    let previous: String = tx
        .query_row(
            "SELECT value FROM settings WHERE key=?1",
            [PREVIOUS_COMPANION],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?
        .ok_or("No previous companion to restore")?;
    activate_companion(&tx, &previous)?;
    tx.commit().map_err(|e| e.to_string())?;
    drop(db);
    refresh_floating(&app);
    Ok(())
}

#[tauri::command]
fn list_free_creatures(
    state: State<'_, AppState>,
) -> Result<Vec<collection::CollectionEntry>, String> {
    let db = state
        .connection
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    collection::list(&db)
}

#[tauri::command]
fn adopt_free_creature(
    preset_id: String,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<(), String> {
    let mut db = state
        .connection
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    let tx = db.transaction().map_err(|e| e.to_string())?;
    let id = collection::adopt(&tx, &preset_id, &timestamp())?;
    activate_companion(&tx, &id)?;
    tx.commit().map_err(|e| e.to_string())?;
    drop(db);
    refresh_floating(&app);
    Ok(())
}

#[tauri::command]
fn favorite_free_creature(
    preset_id: String,
    favorite: bool,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let db = state
        .connection
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    collection::favorite(&db, &preset_id, favorite)
}

#[tauri::command]
fn artwork_state(
    companion_id: String,
    state: State<'_, AppState>,
) -> Result<artwork::ArtworkState, String> {
    let mut db = state
        .connection
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    artwork::state(&mut db, &state.data_dir, &companion_id)
}
#[tauri::command]
fn artwork_preview(
    companion_id: String,
    asset_id: String,
    state: State<'_, AppState>,
) -> Result<artwork::ArtworkPreview, String> {
    let db = state
        .connection
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    artwork::preview(&db, &state.data_dir, &companion_id, &asset_id)
}
#[tauri::command]
fn portrait_preview(
    companion_id: String,
    state: State<'_, AppState>,
) -> Result<Option<artwork::ArtworkPreview>, String> {
    let db = state
        .connection
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    artwork::current_preview(&db, &state.data_dir, &companion_id)
}
#[tauri::command]
fn approve_artwork(
    companion_id: String,
    asset_id: String,
    expected_revision: i64,
    state: State<'_, AppState>,
) -> Result<artwork::ArtworkState, String> {
    let mut db = state
        .connection
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    artwork::approve(
        &mut db,
        &state.data_dir,
        &companion_id,
        &asset_id,
        expected_revision,
        &timestamp(),
    )
}
#[tauri::command]
fn reject_artwork(
    companion_id: String,
    asset_id: String,
    state: State<'_, AppState>,
) -> Result<artwork::ArtworkState, String> {
    let mut db = state
        .connection
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    artwork::reject(
        &mut db,
        &state.data_dir,
        &companion_id,
        &asset_id,
        &timestamp(),
    )
}
#[tauri::command]
fn restore_previous_portrait(
    companion_id: String,
    expected_revision: i64,
    state: State<'_, AppState>,
) -> Result<artwork::ArtworkState, String> {
    let mut db = state
        .connection
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    artwork::rollback(
        &mut db,
        &state.data_dir,
        &companion_id,
        expected_revision,
        &timestamp(),
    )
}

#[tauri::command]
fn creator_list_characters(state: State<'_, AppState>) -> Result<Vec<serde_json::Value>, String> {
    let db = state
        .connection
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    creator_store::list_characters(&db)
}

#[tauri::command]
fn creator_get_character(
    id: String,
    state: State<'_, AppState>,
) -> Result<Option<serde_json::Value>, String> {
    let db = state
        .connection
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    creator_store::get_character(&db, &id)
}

#[tauri::command]
fn creator_save_character(
    profile: serde_json::Value,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let mut db = state
        .connection
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    creator_store::save_character(&mut db, &profile)
}

#[tauri::command]
fn creator_list_character_versions(
    character_id: String,
    state: State<'_, AppState>,
) -> Result<Vec<serde_json::Value>, String> {
    let db = state
        .connection
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    creator_store::list_versions(&db, &character_id)
}

#[tauri::command]
fn creator_review_character_version(
    character_id: String,
    version: i64,
    outcome: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let db = state
        .connection
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    creator_store::review_version(&db, &character_id, version, &outcome)
}

#[tauri::command]
fn creator_restore_character_version(
    character_id: String,
    version: i64,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let mut db = state
        .connection
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    creator_store::restore_version(&mut db, &character_id, version)
}

#[tauri::command]
fn creator_save_brief(
    brief: serde_json::Value,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let mut db = state
        .connection
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    creator_store::save_brief(&mut db, &brief)
}

#[tauri::command]
fn creator_list_briefs(state: State<'_, AppState>) -> Result<Vec<serde_json::Value>, String> {
    let db = state
        .connection
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    creator_store::list_briefs(&db)
}

#[tauri::command]
fn creator_delete_brief(id: String, state: State<'_, AppState>) -> Result<(), String> {
    let db = state
        .connection
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    creator_store::delete_brief(&db, &id)
}

#[tauri::command]
fn local_status(state: State<'_, AppState>) -> Result<LocalStatus, String> {
    let (companions, on_top) = {
        let connection = state
            .connection
            .lock()
            .map_err(|_| "database lock poisoned".to_string())?;
        let companions = read_companions(&connection)?;
        #[cfg(desktop)]
        let on_top = companion_on_top(&connection);
        #[cfg(not(desktop))]
        let on_top = false;
        (companions, on_top)
    };
    Ok(LocalStatus {
        app_version: env!("CARGO_PKG_VERSION"),
        data_directory: state.data_dir.to_string_lossy().into_owned(),
        database_file: "bean-lyf.sqlite3".to_string(),
        companion_count: companions.len(),
        companion_always_on_top: on_top,
    })
}

struct RemoveFileOnDrop {
    path: PathBuf,
    armed: bool,
}

impl RemoveFileOnDrop {
    fn new(path: PathBuf) -> Self {
        Self { path, armed: true }
    }

    fn disarmed(path: PathBuf) -> Self {
        Self { path, armed: false }
    }

    fn arm(&mut self) {
        self.armed = true;
    }

    fn disarm(&mut self) {
        self.armed = false;
    }
}

impl Drop for RemoveFileOnDrop {
    fn drop(&mut self) {
        if self.armed {
            let _ = fs::remove_file(&self.path);
        }
    }
}

fn sync_backup_directory(directory: &Path) -> Result<(), String> {
    #[cfg(unix)]
    fs::File::open(directory)
        .and_then(|file| file.sync_all())
        .map_err(|error| format!("Could not flush backup directory metadata: {error}"))?;

    #[cfg(not(unix))]
    let _ = directory;

    Ok(())
}

/// Publish a fully written and verified file without replacing an existing backup.
/// The source and destination are in the same directory, so the hard link is atomic.
fn publish_pending_backup(pending: &Path, destination: &Path) -> Result<(), String> {
    publish_pending_backup_with(pending, destination, sync_backup_directory)
}

fn publish_pending_backup_with<F>(
    pending: &Path,
    destination: &Path,
    mut sync_directory: F,
) -> Result<(), String>
where
    F: FnMut(&Path) -> Result<(), String>,
{
    let parent = destination
        .parent()
        .ok_or_else(|| "Backup destination has no parent directory".to_string())?;
    let mut published = RemoveFileOnDrop::disarmed(destination.to_path_buf());

    fs::hard_link(pending, destination)
        .map_err(|error| format!("Could not publish backup without overwriting: {error}"))?;
    published.arm();

    if let Err(error) = sync_directory(parent) {
        drop(published);
        let _ = sync_directory(parent);
        return Err(error);
    }

    if let Err(error) = fs::remove_file(pending) {
        drop(published);
        let _ = sync_directory(parent);
        return Err(format!(
            "Could not remove temporary backup after publication: {error}"
        ));
    }

    if let Err(error) = sync_directory(parent) {
        drop(published);
        let _ = sync_directory(parent);
        return Err(error);
    }

    published.disarm();
    Ok(())
}

/// Write backup bytes to a private staging file, flush them, then atomically publish.
fn write_backup_file_with<F, S>(
    backup_dir: &Path,
    file_name: &str,
    write: F,
    sync: S,
) -> Result<PathBuf, String>
where
    F: FnOnce(&mut fs::File) -> std::io::Result<()>,
    S: FnOnce(&fs::File) -> std::io::Result<()>,
{
    let name = Path::new(file_name);
    if file_name.is_empty()
        || name.components().count() != 1
        || name.file_name() != Some(name.as_os_str())
    {
        return Err("Backup filename must be a single safe path component".to_string());
    }

    fs::create_dir_all(backup_dir).map_err(|error| error.to_string())?;
    let destination = backup_dir.join(name);
    let pending = backup_dir.join(format!(".{file_name}.{}.pending", Uuid::new_v4()));
    let _pending_cleanup = RemoveFileOnDrop::new(pending.clone());

    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&pending)
        .map_err(|error| format!("Could not create temporary backup: {error}"))?;
    write(&mut file).map_err(|error| format!("Could not write temporary backup: {error}"))?;
    sync(&file).map_err(|error| format!("Could not flush temporary backup: {error}"))?;
    drop(file);

    publish_pending_backup(&pending, &destination)?;
    Ok(destination)
}

fn write_backup_file(backup_dir: &Path, file_name: &str, bytes: &[u8]) -> Result<PathBuf, String> {
    write_backup_file_with(
        backup_dir,
        file_name,
        |file| file.write_all(bytes),
        |file| file.sync_all(),
    )
}

fn verify_and_publish_database_snapshot(pending: &Path, destination: &Path) -> Result<(), String> {
    let verification = Connection::open(pending)
        .map_err(|error| format!("Could not open temporary database snapshot: {error}"))?;
    let integrity: String = verification
        .query_row("PRAGMA integrity_check", [], |row| row.get(0))
        .map_err(|error| format!("Could not verify temporary database snapshot: {error}"))?;
    if integrity != "ok" {
        return Err(format!(
            "Database snapshot integrity check failed: {integrity}"
        ));
    }
    drop(verification);

    fs::OpenOptions::new()
        .read(true)
        .write(true)
        .open(pending)
        .and_then(|file| file.sync_all())
        .map_err(|error| format!("Could not flush database snapshot to disk: {error}"))?;

    publish_pending_backup(pending, destination)
}

#[tauri::command]
fn create_database_snapshot(connection: &Connection, backup_dir: &Path) -> Result<PathBuf, String> {
    fs::create_dir_all(backup_dir).map_err(|error| error.to_string())?;
    let stamp = time::OffsetDateTime::now_utc()
        .format(time::macros::format_description!(
            "[year][month][day]-[hour][minute][second]-[subsecond digits:9]"
        ))
        .map_err(|e| e.to_string())?;
    let unique = Uuid::new_v4();
    let file_name = format!("bean-lyf-database-{stamp}-{unique}.sqlite3");
    let path = backup_dir.join(&file_name);
    let pending = backup_dir.join(format!(".{file_name}.{unique}.pending"));
    let _pending_cleanup = RemoveFileOnDrop::new(pending.clone());
    let destination = pending
        .to_str()
        .ok_or_else(|| "Database backup path is not valid UTF-8".to_string())?;

    // VACUUM INTO captures committed WAL data. It writes only to a private staging
    // file; the final backup path appears only after integrity and durability checks.
    connection
        .execute("VACUUM INTO ?1", [destination])
        .map_err(|error| format!("Could not create database snapshot: {error}"))?;

    verify_and_publish_database_snapshot(&pending, &path)?;
    Ok(path)
}

#[tauri::command]
fn create_local_database_backup(state: State<'_, AppState>) -> Result<String, String> {
    let connection = state
        .connection
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    let path =
        create_database_snapshot(&connection, &recovery::backup_directory(&state.data_dir)?)?;
    Ok(path.to_string_lossy().into_owned())
}

fn companion_backup_package(companions: Vec<Companion>) -> Result<Vec<u8>, String> {
    let package = serde_json::json!({
        "format": "bean-lyf-companions",
        "version": 1,
        "createdAt": timestamp(),
        "companions": companions
    });
    serde_json::to_vec_pretty(&package).map_err(|error| error.to_string())
}

#[tauri::command]
fn create_companion_backup(state: State<'_, AppState>) -> Result<String, String> {
    let companions = {
        let connection = state
            .connection
            .lock()
            .map_err(|_| "database lock poisoned".to_string())?;
        read_companions(&connection)?
    };
    let backup_dir = recovery::backup_directory(&state.data_dir)?;
    let stamp = time::OffsetDateTime::now_utc()
        .format(time::macros::format_description!(
            "[year][month][day]-[hour][minute][second]-[subsecond digits:9]"
        ))
        .map_err(|e| e.to_string())?;
    let file_name = format!("companions-{stamp}-{}.json", Uuid::new_v4());
    let bytes = companion_backup_package(companions)?;
    let path = write_backup_file(&backup_dir, &file_name, &bytes)?;
    Ok(path.to_string_lossy().into_owned())
}

#[cfg(desktop)]
mod companion_window;

#[cfg(desktop)]
const COMPANION_POSITION: &str = "companion.window.position";
#[cfg(desktop)]
const COMPANION_TOP: &str = "companion.window.always_on_top";

#[cfg(desktop)]
fn companion_position(db: &Connection) -> Option<(i32, i32)> {
    let value: String = db
        .query_row(
            "SELECT value FROM settings WHERE key=?1",
            [COMPANION_POSITION],
            |r| r.get(0),
        )
        .optional()
        .ok()??;
    let [x, y]: [i32; 2] = serde_json::from_str(&value).ok()?;
    ((-20000..=20000).contains(&x) && (-20000..=20000).contains(&y)).then_some((x, y))
}

#[cfg(desktop)]
fn companion_on_top(db: &Connection) -> bool {
    db.query_row(
        "SELECT value FROM settings WHERE key=?1",
        [COMPANION_TOP],
        |r| r.get::<_, String>(0),
    )
    .optional()
    .ok()
    .flatten()
    .as_deref()
        != Some("false")
}

#[cfg(desktop)]
#[tauri::command]
fn set_companion_always_on_top(
    enabled: bool,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let window = app
        .get_webview_window("companion")
        .ok_or("Companion window is not open")?;
    window
        .set_always_on_top(enabled)
        .map_err(|e| e.to_string())?;
    state
        .connection
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?
        .execute(
            "INSERT INTO settings(key,value,updated_at) VALUES (?1,?2,?3)
            ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at",
            params![COMPANION_TOP, enabled.to_string(), timestamp()],
        )
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(not(desktop))]
#[tauri::command]
fn set_companion_always_on_top(
    _enabled: bool,
    _app: AppHandle,
    _state: State<'_, AppState>,
) -> Result<(), String> {
    Err("Floating companion window controls are desktop-only".to_string())
}

#[cfg(desktop)]
#[tauri::command]
async fn open_companion_window(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    show_companion_window(app, state, false)
}

#[cfg(desktop)]
fn show_companion_window(
    app: AppHandle,
    state: State<'_, AppState>,
    at_sign_in: bool,
) -> Result<(), String> {
    let (position, size, on_top) = {
        let db = state
            .connection
            .lock()
            .map_err(|_| "database lock poisoned".to_string())?;
        if !at_sign_in {
            db.execute("UPDATE pet_profiles SET hidden=0,revision=revision+1 WHERE hidden=1 AND archived=0 AND companion_id IN (SELECT id FROM companions WHERE is_active=1)", [])
                .map_err(|e|e.to_string())?;
        }
        (
            companion_position(&db),
            companion_window::saved_size(&db),
            companion_on_top(&db),
        )
    };
    if let Some(window) = app.get_webview_window("companion") {
        if at_sign_in {
            return Ok(());
        }
        window
            .set_ignore_cursor_events(false)
            .map_err(|e| e.to_string())?;
        companion_window::set_layout(&window, false, "auto")?;
        window.show().map_err(|error| error.to_string())?;
        window
            .set_always_on_top(on_top)
            .map_err(|error| error.to_string())?;
        window.set_focus().map_err(|error| error.to_string())?;
        window
            .eval("window.location.reload()")
            .map_err(|error| error.to_string())?;
        return Ok(());
    }
    companion_window::prepare(&app)?;
    let window =
        WebviewWindowBuilder::new(&app, "companion", WebviewUrl::App("companion.html".into()))
            .title("BEAN LYF Companion")
            .visible(false)
            .focused(!at_sign_in)
            .inner_size(size.width, size.height)
            .min_inner_size(280.0, 320.0)
            .resizable(true)
            .decorations(false)
            .transparent(true)
            .always_on_top(on_top)
            .skip_taskbar(true)
            .shadow(false)
            .build()
            .map_err(|error| error.to_string())?;
    if let Err(error) = companion_window::restore(&window, position, size) {
        let _ = window.close();
        return Err(error);
    }
    window.show().map_err(|error| error.to_string())
}

#[cfg(not(desktop))]
#[tauri::command]
async fn open_companion_window(_app: AppHandle, _state: State<'_, AppState>) -> Result<(), String> {
    Err("The floating companion window is a desktop feature".to_string())
}

#[tauri::command]
fn set_companion_layout(
    window: tauri::WebviewWindow,
    expanded: bool,
    side: String,
) -> Result<String, String> {
    #[cfg(desktop)]
    {
        companion_window::set_layout(&window, expanded, &side)
    }
    #[cfg(not(desktop))]
    {
        let _ = (window, expanded, side);
        Err("Floating windows require the desktop app".into())
    }
}

#[tauri::command]
fn set_companion_click_through(window: tauri::WebviewWindow, enabled: bool) -> Result<(), String> {
    #[cfg(desktop)]
    {
        if window.label() != "companion" {
            return Err("Only the companion window can change click-through".into());
        }
        window
            .set_ignore_cursor_events(enabled)
            .map_err(|e| e.to_string())
    }
    #[cfg(not(desktop))]
    {
        let _ = (window, enabled);
        Err("Floating windows require the desktop app".into())
    }
}

#[cfg(desktop)]
#[tauri::command]
fn open_main_window(app: AppHandle, page: Option<String>) -> Result<(), String> {
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "main window not found".to_string())?;
    window.show().map_err(|error| error.to_string())?;
    window.unminimize().map_err(|error| error.to_string())?;
    window.set_focus().map_err(|error| error.to_string())?;
    // Only fixed built-in navigation is allowed; no page string becomes executable JS.
    let event = match page.as_deref() {
        Some("riishe") => Some("window.dispatchEvent(new Event('bean-open-riishe'))"),
        Some("desktop") => Some("window.dispatchEvent(new Event('bean-open-desktop'))"),
        Some("settings") => Some("window.dispatchEvent(new Event('bean-open-settings'))"),
        Some("pets") => Some("window.dispatchEvent(new Event('bean-open-pets'))"),
        Some("create") => Some("window.dispatchEvent(new Event('bean-open-create'))"),
        Some("pet-settings") => Some("window.dispatchEvent(new Event('bean-edit-pet'))"),
        Some("pet-delete") => Some("window.dispatchEvent(new Event('bean-delete-pet'))"),
        _ => None,
    };
    if let Some(script) = event {
        window.eval(script).map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[cfg(not(desktop))]
#[tauri::command]
fn open_main_window(_app: AppHandle, _page: Option<String>) -> Result<(), String> {
    Err("Main-window focusing is managed by the mobile operating system".to_string())
}

#[cfg(desktop)]
#[tauri::command]
fn close_companion_window(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("companion") {
        window.close().map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[cfg(not(desktop))]
#[tauri::command]
fn close_companion_window(_app: AppHandle) -> Result<(), String> {
    Err("The floating companion window is a desktop feature".to_string())
}

#[tauri::command]
fn pet_life_state(
    companion_id: String,
    state: State<'_, AppState>,
) -> Result<pet_life::PetLifeSnapshot, String> {
    let connection = state
        .connection
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    pet_life::snapshot(&connection, &companion_id)
}

#[tauri::command]
fn pet_life_action(
    companion_id: String,
    action: String,
    item: Option<String>,
    target_companion_id: Option<String>,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<pet_life::PetLifeSnapshot, String> {
    let mut connection = state
        .connection
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    let snapshot = pet_life::interact(
        &connection,
        &companion_id,
        &action,
        item.as_deref(),
        target_companion_id.as_deref(),
    )?;
    if action == "nap" || action == "wake" {
        set_resting_state(&mut connection, &companion_id, action == "nap")?;
        if let Some(window) = app.get_webview_window("companion") {
            window
                .eval("window.location.reload()")
                .map_err(|error| error.to_string())?;
        }
    }
    Ok(snapshot)
}

#[tauri::command]
fn set_pet_routine(
    companion_id: String,
    wake_hour: u8,
    sleep_hour: u8,
    play_minutes: u8,
    state: State<'_, AppState>,
) -> Result<pet_life::PetLifeSnapshot, String> {
    let connection = state
        .connection
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    pet_life::set_routine(
        &connection,
        &companion_id,
        wake_hour,
        sleep_hour,
        play_minutes,
    )
}

#[tauri::command]
fn set_pet_home_theme(
    companion_id: String,
    theme: String,
    state: State<'_, AppState>,
) -> Result<pet_life::PetLifeSnapshot, String> {
    let connection = state
        .connection
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    pet_life::set_home_theme(&connection, &companion_id, &theme)
}

fn desktop_builder(isolated: Option<PathBuf>) -> tauri::Builder<tauri::Wry> {
    let builder = tauri::Builder::default()
        .setup(move |app| {
            let data_dir = match isolated {
                Some(dir) => dir,
                None => app.path().app_data_dir()?,
            };
            // Tauri's Android getDataDir returns the package root, not filesDir.
            // Resolve only Android's owner-user alias. The package directory
            // itself and all its children still pass safe_path and NOFOLLOW.
            #[cfg(target_os = "android")]
            let data_dir = if data_dir.parent() == Some(Path::new("/data/user/0")) {
                let base = fs::canonicalize("/data/user/0")?;
                if base != Path::new("/data/data") && base != Path::new("/data/user/0") {
                    return Err("Unexpected Android storage alias".into());
                }
                base.join(data_dir.file_name().ok_or("Missing package name")?)
            } else {
                data_dir
            };
            let connection = open_database(&data_dir)?;
            app.manage(agent::Runtime::new(&data_dir)?);
            app.manage(AppState {
                connection: Mutex::new(connection),
                data_dir,
            });
            #[cfg(windows)]
            pet_desktop::setup(app);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            pets::pet_ids,
            pets::pet_profile,
            pets::pet_save,
            pets::pet_action,
            pets::pet_notifications,
            pet_chat::pet_chat_turn,
            pet_chat::pet_chat_stop,
            pet_chat::pet_chat_history,
            pet_chat::pet_chat_clear,
            studio_sessions::studio_store,
            studio_sessions::studio_publish,
            studio_sessions::studio_model,
            studio_sessions::studio_load,
            studio_sessions::studio_list,
            studio_sessions::studio_delete,
            pet_desktop::pet_desktop_settings,
            pet_desktop::pet_desktop_update,
            pet_desktop::pet_desktop_step,
            pet_desktop::pet_desktop_perch,
            pet_desktop::pet_desktop_behind,
            list_companions,
            active_companion,
            save_companion,
            set_active_companion,
            restore_previous_companion,
            list_free_creatures,
            adopt_free_creature,
            favorite_free_creature,
            set_companion_resting,
            record_companion_interaction,
            local_status,
            create_companion_backup,
            create_local_database_backup,
            open_companion_window,
            open_main_window,
            close_companion_window,
            set_companion_always_on_top,
            expressions::expression_cues,
            set_companion_layout,
            set_companion_click_through,
            desktop_control::desktop_action,
            desktop_control::plan::desktop_plan,
            desktop_control::plan::desktop_run_plan,
            desktop_control::desktop_stop,
            desktop_control::desktop_pause,
            desktop_control::desktop_resume,
            pet_life_state,
            pet_life_action,
            set_pet_routine,
            set_pet_home_theme,
            hardware::hardware_status,
            recovery::list_backups,
            recovery::restore_backup,
            agent::riishe_request,
            agent::knowledge_search,
            agent::reference::reference_generate,
            agent::project::project_create,
            agent::project::project_list,
            agent::project::project_open,
            agent::project::project_check,
            agent::project::project_export,
            agent::project::project_stop,
            agent::conversation::voice_activity,
            agent::conversation::voice_reply,
            agent::media::voice_transcribe,
            agent::media::voice_synthesize,
            agent::media::voice_stop,
            agent::media::portrait_export,
            agent::media::export_stop,
            artwork_state,
            artwork_preview,
            portrait_preview,
            approve_artwork,
            reject_artwork,
            restore_previous_portrait,
            creator_list_characters,
            creator_get_character,
            creator_save_character,
            creator_list_character_versions,
            creator_review_character_version,
            creator_restore_character_version,
            creator_save_brief,
            creator_list_briefs,
            creator_delete_brief
        ]);
    #[cfg(desktop)]
    let builder = builder.on_window_event(companion_window::on_event);
    builder
}

#[cfg(all(test, windows))]
mod windows_acceptance;

#[cfg(all(test, windows))]
mod windows_audio_acceptance;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(windows)]
    desktop_builder(None)
        .build(pet_desktop::launch_context(tauri::generate_context!()))
        .expect("BEAN LYF desktop runtime failed")
        .run(pet_desktop::on_run_event);
    #[cfg(not(windows))]
    desktop_builder(None)
        .run(tauri::generate_context!())
        .expect("BEAN LYF desktop runtime failed");
}

#[cfg(test)]
mod tests {
    use std::io::Write;

    use super::{bounded_text, record_interaction_state, set_resting_state, validate_accent};

    #[test]
    fn free_collection_adoption_preserves_existing_identity_and_restores_selection() {
        let root = tempfile::tempdir().unwrap();
        let data = root.path().to_path_buf();
        let mut db = super::open_database(&data).unwrap();
        db.execute("INSERT INTO companions(id,name,appearance,personality,purpose,accent,is_active,created_at,updated_at)
            VALUES ('owner-beryl','Beryl','owner artwork','original personality','friend','#a58bc7',1,'before','before')", []).unwrap();
        assert_eq!(super::collection::list(&db).unwrap().len(), 14);
        assert!(super::collection::favorite(&db, "kumo", true).is_err());
        {
            let tx = db.transaction().unwrap();
            let id = super::collection::adopt(&tx, "kumo", "now").unwrap();
            super::activate_companion(&tx, &id).unwrap();
            tx.commit().unwrap();
        }
        super::collection::favorite(&db, "kumo", true).unwrap();
        assert!(super::collection::preset("unknown").is_err());
        drop(db);
        let mut reopened = super::open_database(&data).unwrap();
        let items = super::collection::list(&reopened).unwrap();
        assert!(
            items
                .iter()
                .find(|item| item.preset_id == "kumo")
                .unwrap()
                .favorite
        );
        assert!(
            items
                .iter()
                .find(|item| item.preset_id == "kumo")
                .unwrap()
                .is_active
        );
        let tx = reopened.transaction().unwrap();
        let previous: String = tx
            .query_row(
                "SELECT value FROM settings WHERE key=?1",
                [super::PREVIOUS_COMPANION],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(previous, "owner-beryl");
        super::activate_companion(&tx, &previous).unwrap();
        tx.commit().unwrap();
        let companions = super::read_companions(&reopened).unwrap();
        assert_eq!(companions.len(), 2);
        assert_eq!(companions[0].id, "owner-beryl");
        assert_eq!(companions[0].appearance, "owner artwork");
        assert_eq!(companions[0].personality, "original personality");
        assert_eq!(companions[0].created_at, "before");
    }

    #[test]
    fn companion_window_settings_survive_reopen_without_changing_identity() {
        let root = tempfile::tempdir().unwrap();
        let data = root.path().to_path_buf();
        let db = super::open_database(&data).unwrap();
        db.execute("INSERT INTO companions(id,name,appearance,personality,purpose,accent,is_active,created_at,updated_at)
            VALUES ('one','Miso','fox','gentle','company','#c99b52',1,'now','now')", []).unwrap();
        assert_eq!(super::companion_position(&db), None);
        assert!(super::companion_on_top(&db));
        db.execute(
            "INSERT INTO settings(key,value,updated_at) VALUES (?1,?2,'now')",
            rusqlite::params![super::COMPANION_POSITION, "[240,180]"],
        )
        .unwrap();
        db.execute(
            "INSERT INTO settings(key,value,updated_at) VALUES (?1,?2,'now')",
            rusqlite::params![super::COMPANION_TOP, "false"],
        )
        .unwrap();
        drop(db);
        let reopened = super::open_database(&data).unwrap();
        assert_eq!(super::companion_position(&reopened), Some((240, 180)));
        assert!(!super::companion_on_top(&reopened));
        assert_eq!(super::read_companions(&reopened).unwrap()[0].name, "Miso");
        reopened
            .execute(
                "UPDATE settings SET value='[2147483647,0]' WHERE key=?1",
                [super::COMPANION_POSITION],
            )
            .unwrap();
        assert_eq!(super::companion_position(&reopened), None);
    }

    #[test]
    fn rejects_blank_companion_fields() {
        assert!(bounded_text("  ".to_string(), "name", 48).is_err());
    }

    #[test]
    fn rejects_oversized_companion_fields() {
        assert!(bounded_text("x".repeat(49), "name", 48).is_err());
    }

    #[test]
    fn accepts_hex_accent() {
        assert_eq!(validate_accent("#C99B52".to_string()).unwrap(), "#c99b52");
    }

    #[test]
    fn rejects_non_hex_accent() {
        assert!(validate_accent("gold".to_string()).is_err());
    }

    #[test]
    fn backup_writer_publishes_complete_bytes_without_overwriting_existing_files() {
        let root = tempfile::tempdir().unwrap();
        let first =
            super::write_backup_file(root.path(), "companions-one.json", b"complete-json").unwrap();
        assert_eq!(std::fs::read(&first).unwrap(), b"complete-json");
        let second =
            super::write_backup_file(root.path(), "companions-two.json", b"second-json").unwrap();
        assert_eq!(std::fs::read(&second).unwrap(), b"second-json");

        let existing = root.path().join("companions-one.json");
        assert!(
            super::write_backup_file(root.path(), "companions-one.json", b"replacement").is_err()
        );
        assert_eq!(std::fs::read(existing).unwrap(), b"complete-json");
        assert_eq!(
            std::fs::read_dir(root.path()).unwrap().count(),
            2,
            "successful and rejected writes must not leave staging files"
        );
    }

    #[test]
    fn backup_writer_cleans_partial_files_after_write_and_sync_failures() {
        let root = tempfile::tempdir().unwrap();
        let write_failure = super::write_backup_file_with(
            root.path(),
            "write-failure.json",
            |file| {
                file.write_all(b"partial")?;
                Err(std::io::Error::other("injected write failure"))
            },
            |file| file.sync_all(),
        );
        assert!(write_failure.is_err());

        let sync_failure = super::write_backup_file_with(
            root.path(),
            "sync-failure.json",
            |file| file.write_all(b"complete-but-unflushed"),
            |_| Err(std::io::Error::other("injected flush failure")),
        );
        assert!(sync_failure.is_err());

        assert_eq!(
            std::fs::read_dir(root.path()).unwrap().count(),
            0,
            "failed backup writes must remove both partial output and pending files"
        );
    }

    #[test]
    fn backup_writer_rejects_path_traversal_names_before_creating_files() {
        let root = tempfile::tempdir().unwrap();
        for name in ["../escape.json", "nested/escape.json", "", ".", ".."] {
            assert!(
                super::write_backup_file(root.path(), name, b"unsafe").is_err(),
                "unsafe backup name must be rejected: {name}"
            );
        }
        assert_eq!(std::fs::read_dir(root.path()).unwrap().count(), 0);
    }

    #[test]
    fn invalid_sqlite_snapshot_is_not_published_and_pending_file_is_cleaned() {
        let root = tempfile::tempdir().unwrap();
        let pending = root.path().join(".damaged.sqlite3.pending");
        let destination = root.path().join("database-backup.sqlite3");
        std::fs::write(&pending, b"not a valid SQLite database").unwrap();
        let _pending_cleanup = super::RemoveFileOnDrop::new(pending.clone());

        assert!(super::verify_and_publish_database_snapshot(&pending, &destination).is_err());

        drop(_pending_cleanup);
        assert!(!pending.exists());
        assert!(!destination.exists());
    }

    #[test]
    fn sqlite_snapshot_contains_committed_wal_rows_and_passes_integrity_check() {
        let root = tempfile::tempdir().unwrap();
        let source = root.path().join("source.sqlite3");
        let backup_dir = root.path().join("backups");
        let db = rusqlite::Connection::open(&source).unwrap();
        db.execute_batch(
            "PRAGMA journal_mode=WAL;
             CREATE TABLE records (id INTEGER PRIMARY KEY, value TEXT NOT NULL);
             INSERT INTO records(value) VALUES ('committed WAL row');",
        )
        .unwrap();

        let backup = super::create_database_snapshot(&db, &backup_dir).unwrap();
        db.execute("UPDATE records SET value='newer live value' WHERE id=1", [])
            .unwrap();
        drop(db);

        let snapshot = rusqlite::Connection::open(&backup).unwrap();
        let value: String = snapshot
            .query_row("SELECT value FROM records WHERE id=1", [], |row| row.get(0))
            .unwrap();
        let integrity: String = snapshot
            .query_row("PRAGMA integrity_check", [], |row| row.get(0))
            .unwrap();

        assert_eq!(value, "committed WAL row");
        assert_eq!(integrity, "ok");
        assert_eq!(
            std::fs::read_dir(&backup_dir).unwrap().count(),
            1,
            "only the verified published snapshot should remain"
        );
    }

    #[test]
    fn backup_writer_does_not_publish_when_directory_sync_fails() {
        let root = tempfile::tempdir().unwrap();
        let pending = root.path().join(".verified.pending");
        let destination = root.path().join("verified.sqlite3");
        std::fs::write(&pending, b"complete backup bytes").unwrap();
        let _pending_cleanup = super::RemoveFileOnDrop::new(pending.clone());

        let result = super::publish_pending_backup_with(&pending, &destination, |_| {
            Err("injected directory sync failure".to_string())
        });

        assert!(result.is_err());
        assert!(!destination.exists());
        assert!(pending.exists());
        drop(_pending_cleanup);
        assert!(!pending.exists());
    }

    #[test]
    fn companion_backup_package_keeps_versioned_format_and_identity_data() {
        let root = tempfile::tempdir().unwrap();
        let data_dir = root.path().to_path_buf();
        let db = super::open_database(&data_dir).unwrap();
        db.execute(
            "INSERT INTO companions(id,name,appearance,personality,purpose,accent,is_active,created_at,updated_at)
             VALUES ('backup-pet','Miso','cloud fox','gentle','company','#c99b52',1,'created','updated')",
            [],
        )
        .unwrap();
        let companions = super::read_companions(&db).unwrap();
        let encoded = super::companion_backup_package(companions).unwrap();
        let package: serde_json::Value = serde_json::from_slice(&encoded).unwrap();

        assert_eq!(package["format"], "bean-lyf-companions");
        assert_eq!(package["version"], 1);
        assert_eq!(package["companions"][0]["id"], "backup-pet");
        assert_eq!(package["companions"][0]["name"], "Miso");
    }

    #[test]
    fn sqlite_schema_and_companion_survive_reopen() {
        use rusqlite::params;
        use std::fs;

        let directory =
            std::env::temp_dir().join(format!("bean-lyf-test-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&directory).unwrap();

        let connection = super::open_database(&directory).unwrap();
        connection.execute(
            "INSERT INTO companions (id, name, appearance, personality, purpose, accent, is_active, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1, 'now', 'now')",
            params!["test-id", "Miso", "A tiny fox", "Curious", "Keep company", "#c99b52"],
        ).unwrap();
        drop(connection);

        let reopened = super::open_database(&directory).unwrap();
        let count: i64 = reopened
            .query_row(
                "SELECT COUNT(*) FROM companions WHERE id = 'test-id'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        let version: i64 = reopened
            .query_row("PRAGMA user_version", [], |row| row.get(0))
            .unwrap();
        assert_eq!(count, 1);
        assert_eq!(version, 4);

        drop(reopened);
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn version_one_database_migrates_without_losing_companions() {
        use rusqlite::{params, Connection};
        use std::fs;

        let directory =
            std::env::temp_dir().join(format!("bean-lyf-v1-migration-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&directory).unwrap();
        let path = directory.join("bean-lyf.sqlite3");
        let legacy = Connection::open(&path).unwrap();
        legacy.execute_batch(
            "CREATE TABLE companions (
                id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, appearance TEXT NOT NULL,
                personality TEXT NOT NULL, purpose TEXT NOT NULL, accent TEXT NOT NULL,
                is_active INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
            );
            CREATE TABLE activity (
                id INTEGER PRIMARY KEY AUTOINCREMENT, companion_id TEXT, kind TEXT NOT NULL,
                summary TEXT NOT NULL, created_at TEXT NOT NULL
            );
            CREATE TABLE settings (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL, updated_at TEXT NOT NULL);
            PRAGMA user_version = 1;"
        ).unwrap();
        legacy
            .execute(
                "INSERT INTO companions VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1, 'created', 'updated')",
                params![
                    "legacy-id",
                    "Miso",
                    "A tiny fox",
                    "Curious",
                    "Keep company",
                    "#c99b52"
                ],
            )
            .unwrap();
        drop(legacy);

        let migrated = super::open_database(&directory).unwrap();
        let companion = super::read_companions(&migrated).unwrap().remove(0);
        let version: i64 = migrated
            .query_row("PRAGMA user_version", [], |row| row.get(0))
            .unwrap();
        assert_eq!(version, 4);
        assert_eq!(companion.id, "legacy-id");
        assert_eq!(companion.name, "Miso");
        assert!(!companion.resting);
        assert_eq!(companion.interaction_count, 0);
        assert_eq!(companion.last_interacted_at, None);
        drop(migrated);
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn legacy_v2_migration_preserves_identity_activity_state_settings_and_ai_memory() {
        use rusqlite::{params, Connection};
        use std::fs;
        let root =
            std::env::temp_dir().join(format!("bean-lyf-m83-legacy-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(root.join("ai/platform")).unwrap();
        let ai_memory = root.join("ai/platform/bean-ai.sqlite3");
        let memory = Connection::open(&ai_memory).unwrap();
        memory
            .execute_batch(
                "CREATE TABLE memory_records (owner_id TEXT, content TEXT);
            INSERT INTO memory_records VALUES ('legacy-1','private old memory');",
            )
            .unwrap();
        drop(memory);
        let memory_bytes = fs::read(&ai_memory).unwrap();
        let old = Connection::open(root.join("bean-lyf.sqlite3")).unwrap();
        old.execute_batch(
            "CREATE TABLE companions (
            id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, appearance TEXT NOT NULL,
            personality TEXT NOT NULL, purpose TEXT NOT NULL, accent TEXT NOT NULL,
            is_active INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
        ); CREATE TABLE activity (id INTEGER PRIMARY KEY AUTOINCREMENT, companion_id TEXT,
            kind TEXT NOT NULL, summary TEXT NOT NULL, created_at TEXT NOT NULL);
        CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);
        CREATE TABLE companion_state (companion_id TEXT PRIMARY KEY, resting INTEGER NOT NULL,
            interaction_count INTEGER NOT NULL, last_interacted_at TEXT, updated_at TEXT NOT NULL);
        PRAGMA user_version = 2;",
        )
        .unwrap();
        old.execute(
            "INSERT INTO companions VALUES (?1,?2,?3,?4,?5,?6,1,?7,?8)",
            params![
                "legacy-1",
                "Miso",
                "cloud fox",
                "gentle",
                "company",
                "#c99b52",
                "created-before",
                "updated-before"
            ],
        )
        .unwrap();
        old.execute(
            "INSERT INTO companion_state VALUES ('legacy-1',1,7,'last-before','state-before')",
            [],
        )
        .unwrap();
        old.execute("INSERT INTO activity(companion_id,kind,summary,created_at) VALUES ('legacy-1','pet','hello','activity-before')", []).unwrap();
        old.execute(
            "INSERT INTO settings VALUES ('theme','night','settings-before')",
            [],
        )
        .unwrap();
        drop(old);
        for _ in 0..2 {
            let db = super::open_database(&root).unwrap();
            let companions = super::read_companions(&db).unwrap();
            assert_eq!(companions.len(), 1);
            let c = &companions[0];
            assert_eq!(c.id, "legacy-1");
            assert_eq!(c.name, "Miso");
            assert_eq!(c.appearance, "cloud fox");
            assert_eq!(c.personality, "gentle");
            assert_eq!(c.purpose, "company");
            assert_eq!(c.accent, "#c99b52");
            assert_eq!(c.created_at, "created-before");
            assert_eq!(c.updated_at, "updated-before");
            assert!(c.resting);
            assert_eq!(c.interaction_count, 7);
            assert_eq!(c.last_interacted_at.as_deref(), Some("last-before"));
            let count: i64 = db
                .query_row("SELECT COUNT(*) FROM activity", [], |r| r.get(0))
                .unwrap();
            assert_eq!(count, 1);
            let setting: String = db
                .query_row("SELECT value FROM settings WHERE key='theme'", [], |r| {
                    r.get(0)
                })
                .unwrap();
            assert_eq!(setting, "night");
            for table in ["artwork_reviews", "companion_portraits", "portrait_history"] {
                let exists: i64 = db
                    .query_row(
                        "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name=?1",
                        [table],
                        |r| r.get(0),
                    )
                    .unwrap();
                assert_eq!(exists, 1);
            }
            let version: i64 = db
                .query_row("PRAGMA user_version", [], |r| r.get(0))
                .unwrap();
            assert_eq!(version, 4);
            drop(db);
            assert_eq!(fs::read(&ai_memory).unwrap(), memory_bytes);
            let preserved = Connection::open(&ai_memory).unwrap();
            let content: String = preserved
                .query_row(
                    "SELECT content FROM memory_records WHERE owner_id='legacy-1'",
                    [],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(content, "private old memory");
        }
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn malformed_existing_artwork_table_rolls_back_v3_migration() {
        use rusqlite::Connection;
        use std::fs;
        let root = std::env::temp_dir().join(format!("bean-lyf-m83-bad-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&root).unwrap();
        let file = root.join("bean-lyf.sqlite3");
        let db = Connection::open(&file).unwrap();
        db.execute_batch(
            "CREATE TABLE artwork_reviews (wrong_column TEXT); PRAGMA user_version=2;",
        )
        .unwrap();
        drop(db);
        assert!(super::open_database(&root).is_err());
        let unchanged = Connection::open(&file).unwrap();
        let version: i64 = unchanged
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .unwrap();
        assert_eq!(version, 2);
        let new_table: i64 = unchanged
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE name='portrait_history'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(new_table, 0);
        drop(unchanged);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn companion_state_survives_reopen_and_records_interactions() {
        use rusqlite::params;
        use std::fs;

        let directory =
            std::env::temp_dir().join(format!("bean-lyf-state-test-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&directory).unwrap();
        let mut connection = super::open_database(&directory).unwrap();
        connection.execute(
            "INSERT INTO companions (id, name, appearance, personality, purpose, accent, is_active, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1, 'now', 'now')",
            params!["state-test", "Miso", "A tiny fox", "Curious", "Keep company", "#c99b52"],
        ).unwrap();
        set_resting_state(&mut connection, "state-test", true).unwrap();
        set_resting_state(&mut connection, "state-test", true).unwrap();
        drop(connection);

        let mut reopened = super::open_database(&directory).unwrap();
        let resting = super::read_companions(&reopened).unwrap().remove(0);
        assert!(resting.resting);
        assert_eq!(resting.interaction_count, 0);
        record_interaction_state(&mut reopened, "state-test").unwrap();
        drop(reopened);

        let final_connection = super::open_database(&directory).unwrap();
        let companion = super::read_companions(&final_connection).unwrap().remove(0);
        assert!(!companion.resting);
        assert_eq!(companion.interaction_count, 1);
        assert!(companion.last_interacted_at.is_some());
        let activity_count: i64 = final_connection
            .query_row(
                "SELECT COUNT(*) FROM activity WHERE companion_id = 'state-test'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(activity_count, 2);
        drop(final_connection);
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn companion_state_commands_reject_unknown_ids() {
        use std::fs;
        let directory =
            std::env::temp_dir().join(format!("bean-lyf-state-missing-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&directory).unwrap();
        let mut connection = super::open_database(&directory).unwrap();
        assert!(set_resting_state(&mut connection, "missing", true).is_err());
        assert!(record_interaction_state(&mut connection, "missing").is_err());
        drop(connection);
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn refuses_to_downgrade_a_newer_schema() {
        use rusqlite::Connection;
        use std::fs;

        let directory =
            std::env::temp_dir().join(format!("bean-lyf-future-db-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&directory).unwrap();
        let path = directory.join("bean-lyf.sqlite3");
        let connection = Connection::open(&path).unwrap();
        connection.pragma_update(None, "user_version", 77).unwrap();
        drop(connection);

        assert!(super::open_database(&directory).is_err());
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn pet_life_state_and_memories_survive_application_restart() {
        use rusqlite::params;

        let root = tempfile::tempdir().unwrap();
        let data_dir = root.path().to_path_buf();
        let db = super::open_database(&data_dir).unwrap();
        db.execute(
            "INSERT INTO companions (id, name, appearance, personality, purpose, accent, is_active, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1, 'created', 'updated')",
            params!["android-pet", "Miso", "A small fox", "Curious", "Company", "#c99b52"],
        )
        .unwrap();

        let after_interaction =
            super::pet_life::interact(&db, "android-pet", "pet", None, None).unwrap();
        assert_eq!(after_interaction.total_interactions, 1);
        assert_eq!(after_interaction.memories.len(), 1);
        assert_eq!(after_interaction.diary.len(), 1);
        drop(db);

        // Android closes and recreates the native process between sessions. Reopening
        // the same application data directory must restore the local life simulation.
        let reopened = super::open_database(&data_dir).unwrap();
        let restored = super::pet_life::snapshot(&reopened, "android-pet").unwrap();
        assert_eq!(restored.total_interactions, 1);
        assert_eq!(restored.memories.len(), 1);
        assert_eq!(restored.diary.len(), 1);
        assert!(restored.needs.fun > super::pet_life::Needs::default().fun);
        let stored_rows: i64 = reopened
            .query_row(
                "SELECT COUNT(*) FROM companion_life WHERE companion_id = ?1",
                ["android-pet"],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(stored_rows, 1);
    }
    #[test]
    fn local_database_snapshot_preserves_companion_creator_and_pet_life_records() {
        let root = tempfile::tempdir().unwrap();
        let data_dir = root.path().join("app-data");
        let db = super::open_database(&data_dir).unwrap();
        db.execute(
            "INSERT INTO companions(id,name,appearance,personality,purpose,accent,is_active,created_at,updated_at)
             VALUES ('backup-pet','Miso','silver fox','gentle','friend','#c99b52',1,'created','updated')",
            [],
        )
        .unwrap();
        super::pet_life::interact(&db, "backup-pet", "pet", None, None).unwrap();
        db.execute(
            "INSERT INTO creator_characters(id,schema_version,name,kind,profile_json,current_version,created_at,updated_at)
             VALUES ('backup-character',1,'Nova','creature','{\"schemaVersion\":1}',1,'created','updated')",
            [],
        )
        .unwrap();

        let snapshot_path =
            super::create_database_snapshot(&db, &data_dir.join("backups")).unwrap();
        assert!(snapshot_path.is_file());
        assert!(std::fs::metadata(&snapshot_path).unwrap().len() > 0);

        let snapshot = rusqlite::Connection::open(&snapshot_path).unwrap();
        let integrity: String = snapshot
            .query_row("PRAGMA integrity_check", [], |row| row.get(0))
            .unwrap();
        assert_eq!(integrity, "ok");
        let companion_count: i64 = snapshot
            .query_row(
                "SELECT COUNT(*) FROM companions WHERE id='backup-pet'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        let pet_life_count: i64 = snapshot
            .query_row(
                "SELECT COUNT(*) FROM companion_life WHERE companion_id='backup-pet'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        let creator_count: i64 = snapshot
            .query_row(
                "SELECT COUNT(*) FROM creator_characters WHERE id='backup-character'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(companion_count, 1);
        assert_eq!(pet_life_count, 1);
        assert_eq!(creator_count, 1);
    }
    #[test]
    fn incompatible_core_tables_are_rejected_without_advancing_schema_version() {
        use tempfile::tempdir;

        let cases = [
            (
                "companions",
                "id TEXT PRIMARY KEY, is_active INTEGER NOT NULL, legacy_marker TEXT NOT NULL",
            ),
            ("activity", "id INTEGER PRIMARY KEY, kind TEXT NOT NULL"),
            ("settings", "key TEXT PRIMARY KEY, value TEXT NOT NULL"),
            (
                "companion_state",
                "companion_id TEXT PRIMARY KEY, resting INTEGER NOT NULL",
            ),
        ];

        for (table, columns) in cases {
            let root = tempdir().unwrap();
            let database_path = root.path().join("bean-lyf.sqlite3");
            let legacy = rusqlite::Connection::open(&database_path).unwrap();
            legacy
                .execute_batch(&format!("CREATE TABLE {table} ({columns});"))
                .unwrap();
            if table == "companions" {
                legacy
                    .execute(
                        "INSERT INTO companions(id,is_active,legacy_marker) VALUES ('legacy-id',0,'keep-me')",
                        [],
                    )
                    .unwrap();
            }
            drop(legacy);

            let error = match super::open_database(root.path()) {
                Ok(_) => panic!("incompatible {table} table must not be accepted"),
                Err(error) => error.to_string(),
            };
            assert!(
                error.contains(table),
                "unexpected error for {table}: {error}"
            );

            let reopened = rusqlite::Connection::open(&database_path).unwrap();
            let version: i64 = reopened
                .query_row("PRAGMA user_version", [], |row| row.get(0))
                .unwrap();
            assert_eq!(
                version, 0,
                "rejected {table} schema must not advance user_version"
            );

            // Validation must reject the schema without deleting any existing rows.
            if table == "companions" {
                let marker: String = reopened
                    .query_row(
                        "SELECT legacy_marker FROM companions WHERE id='legacy-id'",
                        [],
                        |row| row.get(0),
                    )
                    .unwrap();
                assert_eq!(marker, "keep-me");
            }
            drop(reopened);
        }
    }

    #[test]
    fn future_database_schema_is_rejected_before_creating_current_tables() {
        use tempfile::tempdir;

        let root = tempdir().unwrap();
        let database_path = root.path().join("bean-lyf.sqlite3");
        let future = rusqlite::Connection::open(&database_path).unwrap();
        future
            .execute_batch(
                "CREATE TABLE future_marker (value TEXT NOT NULL);
                 INSERT INTO future_marker VALUES ('must survive');
                 PRAGMA user_version = 5;",
            )
            .unwrap();
        drop(future);

        let error = match super::open_database(root.path()) {
            Ok(_) => panic!("future schema must be rejected"),
            Err(error) => error.to_string(),
        };
        assert!(error.contains("newer than this app supports"));

        let reopened = rusqlite::Connection::open(&database_path).unwrap();
        let version: i64 = reopened
            .query_row("PRAGMA user_version", [], |row| row.get(0))
            .unwrap();
        let marker: String = reopened
            .query_row("SELECT value FROM future_marker", [], |row| row.get(0))
            .unwrap();
        let companions_table: i64 = reopened
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='companions'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(version, 5);
        assert_eq!(marker, "must survive");
        assert_eq!(companions_table, 0);
    }
    #[test]
    fn native_companion_interaction_count_saturates_at_sqlite_integer_max() {
        let root = tempfile::tempdir().unwrap();
        let mut connection = super::open_database(root.path()).unwrap();
        connection
            .execute(
                "INSERT INTO companions
                 (id, name, appearance, personality, purpose, accent, is_active, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1, 'created', 'updated')",
                rusqlite::params![
                    "counter-max",
                    "Miso",
                    "silver fox",
                    "gentle",
                    "company",
                    "#c99b52"
                ],
            )
            .unwrap();
        connection
            .execute(
                "INSERT INTO companion_state
                 (companion_id, resting, interaction_count, last_interacted_at, updated_at)
                 VALUES (?1, 0, ?2, NULL, 'updated')",
                rusqlite::params!["counter-max", i64::MAX],
            )
            .unwrap();

        record_interaction_state(&mut connection, "counter-max").unwrap();

        let count: i64 = connection
            .query_row(
                "SELECT interaction_count FROM companion_state WHERE companion_id = ?1",
                ["counter-max"],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(count, i64::MAX);
        let companion = super::read_companions(&connection).unwrap().remove(0);
        assert_eq!(companion.interaction_count, i64::MAX as u64);
    }
}
