//! A local project has fixed destinations, a reviewed tool chain and a manifest.
//! Model text is data. It cannot choose a path or run a program.
use super::media::{Lane, Lease};
use super::*;
use serde::Serialize;
use std::time::Instant;
use tauri::{Emitter, WebviewWindow};

mod library;
pub(crate) const CARGO_TEMPLATE: &[u8] = b"[package]\nname = \"bean_draft\"\nversion = \"0.1.0\"\nedition = \"2021\"\n[lib]\npath = \"lib.rs\"\n[workspace]\n";
const MAX_WAV: usize = 44 + 2 * 22_050 * 180;

#[derive(Deserialize, Serialize, Clone, Copy)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Kind {
    RustFunction,
    Narration,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Request {
    kind: Kind,
    goal: String,
    language: String,
}
impl Request {
    fn validate(&self) -> Result<(), String> {
        if self.goal.trim().is_empty()
            || self.goal.len() > 3000
            || self.goal.contains('\0')
            || !matches!(
                self.language.as_str(),
                "en" | "ta" | "hi" | "ml" | "te" | "kn"
            )
        {
            return Err("Enter a short project brief and a supported language.".into());
        }
        Ok(())
    }
}

fn verify_audio(wav: &[u8]) -> Result<(), String> {
    // The pinned synthesizer emits one 22.05 kHz mono PCM16 chunk.
    if !(46..=MAX_WAV).contains(&wav.len())
        || !wav.len().is_multiple_of(2)
        || !wav.starts_with(b"RIFF")
        || u32::from_le_bytes(wav[4..8].try_into().unwrap()) as usize != wav.len() - 8
        || &wav[8..16] != b"WAVEfmt "
        || wav[16..20] != 16u32.to_le_bytes()
        || wav[20..24] != [1, 0, 1, 0]
        || wav[24..28] != 22_050u32.to_le_bytes()
        || wav[28..32] != 44_100u32.to_le_bytes()
        || wav[32..36] != [2, 0, 16, 0]
        || &wav[36..40] != b"data"
        || u32::from_le_bytes(wav[40..44].try_into().unwrap()) as usize != wav.len() - 44
        || !wav[44..]
            .as_chunks::<2>()
            .0
            .iter()
            .any(|b| i16::from_le_bytes(*b).unsigned_abs() > 100)
    {
        return Err("The speech engine did not produce a complete recording.".into());
    }
    Ok(())
}

fn generate(
    engine: &Engine,
    request: &Request,
    cancel: &AtomicBool,
    stage: &impl Fn(&str),
) -> Result<(String, Vec<u8>), String> {
    let complete = |owner: &str, system: &str, text: &str| {
        engine
            .registry
            .complete(owner, system, text, cancel, |_| {})
    };
    match request.kind {
        Kind::RustFunction => {
            stage("RIISHE is defining the function");
            let plan=complete("RIISHE","Summarize the requested Rust function's name, scalar input types, return type and operation in one short sentence. No code.",&request.goal)?;
            let prompt = format!(
                "{}\nDesign notes: {}\nReturn only a single Rust function.",
                request.goal,
                plan.chars().take(400).collect::<String>()
            );
            for attempt in 0..2 {
                stage(if attempt == 0 {
                    "GIFTZ is drafting the function"
                } else {
                    "GIFTZ is retrying with stricter syntax"
                });
                let prompt = if attempt == 0 {
                    prompt.clone()
                } else {
                    format!("{}\nJust a single fn definition, no explanation, tests or imports. Use a simple expression body.",request.goal)
                };
                let raw=complete("GIFTZ","Output just one Rust function. Use primitive scalar arguments, a scalar return, arithmetic and comparisons. No calls, macros, unsafe, attributes, loops or comments.",&prompt)?;
                stage("Checking the Rust syntax and permitted operations");
                if let Ok(source) = bean_models::validate_rust_draft(&raw) {
                    return Ok((source.clone(), source.into_bytes()));
                }
            }
            Err("The generated function failed the syntax or operation checks. Try a simpler arithmetic or comparison task.".into())
        }
        Kind::Narration => {
            stage("RIISHE is drafting a short script");
            let language = match request.language.as_str() {
                "ta" => "Tamil",
                "hi" => "Hindi",
                "ml" => "Malayalam",
                "kn" => "Kannada",
                "te" => "Telugu",
                _ => "English",
            };
            let script=complete("RIISHE",&format!("Write a short spoken script in {language}. Return plain text, up to four sentences. No title or stage directions."),&request.goal)?;
            stage("GANZII is rendering local speech");
            let wav = engine
                .registry
                .synthesize(&script, &request.language, cancel)?;
            verify_audio(&wav)?;
            Ok((script, wav))
        }
    }
}
fn create(
    engine: &Engine,
    request: &Request,
    cancel: &AtomicBool,
    stage: impl Fn(&str),
) -> Result<Value, String> {
    request.validate()?;
    let id = Uuid::new_v4().to_string();
    let journal = engine
        .memory
        .lock()
        .map_err(|_| "Task history unavailable")?;
    journal
        .record_job(
            &id,
            match request.kind {
                Kind::RustFunction => "RIISHE/GIFTZ",
                Kind::Narration => "RIISHE/GANZII",
            },
        )
        .map_err(|_| "Task history unavailable")?;
    drop(journal);
    let start = Instant::now();
    let run = || {
        if cancel.load(Ordering::Acquire) {
            return Err("Stopped".into());
        }
        let (preview, bytes) = generate(engine, request, cancel, &stage)?;
        if cancel.load(Ordering::Acquire) {
            return Err("Stopped".into());
        }
        stage("Writing and checking local project files");
        let root = engine.root.join("projects");
        safe_path(&root).map_err(|_| "Invalid project directory.")?;
        fs::create_dir_all(&root).map_err(|_| "Project directory unavailable.")?;
        let staging = tempfile::Builder::new()
            .prefix(".pending-")
            .tempdir_in(&root)
            .map_err(|_| "Could not stage the project.")?;
        let filename = match request.kind {
            Kind::RustFunction => "lib.rs",
            Kind::Narration => "narration.wav",
        };
        let mut files = vec![(filename, bytes.as_slice())];
        match request.kind {
            Kind::Narration => files.push(("script.txt", preview.as_bytes())),
            Kind::RustFunction => files.push(("Cargo.toml", CARGO_TEMPLATE)),
        }
        let mut hashes = serde_json::Map::new();
        for (name, data) in files {
            let file = crate::write_backup_file(staging.path(), name, data)?;
            let hash = bean_brain::digest(data);
            if bean_brain::digest(&fs::read(&file).map_err(|_| "Cannot reopen project file.")?)
                != hash
            {
                return Err("Project verification failed.".into());
            }
            hashes.insert(name.into(), hash.into());
        }
        let manifest = json!({"schema":1,"id":id,"kind":request.kind,"created":crate::timestamp(),"sha256":hashes,"executed":false});
        crate::write_backup_file(
            staging.path(),
            "project.json",
            manifest.to_string().as_bytes(),
        )?;
        if cancel.load(Ordering::Acquire) {
            return Err("Stopped".into());
        }
        let final_dir = root.join(&id);
        if final_dir
            .try_exists()
            .map_err(|_| "Cannot check project destination.")?
        {
            return Err("Project already exists.".into());
        }
        fs::rename(staging.path(), &final_dir).map_err(|_| "Could not publish the project.")?;
        Ok(json!({"path":final_dir,"preview":preview,"manifest":manifest}))
    };
    let result = run();
    let outcome = if result.is_ok() {
        "completed"
    } else if cancel.load(Ordering::Acquire) {
        "cancelled"
    } else {
        "failed"
    };
    if let Ok(db) = engine.memory.lock() {
        if db
            .finish_job(&id, outcome, start.elapsed().as_millis() as u64)
            .is_err()
        {
            eprintln!("Project journal update failed");
        }
    }
    result
}
#[tauri::command]
pub(crate) async fn project_create(
    window: WebviewWindow,
    state: State<'_, Runtime>,
    request: Request,
) -> Result<Value, String> {
    if window.label() != "main" {
        return Err("Open projects in the main window.".into());
    }
    let lease = Lease::new(state.engine.clone(), Lane::Project)?;
    tauri::async_runtime::spawn_blocking(move || {
        create(&lease.engine, &request, &lease.cancel, |s| {
            let _ = window.emit("project-progress", s);
        })
    })
    .await
    .map_err(|_| "Project interrupted")?
}
#[tauri::command]
pub(crate) fn project_stop(state: State<'_, Runtime>) -> bool {
    media::stop(&state.engine.project)
}
async fn library_task(
    window: WebviewWindow,
    state: State<'_, Runtime>,
    task: impl FnOnce(&Path, &AtomicBool) -> Result<Value, String> + Send + 'static,
) -> Result<Value, String> {
    if window.label() != "main" {
        return Err("Open projects in the main window.".into());
    }
    let lease = Lease::new(state.engine.clone(), Lane::Project)?;
    tauri::async_runtime::spawn_blocking(move || task(&lease.engine.root, &lease.cancel))
        .await
        .map_err(|_| "Project interrupted")?
}

#[tauri::command]
pub(crate) async fn project_list(
    window: WebviewWindow,
    state: State<'_, Runtime>,
    page: u32,
) -> Result<Value, String> {
    library_task(window, state, move |root, cancel| {
        library::list(root, page, cancel)
    })
    .await
}

#[tauri::command]
pub(crate) async fn project_open(
    window: WebviewWindow,
    state: State<'_, Runtime>,
    id: String,
    digest: String,
) -> Result<Value, String> {
    library_task(window, state, move |root, cancel| {
        library::access(root, &id, &digest, None, cancel)
    })
    .await
}

#[tauri::command]
pub(crate) async fn project_check(
    window: WebviewWindow,
    state: State<'_, Runtime>,
    id: String,
    digest: String,
    arguments: Vec<String>,
    expected: String,
) -> Result<Value, String> {
    if arguments.len() > 8 || arguments.iter().any(|arg| arg.len() > 16) || expected.len() > 16 {
        return Err(
            "Use at most eight signed 32-bit integers or booleans and one expected result.".into(),
        );
    }
    library_task(window, state, move |root, cancel| {
        library::check(root, &id, &digest, &arguments, &expected, cancel)
    })
    .await
}

#[tauri::command]
pub(crate) async fn project_export(
    window: WebviewWindow,
    state: State<'_, Runtime>,
    id: String,
    digest: String,
) -> Result<Value, String> {
    use tauri::Manager;
    let downloads = window
        .path()
        .download_dir()
        .map_err(|_| "Downloads is unavailable.")?;
    library_task(window, state, move |root, cancel| {
        library::access(root, &id, &digest, Some(&downloads), cancel)
    })
    .await
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn projects_cannot_run_commands_select_destinations_or_publish_after_stop() {
        assert!(serde_json::from_value::<Request>(
            json!({"kind":"execute","language":"en","goal":"x"})
        )
        .is_err());
        assert!(serde_json::from_value::<Request>(
            json!({"kind":"rust_function","language":"en","goal":"x","path":"../target"})
        )
        .is_err());
        let tmp = tempfile::tempdir().unwrap();
        let r = Runtime::new(tmp.path()).unwrap();
        let request = Request {
            kind: Kind::RustFunction,
            goal: "square".into(),
            language: "en".into(),
        };
        assert!(create(&r.engine, &request, &AtomicBool::new(true), |_| {}).is_err());
        assert!(!tmp.path().join("projects").exists());
        assert!(verify_audio(&[0; 200]).is_err());
    }
    #[test]
    #[ignore = "requires pinned local Qwen and eSpeak NG"]
    fn real_verified_projects() {
        let tmp = tempfile::tempdir().unwrap();
        let r = Runtime::new(tmp.path()).unwrap();
        for (kind, goal, file) in [
            (
                Kind::RustFunction,
                "Write fn square(x: i32) -> i32 that multiplies x by itself.",
                "lib.rs",
            ),
            (
                Kind::Narration,
                "Welcome a visitor to a botanical garden.",
                "narration.wav",
            ),
        ] {
            let request = Request {
                kind,
                goal: goal.into(),
                language: "en".into(),
            };
            let output = create(&r.engine, &request, &AtomicBool::new(false), |s| {
                println!("{s}")
            })
            .unwrap();
            let path = Path::new(output["path"].as_str().unwrap());
            let bytes = fs::read(path.join(file)).unwrap();
            assert_eq!(
                output["manifest"]["sha256"][file],
                bean_brain::digest(&bytes)
            );
            assert!(path.join("project.json").is_file());
            let list = library::list(tmp.path(), 0, &AtomicBool::new(false)).unwrap();
            let selected = list["items"]
                .as_array()
                .unwrap()
                .iter()
                .find(|item| item["id"] == output["manifest"]["id"])
                .unwrap();
            let export = library::access(
                tmp.path(),
                selected["id"].as_str().unwrap(),
                selected["digest"].as_str().unwrap(),
                Some(tmp.path()),
                &AtomicBool::new(false),
            )
            .unwrap();
            assert_eq!(output["preview"], export["preview"]);
            if file == "lib.rs" {
                let checked = library::check(
                    tmp.path(),
                    selected["id"].as_str().unwrap(),
                    selected["digest"].as_str().unwrap(),
                    &["-7".into()],
                    "49",
                    &AtomicBool::new(false),
                )
                .unwrap();
                assert_eq!(checked, json!({"actual":"49","passed":true}));
                println!("Verified GIFTZ draft in the expression interpreter, square(-7) = 49.");
            } else {
                assert!(export["sandbox"].is_null());
            }
            assert_eq!(
                bytes,
                fs::read(Path::new(export["path"].as_str().unwrap()).join(file)).unwrap()
            );
            println!("Verified {file}, {} bytes.", bytes.len());
        }
    }
}
