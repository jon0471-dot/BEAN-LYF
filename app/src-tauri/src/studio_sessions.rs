//! Studio drafts live in the profile DB. Linking a draft to a pet is one-way.
use crate::{
    pets::{after_save, save_in, PetProfile},
    timestamp, AppState,
};
use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::Serialize;
use serde_json::{Map, Value};
use tauri::State;

pub(super) fn install(db: &Connection) -> rusqlite::Result<()> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS studio_sessions (
            id TEXT PRIMARY KEY NOT NULL,
            companion_id TEXT REFERENCES companions(id) ON DELETE CASCADE,
            title TEXT NOT NULL, data TEXT NOT NULL,
            revision INTEGER NOT NULL CHECK(revision > 0),
            updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS studio_by_pet ON studio_sessions(companion_id);
        CREATE INDEX IF NOT EXISTS studio_recent ON studio_sessions(updated_at DESC);
        CREATE TABLE IF NOT EXISTS companion_models (
            companion_id TEXT PRIMARY KEY NOT NULL REFERENCES companions(id) ON DELETE CASCADE,
            asset_key TEXT NOT NULL, data TEXT NOT NULL
        );",
    )
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Session {
    id: String,
    pet_id: Option<String>,
    title: String,
    revision: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    data: Option<String>,
}

fn session(row: &Row<'_>) -> rusqlite::Result<Session> {
    Ok(Session {
        id: row.get(0)?,
        pet_id: row.get(1)?,
        title: row.get(2)?,
        revision: row.get(3)?,
        data: row.get(4)?,
    })
}

const STALE: &str = "This creation session was changed or deleted. Reopen it before editing.";

fn store(
    db: &Connection,
    id: &str,
    pet: Option<&str>,
    title: &str,
    data: &str,
    revision: i64,
) -> Result<i64, String> {
    if id.is_empty()
        || id.len() > 128
        || !id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
        || title.trim().is_empty()
        || title.chars().count() > 200
        || title.contains('\0')
        || !(0..i64::MAX).contains(&revision)
    {
        return Err("Invalid creation session identity, title or revision.".into());
    }
    if data.len() > 16 * 1024 * 1024 {
        return Err("Creation exceeds 16 MiB. Reduce attachments before saving.".into());
    }
    serde_json::from_str::<serde::de::IgnoredAny>(data).map_err(|_| "Invalid creation data.")?;
    // A stale update must never reinsert a session deleted by a cascade.
    let sql = if revision == 0 {
        "INSERT INTO studio_sessions(id,companion_id,title,data,updated_at,revision)
         VALUES (?1,?2,?3,?4,?5,?6+1) ON CONFLICT(id) DO NOTHING"
    } else {
        "UPDATE studio_sessions SET companion_id=?2,title=?3,data=?4,updated_at=?5,revision=revision+1
         WHERE id=?1 AND revision=?6 AND (companion_id IS NULL OR companion_id=?2)"
    };
    match db.execute(sql, params![id, pet, title, data, timestamp(), revision]) {
        Ok(1) => Ok(revision + 1),
        Ok(_) => Err(STALE.into()),
        Err(e) => Err(format!("Could not save creation session: {e}")),
    }
}

fn load(db: &Connection, id: &str) -> Result<Session, String> {
    db.query_row(
        "SELECT id,companion_id,title,revision,data FROM studio_sessions WHERE id=?1",
        [id],
        session,
    )
    .map_err(|e| e.to_string())
}

fn list(db: &Connection) -> Result<Vec<Session>, String> {
    let mut stmt = db.prepare(
        "SELECT id,companion_id,title,revision,NULL FROM studio_sessions ORDER BY updated_at DESC,rowid DESC"
    ).map_err(|e| e.to_string())?;
    let sessions = stmt.query_map([], session).map_err(|e| e.to_string())?;
    sessions
        .collect::<rusqlite::Result<_>>()
        .map_err(|e| e.to_string())
}

fn delete(db: &Connection, id: &str, revision: i64) -> Result<(), String> {
    match db.execute(
        "DELETE FROM studio_sessions WHERE id=?1 AND revision=?2",
        params![id, revision],
    ) {
        Ok(1) => Ok(()),
        Ok(_) => Err(STALE.into()),
        Err(e) => Err(e.to_string()),
    }
}

fn connection(state: &AppState) -> Result<std::sync::MutexGuard<'_, Connection>, String> {
    state
        .connection
        .lock()
        .map_err(|_| "Database unavailable".to_owned())
}

#[tauri::command]
pub(super) async fn studio_store(
    state: State<'_, AppState>,
    id: String,
    pet_id: Option<String>,
    data: String,
    title: String,
    revision: i64,
) -> Result<i64, String> {
    store(
        &*connection(&state)?,
        &id,
        pet_id.as_deref(),
        &title,
        &data,
        revision,
    )
}
#[tauri::command]
pub(super) async fn studio_load(state: State<'_, AppState>, id: String) -> Result<Session, String> {
    load(&*connection(&state)?, &id)
}
#[tauri::command]
pub(super) async fn studio_list(state: State<'_, AppState>) -> Result<Vec<Session>, String> {
    list(&*connection(&state)?)
}
#[tauri::command]
pub(super) async fn studio_delete(
    state: State<'_, AppState>,
    id: String,
    revision: i64,
) -> Result<(), String> {
    delete(&*connection(&state)?, &id, revision)
}

type Project = Map<String, Value>;

// Reconstruct only the changes made by the approval dialog. In particular,
// a failed or unsupported check cannot become a user-confirmed check.
fn matches_approval(saved: &Value, selected: &Value, rename: bool) -> bool {
    if !saved.is_object() || saved["rejected"] == true {
        return false;
    }
    let mut expected = saved.clone();
    if rename {
        expected["name"] = selected["name"].clone();
    }
    if let Some(intent) = expected.get_mut("intent") {
        let Some(items) = intent.get_mut("requirements").and_then(Value::as_array_mut) else {
            return false;
        };
        for (i, item) in items.iter_mut().enumerate() {
            if item["key"] == "name" {
                item["expected"] = selected["name"].clone();
            }
            if item["state"] == "NEEDS USER INPUT"
                && selected["intent"]["requirements"][i]["state"] == "COMPLETED"
            {
                item["state"] = "COMPLETED".into();
                item["evidence"] = "Confirmed by the user during approval.".into();
            }
        }
        intent["reviewed"] = true.into();
    }
    expected == *selected
}

// Reopening an interrupted session can update progress before the next save.
fn matches_turns(saved: Option<&Value>, proposed: Option<&Value>) -> bool {
    if saved == proposed {
        return true;
    }
    let (Some(before), Some(after)) = (
        saved.and_then(Value::as_array),
        proposed.and_then(Value::as_array),
    ) else {
        return false;
    };
    before.len() == after.len()
        && before.iter().zip(after).all(|(old, new)| {
            if old == new || old["retry"] != true || old["note"] != "Planning…" {
                return old == new;
            }
            let mut interrupted = old.clone();
            interrupted["note"] = "Interrupted. Retry to continue.".into();
            if let Some(steps) = interrupted["steps"].as_array_mut() {
                for step in steps {
                    if step["state"] == "waiting" || step["state"] == "running" {
                        step["state"] = "stopped".into();
                    }
                }
            }
            interrupted == *new
        })
}

fn validate_review(saved: &Project, body: &Project, draft: &PetProfile) -> anyhow::Result<()> {
    use anyhow::ensure;
    // Only sessions that already lacked versions can use the legacy path.
    if !saved.contains_key("versions") && !body.contains_key("versions") {
        return Ok(());
    }
    let before = saved
        .get("versions")
        .and_then(Value::as_array)
        .ok_or_else(|| anyhow::anyhow!("Missing saved design revisions"))?;
    let versions = body
        .get("versions")
        .and_then(Value::as_array)
        .ok_or_else(|| anyhow::anyhow!("Missing design revisions"))?;
    let index = body
        .get("cursor")
        .and_then(Value::as_u64)
        .and_then(|v| usize::try_from(v).ok())
        .ok_or_else(|| anyhow::anyhow!("Missing design revision"))?;
    let s = versions
        .get(index)
        .ok_or_else(|| anyhow::anyhow!("Unknown design revision"))?;
    ensure!(s["rejected"] != true, "A rejected draft cannot be approved");
    if let Some(revision) = saved.get("petRevision") {
        ensure!(revision.as_i64() == Some(draft.revision), STALE);
    }
    ensure!(
        saved.get("images") == body.get("images")
            && matches_turns(saved.get("turns"), body.get("turns")),
        "The creation instructions or reference images changed after review"
    );
    // The history picker can move without persisting the cursor. A rename
    // appends one copy of the selected revision and leaves all originals intact.
    let matches = if versions.len() == before.len() {
        versions[..index] == before[..index]
            && versions[index + 1..] == before[index + 1..]
            && matches_approval(&before[index], s, false)
    } else {
        index == before.len()
            && versions.len() == index + 1
            && versions[..index] == before[..]
            && before
                .iter()
                .any(|old| old["name"] != s["name"] && matches_approval(old, s, true))
    };
    ensure!(
        matches,
        "The saved design or requirements changed after review"
    );
    if let Some(intent) = s.get("intent") {
        ensure!(
            intent["reviewed"] == true && body.get("published") == body.get("cursor"),
            "Review this revision before saving"
        );
        let requirements = intent["requirements"]
            .as_array()
            .filter(|items| !items.is_empty())
            .ok_or_else(|| anyhow::anyhow!("Invalid requirements"))?;
        let original = intent["original"]
            .as_str()
            .unwrap_or_default()
            .to_ascii_lowercase();
        let optional_concept = s["imageKey"] != s["concept"]
            && !["concept", "portrait", "image", "repaint", "redraw"]
                .iter()
                .any(|word| original.contains(word));
        for item in requirements {
            ensure!(
                item["state"] == "COMPLETED"
                    || (item["key"] == "concept"
                        && item["state"] == "NEEDS USER INPUT"
                        && optional_concept),
                "Unresolved creation requirement"
            );
        }
    }
    let image = s["imageKey"]
        .as_str()
        .map(|key| {
            body.get("images")
                .and_then(|images| images.get(key))
                .and_then(|val| val.as_str())
                .ok_or_else(|| anyhow::anyhow!("Missing artwork"))
        })
        .transpose()?;
    ensure!(
        s["name"] == draft.name
            && s["appearance"] == draft.appearance
            && s["personality"] == draft.personality
            && s["accent"] == draft.accent
            && s["config"] == serde_json::to_value(&draft.config)?
            && image == draft.image.as_deref(),
        "The draft changed after review"
    );
    Ok(())
}

fn published_model(db: &Connection, id: &str, key: &str) -> Result<String, String> {
    db.query_row("SELECT m.data FROM companion_models m JOIN pet_profiles p ON p.companion_id=m.companion_id
      WHERE m.companion_id=?1 AND m.asset_key=?2 AND json_extract(p.config,'$.modelKey')=m.asset_key",
      params![id,key],|row| row.get(0)).map_err(|_| "The approved rig is unavailable for this companion.".to_string())
}

#[tauri::command]
pub(super) async fn studio_model(
    state: State<'_, AppState>,
    id: String,
    key: String,
) -> Result<String, String> {
    published_model(&*connection(&state)?, &id, &key)
}

fn publish(
    db: &mut Connection,
    id: &str,
    revision: i64,
    title: &str,
    data: &str,
    draft: PetProfile,
) -> anyhow::Result<PetProfile> {
    anyhow::ensure!(
        revision > 0 && data.len() <= 16 * 1024 * 1024,
        "Invalid session revision or data size"
    );
    let mut body: Project = serde_json::from_str(data)?;
    let tx = db.transaction()?;
    let owner = (!draft.id.is_empty()).then_some(draft.id.as_str());
    let saved: String = tx
        .query_row(
            "SELECT data FROM studio_sessions WHERE id=?1 AND revision=?2 AND companion_id IS ?3",
            params![id, revision, owner],
            |row| row.get(0),
        )
        .optional()?
        .ok_or_else(|| anyhow::anyhow!(STALE))?;
    validate_review(&serde_json::from_str(&saved)?, &body, &draft)?;
    let pet = save_in(&tx, draft)?;
    if let Some(key) = pet.config.get("modelKey") {
        let asset = body
            .get("images")
            .and_then(|v| v.get(key))
            .and_then(Value::as_str)
            .ok_or_else(|| anyhow::anyhow!("The reviewed 3D asset is missing."))?;
        anyhow::ensure!(
            !key.is_empty()
                && key.len() <= 128
                && asset.len() <= 5_592_512
                && (asset.starts_with("data:model/gltf-binary;base64,")
                    || asset.starts_with("data:model/gltf+json;base64,")),
            "Invalid model asset"
        );
        tx.execute(
            "INSERT INTO companion_models(companion_id,asset_key,data) VALUES(?1,?2,?3)
         ON CONFLICT(companion_id) DO UPDATE SET asset_key=excluded.asset_key,data=excluded.data",
            params![pet.id, key, asset],
        )?;
    } else {
        tx.execute(
            "DELETE FROM companion_models WHERE companion_id=?1",
            [&pet.id],
        )?;
    }
    body.insert("petRevision".into(), pet.revision.into());
    store(
        &tx,
        id,
        Some(&pet.id),
        title,
        &serde_json::to_string(&body)?,
        revision,
    )
    .map_err(anyhow::Error::msg)?;
    tx.commit()?;
    Ok(pet)
}

#[tauri::command]
pub(super) async fn studio_publish(
    state: State<'_, AppState>,
    window: tauri::WebviewWindow,
    id: String,
    revision: i64,
    title: String,
    data: String,
    draft: PetProfile,
) -> Result<PetProfile, String> {
    let pet = publish(
        &mut *connection(&state)?,
        &id,
        revision,
        &title,
        &data,
        draft,
    )
    .map_err(|e| e.to_string())?;
    after_save(&window, &pet);
    Ok(pet)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn ivy() -> PetProfile {
        PetProfile {
            id: String::new(),
            name: "Ivy".into(),
            personality: "Gentle".into(),
            appearance: "Dragon".into(),
            accent: "#6699cc".into(),
            is_active: false,
            archived: false,
            hidden: false,
            revision: 0,
            config: Default::default(),
            image: None,
        }
    }

    fn review_session() -> Value {
        json!({
            "cursor": 1,
            "petRevision": 0,
            "images": {"source": "original", "preview": "optional concept"},
            "turns": [{"id":"t", "text":"Dragon, no wings", "attachment":"source", "result":0}],
            "versions": [{
                "name":"Ivy", "appearance":"Dragon", "personality":"Gentle", "config":{},
                "accent":"#6699cc", "concept":"preview",
                "intent":{"original":"Dragon, no wings", "reference":"source", "requirements":[
                    {"key":"name", "state":"COMPLETED", "expected":"Ivy"},
                    {"key":"wings", "negative":true, "state":"NEEDS USER INPUT"},
                    {"key":"concept", "state":"NEEDS USER INPUT"}
                ]}
            }, {
                "name":"Ivy", "appearance":"Dragon", "personality":"Gentle", "config":{},
                "accent":"#6699cc", "rejected":true
            }]
        })
    }

    fn confirm(mut session: Value) -> Value {
        session["cursor"] = 0.into();
        session["published"] = 0.into();
        let intent = &mut session["versions"][0]["intent"];
        intent["reviewed"] = true.into();
        intent["requirements"][1]["state"] = "COMPLETED".into();
        intent["requirements"][1]["evidence"] = "Confirmed by the user during approval.".into();
        session
    }

    #[test]
    fn publication_preserves_the_stored_requirements_rejections_and_references() {
        let root = tempfile::tempdir().unwrap();
        let mut db = crate::open_database(root.path()).unwrap();
        let saved = review_session();
        store(&db, "s", None, "Ivy", &saved.to_string(), 0).unwrap();
        let approved = confirm(saved.clone());
        let mut reject = |body: &Value, pet: PetProfile| {
            assert!(publish(&mut db, "s", 1, "Ivy", &body.to_string(), pet).is_err());
        };
        reject(&json!({}), ivy());
        let mut changed = approved.clone();
        changed["versions"][0]
            .as_object_mut()
            .unwrap()
            .remove("intent");
        reject(&changed, ivy());
        for (path, value) in [
            ("/versions/0/intent/requirements", json!([])),
            ("/versions/0/intent/requirements/1/negative", json!(false)),
            (
                "/versions/0/intent/requirements/1/evidence",
                json!("Unverified"),
            ),
            ("/versions/0/intent/reference", json!("preview")),
            ("/images/source", json!("replacement")),
            ("/turns/0/attachment", json!("preview")),
            ("/versions/1/rejected", json!(false)),
        ] {
            let mut changed = approved.clone();
            *changed.pointer_mut(path).unwrap() = value;
            reject(&changed, ivy());
        }
        let mut changed = approved.clone();
        changed["versions"][0]["appearance"] = "Cat".into();
        reject(
            &changed,
            PetProfile {
                appearance: "Cat".into(),
                ..ivy()
            },
        );
        let mut changed = saved.clone();
        changed["published"] = 1.into();
        changed["versions"][1]
            .as_object_mut()
            .unwrap()
            .remove("rejected");
        reject(&changed, ivy());
        let unchanged = load(&db, "s").unwrap();
        assert_eq!(unchanged.revision, 1);
        assert_eq!(unchanged.data.unwrap(), saved.to_string());
        assert!(unchanged.pet_id.is_none());
        let pet = publish(&mut db, "s", 1, "Ivy", &approved.to_string(), ivy()).unwrap();
        assert_eq!(pet.name, "Ivy");
    }

    #[test]
    fn approval_can_append_a_rename_of_an_earlier_design_only() {
        let root = tempfile::tempdir().unwrap();
        let mut db = crate::open_database(root.path()).unwrap();
        let saved = review_session();
        store(&db, "s", None, "Ivy", &saved.to_string(), 0).unwrap();
        let mut rename = saved.clone();
        let mut copy = confirm(saved.clone())["versions"][0].take();
        copy["name"] = "Maple".into();
        copy["intent"]["requirements"][0]["expected"] = "Maple".into();
        rename["versions"].as_array_mut().unwrap().push(copy);
        rename["published"] = 2.into();
        rename["cursor"] = 2.into();
        let maple = PetProfile {
            name: "Maple".into(),
            ..ivy()
        };
        let mut changed = rename.clone();
        changed["versions"][2]["intent"]["requirements"]
            .as_array_mut()
            .unwrap()
            .remove(1);
        assert!(publish(&mut db, "s", 1, "Ivy", &changed.to_string(), maple.clone()).is_err());
        let pet = publish(&mut db, "s", 1, "Ivy", &rename.to_string(), maple).unwrap();
        assert_eq!(pet.name, "Maple");
        let result: Value = serde_json::from_str(&load(&db, "s").unwrap().data.unwrap()).unwrap();
        assert_eq!(result["versions"], rename["versions"]);
    }

    #[test]
    fn only_pending_user_checks_may_be_confirmed_and_requested_concepts_need_review() {
        for state in ["FAILED", "NOT SUPPORTED", "IN PROGRESS", "REQUIRED"] {
            let mut saved = review_session();
            saved["versions"][0]["intent"]["requirements"][1]["state"] = state.into();
            let approved = confirm(saved.clone());
            assert!(validate_review(
                saved.as_object().unwrap(),
                approved.as_object().unwrap(),
                &ivy()
            )
            .is_err());
        }
        let mut saved = review_session();
        saved["versions"][0]["intent"]["original"] = "Draw a dragon portrait".into();
        let approved = confirm(saved.clone());
        assert!(validate_review(
            saved.as_object().unwrap(),
            approved.as_object().unwrap(),
            &ivy()
        )
        .is_err());
    }

    #[test]
    fn interrupted_progress_does_not_block_an_unchanged_legacy_snapshot() {
        let saved = json!({
            "cursor":0, "petRevision":0,
            "versions":[{"name":"Ivy","appearance":"Dragon","personality":"Gentle","config":{},"accent":"#6699cc"}],
            "turns":[{"text":"Change the eyes","note":"Planning…","retry":true,"steps":[{"state":"running"}]}]
        });
        let mut approved = saved.clone();
        approved["published"] = 0.into();
        approved["turns"][0]["note"] = "Interrupted. Retry to continue.".into();
        approved["turns"][0]["steps"][0]["state"] = "stopped".into();
        let saved = saved.as_object().unwrap();
        let approved = approved.as_object().unwrap();
        validate_review(saved, approved, &ivy()).unwrap();
        let mut stale = ivy();
        stale.revision = 1;
        assert!(validate_review(saved, approved, &stale).is_err());
    }

    #[test]
    fn approved_model_is_owned_by_the_pet_and_survives_removing_the_workspace() {
        let root = tempfile::tempdir().unwrap();
        let mut db = crate::open_database(root.path()).unwrap();
        let mut draft = ivy();
        draft.config.insert("modelKey".into(), "local-model".into());
        draft.config.insert("runtimeFormat".into(), "3d".into());
        let data = "data:model/gltf-binary;base64,Z2xURg==";
        let session = json!({"cursor":0,"published":0,"petRevision":0,
            "images":{"local-model":data},"versions":[{"name":draft.name,"appearance":draft.appearance,
            "accent":draft.accent,"personality":draft.personality,"config":draft.config}]});
        store(&db, "scene", None, "Model", &session.to_string(), 0).unwrap();
        let mut altered = session.clone();
        altered["images"]["local-model"] = "data:model/gltf-binary;base64,AAAA".into();
        assert!(publish(
            &mut db,
            "scene",
            1,
            "Model",
            &altered.to_string(),
            draft.clone()
        )
        .is_err());
        let pet = publish(&mut db, "scene", 1, "Model", &session.to_string(), draft).unwrap();
        db.execute("DELETE FROM studio_sessions WHERE id='scene'", [])
            .unwrap();
        drop(db);
        let db = crate::open_database(root.path()).unwrap();
        assert_eq!(published_model(&db, &pet.id, "local-model").unwrap(), data);
        assert!(published_model(&db, "other", "local-model").is_err());
        assert!(published_model(&db, &pet.id, "other").is_err());
        db.execute("DELETE FROM companions WHERE id=?1", [&pet.id])
            .unwrap();
        assert_eq!(
            db.query_row("SELECT count(*) FROM companion_models", [], |r| r
                .get::<_, u32>(0))
                .unwrap(),
            0
        );
    }
    #[test]
    fn publication_links_once_and_rolls_back_on_either_conflict() {
        let root = tempfile::tempdir().unwrap();
        let mut db = crate::open_database(root.path()).unwrap();
        let draft = ivy();
        store(&db, "s", None, "First", "{}", 0).unwrap();
        let mut design = serde_json::json!({"cursor":0,"published":0,"versions":[{
            "name":"Ivy","appearance":"Dragon","personality":"Gentle","config":{},"accent":"#6699cc",
            "intent":{"reviewed":true,"requirements":[{"key":"subject","state":"COMPLETED"}]}
        }]});
        let body = design.as_object().unwrap();
        assert!(validate_review(body, body, &draft).is_ok());
        for state in [
            "FAILED",
            "NOT SUPPORTED",
            "NEEDS USER INPUT",
            "IN PROGRESS",
            "REQUIRED",
        ] {
            design["versions"][0]["intent"]["requirements"][0]["state"] = state.into();
            let body = design.as_object().unwrap();
            assert!(validate_review(body, body, &draft).is_err());
            assert!(publish(&mut db, "s", 1, "First", &design.to_string(), draft.clone()).is_err());
        }
        design["versions"][0]["intent"]["requirements"][0]["state"] = "COMPLETED".into();
        design["versions"][0]["rejected"] = true.into();
        assert!(publish(&mut db, "s", 1, "First", &design.to_string(), draft.clone()).is_err());
        design["versions"][0]["rejected"] = false.into();
        design["versions"][0]["config"]["sound"] = "roar".into();
        let body = design.as_object().unwrap();
        assert!(validate_review(body, body, &draft).is_err());
        assert!(publish(&mut db, "s", 1, "First", &design.to_string(), draft.clone()).is_err());
        assert_eq!(load(&db, "s").unwrap().revision, 1);
        let first = publish(&mut db, "s", 1, "First", "{}", draft.clone()).unwrap();
        assert!(publish(&mut db, "s", 1, "Stale", "{}", draft.clone()).is_err());
        assert!(publish(&mut db, "s", 2, "Unbound", "{}", draft).is_err());
        let saved = load(&db, "s").unwrap();
        assert_eq!(saved.pet_id.as_ref(), Some(&first.id));
        assert_eq!(
            serde_json::from_str::<serde_json::Value>(&saved.data.unwrap()).unwrap()["petRevision"],
            first.revision
        );
        let mut changed = first.clone();
        changed.name = "Maple".into();
        assert!(publish(&mut db, "s", 2, "", "{}", changed.clone()).is_err());
        assert_eq!(crate::pets::profile(&db, &first.id).unwrap().name, "Ivy");
        let second = publish(&mut db, "s", 2, "Change", "{}", changed).unwrap();
        assert_eq!(second.name, "Maple");
        assert!(publish(&mut db, "s", 3, "Stale", "{}", first).is_err());
        assert_eq!(load(&db, "s").unwrap().revision, 3);
        assert_eq!(
            db.query_row("SELECT count(*) FROM companions", [], |r| r
                .get::<_, i64>(0))
                .unwrap(),
            1
        );
    }

    #[test]
    fn prior_profile_gains_sessions_and_full_backup_restores_revisions() {
        let source = tempfile::tempdir().unwrap();
        let output = tempfile::tempdir().unwrap();
        let db = crate::open_database(source.path()).unwrap();
        db.execute_batch("DROP TABLE studio_sessions;
            INSERT INTO companions(id,name,appearance,personality,purpose,accent,created_at,updated_at)
            VALUES ('pip','Pip','','','','','','')").unwrap();
        drop(db);
        let db = crate::open_database(source.path()).unwrap();
        let data = r#"{"history":["Dragon","Gold eyes"],"animation":"fly"}"#;
        store(&db, "flight", None, "Flight", "{}", 0).unwrap();
        store(&db, "flight", Some("pip"), "Flight", data, 1).unwrap();
        drop(db);
        let copy = bean_profile::backup(source.path(), output.path()).unwrap();
        bean_profile::verify(&copy.folder, &copy.manifest_sha256).unwrap();
        let restored =
            bean_profile::restore(&copy.folder, output.path(), &copy.manifest_sha256).unwrap();
        let db = crate::open_database(&restored.folder).unwrap();
        let session = load(&db, "flight").unwrap();
        assert_eq!(session.revision, 2);
        assert_eq!(session.pet_id.as_deref(), Some("pip"));
        assert_eq!(session.data.as_deref(), Some(data));
    }
    #[test]
    fn isolated_drafts_survive_restart_and_follow_only_their_owner() {
        let temp = tempfile::tempdir().unwrap();
        let db = crate::open_database(temp.path()).unwrap();
        db.execute_batch("INSERT INTO companions(id,name,appearance,personality,purpose,accent,created_at,updated_at) VALUES('a','A','','','','','',''),('b','B','','','','','','')").unwrap();
        assert_eq!(store(&db, "one", None, "First", "{}", 0).unwrap(), 1);
        assert!(store(&db, "one", None, "Other", "{}", 0).is_err());
        assert_eq!(store(&db, "one", Some("a"), "First", "[1]", 1).unwrap(), 2);
        assert!(store(&db, "one", Some("b"), "Other", "{}", 2).is_err());
        assert!(store(&db, "one", None, "Other", "{}", 2).is_err());
        assert!(store(&db, "one", Some("a"), "Other", "{}", 1).is_err());
        store(&db, "two", Some("b"), "Second", "{}", 0).unwrap();
        drop(db);
        let db = crate::open_database(temp.path()).unwrap();
        assert_eq!(load(&db, "one").unwrap().data.as_deref(), Some("[1]"));
        let recent = list(&db).unwrap();
        assert_eq!(recent[0].id, "two");
        assert!(recent[0].data.is_none());
        db.execute("DELETE FROM companions WHERE id='a'", [])
            .unwrap();
        assert!(load(&db, "one").is_err());
        assert!(store(&db, "one", None, "Other", "{}", 2).is_err());
        assert!(delete(&db, "two", 2).is_err());
        delete(&db, "two", 1).unwrap();
        assert!(list(&db).unwrap().is_empty());
    }
}
