//! Recognition diagnostic for short, synthesized commands. No microphone or playback.
use bean_models::Registry;
use std::sync::atomic::AtomicBool;

#[test]
#[ignore = "requires pinned eSpeak NG, Whisper and FFmpeg"]
fn synthetic_companion_commands() {
    let root = tempfile::tempdir().unwrap();
    let registry = Registry::discover(root.path());
    let cancel = AtomicBool::new(false);
    for (lang, phrase) in [
        ("en", "Hey Astro, come here."),
        ("ta", "இங்கே வா"),
        ("hi", "यहाँ आओ"),
    ] {
        let wav = registry.synthesize(phrase, lang, &cancel).unwrap();
        let input = &wav[44..];
        let mut pcm = Vec::new();
        for i in 0..(input.len() / 2 * 16000 / 22050) {
            let j = i * 22050 / 16000 * 2;
            pcm.extend_from_slice(&input[j..j + 2]);
        }
        let spoken = registry.transcribe(&pcm, lang, &cancel).unwrap();
        assert_eq!(spoken.language, lang);
        let exact = spoken.text.trim_end_matches(['.', '।']) == phrase.trim_end_matches(['.', '।']);
        // The fixture measures raw accuracy independently from command routing.
        // Short synthetic phrases are particularly unreliable across languages.
        println!("{lang}: {phrase} => {} (exact match: {exact})", spoken.text);
        if lang == "en" {
            assert!(exact, "English wake and return phrase changed");
        }
    }
}
