//! CPU baseline for specialist routing. Each candidate is immutable and
//! evaluated on records excluded from fitting. No change to generative weights.
use super::*;
use crate::retrieval::tokens;
use std::{
    collections::{BTreeMap, BTreeSet},
    sync::atomic::{AtomicBool, Ordering},
};
const ROUTER: &str = "multinomial-naive-bayes-v1";
const TOKENIZER: &str = "lowercase-whitespace-ascii-punctuation-v1";

// Existing checkpoints store the normalized text hash alongside each record ID.
// Keep these assignments fixed even if a new ID sorts before the original rows.
#[derive(Deserialize)]
struct Manifest {
    #[serde(rename = "type")]
    kind: String,
    tokenizer: String,
    purpose: Purpose,
    train: Vec<(String, String)>,
    held_out: Vec<(String, String)>,
    accuracy: f64,
    // Original v1 checkpoints pinned only IDs and normalized text.
    provenance_sha256: Option<String>,
}
#[derive(Debug, Serialize)]
pub struct Update {
    pub parent: String,
    pub parent_accuracy: f64,
    pub added: usize,
}

struct Example {
    id: String,
    hash: String,
    row_hash: String,
    source: String,
    text: String,
    words: Vec<String>,
}
impl Example {
    fn read(row: &rusqlite::Row<'_>, specialist: &str) -> Result<Self> {
        let id: String = row.get(0)?;
        let hash: String = row.get(1)?;
        let row_hash: String = row.get(2)?;
        let raw: String = row.get(3)?;
        let source: String = row.get(5)?;
        ensure!(
            digest(raw.as_bytes()) == row_hash
                && source.len() == 64
                && source.bytes().all(|b| b.is_ascii_hexdigit()),
            "training row integrity failure"
        );
        let record: Record = serde_json::from_str(&raw)?;
        let words = tokens(&record.content);
        ensure!(
            record.record_id == id
                && record.status == "verified"
                && record.license_reviewed
                && !record.reviewed_by.trim().is_empty()
                && record.sensitivity == "public"
                && owner(&record.domain)? == specialist
                && record.purpose.unwrap_or(Purpose::SharedCapability).label()
                    == row.get::<_, String>(4)?
                && digest(words.join(" ").as_bytes()) == hash,
            "mismatched or unreviewed training record"
        );
        Ok(Self {
            id,
            hash,
            row_hash,
            source,
            text: record.content,
            words,
        })
    }

    fn pin(&self, digest: &mut Sha256) {
        // Each pair has fixed length and rows arrive in specialist / ID order.
        digest.update(&self.row_hash);
        digest.update(&self.source);
    }
}

enum Assignment {
    Validate,
    Retain,
    Fit,
}
#[derive(Default, Serialize, Deserialize)]
struct Class {
    total: u64,
    counts: BTreeMap<String, u64>,
}
#[derive(Default, Serialize, Deserialize)]
struct Weights {
    vocabulary: BTreeSet<String>,
    classes: BTreeMap<String, Class>,
}
impl Weights {
    fn observe(&mut self, specialist: &str, words: Vec<String>) {
        let class = self.classes.entry(specialist.to_string()).or_default();
        for t in words {
            self.vocabulary.insert(t.clone());
            *class.counts.entry(t).or_default() += 1;
            class.total += 1;
        }
    }
    fn predict(&self, text: &str) -> Result<String> {
        let words = tokens(text);
        self.classes
            .iter()
            .map(|(name, class)| {
                let score = words
                    .iter()
                    .filter(|t| self.vocabulary.contains(*t))
                    .map(|w| {
                        let count = class.counts.get(w).copied().unwrap_or(0);
                        ((count + 1) as f64 / (class.total + self.vocabulary.len() as u64) as f64)
                            .ln()
                    })
                    .sum::<f64>();
                (name, score)
            })
            .max_by(|a, b| a.1.total_cmp(&b.1))
            .map(|(name, _)| name.clone())
            .ok_or_else(|| anyhow::anyhow!("no classes"))
    }
}
#[derive(Debug, Serialize)]
pub struct Evaluation {
    pub id: String,
    pub train: usize,
    pub held_out: usize,
    pub accuracy: f64,
    pub purpose: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub update: Option<Update>,
}
fn fingerprint(task: &str, manifest: &str, weights: &str) -> String {
    digest(format!("{task}\n{manifest}\n{weights}").as_bytes())
}
impl Brain {
    pub fn train_router(&mut self, purpose: Purpose, cancel: &AtomicBool) -> Result<Evaluation> {
        self.fit_router(purpose, None, cancel)
    }
    /// Continue a purpose-specific supervised classifier. Only new, eligible
    /// specialist records change token counts. The parent stays immutable.
    pub fn tune_router(
        &mut self,
        purpose: Purpose,
        parent: &str,
        cancel: &AtomicBool,
    ) -> Result<Evaluation> {
        self.fit_router(purpose, Some(parent), cancel)
    }
    fn fit_router(
        &mut self,
        purpose: Purpose,
        parent: Option<&str>,
        cancel: &AtomicBool,
    ) -> Result<Evaluation> {
        ensure!(!cancel.load(Ordering::Acquire), "training cancelled");
        let tx = self.db.transaction()?;
        let task = purpose.label();
        let mut weights = Weights::default();
        let mut previous = BTreeMap::new();
        let mut expected_provenance = None;
        let mut previous_provenance = Sha256::new();
        let mut provenance = Sha256::new();
        let mut update = None;
        if let Some(id) = parent {
            let (base, manifest) = Self::checked(&tx, purpose, id)?;
            weights = base;
            expected_provenance = manifest.provenance_sha256;
            for (rows, held_out) in [(manifest.train, false), (manifest.held_out, true)] {
                ensure!(!rows.is_empty(), "empty parent split");
                for (key, hash) in rows {
                    ensure!(
                        previous.insert(key, (hash, held_out)).is_none(),
                        "duplicate parent record"
                    );
                }
            }
            update = Some(Update {
                parent: id.to_owned(),
                parent_accuracy: manifest.accuracy,
                added: 0,
            });
        }
        let mut additions = Vec::new();
        let mut evaluation = Vec::new();
        let mut training = Vec::new();
        let mut seen = BTreeSet::new();
        for specialist in &OWNERS[1..] {
            let mut q = tx.prepare(
                "SELECT r.id,r.body_hash,r.row_hash,r.raw,r.purpose,r.source
                 FROM records r JOIN sources s ON r.source=s.hash
                 WHERE r.searchable=1 AND r.owner=? AND r.purpose IN (?, 'shared_capability')
                 ORDER BY r.id LIMIT 1001",
            )?;
            let mut rows = q.query(params![specialist, task])?;
            let mut count = 0;
            while let Some(row) = rows.next()? {
                ensure!(!cancel.load(Ordering::Acquire), "training cancelled");
                let example = Example::read(row, specialist)?;
                ensure!(
                    seen.insert(example.hash.clone()),
                    "duplicate training content"
                );
                example.pin(&mut provenance);
                let assignment = if let Some((expected, held_out)) = previous.remove(&example.id) {
                    ensure!(expected == example.hash, "parent record changed");
                    example.pin(&mut previous_provenance);
                    if held_out {
                        Assignment::Validate
                    } else {
                        Assignment::Retain
                    }
                } else if let Some(delta) = update.as_mut() {
                    additions.push(serde_json::json!({
                        "id":example.id, "label":specialist, "row_sha256":example.row_hash,
                        "source_sha256":example.source
                    }));
                    delta.added += 1;
                    Assignment::Fit
                } else if count % 5 == 0 {
                    Assignment::Validate
                } else {
                    Assignment::Fit
                };
                match assignment {
                    Assignment::Validate => {
                        evaluation.push((example.id, example.hash, specialist, example.text))
                    }
                    Assignment::Retain => training.push((example.id, example.hash)),
                    Assignment::Fit => {
                        weights.observe(specialist, example.words);
                        training.push((example.id, example.hash));
                    }
                }
                count += 1;
                ensure!(
                    count <= 1000 && weights.vocabulary.len() <= 100000,
                    "training budget exceeded"
                );
            }
            ensure!(count >= 2, "not enough reviewed examples");
        }
        ensure!(
            previous.is_empty(),
            "parent records missing or no longer eligible"
        );
        if let Some(expected) = expected_provenance {
            ensure!(
                format!("{:x}", previous_provenance.finalize()) == expected,
                "parent provenance changed"
            );
        }
        ensure!(
            parent.is_none() || !additions.is_empty(),
            "no new reviewed examples for this purpose"
        );
        let mut correct = 0;
        for (_, _, label, text) in &evaluation {
            ensure!(!cancel.load(Ordering::Acquire), "training cancelled");
            if weights.predict(text)? == **label {
                correct += 1;
            }
        }
        let accuracy = correct as f64 / evaluation.len() as f64;
        let mut manifest = serde_json::json!({
            "type": ROUTER, "tokenizer": TOKENIZER, "purpose": task,
            "train":training, "held_out":evaluation.iter().map(|(id,h,_,_)|(id,h)).collect::<Vec<_>>(),
            "accuracy":accuracy
        });
        if let Some(delta) = &update {
            manifest["provenance_sha256"] = format!("{:x}", provenance.finalize()).into();
            manifest["update"] = serde_json::to_value(delta)?;
            manifest["additions"] = additions.into();
        }
        let manifest = manifest.to_string();
        let values = serde_json::to_string(&weights)?;
        let id = fingerprint(task, &manifest, &values);
        ensure!(!cancel.load(Ordering::Acquire), "training cancelled");
        tx.execute(
            "INSERT OR IGNORE INTO checkpoints VALUES(?,?,?,?,?,datetime('now'))",
            params![id, task, manifest, values, accuracy],
        )?;
        tx.commit()?;
        Ok(Evaluation {
            id,
            accuracy,
            train: training.len(),
            held_out: evaluation.len(),
            purpose: task.into(),
            update,
        })
    }
    pub fn active(&self, purpose: Purpose) -> Result<Option<String>> {
        Ok(self
            .db
            .query_row(
                "SELECT id FROM releases WHERE task=? ORDER BY seq DESC LIMIT 1",
                [purpose.label()],
                |r| r.get(0),
            )
            .optional()?
            .flatten())
    }
    fn checked(db: &Connection, purpose: Purpose, id: &str) -> Result<(Weights, Manifest)> {
        let task = purpose.label();
        let (manifest, weights): (String, String) = db.query_row(
            "SELECT manifest,weights FROM checkpoints WHERE id=? AND task=?",
            params![id, task],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        ensure!(
            fingerprint(task, &manifest, &weights) == id,
            "checkpoint digest mismatch"
        );
        let manifest: Manifest = serde_json::from_str(&manifest)?;
        ensure!(
            manifest.kind == ROUTER
                && manifest.tokenizer == TOKENIZER
                && manifest.purpose == purpose
                && (0.0..=1.0).contains(&manifest.accuracy),
            "incompatible router checkpoint"
        );
        Ok((serde_json::from_str(&weights)?, manifest))
    }
    pub fn promote(&mut self, purpose: Purpose, id: &str, min_accuracy: f64) -> Result<()> {
        let (_, candidate) = Self::checked(&self.db, purpose, id)?;
        let accuracy = candidate.accuracy;
        let active = self.active(purpose)?;
        ensure!(
            (0.0..=1.0).contains(&min_accuracy) && accuracy >= min_accuracy,
            "candidate failed evaluation"
        );
        if let Some(ref previous) = active {
            let (_, current) = Self::checked(&self.db, purpose, previous)?;
            ensure!(
                candidate.held_out == current.held_out,
                "incomparable validation sets"
            );
            ensure!(
                id != previous && accuracy >= current.accuracy,
                "duplicate or regression"
            );
        }
        ensure!(self.db.execute("INSERT INTO releases(task,id,previous,changed) SELECT ?1,?2,?3,datetime('now') WHERE (SELECT id FROM releases WHERE task=?1 ORDER BY seq DESC LIMIT 1) IS ?3",params![purpose.label(),id,active])?==1,"concurrent release");
        Ok(())
    }
    pub fn rollback(&mut self, purpose: Purpose, expected: &str) -> Result<()> {
        let tx = self.db.transaction()?;
        ensure!(tx.execute("INSERT INTO releases(task,id,previous,changed)
     SELECT task,previous,id,datetime('now') FROM releases WHERE seq=(SELECT max(seq) FROM releases WHERE task=?1) AND id=?2",params![purpose.label(),expected])?==1,"stale rollback");
        tx.commit()?;
        Ok(())
    }
    pub fn suggest(&self, purpose: Purpose, prompt: &str) -> Result<Option<String>> {
        self.active(purpose)?
            .map(|id| Self::checked(&self.db, purpose, &id)?.0.predict(prompt))
            .transpose()
    }
}
