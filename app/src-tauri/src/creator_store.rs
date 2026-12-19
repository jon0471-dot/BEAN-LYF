//! UCS 1.0-B native creator persistence and immutable profile history.
//! All mutations are bounded, validated and transactional. Media-file handling is
//! intentionally separate so profile CRUD cannot accidentally trust filesystem paths.

use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};

fn object(value: &Value, label: &str, allowed: &[&str]) -> Result<(), String> {
    let map = value
        .as_object()
        .ok_or_else(|| format!("{label} must be an object"))?;
    if map.keys().any(|key| !allowed.contains(&key.as_str())) {
        return Err(format!("{label} contains an unsupported field"));
    }
    Ok(())
}

fn valid_id(value: &Value) -> bool {
    let Some(value) = value.as_str() else {
        return false;
    };
    !value.is_empty()
        && value.len() <= 128
        && value.as_bytes()[0].is_ascii_alphanumeric()
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b':' | b'-'))
}

fn valid_text(value: &Value, max: usize, allow_empty: bool) -> bool {
    value
        .as_str()
        .is_some_and(|text| text.chars().count() <= max && (allow_empty || !text.trim().is_empty()))
}

fn valid_timestamp(value: &Value) -> Option<time::OffsetDateTime> {
    value.as_str().and_then(|text| {
        time::OffsetDateTime::parse(text, &time::format_description::well_known::Rfc3339).ok()
    })
}

fn valid_string_array(value: &Value, max_items: usize, max_length: usize) -> bool {
    value.as_array().is_some_and(|items| {
        items.len() <= max_items && items.iter().all(|item| valid_text(item, max_length, false))
    })
}

fn valid_unique_ids(value: &Value) -> bool {
    let Some(items) = value.as_array() else {
        return false;
    };
    if items.len() > 64 || !items.iter().all(valid_id) {
        return false;
    }
    let mut seen = std::collections::HashSet::new();
    items
        .iter()
        .all(|item| seen.insert(item.as_str().unwrap_or_default()))
}

fn validate_appearance(value: &Value) -> Result<(), String> {
    object(
        value,
        "appearance",
        &["traits", "palette", "proportions", "outfit", "accessories"],
    )?;
    if !valid_string_array(&value["traits"], 64, 160)
        || !valid_string_array(&value["palette"], 24, 48)
    {
        return Err("appearance traits or palette are invalid".into());
    }
    for (field, max) in [("proportions", 500), ("outfit", 500)] {
        if !value.get(field).unwrap_or(&Value::Null).is_null()
            && !valid_text(&value[field], max, false)
        {
            return Err(format!("appearance.{field} is invalid"));
        }
    }
    if !value.get("accessories").unwrap_or(&Value::Null).is_null()
        && !valid_string_array(&value["accessories"], 64, 120)
    {
        return Err("appearance.accessories is invalid".into());
    }
    Ok(())
}

fn validate_art_direction(value: &Value) -> Result<(), String> {
    object(
        value,
        "artDirection",
        &["style", "customStyleDescription", "notes"],
    )?;
    let style = value["style"].as_str().unwrap_or_default();
    let styles = [
        "anime",
        "pixel",
        "blocky_voxel",
        "illustration_2d",
        "cartoon_3d",
        "low_poly",
        "watercolor",
        "comic",
        "clay",
        "realistic_illustration",
        "custom",
    ];
    if !styles.contains(&style) {
        return Err("artDirection.style is unsupported".into());
    }
    if !value
        .get("customStyleDescription")
        .unwrap_or(&Value::Null)
        .is_null()
        && !valid_text(&value["customStyleDescription"], 500, false)
    {
        return Err("artDirection.customStyleDescription is invalid".into());
    }
    if !value.get("notes").unwrap_or(&Value::Null).is_null()
        && !valid_text(&value["notes"], 1200, false)
    {
        return Err("artDirection.notes is invalid".into());
    }
    if style == "custom" && !valid_text(&value["customStyleDescription"], 500, false) {
        return Err("custom art direction requires customStyleDescription".into());
    }
    Ok(())
}

pub fn validate_character_profile(value: &Value) -> Result<(), String> {
    object(
        value,
        "profile",
        &[
            "schemaVersion",
            "id",
            "name",
            "kind",
            "description",
            "appearance",
            "artDirection",
            "referenceAssetIds",
            "currentVersion",
            "createdAt",
            "updatedAt",
        ],
    )?;
    if value["schemaVersion"].as_i64() != Some(1) {
        return Err("unsupported profile schemaVersion".into());
    }
    if !valid_id(&value["id"]) {
        return Err("profile.id is invalid".into());
    }
    if !valid_text(&value["name"], 80, false) {
        return Err("profile.name is invalid".into());
    }
    if !["animal", "creature", "fictional", "human_avatar"]
        .contains(&value["kind"].as_str().unwrap_or_default())
    {
        return Err("profile.kind is unsupported".into());
    }
    if !valid_text(&value["description"], 4000, true) {
        return Err("profile.description is invalid".into());
    }
    validate_appearance(&value["appearance"])?;
    validate_art_direction(&value["artDirection"])?;
    if !valid_unique_ids(&value["referenceAssetIds"]) {
        return Err("profile.referenceAssetIds must be unique valid IDs".into());
    }
    if value["currentVersion"]
        .as_i64()
        .is_none_or(|version| version < 1)
    {
        return Err("profile.currentVersion must be a positive integer".into());
    }
    let created = valid_timestamp(&value["createdAt"])
        .ok_or_else(|| "profile.createdAt is invalid".to_string())?;
    let updated = valid_timestamp(&value["updatedAt"])
        .ok_or_else(|| "profile.updatedAt is invalid".to_string())?;
    if updated < created {
        return Err("profile.updatedAt cannot precede createdAt".into());
    }
    Ok(())
}

fn brief_state(value: &Value) -> Result<&'static str, String> {
    match value.as_str() {
        Some("draft") => Ok("draft"),
        Some("ready_for_review") => Ok("pending_review"),
        _ => Err("creator briefs can only be saved as draft or ready_for_review".into()),
    }
}

pub fn validate_creator_brief(value: &Value) -> Result<(), String> {
    object(
        value,
        "brief",
        &[
            "schemaVersion",
            "id",
            "characterId",
            "name",
            "subjectKind",
            "description",
            "appearance",
            "artDirection",
            "referenceAssetIds",
            "state",
            "createdAt",
            "updatedAt",
        ],
    )?;
    if value["schemaVersion"].as_i64() != Some(1) {
        return Err("unsupported brief schemaVersion".into());
    }
    if !valid_id(&value["id"]) {
        return Err("brief.id is invalid".into());
    }
    if !value.get("characterId").unwrap_or(&Value::Null).is_null()
        && !valid_id(&value["characterId"])
    {
        return Err("brief.characterId is invalid".into());
    }
    if !valid_text(&value["name"], 80, false) {
        return Err("brief.name is invalid".into());
    }
    if !["animal", "creature", "fictional", "human_avatar"]
        .contains(&value["subjectKind"].as_str().unwrap_or_default())
    {
        return Err("brief.subjectKind is unsupported".into());
    }
    if !valid_text(&value["description"], 4000, true) {
        return Err("brief.description is invalid".into());
    }
    validate_appearance(&value["appearance"])?;
    validate_art_direction(&value["artDirection"])?;
    if !valid_unique_ids(&value["referenceAssetIds"]) {
        return Err("brief.referenceAssetIds must be unique valid IDs".into());
    }
    let _ = brief_state(&value["state"])?;
    let created = valid_timestamp(&value["createdAt"])
        .ok_or_else(|| "brief.createdAt is invalid".to_string())?;
    let updated = valid_timestamp(&value["updatedAt"])
        .ok_or_else(|| "brief.updatedAt is invalid".to_string())?;
    if updated < created {
        return Err("brief.updatedAt cannot precede createdAt".into());
    }
    Ok(())
}

fn check_references(
    connection: &Connection,
    character_id: &str,
    references: &Value,
) -> Result<(), String> {
    let items = references.as_array().ok_or("invalid reference list")?;
    for item in items {
        let asset_id = item.as_str().ok_or("invalid reference asset ID")?;
        let approved: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM creator_assets
                 WHERE id = ?1 AND character_id = ?2 AND review_state = 'approved'",
                params![asset_id, character_id],
                |row| row.get(0),
            )
            .map_err(|error| error.to_string())?;
        if approved != 1 {
            return Err("reference assets must be approved and belong to this character".into());
        }
    }
    Ok(())
}

pub fn list_characters(connection: &Connection) -> Result<Vec<Value>, String> {
    let mut statement = connection
        .prepare("SELECT profile_json FROM creator_characters ORDER BY updated_at DESC, id")
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([], |row| row.get::<_, String>(0))
        .map_err(|error| error.to_string())?;
    rows.map(|row| {
        let raw = row.map_err(|error| error.to_string())?;
        serde_json::from_str(&raw).map_err(|_| "stored creator profile is invalid".to_string())
    })
    .collect()
}

pub fn get_character(connection: &Connection, id: &str) -> Result<Option<Value>, String> {
    let raw: Option<String> = connection
        .query_row(
            "SELECT profile_json FROM creator_characters WHERE id = ?1",
            [id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|error| error.to_string())?;
    raw.map(|value| {
        serde_json::from_str(&value).map_err(|_| "stored creator profile is invalid".to_string())
    })
    .transpose()
}

pub fn save_character(connection: &mut Connection, profile: &Value) -> Result<Value, String> {
    validate_character_profile(profile)?;
    let id = profile["id"].as_str().ok_or("profile ID is missing")?;
    let name = profile["name"].as_str().ok_or("profile name is missing")?;
    let kind = profile["kind"].as_str().ok_or("profile kind is missing")?;
    let schema_version = profile["schemaVersion"]
        .as_i64()
        .ok_or("schema version is invalid")?;
    let version = profile["currentVersion"]
        .as_i64()
        .ok_or("profile version is invalid")?;
    let created_at = profile["createdAt"]
        .as_str()
        .ok_or("createdAt is missing")?;
    let updated_at = profile["updatedAt"]
        .as_str()
        .ok_or("updatedAt is missing")?;
    let profile_json = profile.to_string();
    let references = &profile["referenceAssetIds"];

    let transaction = connection
        .transaction()
        .map_err(|error| error.to_string())?;
    let current: Option<(i64, String, String)> = transaction
        .query_row(
            "SELECT current_version, created_at, updated_at
             FROM creator_characters WHERE id = ?1",
            [id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .optional()
        .map_err(|error| error.to_string())?;

    match current {
        None => {
            if version != 1 {
                return Err("a new character must begin at version 1".into());
            }
            transaction.execute(
                "INSERT INTO creator_characters
                 (id, schema_version, name, kind, profile_json, current_version, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                params![id, schema_version, name, kind, profile_json, version, created_at, updated_at],
            ).map_err(|error| error.to_string())?;
        }
        Some((current_version, original_created_at, previous_updated_at)) => {
            let expected_version = current_version
                .checked_add(1)
                .ok_or("creator character version overflow")?;
            if version != expected_version {
                return Err(
                    "stale character edit: create the next version from the latest profile".into(),
                );
            }
            if created_at != original_created_at {
                return Err("character createdAt is immutable".into());
            }
            let previous_time = time::OffsetDateTime::parse(
                &previous_updated_at,
                &time::format_description::well_known::Rfc3339,
            )
            .map_err(|_| "stored updatedAt is invalid".to_string())?;
            let next_time = time::OffsetDateTime::parse(
                updated_at,
                &time::format_description::well_known::Rfc3339,
            )
            .map_err(|_| "profile.updatedAt is invalid".to_string())?;
            if next_time < previous_time {
                return Err("profile.updatedAt cannot move backwards".into());
            }
            transaction
                .execute(
                    "UPDATE creator_characters
                 SET schema_version = ?2, name = ?3, kind = ?4, profile_json = ?5,
                     current_version = ?6, updated_at = ?7
                 WHERE id = ?1",
                    params![
                        id,
                        schema_version,
                        name,
                        kind,
                        profile_json,
                        version,
                        updated_at
                    ],
                )
                .map_err(|error| error.to_string())?;
        }
    }

    check_references(&transaction, id, references)?;
    transaction
        .execute(
            "DELETE FROM creator_character_references WHERE character_id = ?1",
            [id],
        )
        .map_err(|error| error.to_string())?;
    for (ordinal, item) in references.as_array().unwrap().iter().enumerate() {
        let asset_id = item.as_str().ok_or("reference asset ID is invalid")?;
        transaction
            .execute(
                "INSERT INTO creator_character_references (character_id, asset_id, ordinal)
             VALUES (?1, ?2, ?3)",
                params![id, asset_id, ordinal as i64],
            )
            .map_err(|error| error.to_string())?;
    }

    transaction
        .execute(
            "INSERT INTO creator_character_versions
         (character_id, version, profile_snapshot_json, review_state, created_at, approved_at)
         VALUES (?1, ?2, ?3, 'draft', ?4, NULL)",
            params![id, version, profile_json, updated_at],
        )
        .map_err(|error| error.to_string())?;
    transaction.commit().map_err(|error| error.to_string())?;
    Ok(profile.clone())
}

pub fn list_versions(connection: &Connection, character_id: &str) -> Result<Vec<Value>, String> {
    let mut statement = connection
        .prepare(
            "SELECT version, profile_snapshot_json, review_state, created_at, approved_at
         FROM creator_character_versions WHERE character_id = ?1 ORDER BY version DESC",
        )
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([character_id], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, Option<String>>(4)?,
            ))
        })
        .map_err(|error| error.to_string())?;
    rows.map(|row| {
        let (version, snapshot, review_state, created_at, approved_at) =
            row.map_err(|error| error.to_string())?;
        let profile_snapshot: Value = serde_json::from_str(&snapshot)
            .map_err(|_| "stored creator version is invalid".to_string())?;
        Ok(json!({
            "characterId": character_id,
            "version": version,
            "profileSnapshot": profile_snapshot,
            "reviewState": review_state,
            "createdAt": created_at,
            "approvedAt": approved_at
        }))
    })
    .collect()
}

pub fn review_version(
    connection: &Connection,
    character_id: &str,
    version: i64,
    outcome: &str,
) -> Result<(), String> {
    if !["approved", "rejected", "archived"].contains(&outcome) {
        return Err("unsupported creator review outcome".into());
    }
    let approved_at = if outcome == "approved" {
        Some(crate::timestamp())
    } else {
        None
    };
    let changed = connection
        .execute(
            "UPDATE creator_character_versions
         SET review_state = ?3, approved_at = ?4
         WHERE character_id = ?1 AND version = ?2
           AND review_state IN ('draft', 'pending_review')",
            params![character_id, version, outcome, approved_at],
        )
        .map_err(|error| error.to_string())?;
    if changed != 1 {
        return Err("creator version is missing or has already been reviewed".into());
    }
    Ok(())
}

pub fn restore_version(
    connection: &mut Connection,
    character_id: &str,
    version: i64,
) -> Result<Value, String> {
    let mut profile = get_version_snapshot(connection, character_id, version)?
        .ok_or("creator version was not found")?;
    let current_version: i64 = connection
        .query_row(
            "SELECT current_version FROM creator_characters WHERE id = ?1",
            [character_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|error| error.to_string())?
        .ok_or("creator character was not found")?;
    let next_version = current_version
        .checked_add(1)
        .ok_or("creator version overflow")?;
    profile["currentVersion"] = json!(next_version);
    profile["updatedAt"] = json!(crate::timestamp());
    save_character(connection, &profile)
}

fn get_version_snapshot(
    connection: &Connection,
    character_id: &str,
    version: i64,
) -> Result<Option<Value>, String> {
    let raw: Option<String> = connection
        .query_row(
            "SELECT profile_snapshot_json FROM creator_character_versions
         WHERE character_id = ?1 AND version = ?2",
            params![character_id, version],
            |row| row.get(0),
        )
        .optional()
        .map_err(|error| error.to_string())?;
    raw.map(|value| {
        serde_json::from_str(&value).map_err(|_| "stored creator version is invalid".to_string())
    })
    .transpose()
}

pub fn save_brief(connection: &mut Connection, brief: &Value) -> Result<Value, String> {
    validate_creator_brief(brief)?;
    let id = brief["id"].as_str().ok_or("brief ID is missing")?;
    let state = brief_state(&brief["state"])?;
    let db_state = state;
    let character_id = brief.get("characterId").and_then(Value::as_str);
    let created_at = brief["createdAt"]
        .as_str()
        .ok_or("brief createdAt is missing")?;
    let updated_at = brief["updatedAt"]
        .as_str()
        .ok_or("brief updatedAt is missing")?;
    if let Some(character_id) = character_id {
        let exists: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM creator_characters WHERE id = ?1",
                [character_id],
                |row| row.get(0),
            )
            .map_err(|error| error.to_string())?;
        if exists != 1 {
            return Err("linked creator character was not found".into());
        }
        check_references(connection, character_id, &brief["referenceAssetIds"])?;
    } else if brief["referenceAssetIds"]
        .as_array()
        .is_some_and(|items| !items.is_empty())
    {
        return Err("unlinked creator briefs cannot reference character assets".into());
    }

    let transaction = connection
        .transaction()
        .map_err(|error| error.to_string())?;
    let existing: Option<(String, String)> = transaction
        .query_row(
            "SELECT created_at, review_state FROM creator_briefs WHERE id = ?1",
            [id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(|error| error.to_string())?;
    match existing {
        None => {
            transaction.execute(
                "INSERT INTO creator_briefs
                 (id, schema_version, character_id, brief_json, review_state, created_at, updated_at)
                 VALUES (?1, 1, ?2, ?3, ?4, ?5, ?6)",
                params![id, character_id, brief.to_string(), db_state, created_at, updated_at],
            ).map_err(|error| error.to_string())?;
        }
        Some((original_created, previous_state)) => {
            if original_created != created_at {
                return Err("brief createdAt is immutable".into());
            }
            if !["draft", "pending_review"].contains(&previous_state.as_str()) {
                return Err("a reviewed creator brief cannot be overwritten".into());
            }
            transaction
                .execute(
                    "UPDATE creator_briefs
                 SET character_id = ?2, brief_json = ?3, review_state = ?4, updated_at = ?5
                 WHERE id = ?1",
                    params![id, character_id, brief.to_string(), db_state, updated_at],
                )
                .map_err(|error| error.to_string())?;
        }
    }
    transaction.commit().map_err(|error| error.to_string())?;
    Ok(brief.clone())
}

pub fn list_briefs(connection: &Connection) -> Result<Vec<Value>, String> {
    let mut statement = connection
        .prepare("SELECT brief_json FROM creator_briefs ORDER BY updated_at DESC, id")
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([], |row| row.get::<_, String>(0))
        .map_err(|error| error.to_string())?;
    rows.map(|row| {
        let raw = row.map_err(|error| error.to_string())?;
        serde_json::from_str(&raw).map_err(|_| "stored creator brief is invalid".to_string())
    })
    .collect()
}

pub fn delete_brief(connection: &Connection, id: &str) -> Result<(), String> {
    let changed = connection.execute(
        "DELETE FROM creator_briefs WHERE id = ?1 AND review_state IN ('draft', 'pending_review')",
        [id],
    ).map_err(|error| error.to_string())?;
    if changed != 1 {
        return Err("only an unreviewed creator brief can be deleted".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{
        delete_brief, get_character, list_briefs, list_characters, list_versions, restore_version,
        review_version, save_brief, save_character, validate_character_profile,
    };
    use crate::creator;
    use rusqlite::Connection;
    use serde_json::{json, Value};

    fn database() -> Connection {
        let connection = Connection::open_in_memory().unwrap();
        connection
            .execute_batch("PRAGMA foreign_keys = ON;")
            .unwrap();
        creator::migrate(&connection).unwrap();
        connection
    }

    fn profile() -> Value {
        json!({
            "schemaVersion": 1,
            "id": "character-001",
            "name": "Miso",
            "kind": "creature",
            "description": "A small cloud fox companion.",
            "appearance": {
                "traits": ["soft silver fur", "amber eyes"],
                "palette": ["#c9cbd2", "#c99b52"]
            },
            "artDirection": {"style": "illustration_2d"},
            "referenceAssetIds": [],
            "currentVersion": 1,
            "createdAt": "2026-12-08T00:00:00.000Z",
            "updatedAt": "2026-12-08T00:00:00.000Z"
        })
    }

    fn brief() -> Value {
        json!({
            "schemaVersion": 1,
            "id": "brief-001",
            "name": "Miso",
            "subjectKind": "creature",
            "description": "A silver cloud fox.",
            "appearance": {
                "traits": ["silver fur"],
                "palette": ["#c9cbd2"]
            },
            "artDirection": {"style": "illustration_2d"},
            "referenceAssetIds": [],
            "state": "ready_for_review",
            "createdAt": "2026-12-08T00:00:00.000Z",
            "updatedAt": "2026-12-08T00:00:00.000Z"
        })
    }

    #[test]
    fn profile_contract_rejects_unknown_fields_and_invalid_shapes() {
        assert!(validate_character_profile(&profile()).is_ok());
        let mut invalid = profile();
        invalid["unexpected"] = json!(true);
        assert!(validate_character_profile(&invalid).is_err());
        let mut invalid_style = profile();
        invalid_style["artDirection"]["style"] = json!("unbounded");
        assert!(validate_character_profile(&invalid_style).is_err());
        let mut invalid_path = profile();
        invalid_path["referenceAssetIds"] = json!(["bad id"]);
        assert!(validate_character_profile(&invalid_path).is_err());
    }

    #[test]
    fn profile_saves_create_immutable_numbered_snapshots() {
        let mut db = database();
        let first = profile();
        save_character(&mut db, &first).unwrap();
        let mut second = first.clone();
        second["name"] = json!("Miso evolved");
        second["currentVersion"] = json!(2);
        second["updatedAt"] = json!("2026-12-08T00:00:01.000Z");
        save_character(&mut db, &second).unwrap();

        let versions = list_versions(&db, "character-001").unwrap();
        assert_eq!(versions.len(), 2);
        assert_eq!(versions[0]["version"], 2);
        assert_eq!(versions[0]["profileSnapshot"]["name"], "Miso evolved");
        assert_eq!(versions[1]["profileSnapshot"]["name"], "Miso");
        assert_eq!(
            get_character(&db, "character-001").unwrap().unwrap()["currentVersion"],
            2
        );
        assert_eq!(list_characters(&db).unwrap().len(), 1);
    }

    #[test]
    fn stale_updates_are_rejected_without_mutating_current_profile() {
        let mut db = database();
        save_character(&mut db, &profile()).unwrap();
        let mut stale = profile();
        stale["name"] = json!("Stale overwrite");
        assert!(save_character(&mut db, &stale).is_err());
        let current = get_character(&db, "character-001").unwrap().unwrap();
        assert_eq!(current["name"], "Miso");
        assert_eq!(list_versions(&db, "character-001").unwrap().len(), 1);
    }

    #[test]
    fn reviewed_versions_are_immutable_and_restore_creates_a_new_version() {
        let mut db = database();
        save_character(&mut db, &profile()).unwrap();
        review_version(&db, "character-001", 1, "approved").unwrap();
        assert!(review_version(&db, "character-001", 1, "rejected").is_err());
        let restored = restore_version(&mut db, "character-001", 1).unwrap();
        assert_eq!(restored["currentVersion"], 2);
        assert_eq!(restored["name"], "Miso");
        assert_eq!(list_versions(&db, "character-001").unwrap().len(), 2);
    }

    #[test]
    fn creator_briefs_are_reviewable_and_reviewed_records_cannot_be_overwritten() {
        let mut db = database();
        let draft = brief();
        save_brief(&mut db, &draft).unwrap();
        assert_eq!(list_briefs(&db).unwrap().len(), 1);
        let mut invalid = draft.clone();
        invalid["state"] = json!("approved");
        assert!(save_brief(&mut db, &invalid).is_err());

        let changed = db
            .execute(
                "UPDATE creator_briefs SET review_state = 'approved' WHERE id = 'brief-001'",
                [],
            )
            .unwrap();
        assert_eq!(changed, 1);
        assert!(save_brief(&mut db, &draft).is_err());
        assert!(delete_brief(&db, "brief-001").is_err());
    }

    #[test]
    fn draft_brief_can_be_deleted_but_reviewed_brief_cannot() {
        let mut db = database();
        let mut draft = brief();
        draft["state"] = json!("draft");
        save_brief(&mut db, &draft).unwrap();
        delete_brief(&db, "brief-001").unwrap();
        assert!(list_briefs(&db).unwrap().is_empty());
    }
    #[test]
    fn saving_character_at_maximum_version_returns_overflow_error_without_panicking() {
        let mut db = database();
        save_character(&mut db, &profile()).unwrap();
        db.execute(
            "UPDATE creator_characters SET current_version = ?1 WHERE id = ?2",
            rusqlite::params![i64::MAX, "character-001"],
        )
        .unwrap();

        let mut next = profile();
        next["currentVersion"] = json!(i64::MAX);
        next["updatedAt"] = json!("2026-12-09T00:00:00.000Z");
        let error = save_character(&mut db, &next).unwrap_err();

        assert!(error.contains("version overflow"));
        let stored_version: i64 = db
            .query_row(
                "SELECT current_version FROM creator_characters WHERE id = ?1",
                ["character-001"],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(stored_version, i64::MAX);
        assert_eq!(list_versions(&db, "character-001").unwrap().len(), 1);
    }
}
