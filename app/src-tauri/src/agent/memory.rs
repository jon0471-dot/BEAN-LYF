//! Same column contract and location as the historical Python MemoryStore.
//! Only opt-in completed turns can reach this connection.
use super::*;
use rusqlite::{params, Connection};
use std::collections::VecDeque;

pub(super) struct Memory {
    db: Connection,
    sessions: HashMap<String, (bool, VecDeque<Value>)>,
}
impl Memory {
    pub(super) fn open(path: &Path) -> anyhow::Result<Self> {
        let mut db = Connection::open_with_flags(
            path,
            rusqlite::OpenFlags::default() | rusqlite::OpenFlags::SQLITE_OPEN_NOFOLLOW,
        )?;
        db.busy_timeout(std::time::Duration::from_secs(2))?;
        let tx = db.transaction()?;
        tx.execute_batch("PRAGMA trusted_schema=OFF;
        CREATE TABLE IF NOT EXISTS conversation_messages(
        message_id TEXT PRIMARY KEY,conversation_id TEXT NOT NULL,role TEXT NOT NULL,content TEXT NOT NULL,created_unix REAL NOT NULL);
        CREATE INDEX IF NOT EXISTS conversations_lookup ON conversation_messages(conversation_id,created_unix);
        CREATE TABLE IF NOT EXISTS native_jobs_v1(id TEXT PRIMARY KEY,specialist TEXT,started TEXT,outcome TEXT,elapsed_ms INTEGER);
        UPDATE native_jobs_v1 SET outcome='interrupted' WHERE outcome='running';")?;
        tx.commit()?;
        Ok(Self {
            db,
            sessions: HashMap::new(),
        })
    }
    pub(super) fn record_job(&self, id: &str, specialist: &str) -> anyhow::Result<()> {
        self.db.execute(
            "INSERT INTO native_jobs_v1 VALUES (?,?,datetime('now'),'running',NULL)",
            params![id, specialist],
        )?;
        Ok(())
    }
    pub(super) fn finish_job(&self, id: &str, outcome: &str, elapsed: u64) -> anyhow::Result<()> {
        self.db.execute(
            "UPDATE native_jobs_v1 SET outcome=?,elapsed_ms=? WHERE id=?",
            params![outcome, elapsed, id],
        )?;
        Ok(())
    }
    fn messages(&self, id: &str) -> anyhow::Result<VecDeque<Value>> {
        let mut query=self.db.prepare("SELECT message_id,role,content,created_unix FROM conversation_messages WHERE conversation_id=? AND role IN ('user','assistant') AND length(CAST(content AS BLOB))<=65536 ORDER BY created_unix DESC,rowid DESC LIMIT 32")?;
        let mut selected = VecDeque::new();
        let mut size = 0;
        let mut rows = query.query([id])?;
        while let Some(row) = rows.next()? {
            let content: String = row.get(2)?;
            size += content.len();
            if size > 65536 {
                break;
            }
            selected.push_front(json!({"message_id":row.get::<_,String>(0)?,"role":row.get::<_,String>(1)?,"content":content,"created_unix":row.get::<_,f64>(3)?}));
        }
        Ok(selected)
    }
    fn remember(&mut self, id: &str, consent: bool, values: VecDeque<Value>) {
        if self.sessions.len() >= 32 && !self.sessions.contains_key(id) {
            if let Some(old) = self.sessions.keys().next().cloned() {
                self.sessions.remove(&old);
            }
        }
        self.sessions.insert(id.into(), (consent, values));
    }
    pub(super) fn history(&mut self, method: &str, p: &Value) -> anyhow::Result<Value> {
        if method != "context.clear" && p["history_consent"] != true {
            return Ok(json!({"status":"denied","error":"Enable local history first"}));
        }
        if method == "history.list" {
            let mut q=self.db.prepare("SELECT conversation_id,COUNT(*),MAX(created_unix),
        (SELECT substr(content,1,256) FROM conversation_messages AS latest WHERE latest.conversation_id=conversation_messages.conversation_id
        ORDER BY created_unix DESC,rowid DESC LIMIT 1) FROM conversation_messages GROUP BY conversation_id ORDER BY 3 DESC LIMIT 50")?;
            let rows=q.query_map([],|row|Ok(json!({"conversation_id":row.get::<_,String>(0)?,"message_count":row.get::<_,i64>(1)?,
            "updated_unix":row.get::<_,f64>(2)?,"latest_content":row.get::<_,String>(3)?})))?.collect::<Result<Vec<_>,_>>()?;
            return Ok(json!({"status":"success","conversations":rows}));
        }
        let id = identifier(p, "conversation_id")?;
        Ok(match method {
            "history.get" => {
                let messages = self.messages(id)?;
                self.remember(id, true, messages.clone());
                json!({"status":"success","conversation_id":id,"messages":messages})
            }
            "history.delete" if p["confirmed"] == true => {
                let n = self.db.execute(
                    "DELETE FROM conversation_messages WHERE conversation_id=?",
                    [id],
                )?;
                self.sessions.remove(id);
                json!({"status":"success","deleted_messages":n})
            }
            "context.clear" => {
                self.remember(id, false, VecDeque::new());
                json!({"status":"cleared"})
            }
            _ => json!({"status":"denied","error":"Explicit deletion confirmation required"}),
        })
    }
    pub(super) fn context(&mut self, id: &str, consent: bool) -> anyhow::Result<String> {
        if self.sessions.get(id).is_none_or(|(old, _)| *old != consent) {
            let messages = if consent {
                self.messages(id)?
            } else {
                VecDeque::new()
            };
            self.remember(id, consent, messages);
        }
        let mut context = VecDeque::new();
        let mut size = 0;
        for value in self.sessions[id].1.iter().rev() {
            let item = json!({"role":value["role"],"content":value["content"]}).to_string();
            size += item.len() + 1;
            if size > 6000 {
                break;
            }
            context.push_front(item);
        }
        Ok(context.into_iter().collect::<Vec<String>>().join("\n"))
    }
    pub(super) fn complete(
        &mut self,
        id: &str,
        consent: bool,
        prompt: &str,
        answer: &str,
    ) -> anyhow::Result<()> {
        let items = [("user", prompt), ("assistant", answer)];
        if consent {
            let tx = self.db.transaction()?;
            for (role, text) in items {
                tx.execute("INSERT INTO conversation_messages(message_id,conversation_id,role,content,created_unix) VALUES (?,?,?,?,?)",
            params![Uuid::new_v4().to_string(),id,role,text,time::OffsetDateTime::now_utc().unix_timestamp_nanos() as f64 /1e9])?;
            }
            tx.commit()?;
        }
        if let Some((_, session)) = self.sessions.get_mut(id) {
            for (role, text) in items {
                session.push_back(json!({"role":role,"content":text}));
            }
            let mut bytes: usize = session
                .iter()
                .map(|v| v["content"].as_str().unwrap_or_default().len())
                .sum();
            while session.len() > 32 || bytes > 65536 {
                if let Some(v) = session.pop_front() {
                    bytes -= v["content"].as_str().unwrap_or_default().len();
                }
            }
        }
        Ok(())
    }
}
