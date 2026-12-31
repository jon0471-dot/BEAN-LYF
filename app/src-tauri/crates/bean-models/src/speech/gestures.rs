//! Acoustic suggestions for the review UI. Never replace a transcript or run
//! a command. Only synthesized references enter the process-wide cache.
use super::{checkpoint, language, Registry, Result};
use std::{
    f32::consts::PI,
    sync::{atomic::AtomicBool, OnceLock},
};

const SAMPLES: usize = 400; // 25 ms at 16 kHz
const STRIDE: usize = 240;
const BANDS: usize = 20;
type Frame = [f32; 10];
type Track = Vec<Frame>;

struct Filters {
    window: [f32; SAMPLES],
    frequencies: [[f32; 4]; BANDS],
    cosine: [[f32; BANDS]; 10],
}

impl Filters {
    fn build() -> Self {
        let window =
            std::array::from_fn(|i| 0.5 - 0.5 * (2. * PI * i as f32 / (SAMPLES - 1) as f32).cos());
        // Four Goertzel frequencies per log-spaced band. Avoid an FFT
        // dependency and precompute the projection onto cepstral shape.
        let frequencies = std::array::from_fn(|i| {
            std::array::from_fn(|j| {
                let p = (i * 4 + j) as f32 / (4 * BANDS - 1) as f32;
                let hz = 800. * 10f32.powf(p) - 700.;
                2. * (2. * PI * hz / 16000.).cos()
            })
        });
        let cosine = std::array::from_fn(|i| {
            std::array::from_fn(|j| (PI * (i + 1) as f32 * (j as f32 + 0.5) / BANDS as f32).cos())
        });
        Self {
            window,
            frequencies,
            cosine,
        }
    }

    fn frame(&self, samples: &[f32]) -> Frame {
        let input: [f32; SAMPLES] = std::array::from_fn(|i| {
            self.window[i] * (samples[i] - 0.96 * samples[i.saturating_sub(1)])
        });
        let energy = self.frequencies.map(|band| {
            let mut energy = 0.;
            for coefficient in band {
                let (mut a, mut b) = (0., 0.);
                for sample in &input {
                    let next = sample + coefficient * a - b;
                    b = a;
                    a = next;
                }
                energy += a * a + b * b - coefficient * a * b;
            }
            energy
        });
        let floor = energy.iter().copied().fold(0., f32::max) * 1e-5 + 1e-9;
        let log = energy.map(|e| (e.max(0.) + floor).ln());
        let v = self
            .cosine
            .map(|basis| basis.iter().zip(log).map(|(a, b)| a * b).sum::<f32>());
        let norm = v.iter().map(|x| x * x).sum::<f32>().sqrt().max(1e-6);
        v.map(|x| x / norm)
    }
}

fn features(input: &[f32], cancel: &AtomicBool) -> Result<Track> {
    static FILTERS: OnceLock<Filters> = OnceLock::new();
    let filters = FILTERS.get_or_init(Filters::build);
    let energy = |x: &[f32; STRIDE]| x.iter().map(|n| n * n).sum::<f32>();
    let mut chunks = input.as_chunks::<STRIDE>().0.iter();
    let peak = chunks.clone().map(energy).fold(0., f32::max);
    if peak < STRIDE as f32 * 160. * 160. {
        return Ok(vec![]);
    }
    let audible = |x: &[f32; STRIDE]| energy(x) > peak * 0.001;
    let start = chunks.clone().position(audible).unwrap_or_default() * STRIDE;
    let end = (chunks.rposition(audible).unwrap_or_default() + 1) * STRIDE;
    if !(3200..=40000).contains(&end.saturating_sub(start)) {
        return Ok(vec![]);
    }
    let mut track = Vec::new();
    for block in input[start..end].windows(SAMPLES).step_by(STRIDE) {
        checkpoint(cancel)?;
        track.push(filters.frame(block));
    }
    Ok(track)
}

// Bounded dynamic time warping with matched endpoints: an isolated middle
// syllable in a much longer phrase is not sufficient. Keep only two rows.
fn distance(a: &[Frame], b: &[Frame]) -> f32 {
    let (n, m) = (a.len(), b.len());
    if n.min(m) == 0 || n.max(m) * 10 > n.min(m) * 16 {
        return f32::INFINITY;
    }
    let mut prev = vec![f32::INFINITY; m + 1];
    let mut row = prev.clone();
    prev[0] = 0.;
    for (i, x) in a.iter().enumerate() {
        row.fill(f32::INFINITY);
        for (j, y) in b.iter().enumerate() {
            if (i * m).abs_diff(j * n) * 4 > m * n {
                continue;
            }
            let d = (1. - x.iter().zip(y).map(|(a, b)| a * b).sum::<f32>()).max(0.);
            row[j + 1] = (prev[j] + 2. * d).min(prev[j + 1].min(row[j]) + d + 0.035);
        }
        std::mem::swap(&mut row, &mut prev);
    }
    prev[m] / (n + m) as f32
}

const PHRASES: &[(&str, &[&str])] = &[
    (
        "ta",
        &[
            "இங்கே வா",
            "கை அசை",
            "குதி",
            "நடனம் ஆடு",
            "தூங்கு",
            "நிறுத்து",
            "எழுந்திரு",
        ],
    ),
    (
        "hi",
        &[
            "यहाँ आओ",
            "हाथ हिलाओ",
            "कूदो",
            "नाचो",
            "सो जाओ",
            "रुको",
            "जागो",
        ],
    ),
    (
        "en",
        &[
            "come here",
            "wave",
            "jump",
            "dance",
            "sleep",
            "stop",
            "wake up",
        ],
    ),
    (
        "en",
        &[
            "inga vaa",
            "wave pannu",
            "jump pannu",
            "dance pannu",
            "thoongu",
            "niruthu",
            "ezhundhiru",
        ],
    ),
];
type Bank = Vec<(usize, &'static str, Track)>;

#[cfg(not(windows))]
fn references(_: &Registry, _: &AtomicBool) -> Result<&'static Bank> {
    Err("Gesture synthesis requires Windows".into())
}
#[cfg(windows)]
fn references(reg: &Registry, cancel: &AtomicBool) -> Result<&'static Bank> {
    static CACHE: OnceLock<Bank> = OnceLock::new();
    if let Some(bank) = CACHE.get() {
        return Ok(bank);
    }
    let _dll = reg.espeak.verify(cancel)?;
    let mut phrases = Vec::new();
    let mut labels = Vec::new();
    for (index, (lang, words)) in PHRASES.iter().enumerate() {
        let alt = match *lang {
            "ta" => "ta+f3",
            "hi" => "hi+f3",
            _ => "en+f3",
        };
        for &word in *words {
            for voice in [*lang, alt] {
                phrases.push((voice, word));
                labels.push((index, word));
            }
        }
    }
    let mut ends = Vec::new();
    let speech = super::windows::speak_parts(&reg.espeak.path, phrases, None, cancel, &mut ends)?;
    let mut start = 44;
    let mut bank = Vec::new();
    for ((index, word), end) in labels.into_iter().zip(ends) {
        checkpoint(cancel)?;
        // eSpeak emits signed mono PCM at 22050 Hz. Linearly interpolate
        // reference samples onto the same clock as microphone input.
        let pcm = samples(&speech.wav[start..44 + end * 2]);
        start = 44 + end * 2;
        let mut resampled = Vec::new();
        for t in 0..pcm.len() * 16000 / 22050 {
            let i = t * 22050 / 16000;
            let p = (t * 22050 % 16000) as f32 / 16000.;
            resampled.push(pcm[i] + (pcm[i + 1] - pcm[i]) * p);
        }
        let template = features(&resampled, cancel)?;
        if !template.is_empty() {
            bank.push((index, word, template));
        }
    }
    Ok(CACHE.get_or_init(|| bank))
}

fn samples(bytes: &[u8]) -> Vec<f32> {
    bytes
        .as_chunks::<2>()
        .0
        .iter()
        .map(|b| f32::from(i16::from_le_bytes(*b)))
        .collect()
}

impl Registry {
    /// Return a short, review-only gesture candidate. No user audio, features
    /// or decisions are stored. Requires the pinned local synthesis runtime.
    pub fn suggest_gesture(
        &self,
        pcm: &[u8],
        lang: &str,
        cancel: &AtomicBool,
    ) -> Result<Option<String>> {
        checkpoint(cancel)?;
        language(lang)?;
        if !(3200..=128000).contains(&pcm.len())
            || !pcm.len().is_multiple_of(2)
            || !self.espeak.present()
        {
            return Ok(None);
        }
        let query = features(&samples(pcm), cancel)?;
        if query.is_empty() {
            return Ok(None);
        }
        let mut scores = Vec::new();
        for (i, phrase, template) in references(self, cancel)? {
            if lang != "auto" && lang != PHRASES[*i].0 && !(*i == 3 && lang == "ta") {
                continue;
            }
            checkpoint(cancel)?;
            scores.push((distance(&query, template), *phrase));
        }
        scores.sort_by(|a, b| a.0.total_cmp(&b.0));
        let mut seen = std::collections::HashSet::new();
        scores.retain(|entry| seen.insert(entry.1));
        if let [(best, word), (second, _), ..] = scores.as_slice() {
            // Require both absolute similarity and a clear margin between
            // distinct commands. Prefer an abstention on uncertain speech.
            if *best < 0.185 && second - best > 0.08 {
                return Ok(Some((*word).into()));
            }
        }
        Ok(None)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn silence_and_oversize_do_not_make_templates() {
        let cancel = AtomicBool::new(false);
        assert!(features(&[0.; 5000], &cancel).unwrap().is_empty());
        assert!(features(&vec![200.; 48000], &cancel).unwrap().is_empty());
    }
    #[test]
    fn short_or_empty_fragments_cannot_match() {
        let x = [1.; 10];
        assert!(distance(&[], &[]).is_infinite());
        assert!(distance(&[x; 10], &[x; 18]).is_infinite());
        assert_eq!(distance(&[x; 10], &[x; 10]), 0.);
    }
}
