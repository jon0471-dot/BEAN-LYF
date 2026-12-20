use bean_brain::{digest, Brain, Mode, Purpose, Source};
use std::sync::atomic::AtomicBool;
#[test]
fn curated_data_is_recoverable_and_isolated() {
    let tmp = tempfile::tempdir().unwrap();
    for _ in 0..2 {
        let b = Brain::open(&tmp.path().join("brain.db")).unwrap();
        assert_eq!(b.counts().unwrap(), (165, 42));
        assert!(b
            .original("wikidata-q937")
            .unwrap()
            .unwrap()
            .contains("\"draft\""));
        assert!(b
            .search("Einstein", "shared", Mode::Keyword, 4)
            .unwrap()
            .is_empty());
        for mode in [Mode::Keyword, Mode::Vector, Mode::Hybrid] {
            let row = b.original("seed-giftz-debugging").unwrap().unwrap();
            let value: serde_json::Value = serde_json::from_str(&row).unwrap();
            let text = value["content"].as_str().unwrap();
            let hits = b.search(text, "GIFTZ", mode, 4).unwrap();
            assert_eq!(hits[0].id, "seed-giftz-debugging");
            assert!(b
                .search(text, "LAXII", mode, 4)
                .unwrap()
                .iter()
                .all(|h| !h.id.contains("giftz")));
        }
        let a = b.search("voice", "GANGZII", Mode::Keyword, 5).unwrap();
        assert!(!a.is_empty());
        assert_eq!(
            a[0].id,
            b.search("voice", "GANZII", Mode::Keyword, 5).unwrap()[0].id
        );
        assert!(b.search("test", "unknown", Mode::Keyword, 2).is_err());
    }
}
#[test]
fn acquisition_fails_closed_and_rolls_back_whole_batches() {
    let mut b = Brain::in_memory().unwrap();
    let mut r: serde_json::Value =
        serde_json::from_str(&b.original("wikidata-q937").unwrap().unwrap()).unwrap();
    r["record_id"] = "fixture".into();
    r["content"] =
        "Integration fixture for testing pinning, provenance and idempotent contribution imports."
            .into();
    r["status"] = "verified".into();
    r["reviewed_by"] = "fixture-review".into();
    r["license_reviewed"] = true.into();
    r["purpose"] = "shared_capability".into();
    let data = r.to_string();
    let mut s = Source {
        dataset: "test".into(),
        version: "test".into(),
        host: "www.wikidata.org".into(),
        license: "CC0-1.0".into(),
        reviewer: "fixture-review".into(),
        sha256: String::new(),
    };
    assert!(b.import(&s, data.as_bytes()).is_err());
    for batch in [
        format!("{data}\n{data}"),
        format!("{data}\ninvalid"),
        data.replace("verified", "draft"),
        data.replace("wikidata.org", "other.invalid"),
        data.replace("CC0-1.0", "unknown"),
    ] {
        s.sha256 = digest(batch.as_bytes());
        assert!(b.import(&s, batch.as_bytes()).is_err());
        assert_eq!(b.counts().unwrap(), (165, 42));
    }
    s.sha256 = digest(data.as_bytes());
    assert_eq!(b.import(&s, data.as_bytes()).unwrap(), 1);
    assert_eq!(b.import(&s, data.as_bytes()).unwrap(), 0);
}
#[test]
fn trained_candidates_need_explicit_release_and_support_stale_safe_rollback() {
    let mut b = Brain::in_memory().unwrap();
    for task in [Purpose::LifeformCreation, Purpose::AutonomousUserWork] {
        assert!(b.train_router(task, &AtomicBool::new(true)).is_err());
        let eval = b.train_router(task, &AtomicBool::new(false)).unwrap();
        assert_eq!((eval.train, eval.held_out), (24, 12));
        assert!(b.active(task).unwrap().is_none());
        assert!(b.promote(task, &eval.id, 1.1).is_err());
        b.promote(task, &eval.id, 0.).unwrap();
        assert!(b.suggest(task, "rigging").unwrap().is_some());
        assert!(b.rollback(task, "stale").is_err());
        b.rollback(task, &eval.id).unwrap();
        assert!(b.active(task).unwrap().is_none());
    }
}
