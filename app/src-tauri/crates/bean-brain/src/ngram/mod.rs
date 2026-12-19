//! Offline statistical text baseline compatible with bean_ai/training.py.
//! Training has no authority to promote a checkpoint or provision a model.
use crate::{digest, Purpose, Source};
use anyhow::{ensure, Context, Result};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, BTreeSet, HashMap},
    path::Path,
    sync::atomic::{AtomicBool, Ordering},
};
mod sampler;
mod storage;
mod unicode;
use unicode::tokenize;

const MAX_FILE: usize = 16 * 1024 * 1024;
const MAX_EXAMPLES: usize = 100_000;
const MAX_TRANSITIONS: usize = 100_000;
const MAX_ESTIMATE: usize = 128 * 1024 * 1024;
const TYPE: &str = "small_statistical_ngram";
const BOS: &str = "<bos>";
const EOS: &str = "<eos>";

pub fn read_manifest(path: &Path) -> Result<Source> {
    Ok(serde_json::from_slice(&storage::read(path, 8192)?)?)
}

fn checkpoint(cancel: &AtomicBool) -> Result<()> {
    ensure!(!cancel.load(Ordering::Acquire), "n-gram job cancelled");
    Ok(())
}
#[derive(Deserialize, PartialEq, Eq, Copy, Clone)]
#[serde(rename_all = "lowercase")]
enum Split {
    Train,
    Validation,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Example {
    text: String,
    split: Split,
}

// Fields are in Python sort_keys=True order. The schema's digest covers compact
// UTF-8 JSON, whereas the legacy version ID uses ASCII-escaped JSON.
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Row {
    context: Vec<String>,
    count: u32,
    next: String,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Payload {
    dataset_sha256: String,
    model_type: String,
    model_version: String,
    order: usize,
    schema: u8,
    transitions: Vec<Row>,
    vocabulary: Vec<String>,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Envelope {
    checkpoint_sha256: String,
    payload: Payload,
}

#[derive(Serialize)]
pub struct Evaluation {
    pub dataset_sha256: String,
    pub model_version: String,
    pub checkpoint_sha256: String,
    pub train_examples: usize,
    pub validation_examples: usize,
    pub validation_tokens: usize,
    pub vocabulary_tokens: usize,
    pub transitions: usize,
    pub validation_perplexity: f64,
}
pub struct Model {
    envelope: Envelope,
    // Prefix sums enable both exact weighted sampling and a bounded-cost
    // denominator for high fan-out contexts, including order one.
    cumulative: Vec<u32>,
}
fn version(payload: &Payload) -> Result<String> {
    let json = serde_json::to_string(payload)?;
    ensure!(json.len() < MAX_FILE, "checkpoint budget exceeded");
    let mut hash = Sha256::new();
    let mut start = 0;
    for (i, c) in json.char_indices() {
        if c >= '\u{7f}' {
            hash.update(&json.as_bytes()[start..i]);
            for unit in c.encode_utf16(&mut [0; 2]) {
                hash.update(format!("\\u{unit:04x}"));
            }
            start = i + c.len_utf8();
        }
    }
    hash.update(&json.as_bytes()[start..]);
    Ok(format!("0.1.0-{}", &format!("{:x}", hash.finalize())[..12]))
}

impl Model {
    pub fn load(path: &Path) -> Result<Self> {
        let bytes = storage::read(path, MAX_FILE)?;
        let envelope: Envelope = serde_json::from_slice(&bytes)?;
        ensure!(
            digest(&serde_json::to_vec(&envelope.payload)?) == envelope.checkpoint_sha256,
            "checkpoint integrity failure"
        );
        Self::checked(envelope)
    }
    fn checked(envelope: Envelope) -> Result<Self> {
        let p = &envelope.payload;
        ensure!(
            p.schema == 1
                && p.model_type == TYPE
                && (1..=5).contains(&p.order)
                && p.dataset_sha256.len() == 64
                && p.dataset_sha256.bytes().all(|b| b.is_ascii_hexdigit())
                && (1..=128).contains(&p.model_version.len()),
            "unknown or invalid checkpoint"
        );
        ensure!(
            (1..=MAX_TRANSITIONS).contains(&p.transitions.len())
                && (1..=MAX_TRANSITIONS).contains(&p.vocabulary.len())
                && p.vocabulary.windows(2).all(|pair| pair[0] < pair[1]),
            "invalid or oversized vocabulary or transition set"
        );
        let valid = |word: &str| {
            !word.is_empty()
                && word != BOS
                && word != EOS
                && p.vocabulary
                    .binary_search_by(|w| w.as_str().cmp(word))
                    .is_ok()
        };
        let mut cumulative = Vec::with_capacity(p.transitions.len() + 1);
        cumulative.push(0u32);
        let mut previous = None;
        for row in &p.transitions {
            let key = (&row.context, &row.next);
            ensure!(
                row.context.len() == p.order - 1
                    && row.count > 0
                    && previous.is_none_or(|old| old < key)
                    && row.context.iter().all(|word| word == BOS || valid(word))
                    && (row.next == EOS || valid(&row.next)),
                "invalid checkpoint transition"
            );
            previous = Some(key);
            cumulative.push(
                cumulative
                    .last()
                    .unwrap()
                    .checked_add(row.count)
                    .context("count overflow")?,
            );
        }
        Ok(Self {
            envelope,
            cumulative,
        })
    }
    fn range(&self, context: &[String]) -> std::ops::Range<usize> {
        let rows = &self.envelope.payload.transitions;
        let left = rows.partition_point(|row| row.context.as_slice() < context);
        let len = rows[left..].partition_point(|row| row.context == context);
        left..left + len
    }
    fn initial(&self) -> Vec<String> {
        vec![BOS.to_string(); self.envelope.payload.order - 1]
    }
    fn validation_loss(&self, tokens: &[String]) -> f64 {
        let p = &self.envelope.payload;
        let mut context = self.initial();
        let mut loss = 0.0;
        for token in tokens.iter().map(String::as_str).chain([EOS]) {
            let range = self.range(&context);
            let total = self.cumulative[range.end] - self.cumulative[range.start];
            let rows = &p.transitions[range];
            let count = rows
                .binary_search_by(|r| r.next.as_str().cmp(token))
                .map_or(0, |i| rows[i].count);
            loss -= ((count as f64 + 0.1) / (total as f64 + 0.1 * (p.vocabulary.len() + 1) as f64))
                .ln();
            advance(&mut context, token);
        }
        loss
    }
    pub fn generate(
        &self,
        prompt: &str,
        max_tokens: usize,
        seed: u64,
        cancel: &AtomicBool,
    ) -> Result<String> {
        checkpoint(cancel)?;
        ensure!(
            prompt.len() <= 65536 && (1..=4096).contains(&max_tokens),
            "invalid generation bounds"
        );
        let mut sampler = sampler::Sampler::new(seed);
        let mut context = self.initial();
        for token in tokenize(prompt) {
            advance(&mut context, &token);
        }
        let mut response = String::new();
        for _ in 0..max_tokens {
            checkpoint(cancel)?;
            let range = self.range(&context);
            if range.is_empty() {
                break;
            }
            let lo = self.cumulative[range.start];
            let threshold = lo + sampler.below(self.cumulative[range.end] - lo);
            let index = self.cumulative.partition_point(|&n| n <= threshold) - 1;
            let token = &self.envelope.payload.transitions[index].next;
            if token == EOS {
                break;
            }
            ensure!(
                response.len() + token.len() < 65536,
                "generation exceeds output budget"
            );
            if !response.is_empty()
                && !(token.chars().count() == 1 && ".,!?;:%)]}".contains(token))
                && !response.ends_with(['(', '[', '{', '"'])
            {
                response.push(' ');
            }
            response.push_str(token);
            advance(&mut context, token);
        }
        Ok(response)
    }
    pub fn evaluate(&self, dataset: &Path, cancel: &AtomicBool) -> Result<Evaluation> {
        let data = storage::read(dataset, MAX_FILE)?;
        self.evaluate_data(&data, cancel)
    }
    fn evaluate_data(&self, data: &[u8], cancel: &AtomicBool) -> Result<Evaluation> {
        let p = &self.envelope.payload;
        ensure!(
            digest(data) == p.dataset_sha256,
            "dataset differs from the training checkpoint"
        );
        let mut loss = 0.0;
        let mut validation_tokens = 0;
        let (train_examples, validation_examples) = examples(data, cancel, |split, tokens| {
            if split == Split::Validation {
                loss += self.validation_loss(tokens);
                validation_tokens += tokens.len() + 1;
            }
            Ok(())
        })?;
        Ok(Evaluation {
            dataset_sha256: p.dataset_sha256.clone(),
            model_version: p.model_version.clone(),
            checkpoint_sha256: self.envelope.checkpoint_sha256.clone(),
            train_examples,
            validation_examples,
            validation_tokens,
            validation_perplexity: (loss / validation_tokens as f64).exp(),
            vocabulary_tokens: p.vocabulary.len(),
            transitions: p.transitions.len(),
        })
    }
}

fn advance(context: &mut [String], token: &str) {
    if !context.is_empty() {
        context.rotate_left(1);
        context.last_mut().unwrap().clear();
        context.last_mut().unwrap().push_str(token);
    }
}

fn examples(
    data: &[u8],
    cancel: &AtomicBool,
    mut visit: impl FnMut(Split, &[String]) -> Result<()>,
) -> Result<(usize, usize)> {
    let mut splits = HashMap::new();
    let (mut train, mut validation) = (0, 0);
    for (number, line) in data.split_inclusive(|b| *b == b'\n').enumerate() {
        checkpoint(cancel)?;
        ensure!(
            number < MAX_EXAMPLES && line.len() <= 65536,
            "example count or line limit exceeded"
        );
        let row: Example = serde_json::from_slice(line)
            .with_context(|| format!("invalid dataset row {}", number + 1))?;
        ensure!(row.text.chars().count() <= 32768, "oversized example");
        let tokens = tokenize(&row.text);
        ensure!(!tokens.is_empty(), "empty training example");
        let signature: [u8; 32] = Sha256::digest(tokens.join(" ").as_bytes()).into();
        ensure!(
            splits
                .insert(signature, row.split)
                .is_none_or(|s| s == row.split),
            "duplicate across train and validation splits"
        );
        match row.split {
            Split::Train => train += 1,
            Split::Validation => validation += 1,
        }
        visit(row.split, &tokens)?;
    }
    ensure!(
        train > 0 && validation > 0,
        "both train and validation examples required"
    );
    Ok((train, validation))
}

pub fn train(
    source: &Source,
    dataset: &Path,
    output: &Path,
    order: usize,
    purpose: Purpose,
    cancel: &AtomicBool,
) -> Result<serde_json::Value> {
    checkpoint(cancel)?;
    ensure!((1..=5).contains(&order), "order must be 1 through 5");
    let data = storage::read(dataset, MAX_FILE)?;
    source.validate(&data)?;
    let mut transitions = BTreeMap::new();
    let mut vocabulary = BTreeSet::new();
    let mut estimate = data.len() * 2;
    examples(&data, cancel, |split, tokens| {
        if split == Split::Train {
            let mut context = vec![BOS.to_string(); order - 1];
            for word in tokens.iter().map(String::as_str).chain([EOS]) {
                if word != EOS && vocabulary.insert(word.to_string()) {
                    estimate += 128 + word.len();
                }
                let count = transitions
                    .entry((context.clone(), word.to_string()))
                    .or_insert(0u32);
                if *count == 0 {
                    estimate += 512 + word.len() + context.iter().map(String::len).sum::<usize>();
                }
                *count += 1;
                ensure!(
                    transitions.len() <= MAX_TRANSITIONS && estimate <= MAX_ESTIMATE,
                    "training resource limit reached"
                );
                advance(&mut context, word);
            }
        }
        Ok(())
    })?;
    let mut payload = Payload {
        dataset_sha256: source.sha256.clone(),
        model_type: TYPE.to_owned(),
        model_version: String::new(),
        order,
        schema: 1,
        transitions: transitions
            .into_iter()
            .map(|((context, next), count)| Row {
                context,
                count,
                next,
            })
            .collect(),
        vocabulary: vocabulary.into_iter().collect(),
    };
    payload.model_version = version(&payload)?;
    let hash = digest(&serde_json::to_vec(&payload)?);
    let model = Model::checked(Envelope {
        checkpoint_sha256: hash,
        payload,
    })?;
    let evaluation = model.evaluate_data(&data, cancel)?;
    let bytes = serde_json::to_vec(&model.envelope)?;
    ensure!(bytes.len() <= MAX_FILE, "checkpoint budget exceeded");
    storage::publish(output, &bytes, cancel)?;
    Ok(
        serde_json::json!({"purpose":purpose,"source":source,"model_type":TYPE,"training_mode":"from_scratch_small_statistical_model",
        "evaluation":evaluation,"order":order,"file_sha256":digest(&bytes),"promoted":false}),
    )
}
