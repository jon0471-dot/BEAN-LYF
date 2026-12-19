//! Isolated fixtures. No imported examples are written to the packaged corpus.
use bean_brain::{digest, Brain, Purpose, Source};
use rusqlite::Connection;
use serde_json::{json, Value};
use std::{path::Path, process::Command, sync::atomic::AtomicBool};

const TASK: Purpose = Purpose::LifeformCreation;
const OTHER: Purpose = Purpose::AutonomousUserWork;
static ACTIVE: AtomicBool = AtomicBool::new(false);

fn admit(brain: &mut Brain, id: &str, purpose: Purpose, text: &str) -> String {
    let row = json!({
        "record_id": id, "domain":"GIFTZ", "title":"Router test fixture",
        "content":text, "publisher":"Integration tests", "license_id":"CC0-1.0",
        "source_title":"Testing only", "source_class":"fixture", "status":"verified",
        "sensitivity":"public", "license_reviewed":true, "language":"en",
        "kind":"example", "allowed_specialists":["GIFTZ"],
        "canonical_url":"https://fixture.invalid/router", "retrieved_at":"2026-01-01T00:00:00Z",
        "reviewed_by":"test", "purpose":purpose,
    })
    .to_string();
    let source = Source {
        dataset: "router-test".into(),
        version: id.into(),
        host: "fixture.invalid".into(),
        license: "CC0-1.0".into(),
        reviewer: "test".into(),
        sha256: digest(row.as_bytes()),
    };
    assert_eq!(brain.import(&source, row.as_bytes()).unwrap(), 1);
    source.sha256
}

fn snapshot(db: &Connection, id: &str) -> (Value, Value) {
    let (manifest, weights): (String, String) = db
        .query_row(
            "SELECT manifest,weights FROM checkpoints WHERE id=?",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .unwrap();
    (
        serde_json::from_str(&manifest).unwrap(),
        serde_json::from_str(&weights).unwrap(),
    )
}

fn tune_cli(path: &Path, parent: &str) -> Value {
    let output = Command::new(env!("CARGO_BIN_EXE_bean-brain"))
        .arg(path)
        .args(["tune-router", TASK.label(), parent])
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    serde_json::from_slice(&output.stdout).unwrap()
}

#[test]
fn continued_counts_are_exact_and_parent_validation_never_moves() {
    let tmp = tempfile::tempdir().unwrap();
    let path = tmp.path().join("test.sqlite3");
    let mut b = Brain::open(&path).unwrap();
    let db = Connection::open(&path).unwrap();
    let base = b.train_router(TASK, &ACTIVE).unwrap();
    b.promote(TASK, &base.id, 0.).unwrap();
    let before = snapshot(&db, &base.id);
    // This ID sorts before the original validation row. A fresh split would leak it.
    let first = admit(
        &mut b,
        "00",
        TASK,
        "axone axone bxtwo cxthree dxfour exfive fxsix",
    );
    admit(
        &mut b,
        "01",
        OTHER,
        "gxseven hxeight ixnine jxten kxeleven lxtwelve",
    );
    let child = tune_cli(&path, &base.id);
    assert_eq!(child["train"], base.train + 1);
    assert_eq!(child["held_out"], base.held_out);
    assert_eq!(
        child["update"],
        json!({"parent":base.id,"parent_accuracy":base.accuracy,"added":1})
    );
    let id = child["id"].as_str().unwrap();
    let (manifest, weights) = snapshot(&db, id);
    assert_eq!(manifest["held_out"], before.0["held_out"]);
    assert_eq!(manifest["additions"][0]["source_sha256"], first);
    assert_eq!(manifest["additions"][0]["row_sha256"], first);
    assert_eq!(manifest["additions"][0]["label"], "giftz");
    let mut expected = before.1["classes"].clone();
    let giftz = &mut expected["giftz"];
    giftz["total"] = json!(giftz["total"].as_u64().unwrap() + 7);
    for word in ["axone", "bxtwo", "cxthree", "dxfour", "exfive", "fxsix"] {
        giftz["counts"][word] = if word == "axone" { 2.into() } else { 1.into() };
    }
    assert_eq!(weights["classes"], expected);
    assert_eq!(tune_cli(&path, &base.id), child);
    assert!(b.tune_router(TASK, id, &ACTIVE).is_err());
    assert_eq!(b.active(TASK).unwrap().unwrap(), base.id);
    let fresh = b.train_router(TASK, &ACTIVE).unwrap();
    assert!(b
        .promote(TASK, &fresh.id, 0.)
        .unwrap_err()
        .to_string()
        .contains("incomparable"));

    admit(
        &mut b,
        "02",
        Purpose::SharedCapability,
        "mxtree nxsap oxwood pxleaf qxroot rxstem",
    );
    let next = b.tune_router(TASK, id, &ACTIVE).unwrap();
    assert_eq!(next.train, base.train + 2);
    assert_eq!(next.update.unwrap().added, 1);
    let (next_manifest, next_weights) = snapshot(&db, &next.id);
    assert_eq!(next_manifest["held_out"], before.0["held_out"]);
    assert_eq!(next_weights["classes"]["giftz"]["counts"]["axone"], 2);
    assert_eq!(next_weights["classes"]["giftz"]["counts"]["mxtree"], 1);
    assert_eq!(snapshot(&db, &base.id), before);
    assert_eq!(b.active(TASK).unwrap().unwrap(), base.id);

    // Relinking the exact same body to a different source must invalidate a continuation.
    db.execute(
        "UPDATE records SET source=(SELECT source FROM records WHERE id='01') WHERE id='00'",
        [],
    )
    .unwrap();
    assert!(b
        .tune_router(TASK, id, &ACTIVE)
        .unwrap_err()
        .to_string()
        .contains("provenance"));
}

#[test]
fn invalid_lineage_does_not_publish() {
    let tmp = tempfile::tempdir().unwrap();
    let path = tmp.path().join("test.sqlite3");
    let mut b = Brain::open(&path).unwrap();
    let db = Connection::open(&path).unwrap();
    let base = b.train_router(TASK, &ACTIVE).unwrap();
    admit(
        &mut b,
        "00",
        TASK,
        "axone bxtwo cxthree dxfour exfive fxsix",
    );
    assert!(b.tune_router(OTHER, &base.id, &ACTIVE).is_err());
    assert!(b
        .tune_router(TASK, &base.id, &AtomicBool::new(true))
        .is_err());
    let (manifest, _) = snapshot(&db, &base.id);
    let held = manifest["held_out"][0][0].as_str().unwrap();
    db.execute("UPDATE records SET searchable=0 WHERE id=?", [held])
        .unwrap();
    assert!(b.tune_router(TASK, &base.id, &ACTIVE).is_err());
    db.execute("UPDATE records SET searchable=1 WHERE id=?", [held])
        .unwrap();
    db.execute("UPDATE checkpoints SET weights='{}' WHERE id=?", [&base.id])
        .unwrap();
    assert!(b.tune_router(TASK, &base.id, &ACTIVE).is_err());
    let count: usize = db
        .query_row("SELECT count(*) FROM checkpoints", [], |r| r.get(0))
        .unwrap();
    assert_eq!(count, 1);
    assert!(b.active(TASK).unwrap().is_none());
}
