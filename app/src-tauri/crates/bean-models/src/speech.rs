use crate::{
    checkpoint,
    registry::reserve,
    runner::{command, run, Input},
    Adapter, Registry, Result,
};
use serde::{Deserialize, Serialize};
use std::sync::atomic::AtomicBool;

mod gestures;
#[cfg(windows)]
mod windows;

/// Times are relative to the start of the returned WAV, including voice switches.
#[derive(Debug)]
pub struct Speech {
    pub wav: Vec<u8>,
    pub visemes: Vec<Viseme>,
}

/// Pinned eSpeak NG variants and absolute parameter values. Voice names are
/// built here so IPC callers cannot select a dictionary or voice file path.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct VoiceSettings {
    pub variant: String,
    pub rate: u16,
    pub pitch: u8,
}

impl VoiceSettings {
    fn validate(&self) -> Result<()> {
        if !matches!(self.variant.as_str(), "default" | "f3" | "m3")
            || !(100..=280).contains(&self.rate)
            || !(10..=90).contains(&self.pitch)
        {
            return Err("Unsupported speech settings".into());
        }
        Ok(())
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct Viseme {
    pub ms: u32,
    pub shape: MouthShape,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum MouthShape {
    Closed,
    Open,
    Round,
    Wide,
    Narrow,
}

// The component avatar can approximate five mouth positions. The pinned runtime
// reports IPA, e.g. the first sound in a diphthong determines its initial pose.
#[cfg(any(windows, test))]
fn mouth_shape(ipa: &str) -> MouthShape {
    match ipa.trim_start_matches(['ˈ', 'ˌ']).chars().next() {
        None | Some('_' | 'p' | 'b' | 'm' | 'ʔ') => MouthShape::Closed,
        Some('a' | 'ɑ' | 'ɐ' | 'æ' | 'ʌ' | 'ɒ') => MouthShape::Open,
        Some('o' | 'ɔ' | 'u' | 'ʊ' | 'w' | 'ʃ' | 'ʒ' | 'y') => MouthShape::Round,
        Some('i' | 'ɪ' | 'e' | 'ɛ' | 'j') => MouthShape::Wide,
        _ => MouthShape::Narrow,
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Transcript {
    pub text: String,
    pub language: String,
}

const LANGUAGES: [&str; 7] = ["auto", "en", "hi", "ta", "te", "kn", "ml"];

fn language(code: &str) -> Result<()> {
    if LANGUAGES.contains(&code) {
        Ok(())
    } else {
        Err("Unsupported speech language".into())
    }
}

fn script(c: char) -> Option<&'static str> {
    match c as u32 {
        0x0900..=0x097f => Some("hi"),
        0x0b80..=0x0bff => Some("ta"),
        0x0c00..=0x0c7f => Some("te"),
        0x0c80..=0x0cff => Some("kn"),
        0x0d00..=0x0d7f => Some("ml"),
        _ if c.is_ascii_alphabetic() => Some("en"),
        _ => None,
    }
}

#[cfg(any(windows, test))]
fn segments<'a>(text: &'a str, lang: &'a str) -> Vec<(&'a str, &'a str)> {
    let mut chunks = Vec::new();
    let mut start = 0;
    let mut current = if lang == "auto" { None } else { Some(lang) };
    for (i, c) in text.char_indices() {
        let next = if lang == "auto" { script(c) } else { None };
        if let Some(code) = current {
            let split = next.is_some_and(|value| value != code)
                || (i - start >= 128 && c.is_whitespace())
                || i - start >= 512;
            if split {
                chunks.push((code, &text[start..i]));
                start = i;
            }
        }
        current = next.or(current);
    }
    chunks.push((current.unwrap_or("en"), &text[start..]));
    chunks
}

fn speech_input(pcm: &[u8]) -> Result<Vec<u8>> {
    if !(3200..=960_000).contains(&pcm.len()) || !pcm.len().is_multiple_of(2) {
        return Err("Expected 0.1 to 30 seconds of 16 kHz mono signed PCM16".into());
    }
    // Trim long silent edges, retaining 200 ms of context on both sides.
    let mut start = None;
    let mut last = 0;
    for (i, frame) in pcm.chunks(640).enumerate() {
        let energy: i64 = frame
            .as_chunks::<2>()
            .0
            .iter()
            .map(|b| i16::from_le_bytes([b[0], b[1]]) as i64)
            .map(|n| n * n)
            .sum();
        if energy > 160 * 160 * (frame.len() as i64 / 2) {
            start.get_or_insert(i);
            last = i;
        }
    }
    let first = start.ok_or("No audible speech detected")?;
    if last - first < 2 {
        return Err("Speech clip is too short".into());
    }
    Ok(pcm[(first.saturating_sub(10) * 640)..((last + 11) * 640).min(pcm.len())].to_vec())
}

fn parse(bytes: &[u8], lang: &str) -> Result<Transcript> {
    #[derive(Deserialize)]
    struct Segment {
        text: String,
        language: Option<String>,
    }
    let mut segments = Vec::new();
    let mut detected = None;
    for item in serde_json::Deserializer::from_slice(bytes).into_iter::<Segment>() {
        let segment = item.map_err(|_| "Whisper returned invalid output")?;
        let s = segment.text.trim();
        if !s.is_empty() && !s.starts_with('[') && !s.starts_with('(') {
            if detected.is_none() {
                detected = segment.language.filter(|s| !s.is_empty() && s != "auto");
            }
            segments.push(s.to_owned());
        }
    }
    let text = segments.join(" ");
    if text.len() > 16384 || !text.chars().any(char::is_alphanumeric) {
        return Err("No spoken words detected. Review the microphone and retry.".into());
    }
    let language_code = if lang != "auto" {
        lang
    } else {
        // A Latin wake name at the beginning is not evidence that the whole
        // instruction is English. Keep mixed-script transcripts reviewable.
        let mut regional = text.chars().filter_map(script).filter(|c| *c != "en");
        let first = regional.next();
        first
            .filter(|code| regional.all(|c| c == *code))
            .or(detected.as_deref())
            .or_else(|| text.chars().find_map(script))
            .ok_or("Could not detect the spoken language")?
    };
    language(language_code)?;
    Ok(Transcript {
        text,
        language: language_code.to_owned(),
    })
}

struct Ganzii<'a>(&'a Registry);
impl Registry {
    pub fn transcribe(
        &self,
        pcm: &[u8],
        language: &str,
        cancel: &AtomicBool,
    ) -> Result<Transcript> {
        Ganzii(self).infer((pcm, language), cancel)
    }

    pub fn synthesize(
        &self,
        text: &str,
        language_code: &str,
        cancel: &AtomicBool,
    ) -> Result<Vec<u8>> {
        Ok(self.synthesize_timed(text, language_code, cancel)?.wav)
    }

    pub fn synthesize_timed(
        &self,
        text: &str,
        language_code: &str,
        cancel: &AtomicBool,
    ) -> Result<Speech> {
        self.synthesize_voice(text, language_code, None, cancel)
    }

    pub fn synthesize_voice(
        &self,
        text: &str,
        language_code: &str,
        settings: Option<&VoiceSettings>,
        cancel: &AtomicBool,
    ) -> Result<Speech> {
        checkpoint(cancel)?;
        language(language_code)?;
        if let Some(options) = settings {
            options.validate()?;
        }
        if text.trim().is_empty() || text.chars().count() > 2000 || text.contains('\0') {
            return Err("Read aloud requires 1–2000 characters of plain text".into());
        }
        #[cfg(windows)]
        {
            let _dll = self.espeak.verify(cancel)?;
            windows::speak(
                &self.espeak.path,
                segments(text, language_code),
                settings,
                cancel,
            )
        }
        #[cfg(not(windows))]
        Err("The pinned eSpeak NG runtime requires Windows".into())
    }
}

impl Adapter<(&[u8], &str)> for Ganzii<'_> {
    type Output = Transcript;
    fn infer(&self, (pcm, lang): (&[u8], &str), cancel: &AtomicBool) -> Result<Transcript> {
        language(lang)?;
        let data = speech_input(pcm)?;
        let reg = self.0;
        let _slot = reserve(reg.whisper.pin.bytes * 3 + 256_000_000, cancel)?;
        reg.proof("GANZII", false);
        let _model = reg.whisper.verify(cancel)?;
        let _runtime = reg.ffmpeg.verify(cancel)?;
        let filename = format!("{}.bin", reg.whisper.pin.version);
        if !reg.whisper.path.ends_with(&filename) {
            return Err("Unexpected Whisper model filename".into());
        }
        let graph = format!(
            "whisper=model={filename}:language={lang}:use_gpu=0:queue=30:destination=-:format=json"
        );
        let mut cmd = command(&reg.ffmpeg.path);
        cmd.current_dir(reg.whisper.path.parent().ok_or("Invalid Whisper path")?)
            .args([
                "-nostdin",
                "-hide_banner",
                "-loglevel",
                "error",
                "-filter_threads",
                "4",
                "-f",
                "s16le",
                "-ar",
                "16000",
                "-ac",
                "1",
                "-i",
                "pipe:0",
                "-af",
                &graph,
                "-f",
                "null",
                "-",
            ]);
        let mut bytes = Vec::new();
        run(cmd, Input::Pcm(data), cancel, 120, |chunk| {
            bytes.extend_from_slice(chunk);
            Ok(())
        })?;
        let value = parse(&bytes, lang)?;
        reg.proof("GANZII", true);
        Ok(value)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn ipa_cues_are_limited_to_renderable_mouth_shapes() {
        for (ipa, shape) in [
            ("_", MouthShape::Closed),
            ("m", MouthShape::Closed),
            ("aɪ", MouthShape::Open),
            ("ɔː", MouthShape::Round),
            ("ˈuː", MouthShape::Round),
            ("ˌiː", MouthShape::Wide),
            ("i", MouthShape::Wide),
            ("ɖ", MouthShape::Narrow),
        ] {
            assert_eq!(mouth_shape(ipa), shape);
        }
    }

    #[test]
    fn speech_settings_are_bounded_and_variants_are_fixed() {
        let mut settings = VoiceSettings {
            variant: "m3".into(),
            rate: 175,
            pitch: 50,
        };
        assert!(settings.validate().is_ok());
        settings.rate = 281;
        assert!(settings.validate().is_err());
        settings.rate = 100;
        settings.pitch = 0;
        assert!(settings.validate().is_err());
        settings.pitch = 90;
        settings.variant = "../other".into();
        assert!(settings.validate().is_err());
    }

    #[test]
    fn short_commands_do_not_inherit_a_noise_label_or_latin_wake_language() {
        let phrase =
            r#"{"text":"[Noise]","language":"fr"}{"text":"Hey Astro, இங்கே வா","language":"en"}"#;
        assert_eq!(parse(phrase.as_bytes(), "auto").unwrap().language, "ta");
        assert_eq!(parse(phrase.as_bytes(), "en").unwrap().language, "en");
        let hindi = r#"{"text":"Astro, हाथ हिलाओ"}"#;
        assert_eq!(parse(hindi.as_bytes(), "auto").unwrap().language, "hi");
    }
    #[test]
    fn scripts_switch_and_languages_are_closed() {
        let chunks = segments("hello हिन्दी வணக்கம் తెలుగు ಕನ್ನಡ മലയാളം", "auto");
        assert_eq!(
            chunks.iter().map(|p| p.0).collect::<Vec<_>>(),
            ["en", "hi", "ta", "te", "kn", "ml"]
        );
        assert!(language("en:destination=recording").is_err());
        assert!(parse(br#"{"text":"[Music]","language":"en"}"#, "auto").is_err());
        assert!(parse(br#"{"text":"Bonjour","language":"fr"}"#, "auto").is_err());
        assert!(speech_input(&[0; 3200]).is_err());
        assert!(speech_input(&[255; 3201]).is_err());
    }
}
