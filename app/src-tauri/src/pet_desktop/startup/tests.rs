use super::*;
use std::{
    io::{Read, Seek},
    process::{Child, Command},
    sync::OnceLock,
    time::{Duration, Instant},
};
use uuid::Uuid;
use winreg::enums::{KEY_ALL_ACCESS, REG_CREATED_NEW_KEY, REG_OPTION_VOLATILE};

static TEST_ID: OnceLock<Uuid> = OnceLock::new();
const CASE: &str = "BEAN_TEST_SIGN_IN_CASE";
const KEY_ID: &str = "BEAN_TEST_SIGN_IN_KEY_ID";

fn paths_for(id: Uuid) -> (String, String) {
    (
        format!(r"Software\BEAN-LYF-test-{id}-run"),
        format!(r"Software\BEAN-LYF-test-{id}-paths"),
    )
}

pub(super) fn private_paths() -> (String, String) {
    paths_for(*TEST_ID.get_or_init(Uuid::new_v4))
}

struct PrivateKey(String);
impl PrivateKey {
    fn create(name: &str) -> Self {
        let (_, disposition) = RegKey::predef(HKEY_CURRENT_USER)
            .create_subkey_with_options_flags(name, REG_OPTION_VOLATILE, KEY_ALL_ACCESS)
            .unwrap();
        assert_eq!(disposition, REG_CREATED_NEW_KEY);
        Self(name.to_owned())
    }

    fn open(&self) -> RegKey {
        RegKey::predef(HKEY_CURRENT_USER)
            .open_subkey_with_flags(&self.0, KEY_ALL_ACCESS)
            .unwrap()
    }
}
impl Drop for PrivateKey {
    fn drop(&mut self) {
        RegKey::predef(HKEY_CURRENT_USER)
            .delete_subkey(&self.0)
            .unwrap();
    }
}

#[test]
fn quotes_paths_and_accepts_only_a_single_startup_flag() {
    let command = launch_command(Path::new(r"C:\Program Files\BEAN LYF\bean.exe")).unwrap();
    assert_eq!(
        command,
        r#""C:\Program Files\BEAN LYF\bean.exe" --bean-pet"#
    );
    assert!(launch_command(Path::new(r#"C:\a".exe"#)).is_err());
    assert!(launch_command(Path::new("relative.exe")).is_err());
    assert!(launch_command(Path::new(&format!(r"C:\{}.exe", "a".repeat(260)))).is_err());
    assert!(exact_request([FLAG].into_iter().map(Into::into)));
    assert!(!exact_request(std::iter::empty()));
    assert!(!exact_request(
        [FLAG, "--other"].into_iter().map(Into::into)
    ));
    assert!(!exact_request(
        ["--other", FLAG].into_iter().map(Into::into)
    ));
}

#[test]
fn startup_round_trip_in_private_volatile_keys() {
    let entry = Entry::current().unwrap();
    let run = PrivateKey::create(&entry.run);
    let settings = PrivateKey::create(&entry.settings);
    let tmp = tempfile::tempdir().unwrap();
    let llama = tmp.path().join("runtime/llama/llama-completion.exe");
    std::fs::create_dir_all(llama.parent().unwrap()).unwrap();
    std::fs::write(&llama, [0; 10240]).unwrap();
    let registry = Registry::discover(tmp.path());
    let paths = registry.startup_paths();
    assert!(!paths.is_empty());
    let key = run.open();
    key.set_value("unrelated", &"preserved").unwrap();
    assert!(!enabled().unwrap());
    assert!(entry.saved_paths().is_none());
    set(true, &registry).unwrap();
    set(true, &registry).unwrap();
    assert!(enabled().unwrap());
    assert_eq!(key.get_value::<String, _>(NAME).unwrap(), entry.command);
    assert_eq!(entry.saved_paths().unwrap(), paths);
    let prefs = settings.open();
    let name = entry.paths_name();
    prefs.set_value(&name, &"invalid hints").unwrap();
    assert!(entry.saved_paths().is_none());
    set(false, &registry).unwrap();
    set(false, &registry).unwrap();
    assert!(!enabled().unwrap());
    assert_eq!(
        key.get_raw_value(NAME).unwrap_err().kind(),
        ErrorKind::NotFound
    );
    assert_eq!(
        prefs.get_raw_value(&name).unwrap_err().kind(),
        ErrorKind::NotFound
    );
    assert_eq!(
        key.get_value::<String, _>("unrelated").unwrap(),
        "preserved"
    );
    for foreign in [
        "other.exe".to_reg_value(),
        vec![entry.command.as_str()].to_reg_value(),
    ] {
        key.set_raw_value(NAME, &foreign).unwrap();
        assert!(enabled().is_err());
        assert!(set(true, &registry).is_err());
        assert!(set(false, &registry).is_err());
        assert_eq!(key.get_raw_value(NAME).unwrap(), foreign);
        assert!(entry.saved_paths().is_none());
    }
}

fn wait_bounded(child: &mut Child, timeout: Duration) -> Option<std::process::ExitStatus> {
    let started = Instant::now();
    while started.elapsed() < timeout {
        if let Some(status) = child.try_wait().unwrap() {
            return Some(status);
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    // A worker's handle.exit() can itself block when the event loop is stuck.
    let _ = child.kill();
    child.wait().unwrap();
    None
}

fn launch_case(
    case: &str,
    id: Uuid,
    timeout: Duration,
) -> (Option<std::process::ExitStatus>, String) {
    // Own the volatile keys and the entire disposable profile in the parent,
    // so a timed-out or crashing child cannot skip their cleanup.
    let (run, settings) = paths_for(id);
    let _run = PrivateKey::create(&run);
    let _settings = PrivateKey::create(&settings);
    let temp = tempfile::tempdir().unwrap();
    let mut log = tempfile::tempfile().unwrap();
    let mut child = Command::new(std::env::current_exe().unwrap());
    child
        .args([
            "--exact",
            "pet_desktop::startup::tests::windows_sign_in",
            "--ignored",
            "--nocapture",
            "--",
            FLAG,
        ])
        .env(CASE, case)
        .env(KEY_ID, id.to_string())
        .env("TEMP", temp.path())
        .env("TMP", temp.path())
        .env("WEBVIEW2_USER_DATA_FOLDER", temp.path().join("webview"))
        .stdout(log.try_clone().unwrap())
        .stderr(log.try_clone().unwrap())
        .env_remove("BEAN_LLAMA");
    if case == "extra" {
        child.arg("--unexpected");
    }
    let status = wait_bounded(&mut child.spawn().unwrap(), timeout);
    log.rewind().unwrap();
    let mut output = String::new();
    log.read_to_string(&mut output).unwrap();
    (status, output)
}

#[test]
fn startup_watchdog_reaps_stalled_child_and_cleans_private_keys() {
    let id = Uuid::new_v4();
    let (status, _) = launch_case("stalled", id, Duration::from_millis(500));
    assert!(status.is_none());
    let (run, settings) = paths_for(id);
    for key in [run, settings] {
        let result = RegKey::predef(HKEY_CURRENT_USER).open_subkey_with_flags(key, KEY_QUERY_VALUE);
        assert_eq!(result.unwrap_err().kind(), ErrorKind::NotFound);
    }
}

#[test]
#[ignore = "needs Windows desktop, WebView2, built assets and tauri/custom-protocol"]
fn windows_sign_in() {
    // Tauri allows a single event loop per process.
    if let Ok(case) = std::env::var(CASE) {
        TEST_ID
            .set(std::env::var(KEY_ID).unwrap().parse().unwrap())
            .unwrap();
        if case == "stalled" {
            std::thread::sleep(Duration::from_secs(30));
            return;
        }
        verify_sign_in(&case);
        println!("Verified sign-in case {case}");
        return;
    }
    for case in ["visible", "hidden", "archived", "empty", "extra"] {
        let (status, log) = launch_case(case, Uuid::new_v4(), Duration::from_secs(60));
        let status = status.unwrap_or_else(|| panic!("Sign-in case {case} timed out: {log}"));
        assert!(
            status.success() && log.contains(&format!("Verified sign-in case {case}")),
            "Sign-in case {case} failed ({status}): {log}"
        );
        println!("Sign-in case {case} passed.");
    }
}

fn verify_sign_in(case: &str) {
    use std::sync::mpsc;
    use tauri::{Listener, Manager};

    assert!(matches!(
        case,
        "visible" | "hidden" | "archived" | "empty" | "extra"
    ));
    assert_eq!(requested(), case != "extra");
    let tmp = tempfile::tempdir().unwrap();
    let folder = tmp.path();
    if case != "empty" {
        let mut db = crate::open_database(folder).unwrap();
        let tx = db.transaction().unwrap();
        let id = crate::collection::adopt(&tx, "kumo", "now").unwrap();
        crate::activate_companion(&tx, &id).unwrap();
        if matches!(case, "hidden" | "archived") {
            tx.execute(
                "INSERT INTO pet_profiles(companion_id,hidden,archived) VALUES (?1,?2,?3)",
                rusqlite::params![id, case == "hidden", case == "archived"],
            )
            .unwrap();
        }
        tx.commit().unwrap();
    }
    // Simulate a launcher with files outside the app data directory. A
    // correctly sized dummy executable can be discovered, never executed.
    let source = folder.join("local kit");
    let llama = source.join("runtime/llama/llama-completion.exe");
    std::fs::create_dir_all(llama.parent().unwrap()).unwrap();
    std::fs::write(&llama, [0; 10240]).unwrap();
    let registry = Registry::discover(&source);
    set(true, &registry).unwrap();
    let mut context = crate::pet_desktop::launch_context(tauri::generate_context!());
    assert_eq!(context.config().app.windows[0].visible, !requested());
    context.config_mut().identifier = "ai.bean.lyf.signin-acceptance".into();
    let app = crate::desktop_builder(Some(folder.to_owned()))
        .any_thread()
        .build(context)
        .unwrap();
    let handle = app.handle().clone();
    let (tx, rx) = mpsc::channel();
    handle.listen("bean-signin-ready", move |_| {
        let _ = tx.send(());
    });
    let (ready, started) = mpsc::channel();
    let pet = case == "visible";
    let launched = requested();
    let thread = std::thread::spawn(move || {
        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            started
                .recv_timeout(Duration::from_secs(25))
                .expect("Tauri startup timeout");
            let restored = handle
                .state::<crate::agent::Runtime>()
                .pet_registry()
                .startup_paths();
            assert_eq!(restored.get("BEAN_LLAMA"), launched.then_some(&llama));
            let main = handle.get_webview_window("main").unwrap();
            let (label, selector) = if pet {
                ("companion", "#floating-creature")
            } else {
                ("main", ".sidebar")
            };
            let probe = format!(
                "if(document.querySelector('{selector}')) window.__TAURI_INTERNALS__.invoke('plugin:event|emit',{{event:'bean-signin-ready',payload:'ready'}});"
            );
            for _ in 0..100 {
                if let Some(window) = handle.get_webview_window(label) {
                    if window.is_visible().unwrap() {
                        window.eval(&probe).unwrap();
                    }
                }
                if rx.recv_timeout(Duration::from_millis(200)).is_ok() {
                    assert_eq!(main.is_visible().unwrap(), !pet);
                    assert_eq!(handle.get_webview_window("companion").is_some(), pet);
                    return;
                }
            }
            panic!("WebView2 did not show {label} at sign-in");
        }));
        handle.exit(0);
        result
    });
    assert_eq!(
        app.run_return(move |handle, event| {
            if matches!(event, tauri::RunEvent::Ready) {
                assert!(handle.get_webview_window("companion").is_none());
                assert_eq!(
                    handle
                        .get_webview_window("main")
                        .unwrap()
                        .is_visible()
                        .unwrap(),
                    !launched
                );
                crate::pet_desktop::on_run_event(handle, event);
                let _ = ready.send(());
            }
        }),
        0
    );
    thread.join().unwrap().unwrap();
    set(false, &registry).unwrap();
}
