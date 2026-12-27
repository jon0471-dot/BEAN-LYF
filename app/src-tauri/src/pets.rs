//! Companion extensions live in the same transaction as the existing identity.
//! Uploaded pictures are private database copies. The caller never supplies a path.
use crate::{activate_companion, timestamp, AppState, PREVIOUS_COMPANION};
use anyhow::{anyhow, ensure, Context, Result};
use base64::{engine::general_purpose::STANDARD, Engine};
use rusqlite::{params, Connection, OptionalExtension, Transaction};
use serde::{Deserialize, Serialize};
use std::{collections::HashMap, io::Cursor, path::Path};
use tauri::{AppHandle, Manager, State};
mod cleanup;
#[cfg(test)]
mod tests;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PetProfile {
    pub(crate) id: String,
    pub(crate) name: String,
    pub(crate) personality: String,
    pub(crate) appearance: String,
    pub(crate) accent: String,
    pub(crate) is_active: bool,
    pub(crate) archived: bool,
    pub(crate) hidden: bool,
    pub(crate) revision: i64,
    pub(crate) config: HashMap<String, String>,
    pub(crate) image: Option<String>,
}

pub(crate) fn install(db: &Connection) -> Result<(), String> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS pet_profiles (
          companion_id TEXT PRIMARY KEY NOT NULL REFERENCES companions(id) ON DELETE CASCADE,
          config TEXT NOT NULL DEFAULT '{}', image BLOB,
          revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
          archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN(0,1)),
          hidden INTEGER NOT NULL DEFAULT 0 CHECK(hidden IN(0,1))
        );
        CREATE TABLE IF NOT EXISTS pet_art_cleanup (
          asset_id TEXT PRIMARY KEY NOT NULL, manifest_digest TEXT NOT NULL
        );",
    )
    .map_err(|e| e.to_string())?;
    crate::validate_required_columns(
        db,
        "pet_profiles",
        &[
            "companion_id",
            "config",
            "image",
            "revision",
            "archived",
            "hidden",
        ],
    )?;
    crate::validate_required_columns(db, "pet_art_cleanup", &["asset_id", "manifest_digest"])
}

pub(crate) fn profile(db: &Connection, id: &str) -> Result<PetProfile, String> {
    read_profile(db, id, true)
}

pub(crate) fn chat_profile(db: &Connection, id: &str) -> Result<PetProfile, String> {
    read_profile(db, id, false)
}

fn read_profile(db: &Connection, id: &str, include_image: bool) -> Result<PetProfile, String> {
    db.query_row(
        "SELECT c.name,c.personality,c.appearance,c.accent,c.is_active,
          COALESCE(p.archived,0),COALESCE(p.hidden,0),COALESCE(p.revision,0),
          COALESCE(p.config,'{}'),CASE WHEN ?2 THEN p.image END FROM companions c
          LEFT JOIN pet_profiles p ON c.id=p.companion_id WHERE c.id=?1",
        params![id, include_image],
        |row| {
            let json: String = row.get(8)?;
            let config = serde_json::from_str(&json).map_err(|e| {
                rusqlite::Error::FromSqlConversionFailure(
                    8,
                    rusqlite::types::Type::Text,
                    Box::new(e),
                )
            })?;
            let image = row.get::<_, Option<Vec<u8>>>(9)?.map(|bytes| {
                let kind = if bytes.starts_with(b"GIF") {
                    "gif"
                } else {
                    "png"
                };
                format!("data:image/{kind};base64,{}", STANDARD.encode(bytes))
            });
            Ok(PetProfile {
                id: id.into(),
                name: row.get(0)?,
                personality: row.get(1)?,
                appearance: row.get(2)?,
                accent: row.get(3)?,
                is_active: row.get(4)?,
                archived: row.get(5)?,
                hidden: row.get(6)?,
                revision: row.get(7)?,
                config,
                image,
            })
        },
    )
    .map_err(|e| e.to_string())
}

fn decode_image(data: &str) -> Result<Vec<u8>> {
    const MAX: usize = 4 * 1024 * 1024;
    let (kind, source) = data.split_once(',').context("Missing image data")?;
    ensure!(
        source.len() <= MAX.div_ceil(3) * 4,
        "Use an image up to 4 MiB"
    );
    let bytes = STANDARD.decode(source)?;
    ensure!(bytes.len() <= MAX, "Use an image up to 4 MiB");
    let limits = "Use an image up to 2048 × 2048 pixels";
    match kind {
        "data:image/png;base64" => {
            let mut decoder = png::Decoder::new(Cursor::new(&bytes));
            decoder.set_limits(png::Limits {
                bytes: 32 * 1024 * 1024,
            });
            let mut reader = decoder.read_info()?;
            let info = reader.info();
            ensure!(info.width <= 2048 && info.height <= 2048, limits);
            ensure!(
                info.animation_control.is_none(),
                "For animation import a GIF or PNG strip"
            );
            let mut pixels = vec![0; reader.output_buffer_size()];
            reader.next_frame(&mut pixels)?;
            reader.finish()?;
        }
        "data:image/gif;base64" => {
            let mut options = gif::DecodeOptions::new();
            options.check_frame_consistency(true);
            let mut reader = options.read_info(Cursor::new(&bytes))?;
            let (w, h) = (reader.width(), reader.height());
            ensure!((1..=2048).contains(&w) && (1..=2048).contains(&h), limits);
            let mut frames = 0u64;
            while reader.read_next_frame()?.is_some() {
                frames += 1;
                ensure!(
                    frames <= 300 && frames * u64::from(w) * u64::from(h) <= 64_000_000,
                    "GIF animation exceeds decoding limits"
                );
            }
            ensure!(frames > 0, "Empty GIF");
        }
        _ => return Err(anyhow!("Choose a PNG, GIF or PNG sprite strip")),
    }
    Ok(bytes)
}

fn checked(db: &Connection, id: &str, revision: i64) -> Result<PetProfile> {
    let existing = chat_profile(db, id).map_err(anyhow::Error::msg)?;
    ensure!(
        existing.revision == revision,
        "This pet changed. Reopen it before continuing."
    );
    Ok(existing)
}

fn save(db: &mut Connection, pet: PetProfile) -> Result<PetProfile> {
    let tx = db.transaction()?;
    let updated = save_in(&tx, pet)?;
    tx.commit()?;
    Ok(updated)
}

pub(crate) fn save_in(tx: &Transaction<'_>, mut pet: PetProfile) -> Result<PetProfile> {
    let text = |v, field, limit| crate::bounded_text(v, field, limit).map_err(anyhow::Error::msg);
    pet.name = text(pet.name, "name", 48)?;
    pet.personality = text(pet.personality, "personality", 500)?;
    pet.appearance = text(pet.appearance, "appearance", 1200)?;
    pet.accent = crate::validate_accent(pet.accent).map_err(anyhow::Error::msg)?;
    ensure!(
        pet.config.len() <= 96
            && pet.config.iter().all(|(key, value)| !key.is_empty()
                && key.len() <= 48
                && key
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
                && value.chars().count() <= 1600
                && !value.contains('\0')),
        "Invalid pet setting"
    );
    let config = serde_json::to_string(&pet.config)?;
    ensure!(config.len() <= 65536, "Pet settings are too large");
    let image = pet.image.as_deref().map(decode_image).transpose()?;
    let now = timestamp();
    if pet.id.is_empty() {
        ensure!(pet.revision == 0, "Invalid new pet revision");
        pet.id = uuid::Uuid::new_v4().to_string();
        tx.execute("INSERT INTO companions (id,name,personality,appearance,accent,purpose,is_active,created_at,updated_at)
          VALUES (?1,?2,?3,?4,?5,'Desktop companion',NOT EXISTS(SELECT 1 FROM companions WHERE is_active=1),?6,?6)",
            params![pet.id,pet.name,pet.personality,pet.appearance,pet.accent,now])?;
        tx.execute("INSERT INTO activity(companion_id,kind,summary,created_at) VALUES(?1,'companion.created','Created in Pet Studio',?2)",params![pet.id,now])?;
    } else {
        let current = checked(tx, &pet.id, pet.revision)?;
        ensure!(!current.archived, "Restore this pet before editing");
        tx.execute("UPDATE companions SET name=?2,personality=?3,appearance=?4,accent=?5,updated_at=?6 WHERE id=?1",
            params![pet.id,pet.name,pet.personality,pet.appearance,pet.accent,now])?;
    }
    tx.execute("INSERT INTO pet_profiles(companion_id,config,image) VALUES (?1,?2,?3)
      ON CONFLICT(companion_id) DO UPDATE SET config=excluded.config,image=excluded.image,revision=revision+1",
      params![pet.id,config,image])?;
    profile(tx, &pet.id).map_err(anyhow::Error::msg)
}

fn remove_owned(tx: &Transaction<'_>, root: &Path, id: &str) -> Result<()> {
    crate::artwork::register_proposals(tx, root, id, false).map_err(anyhow::Error::msg)?;
    let owned = tx
        .prepare("SELECT asset_id,metadata_sha256 FROM artwork_reviews WHERE companion_id=?1")?
        .query_map([id], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    for (asset, digest) in owned {
        if other_reference(tx, &asset, Some(id))? {
            continue;
        }
        if let Some(files) = cleanup::Portrait::open(root, &asset, &digest)? {
            ensure!(
                files.owner == id,
                "Portrait ownership changed. No pet was deleted."
            );
            tx.execute(
                "INSERT INTO pet_art_cleanup(asset_id,manifest_digest) VALUES(?1,?2)
                ON CONFLICT(asset_id) DO UPDATE SET manifest_digest=excluded.manifest_digest",
                params![asset, digest],
            )?;
        }
    }
    // Some legacy tables predate the foreign keys. Explicit, scoped deletes
    // also cover these profiles and keep a failed removal fully transactional.
    for table in [
        "portrait_history",
        "companion_portraits",
        "artwork_reviews",
        "activity",
        "pet_turns",
        "pet_profiles",
        "companion_life",
        "companion_state",
        "collection_adoptions",
    ] {
        tx.execute(&format!("DELETE FROM {table} WHERE companion_id=?1"), [id])?;
    }
    ensure!(
        tx.execute("DELETE FROM companions WHERE id=?1", [id])? == 1,
        "Pet no longer exists"
    );
    Ok(())
}

fn other_reference(db: &Connection, asset: &str, id: Option<&str>) -> rusqlite::Result<bool> {
    db.query_row("SELECT EXISTS(
        SELECT 1 FROM artwork_reviews WHERE asset_id=?1 AND companion_id IS NOT ?2
        UNION ALL SELECT 1 FROM companion_portraits WHERE asset_id=?1 AND companion_id IS NOT ?2
        UNION ALL SELECT 1 FROM portrait_history WHERE (new_asset_id=?1 OR previous_asset_id=?1) AND companion_id IS NOT ?2
        UNION ALL SELECT 1 FROM creator_assets WHERE sha256=?1 OR id=?1
            OR lower(relative_path) LIKE '%' || ?1 || '.png'
    )",params![asset,id],|r|r.get(0))
}

// Files are only touched *after* the transaction commits. On an interrupted
// cleanup the hash-only work list survives for the next application launch.
pub(crate) fn cleanup(db: &Connection, root: &Path) -> Result<()> {
    let jobs = db
        .prepare("SELECT asset_id,manifest_digest FROM pet_art_cleanup")?
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let mut pending = false;
    for (asset, digest) in jobs {
        // One temporarily locked or changed file must not block other pets.
        if cleanup_one(db, root, &asset, &digest).is_err() {
            pending = true;
        }
    }
    ensure!(!pending, "Portrait cleanup pending");
    Ok(())
}

fn cleanup_one(db: &Connection, root: &Path, asset: &str, digest: &str) -> Result<()> {
    // Serialize the final reference check and removal against other instances.
    let tx = Transaction::new_unchecked(db, rusqlite::TransactionBehavior::Immediate)?;
    if tx.execute(
        "DELETE FROM pet_art_cleanup WHERE asset_id=?1 AND manifest_digest=?2",
        params![asset, digest],
    )? == 1
        && !other_reference(&tx, asset, None)?
    {
        if let Some(files) = cleanup::Portrait::open(root, asset, digest)? {
            let live: bool = tx.query_row(
                "SELECT EXISTS(SELECT 1 FROM companions WHERE id=?1)",
                [&files.owner],
                |r| r.get(0),
            )?;
            if !live {
                files.remove()?;
            }
        }
    }
    tx.commit()?;
    Ok(())
}

#[derive(Deserialize, Clone, Copy, PartialEq)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Action {
    Activate,
    Deactivate,
    Hide,
    Show,
    Archive,
    Restore,
    Delete,
}

fn change(
    db: &mut Connection,
    root: &Path,
    id: &str,
    revision: i64,
    action: Action,
    confirmation: Option<&str>,
) -> Result<()> {
    let tx = db.transaction()?;
    let pet = checked(&tx, id, revision)?;
    ensure!(
        !pet.archived || matches!(action, Action::Restore | Action::Delete),
        "Restore this pet first"
    );
    if action == Action::Delete {
        ensure!(
            confirmation == Some(pet.name.as_str()),
            "Type the pet's exact name to confirm deletion"
        );
        remove_owned(&tx, root, id)?;
    } else {
        let archived = action == Action::Archive;
        let hidden = match action {
            Action::Hide | Action::Archive => true,
            Action::Activate | Action::Show | Action::Restore => false,
            _ => pet.hidden,
        };
        tx.execute("INSERT INTO pet_profiles(companion_id,archived,hidden) VALUES (?1,?2,?3)
          ON CONFLICT(companion_id) DO UPDATE SET archived=excluded.archived,hidden=excluded.hidden,revision=revision+1",
          params![id,archived,hidden])?;
        match action {
            Action::Activate => activate_companion(&tx, id).map_err(anyhow::Error::msg)?,
            Action::Deactivate | Action::Archive => {
                tx.execute("UPDATE companions SET is_active=0 WHERE id=?1", [id])?;
            }
            _ => (),
        }
    }
    if matches!(action, Action::Archive | Action::Delete) {
        tx.execute(
            "DELETE FROM settings WHERE key=?1 AND value=?2",
            params![PREVIOUS_COMPANION, id],
        )?;
        if pet.is_active {
            let next:Option<String>=tx.query_row("SELECT c.id FROM companions c LEFT JOIN pet_profiles p ON p.companion_id=c.id
                WHERE COALESCE(p.archived,0)=0 AND COALESCE(p.hidden,0)=0 ORDER BY c.updated_at DESC,c.id LIMIT 1",[],|r|r.get(0)).optional()?;
            if let Some(next) = next {
                activate_companion(&tx, &next).map_err(anyhow::Error::msg)?;
            }
        }
    }
    tx.commit()?;
    Ok(())
}

#[tauri::command]
pub(crate) fn pet_ids(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    let db = state.connection.lock().map_err(|_| "Database busy")?;
    let mut q = db
        .prepare(
            "SELECT c.id FROM companions c LEFT JOIN pet_profiles p ON c.id=p.companion_id
        ORDER BY COALESCE(p.archived,0),c.is_active DESC,c.updated_at DESC,c.id",
        )
        .map_err(|e| e.to_string())?;
    let rows = q
        .query_map([], |row| row.get(0))
        .map_err(|e| e.to_string())?;
    rows.collect::<rusqlite::Result<Vec<_>>>()
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn pet_profile(id: String, state: State<'_, AppState>) -> Result<PetProfile, String> {
    let db = state.connection.lock().map_err(|_| "Database busy")?;
    profile(&db, &id)
}

fn notify_main(app: &AppHandle) {
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.eval("window.dispatchEvent(new Event('bean-pet-update'))");
    }
}

#[tauri::command]
pub(crate) async fn pet_save(
    draft: PetProfile,
    window: tauri::WebviewWindow,
    state: State<'_, AppState>,
) -> Result<PetProfile, String> {
    let updated = {
        let mut db = state.connection.lock().map_err(|_| "Database busy")?;
        save(&mut db, draft).map_err(|e| e.to_string())?
    };
    after_save(&window, &updated);
    Ok(updated)
}

pub(crate) fn after_save(window: &tauri::WebviewWindow, updated: &PetProfile) {
    if updated.is_active && window.label() == "main" {
        crate::refresh_floating(window.app_handle());
    } else if window.label() == "companion" {
        notify_main(window.app_handle());
    }
}

#[tauri::command]
pub(crate) fn pet_notifications(
    id: String,
    state: State<'_, AppState>,
) -> Result<Vec<(String, String)>, String> {
    let db = state.connection.lock().map_err(|_| "Database busy")?;
    let mut q=db.prepare("SELECT summary,created_at FROM activity WHERE companion_id=?1 ORDER BY id DESC LIMIT 20").map_err(|e|e.to_string())?;
    let rows = q
        .query_map([id], |row| Ok((row.get(0)?, row.get(1)?)))
        .map_err(|e| e.to_string())?;
    rows.collect::<rusqlite::Result<Vec<_>>>()
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) async fn pet_action(
    id: String,
    revision: i64,
    action: Action,
    confirmation: Option<String>,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<bool, String> {
    let (refresh, visible, clean) = {
        let mut db = state.connection.lock().map_err(|_| "Database busy")?;
        let active = || {
            db.query_row("SELECT is_active FROM companions WHERE id=?1", [&id], |r| {
                r.get::<_, bool>(0)
            })
            .unwrap_or(false)
        };
        let refresh = active() || action == Action::Activate;
        if action == Action::Delete {
            app.state::<crate::agent::Runtime>()
                .check_portrait_idle(&id)?;
        }
        change(
            &mut db,
            &state.data_dir,
            &id,
            revision,
            action,
            confirmation.as_deref(),
        )
        .map_err(|e| e.to_string())?;
        let visible=db.query_row("SELECT EXISTS(SELECT 1 FROM companions c LEFT JOIN pet_profiles p ON c.id=p.companion_id
            WHERE c.is_active=1 AND COALESCE(p.hidden,0)=0 AND COALESCE(p.archived,0)=0)",[],|r|r.get(0)).unwrap_or(false);
        (
            refresh,
            visible,
            action != Action::Delete || cleanup(&db, &state.data_dir).is_ok(),
        )
    };
    if action == Action::Hide {
        notify_main(&app);
    }
    if refresh {
        if visible {
            crate::refresh_floating(&app);
        } else if let Some(widget) = app.get_webview_window("companion") {
            let _ = widget.close();
        }
    }
    Ok(clean)
}
