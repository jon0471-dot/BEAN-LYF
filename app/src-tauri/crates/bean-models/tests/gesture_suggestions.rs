//! Live adapters, memory-only synthetic utterances. No hardware audio I/O.
use bean_models::{Registry, VoiceSettings};
use std::sync::atomic::AtomicBool;

#[test]
#[ignore = "requires pinned local eSpeak NG and voice data"]
fn held_out_gestures() {
    let root = tempfile::tempdir().unwrap();
    let reg = Registry::discover(root.path());
    let cancel = AtomicBool::new(false);
    let check = |lang: &str, phrase: &str, voice: &str, rate, pitch| {
        let settings = VoiceSettings {
            variant: voice.into(),
            rate,
            pitch,
        };
        let audio = reg
            .synthesize_voice(phrase, lang, Some(&settings), &cancel)
            .unwrap();
        let input = &audio.wav[44..];
        let mut pcm = Vec::new();
        for i in 0..(input.len() / 2 * 16000 / 22050) {
            let j = i * 22050 / 16000 * 2;
            pcm.extend_from_slice(&input[j..j + 2]);
        }
        reg.suggest_gesture(&pcm, "auto", &cancel).unwrap()
    };
    let mut hits = 0;
    for (lang, phrase) in [
        ("ta", "இங்கே வா"),
        ("hi", "यहाँ आओ"),
        ("en", "jump pannu"),
        ("en", "wave"),
        ("ta", "கை அசை"),
        ("hi", "कूदो"),
        ("ta", "நடனம் ஆடு"),
        ("hi", "सो जाओ"),
        ("en", "sleep"),
    ] {
        for (voice, rate, pitch) in [("default", 153, 58), ("m3", 193, 40), ("f3", 162, 65)] {
            let result = check(lang, phrase, voice, rate, pitch);
            if result.is_some() || matches!(phrase, "இங்கே வா" | "यहाँ आओ")
            {
                assert_eq!(
                    result.as_deref(),
                    Some(phrase),
                    "{lang}/{voice}/{rate}/{pitch}"
                );
                hits += 1;
            }
        }
    }
    for (lang, phrase) in [
        ("ta", "என் வீடு"),
        ("hi", "अब मत आओ"),
        ("en", "don't jump"),
        ("ta", "வணக்கம்"),
        ("hi", "नमस्ते"),
        ("en", "the blue sky"),
        ("en", "stop it now"),
        ("en", "the weather"),
        ("hi", "ठीक है"),
        ("ta", "முடியாது"),
        ("ta", "இங்கே வராதே"),
    ] {
        assert_eq!(
            check(lang, phrase, "default", 175, 50),
            None,
            "{lang}/{phrase}"
        );
    }
    println!(
        "Correct suggestions: {hits}/27, abstentions: {}, unrelated speech rejected: 11/11",
        27 - hits
    );
    assert!(hits >= 20);
    assert!(reg
        .suggest_gesture(&[0; 16000], "auto", &cancel)
        .unwrap()
        .is_none());
    assert!(reg
        .suggest_gesture(&[0; 16000], "auto", &AtomicBool::new(true))
        .is_err());
}
