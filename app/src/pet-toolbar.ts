import { invoke } from "@tauri-apps/api/core";
import { bindPetDrag } from "./pet-desktop";
import { petArt } from "./pet-art";
import { mountPetChat } from "./pet-chat";
import { livingSession } from "./living-session";
import { controlAgent } from "./agent-bridge";
import { readPet, savePet } from "./pet-manager";
import { isHeadClick, playTrack, stopSound, triggerEffect } from "./studio-effects";

const icons = {
  chat: "M3 4h18v13H9l-6 4z M7 9h10M7 13h6",
  voice:"M9 6a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0z M5 11a7 7 0 0 0 14 0M12 18v4",
  alerts:"M4 17h16l-2-3V9a6 6 0 0 0-12 0v5z M10 20a2 2 0 0 0 4 0",
  settings:"M3 7h6m5 0h7M3 17h10m5 0h3M9 5h5v4H9zM13 15h5v4h-5z",
  hide:"M2 12q10-14 20 0-10 14-20 0M3 3l18 18",
};
type Tool = keyof typeof icons;
let firstMount = true;

export async function bindPetToolbar(surface:HTMLElement, report:(message:string)=>void){
  const button=(selector:string)=>surface.querySelector<HTMLButtonElement>(selector)!;
  const id=surface.dataset.companionId!;
  const creature=button("#floating-creature");
  bindPetDrag(creature);
  let pet=await readPet(id);
  if(!surface.isConnected || !pet.isActive || pet.archived) return;
  const menu=surface.querySelector<HTMLElement>(".companion-menu-items")!;
  if (pet.config.trigger === "head") {
    // After the native drag guard, before chat and mood handlers can replace the artwork.
    creature.addEventListener("click", event => {
      if (!isHeadClick(event, creature)) return;
      event.stopImmediatePropagation();
      triggerEffect(creature);
    }, true);
    const test = document.createElement("button");
    test.type = "button";
    test.textContent = "Test head reaction";
    test.onclick = () => triggerEffect(creature);
    menu.prepend(test);
  }
  if (pet.config.danceOnBeat === "yes") {
    const pick = document.createElement("input");
    pick.type = "file";
    pick.accept = "audio/*";
    pick.hidden = true;
    const music = document.createElement("button");
    music.type = "button";
    music.textContent = "Play local music…";
    music.onclick = () => pick.click();
    pick.onchange = async () => {
      const file = pick.files?.[0];
      pick.value = "";
      if (!file) return;
      music.textContent = "Stop music";
      music.onclick = stopSound;
      try {
        await playTrack(file);
      } catch (error) {
        report(String(error));
      } finally {
        music.textContent = "Play local music…";
        music.onclick = () => pick.click();
      }
    };
    menu.prepend(music, pick);
  }
  const row=surface.querySelector<HTMLElement>(".agent-actions")!;
  const source=surface.querySelector<HTMLElement>("[data-art-source]")!;
  const custom=!!pet.config.species || !!pet.image;
  if(custom)source.textContent=pet.image?"Imported":"Studio";
  const bubble=surface.querySelector<HTMLElement>("#companion-bubble")!;
  if(pet.config.greeting)bubble.textContent=pet.config.greeting;
  const label=surface.querySelector<HTMLElement>("[data-task-label]")!;
  const live=custom && typeof livingSession==="function" ? livingSession(creature,pet,msg=>{label.textContent=msg;bubble.textContent=msg;},surface):undefined;
  let voiceState="";
  const draw=()=>{
    const mood=surface.dataset.mood;
    const state=voiceState || (mood==="sleeping" || mood==="excited" || mood==="happy" ? mood :
      mood==="curious" ? "listening" : mood==="comfort" ? "happy" : "idle");
    if(live) {live.state(state);return;}
    if(custom && creature.querySelector(".pet-art")?.getAttribute("data-state")!==state){
      creature.innerHTML=petArt(pet,state);
    }
  };
  draw();
  // Native settings changes reload the same window. Only greet at initial startup.
  if (firstMount) {
    firstMount=false;
    const navigation=performance.getEntriesByType?.("navigation")[0] as PerformanceNavigationTiming|undefined;
    if (live && navigation?.type!=="reload" && surface.dataset.mood!=="sleeping")
      void live.launch().catch(error=>report(String(error)));
  }
  const moodObserver=new MutationObserver(draw);
  moodObserver.observe(surface,{attributes:true,attributeFilter:["data-mood"]});
  const panel=document.createElement("section");
  panel.className="pm-panel";
  panel.hidden=true;
  surface.append(panel);
  let cleanup:(()=>void)|undefined;
  let request=0;
  function state(value:string) {
    voiceState=value==="idle"?"":value;
    label.textContent=voiceState || "Ready";
    surface.dataset.task=voiceState || "idle";
    draw();
  }
  function close(){
    request++;
    cleanup?.();
    cleanup=undefined;
    panel.replaceChildren();
    panel.hidden=true;
    surface.classList.remove("pm-open");
    state("");
    void invoke("set_companion_layout",{expanded:false,side:"auto"}).catch(e=>report(String(e)));
  }
  const showMain=(page:string)=>invoke("open_main_window",{page}).catch(e=>report(String(e)));
  if(live){
    const tools=document.createElement("div");
    tools.className="living-tools";
    tools.innerHTML='<button data-live-pause aria-pressed="false">Pause</button><button data-live-stop>Stop</button>';
    source.hidden=true;
    source.after(tools);
    const pause=button("[data-live-pause]");
    pause.onclick=()=>{
      const value=!live.isPaused();
      label.textContent=live.pause(value);
      pause.textContent=value?"Resume":"Pause";
      pause.setAttribute("aria-pressed",String(value));
      controlAgent(value?"pause":"resume");
    };
    button("[data-live-stop]").onclick=()=>{
      panel.querySelector<HTMLButtonElement>("[data-stop-chat]:not([hidden])")?.click();
      label.textContent=live.stop();
      pause.textContent="Pause";
      pause.setAttribute("aria-pressed","false");
      void invoke("desktop_stop").catch(()=>{});
    };
  }
  async function click(tool:Tool){
    if(tool==="settings")return showMain("pet-settings");
    if(tool==="hide"){
      const current=await readPet(id);
      await invoke("pet_action",{id,revision:current.revision,action:"hide",confirmation:null});
      return;
    }
    if(surface.classList.contains("cloud-open")){
      report("Close Imagination Cloud first.");
      return;
    }
    const mode=panel.querySelector<HTMLButtonElement>(".bean-pet-chat [data-mode]");
    if(mode && (tool==="chat" || tool==="voice")){
      if(mode.getAttribute("aria-pressed")!==String(tool==="voice")){
        if(mode.disabled){ report("Finish or stop the current turn first."); return; }
        mode.click();
      }
      panel.querySelector<HTMLElement>(tool==="chat" ? "textarea" : "[data-mic]")?.focus();
      return;
    }
    if(!surface.querySelector<HTMLElement>("#voice-sheet")!.hidden)button("[data-voice-close]").click();
    const key=++request;
    cleanup?.();
    cleanup=undefined;
    const next=await readPet(id);
    if(key!==request || !next.isActive || next.archived)return;
    pet=next;
    live?.update(next);
    const side=await invoke<string>("set_companion_layout",{expanded:true,side:"auto"});
    if(key!==request)return;
    surface.dataset.pmSide=side;
    surface.classList.add("pm-open");
    panel.hidden=false;
    state("");
    if(tool!=="alerts"){
      cleanup=mountPetChat(panel,pet,tool==="voice",state,async draft=>{
        pet=await savePet(draft);
        live?.update(pet);
        return pet;
      },close,live);
      return;
    }
    panel.innerHTML='<div class="pm-note"><header><strong>Notifications</strong><button aria-label="Close notifications">×</button></header><div></div></div>';
    panel.querySelector("button")!.onclick=close;
    const feed=panel.querySelector(".pm-note>div")!;
    const items=await invoke<[string,string][]>("pet_notifications",{id});
    if(!items.length)feed.textContent="No recent activity yet.";
    for(const [summary,date] of items){
      const entry=document.createElement("p");
      entry.textContent=summary;
      const time=document.createElement("time");
      time.dateTime=date;
      time.textContent=new Date(date).toLocaleString();
      entry.append(time);
      feed.append(entry);
    }
  }
  // Keep the standalone voice and workspace assistant in More, separate from
  // this pet's personal conversation and local memory setting.
  const legacy=button("[data-chat]");
  legacy.hidden=true;
  menu.append(legacy);
  const voice=button("[data-voice]");
  voice.textContent="Standalone voice tools";
  const stop=button("[data-stop]");
  stop.textContent="Stop workspace task";
  menu.append(voice,stop);
  for(const selector of ["[data-cloud-toggle]","[data-voice]","[data-through]"]){
    button(selector).addEventListener("click",()=>{if(!panel.hidden)close();},true);
  }
  const more=row.querySelector(".window-controls")!;
  for(const tool of Object.keys(icons) as Tool[]){
    const b=document.createElement("button");
    b.type="button";
    b.dataset.petPanel=tool;
    b.title={chat:"Chat",voice:"Voice",alerts:"Notifications",settings:"Pet settings",hide:"Hide"}[tool];
    b.setAttribute("aria-label",b.title);
    b.innerHTML=`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[tool]}"/></svg>${tool==="settings"?"Edit":tool==="alerts"?"Inbox":b.title}`;
    b.onclick=()=>void click(tool).catch(e=>report(String(e)));
    row.insertBefore(b,more);
  }
  for(const [page,text] of [["create","Companion Studio"],["pets","Pet Manager"],["pet-settings","Pet settings"],["pet-delete","Delete Pet"]]){
    const item=document.createElement("button");
    item.textContent=text;
    item.dataset.profileMenu=page;
    item.onclick=()=>void showMain(page);
    menu.append(item);
  }
  function escape(e:KeyboardEvent){if(e.key==="Escape"){live?.stop();if(!panel.hidden)close();}}
  document.addEventListener("keydown",escape);
  const removed=new MutationObserver(()=>{if(!surface.isConnected)dispose();});
  removed.observe(document.body,{childList:true,subtree:true});
  function dispose(){
    removed.disconnect();moodObserver.disconnect();
    document.removeEventListener("keydown",escape);
    window.removeEventListener("beforeunload",dispose);
    cleanup?.();live?.dispose();
  }
  window.addEventListener("beforeunload",dispose,{once:true});
}
