//! Opt-in native acceptance against the built webview assets. Uses a temporary
//! SQLite profile and a separate WebView2 identifier, never the owner's data.
use super::*;
use std::{sync::mpsc, time::Duration};
use tauri::Listener;

fn wait_until(ready: impl Fn() -> bool) {
    for _ in 0..100 {
        if ready() {
            return;
        }
        std::thread::sleep(Duration::from_millis(25));
    }
    assert!(ready(), "Native window state did not settle");
}

// Exercise the real OS window APIs on every attached display. Never change the
// account's startup entry, even when running these tests with an isolated DB.
fn check_desktop_preferences(
    handle: &AppHandle,
    main: &tauri::WebviewWindow,
    pet: &tauri::WebviewWindow,
) {
    use pet_desktop::{pet_desktop_settings, pet_desktop_update, Action, Corner};
    let preferences = || pet_desktop_settings(handle.clone()).unwrap();
    let apply = |action| pet_desktop_update(handle.clone(), action).unwrap();
    let before = preferences();
    assert!(before.tray_available);
    assert!(!before.displays.is_empty());
    for display in &before.displays {
        let [x, y] = display.origin;
        apply(Action::Placement {
            screen: display.origin,
            size: [340, 390],
            corner: Some(Corner::TopLeft),
        });
        wait_until(|| pet.outer_position().is_ok_and(|p| [p.x, p.y] == [x, y]));
        let compact = pet.outer_size().unwrap();
        let area = pet.current_monitor().unwrap().unwrap().work_area().size;
        companion_window::set_layout(pet, true, "auto").unwrap();
        let expanded = pet.outer_size().unwrap();
        // Move the real, expanded window without changing the user's pointer.
        // Wait for persistence before collapse to catch saving chat dimensions.
        let moved = tauri::PhysicalPosition::new(
            x + area.width.saturating_sub(expanded.width).min(83) as i32,
            y + area.height.saturating_sub(expanded.height).min(51) as i32,
        );
        pet.set_position(moved).unwrap();
        wait_until(|| pet.outer_position().is_ok_and(|point| point == moved));
        wait_until(|| {
            let state = handle.state::<AppState>();
            let db = state.connection.lock().unwrap();
            companion_position(&db) == Some((moved.x, moved.y))
        });
        assert_eq!(preferences().size, [340, 390]);
        companion_window::set_layout(pet, false, "auto").unwrap();
        wait_until(|| {
            pet.outer_position().is_ok_and(|point| point == moved)
                && pet.outer_size().is_ok_and(|size| size == compact)
        });
        companion_window::set_layout(pet, true, "auto").unwrap();
        apply(Action::Placement {
            screen: display.origin,
            size: [320, 370],
            corner: Some(Corner::BottomRight),
        });
        companion_window::set_layout(pet, false, "auto").unwrap();
        wait_until(|| preferences().size == [320, 370]);
        let area = pet.current_monitor().unwrap().unwrap();
        let point = pet.outer_position().unwrap();
        let size = pet.outer_size().unwrap();
        assert_eq!(
            [area.work_area().position.x, area.work_area().position.y],
            display.origin
        );
        assert_eq!(
            point.x + size.width as i32,
            x + area.work_area().size.width as i32
        );
        assert_eq!(
            point.y + size.height as i32,
            y + area.work_area().size.height as i32
        );
    }
    apply(Action::AlwaysOnTop { enabled: false });
    assert!(!preferences().always_on_top);
    wait_until(|| !pet.is_always_on_top().unwrap());
    apply(Action::LowResource { enabled: true });
    assert!(preferences().low_resource);
    apply(Action::MinimizeToTray { enabled: true });
    assert!(preferences().minimize_to_tray);
    main.show().unwrap();
    main.minimize().unwrap();
    wait_until(|| !main.is_visible().unwrap());
    crate::open_main_window(handle.clone(), None).unwrap();
    wait_until(|| main.is_visible().unwrap() && !main.is_minimized().unwrap());
    assert_eq!(preferences().startup, before.startup);
    println!("Checked tray minimize and restore, low-resource mode, topmost, expanded chat movement and corner placement on {} connected display(s).", before.displays.len());
}

// Run each interactive step exactly once. Only the DOM readiness conditions
// are polled. A missed WebView action must never be retried as a second save.
fn pet_step(window: &tauri::WebviewWindow, rx: &mpsc::Receiver<String>, step: &str, actions: &str) {
    let script = r#"(async () => {
        const emit = payload => window.__TAURI_INTERNALS__.invoke('plugin:event|emit', {
            event: 'bean-ui-check', payload,
        });
        const q = (selector, root=document) => root?.querySelector(selector);
        function check(value, message) { if (!value) throw Error(message); }
        const input = (selector, value) => {
            const node=q(selector);
            check(node && !node.disabled, 'Missing or disabled ' + selector);
            node.value=value;
            node.dispatchEvent(new Event('input', {bubbles:true}));
        };
        const click = (selector, root=document) => {
            const node=q(selector,root);
            check(node && !node.disabled && node.getClientRects().length, 'Unavailable ' + selector);
            node.click();
        };
        const until = async (test,label) => {
            const end=performance.now()+(label.startsWith('studio ')?240000:6000);
            while (!test()) {
                if (label.startsWith('studio ') && q('[data-send]:enabled') && q('.ws-log article:last-child')) {
                    throw Error('Incomplete ' + label + ' ' + q('.ws-log article:last-child').textContent.slice(-1800));
                }
                check(performance.now()<end, 'Timeout waiting for ' + label);
                await new Promise(resolve=>setTimeout(resolve,35));
            }
        };
        const pet = name => [...document.querySelectorAll('.pm-card')].find(item=>q('h2',item).textContent===name) ?? null;
        const active = name => pet(name)?.dataset.active==='true';
        try {
            __ACTIONS__
            await emit('pet-step-ok');
        } catch(error) {
            const errors = [...document.querySelectorAll('.ps-status, .toast, [role=alert], [data-chat-note]')];
            await emit('pet-step-failed ' + error.message + ' ' + errors.map(e=>e.textContent).join(' ').slice(0,400));
        }
    })()"#.replace("__ACTIONS__", actions);
    window.eval(script).unwrap();
    let result = rx
        .recv_timeout(Duration::from_secs(
            if step == "dragon project" || step == "designed choreography" {
                540
            } else {
                22
            },
        ))
        .unwrap_or_else(|error| panic!("WebView2 {step} did not finish: {error}"));
    assert_eq!(result, "\"pet-step-ok\"", "{step}: {result}");
    println!("WebView2 checked {step}.");
}

// On a single display the OS cannot report a real unplug. Split its work
// area into two test areas and deliver the corresponding Windows messages
// to the isolated pet. Use the real WebView2 controls and Tauri command path.
fn check_display_changes(pet: &tauri::WebviewWindow, rx: &mpsc::Receiver<String>) {
    use companion_window::test_displays::{notify, set, Change};
    use tauri::{LogicalSize, PhysicalSize};

    let monitor = pet.current_monitor().unwrap().unwrap();
    let area = monitor.work_area();
    let scale = monitor.scale_factor();
    let (x, y) = (area.position.x, area.position.y);
    let (w, h) = (area.size.width, area.size.height);
    let small = LogicalSize::new(320., 370.).to_physical::<u32>(scale);
    let preferred = LogicalSize::new(430., 470.);
    let normal: PhysicalSize<u32> = preferred.to_physical(scale);
    if w < small.width + normal.width + 24 || h < normal.height {
        println!("Work area too small for the additional two-screen fixture.");
        return;
    }
    let wide = w - small.width;
    let split = x + wide as i32;
    let first = ([x, y], [wide, h]);
    let second = ([split, y], [small.width, small.height]);
    set(pet, &[first, second]);
    let command = format!(
        "window.__TAURI_INTERNALS__.invoke('pet_desktop_update', {{action: {{kind:'placement',screen:[{split},{y}],size:[430,470],corner:'topRight'}}}})"
    );
    let place_small = || {
        pet_step(
            pet,
            rx,
            "placement on a constrained second work area",
            &format!("await {command};"),
        );
        wait_until(|| {
            pet.outer_position().is_ok_and(|p| [p.x, p.y] == [split, y])
                && pet.outer_size().unwrap() == small
        });
    };
    place_small();
    pet.set_position(tauri::PhysicalPosition::new(x, y))
        .unwrap();
    wait_until(|| pet.outer_position().unwrap() == area.position);
    notify(pet, Change::EndMove);
    wait_until(|| pet.outer_size().unwrap() == normal);
    place_small();
    pet_step(
        pet,
        rx,
        "open chat on the smaller screen",
        r#"
        click('[data-pet-panel=chat]');
        await until(()=>q('.bean-pet-chat textarea:enabled'),'chat composer');
        input('.bean-pet-chat textarea','unsent during screen removal');
    "#,
    );
    set(pet, &[first]);
    notify(pet, Change::Unplug);
    wait_until(|| {
        let p = pet.outer_position().unwrap();
        let size = pet.outer_size().unwrap();
        p.x >= x && p.x + size.width as i32 <= split && size.width > small.width
    });
    pet_step(
        pet,
        rx,
        "draft survival across a display change",
        r#"
        check(q('.bean-pet-chat textarea')?.value==='unsent during screen removal','Chat was reset');
        click('[data-close-chat]');
    "#,
    );
    let left = split - normal.width as i32;
    wait_until(|| pet.outer_position().unwrap().x == left && pet.outer_size().unwrap() == normal);
    // A vertical taskbar now consumes another 24 physical pixels.
    set(pet, &[([x, y], [wide - 24, h])]);
    notify(pet, Change::WorkArea);
    wait_until(|| {
        let state = pet.state::<AppState>();
        let db = state.connection.lock().unwrap();
        companion_position(&db) == Some((left - 24, y))
            && companion_window::saved_size(&db) == preferred
    });
    assert_eq!(pet.outer_position().unwrap().x, left - 24);
    pet_step(
        pet,
        rx,
        "rejection of a stale display selection",
        &format!("check(await {command}.then(()=>false,()=>true),'Removed display accepted');"),
    );
    // Reopen against the saved coordinates of a now missing display.
    companion_window::restore(pet, Some((split, y)), preferred).unwrap();
    wait_until(|| {
        pet.outer_position().unwrap().x == left - 24 && pet.outer_size().unwrap() == normal
    });
    set(pet, &[]);
    println!("Verified live display removal and taskbar changes using simulated work areas.");
}

const DRAGON: &str = r##"
    const api=window.__TAURI_INTERNALS__.invoke;
    check(document.querySelectorAll('.ws-rail nav [data-page]').length===5,'Navigation');
    click('[data-new]');
    await until(()=>q('.ws-compose textarea:enabled'),'composer');
    input('.ws-compose textarea','Create a cute dragon named Cinder with purple scales that flies, roars and breathes fire when I click its head. Add a 3D skeleton.');
    click('[data-send]');
    await until(()=>q('[data-history]')||q('[data-retry]'),'studio dragon');
    if(!q('[data-save]').getClientRects().length)click('[data-pane]');
    await until(()=>q('[data-save]:enabled')||q('[data-retry]')||q('[data-runtime-status]')?.textContent.includes('Error'),'dragon render');
    const activity=q('.ws-log').textContent;
    await until(()=>q('.ws-stage [data-proven=fly] canvas[data-rendered=yes]'),'live skinned 3D');
    const model=q('.ws-stage canvas');
    const gl=model.getContext('webgl2');
    check(gl?gl.getContextAttributes().alpha:model.getContext('2d').getImageData(0,0,1,1).data[3]===0,'3D canvas needs alpha');
    click('[data-compare]');
    check(!q('[data-retry]')&&q('.wyrm-wing')&&q('[data-attack=fire]')&&q('[data-sfx=roar]'),activity);
    check(q('[data-obj]')&&q('[data-wav]')&&q('[data-code]'),'missing files '+activity);
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches && !q('.low-resource')) {
      const body=q('.ws-stage [data-move=fly]');
      const hover=body?.getAnimations().find(a=>a.animationName==='wyrm-hover');
      const wings=q('.ws-stage .wyrm-wing')?.getAnimations().find(a=>a.animationName==='wyrm-beat');
      check(hover && wings && hover.effect.getKeyframes().length>1 && wings.effect.getKeyframes().length>1,'Flight keyframes are inactive');
      const first=hover.currentTime;
      await until(()=>hover.currentTime>first && hover.playState==='running','flight playback');
    }
      check(q('[data-gltf]')&&q('.studio-body[data-trigger=head]')&&q('.wyrm-head'),'rig or controller missing');
    if(__REQUIRE_STUDIO_MODELS__){
      check(q('[data-runtime]').textContent.includes('RIISHE')&&q('[data-png]') && !activity.includes('Used local phrase matching'),activity);
      check(activity.includes('Local code model'),activity);
    }
    if(!q('[data-save]').getClientRects().length)click('[data-pane]');
    click('[data-mesh]');
    const ctx=q('.ws-stage canvas').getContext('2d');
    check(ctx.getImageData(0,0,540,540).data.some(x=>x>0),'empty mesh');
    click('[data-pause]');
    check(q('.ws-stage.studio-paused canvas'),'rig pause');
    click('[data-pause]');
    click('[data-mesh]');
    click('[data-compare]');
    await until(()=>q('[data-save]:enabled'),'runtime ready after inspection');
    click('[data-save]');
    if(q('[data-confirm-design]')) click('[data-confirm-design]');
    click('dialog .ws-gold');
    await until(()=>q('[data-history]')?.selectedOptions[0]?.textContent.includes('Saved'),'approval');
    click('[data-page=home]');
    await until(()=>q('.ws-library [data-open]'),'session history');
    click('.ws-library [data-open]');
    await until(()=>q('.ws-compose textarea:enabled'),'restore');
    input('.ws-compose textarea',"Change the dragon's eyes to gold and make it fly faster.");
    click('[data-send]');
    await until(()=>qAllRevisions()===2,'studio revision');
    function qAllRevisions(){return q('[data-history]')?.options.length;}
    const [row]=await api('studio_list');
    const data=JSON.parse((await api('studio_load',{id:row.id})).data);
    const [a,b]=data.versions;
    check(a.concept===b.concept&&a.config.skin===b.config.skin&&b.config.eyeColor==='#e9b754'&&b.config.speed==='1.5','reuse and delta');
    check(a.files['companion.gltf'].task!==b.files['companion.gltf'].task,'rig refresh');
    if (__REQUIRE_STUDIO_MODELS__) {
      const image = Uint8Array.from(atob(data.images[a.concept].split(',')[1]), x=>x.charCodeAt(0));
      const list=new DataTransfer();
      list.items.add(new File([image],'concept.png',{type:'image/png'}));
      const file=q('.ws-compose input[type=file]');
      file.files=list.files;
      file.dispatchEvent(new Event('change',{bubbles:true}));
      await until(()=>q('[data-guide]'),'image consent');
      check(!q('[data-guide]').checked,'must opt in');
      click('[data-guide]');
      input('.ws-compose textarea','Repaint the concept with silver scales on a cream background.');
      click('[data-send]');
      await until(()=>qAllRevisions()===3 || q('[data-retry]'),'studio guided preview');
      const result=JSON.parse((await api('studio_load',{id:row.id})).data);
      const latest=result.versions[2];
      check(latest && result.turns.at(-1).guided && latest.concept!==a.concept &&
        result.images[latest.concept]!==data.images[a.concept] && !latest.imageKey, q('.ws-log').textContent);
    }
    const petRow=await api('pet_profile',{id:row.petId});
    check(petRow.name==='Cinder' && !petRow.config.speed,'unapproved edit');
    await api('pet_action',{id:row.petId,revision:petRow.revision,action:'activate',confirmation:null});
"##;

const ACTIVE_DRAGON: &str = r##"
    await until(()=>q('[data-name=Cinder] #floating-creature canvas[data-rendered=yes]'),'approved desktop model');
    const root=q('#floating-creature');
    check(!root.querySelector('img')&&root.dataset.runtime==='3d','Desktop did not mount a rig');
    click('[data-pet-panel=chat]');
    await until(()=>q('.bean-pet-chat textarea:enabled'),'active chat');
    const command=async(text,action)=>{
      input('.bean-pet-chat textarea',text);
      click('.bean-pet-chat [data-send]');
      await until(()=>root.dataset.lastAction===action && q('.bean-pet-chat textarea:enabled'),'command '+text);
    };
    await command('Fly around my screen','fly');
    await command('Now breathe blue fire','bluefire');
    await command('Wave then jump','jump');
    check(+root.dataset.actionSequence>=4,'Missing chained action');
    input('.bean-pet-chat textarea','List abilities');
    click('.bean-pet-chat [data-send]');
    await until(()=>q('.bean-pet-chat textarea:enabled')&&q('.bean-pet-chat').textContent.includes('No custom abilities saved yet.'),'per-pet abilities');
    const preview=await window.__TAURI_INTERNALS__.invoke('desktop_plan',{goal:'control '+JSON.stringify({verb:'guide',name:'Zoom'})+' then control '+JSON.stringify({verb:'type',name:'Search',value:'A then B'})});
    check(preview.modes.join(',')==='Guide,Assist'&&preview.steps.length===2&&preview.steps[1].includes('A then B'),'native desktop preview');
    await command('Let it fly behind the active window','fly');
    check(q('.bean-pet-chat').textContent.includes('Restored the pet after a three-second flight'),'background flight and restore');
    // Simulate approval for this one gesture in the disposable test profile.
    const originalConfirm=window.confirm;
    try {
        window.confirm=question=>question==='Save “gateway” → portal for Cinder on this device?';
        input('.bean-pet-chat textarea','Teach me gateway: make a little magic portal');
        click('.bean-pet-chat [data-send]');
        await until(()=>q('.bean-pet-chat textarea:enabled'),'teach gateway');
        check(q('.bean-pet-chat').textContent.includes('Saved “gateway”'),'save new ability '+q('.bean-pet-chat').textContent.slice(-380));
    } finally { window.confirm=originalConfirm; }
    click('[data-close-chat]');
    await until(()=>!q('.bean-pet-chat textarea'),'close before reloading ability');
    click('[data-pet-panel=chat]');
    await until(()=>q('.bean-pet-chat textarea:enabled'),'reopen saved pet');
    await command('Gateway','portal');
    click('[data-live-stop]');
    await until(()=>root.dataset.proven==='stop','interrupt movement');
    click('[data-close-chat]');
"##;

const CHOREOGRAPHY: &str = r##"
    const root=q('#floating-creature');
    click('[data-pet-panel=chat]');
    await until(()=>q('.bean-pet-chat textarea:enabled'),'choreography chat');
    const send=async text=>{
      input('.bean-pet-chat textarea',text);
      click('.bean-pet-chat [data-send]');
      await until(()=>q('.bean-pet-chat textarea:enabled'),'studio new motion '+text);
    };
    const confirmBefore=window.confirm;
    let previews=0;
    try {
      window.confirm=question=>{
        if(!question.startsWith('Save “ripple” → ')||!question.endsWith(' for Cinder on this device?'))return false;
        if(root.dataset.lastAction!=='custom')return false;
        previews++;
        return true;
      };
      click('.bean-pet-chat [data-abilities]');
      const mode=q('.companion-actions [name=mode]');
      mode.value='design';
      mode.dispatchEvent(new Event('change'));
      input('.companion-actions [name=cue]','ripple');
      input('.companion-actions [name=move]','sway while nodding twice');
      click('.companion-actions [type=submit]');
      check(q('.bean-pet-chat textarea').value==='Design a move called ripple: sway while nodding twice'&&previews===0,'ability editor must only prepare a draft');
      await send(q('.bean-pet-chat textarea').value);
      check(previews===1&&q('.bean-pet-chat').textContent.includes('Saved “ripple”'),'preview before approval '+q('.bean-pet-chat').textContent.slice(-220));
    } finally {window.confirm=confirmBefore;}
    const before=Number(root.dataset.actionSequence);
    await send('ripple');
    check(root.dataset.lastAction==='custom'&&Number(root.dataset.actionSequence)===before+1,'replay numeric pose track');
    if (__REQUIRE_STUDIO_MODELS__) {
      await send('Design a new gesture: a slow sideways dip with the head lowered and a gently raised paw');
      check(root.dataset.lastAction==='custom'&&Number(root.dataset.actionSequence)===before+2,'local RIISHE motion proposal did not render '+q('.bean-pet-chat [data-turns]').textContent.slice(-300));
    }
    click('[data-close-chat]');
"##;

const FOX_CORRECTION: &str = r##"
    const api=window.__TAURI_INTERNALS__.invoke;
    const [row]=await api('studio_list');
    const petRow=await api('pet_profile',{id:row.petId});
    function qAllRevisions(){return q('[data-history]')?.options.length;}
    check(JSON.parse(petRow.config.abilities).items.some(a=>a.name==='gateway'&&a.steps.join()==='portal'),'saved ability missing from profile');
    check(JSON.parse(petRow.config.abilities).items.some(a=>a.name==='ripple'&&a.steps[0].startsWith('@1/')),'missing numeric keyframes');
    await api('pet_action',{id:row.petId,revision:petRow.revision,action:'delete',confirmation:petRow.name});
    check(!(await api('studio_list')).length,'project cleanup');
    localStorage.setItem('bean.default.routing','rules');
    click('[data-new]');
    await until(()=>q('.ws-compose textarea:enabled'),'new fox');
    input('.ws-compose textarea','Create a small midnight-blue cosmic fox with cyan eyes, golden stars across its body and a galaxy-patterned tail. No scarf, no kitten, no sound.');
    click('[data-send]');
    await until(()=>q('[data-history]')||q('[data-retry]'),'studio fox');
    check(q('.ws-stage [data-subject=Fox] .fox-iris[fill="#00e6ff"]')&&q('.ws-stage [data-pattern=Galaxy]')&&q('.ws-stage [data-markings=Stars]')&&!q('[data-wav]')&&!q('[data-obj]'),q('.ws-log').textContent);
    check(q('.ws-log [data-requirement=subject][data-check=COMPLETED]')&&q('[data-save]:enabled'),q('.ws-log').textContent);
    check(q('.ws-stage [data-joint]') && !q('.ws-stage img'),'Expected an articulated fox');
    input('[data-clip-test]','wave');
    q('[data-clip-test]').dispatchEvent(new Event('change',{bubbles:true}));
    await until(()=>q('.ws-stage [data-proven=wave]'),'preview wave');
    click('[data-reject]');
    await until(()=>q('[data-send]:enabled')&&!q('[data-reject]'),'reject');
    check(q('[data-save]:disabled'),'Cannot save rejected art');
    input('.ws-compose textarea','Change only the eyes to gold');
    click('[data-send]');
    await until(()=>qAllRevisions()===2,'studio eye correction');
    const [fox]=await api('studio_list');
    const project=JSON.parse((await api('studio_load',{id:fox.id})).data);
    const [rejected,corrected]=project.versions;
    check(rejected.rejected&&rejected.config.eyeColor==='#00e6ff'&&corrected.config.eyeColor==='#e9b754','rejection history');
    check(JSON.stringify({...rejected.config,eyeColor:'#e9b754'})===JSON.stringify(corrected.config),'eyes only');
    input('.ws-compose textarea','Make it better');
    click('[data-send]');
    await until(()=>q('[data-send]:enabled')&&q('.ws-log [data-check="NEEDS USER INPUT"]'),'clarification');
    check(qAllRevisions()===2,'Ambiguous change applied');
    input('.ws-compose textarea','Keep the body color unchanged and change the eyes to emerald');
    click('[data-send]');
    await until(()=>qAllRevisions()===3,'studio protected color revision');
    check(q('.ws-stage .fox-iris[fill="#50c878"]') && q('.ws-stage .fox-torso[fill="#191970"]'),'Protected body or requested eyes changed');
    input('.ws-compose textarea','Make the eyes both cyan and gold, no cyan eyes');
    click('[data-send]');
    await until(()=>q('[data-send]:enabled'),'conflicting colors');
    check(qAllRevisions()===3,'Contradictory instruction created a replacement');
    input('.ws-compose textarea','Add a moonstone brooch');
    click('[data-send]');
    await until(()=>q('[data-send]:enabled'),'unmapped feature');
    check(qAllRevisions()===3,'Unrecognized detail replaced the draft');
    const [remaining]=await api('studio_list');
    await api('studio_delete',{id:remaining.id,revision:remaining.revision});
    localStorage.removeItem('bean.default.routing');
"##;

const CREATE_PET: &str = r#"
    click('.sidebar [data-page=pets]');
    await until(()=>active('Kumo'), 'existing companion');
    click('[data-create-pet]');
    input('[data-key=name]', 'Pico');
    input('[data-key=appearanceBrief]', 'Small blue robot with cyan eyes and headphones');
    click('[data-action=interpret]');
    check(q('[data-key=species]').value==='Robot' && q('.ps-figure svg'), 'Description or preview failed');
    click('[data-tab=Personality]');
    input('[data-key=personality]', 'Funny');
    input('[data-key=greeting]', 'Hello from Pico');
    click('[data-tab=Artwork]');

    // Create a temporary transparent PNG in memory and pass it through the
    // real file input. No filesystem, clipboard or upload service is involved.
    const canvas=document.createElement('canvas');
    canvas.width=32;
    canvas.height=32;
    canvas.getContext('2d').fillRect(3,8,10,16);
    canvas.getContext('2d').fillRect(20,9,9,15);
    const png=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    const files=new DataTransfer();
    files.items.add(new File([png],'pico.png',{type:'image/png'}));
    const upload=q('.pet-studio input[type=file]');
    upload.files=files.files;
    upload.dispatchEvent(new Event('change',{bubbles:true}));
    await until(()=>q('.ps-proposal:not([hidden]) [data-action=apply]:enabled'),'PNG review');
    check(q('[data-action=save]').disabled,'Unreviewed image was saveable');
    click('[data-action=apply]');
    await until(()=>q('.ps-figure img')?.naturalWidth===32,'artwork preview');
    input('[data-key=frames]','2');
    click('[data-action=save]');
    await until(()=>pet('Pico') && active('Kumo'),'new and existing profiles');
    check(q('p',pet('Pico')).textContent==='Funny','Incorrect personality');
    click('[data-do=activate]',pet('Pico'));
    await until(()=>active('Pico') && pet('Kumo') && !active('Kumo'),'activation');
"#;

const CHECK_TOOLBAR: &str = r#"
    await until(()=>q('#floating-creature[data-proven] canvas[data-frame]'),'floating transparent sheet');
    const sprite=q('#floating-creature canvas');
    const alpha=sprite.getContext('2d').getImageData(0,0,16,32).data;
    check(sprite.width===16&&sprite.height===32&&alpha[3]===0&&alpha.some((x,i)=>i%4===3&&x===255),'sprite alpha or proportions');
    await until(()=>q('html.low-resource'),'low-resource preference after loading another pet');
    const creature=q('#floating-creature');
    check(!creature.getAnimations({subtree:true}).some(animation=>animation.playState==='running'),
          'Low-resource mode left an animation running');
    const collapsedWidth=innerWidth;
    const visible = selector => {
        const element=q(selector);
        const {x,y,width,height}=element.getBoundingClientRect();
        check(width>0 && height>0 && x>=-1 && y>=-1 && x+width<=innerWidth+1 && y+height<=innerHeight+1 &&
              element.contains(document.elementFromPoint(x+width/2,y+height/2)),
              'Clipped or obstructed ' + selector + ' at ' + [x,y,width,height] + ' on ' + [innerWidth,innerHeight]);
    };
    for(const tool of ['chat','voice','alerts','settings','hide']) visible('[data-pet-panel='+tool+']');
    visible('#floating-creature');
    check(q('[data-profile-menu=pet-delete]'),'Missing profile deletion');
    click('[data-pet-panel=chat]');
    await until(()=>q('.bean-pet-chat [data-options]:enabled'),'personal chat');
    visible('.bean-pet-chat [data-options]');
    visible('.bean-pet-chat textarea');
    check(q('.bean-pet-chat header strong').textContent==='Pico','Unexpected chat owner');
    check(q('.pet-transcript').textContent.includes('Hello from Pico'),'Missing saved greeting');
    const sendMotion=async (text)=>{
      input('.bean-pet-chat textarea',text);
      click('.bean-pet-chat [data-send]');
      await until(()=>q('.bean-pet-chat [data-send]:enabled'),'runtime command '+text);
    };
    await sendMotion('Follow my mouse and teleport');
    check(!creature.dataset.lastAction,'Unhandled plan moved the pet');
    click('[data-live-pause]');
    check(creature.classList.contains('studio-paused'),'pause not applied');
    click('[data-live-stop]');
    check(!creature.classList.contains('studio-paused'),'stop did not release pause');
    click('[data-close-chat]');
    click('[data-pet-panel=voice]');
    await until(()=>q('.bean-pet-chat [data-mode][aria-pressed=true]:enabled'),'turn-based voice');
    check(!q('[data-mic]').hidden, 'Missing microphone controls');
    click('[data-options]');
    input('.pet-preferences [name=voice]', 'f3');
    input('.pet-preferences [name=rate]', '155');
    click('.pet-preferences [type=submit]');
    await until(()=>q('.pet-preferences[hidden]') && q('.bean-pet-chat [data-options]:enabled'),'voice settings save');
    click('[data-close-chat]');
    click('[data-pet-panel=alerts]');
    await until(()=>q('.pm-note p time'),'personal activity');
    click('.pm-note button');
    await until(()=>Math.abs(innerWidth-collapsedWidth)<=1,'collapsed pet');
"#;

const ARCHIVE_AND_DELETE: &str = r#"
    // Reopen after the floating window wrote a new settings revision.
    click('.sidebar [data-page=pets]');
    await until(()=>active('Pico') && pet('Kumo'),'reopened manager');
    click('summary',pet('Pico'));
    click('[data-do=archive]',pet('Pico'));
    await until(()=>active('Kumo') && q('[data-do=restore]',pet('Pico')),'archived profile and fallback');
    click('[data-do=restore]',pet('Pico'));
    await until(()=>q('[data-do=chat]',pet('Pico')),'restored profile');
    click('[data-do=chat]',pet('Pico'));
    await until(()=>q('.bean-pet-chat [data-options]:enabled'),'restored conversation');
    click('[data-options]');
    check(q('.pet-preferences [name=voice]').value==='f3' && q('.pet-preferences [name=rate]').value==='155',
          'Archive changed voice settings');
    click('[data-close-chat]');
    await until(()=>pet('Pico'),'restored card');
    const remove = () => click('[data-do=delete]',pet('Pico'));
    click('summary',pet('Pico'));
    remove();
    check(q('dialog[open] .pm-art img') && q('dialog[open] h2').textContent.includes('Pico'),'Missing delete preview');
    input('dialog[open] input','Kumo');
    check(q('dialog[open] .danger').disabled,'Wrong name enabled deletion');
    click('dialog[open] [data-cancel]');
    await until(()=>!q('dialog'),'cancel');
    check(pet('Pico') && active('Kumo'),'Cancel lost an identity');
    remove();
    input('dialog[open] input','Pico');
    click('dialog[open] .danger');
    await until(()=>!q('dialog') && active('Kumo') && !pet('Pico') && q('.pm-count')?.textContent.startsWith('1 '),
                'only Kumo remaining');
"#;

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
            check_desktop_preferences(&handle, &main, &pet);
            pet_step(
                &main,
                &rx,
                "creation, PNG import and activation",
                CREATE_PET,
            );
            probe(
                &pet,
                r#"if(document.querySelector('[data-name=Pico] [data-pet-panel=chat]')) window.__TAURI_INTERNALS__.invoke('plugin:event|emit',{event:'bean-ui-check',payload:'pico-ready'});"#,
                "pico-ready",
            );
            pet_step(
                &pet,
                &rx,
                "pet chat, voice controls and notifications",
                CHECK_TOOLBAR,
            );
            check_display_changes(&pet, &rx);
            pet_step(
                &main,
                &rx,
                "archive, restore, cancellation and scoped removal",
                ARCHIVE_AND_DELETE,
            );
            probe(
                &pet,
                r#"if(document.querySelector('[data-name=Kumo] [data-pet-panel=chat]')) window.__TAURI_INTERNALS__.invoke('plugin:event|emit',{event:'bean-ui-check',payload:'kumo-restored'});"#,
                "kumo-restored",
            );
            let models = std::env::var_os("BEAN_STUDIO_MODELS").is_some();
            let dragon = DRAGON.replace(
                "__REQUIRE_STUDIO_MODELS__",
                if models { "true" } else { "false" },
            );
            pet_step(&main, &rx, "dragon project", &dragon);
            pet_step(
                &pet,
                &rx,
                "approved 3D character and live chat actions",
                ACTIVE_DRAGON,
            );
            let choreography = CHOREOGRAPHY.replace(
                "__REQUIRE_STUDIO_MODELS__",
                if models { "true" } else { "false" },
            );
            pet_step(&pet, &rx, "designed choreography", &choreography);
            pet_step(
                &main,
                &rx,
                "articulated fox and corrections",
                FOX_CORRECTION,
            );
            if models {
                println!(
                    "Verified local RIISHE planning, LAXII concept and GIFTZ rule generation."
                );
            }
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
    let db = open_database(tmp.path()).unwrap();
    let survivors = read_companions(&db).unwrap();
    assert_eq!(survivors.len(), 1);
    assert!(survivors[0].is_active && survivors[0].name == "Kumo");
    assert_eq!(
        db.query_row("SELECT COUNT(*) FROM companions", [], |r| r
            .get::<_, i64>(0))
            .unwrap(),
        1
    );
    assert!(!db
        .prepare("PRAGMA foreign_key_check")
        .unwrap()
        .exists([])
        .unwrap());
}
