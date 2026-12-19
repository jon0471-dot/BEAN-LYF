//! Pose library for the existing renderers. Only the component avatar exposes
//! separate eyes and mouth. Published artwork is always moved as a rigid unit.
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(super) enum Rig {
    Avatar,
    Illustration,
    Portrait,
}

#[derive(Serialize)]
pub(super) struct Cue {
    key: &'static str,
    label: &'static str,
    tilt: i8,
    rise: i8,
    duration: u16,
    face: Option<Face>,
}

#[derive(Serialize)]
struct Face {
    eyes: u8,
    mouth: u8,
    frown: bool,
}

/// Degrees, logical pixels, milliseconds, then eye and mouth height as percentages.
#[tauri::command]
pub(super) fn expression_cues(rig: Rig) -> Vec<Cue> {
    let pose = |key, label, tilt, rise, duration, eyes, mouth, frown| {
        let still = rig == Rig::Portrait;
        Cue {
            key,
            label,
            tilt: if still { tilt / 2 } else { tilt },
            rise: if still { rise / 2 } else { rise },
            duration,
            face: (rig == Rig::Avatar).then_some(Face { eyes, mouth, frown }),
        }
    };
    vec![
        pose("happy", "Happiness", 6, 7, 700, 66, 135, false),
        pose("excited", "Excitement", -6, 12, 350, 128, 180, false),
        pose("curious", "Curiosity", -12, 3, 1300, 112, 82, false),
        pose("surprised", "Surprise", 3, 11, 510, 149, 200, false),
        pose("confused", "Confusion", 12, 1, 1500, 85, 76, true),
        pose("working", "Concentration", 0, 2, 900, 57, 35, false),
        pose("sad", "Sadness", 5, -7, 2200, 65, 105, true),
        pose("angry", "Anger", -3, -3, 420, 48, 65, true),
        pose("afraid", "Fear", 6, -4, 310, 134, 142, true),
        pose("comfort", "Empathy", -5, -2, 1900, 74, 91, false),
        pose("playful", "Playfulness", 10, 9, 540, 81, 145, false),
        pose("calm", "Calm", 2, 1, 2600, 79, 85, false),
        pose("thinking", "Thinking", -8, 3, 1700, 70, 62, false),
        pose("listening", "Listening", 9, 4, 1600, 121, 74, false),
        pose("speaking", "Speaking", -2, 2, 480, 105, 135, false),
        pose("laughing", "Laughter", 6, 8, 340, 28, 190, false),
        pose("crying", "Crying", -5, -6, 530, 18, 173, true),
        pose("success", "Task success", -7, 10, 680, 80, 138, false),
        pose("error", "Task failure", 6, -5, 950, 62, 80, true),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn pose_set_is_complete_unique_and_limited_to_available_controls() {
        let avatar = expression_cues(Rig::Avatar);
        assert_eq!(avatar.len(), 19);
        assert_eq!(
            avatar
                .iter()
                .map(|cue| cue.key)
                .collect::<HashSet<_>>()
                .len(),
            19
        );
        for rig in [Rig::Illustration, Rig::Portrait] {
            let other = expression_cues(rig);
            assert_eq!(other.len(), avatar.len());
            for (full, reduced) in avatar.iter().zip(other) {
                assert_eq!(full.key, reduced.key);
                assert!(full.face.is_some() && reduced.face.is_none());
                assert!((300..=3000).contains(&full.duration));
                assert!(reduced.tilt.abs() <= full.tilt.abs());
                assert!(reduced.rise.abs() <= full.rise.abs());
                if rig == Rig::Portrait {
                    assert!(reduced.tilt.abs() <= 6 && reduced.rise.abs() <= 6);
                }
            }
        }
        assert!(serde_json::from_str::<Rig>(r#""unknown""#).is_err());
    }
}
