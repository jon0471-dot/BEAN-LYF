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
    Preset {
        id: "nori",
        name: "Nori",
        appearance:
            "A little dusk fox with oversized ears, a cream muzzle and a crescent-tipped tail.",
        personality: "Clever, affectionate and quietly mischievous",
        purpose: "Bring curiosity and playful company to the desktop",
        description: "A moonlit fox with a pocketful of secrets.",
        interaction: "Gentle head pats and little games",
        accent: "#c98eaa",
    },
    Preset {
        id: "taffy",
        name: "Taffy",
        appearance: "A tiny mushroom sprite with a coral cap, pale spots and a soft mossy collar.",
        personality: "Cheerful, patient and a little dreamy",
        purpose: "Make ordinary workdays feel more magical",
        description: "A tiny forest friend who grows on you.",
        interaction: "Friendly taps and quiet check-ins",
        accent: "#df947f",
    },
    Preset {
        id: "cinder",
        name: "Cinder",
        appearance:
            "A young phoenix with ember-orange feathers, a golden crest and a curling flame plume.",
        personality: "Brave, enthusiastic and encouraging",
        purpose: "Celebrate fresh starts and small wins",
        description: "A little flame that never gives up.",
        interaction: "Excited clicks and victory celebrations",
        accent: "#e18b52",
    },
    Preset {
        id: "puddle",
        name: "Puddle",
        appearance:
            "A round aqua axolotl with frilled coral gills, tiny feet and bright curious eyes.",
        personality: "Soft-hearted, curious and playful",
        purpose: "Keep the workspace calm and cheerful",
        description: "A pocket-sized splash of happiness.",
        interaction: "Gentle taps and water-inspired play",
        accent: "#77c9c1",
    },
    Preset {
        id: "pebble",
        name: "Pebble",
        appearance:
            "A small friendly stone golem with rounded rock plates, moss freckles and a glowing chest crystal.",
        personality: "Steady, loyal and thoughtful",
        purpose: "Offer grounded company during focused work",
        description: "A sturdy little friend with a bright heart.",
        interaction: "Slow pats and quiet encouragement",
        accent: "#9aab91",
    },
    Preset {
        id: "orbit",
        name: "Orbit",
        appearance:
            "A floating midnight jelly with a translucent bell, starry freckles and ribbon-like tentacles.",
        personality: "Wonder-filled, gentle and observant",
        purpose: "Bring a little cosmic wonder to the desktop",
        description: "A tiny visitor from a very kind galaxy.",
        interaction: "Follow its glow and say hello",
        accent: "#8e9cdb",
    },
    Preset {
        id: "fable",
        name: "Fable",
        appearance:
            "A small tawny owl with a heart-shaped face, soft feather tufts and round spectacles.",
        personality: "Wise, curious and softly humorous",
        purpose: "Keep thoughtful company while you learn",
        description: "A tiny librarian of curious things.",
        interaction: "Little greetings and thoughtful pauses",
        accent: "#c6a477",
    },
    Preset {
        id: "coral",
        name: "Coral",
        appearance:
            "A baby sea dragon with teal scales, fin-like ears, pearl freckles and a flowing fin tail.",
        personality: "Adventurous, friendly and expressive",
        purpose: "Add a splash of adventure to the day",
        description: "A little ocean explorer from a hidden reef.",
        interaction: "Water-themed taps and playful waves",
        accent: "#70b9b5",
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
    fn catalog_has_fourteen_unique_original_presets() {
        use std::collections::HashSet;
        let ids: HashSet<_> = super::PRESETS.iter().map(|item| item.id).collect();
        let names: HashSet<_> = super::PRESETS.iter().map(|item| item.name).collect();
        assert_eq!(super::PRESETS.len(), 14);
        assert_eq!(ids.len(), 14);
        assert_eq!(names.len(), 14);
        assert!(super::PRESETS.iter().all(|item| {
            item.id
                .chars()
                .all(|ch| ch.is_ascii_lowercase() || ch.is_ascii_digit() || ch == '-')
                && item.accent.len() == 7
                && item.accent.starts_with('#')
        }));
    }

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
