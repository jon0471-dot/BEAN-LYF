//! CPU baseline for specialist routing. Each candidate is immutable and
//! evaluated on records excluded from fitting. No change to generative weights.
use super::*;
use crate::retrieval::tokens;
use std::{
    collections::{BTreeMap, BTreeSet},
    sync::atomic::{AtomicBool, Ordering},
};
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
}
fn fingerprint(task: &str, manifest: &str, weights: &str) -> String {
    digest(format!("{task}\n{manifest}\n{weights}").as_bytes())
}
impl Brain {
    pub fn train_router(&mut self, purpose: Purpose, cancel: &AtomicBool) -> Result<Evaluation> {
        let task = purpose.label();
        let mut weights = Weights::default();
        let mut evaluation = Vec::new();
        let mut training = Vec::new();
        let mut seen = BTreeSet::new();
        for specialist in &OWNERS[1..] {
            let mut q=self.db.prepare("SELECT id,body_hash,row_hash,raw FROM records WHERE searchable=1 AND owner=? AND purpose IN (?, 'shared_capability') ORDER BY id LIMIT 1001")?;
            let mut rows = q.query(params![specialist, task])?;
            let mut count = 0;
            while let Some(row) = rows.next()? {
                ensure!(!cancel.load(Ordering::Acquire), "training cancelled");
                let (id, hash, original, raw): (String, String, String, String) =
                    (row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?);
                ensure!(
                    digest(raw.as_bytes()) == original && seen.insert(hash.clone()),
                    "leakage or integrity failure"
                );
                let record: Record = serde_json::from_str(&raw)?;
                let text = record.content;
                ensure!(owner(&record.domain)? == *specialist, "invalid label");
                if count % 5 == 0 {
                    evaluation.push((id, hash, specialist, text));
                } else {
                    let class = weights.classes.entry(specialist.to_string()).or_default();
                    for t in tokens(&text) {
                        weights.vocabulary.insert(t.clone());
                        *class.counts.entry(t).or_default() += 1;
                        class.total += 1;
                    }
                    training.push((id, hash));
                }
                count += 1;
                ensure!(
                    count <= 1000 && weights.vocabulary.len() <= 100000,
                    "training budget exceeded"
                );
            }
            ensure!(count >= 2, "not enough reviewed examples");
        }
        let mut correct = 0;
        for (_, _, label, text) in &evaluation {
            if weights.predict(text)? == **label {
                correct += 1;
            }
        }
        let accuracy = correct as f64 / evaluation.len() as f64;
        let manifest=serde_json::json!({"type":"multinomial-naive-bayes-v1","tokenizer":"lowercase-whitespace-ascii-punctuation-v1","purpose":task,
        "train":training,"held_out":evaluation.iter().map(|(id,h,_,_)|(id,h)).collect::<Vec<_>>(),"accuracy":accuracy}).to_string();
        let values = serde_json::to_string(&weights)?;
        let id = fingerprint(task, &manifest, &values);
        ensure!(!cancel.load(Ordering::Acquire), "training cancelled");
        self.db.execute(
            "INSERT OR IGNORE INTO checkpoints VALUES(?,?,?,?,?,datetime('now'))",
            params![id, task, manifest, values, accuracy],
        )?;
        Ok(Evaluation {
            id,
            accuracy,
            train: training.len(),
            held_out: evaluation.len(),
            purpose: task.into(),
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
    fn checked(&self, purpose: Purpose, id: &str) -> Result<(Weights, f64)> {
        let task = purpose.label();
        let (manifest, weights): (String, String) = self.db.query_row(
            "SELECT manifest,weights FROM checkpoints WHERE id=? AND task=?",
            params![id, task],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        ensure!(
            fingerprint(task, &manifest, &weights) == id,
            "checkpoint digest mismatch"
        );
        let v: serde_json::Value = serde_json::from_str(&manifest)?;
        Ok((
            serde_json::from_str(&weights)?,
            v["accuracy"]
                .as_f64()
                .ok_or_else(|| anyhow::anyhow!("missing score"))?,
        ))
    }
    pub fn promote(&mut self, purpose: Purpose, id: &str, min_accuracy: f64) -> Result<()> {
        let (_, accuracy) = self.checked(purpose, id)?;
        let active = self.active(purpose)?;
        ensure!(
            (0.0..=1.0).contains(&min_accuracy) && accuracy >= min_accuracy,
            "candidate failed evaluation"
        );
        if let Some(ref previous) = active {
            ensure!(
                id != previous && accuracy >= self.checked(purpose, previous)?.1,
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
            .map(|id| self.checked(purpose, &id)?.0.predict(prompt))
            .transpose()
    }
}
