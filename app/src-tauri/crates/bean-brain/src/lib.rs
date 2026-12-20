//! Local knowledge registry. Only the embedded reviewed seed or an explicitly
//! pinned source may enter retrieval. Draft records remain available for review.
use anyhow::{bail, ensure, Result};
use rusqlite::{params, Connection, OptionalExtension, Transaction};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::Path;
pub mod ngram;
mod retrieval;
pub mod training;
pub use retrieval::{Hit, Mode};

const BUNDLED: &[(&str, &str)] = include!(concat!(env!("OUT_DIR"), "/sources.rs"));
const SEED: &str = "knowledge_seed_v1.jsonl";
const OWNERS: [&str; 7] = [
    "shared", "riishe", "giftz", "laxii", "jazmii", "niiki", "ganzii",
];
fn owner(input: &str) -> Result<String> {
    let id = input.to_ascii_lowercase();
    let id = if id == "gangzii" { "ganzii".into() } else { id };
    ensure!(OWNERS.contains(&id.as_str()), "unknown specialist");
    Ok(id)
}
pub fn digest(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Purpose {
    LifeformCreation,
    AutonomousUserWork,
    SharedCapability,
}
impl Purpose {
    pub fn label(self) -> &'static str {
        match self {
            Self::LifeformCreation => "lifeform_creation",
            Self::AutonomousUserWork => "autonomous_user_work",
            Self::SharedCapability => "shared_capability",
        }
    }
}
#[derive(Deserialize)]
struct Record {
    record_id: String,
    title: String,
    content: String,
    domain: String,
    source_title: String,
    source_class: String,
    publisher: String,
    license_id: String,
    status: String,
    sensitivity: String,
    license_reviewed: bool,
    language: String,
    kind: String,
    allowed_specialists: Vec<String>,
    #[serde(default)]
    canonical_url: String,
    #[serde(default)]
    retrieved_at: String,
    #[serde(default)]
    reviewed_by: String,
    purpose: Option<Purpose>,
}
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Source {
    pub dataset: String,
    pub version: String,
    pub host: String,
    pub license: String,
    pub reviewer: String,
    pub sha256: String,
}
impl Source {
    fn validate(&self, bytes: &[u8]) -> Result<()> {
        ensure!(
            bytes.len() <= 16 * 1024 * 1024 && digest(bytes) == self.sha256,
            "invalid source digest or size"
        );
        ensure!(
            matches!(
                self.license.as_str(),
                "CC0-1.0" | "CC-BY-4.0" | "MIT" | "Apache-2.0"
            ),
            "unapproved license"
        );
        for item in [&self.dataset, &self.version, &self.host, &self.reviewer] {
            ensure!(
                !item.trim().is_empty() && item.len() <= 200,
                "missing source information"
            );
        }
        Ok(())
    }
}
pub struct Brain {
    db: Connection,
}
impl Brain {
    pub fn open(path: &Path) -> Result<Self> {
        if let Ok(md) = path.symlink_metadata() {
            ensure!(
                md.is_file() && !md.is_symlink(),
                "unsafe knowledge database"
            );
        }
        Self::from_connection(Connection::open_with_flags(
            path,
            rusqlite::OpenFlags::default() | rusqlite::OpenFlags::SQLITE_OPEN_NOFOLLOW,
        )?)
    }
    pub fn in_memory() -> Result<Self> {
        Self::from_connection(Connection::open_in_memory()?)
    }
    fn from_connection(mut db: Connection) -> Result<Self> {
        db.busy_timeout(std::time::Duration::from_secs(3))?;
        let version: u32 = db.query_row("PRAGMA user_version", [], |r| r.get(0))?;
        ensure!(version <= 1, "newer knowledge schema");
        db.execute_batch("PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF;")?;
        let tx = db.transaction()?;
        tx.execute_batch("CREATE TABLE IF NOT EXISTS sources(
            hash TEXT PRIMARY KEY, dataset TEXT, version TEXT, acquired TEXT, manifest TEXT);
        CREATE TABLE IF NOT EXISTS records(
            id TEXT PRIMARY KEY, source TEXT REFERENCES sources(hash), row_hash TEXT UNIQUE,
            body_hash TEXT, owner TEXT, purpose TEXT, searchable INTEGER, quality REAL,
            title TEXT, body TEXT, vector BLOB, raw TEXT);
        CREATE INDEX IF NOT EXISTS body_idx ON records(body_hash);
        CREATE VIRTUAL TABLE IF NOT EXISTS keywords USING fts5(id UNINDEXED,title,body);
        CREATE TABLE IF NOT EXISTS checkpoints(
            id TEXT PRIMARY KEY, task TEXT, manifest TEXT, weights TEXT, accuracy REAL, created TEXT);
        CREATE TABLE IF NOT EXISTS releases(
            seq INTEGER PRIMARY KEY, task TEXT, id TEXT REFERENCES checkpoints(id), previous TEXT, changed TEXT);
        PRAGMA user_version=1;")?;
        for &(name, data) in BUNDLED {
            ingest(&tx, name, data, None)?;
        }
        tx.commit()?;
        Ok(Self { db })
    }
    /// The registry is supplied separately by the operator, never by a retrieved
    /// document or model. The digest covers every byte of the approved batch.
    pub fn import(&mut self, source: &Source, bytes: &[u8]) -> Result<usize> {
        source.validate(bytes)?;
        let tx = self.db.transaction()?;
        let n = ingest(
            &tx,
            &source.dataset,
            std::str::from_utf8(bytes)?,
            Some(source),
        )?;
        tx.commit()?;
        Ok(n)
    }
    pub fn counts(&self) -> Result<(u64, u64)> {
        Ok(self.db.query_row(
            "SELECT COUNT(*),COALESCE(SUM(searchable),0) FROM records",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?)
    }
    pub fn original(&self, id: &str) -> Result<Option<String>> {
        let record = self
            .db
            .query_row("SELECT row_hash,raw FROM records WHERE id=?", [id], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
            })
            .optional()?;
        if let Some((hash, row)) = record {
            ensure!(
                digest(row.as_bytes()) == hash,
                "record integrity check failed"
            );
            Ok(Some(row))
        } else {
            Ok(None)
        }
    }
}
fn ingest(tx: &Transaction<'_>, name: &str, data: &str, source: Option<&Source>) -> Result<usize> {
    let hash = digest(data.as_bytes());
    if tx
        .prepare("SELECT 1 FROM sources WHERE hash=?")?
        .exists([&hash])?
    {
        return Ok(0);
    }
    let seed = source.is_none() && name == SEED;
    let version = source.map_or("v1", |s| &s.version);
    let now =
        time::OffsetDateTime::now_utc().format(&time::format_description::well_known::Rfc3339)?;
    tx.execute(
        "INSERT INTO sources VALUES(?,?,?,?,?)",
        params![hash, name, version, now, serde_json::to_string(&source)?],
    )?;
    let mut count = 0;
    for row in data.lines() {
        count += 1;
        ensure!(
            count <= 400 && row.len() <= 65536,
            "contribution exceeds limits"
        );
        let r: Record = serde_json::from_str(row)?;
        let domain = owner(&r.domain)?;
        for value in [
            &r.record_id,
            &r.title,
            &r.content,
            &r.language,
            &r.kind,
            &r.publisher,
            &r.source_title,
            &r.license_id,
            &r.source_class,
        ] {
            ensure!(
                !value.trim().is_empty() && !value.contains('\0'),
                "invalid field in {}",
                r.record_id
            );
        }
        ensure!(
            r.sensitivity == "public" && r.content.len() <= 16000 && r.record_id.len() <= 200,
            "ineligible record"
        );
        ensure!(
            r.allowed_specialists.is_empty()
                || r.allowed_specialists
                    .iter()
                    .all(|s| owner(s).ok().as_ref() == Some(&domain)),
            "specialist access conflict"
        );
        let approved =
            r.status == "verified" && r.license_reviewed && !r.reviewed_by.trim().is_empty();
        let searchable = if let Some(s) = source {
            let url = url::Url::parse(&r.canonical_url)?;
            ensure!(
                approved
                    && r.reviewed_by == s.reviewer
                    && r.license_id == s.license
                    && r.purpose.is_some(),
                "unreviewed record"
            );
            ensure!(
                url.scheme() == "https"
                    && url.host_str() == Some(s.host.as_str())
                    && url.username().is_empty()
                    && url.password().is_none()
                    && url.port().is_none(),
                "source mismatch"
            );
            time::OffsetDateTime::parse(
                &r.retrieved_at,
                &time::format_description::well_known::Rfc3339,
            )?;
            true
        } else if seed {
            ensure!(
                approved
                    && r.source_class == "internal"
                    && r.license_id == "BEAN-LYF-OWNER-AUTHORED",
                "unexpected seed provenance"
            );
            true
        } else {
            ensure!(
                r.status == "draft" && !r.license_reviewed,
                "review new bundled source before admission"
            );
            false
        };
        let purpose = r.purpose.unwrap_or(Purpose::SharedCapability).label();
        let words = retrieval::tokens(&r.content);
        let distinct = words.iter().collect::<std::collections::HashSet<_>>().len();
        ensure!(distinct >= 6, "low content diversity in {}", r.record_id);
        let quality = (distinct as f64 / words.len() as f64) * (words.len() as f64 / 30.).min(1.);
        let body_hash = digest(words.join(" ").as_bytes());
        let vector = retrieval::embed(&r.content);
        if source.is_some() {
            ensure!(
                !tx.prepare("SELECT 1 FROM records WHERE body_hash=?")?
                    .exists([&body_hash])?,
                "duplicate content"
            );
            let mut query = tx.prepare("SELECT vector FROM records")?;
            for existing in query.query_map([], |row| row.get::<_, Vec<u8>>(0))? {
                ensure!(
                    retrieval::cosine(&vector, &existing?) < 0.955,
                    "near duplicate requires review"
                );
            }
        }
        let row_hash = digest(row.as_bytes());
        if let Some(old) = tx
            .query_row(
                "SELECT row_hash FROM records WHERE id=?",
                [&r.record_id],
                |x| x.get::<_, String>(0),
            )
            .optional()?
        {
            if source.is_none() && old == row_hash {
                continue;
            }
            bail!("immutable record conflict for {}", r.record_id);
        }
        tx.execute(
            "INSERT INTO records VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
            params![
                r.record_id,
                hash,
                row_hash,
                body_hash,
                domain,
                purpose,
                searchable,
                quality,
                r.title,
                r.content,
                vector,
                row
            ],
        )?;
        if searchable {
            tx.execute(
                "INSERT INTO keywords VALUES(?,?,?)",
                params![r.record_id, r.title, r.content],
            )?;
        }
    }
    ensure!(count > 0, "empty contribution");
    Ok(count)
}
