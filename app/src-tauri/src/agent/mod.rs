//! RIISHE's private in-process gateway. The webview never selects executables,
//! model files, filesystem destinations, or tool permissions.
use anyhow::{anyhow, bail, ensure};
use bean_brain::{Brain, Hit, Mode};
use bean_models::Registry;
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex, MutexGuard,
    },
};
use tauri::State;
use uuid::Uuid;
pub(crate) mod conversation;
mod jobs;
pub(crate) mod media;
mod memory;
pub(crate) mod project;
pub(crate) mod reference;
#[cfg(test)]
mod tests;

fn lock<T>(mutex: &Mutex<T>) -> anyhow::Result<MutexGuard<'_, T>> {
    mutex
        .lock()
        .map_err(|_| anyhow!("Local service lock unavailable"))
}
fn identifier<'a>(p: &'a Value, key: &str) -> anyhow::Result<&'a str> {
    let s = p[key].as_str().unwrap_or_default();
    ensure!(
        !s.trim().is_empty() && s.len() <= 96 && !s.chars().any(char::is_control),
        "Invalid identifier"
    );
    Ok(s)
}
pub(crate) fn safe_path(path: &Path) -> anyhow::Result<()> {
    for parent in path.ancestors() {
        match parent.symlink_metadata() {
            Ok(md) => {
                ensure!(!md.is_symlink(), "Linked storage is unsupported");
                #[cfg(windows)]
                {
                    use std::os::windows::fs::MetadataExt;
                    ensure!(
                        md.file_attributes() & 0x400 == 0,
                        "Reparse point in storage path"
                    );
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => (),
            Err(e) => return Err(e.into()),
        }
    }
    Ok(())
}
struct Engine {
    registry: Registry,
    memory: Mutex<memory::Memory>,
    knowledge: Mutex<Brain>,
    jobs: Mutex<HashMap<String, jobs::Job>>,
    root: PathBuf,
    speech: media::Slot,
    project: media::Slot,
    export: media::Slot,
}
pub(crate) struct Runtime {
    engine: Arc<Engine>,
    tx: tokio::sync::mpsc::Sender<jobs::Work>,
    pub(crate) pet_turns: crate::pet_chat::Pending,
}
impl Drop for Runtime {
    fn drop(&mut self) {
        if let Ok(jobs) = self.engine.jobs.lock() {
            for j in jobs.values() {
                j.cancel.store(true, Ordering::Release);
            }
        }
        for slot in [
            &self.engine.speech,
            &self.engine.export,
            &self.engine.project,
        ] {
            media::stop(slot);
        }
    }
}
impl Runtime {
    // The caller holds the same profile lock used during job admission.
    pub(crate) fn check_portrait_idle(&self, id: &str) -> Result<(), String> {
        let jobs = self
            .engine
            .jobs
            .lock()
            .map_err(|_| "Cannot check image tasks")?;
        if jobs.values().any(|job| job.producing_portrait(id)) {
            return Err(
                "Wait for this pet’s portrait to finish or stop generation before deleting.".into(),
            );
        }
        Ok(())
    }

    pub(crate) fn pet_registry(&self) -> Registry {
        self.engine.registry.clone()
    }

    pub(crate) fn new(root: &Path) -> anyhow::Result<Self> {
        let ai = root.join("ai");
        let platform = ai.join("platform");
        safe_path(&platform)?;
        fs::create_dir_all(&platform)?;
        for name in ["bean-ai.sqlite3", "brain-v1.sqlite3"] {
            for suffix in ["", "-journal", "-shm", "-wal"] {
                safe_path(&platform.join(format!("{name}{suffix}")))?;
            }
        }
        let engine = Arc::new(Engine {
            #[cfg(windows)]
            registry: crate::pet_desktop::model_registry(&ai),
            #[cfg(not(windows))]
            registry: Registry::discover(&ai),
            memory: Mutex::new(memory::Memory::open(&platform.join("bean-ai.sqlite3"))?),
            knowledge: Mutex::new(Brain::open(&platform.join("brain-v1.sqlite3"))?),
            jobs: Mutex::new(HashMap::new()),
            root: root.into(),
            speech: Mutex::new(None),
            export: Mutex::new(None),
            project: Mutex::new(None),
        });
        let (tx, mut rx) = tokio::sync::mpsc::channel::<jobs::Work>(4);
        let worker = engine.clone();
        std::thread::Builder::new()
            .name("riishe-local-queue".into())
            .spawn(move || {
                while let Some(job) = rx.blocking_recv() {
                    let id = job.id.clone();
                    if std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| worker.run(job)))
                        .is_err()
                    {
                        worker.finish(&id, Err("Local model interrupted".into()));
                    }
                }
            })?;
        Ok(Self {
            engine,
            tx,
            pet_turns: Default::default(),
        })
    }
}
impl Engine {
    fn status(&self) -> Value {
        let mut specialists = Vec::new();
        let mut status = json!({"status":"success","provider_remote":false,"available":false,"provider":"local","speech_available":self.registry.speech_available()});
        for route in self.registry.status() {
            let (modality, responsibility) = match route.id {
                "RIISHE" => ("text", "Reasoning, planning and conversation"),
                "GIFTZ" => ("text", "Code assistance and review"),
                "LAXII" => ("image", "Visual concept generation"),
                "JAZMII" => ("video", "Motion and video"),
                "NIIKI" => ("3d", "Geometry and rigging"),
                _ => ("audio", "Speech and sound"),
            };
            if route.id == "RIISHE" {
                status["available"] = route.available.into();
                status["operational"] = route.operational.into();
                status["reason"] = route.reason.clone().into();
                status["model_id"] = route.model_id.into();
            }
            let ready = if route.operational {
                "operational"
            } else if route.available {
                "configured_unverified"
            } else {
                "unavailable"
            };
            specialists.push(json!({"id":if route.id=="GANZII"{"GANGZII"}else{route.id},"display_name":route.id,
            "model_id":route.model_id,"responsibility":responsibility,"modalities":[modality],"status":ready,
            "operational":route.operational,"route_available":route.available,"tool_available":route.tool_available,
            "chat_supported":modality=="text","chat_available":modality=="text"&&route.available,"reason":route.reason}));
        }
        status["specialists"] = specialists.into();
        status
    }
    fn request(
        &self,
        tx: &tokio::sync::mpsc::Sender<jobs::Work>,
        method: &str,
        p: Value,
    ) -> anyhow::Result<Value> {
        ensure!(
            crate::AI_ALLOWED_METHODS.contains(&method)
                && p.is_object()
                && serde_json::to_vec(&p)?.len() < 65536,
            "Invalid local request"
        );
        match method {
            "status" | "specialists.list" if p == json!({}) => Ok(self.status()),
            "chat.start" | "specialist.chat.start" | "image.generate.start" => {
                self.submit(tx, method, p, None)
            }
            "chat.poll" | "chat.cancel" | "chat.close" | "image.poll" | "image.cancel"
            | "image.close" | "creation.propose" => self.inspect(method, p),
            "history.list" | "history.get" | "history.delete" | "context.clear" => {
                let jobs = lock(&self.jobs)?;
                if let Some(id) = p["conversation_id"].as_str() {
                    if jobs.values().any(|j| j.running_for(id)) {
                        return Ok(
                            json!({"status":"busy","error":"Stop the active generation first"}),
                        );
                    }
                }
                lock(&self.memory)?.history(method, &p)
            }
            _ => bail!("Unsupported method or fields"),
        }
    }
}
// Serialize permanent portrait admission with profile deletion. Transient studio
// previews never write assets and can run before a pet has an identity.
fn portrait_guard<'a>(
    state: &'a crate::AppState,
    owner: &str,
) -> Result<MutexGuard<'a, rusqlite::Connection>, String> {
    let db = state
        .connection
        .lock()
        .map_err(|_| "Companion unavailable")?;
    let exists:bool=db.query_row("SELECT EXISTS(SELECT 1 FROM companions c LEFT JOIN pet_profiles p ON p.companion_id=c.id WHERE c.id=?1 AND COALESCE(p.archived,0)=0)",[owner],|r|r.get(0)).map_err(|_|"Companion unavailable")?;
    if !exists {
        return Err("Select a current pet before generating a portrait.".into());
    }
    Ok(db)
}

#[tauri::command]
pub(crate) async fn riishe_request(
    method: String,
    params: Value,
    state: State<'_, Runtime>,
    app: tauri::AppHandle,
) -> Result<Value, String> {
    use tauri::Manager;
    let engine = state.engine.clone();
    let tx = state.tx.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let profile = app.state::<crate::AppState>();
        let _guard = if method == "image.generate.start" && params["preview_only"] != true {
            Some(portrait_guard(
                &profile,
                params["companion_id"].as_str().unwrap_or_default(),
            )?)
        } else {
            None
        };
        Ok(engine.request(&tx, &method, params).unwrap_or_else(
            |_| json!({"status":"error","error":"Invalid local request or unavailable storage"}),
        ))
    })
    .await
    .map_err(|_| "Local request interrupted".to_owned())?
}
#[tauri::command]
pub(crate) async fn knowledge_search(
    query: String,
    specialist: String,
    state: State<'_, Runtime>,
) -> Result<Vec<Hit>, String> {
    let engine = state.engine.clone();
    tauri::async_runtime::spawn_blocking(move || {
        engine
            .knowledge
            .lock()
            .map_err(|_| "Knowledge index unavailable".to_owned())?
            .search(&query, &specialist, Mode::Hybrid, 8)
            .map_err(|_| "Check query and specialist".to_owned())
    })
    .await
    .map_err(|_| "Local search interrupted")?
}
