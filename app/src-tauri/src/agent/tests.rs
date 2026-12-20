use super::*;
use std::time::{Duration, Instant};

fn call(runtime: &Runtime, method: &str, params: Value) -> Value {
    runtime.engine.request(&runtime.tx, method, params).unwrap()
}
#[test]
fn gateway_is_private_and_denies_unknown_methods_and_parameters() {
    let tmp = tempfile::tempdir().unwrap();
    let runtime = Runtime::new(tmp.path()).unwrap();
    let status = call(&runtime, "status", json!({}));
    let list = status["specialists"].as_array().unwrap();
    assert_eq!(list.len(), 6);
    assert!(list
        .iter()
        .any(|r| r["id"] == "GANGZII" && r["display_name"] == "GANZII"));
    for (method, p) in [
        ("shell.execute", json!({})),
        ("status", json!({"args":[]})),
        (
            "chat.start",
            json!({"prompt":"unsafe","conversation_id":"1","history_consent":false,"executable":"evil.exe"}),
        ),
        (
            "chat.start",
            json!({"conversation_id":"2","prompt":"x".repeat(65536),"history_consent":false}),
        ),
        (
            "chat.start",
            json!({"conversation_id":"2","prompt":"hi","history_consent":false,"proposal_mode":true}),
        ),
        (
            "specialist.chat.start",
            json!({"specialist_id":"LAXII","conversation_id":"2","prompt":"hello","history_consent":false}),
        ),
    ] {
        assert!(
            runtime.engine.request(&runtime.tx, method, p).is_err(),
            "{method}"
        );
    }
}
#[test]
fn legacy_conversations_need_consent_and_explicit_delete() {
    let tmp = tempfile::tempdir().unwrap();
    let file = tmp.path().join("bean-ai.sqlite3");
    let db = rusqlite::Connection::open(&file).unwrap();
    db.execute_batch("CREATE TABLE conversation_messages(message_id TEXT PRIMARY KEY,conversation_id TEXT NOT NULL,role TEXT NOT NULL,content TEXT NOT NULL,created_unix REAL NOT NULL);
        INSERT INTO conversation_messages VALUES('a','id','user','legacy memory',1);").unwrap();
    drop(db);
    let mut memory = memory::Memory::open(&file).unwrap();
    assert!(memory
        .context("id", true)
        .unwrap()
        .contains("legacy memory"));
    assert!(memory.context("id", false).unwrap().is_empty());
    memory
        .complete("id", false, "private", "ephemeral")
        .unwrap();
    assert!(memory.context("id", false).unwrap().contains("ephemeral"));
    assert!(!memory.context("id", true).unwrap().contains("private"));
    memory.complete("id", true, "hello", "hi").unwrap();
    drop(memory);
    let mut reopened = memory::Memory::open(&file).unwrap();
    assert_eq!(
        reopened.history("history.list", &json!({})).unwrap()["status"],
        "denied"
    );
    let mut p = json!({"conversation_id":"id","history_consent":true});
    assert_eq!(
        reopened.history("history.get", &p).unwrap()["messages"]
            .as_array()
            .unwrap()
            .len(),
        3
    );
    assert_eq!(
        reopened.history("history.delete", &p).unwrap()["status"],
        "denied"
    );
    p["confirmed"] = true.into();
    assert_eq!(
        reopened.history("history.delete", &p).unwrap()["deleted_messages"],
        3
    );
    assert!(reopened.context("id", true).unwrap().is_empty());
}
pub(super) fn wait(runtime: &Runtime, kind: &str, id: Value) -> Vec<Value> {
    let limit = Instant::now() + Duration::from_secs(350);
    let mut events = vec![];
    let p = json!({"request_id":id});
    loop {
        let poll = call(runtime, &format!("{kind}.poll"), p.clone());
        events.extend(poll["events"].as_array().unwrap().iter().cloned());
        if poll["status"] != "running" && poll["has_more"] == false {
            assert_eq!(poll["status"], "completed", "{poll}");
            break;
        }
        assert!(Instant::now() < limit);
        std::thread::sleep(Duration::from_millis(100));
    }
    call(runtime, &format!("{kind}.close"), p);
    events
}
#[test]
#[ignore = "requires pinned local Qwen, llama-completion, SD 1.5 and sd-cli"]
fn native_creation_round_trip() {
    let tmp = tempfile::tempdir().unwrap();
    let mut db = crate::open_database(tmp.path()).unwrap();
    db.execute("INSERT INTO companions(id,name,appearance,personality,purpose,accent,is_active,created_at,updated_at) VALUES ('review-1','Moss','Green frog','Curious','Friend','#7da9a0',1,'now','now')",[]).unwrap();
    let runtime = Runtime::new(tmp.path()).unwrap();
    let chat = call(
        &runtime,
        "chat.start",
        json!({"conversation_id":"real","history_consent":true,"creation_mode":true,"prompt":"Describe a tiny green frog with an acorn hat in a single short sentence."}),
    );
    assert_eq!(chat["status"], "accepted", "{chat}");
    let tokens = wait(&runtime, "chat", chat["request_id"].clone());
    let answer = tokens
        .iter()
        .filter_map(|v| v["text"].as_str())
        .collect::<String>();
    assert!(!answer.trim().is_empty());
    let history = call(
        &runtime,
        "history.get",
        json!({"conversation_id":"real","history_consent":true}),
    );
    assert_eq!(history["messages"][1]["content"], answer);
    let start = call(
        &runtime,
        "image.generate.start",
        json!({"companion_id":"review-1","name":"Moss","appearance":answer.chars().take(500).collect::<String>(),"steps":8}),
    );
    assert_eq!(start["status"], "accepted", "{start}");
    let events = wait(&runtime, "image", start["request_id"].clone());
    drop(runtime);
    let id = events.last().unwrap()["asset_id"].as_str().unwrap();
    let state = crate::artwork::state(&mut db, tmp.path(), "review-1").unwrap();
    assert_eq!(state.pending[0].asset_id, id);
    assert!(state.current_asset_id.is_none());
    crate::artwork::approve(&mut db, tmp.path(), "review-1", id, 0, &crate::timestamp()).unwrap();
    drop(db);
    let reopened = crate::open_database(tmp.path()).unwrap();
    let portrait = crate::artwork::current_preview(&reopened, tmp.path(), "review-1")
        .unwrap()
        .unwrap();
    assert_eq!(portrait.asset_id, id);
    drop(reopened);
    let copies = tempfile::tempdir().unwrap();
    let stored = bean_profile::backup(tmp.path(), copies.path()).unwrap();
    let restored =
        bean_profile::restore(&stored.folder, copies.path(), &stored.manifest_sha256).unwrap();
    let restored_db = crate::open_database(&restored.folder).unwrap();
    let recovered = crate::artwork::current_preview(&restored_db, &restored.folder, "review-1")
        .unwrap()
        .unwrap();
    assert_eq!(recovered.asset_id, id);
    assert_eq!(recovered.data_uri, portrait.data_uri);
    println!(
        "Generated, approved, backed up and recovered {} x {} portrait {id}",
        portrait.width, portrait.height
    );
}

#[test]
fn cold_backup_preserves_companion_history_and_knowledge_without_touching_live_state() {
    let tmp = tempfile::tempdir().unwrap();
    let source = tmp.path().join("source");
    let ai = source.join("ai/platform");
    fs::create_dir_all(&ai).unwrap();
    let id = {
        let mut db = crate::open_database(&source).unwrap();
        let tx = db.transaction().unwrap();
        let id = crate::collection::adopt(&tx, "kumo", "now").unwrap();
        crate::activate_companion(&tx, &id).unwrap();
        tx.commit().unwrap();
        id
    };
    let mut memory = memory::Memory::open(&ai.join("bean-ai.sqlite3")).unwrap();
    memory.complete("saved", true, "hello", "reply").unwrap();
    memory
        .complete("private", false, "discard", "ephemeral")
        .unwrap();
    drop(memory);
    let counts = Brain::open(&ai.join("brain-v1.sqlite3"))
        .unwrap()
        .counts()
        .unwrap();
    let project = format!("projects/{}", Uuid::new_v4());
    fs::create_dir_all(source.join(&project)).unwrap();
    fs::write(
        source.join(&project).join("lib.rs"),
        "fn positive(n:i32)->bool{n>0}",
    )
    .unwrap();
    fs::write(
        source.join(&project).join("build.rs"),
        "not a project output",
    )
    .unwrap();
    let snapshot = bean_profile::backup(&source, tmp.path()).unwrap();
    assert_eq!(snapshot.files, 4);
    let verified = bean_profile::verify(&snapshot.folder, &snapshot.manifest_sha256).unwrap();
    assert_eq!(verified.bytes, snapshot.bytes);
    let recovery =
        bean_profile::restore(&snapshot.folder, tmp.path(), &snapshot.manifest_sha256).unwrap();
    assert_ne!(recovery.folder, source);
    assert_ne!(recovery.folder, snapshot.folder);
    let recovered = crate::open_database(&recovery.folder).unwrap();
    let active: String = recovered
        .query_row("SELECT id FROM companions WHERE is_active=1", [], |r| {
            r.get(0)
        })
        .unwrap();
    assert_eq!(active, id);
    let platform = recovery.folder.join("ai/platform");
    let mut stored = memory::Memory::open(&platform.join("bean-ai.sqlite3")).unwrap();
    assert!(stored.context("saved", true).unwrap().contains("reply"));
    assert!(!stored.context("private", true).unwrap().contains("discard"));
    assert_eq!(
        Brain::open(&platform.join("brain-v1.sqlite3"))
            .unwrap()
            .counts()
            .unwrap(),
        counts
    );
    assert!(!recovery.folder.join(&project).join("build.rs").exists());
    assert!(source.join(&project).join("build.rs").is_file());
    assert!(recovery.folder.join(&project).join("lib.rs").is_file());
}
