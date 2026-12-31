//! Explicit user-triggered audio and creative exports. Captured audio and
//! synthesis buffers are never saved into conversation history.
use super::*;
use base64::{engine::general_purpose::STANDARD, Engine as _};
use bean_models::{Transcript, VoiceSettings};
use rusqlite::{Connection, OpenFlags};

pub(super) type Slot = Mutex<Option<(Option<String>, Arc<AtomicBool>)>>;

pub(super) enum Lane {
    Project,
    Speech,
    Export,
}
pub(super) struct Lease {
    pub(super) engine: Arc<super::Engine>,
    lane: Lane,
    pub(super) cancel: Arc<AtomicBool>,
}
impl Lease {
    pub(super) fn new(engine: Arc<super::Engine>, lane: Lane) -> Result<Self, String> {
        Self::acquire(engine, lane, None)
    }
    fn acquire(
        engine: Arc<super::Engine>,
        lane: Lane,
        request_id: Option<String>,
    ) -> Result<Self, String> {
        if request_id
            .as_ref()
            .is_some_and(|id| Uuid::parse_str(id).is_err())
        {
            return Err("Invalid speech request".into());
        }
        let slot = match lane {
            Lane::Project => &engine.project,
            Lane::Speech => &engine.speech,
            Lane::Export => &engine.export,
        };
        let cancel = Arc::new(AtomicBool::new(false));
        let mut guard = slot.lock().map_err(|_| "Media service unavailable")?;
        if guard.is_some() {
            return Err("The previous operation is still active".into());
        }
        *guard = Some((request_id, cancel.clone()));
        drop(guard);
        Ok(Self {
            engine,
            lane,
            cancel,
        })
    }
}
impl Drop for Lease {
    fn drop(&mut self) {
        let slot = match self.lane {
            Lane::Project => &self.engine.project,
            Lane::Speech => &self.engine.speech,
            Lane::Export => &self.engine.export,
        };
        if let Ok(mut guard) = slot.lock() {
            *guard = None;
        }
    }
}
#[tauri::command]
pub(crate) fn voice_stop(request_id: Option<String>, state: State<'_, Runtime>) -> bool {
    stop_matching(&state.engine.speech, |owner| owner == request_id.as_deref())
}
pub(super) fn stop(slot: &Slot) -> bool {
    stop_matching(slot, |_| true)
}
fn stop_matching(slot: &Slot, matches: impl FnOnce(Option<&str>) -> bool) -> bool {
    slot.lock()
        .ok()
        .and_then(|active| active.clone())
        .filter(|(owner, _)| matches(owner.as_deref()))
        .is_some_and(|(_, cancel)| {
            cancel.store(true, Ordering::Release);
            true
        })
}
#[tauri::command]
pub(crate) fn export_stop(state: State<'_, Runtime>) -> bool {
    stop(&state.engine.export)
}
/// Raw words remain distinct from any candidate gesture. Only the final
/// push-to-talk request in a pet chat asks for suggestions.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct VoiceDraft {
    #[serde(flatten)]
    transcript: Transcript,
    #[serde(skip_serializing_if = "Option::is_none")]
    gesture_suggestion: Option<String>,
}

fn voice_draft(
    registry: &Registry,
    pcm: &[u8],
    language: &str,
    suggestions: bool,
    cancel: &AtomicBool,
) -> Result<VoiceDraft, String> {
    let recognized = registry.transcribe(pcm, language, cancel);
    if cancel.load(Ordering::Acquire) {
        return Err("Stopped by user".into());
    }
    let suggestion = if suggestions && matches!(language, "auto" | "ta" | "hi" | "en") {
        // A missing voice runtime must never invalidate a usable transcript.
        registry
            .suggest_gesture(pcm, language, cancel)
            .unwrap_or(None)
    } else {
        None
    };
    if cancel.load(Ordering::Acquire) {
        return Err("Stopped by user".into());
    }
    let transcript = match recognized {
        Ok(value) => value,
        Err(reason)
            if suggestion.is_some()
                && (reason.starts_with("No spoken words detected")
                    || reason == "Could not detect the spoken language"
                    || reason == "Unsupported speech language") =>
        {
            Transcript {
                text: String::new(),
                language: language.to_string(),
            }
        }
        Err(error) => return Err(error),
    };
    Ok(VoiceDraft {
        transcript,
        gesture_suggestion: suggestion,
    })
}

#[tauri::command]
pub(crate) async fn voice_transcribe(
    pcm_base64: String,
    language: String,
    request_id: Option<String>,
    gesture_hints: Option<bool>,
    state: State<'_, Runtime>,
) -> Result<VoiceDraft, String> {
    if pcm_base64.len() > 1_280_000 || language.len() > 8 {
        return Err("Speech exceeds the 30 second limit".into());
    }
    let lease = Lease::acquire(state.engine.clone(), Lane::Speech, request_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let pcm = STANDARD
            .decode(pcm_base64)
            .map_err(|_| "Invalid microphone data")?;
        if !(3200..=960000).contains(&pcm.len()) || pcm.len() % 2 != 0 {
            return Err("Invalid PCM length".into());
        }
        voice_draft(
            &lease.engine.registry,
            &pcm,
            &language,
            gesture_hints == Some(true),
            &lease.cancel,
        )
    })
    .await
    .map_err(|_| "Speech recognition interrupted")?
}
#[tauri::command]
pub(crate) async fn voice_synthesize(
    text: String,
    language: String,
    voice: Option<VoiceSettings>,
    request_id: Option<String>,
    state: State<'_, Runtime>,
) -> Result<Value, String> {
    if text.len() > 8000 || text.chars().count() > 2000 || language.len() > 8 {
        return Err("Speech request too large".into());
    }
    let lease = Lease::acquire(state.engine.clone(), Lane::Speech, request_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let speech = lease.engine.registry.synthesize_voice(
            &text,
            &language,
            voice.as_ref(),
            &lease.cancel,
        )?;
        if lease.cancel.load(Ordering::Acquire) {
            return Err("Stopped".into());
        }
        Ok(json!({"wav_base64":STANDARD.encode(speech.wav), "visemes":speech.visemes}))
    })
    .await
    .map_err(|_| "Speech interrupted")?
}
#[tauri::command]
pub(crate) async fn portrait_export(
    companion_id: String,
    format: String,
    state: State<'_, Runtime>,
) -> Result<String, String> {
    if !matches!(format.as_str(), "mp4" | "obj") || companion_id.len() > 96 {
        return Err("Choose motion or relief mesh".into());
    }
    let lease = Lease::new(state.engine.clone(), Lane::Export)?;
    tauri::async_runtime::spawn_blocking(move || {
        let engine = &lease.engine;
        let database = engine.root.join("bean-lyf.sqlite3");
        safe_path(&database).map_err(|_| "Invalid project database")?;
        let conn = Connection::open_with_flags(database, OpenFlags::SQLITE_OPEN_READ_ONLY)
            .map_err(|_| "Companion database unavailable")?;
        let current = crate::artwork::current_preview(&conn, &engine.root, &companion_id)?
            .ok_or("Approve a generated portrait first")?;
        let png = STANDARD
            .decode(
                current
                    .data_uri
                    .strip_prefix("data:image/png;base64,")
                    .ok_or("Missing image")?,
            )
            .map_err(|_| "Invalid portrait")?;
        let output = match format.as_str() {
            "mp4" => engine.registry.render_motion(&png, &lease.cancel)?,
            _ => engine.registry.relief_mesh(&png, &lease.cancel)?,
        };
        if output.is_empty() || lease.cancel.load(Ordering::Acquire) {
            return Err("Export interrupted".into());
        }
        let folder = engine.root.join("exports");
        safe_path(&folder).map_err(|_| "Invalid destination")?;
        let filename = format!(
            "portrait-{}-{}.{}",
            current.asset_id,
            Uuid::new_v4(),
            format
        );
        let path = crate::write_backup_file(&folder, &filename, &output)?;
        if fs::read(&path).map_err(|_| "Cannot verify output")? != output {
            return Err("Export verification failed".into());
        }
        Ok(path.to_string_lossy().into_owned())
    })
    .await
    .map_err(|_| "Media export interrupted")?
}
#[test]
fn voice_stop_is_immediate_and_does_not_cancel_independent_exports() {
    let tmp = tempfile::tempdir().unwrap();
    let runtime = Runtime::new(tmp.path()).unwrap();
    let a = Lease::new(runtime.engine.clone(), Lane::Speech).unwrap();
    let b = Lease::new(runtime.engine.clone(), Lane::Export).unwrap();
    assert!(Lease::new(runtime.engine.clone(), Lane::Speech).is_err());
    assert!(stop(&runtime.engine.speech));
    assert!(a.cancel.load(Ordering::Acquire));
    assert!(!b.cancel.load(Ordering::Acquire));
    drop(a);
    assert!(!stop(&runtime.engine.speech));
    let id = Uuid::new_v4().to_string();
    let owned = Lease::acquire(runtime.engine.clone(), Lane::Speech, Some(id.clone())).unwrap();
    assert!(!stop_matching(&runtime.engine.speech, |owner| owner.is_none()));
    assert!(!owned.cancel.load(Ordering::Acquire));
    assert!(stop_matching(&runtime.engine.speech, |owner| owner == Some(id.as_str())));
    assert!(owned.cancel.load(Ordering::Acquire));
}
