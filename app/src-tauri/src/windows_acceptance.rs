//! Opt-in native acceptance against the built webview assets. Uses a temporary
//! SQLite profile and a separate WebView2 identifier, never the owner's data.
use super::*;
use std::{sync::mpsc, time::Duration};
use tauri::Listener;

#[test]
#[ignore = "needs an interactive Windows desktop, WebView2, built assets and tauri/custom-protocol"]
fn windows_webview_launch() {
    let tmp = tempfile::tempdir().unwrap();
    let folder = tmp.path().to_path_buf();
    {
        let mut db = open_database(&folder).unwrap();
        let tx = db.transaction().unwrap();
        let id = collection::adopt(&tx, "kumo", "now").unwrap();
        activate_companion(&tx, &id).unwrap();
        tx.commit().unwrap();
    }
    // Seed one inert project so the full IPC contract can run without weights.
    {
        let id = uuid::Uuid::new_v4().to_string();
        let dir = folder.join("projects").join(&id);
        let cargo = agent::project::CARGO_TEMPLATE;
        let source = b"fn positive(x:i32) -> bool { x > 0 }";
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("lib.rs"), source).unwrap();
        std::fs::write(dir.join("Cargo.toml"), cargo).unwrap();
        let manifest = serde_json::json!({
            "schema":1,"id":id,"kind":"rust_function","created":timestamp(),"executed":false,
            "sha256":{"Cargo.toml":bean_brain::digest(cargo),"lib.rs":bean_brain::digest(source)}
        });
        std::fs::write(dir.join("project.json"), manifest.to_string()).unwrap();
    }
    let mut context = tauri::generate_context!();
    context.config_mut().identifier = "ai.bean.lyf.native-acceptance".into();
    context.config_mut().app.windows[0].visible = false;
    let app = desktop_builder(Some(folder))
        .any_thread()
        .build(context)
        .unwrap();
    let handle = app.handle().clone();
    let (tx, rx) = mpsc::channel::<String>();
    handle.listen("bean-ui-check", move |e| {
        let _ = tx.send(e.payload().into());
    });
    let (ready, started) = mpsc::channel();
    let thread = std::thread::spawn(move || {
        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            started
                .recv_timeout(Duration::from_secs(30))
                .expect("Tauri startup timeout");
            let main = handle
                .get_webview_window("main")
                .expect("Tauri main window");
            let probe = |window: &tauri::WebviewWindow, script: &str, marker: &str| {
                for _ in 0..80 {
                    window.eval(script).unwrap();
                    if let Ok(msg) = rx.recv_timeout(Duration::from_millis(200)) {
                        if msg.contains(marker) {
                            return;
                        }
                    }
                }
                panic!("WebView2 did not report {marker}");
            };
            probe(
                &main,
                r#"if(document.querySelector('.sidebar')) window.__TAURI_INTERNALS__.invoke('plugin:event|emit',{event:'bean-ui-check',payload:'main-ready'});"#,
                "main-ready",
            );
            main.eval(r#"(async () => {
                const invoke = window.__TAURI_INTERNALS__.invoke;
                const projects = await invoke('project_list',{page:0});
                const {id,digest} = projects.items[0];
                const draft = await invoke('project_open',{id,digest});
                if (draft.sandbox.returns !== 'bool') return;
                const answer = await invoke('project_check',{id,digest,arguments:['-2'],expected:'false'});
                if (answer.passed && answer.actual === 'false')
                    await invoke('plugin:event|emit',{event:'bean-ui-check',payload:'project-checked'});
            })()"#).unwrap();
            assert!(rx
                .recv_timeout(Duration::from_secs(8))
                .unwrap()
                .contains("project-checked"));
            tauri::async_runtime::block_on(open_companion_window(handle.clone(), handle.state()))
                .unwrap();
            let pet = handle.get_webview_window("companion").unwrap();
            assert!(pet.is_visible().unwrap());
            assert!(pet.is_always_on_top().unwrap());
            assert!(!pet.is_decorated().unwrap());
            probe(
                &pet,
                r#"if(document.querySelector('#floating-creature') && ['chat','voice','stop'].every(k=>document.querySelector('[data-'+k+']')) && getComputedStyle(document.body).backgroundColor==='rgba(0, 0, 0, 0)') window.__TAURI_INTERNALS__.invoke('plugin:event|emit',{event:'bean-ui-check',payload:'pet-ready'});"#,
                "pet-ready",
            );
            let size = pet.outer_size().unwrap();
            // Test the detector bridge with a synthetic silent block. Never
            // request microphone access in the installed acceptance suite.
            pet.eval(r#"(async () => {
                const invoke = window.__TAURI_INTERNALS__.invoke;
                const query = selector => document.querySelector(selector);
                query('[data-voice]').click();
                const sheet = query('#voice-sheet');
                if (sheet.hidden || !query('[data-converse]') || query('[data-converse]').disabled) return;
                const pcmBase64 = btoa(String.fromCharCode(...new Uint8Array(6400)));
                const previous = await invoke('voice_activity', {pcmBase64, previous: null});
                const next = await invoke('voice_activity', {pcmBase64, previous});
                query('[data-voice-close]').click();
                if (sheet.hidden && next.frames === 20 && !next.started && !next.done)
                    await invoke('plugin:event|emit',{event:'bean-ui-check',payload:'voice-ready'});
            })()"#).unwrap();
            assert!(rx
                .recv_timeout(Duration::from_secs(8))
                .unwrap()
                .contains("voice-ready"));
            companion_window::set_layout(&pet, true, "auto").unwrap();
            assert!(pet.outer_size().unwrap().width >= size.width);
            companion_window::set_layout(&pet, false, "auto").unwrap();
            set_companion_click_through(pet.clone(), true).unwrap();
            set_companion_click_through(pet.clone(), false).unwrap();
            pet.hide().unwrap();
            assert!(!pet.is_visible().unwrap());
            pet.show().unwrap();
            assert!(pet.is_visible().unwrap());
            println!("Windows main and companion WebView2 ready, toolbar, transparent body, topmost, sizing, click-through toggle and hide/show checked.");
        }));
        handle.exit(0);
        result
    });
    assert_eq!(
        app.run_return(move |_, event| {
            if matches!(event, tauri::RunEvent::Ready) {
                let _ = ready.send(());
            }
        }),
        0
    );
    thread.join().unwrap().unwrap();
}
