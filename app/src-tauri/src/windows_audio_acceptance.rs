//! Opt-in WebView2 test for a complete voice turn. Uses an isolated profile,
//! synthetic capture and a silent output sink. No physical microphone access.
use super::*;
use std::{process::Command, sync::mpsc, time::Duration};
use tauri::Listener;

#[test]
#[ignore = "needs WebView2, built app, custom-protocol, pinned Whisper, FFmpeg, Qwen, llama-completion and eSpeak"]
fn windows_audio_round_trip() {
    // Wry allows only one event loop per process. Keep this check independent
    // of windows_webview_launch and isolate the test-only browser switches.
    const CHILD: &str = "BEAN_TEST_VOICE_WEBVIEW";
    let tmp = tempfile::tempdir().unwrap();
    if std::env::var_os(CHILD).is_none() {
        let result = Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "windows_audio_acceptance::windows_audio_round_trip",
                "--ignored",
                "--nocapture",
            ])
            .env(CHILD, "1")
            .env("WEBVIEW2_USER_DATA_FOLDER", tmp.path().join("webview"))
            .env(
                "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
                "--mute-audio --autoplay-policy=no-user-gesture-required --use-fake-device-for-media-stream",
            )
            .status()
            .unwrap();
        assert!(result.success(), "WebView2 audio test failed: {result}");
        return;
    }

    {
        let db = open_database(tmp.path()).unwrap();
        db.execute(
            "INSERT INTO companions (id, name, appearance, personality, purpose,
                                     accent, is_active, created_at, updated_at)
             VALUES ('test', 'Pico', 'Robot', 'Friendly', 'Company', '#a0dfd5', 1, 'now', 'now')",
            [],
        )
        .unwrap();
        db.execute(
            "INSERT INTO pet_profiles (companion_id, config) VALUES ('test', ?1)",
            [r#"{"species":"Robot","language":"en","memory":"local",
                 "greeting":"Hello, my name is Pico. How can I help you today?"}"#],
        )
        .unwrap();
    }
    let mut context = tauri::generate_context!();
    context.config_mut().identifier = "ai.bean.lyf.audio-acceptance".into();
    context.config_mut().app.windows[0].visible = false;
    let app = desktop_builder(Some(tmp.path().to_owned()))
        .any_thread()
        .build(context)
        .unwrap();
    let handle = app.handle().clone();
    let (send, recv) = mpsc::channel::<String>();
    handle.listen("bean-audio-result", move |event| {
        let _ = send.send(event.payload().to_owned());
    });
    let (ready, started) = mpsc::channel();
    let worker = std::thread::spawn(move || {
        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            started.recv_timeout(Duration::from_secs(30)).unwrap();
            tauri::async_runtime::block_on(open_companion_window(handle.clone(), handle.state()))
                .unwrap();
            let pet = handle.get_webview_window("companion").unwrap();
            // The long-running model turn should neither intercept the
            // user's clicks nor receive input from another foreground app.
            pet.set_ignore_cursor_events(true).unwrap();
            pet.set_focusable(false).unwrap();
            pet.set_always_on_top(false).unwrap();
            for _ in 0..100 {
                pet.eval(r#"
                    if (!window.beanAudioReady && document.querySelector('[data-pet-panel=voice]')) {
                        window.beanAudioReady = true;
                        window.__TAURI_INTERNALS__.invoke('plugin:event|emit',
                            {event:'bean-audio-result', payload:'ready'});
                    }
                "#).unwrap();
                if recv.recv_timeout(Duration::from_millis(200)).is_ok() {
                    pet.eval(AUDIO_CHECK).unwrap();
                    let message = recv
                        .recv_timeout(Duration::from_secs(360))
                        .expect("WebView2 voice turn timed out");
                    assert!(
                        message.starts_with("\"ok "),
                        "Audio acceptance failed: {message}"
                    );
                    println!("WebView2 synthetic turn: {message}");
                    return;
                }
            }
            panic!("Pet toolbar did not load");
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
    worker.join().unwrap().unwrap();
    let db = open_database(tmp.path()).unwrap();
    let (total, answered): (i64, i64) = db
        .query_row(
            "SELECT COUNT(*), COUNT(*) FILTER (WHERE companion_id='test'
             AND instr(lower(question),'hello')>0 AND length(answer)>0) FROM pet_turns",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .unwrap();
    assert_eq!(
        (total, answered),
        (1, 1),
        "Expected one English voice exchange"
    );
}

// Substitute only the input device and the output sink. The actual production
// AudioWorklet, PCM conversion, VAD, transcript, pet chat and TTS all run here.
const AUDIO_CHECK: &str = r#"(async()=>{
    const invoke=window.__TAURI_INTERNALS__.invoke;
    const report=payload=>invoke('plugin:event|emit',{event:'bean-audio-result',payload});
    const q=selector=>document.querySelector(selector);
    const check=(ok,label)=>{if(!ok)throw new Error(label)};
    const pause=ms=>new Promise(r=>setTimeout(r,ms));
    async function until(test,label,timeout=10000){
        const end=performance.now()+timeout;
        while(!test()){
            check(performance.now()<end,'Timed out at '+label);
            await pause(20);
        }
    }
    const status=()=>q('[data-chat-note]')?.textContent;
    const art=()=>q('#floating-creature .pet-art')?.dataset.state;
    const stopped=()=>q('[data-stop-chat]')?.hidden;
    const idle=()=>q('.companion-window')?.dataset.task==='idle';
    const tracks=[], contexts=[];
    let generator;
    try{
        const NativeContext=window.AudioContext;
        const silent={sinkId:{type:'none'}};
        generator=new NativeContext(silent);
        await generator.resume();
        const phrase=async(text,language)=>{
            const sample=await invoke('voice_synthesize',{text,language});
            return generator.decodeAudioData(Uint8Array.from(atob(sample.wav_base64),c=>c.charCodeAt(0)).buffer);
        };
        let clip=await phrase('Hello, how are you today?','en');
        let epoch=0;
        const synthetic=async()=>{
            const input=generator.createMediaStreamDestination();
            const tone=generator.createBufferSource();
            tone.buffer=clip;
            tone.connect(input);
            tracks.push(input.stream.getAudioTracks()[0]);
            epoch=performance.now();
            tone.start(generator.currentTime+.25);
            return input.stream;
        };
        Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:synthetic});
        check(navigator.mediaDevices.getUserMedia===synthetic,'Synthetic input was not installed');
        let meter;
        window.AudioContext=class extends NativeContext {
            constructor(options){
                super({...options,...silent});
                contexts.push(this);
            }
            createBufferSource(){
                const source=super.createBufferSource();
                meter=this.createAnalyser();
                source.connect(meter);
                return source;
            }
        };
        q('[data-pet-panel=voice]').click();
        await until(()=>q('[data-mic]:enabled') && q('[data-read]:enabled'),'local model discovery');
        const mic=q('[data-mic]'),stop=q('[data-stop-chat]');
        mic.click();
        await until(()=>art()==='listening','capture start');
        stop.click();
        await until(()=>stopped() && idle() && status()==='Stopped.','capture cancellation');
        check(tracks.length===1 && tracks[0].readyState==='ended','Microphone remained live after Stop');
        check(contexts.every(ctx=>ctx.state==='closed'),'Leaked capture context');
        q('[data-read]').click();
        await until(()=>art()==='speaking','greeting playback');
        stop.click();
        await until(()=>stopped() && idle(),'playback cancellation');
        check(contexts.every(ctx=>ctx.state==='closed') && !q('[data-viseme]'),'Playback cleanup failed');

        mic.click();
        await until(()=>art()==='listening','second capture');
        await until(()=>tracks[1]?.readyState==='ended','automatic endpoint');
        const elapsed=Math.round(performance.now()-epoch);
        check(elapsed>=clip.duration*1000 && elapsed<7500,'Automatic endpoint outside expected limits');
        check(art()==='thinking','Capture was not released before processing');
        await until(()=>{
            check(stop.isConnected,'Voice panel was replaced');
            return art()==='speaking'||stopped();
        },'transcription and local reply',130000);
        check(art()==='speaking','No spoken reply');
        const peakSamples=new Float32Array(meter.fftSize);
        const shapes=new Set();
        let peak=0;
        await until(()=>{
            const shape=q('#floating-creature')?.dataset.viseme;
            if(shape)shapes.add(shape);
            meter.getFloatTimeDomainData(peakSamples);
            peak=Math.max(peak,...peakSamples);
            return stopped();
        },'speaking and completion',50000);
        check(peak>.005,'Playback rendered no samples');
        if(!matchMedia('(prefers-reduced-motion: reduce)').matches)check(shapes.size>=2,'Missing viseme changes');
        check(idle() && art()!=='speaking' && !q('[data-viseme]'),'Speech animation did not reset');
        check(tracks.length===2 && tracks.every(t=>t.readyState==='ended'),'Unexpected microphone restart');
        check(contexts.length===4 && contexts.every(c=>c.state==='closed'),'AudioContext leak');
        check(/hello/i.test(q('.pc-user')?.textContent),'Unexpected transcript');

        // The device checks must use the draft voice, bypass pet inference
        // and leave the only saved turn and the unsent message untouched.
        const draft=q('.bean-pet-chat .pet-composer textarea');
        draft.value='unsent';
        draft.dispatchEvent(new Event('input',{bubbles:true}));
        q('[data-options]').click();
        const result=q('[data-test-result]');
        q('[data-test-mic]').click();
        await until(()=>!q('[data-level]').hidden && q('[data-level]').value>.05,'input meter');
        await until(()=>tracks[2]?.readyState==='ended','test mic endpoint');
        await until(()=>q('[data-test-stop]').hidden,'recognition test',130000);
        check(/hello/i.test(result.textContent),'Test mic never reached local recognition');
        check(q('[data-level]').value===0 && q('[data-level]').hidden,'Live meter after capture');
        q('[data-test-clear]').click();
        check(result.hidden && !result.textContent,'Uncleared test result');
        q('[name=language]').value='ta';
        q('[name=voice]').value='f3';
        q('[name=rate]').value='150';
        q('[name=pitch]').value='60';
        q('[data-test-voice]').click();
        await until(()=>art()==='speaking','Tamil preview');
        const previewSamples=new Float32Array(meter.fftSize);
        await until(()=>{
            meter.getFloatTimeDomainData(previewSamples);
            return previewSamples.some(s=>Math.abs(s)>.005);
        },'silent preview waveform');
        await until(()=>q('[data-test-stop]').hidden && idle(),'preview completion');
        check(result.textContent==='Preview finished.','Preview did not complete');
        q('[data-options]').click();
        check(!result.textContent && draft.value==='unsent','Settings leaked into chat');
        check(document.querySelectorAll('.pc-user').length===1,'Device check sent a message');
        check(tracks.length===3 && tracks.every(t=>t.readyState==='ended'),'Leaked test capture');
        check(contexts.length===6 && contexts.every(c=>c.state==='closed'),'Leaked test audio context');
        // A short command may be transcribed directly or offered as an
        // acoustic correction. Neither can move the pet before approval.
        const root=q('#floating-creature');
        draft.value='';
        draft.dispatchEvent(new Event('input',{bubbles:true}));
        const results=[];
        for(const [lang,words,action] of [['ta','கை அசை','wave'],['hi','कूदो','jump']]){
            q('[data-options]').click();
            q('[name=language]').value=lang;
            q('[name=voiceSend]').value='review';
            q('.pet-preferences').requestSubmit();
            await until(()=>q('.pet-preferences').hidden && !mic.disabled,'save '+lang);
            clip=await phrase(words,lang);
            const before=Number(root.dataset.actionSequence||0);
            mic.click();
            await until(()=>art()==='listening','listen '+lang);
            await until(()=>stopped(),'recognize '+lang,130000);
            const hint=q('[data-gesture-hint]');
            check(!q('[data-discard-voice]').hidden,'Missing voice draft '+lang);
            const raw=draft.value;
            const direct=raw.trim().replace(/[.!?।]+$/u,'')===words;
            if(!direct){
                check(!hint.hidden && hint.textContent.includes(words),'No matching correction for '+lang+' '+raw);
                hint.click();
                check(draft.value===words,'Wrong draft for '+lang+' '+draft.value+' '+hint.textContent);
            }
            check(Number(root.dataset.actionSequence||0)===before,'Action ran before Send');
            q('.bean-pet-chat [data-send]').click();
            await until(()=>root.dataset.lastAction===action && art()==='speaking','animate and speak '+lang);
            stop.click();
            await until(()=>stopped() && idle(),'stop spoken response '+lang);
            check(Number(root.dataset.actionSequence)===before+1,'Expected exactly one '+action);
            check(tracks.every(t=>t.readyState==='ended') && contexts.every(c=>c.state==='closed'),'Leaked voice gesture device');
            results.push(lang+' '+action+(direct?' direct':' reviewed correction'));
        }
        await report('ok '+elapsed+'ms endpoint, '+shapes.size+' mouth shapes, peak '+peak.toFixed(3)+', '+contexts.length+' closed contexts, input meter, Tamil preview, '+results.join(', '));
    }catch(error){
        await report(String(error)+' | '+status());
    }finally{
        for(const track of tracks)track.stop();
        if(generator)await generator.close();
    }
})()"#;
