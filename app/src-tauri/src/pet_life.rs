//! Local, persistent companion life simulation: needs, routines, memories, friendships and rewards.
use std::collections::HashSet;

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

const STARTER_ITEMS: &[&str] = &["cap", "glasses", "scarf", "bow"];
const ALL_ITEMS: &[&str] = &["cap", "glasses", "scarf", "bow", "crown", "backpack"];
const HOME_THEMES: &[&str] = &["cozy", "meadow", "moonlit", "sunny", "rainy"];
const PET_TOYS: &[&str] = &["ball", "feather", "puzzle", "plush", "bubbles"];
const ROOM_FURNITURE: &[&str] = &["bed", "rug", "window", "plant", "lamp", "shelf"];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Needs {
    pub hunger: u8,
    pub energy: u8,
    pub fun: u8,
    pub cleanliness: u8,
}
impl Default for Needs {
    fn default() -> Self {
        Self {
            hunger: 86,
            energy: 88,
            fun: 82,
            cleanliness: 96,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Routine {
    pub wake_hour: u8,
    pub sleep_hour: u8,
    pub play_minutes: u8,
}
impl Default for Routine {
    fn default() -> Self {
        Self {
            wake_hour: 8,
            sleep_hour: 22,
            play_minutes: 20,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PetMemory {
    pub id: String,
    pub text: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiaryEntry {
    pub id: String,
    pub title: String,
    pub detail: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Friendship {
    pub companion_id: String,
    pub name: String,
    pub affinity: u8,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PetLifeSnapshot {
    pub needs: Needs,
    pub mood: String,
    pub bond: u8,
    pub level: u32,
    pub experience: u32,
    pub total_interactions: u32,
    pub routine: Routine,
    pub routine_phase: String,
    pub current_activity: String,
    pub home_theme: String,
    pub unlocked_items: Vec<String>,
    pub equipped_items: Vec<String>,
    pub friends: Vec<Friendship>,
    pub memories: Vec<PetMemory>,
    pub diary: Vec<DiaryEntry>,
    pub toy_play_count: u32,
    pub favorite_toy: Option<String>,
    pub last_toy_played: Option<String>,
    pub room_furniture: Vec<String>,
}

impl Default for PetLifeSnapshot {
    fn default() -> Self {
        Self {
            needs: Needs::default(),
            mood: "content".into(),
            bond: 0,
            level: 1,
            experience: 0,
            total_interactions: 0,
            routine: Routine::default(),
            routine_phase: "morning hello".into(),
            current_activity: "wandering".into(),
            home_theme: "cozy".into(),
            unlocked_items: STARTER_ITEMS.iter().map(|item| item.to_string()).collect(),
            equipped_items: Vec::new(),
            friends: Vec::new(),
            memories: Vec::new(),
            diary: Vec::new(),
            toy_play_count: 0,
            favorite_toy: None,
            last_toy_played: None,
            room_furniture: vec!["bed".into(), "rug".into(), "window".into(), "plant".into()],
        }
    }
}

pub fn migrate(db: &Connection) -> Result<(), String> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS companion_life (
            companion_id TEXT PRIMARY KEY NOT NULL REFERENCES companions(id) ON DELETE CASCADE,
            state_json TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );",
    )
    .map_err(|error| error.to_string())?;
    super::validate_required_columns(
        db,
        "companion_life",
        &["companion_id", "state_json", "updated_at"],
    )?;
    Ok(())
}

fn now() -> String {
    crate::timestamp()
}

fn clamp(value: i32) -> u8 {
    value.clamp(0, 100) as u8
}

fn ensure_companion(db: &Connection, id: &str) -> Result<(), String> {
    let exists: bool = db
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM companions WHERE id=?1)",
            [id],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())?;
    if exists {
        Ok(())
    } else {
        Err("Companion not found".into())
    }
}

fn store(db: &Connection, id: &str, state: &PetLifeSnapshot) -> Result<(), String> {
    let encoded =
        serde_json::to_string(state).map_err(|_| "Could not encode companion life state")?;
    db.execute(
        "INSERT INTO companion_life(companion_id,state_json,updated_at) VALUES (?1,?2,?3)
         ON CONFLICT(companion_id) DO UPDATE SET state_json=excluded.state_json,updated_at=excluded.updated_at",
        params![id, encoded, now()],
    ).map_err(|error| error.to_string())?;
    Ok(())
}

fn normalize_text(value: &mut String, fallback: &str, max_chars: usize) {
    let normalized: String = value.trim().chars().take(max_chars).collect();
    *value = if normalized.is_empty() {
        fallback.to_string()
    } else {
        normalized
    };
}

fn normalize_string_list(values: &mut Vec<String>, max_items: usize, max_chars: usize) {
    let mut seen = HashSet::new();
    values.retain_mut(|value| {
        let normalized = value.trim();
        if normalized.is_empty() || normalized.chars().count() > max_chars {
            return false;
        }
        *value = normalized.to_string();
        seen.insert(value.clone())
    });
    values.truncate(max_items);
}

fn normalize_snapshot(
    db: &Connection,
    owner_id: &str,
    state: &mut PetLifeSnapshot,
) -> Result<(), String> {
    state.needs.hunger = state.needs.hunger.min(100);
    state.needs.energy = state.needs.energy.min(100);
    state.needs.fun = state.needs.fun.min(100);
    state.needs.cleanliness = state.needs.cleanliness.min(100);
    state.bond = state.bond.min(100);

    state.level = state.level.clamp(1, 50);
    while state.level < 50 {
        let threshold = state.level.saturating_mul(100);
        if state.experience < threshold {
            break;
        }
        state.experience -= threshold;
        state.level += 1;
    }
    if state.level >= 50 {
        state.level = 50;
        state.experience = 0;
    }

    let routine = &state.routine;
    if routine.wake_hour > 23
        || routine.sleep_hour > 23
        || routine.wake_hour == routine.sleep_hour
        || !(5..=90).contains(&routine.play_minutes)
    {
        state.routine = Routine::default();
    }
    if !HOME_THEMES.contains(&state.home_theme.as_str()) {
        state.home_theme = "cozy".into();
    }
    normalize_text(&mut state.current_activity, "wandering", 120);

    normalize_string_list(&mut state.unlocked_items, 64, 80);
    for item in STARTER_ITEMS {
        if !state.unlocked_items.iter().any(|owned| owned == item) {
            state.unlocked_items.push((*item).to_string());
        }
    }
    if state.level >= 3 && !state.unlocked_items.iter().any(|item| item == "crown") {
        state.unlocked_items.push("crown".into());
    }
    if state.level >= 5 && !state.unlocked_items.iter().any(|item| item == "backpack") {
        state.unlocked_items.push("backpack".into());
    }
    normalize_string_list(&mut state.equipped_items, 64, 80);
    state
        .equipped_items
        .retain(|item| state.unlocked_items.iter().any(|owned| owned == item));

    let mut furniture = HashSet::new();
    state
        .room_furniture
        .retain(|item| ROOM_FURNITURE.contains(&item.as_str()) && furniture.insert(item.clone()));
    state.room_furniture.truncate(ROOM_FURNITURE.len());
    if state
        .favorite_toy
        .as_deref()
        .is_some_and(|item| !PET_TOYS.contains(&item))
    {
        state.favorite_toy = None;
    }
    if state
        .last_toy_played
        .as_deref()
        .is_some_and(|item| !PET_TOYS.contains(&item))
    {
        state.last_toy_played = None;
    }

    let mut friend_ids = HashSet::new();
    let mut valid_friends = Vec::with_capacity(state.friends.len().min(100));
    for mut friend in state.friends.drain(..) {
        let friend_id = friend.companion_id.trim().to_string();
        if friend_id.is_empty() || friend_id == owner_id || !friend_ids.insert(friend_id.clone()) {
            continue;
        }
        let exists: bool = db
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM companions WHERE id=?1)",
                [&friend_id],
                |row| row.get(0),
            )
            .map_err(|error| error.to_string())?;
        if !exists {
            continue;
        }
        friend.companion_id = friend_id;
        friend.affinity = friend.affinity.min(100);
        normalize_text(&mut friend.name, "Companion", 80);
        valid_friends.push(friend);
        if valid_friends.len() == 100 {
            break;
        }
    }
    state.friends = valid_friends;

    state.memories.truncate(40);
    for memory in &mut state.memories {
        normalize_text(&mut memory.id, "legacy-memory", 128);
        normalize_text(&mut memory.text, "A remembered moment", 2000);
        normalize_text(&mut memory.created_at, "unknown", 80);
    }
    state.diary.truncate(90);
    for entry in &mut state.diary {
        normalize_text(&mut entry.id, "legacy-diary", 128);
        normalize_text(&mut entry.title, "A little moment", 160);
        normalize_text(&mut entry.detail, "A saved companion moment", 2000);
        normalize_text(&mut entry.created_at, "unknown", 80);
    }

    state.mood = mood_for(&state.needs).to_string();
    state.routine_phase = routine_phase(&state.routine).to_string();
    Ok(())
}

fn mood_for(needs: &Needs) -> &'static str {
    if needs.energy < 22 {
        "sleepy"
    } else if needs.hunger < 22 {
        "hungry"
    } else if needs.fun < 22 {
        "bored"
    } else if needs.cleanliness < 22 {
        "messy"
    } else if needs.hunger > 75 && needs.energy > 75 && needs.fun > 75 {
        "happy"
    } else {
        "content"
    }
}

fn add_memory(state: &mut PetLifeSnapshot, text: String, created_at: &str) {
    state.memories.insert(
        0,
        PetMemory {
            id: Uuid::new_v4().to_string(),
            text,
            created_at: created_at.to_string(),
        },
    );
    state.memories.truncate(40);
}

fn add_diary(state: &mut PetLifeSnapshot, title: &str, detail: &str, created_at: &str) {
    state.diary.insert(
        0,
        DiaryEntry {
            id: Uuid::new_v4().to_string(),
            title: title.to_string(),
            detail: detail.to_string(),
            created_at: created_at.to_string(),
        },
    );
    state.diary.truncate(90);
}

pub fn snapshot(db: &Connection, id: &str) -> Result<PetLifeSnapshot, String> {
    ensure_companion(db, id)?;
    let stored: Option<(String, String)> = db
        .query_row(
            "SELECT state_json,updated_at FROM companion_life WHERE companion_id=?1",
            [id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(|error| error.to_string())?;

    let Some((encoded, updated_at)) = stored else {
        let mut fresh = PetLifeSnapshot::default();
        fresh.routine_phase = routine_phase(&fresh.routine).to_string();
        store(db, id, &fresh)?;
        return Ok(fresh);
    };
    let mut state: PetLifeSnapshot = serde_json::from_str(&encoded)
        .map_err(|_| "Stored companion life data is invalid".to_string())?;
    normalize_snapshot(db, id, &mut state)?;

    // A short bounded offline simulation keeps needs alive without punishing long absences.
    if let Ok(last) =
        time::OffsetDateTime::parse(&updated_at, &time::format_description::well_known::Rfc3339)
    {
        let elapsed_hours = (time::OffsetDateTime::now_utc() - last)
            .whole_minutes()
            .clamp(0, 720) as f32
            / 60.0;
        if elapsed_hours >= 0.05 {
            state.needs.hunger = clamp(state.needs.hunger as i32 - (elapsed_hours * 1.2) as i32);
            state.needs.energy = clamp(state.needs.energy as i32 - (elapsed_hours * 0.8) as i32);
            state.needs.fun = clamp(state.needs.fun as i32 - (elapsed_hours * 1.0) as i32);
            state.needs.cleanliness =
                clamp(state.needs.cleanliness as i32 - (elapsed_hours * 0.35) as i32);
        }
    }
    state.mood = mood_for(&state.needs).to_string();
    state.routine_phase = routine_phase(&state.routine).to_string();
    store(db, id, &state)?;
    Ok(state)
}

fn award_experience(state: &mut PetLifeSnapshot, points: u32) {
    if state.level >= 50 {
        state.level = 50;
        state.experience = 0;
    } else {
        state.experience = state.experience.saturating_add(points);
        while state.experience >= state.level.saturating_mul(100) && state.level < 50 {
            state.experience -= state.level * 100;
            state.level += 1;
        }
        if state.level >= 50 {
            state.experience = 0;
        }
    }
    if state.level >= 3 && !state.unlocked_items.iter().any(|item| item == "crown") {
        state.unlocked_items.push("crown".into());
    }
    if state.level >= 5 && !state.unlocked_items.iter().any(|item| item == "backpack") {
        state.unlocked_items.push("backpack".into());
    }
}

pub fn interact(
    db: &Connection,
    id: &str,
    action: &str,
    item: Option<&str>,
    target_id: Option<&str>,
) -> Result<PetLifeSnapshot, String> {
    // Reject malformed requests before snapshot() can initialize or update a stored row.
    const ACTIONS: &[&str] = &[
        "pet",
        "greet",
        "feed",
        "play",
        "toy",
        "play_toy",
        "decorate",
        "nap",
        "wake",
        "clean",
        "train",
        "celebrate",
        "equip",
        "unequip",
        "socialize",
    ];
    if !ACTIONS.contains(&action) {
        return Err(format!("Unsupported pet activity: {action}"));
    }
    match action {
        "play_toy" => {
            let toy = item.ok_or("Choose a toy first")?;
            if !PET_TOYS.contains(&toy) {
                return Err("That toy is not in the Pet Home toy box".into());
            }
        }
        "decorate" => {
            let furniture = item.ok_or("Choose a room item first")?;
            if !ROOM_FURNITURE.contains(&furniture) {
                return Err("That room item is not available".into());
            }
        }
        "equip" | "unequip" => {
            let accessory = item.ok_or("Choose an accessory first")?;
            if !ALL_ITEMS.contains(&accessory) {
                return Err("That accessory is not available".into());
            }
        }
        "socialize" => {
            let friend_id = target_id.ok_or("Choose another companion first")?;
            if friend_id == id {
                return Err("A companion cannot visit itself".into());
            }
            let exists: bool = db
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM companions WHERE id=?1)",
                    [friend_id],
                    |row| row.get(0),
                )
                .map_err(|error| error.to_string())?;
            if !exists {
                return Err("That companion was not found".into());
            }
        }
        _ => {}
    }

    // All reads and writes after validation share one transaction. Any later error,
    // including a failed second companion update, rolls the entire action back.
    let tx = db
        .unchecked_transaction()
        .map_err(|error| error.to_string())?;
    let mut state = snapshot(&tx, id)?;
    let stamp = now();
    state.total_interactions = state.total_interactions.saturating_add(1);

    let (title, detail, memory) = match action {
        "pet" | "greet" => {
            state.needs.fun = clamp(state.needs.fun as i32 + 7);
            state.bond = clamp(state.bond as i32 + 3);
            award_experience(&mut state, 3);
            state.current_activity = "sharing affection".into();
            (
                "A little affection".to_string(),
                "You spent a warm moment together.".to_string(),
                "A kind moment with you".to_string(),
            )
        }
        "feed" => {
            state.needs.hunger = clamp(state.needs.hunger as i32 + 32);
            award_experience(&mut state, 4);
            state.current_activity = "enjoying a snack".into();
            (
                "Snack time".to_string(),
                "A favourite snack made the day brighter.".to_string(),
                "Shared a tasty snack".to_string(),
            )
        }
        "play" | "toy" => {
            state.needs.fun = clamp(state.needs.fun as i32 + 26);
            state.needs.energy = clamp(state.needs.energy as i32 - 10);
            state.needs.hunger = clamp(state.needs.hunger as i32 - 5);
            state.bond = clamp(state.bond as i32 + 2);
            award_experience(&mut state, 10);
            state.current_activity = "playing".into();
            (
                "Playtime".to_string(),
                "You played together and made a new little memory.".to_string(),
                "Had a fun play session".to_string(),
            )
        }
        "play_toy" => {
            let toy = item.ok_or("Choose a toy first")?;
            let (fun_gain, energy_cost, bond_gain) = match toy {
                "ball" => (23, 12, 2),
                "feather" => (18, 9, 2),
                "puzzle" => (16, 4, 3),
                "plush" => (14, 0, 4),
                "bubbles" => (25, 10, 2),
                _ => unreachable!("validated toy id"),
            };
            state.needs.fun = clamp(state.needs.fun as i32 + fun_gain);
            state.needs.energy = clamp(state.needs.energy as i32 - energy_cost);
            state.needs.hunger = clamp(state.needs.hunger as i32 - 3);
            state.bond = clamp(state.bond as i32 + bond_gain);
            state.toy_play_count = state.toy_play_count.saturating_add(1);
            state.favorite_toy = Some(toy.to_string());
            state.last_toy_played = Some(toy.to_string());
            award_experience(&mut state, 8);
            state.current_activity = format!("playing with the {toy}");
            (
                "Toy time".to_string(),
                format!("You played with the {toy} together."),
                format!("Played with the {toy}"),
            )
        }
        "decorate" => {
            let furniture = item.ok_or("Choose a room item first")?;
            if let Some(index) = state
                .room_furniture
                .iter()
                .position(|placed| placed == furniture)
            {
                state.room_furniture.remove(index);
            } else {
                state.room_furniture.push(furniture.to_string());
            }
            state.current_activity = "making the room feel like home".into();
            (
                "A little room refresh".to_string(),
                format!("You updated the {furniture} in your companion's room."),
                format!("Changed the room: {furniture}"),
            )
        }
        "nap" => {
            state.needs.energy = clamp(state.needs.energy as i32 + 34);
            state.current_activity = "taking a nap".into();
            (
                "A peaceful nap".to_string(),
                "Your companion had time to recharge.".to_string(),
                "Enjoyed a peaceful nap".to_string(),
            )
        }
        "wake" => {
            state.needs.energy = clamp(state.needs.energy as i32 + 12);
            state.current_activity = "waking up".into();
            (
                "Good morning".to_string(),
                "Your companion is ready to spend time with you.".to_string(),
                "Woke up for a new day".to_string(),
            )
        }
        "clean" => {
            state.needs.cleanliness = clamp(state.needs.cleanliness as i32 + 42);
            award_experience(&mut state, 3);
            state.current_activity = "fresh and tidy".into();
            (
                "Fresh and tidy".to_string(),
                "A little care made your companion feel fresh.".to_string(),
                "Had a freshen-up".to_string(),
            )
        }
        "train" => {
            state.needs.energy = clamp(state.needs.energy as i32 - 8);
            state.needs.fun = clamp(state.needs.fun as i32 + 5);
            award_experience(&mut state, 14);
            state.current_activity = "learning a trick".into();
            (
                "A new little trick".to_string(),
                "Practice helped your companion learn.".to_string(),
                "Practised a new trick".to_string(),
            )
        }
        "celebrate" => {
            state.needs.fun = clamp(state.needs.fun as i32 + 12);
            state.bond = clamp(state.bond as i32 + 2);
            award_experience(&mut state, 12);
            state.current_activity = "celebrating".into();
            (
                "A little celebration".to_string(),
                "You celebrated a small victory together.".to_string(),
                "Celebrated a little victory".to_string(),
            )
        }
        "equip" => {
            let item = item.ok_or("Choose an accessory first")?;
            if !state.unlocked_items.iter().any(|owned| owned == item) {
                return Err("That accessory has not been unlocked".into());
            }
            if !state.equipped_items.iter().any(|equipped| equipped == item) {
                state.equipped_items.push(item.to_string());
            }
            (
                "New look".to_string(),
                "You changed your companion's accessories.".to_string(),
                format!("Tried on {item}"),
            )
        }
        "unequip" => {
            let item = item.ok_or("Choose an accessory first")?;
            state.equipped_items.retain(|equipped| equipped != item);
            (
                "A comfy change".to_string(),
                "You updated your companion's outfit.".to_string(),
                format!("Removed {item}"),
            )
        }
        "socialize" => {
            let friend_id = target_id.ok_or("Choose another companion first")?;
            let friend_name: String = tx
                .query_row(
                    "SELECT name FROM companions WHERE id=?1",
                    [friend_id],
                    |row| row.get(0),
                )
                .optional()
                .map_err(|error| error.to_string())?
                .ok_or("That companion was not found")?;
            let affinity = if let Some(friend) = state
                .friends
                .iter_mut()
                .find(|friend| friend.companion_id == friend_id)
            {
                friend.affinity = clamp(friend.affinity as i32 + 5);
                friend.affinity
            } else {
                if state.friends.len() >= 100 {
                    return Err("Companion friend list is full".into());
                }
                state.friends.push(Friendship {
                    companion_id: friend_id.into(),
                    name: friend_name.clone(),
                    affinity: 5,
                });
                5
            };
            state.needs.fun = clamp(state.needs.fun as i32 + 14);
            state.bond = clamp(state.bond as i32 + 1);
            state.current_activity = format!("visiting {friend_name}");
            award_experience(&mut state, 8);

            let mut other = snapshot(&tx, friend_id)?;
            if let Some(link) = other
                .friends
                .iter_mut()
                .find(|entry| entry.companion_id == id)
            {
                link.affinity = clamp(link.affinity as i32 + 5);
            } else {
                if other.friends.len() >= 100 {
                    return Err("The other companion's friend list is full".into());
                }
                let owner_name: String = tx
                    .query_row("SELECT name FROM companions WHERE id=?1", [id], |row| {
                        row.get(0)
                    })
                    .map_err(|error| error.to_string())?;
                other.friends.push(Friendship {
                    companion_id: id.into(),
                    name: owner_name,
                    affinity: 5,
                });
            }
            other.needs.fun = clamp(other.needs.fun as i32 + 10);
            other.current_activity = "visiting a friend".into();
            add_memory(
                &mut other,
                format!("Spent time with {}", state_name(&tx, id)?),
                &stamp,
            );
            add_diary(
                &mut other,
                "A friend visited",
                "A companion friend stopped by for a visit.",
                &stamp,
            );
            other.mood = mood_for(&other.needs).to_string();
            store(&tx, friend_id, &other)?;
            let _ = affinity;
            (
                "A friend visit".to_string(),
                format!("Your companion spent time with {friend_name}."),
                format!("Visited {friend_name}"),
            )
        }
        other => return Err(format!("Unsupported pet activity: {other}")),
    };

    add_memory(&mut state, memory, &stamp);
    add_diary(&mut state, &title, &detail, &stamp);
    state.mood = mood_for(&state.needs).to_string();
    store(&tx, id, &state)?;
    tx.commit().map_err(|error| error.to_string())?;
    Ok(state)
}

fn state_name(db: &Connection, id: &str) -> Result<String, String> {
    db.query_row("SELECT name FROM companions WHERE id=?1", [id], |row| {
        row.get(0)
    })
    .map_err(|error| error.to_string())
}

pub fn set_routine(
    db: &Connection,
    id: &str,
    wake_hour: u8,
    sleep_hour: u8,
    play_minutes: u8,
) -> Result<PetLifeSnapshot, String> {
    if wake_hour > 23 || sleep_hour > 23 || !(5..=90).contains(&play_minutes) {
        return Err("Routine times or play duration are outside the allowed range".into());
    }
    // Reject an invalid routine before snapshot() can initialize or update persisted state.
    if wake_hour == sleep_hour {
        return Err("Wake-up and bedtime must be different".into());
    }
    let mut state = snapshot(db, id)?;
    state.routine = Routine {
        wake_hour,
        sleep_hour,
        play_minutes,
    };
    state.routine_phase = routine_phase(&state.routine).to_string();
    let stamp = now();
    add_diary(
        &mut state,
        "Routine updated",
        "Your companion's daily rhythm was updated.",
        &stamp,
    );
    store(db, id, &state)?;
    Ok(state)
}

pub fn set_home_theme(db: &Connection, id: &str, theme: &str) -> Result<PetLifeSnapshot, String> {
    if !HOME_THEMES.contains(&theme) {
        return Err("Choose a supported home theme".into());
    }
    let mut state = snapshot(db, id)?;
    state.home_theme = theme.to_string();
    let stamp = now();
    add_memory(
        &mut state,
        format!("Made a home in the {theme} theme"),
        &stamp,
    );
    add_diary(
        &mut state,
        "Home refreshed",
        &format!("Your companion's home is now {theme}."),
        &stamp,
    );
    store(db, id, &state)?;
    Ok(state)
}

/// The current local routine phase is descriptive and never forces a pet to remain awake or active.
pub fn routine_phase(routine: &Routine) -> &'static str {
    let defaults = Routine::default();
    let valid = routine.wake_hour <= 23
        && routine.sleep_hour <= 23
        && routine.wake_hour != routine.sleep_hour;
    let (wake_hour, sleep_hour) = if valid {
        (routine.wake_hour, routine.sleep_hour)
    } else {
        (defaults.wake_hour, defaults.sleep_hour)
    };
    let hour = time::OffsetDateTime::now_local()
        .unwrap_or_else(|_| time::OffsetDateTime::now_utc())
        .hour();
    let awake = if wake_hour < sleep_hour {
        hour >= wake_hour && hour < sleep_hour
    } else {
        hour >= wake_hour || hour < sleep_hour
    };
    if !awake {
        "quiet time"
    } else if (hour + 24 - wake_hour) % 24 < 2 {
        "morning hello"
    } else {
        "little adventures"
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn db_with_two_pets() -> Connection {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch("CREATE TABLE companions (id TEXT PRIMARY KEY, name TEXT NOT NULL);")
            .unwrap();
        db.execute(
            "INSERT INTO companions(id,name) VALUES ('one','Miso'),('two','Pip')",
            [],
        )
        .unwrap();
        migrate(&db).unwrap();
        db
    }

    #[test]
    fn pet_life_migration_rejects_incompatible_existing_table() {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch(
            "CREATE TABLE companions(id TEXT PRIMARY KEY);
             CREATE TABLE companion_life (
                companion_id TEXT PRIMARY KEY,
                state_json TEXT NOT NULL
             );",
        )
        .unwrap();

        let error = migrate(&db).unwrap_err();

        assert!(error.contains("companion_life"));
        assert!(error.contains("updated_at"));
    }

    #[test]
    fn pet_life_migration_is_idempotent_for_compatible_schema() {
        let db = db_with_two_pets();

        migrate(&db).unwrap();

        let count: i64 = db
            .query_row(
                "SELECT COUNT(*) FROM pragma_table_info('companion_life')",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(count, 3);
    }

    #[test]
    fn partial_legacy_needs_and_routine_objects_receive_nested_defaults() {
        let db = db_with_two_pets();
        let mut legacy = serde_json::to_value(PetLifeSnapshot::default()).unwrap();
        legacy["needs"].as_object_mut().unwrap().remove("energy");
        legacy["needs"]
            .as_object_mut()
            .unwrap()
            .remove("cleanliness");
        legacy["routine"]
            .as_object_mut()
            .unwrap()
            .remove("playMinutes");
        db.execute(
            "INSERT INTO companion_life(companion_id,state_json,updated_at) VALUES (?1,?2,?3)",
            rusqlite::params!["one", legacy.to_string(), now()],
        )
        .unwrap();

        let restored = snapshot(&db, "one").unwrap();

        assert_eq!(restored.needs.energy, 88);
        assert_eq!(restored.needs.cleanliness, 96);
        assert_eq!(restored.routine.play_minutes, 20);
    }

    #[test]
    fn corrupted_legacy_ranges_and_collections_are_normalized_before_use() {
        let db = db_with_two_pets();
        let mut legacy = PetLifeSnapshot::default();
        legacy.needs.hunger = 255;
        legacy.needs.energy = 255;
        legacy.needs.fun = 255;
        legacy.needs.cleanliness = 255;
        legacy.bond = 255;
        legacy.level = 75;
        legacy.experience = 9_999;
        legacy.routine.wake_hour = 255;
        legacy.routine.sleep_hour = 255;
        legacy.routine.play_minutes = 0;
        legacy.home_theme = "unexpected-theme".into();
        legacy.friends = vec![
            Friendship {
                companion_id: "two".into(),
                name: "Pip".into(),
                affinity: 255,
            },
            Friendship {
                companion_id: "two".into(),
                name: "Pip duplicate".into(),
                affinity: 20,
            },
            Friendship {
                companion_id: "missing".into(),
                name: "Missing".into(),
                affinity: 50,
            },
            Friendship {
                companion_id: "one".into(),
                name: "Self".into(),
                affinity: 50,
            },
        ];
        for index in 0..45 {
            add_memory(&mut legacy, format!("memory-{index}"), "now");
        }
        for index in 0..95 {
            add_diary(&mut legacy, &format!("diary-{index}"), "detail", "now");
        }
        store(&db, "one", &legacy).unwrap();

        let restored = snapshot(&db, "one").unwrap();

        assert_eq!(restored.needs.hunger, 100);
        assert_eq!(restored.needs.energy, 100);
        assert_eq!(restored.needs.fun, 100);
        assert_eq!(restored.needs.cleanliness, 100);
        assert_eq!(restored.bond, 100);
        assert_eq!(restored.level, 50);
        assert_eq!(restored.experience, 0);
        assert_eq!(restored.routine.wake_hour, Routine::default().wake_hour);
        assert_eq!(restored.routine.sleep_hour, Routine::default().sleep_hour);
        assert_eq!(
            restored.routine.play_minutes,
            Routine::default().play_minutes
        );
        assert_eq!(restored.home_theme, "cozy");
        assert_eq!(restored.friends.len(), 1);
        assert_eq!(restored.friends[0].companion_id, "two");
        assert_eq!(restored.friends[0].affinity, 100);
        assert_eq!(restored.memories.len(), 40);
        assert_eq!(restored.diary.len(), 90);
    }

    #[test]
    fn zero_legacy_level_is_promoted_without_leaving_invalid_xp_progress() {
        let db = db_with_two_pets();
        let mut legacy = snapshot(&db, "one").unwrap();
        legacy.level = 0;
        legacy.experience = 300;
        store(&db, "one", &legacy).unwrap();

        let restored = snapshot(&db, "one").unwrap();

        assert_eq!(restored.level, 3);
        assert_eq!(restored.experience, 0);
    }

    #[test]
    fn routine_phase_never_underflows_for_out_of_range_legacy_hours() {
        let invalid = Routine {
            wake_hour: 255,
            sleep_hour: 255,
            play_minutes: 0,
        };
        assert!(
            ["quiet time", "morning hello", "little adventures"].contains(&routine_phase(&invalid))
        );
    }

    #[test]
    fn needs_interactions_and_diary_are_persisted() {
        let db = db_with_two_pets();
        let before = snapshot(&db, "one").unwrap();
        let after = interact(&db, "one", "play", None, None).unwrap();
        assert!(after.needs.fun > before.needs.fun);
        assert!(after.experience > before.experience);
        assert_eq!(after.diary.len(), 1);
        assert_eq!(snapshot(&db, "one").unwrap().total_interactions, 1);
    }

    #[test]
    fn routine_and_home_choices_are_validated_and_saved() {
        let db = db_with_two_pets();
        assert!(set_routine(&db, "one", 8, 8, 20).is_err());
        let rows: i64 = db
            .query_row(
                "SELECT COUNT(*) FROM companion_life WHERE companion_id='one'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(
            rows, 0,
            "rejected equal-hour routine must not initialize Pet Life state"
        );
        let state = set_routine(&db, "one", 7, 22, 30).unwrap();
        assert_eq!(state.routine.wake_hour, 7);
        let state = set_home_theme(&db, "one", "moonlit").unwrap();
        assert_eq!(state.home_theme, "moonlit");
        assert!(set_home_theme(&db, "one", "unknown").is_err());
    }

    #[test]
    fn friends_are_updated_on_both_companion_records() {
        let db = db_with_two_pets();
        let first = interact(&db, "one", "socialize", None, Some("two")).unwrap();
        assert_eq!(first.friends[0].name, "Pip");
        let second = snapshot(&db, "two").unwrap();
        assert_eq!(second.friends[0].name, "Miso");
        assert_eq!(second.needs.fun, 92);
    }

    #[test]
    fn socialize_rolls_back_both_companions_when_the_second_write_fails() {
        let db = db_with_two_pets();
        db.execute_batch(
            "CREATE TRIGGER fail_sender_pet_life_update
             BEFORE UPDATE ON companion_life
             WHEN NEW.companion_id='one'
             BEGIN
                 SELECT RAISE(ABORT, 'injected sender write failure');
             END;",
        )
        .unwrap();

        assert!(interact(&db, "one", "socialize", None, Some("two")).is_err());

        let rows: i64 = db
            .query_row("SELECT COUNT(*) FROM companion_life", [], |row| row.get(0))
            .unwrap();
        assert_eq!(
            rows, 0,
            "failed socialization must roll back both snapshot initialization and the friend's update"
        );
    }

    #[test]
    fn waking_restores_energy_and_is_saved_to_the_diary() {
        let db = db_with_two_pets();
        let mut tired = snapshot(&db, "one").unwrap();
        tired.needs.energy = 40;
        store(&db, "one", &tired).unwrap();
        let sleeping = interact(&db, "one", "nap", None, None).unwrap();
        let awake = interact(&db, "one", "wake", None, None).unwrap();
        assert!(awake.needs.energy > sleeping.needs.energy);
        assert_eq!(awake.current_activity, "waking up");
        assert!(awake.memories[0].text.contains("Woke up"));
    }

    #[test]
    fn toy_play_updates_needs_bond_favourite_and_diary() {
        let db = db_with_two_pets();
        let initial = snapshot(&db, "one").unwrap();
        let after = interact(&db, "one", "play_toy", Some("puzzle"), None).unwrap();
        assert!(after.needs.fun > initial.needs.fun);
        assert!(after.bond > initial.bond);
        assert_eq!(after.toy_play_count, 1);
        assert_eq!(after.favorite_toy.as_deref(), Some("puzzle"));
        assert_eq!(after.last_toy_played.as_deref(), Some("puzzle"));
        assert!(after.memories[0].text.contains("puzzle"));
        assert!(interact(&db, "one", "play_toy", Some("laser"), None).is_err());
    }

    #[test]
    fn room_furniture_can_be_added_and_removed() {
        let db = db_with_two_pets();
        let initial = snapshot(&db, "one").unwrap();
        assert!(initial.room_furniture.contains(&"bed".to_string()));
        let removed = interact(&db, "one", "decorate", Some("bed"), None).unwrap();
        assert!(!removed.room_furniture.contains(&"bed".to_string()));
        let added = interact(&db, "one", "decorate", Some("lamp"), None).unwrap();
        assert!(added.room_furniture.contains(&"lamp".to_string()));
        assert!(interact(&db, "one", "decorate", Some("pool"), None).is_err());
    }

    #[test]
    fn older_pet_life_json_receives_new_home_defaults() {
        let mut legacy = serde_json::to_value(PetLifeSnapshot::default()).unwrap();
        let object = legacy.as_object_mut().unwrap();
        object.remove("toyPlayCount");
        object.remove("favoriteToy");
        object.remove("lastToyPlayed");
        object.remove("roomFurniture");
        let restored: PetLifeSnapshot = serde_json::from_value(legacy).unwrap();
        assert_eq!(restored.toy_play_count, 0);
        assert!(restored.favorite_toy.is_none());
        assert!(restored.room_furniture.contains(&"bed".to_string()));
    }

    #[test]
    fn accessory_unlocks_are_checked() {
        let db = db_with_two_pets();
        assert!(interact(&db, "one", "equip", Some("crown"), None).is_err());
        let rows: i64 = db
            .query_row(
                "SELECT COUNT(*) FROM companion_life WHERE companion_id='one'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(
            rows, 0,
            "rejected locked accessory must not initialize Pet Life state"
        );
        let mut state = snapshot(&db, "one").unwrap();
        state.level = 3;
        state.unlocked_items.push("crown".into());
        store(&db, "one", &state).unwrap();
        let equipped = interact(&db, "one", "equip", Some("crown"), None).unwrap();
        assert!(equipped.equipped_items.iter().any(|item| item == "crown"));
    }
    #[test]
    fn invalid_action_inputs_do_not_initialize_or_mutate_pet_state() {
        let db = db_with_two_pets();
        let invalid = [
            ("unknown", None, None),
            ("play_toy", None, None),
            ("play_toy", Some("laser"), None),
            ("decorate", Some("pool"), None),
            ("equip", Some("magic-wand"), None),
            ("unequip", Some("magic-wand"), None),
            ("socialize", None, None),
            ("socialize", None, Some("one")),
            ("socialize", None, Some("missing")),
        ];
        for (action, item, target) in invalid {
            assert!(
                interact(&db, "one", action, item, target).is_err(),
                "invalid action unexpectedly succeeded: {action}"
            );
        }
        let rows: i64 = db
            .query_row(
                "SELECT COUNT(*) FROM companion_life WHERE companion_id='one'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(
            rows, 0,
            "rejected actions must not create a default Pet Life row"
        );
    }

    #[test]
    fn memory_and_diary_retention_keep_the_newest_entries_with_bounded_sizes() {
        let mut state = PetLifeSnapshot::default();
        for index in 0..45 {
            add_memory(&mut state, format!("memory-{index}"), "now");
        }
        for index in 0..95 {
            add_diary(&mut state, &format!("diary-{index}"), "detail", "now");
        }
        assert_eq!(state.memories.len(), 40);
        assert_eq!(state.memories.first().unwrap().text, "memory-44");
        assert_eq!(state.memories.last().unwrap().text, "memory-5");
        assert_eq!(state.diary.len(), 90);
        assert_eq!(state.diary.first().unwrap().title, "diary-94");
        assert_eq!(state.diary.last().unwrap().title, "diary-5");
    }

    #[test]
    fn unsupported_friend_targets_are_rejected_without_creating_either_record() {
        let db = db_with_two_pets();
        assert!(interact(&db, "one", "socialize", None, Some("missing")).is_err());
        let rows: i64 = db
            .query_row("SELECT COUNT(*) FROM companion_life", [], |row| row.get(0))
            .unwrap();
        assert_eq!(rows, 0);
    }

    #[test]
    fn level_50_is_a_hard_experience_cap() {
        let mut state = PetLifeSnapshot {
            level: 50,
            experience: 4_900,
            ..PetLifeSnapshot::default()
        };

        award_experience(&mut state, 14);

        assert_eq!(state.level, 50);
        assert_eq!(state.experience, 0);
        assert!(state.unlocked_items.iter().any(|item| item == "crown"));
        assert!(state.unlocked_items.iter().any(|item| item == "backpack"));
    }

    #[test]
    fn reaching_level_50_discards_overflow_experience() {
        let mut state = PetLifeSnapshot {
            level: 49,
            experience: 4_895,
            ..PetLifeSnapshot::default()
        };

        award_experience(&mut state, 14);

        assert_eq!(state.level, 50);
        assert_eq!(state.experience, 0);
    }

    #[test]
    fn level_49_carries_experience_normally_before_the_cap() {
        let mut state = PetLifeSnapshot {
            level: 49,
            experience: 4_800,
            ..PetLifeSnapshot::default()
        };

        award_experience(&mut state, 14);

        assert_eq!(state.level, 49);
        assert_eq!(state.experience, 4_814);
    }

    #[test]
    fn restoring_legacy_level_50_state_clears_stored_experience() {
        let db = db_with_two_pets();
        let mut legacy = snapshot(&db, "one").unwrap();
        legacy.level = 50;
        legacy.experience = 4_900;
        store(&db, "one", &legacy).unwrap();

        let restored = snapshot(&db, "one").unwrap();

        assert_eq!(restored.level, 50);
        assert_eq!(restored.experience, 0);
        assert_eq!(snapshot(&db, "one").unwrap().experience, 0);
    }

    #[test]
    fn restoring_legacy_over_cap_state_clamps_level_and_clears_experience() {
        let db = db_with_two_pets();
        let mut legacy = snapshot(&db, "one").unwrap();
        legacy.level = 75;
        legacy.experience = 9_999;
        store(&db, "one", &legacy).unwrap();

        let restored = snapshot(&db, "one").unwrap();

        assert_eq!(restored.level, 50);
        assert_eq!(restored.experience, 0);
        assert_eq!(snapshot(&db, "one").unwrap().level, 50);
    }

    #[test]
    fn socialize_rejects_a_101st_primary_friend_without_persisting_the_visit() {
        let db = db_with_two_pets();
        let mut state = PetLifeSnapshot::default();
        for index in 0..100 {
            let friend_id = format!("friend-{index}");
            db.execute(
                "INSERT INTO companions(id,name) VALUES (?1,?2)",
                params![friend_id, format!("Friend {index}")],
            )
            .unwrap();
            state.friends.push(Friendship {
                companion_id: friend_id,
                name: format!("Friend {index}"),
                affinity: 1,
            });
        }
        store(&db, "one", &state).unwrap();

        let error = interact(&db, "one", "socialize", None, Some("two")).unwrap_err();
        assert!(error.contains("friend list is full"));
        assert_eq!(snapshot(&db, "one").unwrap().friends.len(), 100);
    }

    #[test]
    fn socialize_rolls_back_when_the_reciprocal_friend_list_is_full() {
        let db = db_with_two_pets();
        let mut state = PetLifeSnapshot::default();
        for index in 0..100 {
            let friend_id = format!("friend-{index}");
            db.execute(
                "INSERT INTO companions(id,name) VALUES (?1,?2)",
                params![friend_id, format!("Friend {index}")],
            )
            .unwrap();
            state.friends.push(Friendship {
                companion_id: friend_id,
                name: format!("Friend {index}"),
                affinity: 1,
            });
        }
        store(&db, "two", &state).unwrap();

        let error = interact(&db, "one", "socialize", None, Some("two")).unwrap_err();
        assert!(error.contains("friend list is full"));
        assert!(snapshot(&db, "one").unwrap().friends.is_empty());
        assert_eq!(snapshot(&db, "two").unwrap().friends.len(), 100);
    }
}
