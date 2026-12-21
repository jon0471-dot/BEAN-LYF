use super::*;
use crate::artwork::tests::{add, png_with_color};
use std::fs;

fn delete(db: &mut Connection, root: &Path, pet: &PetProfile) -> Result<()> {
    change(
        db,
        root,
        &pet.id,
        pet.revision,
        Action::Delete,
        Some(&pet.name),
    )
}

fn pending_cleanup(db: &Connection) -> i64 {
    db.query_row("SELECT COUNT(*) FROM pet_art_cleanup", [], |r| r.get(0))
        .unwrap()
}

#[test]
fn approved_and_unreviewed_assets_follow_the_transaction_and_restart() {
    let (folder, mut db) = workspace();
    let root = folder.path();
    let pet = save(&mut db, draft("Sky")).unwrap();
    let other = save(&mut db, draft("Ocean")).unwrap();
    let approved = add(root, &pet.id, &png_with_color(1));
    let foreign = add(root, &other.id, &png_with_color(2));
    crate::artwork::state(&mut db, root, &pet.id).unwrap();
    crate::artwork::approve(&mut db, root, &pet.id, &approved, 0, "now").unwrap();
    let proposal = add(root, &pet.id, &png_with_color(3));
    let shared = add(root, &pet.id, &png_with_color(4));
    let creator = add(root, &pet.id, &png_with_color(5));
    db.execute("INSERT INTO portrait_history(companion_id,new_asset_id,action,created_at) VALUES(?1,?2,'approve','now')",
        params![other.id,shared]).unwrap();
    db.execute("INSERT INTO creator_characters(id,schema_version,name,kind,profile_json,current_version,created_at,updated_at)
        VALUES ('other',1,'Cloud','creature',?1,1,'created','updated')",[r#"{"schemaVersion":1}"#]).unwrap();
    db.execute("INSERT INTO creator_assets
        (id,schema_version,character_id,origin,relative_path,media_type,byte_length,sha256,width,height,review_state,created_at)
        VALUES ('asset',1,'other','user_import','cloud.png','image/png',1024,?1,64,64,'draft','now')",[&creator]).unwrap();
    let gallery = root.join("ai/platform/assets/generated/laxii");
    db.execute_batch("CREATE TRIGGER block AFTER DELETE ON companions BEGIN SELECT RAISE(ABORT,'test abort'); END;").unwrap();
    assert!(delete(&mut db, root, &pet)
        .unwrap_err()
        .to_string()
        .contains("test abort"));
    assert_eq!(pending_cleanup(&db), 0);
    assert!(crate::artwork::current_preview(&db, root, &pet.id)
        .unwrap()
        .is_some());
    db.execute_batch("DROP TRIGGER block").unwrap();
    delete(&mut db, root, &pet).unwrap();
    assert_eq!(pending_cleanup(&db), 2);
    assert!(gallery.join(format!("{approved}.png")).is_file());
    drop(db);
    let db = crate::open_database(root).unwrap();
    assert_eq!(pending_cleanup(&db), 0);
    for suffix in ["png", "json"] {
        for id in [&approved, &proposal] {
            assert!(!gallery.join(format!("{id}.{suffix}")).exists());
        }
        for id in [&foreign, &shared, &creator] {
            assert!(gallery.join(format!("{id}.{suffix}")).is_file());
        }
    }
    assert!(profile(&db, &other.id).unwrap().is_active);
    assert!(!db
        .prepare("PRAGMA foreign_key_check")
        .unwrap()
        .exists([])
        .unwrap());
}

#[test]
fn linked_or_tampered_artwork_cannot_be_removed() {
    let (folder, mut db) = workspace();
    let root = folder.path();
    let pet = save(&mut db, draft("Cloud")).unwrap();
    let bytes = png_with_color(122);
    let id = add(root, &pet.id, &bytes);
    let image = root.join(format!("ai/platform/assets/generated/laxii/{id}.png"));
    let original = root.join("user-original.png");
    fs::hard_link(&image, &original).unwrap();
    assert!(delete(&mut db, root, &pet).is_err());
    assert!(profile(&db, &pet.id).is_ok());
    assert_eq!(pending_cleanup(&db), 0);
    fs::remove_file(&image).unwrap();
    fs::write(&image, &bytes).unwrap();
    crate::artwork::state(&mut db, root, &pet.id).unwrap();
    fs::write(&image, b"changed").unwrap();
    assert!(delete(&mut db, root, &pet).is_err());
    assert!(profile(&db, &pet.id).is_ok());
    assert_eq!(fs::read(&original).unwrap(), bytes);
    assert_eq!(fs::read(&image).unwrap(), b"changed");
}

#[test]
fn cleanup_checks_live_ownership_and_retries_only_pending_files() {
    use sha2::{Digest, Sha256};
    let (folder, mut db) = workspace();
    let root = folder.path();
    let pet = save(&mut db, draft("Sunny")).unwrap();
    let other = save(&mut db, draft("Cloud")).unwrap();
    let bytes = png_with_color(9);
    let first = add(root, &pet.id, &bytes);
    let second = add(root, &pet.id, &png_with_color(10));
    let foreign = add(root, &other.id, &png_with_color(11));
    let file = |id: &str| root.join(format!("ai/platform/assets/generated/laxii/{id}.png"));
    let manifest = |id: &str| file(id).with_extension("json");
    delete(&mut db, root, &pet).unwrap();
    fs::write(file(&first), b"replaced").unwrap();
    fs::remove_file(file(&second)).unwrap(); // interrupted between the two unlinks
    let digest = format!(
        "{:x}",
        Sha256::digest(fs::read(manifest(&foreign)).unwrap())
    );
    db.execute(
        "INSERT INTO pet_art_cleanup VALUES(?1,?2)",
        params![foreign, digest],
    )
    .unwrap();
    assert!(cleanup(&db, root).is_err());
    assert_eq!(pending_cleanup(&db), 1);
    assert!(!manifest(&second).exists());
    assert!(file(&foreign).is_file() && manifest(&foreign).is_file());
    assert_eq!(fs::read(file(&first)).unwrap(), b"replaced");
    fs::write(file(&first), bytes).unwrap();
    cleanup(&db, root).unwrap();
    assert_eq!(pending_cleanup(&db), 0);
    assert!(!file(&first).exists() && !manifest(&first).exists());
    assert!(cleanup::Portrait::open(root, "../../other", &digest).is_err());
}

fn workspace() -> (tempfile::TempDir, Connection) {
    let folder = tempfile::tempdir().unwrap();
    let db = crate::open_database(folder.path()).unwrap();
    (folder, db)
}

fn draft(name: &str) -> PetProfile {
    PetProfile {
        id: String::new(),
        name: name.into(),
        personality: "Funny".into(),
        appearance: "Small robot".into(),
        accent: "#6699cc".into(),
        revision: 0,
        is_active: false,
        archived: false,
        hidden: false,
        image: None,
        config: HashMap::from([
            ("language".into(), "ta".into()),
            ("instructions".into(), "Help me program in Tamil".into()),
            ("animation".into(), "bouncy".into()),
        ]),
    }
}

#[test]
fn edit_requires_a_fresh_revision_and_persists_personality_after_restart() {
    let (folder, mut db) = workspace();
    let original = save(&mut db, draft("Pico")).unwrap();
    assert!(original.is_active);
    let mut edited = original.clone();
    edited.name = "Ria".into();
    edited.appearance = "Purple cloud".into();
    edited.personality = "Calm".into();
    edited.config.insert("language".into(), "en".into());
    let saved = save(&mut db, edited).unwrap();
    assert!(saved.revision > original.revision);
    assert_eq!(saved.id, original.id);
    assert!(save(&mut db, original.clone()).is_err());
    assert!(change(
        &mut db,
        folder.path(),
        &original.id,
        original.revision,
        Action::Delete,
        Some("Ria")
    )
    .is_err());
    drop(db);
    let db = crate::open_database(folder.path()).unwrap();
    let reopened = profile(&db, &saved.id).unwrap();
    assert_eq!(reopened.name, "Ria");
    assert_eq!(reopened.appearance, "Purple cloud");
    assert_eq!(reopened.personality, "Calm");
    assert_eq!(reopened.config, saved.config);
    assert_eq!(reopened.revision, saved.revision);
}

fn png_strip(width: u32) -> String {
    let mut bytes = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut bytes, width, 1);
        encoder.set_color(png::ColorType::Rgba);
        let mut writer = encoder.write_header().unwrap();
        let mut row = vec![0; width as usize * 4];
        row[..4].copy_from_slice(&[0, 192, 217, 255]);
        writer.write_image_data(&row).unwrap();
    }
    format!("data:image/png;base64,{}", STANDARD.encode(&bytes))
}

fn animated_gif(frames: usize) -> String {
    let mut bytes = Vec::new();
    {
        let mut writer = gif::Encoder::new(&mut bytes, 1, 1, &[0, 0, 0, 255, 120, 0]).unwrap();
        for i in 0..frames {
            let frame = gif::Frame {
                width: 1,
                height: 1,
                buffer: std::borrow::Cow::Owned(vec![(i % 2) as u8]),
                transparent: Some(0),
                delay: 8,
                ..Default::default()
            };
            writer.write_frame(&frame).unwrap();
        }
    }
    format!("data:image/gif;base64,{}", STANDARD.encode(&bytes))
}

#[test]
fn transparent_strip_and_animated_gif_round_trip_and_replace_without_mutating_source() {
    let (folder, mut db) = workspace();
    let mut pet = draft("Miso");
    let strip = png_strip(2);
    let source = folder.path().join("original.png");
    let bytes = decode_image(&strip).unwrap();
    std::fs::write(&source, &bytes).unwrap();
    pet.image = Some(strip.clone());
    let mut saved = save(&mut db, pet).unwrap();
    assert_eq!(saved.image.as_ref(), Some(&strip));
    let gif = animated_gif(2);
    saved.image = Some(gif.clone());
    let updated = save(&mut db, saved).unwrap();
    drop(db);
    let mut db = crate::open_database(folder.path()).unwrap();
    assert_eq!(profile(&db, &updated.id).unwrap().image, Some(gif));
    change(
        &mut db,
        folder.path(),
        &updated.id,
        updated.revision,
        Action::Delete,
        Some("Miso"),
    )
    .unwrap();
    cleanup(&db, folder.path()).unwrap();
    assert_eq!(std::fs::read(source).unwrap(), bytes);
}

#[test]
fn invalid_images_and_configuration_are_rejected_before_writing() {
    let (_folder, mut db) = workspace();
    let mut original = draft("Nova");
    original.image = Some(animated_gif(2));
    let saved = save(&mut db, original).unwrap();
    for image in [
        String::from("file:///pet.png"),
        String::from("data:image/svg+xml;base64,PHN2Zy8+"),
        String::from("data:image/png;base64,?"),
        String::from("data:image/gif;base64,R0lGODlh"),
        png_strip(2).replace("/png", "/gif"),
        animated_gif(1).replace("/gif", "/png"),
        png_strip(2049),
        animated_gif(301),
    ] {
        let mut attempted = saved.clone();
        attempted.image = Some(image);
        assert!(save(&mut db, attempted).is_err());
    }
    for (key, value) in [
        ("theme.script", "bad".into()),
        ("name", "bad\0value".into()),
        ("instructions", "a".repeat(1601)),
    ] {
        let mut attempted = saved.clone();
        attempted.config.insert(key.into(), value);
        assert!(save(&mut db, attempted).is_err());
    }
    let same = profile(&db, &saved.id).unwrap();
    assert_eq!(same.image, saved.image);
    assert_eq!(same.revision, saved.revision);
}

fn populate(db: &mut Connection, pet: &PetProfile) {
    crate::pet_life::interact(db, &pet.id, "pet", None, None).unwrap();
    crate::record_interaction_state(db, &pet.id).unwrap();
    db.execute(
        "INSERT INTO pet_turns(companion_id,question,answer,created_at) VALUES(?1,'Hello',?2,?3)",
        params![pet.id, pet.name, timestamp()],
    )
    .unwrap();
}

fn assert_records(db: &Connection, id: &str, exists: bool) {
    for (table, count) in [
        ("pet_profiles", 1),
        ("pet_turns", 1),
        ("companion_life", 1),
        ("companion_state", 1),
        ("activity", 2),
    ] {
        let rows: i64 = db
            .query_row(
                &format!("SELECT COUNT(*) FROM {table} WHERE companion_id=?1"),
                [id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(
            rows,
            if exists { count } else { 0 },
            "Unexpected records in {table}"
        );
    }
    assert_eq!(profile(db, id).is_ok(), exists);
}

fn transition(db: &mut Connection, root: &Path, pet: &PetProfile, action: Action) -> PetProfile {
    change(db, root, &pet.id, pet.revision, action, None).unwrap();
    profile(db, &pet.id).unwrap()
}

#[test]
fn hide_and_archive_preserve_data_and_select_only_visible_alternatives() {
    let (folder, mut db) = workspace();
    let root = folder.path();
    let first = save(&mut db, draft("Mika")).unwrap();
    let second = save(&mut db, draft("Sia")).unwrap();
    populate(&mut db, &first);
    let first = transition(&mut db, root, &first, Action::Hide);
    assert!(first.hidden && first.is_active);
    let first = transition(&mut db, root, &first, Action::Show);
    assert!(!first.hidden && first.is_active);
    let first = transition(&mut db, root, &first, Action::Archive);
    assert!(first.archived && first.hidden && !first.is_active);
    assert!(profile(&db, &second.id).unwrap().is_active);
    assert_eq!(crate::read_companions(&db).unwrap().len(), 1);
    assert!(save(&mut db, first.clone()).is_err());
    assert!(change(
        &mut db,
        root,
        &first.id,
        first.revision,
        Action::Activate,
        None
    )
    .is_err());
    assert_records(&db, &first.id, true);
    drop(db);
    let mut db = crate::open_database(root).unwrap();
    let first = transition(&mut db, root, &first, Action::Restore);
    assert!(!first.archived && !first.hidden && !first.is_active);
    assert_records(&db, &first.id, true);
    let first = transition(&mut db, root, &first, Action::Activate);
    assert!(first.is_active);
    let second = profile(&db, &second.id).unwrap();
    assert!(!second.is_active);
    let second = transition(&mut db, root, &second, Action::Hide);
    let first = transition(&mut db, root, &first, Action::Deactivate);
    assert!(!first.is_active);
    let first = transition(&mut db, root, &first, Action::Activate);
    transition(&mut db, root, &first, Action::Archive);
    assert!(!profile(&db, &second.id).unwrap().is_active);
    assert!(crate::read_companions(&db)
        .unwrap()
        .iter()
        .all(|c| !c.is_active));
}

#[test]
fn duplicate_copies_identity_choices_without_sharing_conversations_or_owned_assets() {
    let (folder, mut db) = workspace();
    let mut original = draft("Echo");
    original.image = Some(png_strip(2));
    let first = save(&mut db, original).unwrap();
    populate(&mut db, &first);
    let mut copy = first.clone();
    copy.id.clear();
    copy.revision = 0;
    let second = save(&mut db, copy).unwrap();
    assert_ne!(first.id, second.id);
    assert!(!second.is_active);
    assert_eq!(second.image, first.image);
    let turns: i64 = db
        .query_row(
            "SELECT COUNT(*) FROM pet_turns WHERE companion_id=?1",
            [&second.id],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(turns, 0);
    populate(&mut db, &second);
    for confirmation in [None, Some(""), Some("echo"), Some("Echo ")] {
        assert!(change(
            &mut db,
            folder.path(),
            &first.id,
            first.revision,
            Action::Delete,
            confirmation
        )
        .is_err());
        assert_records(&db, &first.id, true);
    }
    change(
        &mut db,
        folder.path(),
        &first.id,
        first.revision,
        Action::Delete,
        Some("Echo"),
    )
    .unwrap();
    drop(db);
    let db = crate::open_database(folder.path()).unwrap();
    assert_records(&db, &first.id, false);
    assert_records(&db, &second.id, true);
    assert_eq!(
        db.query_row(
            "SELECT COUNT(*) FROM activity WHERE companion_id IS NULL",
            [],
            |r| r.get::<_, i64>(0)
        )
        .unwrap(),
        0
    );
    let survivor = profile(&db, &second.id).unwrap();
    assert!(survivor.is_active);
    assert_eq!(survivor.image, second.image);
    assert_eq!(survivor.config, second.config);
    assert_eq!(
        db.query_row("PRAGMA integrity_check", [], |row| row.get::<_, String>(0))
            .unwrap(),
        "ok"
    );
    assert!(!db
        .prepare("PRAGMA foreign_key_check")
        .unwrap()
        .exists([])
        .unwrap());
}

#[test]
fn aborted_delete_rolls_back_activity_history_and_identity_together() {
    let (folder, mut db) = workspace();
    let pet = save(&mut db, draft("Sky")).unwrap();
    populate(&mut db, &pet);
    db.execute_batch(
        "CREATE TRIGGER block_delete AFTER DELETE ON companions
      BEGIN SELECT RAISE(ABORT,'injected failure'); END;",
    )
    .unwrap();
    let error = change(
        &mut db,
        folder.path(),
        &pet.id,
        pet.revision,
        Action::Delete,
        Some(&pet.name),
    )
    .unwrap_err();
    assert!(error.to_string().contains("injected failure"));
    drop(db);
    let db = crate::open_database(folder.path()).unwrap();
    assert_records(&db, &pet.id, true);
    let restored = profile(&db, &pet.id).unwrap();
    assert!(restored.is_active);
    assert_eq!(restored.revision, pet.revision);
}

#[test]
fn delete_cleans_legacy_state_without_cascades_and_keeps_the_other_pet() {
    let (folder, mut db) = workspace();
    let first = save(&mut db, draft("Sunny")).unwrap();
    let second = save(&mut db, draft("Cloud")).unwrap();
    populate(&mut db, &first);
    populate(&mut db, &second);
    db.execute_batch(
        "ALTER TABLE companion_state RENAME TO old_state;
        CREATE TABLE companion_state AS SELECT * FROM old_state;
        DROP TABLE old_state;",
    )
    .unwrap();
    delete(&mut db, folder.path(), &first).unwrap();
    assert_records(&db, &first.id, false);
    assert_records(&db, &second.id, true);
}

#[test]
fn adopting_and_editing_a_legacy_pet_does_not_replace_its_identity_or_purpose() {
    let (folder, mut db) = workspace();
    let tx = db.transaction().unwrap();
    let id = crate::collection::adopt(&tx, "kumo", "now").unwrap();
    activate_companion(&tx, &id).unwrap();
    tx.commit().unwrap();
    let mut legacy = profile(&db, &id).unwrap();
    assert_eq!(legacy.revision, 0);
    assert!(legacy.config.is_empty());
    legacy.personality = "Professional".into();
    legacy.name = "Nimbus".into();
    let updated = save(&mut db, legacy).unwrap();
    assert_eq!(updated.id, id);
    assert_eq!(updated.revision, 1);
    assert_eq!(
        crate::read_companions(&db).unwrap()[0].purpose,
        crate::collection::preset("kumo").unwrap().purpose
    );
    let archived = transition(&mut db, folder.path(), &updated, Action::Archive);
    change(
        &mut db,
        folder.path(),
        &id,
        archived.revision,
        Action::Delete,
        Some(&updated.name),
    )
    .unwrap();
    assert!(crate::collection::list(&db)
        .unwrap()
        .iter()
        .all(|entry| entry.companion_id.is_none()));
    assert!(crate::read_companions(&db).unwrap().is_empty());
}
