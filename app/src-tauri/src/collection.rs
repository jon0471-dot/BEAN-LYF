//! Free, owner-adopted 2D companion presets. Never modifies an existing identity on adoption.
use rusqlite::{params, Connection, OptionalExtension, Transaction};
use serde::Serialize;

pub const PRESETS: &[Preset] = &[
    Preset {
        id: "beryl",
        name: "Beryl",
        appearance: "A floating lavender spirit with a teardrop silhouette and trailing wisp.",
        personality: "Gentle, caring and patient",
        purpose: "Bring quiet company to busy days",
        description: "A calm lantern of company.",
        interaction: "Soft pets and unhurried greetings",
        accent: "#a58bc7",
    },
    Preset {
        id: "kumo",
        name: "Kumo",
        appearance: "A small white cloud with scalloped edges, a drifting tail and round eyes.",
        personality: "Curious and observant",
        purpose: "Find wonder in small moments",
        description: "A wandering little cloud.",
        interaction: "Follow their gaze and say hello",
        accent: "#d9dfdf",
    },
    Preset {
        id: "pip",
        name: "Pip",
        appearance: "A compact ember dragon with wings, two horns and a curling flame tail.",
        personality: "Playful and energetic",
        purpose: "Bring warmth and play to the desk",
        description: "A spark with a big heart.",
        interaction: "Quick pets and playful check-ins",
        accent: "#e6a274",
    },
    Preset {
        id: "lumi",
        name: "Lumi",
        appearance: "A moon moth with broad crescent wings and delicate antennae.",
        personality: "Calm and thoughtful",
        purpose: "Keep gentle company at night",
        description: "A quiet moth drawn to the moon.",
        interaction: "Gentle greetings and rest",
        accent: "#d6d6b1",
    },
    Preset {
        id: "moss",
        name: "Moss",
        appearance: "A tiny forest turtle with a leafy shell and sturdy feet.",
        personality: "Gentle and steady",
        purpose: "Help make time for a breath",
        description: "An old soul in a small shell.",
        interaction: "Slow pets and patient company",
        accent: "#89a888",
    },
    Preset {
        id: "nova",
        name: "Nova",
        appearance: "A five-point star creature with tiny feet and a bright centre.",
        personality: "Playful and bold",
        purpose: "Celebrate little victories",
        description: "A pocket-sized burst of starlight.",
        interaction: "Happy taps and little celebrations",
        accent: "#e3bd77",
    },
];

pub struct Preset {
    pub id: &'static str,
    pub name: &'static str,
    pub appearance: &'static str,
    pub personality: &'static str,
    pub purpose: &'static str,
    pub description: &'static str,
    pub interaction: &'static str,
    pub accent: &'static str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CollectionEntry {
    pub preset_id: &'static str,
    pub name: &'static str,
    pub appearance: &'static str,
    pub personality: &'static str,
    pub purpose: &'static str,
    pub description: &'static str,
    pub preferred_interaction: &'static str,
    pub accent: &'static str,
    pub companion_id: Option<String>,
    pub favorite: bool,
    pub is_active: bool,
}

pub fn preset(id: &str) -> Result<&'static Preset, String> {
    PRESETS
        .iter()
        .find(|item| item.id == id)
        .ok_or("Unknown free creature".to_string())
}

pub fn migrate(db: &Connection) -> Result<(), String> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS collection_adoptions (
        preset_id TEXT PRIMARY KEY NOT NULL,
        companion_id TEXT NOT NULL UNIQUE REFERENCES companions(id) ON DELETE CASCADE,
        favorite INTEGER NOT NULL DEFAULT 0 CHECK (favorite IN (0, 1))
    );",
    )
    .map_err(|e| e.to_string())?;
    super::validate_required_columns(
        db,
        "collection_adoptions",
        &["preset_id", "companion_id", "favorite"],
    )?;
    Ok(())
}

pub fn list(db: &Connection) -> Result<Vec<CollectionEntry>, String> {
    PRESETS
        .iter()
        .map(|item| {
            let stored: Option<(String, i64, i64)> = db
                .query_row(
                    "SELECT a.companion_id,a.favorite,c.is_active FROM collection_adoptions a
             JOIN companions c ON c.id=a.companion_id WHERE a.preset_id=?1",
                    [item.id],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )
                .optional()
                .map_err(|e| e.to_string())?;
            Ok(CollectionEntry {
                preset_id: item.id,
                name: item.name,
                appearance: item.appearance,
                personality: item.personality,
                purpose: item.purpose,
                description: item.description,
                preferred_interaction: item.interaction,
                accent: item.accent,
                companion_id: stored.as_ref().map(|value| value.0.clone()),
                favorite: stored.as_ref().is_some_and(|value| value.1 == 1),
                is_active: stored.as_ref().is_some_and(|value| value.2 == 1),
            })
        })
        .collect()
}

pub fn adopt(tx: &Transaction<'_>, preset_id: &str, now: &str) -> Result<String, String> {
    let item = preset(preset_id)?;
    let existing: Option<String> = tx
        .query_row(
            "SELECT companion_id FROM collection_adoptions WHERE preset_id=?1",
            [preset_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    if let Some(id) = existing {
        return Ok(id);
    }
    let id = format!("builtin-{}", item.id);
    // Never seize an identity (including one created by an older version) with this ID.
    let occupied: bool = tx
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM companions WHERE id=?1)",
            [&id],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    if occupied {
        return Err("Built-in identity ID is already owned by an existing companion".into());
    }
    tx.execute(
        "INSERT INTO companions(id,name,appearance,personality,purpose,accent,is_active,created_at,updated_at)
        VALUES (?1,?2,?3,?4,?5,?6,0,?7,?7)",
        params![id, item.name, item.appearance, item.personality, item.purpose, item.accent, now],
    )
    .map_err(|e| e.to_string())?;
    tx.execute(
        "INSERT INTO collection_adoptions(preset_id,companion_id) VALUES (?1,?2)",
        params![item.id, id],
    )
    .map_err(|e| e.to_string())?;
    tx.execute(
        "INSERT INTO activity(companion_id,kind,summary,created_at) VALUES (?1,'companion.adopted',?2,?3)",
        params![id, format!("{} joined your companion library", item.name), now],
    )
    .map_err(|e| e.to_string())?;
    Ok(id)
}

pub fn favorite(db: &Connection, preset_id: &str, favorite: bool) -> Result<(), String> {
    preset(preset_id)?;
    let changed = db
        .execute(
            "UPDATE collection_adoptions SET favorite=?1 WHERE preset_id=?2",
            params![favorite as i64, preset_id],
        )
        .map_err(|e| e.to_string())?;
    if changed == 1 {
        Ok(())
    } else {
        Err("Adopt this creature before favoriting".into())
    }
}

#[cfg(test)]
mod tests {
    use rusqlite::Connection;

    use super::migrate;

    #[test]
    fn collection_migration_rejects_incompatible_existing_table() {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch(
            "CREATE TABLE collection_adoptions (
                preset_id TEXT PRIMARY KEY,
                companion_id TEXT NOT NULL
            );",
        )
        .unwrap();

        let error = migrate(&db).unwrap_err();

        assert!(error.contains("collection_adoptions"));
        assert!(error.contains("favorite"));
    }

    #[test]
    fn collection_migration_is_idempotent_for_compatible_schema() {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch("CREATE TABLE companions(id TEXT PRIMARY KEY);")
            .unwrap();

        migrate(&db).unwrap();
        migrate(&db).unwrap();

        let count: i64 = db
            .query_row(
                "SELECT COUNT(*) FROM pragma_table_info('collection_adoptions')",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(count, 3);
    }
}
