use bean_brain::{
    digest,
    ngram::{self, Model},
    Purpose, Source,
};
use std::{fs, sync::atomic::AtomicBool};

const DATA: &str = concat!(
    "{\"text\":\"green cat sleeps.\",\"split\":\"train\"}\n",
    "{\"text\":\"green cat purrs.\",\"split\":\"train\"}\n",
    "{\"text\":\"small dog runs.\",\"split\":\"train\"}\n",
    "{\"text\":\"green cat rests.\",\"split\":\"validation\"}\n",
    "{\"text\":\"small dog sleeps.\",\"split\":\"validation\"}\n"
);
fn source(data: &[u8]) -> Source {
    Source {
        dataset: "unit-test".into(),
        version: "v1".into(),
        host: "fixture.invalid".into(),
        license: "CC0-1.0".into(),
        reviewer: "test".into(),
        sha256: digest(data),
    }
}

#[test]
fn legacy_payload_version_perplexity_and_seeded_generations_match() {
    let tmp = tempfile::tempdir().unwrap();
    let dataset = tmp.path().join("data.jsonl");
    let checkpoint = tmp.path().join("candidate.json");
    let cancel = AtomicBool::new(false);
    fs::write(&dataset, DATA).unwrap();
    let trained = ngram::train(
        &source(DATA.as_bytes()),
        &dataset,
        &checkpoint,
        2,
        Purpose::SharedCapability,
        &cancel,
    )
    .unwrap();
    assert_eq!(trained["promoted"], false);
    let model = Model::load(&checkpoint).unwrap();
    let eval = model.evaluate(&dataset, &cancel).unwrap();
    // Pinned outputs of bean_ai.training.train_small_ngram for the exact LF fixture above.
    assert_eq!(eval.model_version, "0.1.0-fc0399c6bb6b");
    assert_eq!(
        eval.checkpoint_sha256,
        "df90e3dc3f79da86182d875fafc891af7a56de93f278caa0e91f01c11d285c09"
    );
    assert!((eval.validation_perplexity - 3.41052918561111).abs() < 1e-10);
    assert_eq!(
        (
            eval.train_examples,
            eval.validation_examples,
            eval.validation_tokens
        ),
        (3, 2, 10)
    );
    for (seed, expected) in [
        (0, "cat sleeps."),
        (1, "cat purrs."),
        (3, "cat purrs."),
        (4327463462, "cat sleeps."),
    ] {
        assert_eq!(model.generate("green", 8, seed, &cancel).unwrap(), expected);
    }
    assert!(model
        .generate("green", 8, 0, &AtomicBool::new(true))
        .is_err());
    assert!(model.generate("green", 4097, 0, &cancel).is_err());
    let bytes = fs::read(&checkpoint).unwrap();
    assert!(!std::str::from_utf8(&bytes).unwrap().contains("rests"));
    assert!(ngram::train(
        &source(DATA.as_bytes()),
        &dataset,
        &checkpoint,
        2,
        Purpose::SharedCapability,
        &cancel
    )
    .is_err());
    assert_eq!(fs::read(&checkpoint).unwrap(), bytes);
    fs::write(&dataset, DATA.replace("rests", "runs")).unwrap();
    assert!(model.evaluate(&dataset, &cancel).is_err());
    let mut damaged: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
    damaged["payload"]["transitions"][0]["count"] = 9.into();
    fs::write(&checkpoint, damaged.to_string()).unwrap();
    assert!(Model::load(&checkpoint).is_err());
}

#[test]
fn no_publication_on_leakage_invalid_input_missing_license_or_cancellation() {
    let tmp = tempfile::tempdir().unwrap();
    let dataset = tmp.path().join("data.jsonl");
    let path = tmp.path().join("candidate.json");
    for text in [
        "{\"text\":\"hi\",\"split\":\"train\"}\n".into(),
        DATA.replace("green cat rests.", "Green  CAT sleeps."),
        DATA.replace("train", "test"),
        DATA.replace("green cat sleeps.", &"x".repeat(65537)),
        format!("{DATA}\n"),
    ] {
        fs::write(&dataset, &text).unwrap();
        assert!(ngram::train(
            &source(text.as_bytes()),
            &dataset,
            &path,
            3,
            Purpose::SharedCapability,
            &AtomicBool::new(false)
        )
        .is_err());
        assert!(!path.exists());
    }
    fs::write(&dataset, DATA).unwrap();
    let mut trusted = source(DATA.as_bytes());
    for (order, stopped) in [(0, false), (6, false), (2, true)] {
        assert!(ngram::train(
            &trusted,
            &dataset,
            &path,
            order,
            Purpose::SharedCapability,
            &AtomicBool::new(stopped)
        )
        .is_err());
    }
    trusted.license = "unknown".into();
    assert!(ngram::train(
        &trusted,
        &dataset,
        &path,
        2,
        Purpose::SharedCapability,
        &AtomicBool::new(false)
    )
    .is_err());
    assert!(!path.exists());
}
