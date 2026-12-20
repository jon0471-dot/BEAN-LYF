//! Closed list of desktop outputs. Paths are manifest names, never host paths.
//! Scan only these subtrees plus direct Notepad copies at the profile root.
use uuid::Uuid;

const ARTWORK: &str = "ai/platform/assets/generated/laxii";
pub(crate) const TREES: &[&str] = &["projects", "exports", ARTWORK];

fn canonical_id(value: &str) -> bool {
    value.len() == 36 && Uuid::parse_str(value).is_ok_and(|id| id.to_string() == value)
}

fn digest(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

/// File size ceilings mirror the project's open and export limits. Matching the
/// name grants no exemption from regular-file, path or integrity checks.
pub(crate) fn classify(relative: &str) -> Option<u64> {
    if !relative.is_ascii() {
        return None;
    }
    if let Some(path) = relative.strip_prefix("projects/") {
        let (id, name) = path.split_once('/')?;
        if !canonical_id(id) {
            return None;
        }
        return match name {
            "project.json" => Some(4096),
            "Cargo.toml" => Some(1024),
            "lib.rs" => Some(2048),
            "script.txt" => Some(8000),
            "narration.wav" => Some(44 + 2 * 22_050 * 180),
            _ => None,
        };
    }
    if let Some(path) = relative.strip_prefix(ARTWORK) {
        let (hash, extension) = path.strip_prefix('/')?.split_once('.')?;
        return match extension {
            "json" if digest(hash) => Some(8192),
            "png" if digest(hash) => Some(16 * 1024 * 1024),
            _ => None,
        };
    }
    if let Some(name) = relative.strip_prefix("exports/portrait-") {
        let (hash, suffix) = name.split_once('-')?;
        let (id, extension) = suffix.split_once('.')?;
        if !digest(hash) || !canonical_id(id) {
            return None;
        }
        return match extension {
            "mp4" => Some(32_000_000),
            // The 64 x 64 relief has 4,096 vertices and 7,938 triangles.
            "obj" => Some(1024 * 1024),
            _ => None,
        };
    }
    let id = relative.strip_prefix("Notepad-")?.strip_suffix(".txt")?;
    // At most three UTF-8 bytes for each UTF-16 code unit.
    canonical_id(id).then_some(32_768 * 3)
}

#[cfg(test)]
mod tests {
    use super::*;

    const ID: &str = "44780d8c-af3a-430f-b883-3eb30972b498";
    const HASH: &str = "4821912daa9d6bb84252a1fd694579329271d21b710eac1598b8599c1716db3d";

    #[test]
    fn desktop_output_names_and_byte_budgets() {
        for (name, limit) in [
            ("project.json", 4096),
            ("Cargo.toml", 1024),
            ("lib.rs", 2048),
            ("script.txt", 8000),
            ("narration.wav", 7_938_044),
        ] {
            assert_eq!(classify(&format!("projects/{ID}/{name}")), Some(limit));
        }
        for (extension, limit) in [("json", 8192), ("png", 16_777_216)] {
            assert_eq!(
                classify(&format!("{ARTWORK}/{HASH}.{extension}")),
                Some(limit)
            );
        }
        for (extension, limit) in [("mp4", 32_000_000), ("obj", 1_048_576)] {
            assert_eq!(
                classify(&format!("exports/portrait-{HASH}-{ID}.{extension}")),
                Some(limit)
            );
        }
        assert_eq!(classify(&format!("Notepad-{ID}.txt")), Some(98_304));
    }

    #[test]
    fn rejects_ambiguous_names_scratch_files_and_unrelated_data() {
        assert!(TREES.iter().all(|tree| classify(tree).is_none()));
        for path in [
            "bean-lyf.sqlite3",
            "ai/platform/bean-ai.sqlite3",
            "backups/companions.json",
            "ai/models/qwen.gguf",
            "projects/.pending-session/lib.rs",
            "recovery/user.txt",
            "ai/platform/assets/generated/laxii/brief.txt",
            "exports/portrait-unknown.obj",
        ] {
            assert_eq!(classify(path), None, "{path}");
        }
        for path in [
            format!("/projects/{ID}/lib.rs"),
            format!("projects/{ID}/../Cargo.toml"),
            format!("projects/{ID}//script.txt"),
            format!("projects/{ID}/lib.rs:extra"),
            format!("projects/{ID}/lib.rs."),
            format!("projects/{ID}/build.rs"),
            format!("projects/{ID}/cargo.toml"),
            format!("projects/{}/lib.rs", ID.to_uppercase()),
            format!("projects/{}/lib.rs", ID.replace('-', "")),
            format!(r"projects\{ID}\lib.rs"),
            format!("{ARTWORK}/{HASH}.json.bak"),
            format!("{ARTWORK}/{}.png", HASH.to_uppercase()),
            format!("{ARTWORK}/{}.png", "a".repeat(63)),
            format!("{ARTWORK}/{}.png", "g".repeat(64)),
            format!("exports/portrait-{HASH}-{ID}.exe"),
            format!("exports/portrait-{HASH}-{ID}.obj/extra"),
            format!("exports/portrait-{HASH}-bad.mp4"),
            format!("exports/Notepad-{ID}.txt"),
            format!("Notepad-{ID}.txt "),
            format!("Notepad-{ID}.tхt"),
        ] {
            assert_eq!(classify(&path), None, "{path}");
        }
    }
}
