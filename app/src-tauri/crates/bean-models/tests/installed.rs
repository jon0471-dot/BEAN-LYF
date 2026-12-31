//! Explicit offline acceptance suite. Uses pinned external binaries and weights.
//! See docs/NATIVE_MODELS.md. Run serially because inference capacity is bounded.
use bean_models::{validate_rust_draft, ImageRequest, Registry};
use sha2::{Digest, Sha256};
use std::{
    fs,
    sync::atomic::{AtomicBool, Ordering},
};

fn setup() -> (tempfile::TempDir, Registry, AtomicBool) {
    let tmp = tempfile::tempdir().unwrap();
    let registry = Registry::discover(tmp.path());
    (tmp, registry, AtomicBool::new(false))
}

#[test]
#[ignore = "requires local Qwen GGUF and llama-completion"]
fn motion_proposal() {
    let (_root, registry, cancel) = setup();
    let brief = r#"Design one gesture for an articulated pet. Only return a JSON object of numeric keyframes. Never give instructions, code or commands.
Choose numeric period, count and frames to match the motion below. For a single slow gesture choose 2000 ms and count 1. For dipping, lower the lift below zero, for a sideways lean use slide and lean, for a raised paw set the last number above 40.
Use 1 to 6 interior poses. Start and end at neutral are added automatically. Each pose is five integers in this order: slide -18 to 18 positive right, lift -9 to 24 positive up, lean degrees -36 to 36, nod -30 to 30, raised paw -20 to 115.
Period is 800 to 2400 milliseconds. Repeat count 1 to 3. For unsupported props, sounds or external actions respond with {"unsupported":true}. Otherwise animate the requested joints.
Owner's gesture description: "a slow sideways dip with the head lowered and a gently raised paw""#;
    let reply = registry.choreograph(brief, &cancel, |_| {}).unwrap();
    println!("Generated gesture {reply}");
    let value: serde_json::Value = serde_json::from_str(reply.trim()).unwrap();
    assert!(value["frames"]
        .as_array()
        .is_some_and(|frames| !frames.is_empty()));
}

#[test]
#[ignore = "requires local Qwen GGUF and llama-completion"]
fn text_inference() {
    let (_root, registry, cancel) = setup();
    for (owner, prompt, expected) in [
        (
            "RIISHE",
            "What is two plus two? Answer with only the number or the word.",
            "4",
        ),
        (
            "GIFTZ",
            "Write just the Rust function fn square(x: i32) -> i32. Do not include explanation.",
            "fn square",
        ),
    ] {
        let mut stream = String::new();
        let response = registry
            .complete(owner, "", prompt, &cancel, |s| stream.push_str(s))
            .unwrap();
        println!("{owner}: {response}");
        assert_eq!(response, stream);
        if owner == "RIISHE" {
            let answer = response.trim().trim_end_matches('.').to_ascii_lowercase();
            assert!(answer == expected || answer == "four", "{answer}");
        } else {
            let source =
                validate_rust_draft(&response).expect("GIFTZ returned an unsupported draft");
            assert!(source.contains(expected));
        }
        assert!(registry
            .status()
            .iter()
            .any(|s| s.id == owner && s.operational));
    }
}

#[test]
#[ignore = "requires local Qwen GGUF and llama-completion"]
fn cancel_running_model() {
    let (_root, registry, cancel) = setup();
    let result = registry.complete(
        "RIISHE",
        "",
        "Count from 1 to 500. Use words.",
        &cancel,
        |_| cancel.store(true, Ordering::Release),
    );
    assert_eq!(result.unwrap_err(), "Stopped by user");
    assert!(!registry.status().iter().any(|s| s.operational));
}

#[test]
#[ignore = "requires pinned SD 1.5, sd-cli, FFmpeg"]
fn generated_asset_and_media() {
    let (root, registry, cancel) = setup();
    let request = ImageRequest {
        name: "Moss".into(),
        companion_id: "review-1".into(),
        appearance: "A tiny green frog with an orange acorn hat".into(),
        steps: 8,
        ..Default::default()
    };
    let image = registry.image(&request, &cancel).unwrap();
    let folder = root.path().join("platform/assets/generated/laxii");
    let bytes = fs::read(folder.join(format!("{}.png", image.asset_id))).unwrap();
    assert_eq!(format!("{:x}", Sha256::digest(&bytes)), image.sha256);
    let meta: serde_json::Value =
        serde_json::from_slice(&fs::read(folder.join(format!("{}.json", image.asset_id))).unwrap())
            .unwrap();
    assert_eq!(meta["origin"], "generated-unapproved");
    assert!(meta["provenance"].get("reference_sha256").is_none());
    assert!(meta["provenance"].get("reference_strength").is_none());
    assert_eq!(meta["provenance"]["brief_companion_id"], "review-1");
    let mut reader = png::Decoder::new(std::io::Cursor::new(&bytes))
        .read_info()
        .unwrap();
    let mut pixels = vec![0; reader.output_buffer_size()];
    let frame = reader.next_frame(&mut pixels).unwrap();
    let rgb: Vec<_> = pixels
        .chunks_exact(frame.color_type.samples())
        .map(|c| 0.2126 * f64::from(c[0]) + 0.7152 * f64::from(c[1]) + 0.0722 * f64::from(c[2]))
        .collect();
    let mean = rgb.iter().sum::<f64>() / rgb.len() as f64;
    let deviation =
        (rgb.iter().map(|value| (value - mean).powi(2)).sum::<f64>() / rgb.len() as f64).sqrt();
    println!("Mean luminance {mean:.2}, standard deviation {deviation:.2} on 0–255 scale");
    assert!(deviation >= 2.0);
    let clip = registry.render_motion(&bytes, &cancel).unwrap();
    let mesh = registry.relief_mesh(&bytes, &cancel).unwrap();
    println!(
        "LAXII {} PNG bytes, {} MP4 bytes, {} OBJ bytes. Image {}",
        image.size_bytes,
        clip.len(),
        mesh.len(),
        image.sha256
    );
    assert_eq!(&clip[4..8], b"ftyp");
    assert_eq!(
        String::from_utf8(mesh)
            .unwrap()
            .lines()
            .filter(|s| s.starts_with("f "))
            .count(),
        7938
    );
    assert!(!registry
        .status()
        .iter()
        .any(|s| matches!(s.id, "NIIKI" | "JAZMII") && s.operational));
}

#[test]
#[ignore = "requires pinned SD 1.5 and sd-cli"]
fn guided_portrait_uses_selected_pixels_without_retaining_the_reference() {
    let (root, registry, cancel) = setup();
    let request = ImageRequest {
        name: "Moss".into(),
        companion_id: "reference-review".into(),
        appearance: "A round little frog, soft shaded watercolor".into(),
        width: 256,
        height: 256,
        steps: 10,
        ..Default::default()
    };
    let folder = root.path().join("platform/assets/generated/laxii");
    let mut ids = vec![];
    for foreground in [[35, 180, 40], [210, 50, 40]] {
        // Draw our own colored silhouette. Same text, steps and seed for both.
        let mut source = Vec::new();
        let mut encoder = png::Encoder::new(&mut source, 128, 128);
        encoder.set_color(png::ColorType::Rgb);
        encoder
            .add_text_chunk("Comment".into(), "private-fixture".into())
            .unwrap();
        let pixels: Vec<u8> = (0i32..128 * 128)
            .flat_map(|i| {
                let (x, y) = (i % 128 - 64, i / 128 - 64);
                if (x.abs() - 18).pow(2) + (y + 15).pow(2) < 25 {
                    [20, 20, 20]
                } else if x * x + y * y < 42 * 42 {
                    foreground
                } else {
                    [190, 215, 240]
                }
            })
            .collect();
        encoder
            .write_header()
            .unwrap()
            .write_image_data(&pixels)
            .unwrap();
        let digest = format!("{:x}", Sha256::digest(&source));
        let image = registry
            .image_from_reference(&request, &source, &cancel)
            .unwrap();
        assert_ne!(digest, image.asset_id);
        let meta: serde_json::Value = serde_json::from_slice(
            &fs::read(folder.join(format!("{}.json", image.asset_id))).unwrap(),
        )
        .unwrap();
        assert_eq!(meta["origin"], "generated-unapproved");
        assert_eq!(meta["provenance"]["reference_sha256"], digest);
        assert_eq!(meta["provenance"]["reference_strength"], 0.55);
        let bytes = fs::read(folder.join(format!("{}.png", image.asset_id))).unwrap();
        assert_eq!(format!("{:x}", Sha256::digest(&bytes)), image.sha256);
        assert!(!bytes.windows(15).any(|w| w == b"private-fixture"));
        assert!(!meta.to_string().contains("private-fixture"));
        let mut reader = png::Decoder::new(std::io::Cursor::new(&bytes))
            .read_info()
            .unwrap();
        let mut out = vec![0; reader.output_buffer_size()];
        let frame = reader.next_frame(&mut out).unwrap();
        assert_eq!((frame.width, frame.height), (256, 256));
        let stride = frame.color_type.samples();
        let mut green_minus_red = 0i64;
        for y in 92..164 {
            for x in 92..164 {
                let pos = (y * 256 + x) * stride;
                green_minus_red += i64::from(out[pos + 1]) - i64::from(out[pos]);
            }
        }
        let difference = green_minus_red as f64 / (72. * 72.);
        println!(
            "guided PNG {} center green minus red {difference:.1}",
            image.asset_id
        );
        assert_eq!(difference.is_sign_positive(), foreground[1] > foreground[0]);
        ids.push(image.asset_id);
    }
    assert_ne!(ids[0], ids[1]);
    assert_eq!(
        folder.read_dir().unwrap().count(),
        4,
        "expected two reviewed-ready PNGs and their manifests"
    );
}

fn normalized_words(phrase: &str) -> Vec<String> {
    phrase
        .split_whitespace()
        .map(|word| {
            word.trim_matches(|c: char| c.is_ascii_punctuation() || c == '।')
                .to_lowercase()
        })
        .filter(|s| !s.is_empty())
        .collect()
}

fn word_edits(reference: &[String], transcript: &[String]) -> usize {
    let mut row: Vec<usize> = (0..=reference.len()).collect();
    for (j, heard) in transcript.iter().enumerate() {
        let mut previous = row[0];
        row[0] = j + 1;
        for (i, expected) in reference.iter().enumerate() {
            let sub = previous + usize::from(heard != expected);
            previous = row[i + 1];
            row[i + 1] = sub.min(row[i] + 1).min(previous + 1);
        }
    }
    row[reference.len()]
}

#[test]
fn synthetic_score_counts_insertions_deletions_and_substitutions() {
    let expected = normalized_words("Hello, how are you today?");
    assert_eq!(
        word_edits(&expected, &normalized_words("hello how are you today")),
        0
    );
    assert_eq!(
        word_edits(&expected, &normalized_words("hello how is it going today")),
        3
    );
    assert_eq!(word_edits(&expected, &normalized_words("hello today")), 3);
}

#[test]
#[ignore = "requires pinned eSpeak NG, Whisper and FFmpeg"]
fn multilingual_synthetic_speech() {
    let (_root, registry, cancel) = setup();
    let phrases = [
        ("en", "Hello, how are you today?"),
        ("ta", "வணக்கம் இன்று நீங்கள் எப்படி இருக்கிறீர்கள்"),
        ("hi", "नमस्ते आज आप कैसे हैं"),
        ("ml", "നമസ്കാരം ഇന്ന് നിങ്ങൾക്ക് സുഖമാണോ"),
        ("te", "నమస్కారం ఈ రోజు మీరు ఎలా ఉన్నారు"),
        ("kn", "ನಮಸ್ಕಾರ ಇಂದು ನೀವು ಹೇಗಿದ್ದೀರಿ"),
    ];
    let mut valid = 0;
    for (lang, text) in phrases {
        let wav = registry.synthesize(text, lang, &cancel).unwrap();
        assert_eq!(&wav[..4], b"RIFF");
        let input = &wav[44..];
        // Convert known 22050 Hz synthesis to the same rate as microphone PCM.
        let mut pcm = Vec::new();
        for i in 0..(input.len() / 2 * 16000 / 22050) {
            let j = i * 22050 / 16000 * 2;
            pcm.extend_from_slice(&input[j..j + 2]);
        }
        match registry.transcribe(&pcm, lang, &cancel) {
            Ok(value) => {
                let expected = normalized_words(text);
                let edits = word_edits(&expected, &normalized_words(&value.text));
                println!(
                    "{lang}: {} WAV bytes, {edits}/{} word edits, {}",
                    wav.len(),
                    expected.len(),
                    value.text
                );
                assert_eq!(lang, value.language);
                valid += 1;
            }
            Err(e) => println!("{lang}: {} WAV bytes, no transcript: {e}", wav.len()),
        }
    }
    assert_eq!(
        valid, 6,
        "all six synthetic clips must yield readable transcripts"
    );
}
