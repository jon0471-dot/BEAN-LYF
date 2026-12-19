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
    println!(
        "Generated, reviewed and re-opened {} x {} portrait {id}",
        portrait.width, portrait.height
    );
}
