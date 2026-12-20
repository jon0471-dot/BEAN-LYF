use super::*;
use std::collections::HashMap;

#[derive(Debug, Serialize)]
pub struct Hit {
    pub id: String,
    pub title: String,
    pub content: String,
    pub source: String,
    pub license: String,
    pub score: f64,
}
#[derive(Clone, Copy, PartialEq)]
pub enum Mode {
    Keyword,
    Vector,
    Hybrid,
}

pub(crate) fn tokens(s: &str) -> Vec<String> {
    s.to_lowercase()
        .split(|c: char| c.is_whitespace() || c.is_ascii_punctuation())
        .filter(|w| !w.is_empty())
        .map(String::from)
        .collect()
}
// Deterministic character trigram feature hashing. Useful for spelling variants.
// No downloaded embeddings or claims of semantic equivalence.
pub(super) fn embed(s: &str) -> Vec<u8> {
    let mut v = vec![0u8; 1024];
    for word in tokens(s) {
        let chars: Vec<_> = format!("^{word}$").chars().collect();
        for tri in chars.windows(3) {
            let i = tri
                .iter()
                .fold(0u32, |h, &c| h.wrapping_mul(16777619) ^ (c as u32))
                as usize
                % v.len();
            v[i] = v[i].saturating_add(1);
        }
    }
    v
}
pub(super) fn cosine(a: &[u8], b: &[u8]) -> f64 {
    let (mut x, mut y, mut xy) = (0., 0., 0.);
    for (&i, &j) in a.iter().zip(b) {
        let (i, j) = (i as f64, j as f64);
        x += i * i;
        y += j * j;
        xy += i * j;
    }
    xy / (x * y).sqrt().max(1.)
}
impl Brain {
    pub fn search(
        &self,
        query: &str,
        specialist: &str,
        mode: Mode,
        limit: usize,
    ) -> Result<Vec<Hit>> {
        let domain = owner(specialist)?;
        ensure!(
            query.len() <= 2048 && (1..=20).contains(&limit),
            "invalid search limits"
        );
        let terms = tokens(query);
        ensure!(!terms.is_empty(), "empty search");
        let expression = terms
            .iter()
            .take(32)
            .map(|w| format!("\"{w}\""))
            .collect::<Vec<_>>()
            .join(" OR ");
        let mut ranks: HashMap<String, f64> = HashMap::new();
        if mode != Mode::Vector {
            let mut q=self.db.prepare("SELECT k.id FROM keywords k JOIN records r ON r.id=k.id
        WHERE keywords MATCH ? AND r.searchable=1 AND r.owner IN ('shared',?) ORDER BY bm25(keywords,0,3,1) LIMIT 200")?;
            for (n, id) in q
                .query_map(params![expression, domain], |r| r.get(0))?
                .enumerate()
            {
                ranks.insert(id?, 1. / (1. + n as f64 * 0.04));
            }
        }
        let v = embed(query);
        let mut q=self.db.prepare("SELECT id, vector, raw, row_hash FROM records WHERE searchable=1 AND owner IN ('shared',?)")?;
        let mut rows = q.query([domain])?;
        let mut hits = Vec::new();
        while let Some(row) = rows.next()? {
            let id: String = row.get(0)?;
            let rank = *ranks.get(&id).unwrap_or(&0.);
            let similarity = cosine(&v, &row.get::<_, Vec<u8>>(1)?);
            let score = match mode {
                Mode::Keyword => rank,
                Mode::Vector => similarity,
                Mode::Hybrid => rank * 0.65 + similarity * 0.35,
            };
            if score <= 0. || (rank == 0. && similarity < 0.24) {
                continue;
            }
            let raw: String = row.get(2)?;
            ensure!(
                digest(raw.as_bytes()) == row.get::<_, String>(3)?,
                "record integrity failure"
            );
            let record: Record = serde_json::from_str(&raw)?;
            hits.push(Hit {
                id,
                title: record.title,
                content: record.content,
                source: if record.canonical_url.is_empty() {
                    record.source_title
                } else {
                    record.canonical_url
                },
                license: record.license_id,
                score,
            });
            if hits.len() > limit * 2 {
                hits.sort_by(|a, b| b.score.total_cmp(&a.score));
                hits.truncate(limit);
            }
        }
        hits.sort_by(|a, b| b.score.total_cmp(&a.score).then_with(|| a.id.cmp(&b.id)));
        hits.truncate(limit);
        Ok(hits)
    }
}
