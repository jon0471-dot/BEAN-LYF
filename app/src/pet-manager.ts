import { invoke } from "@tauri-apps/api/core";
import { petArt } from "./pet-art";
import { mountStudio } from "./pet-studio";
import { mountPetChat } from "./pet-chat";
import { livingSession } from "./living-session";
import { mountDesktopSettings } from "./pet-desktop";
import type { PetProfile } from "./pet-types";
import "./pet-manager.css";

type Pet = PetProfile;
export type Destination = "manager" | "create" | "edit" | "delete" | "desktop";
const esc = (text:string) => text.replaceAll("&", "&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;");
export const readPet = (id: string) => invoke<Pet>("pet_profile",{id});
export const savePet = (draft: Pet) => invoke<Pet>("pet_save",{draft});
const action = (pet:Pet, action:string, confirmation?:string) =>
  invoke<boolean>("pet_action", {id:pet.id, revision:pet.revision, action, confirmation:confirmation ?? null});

export function freshPet():Pet {
  return {id:"",revision:0,name:"",appearance:"",personality:"Friendly",accent:"#a0dfd5",
    image:null,config:{},hidden:false,archived:false,isActive:false};
}

function art(pet:Pet) {
  const preset = pet.id.startsWith("builtin-") ? pet.id.slice(8) : pet.config.preset;
  if (!pet.config.species && !pet.image && /^(beryl|pip|kumo|lumi|moss|nova|nori|taffy|cinder|puddle|pebble|orbit|fable|coral)$/.test(preset)) {
    return `<img src="/creatures/${preset}.svg" alt="">`;
  }
  return petArt(pet);
}

async function loadOriginal(node: HTMLElement, pet:Pet) {
  if (pet.config.species || pet.image) return;
  const portrait = await invoke<{dataUri:string}|null>("portrait_preview",{companionId:pet.id}).catch(()=>null);
  if (!node.isConnected || !portrait?.dataUri.startsWith("data:image/png;base64,")) return;
  const image = document.createElement("img");
  image.src=portrait.dataUri;
  image.alt=pet.name;
  node.replaceChildren(image);
}

type Report = (text:string)=>void;
function dialog(body:string) {
  const modal = document.createElement("dialog");
  modal.className="pm-modal";
  modal.innerHTML=body;
  document.body.append(modal);
  modal.addEventListener("close",()=>modal.remove(),{once:true});
  modal.querySelector("[data-cancel]")?.addEventListener("click",()=>modal.close());
  modal.showModal();
  return modal;
}

function removeDialog(pet:Pet, done:(clean:boolean)=>Promise<void>) {
  const modal = dialog(`<div class="pm-art">${art(pet)}</div><h2>Delete ${esc(pet.name)}?</h2>
    <p>This permanently removes this pet’s identity, settings, chat history, diary, private image copy and owned portraits. Original uploads, shared assets, existing backups and other pets stay intact.</p>
    <p>To keep everything for later, use Archive in Pet Manager.</p>
    <form><label>Type <strong>${esc(pet.name)}</strong> to confirm<input autocomplete="off" maxlength="96" required></label>
    <p role="alert"></p><footer><button type="button" data-cancel>Cancel</button><button type="submit" class="danger" disabled>Delete Permanently</button></footer></form>`);
  void loadOriginal(modal.querySelector(".pm-art")!,pet);
  const form=modal.querySelector("form")!;
  const input=form.querySelector("input")!;
  const submit=form.querySelector<HTMLButtonElement>('[type="submit"]')!;
  input.oninput=()=>{submit.disabled=input.value!==pet.name;};
  form.onsubmit=async event=>{
    event.preventDefault();
    if(submit.disabled || input.value!==pet.name) return;
    submit.disabled=true;
    input.disabled=true;
    const cancel=form.querySelector<HTMLButtonElement>("[data-cancel]")!;
    cancel.disabled=true;
    modal.oncancel=e=>e.preventDefault();
    try {
      const clean=await action(pet,"delete",input.value);
      modal.close();
      await done(clean);
    } catch(error){
      form.querySelector("[role=alert]")!.textContent=String(error);
      cancel.disabled=input.disabled=submit.disabled=false;
      modal.oncancel=null;
    }
  };
  input.focus();
}

function renameDialog(pet:Pet,save:(updated:Pet)=>Promise<void>) {
  const modal=dialog(`<h2>Rename ${esc(pet.name)}</h2><form><label>New name<input maxlength="48" autocomplete="off" required></label>
    <p role="alert"></p><footer><button type="button" data-cancel>Cancel</button><button type="submit">Rename</button></footer></form>`);
  const input=modal.querySelector("input")!;
  input.value=pet.name;
  input.select();
  modal.querySelector("form")!.onsubmit=async event=>{
    event.preventDefault();
    const button=modal.querySelector<HTMLButtonElement>('[type="submit"]')!;
    if(button.disabled) return;
    button.disabled=true;
    try {await save({...pet,name:input.value.trim()});modal.close();}
    catch(error){modal.querySelector("[role=alert]")!.textContent=String(error);button.disabled=false;}
  };
}

function card(pet:Pet) {
  const button=(key:string,text:string)=>`<button type="button" data-do="${key}">${text}</button>`;
  const status=pet.archived?"Archived":pet.hidden?"Hidden":pet.isActive?"Active":"Available";
  return `<article class="pm-card" data-active="${pet.isActive}" style="--pm-accent:${/^#[a-fA-F0-9]{6}$/.test(pet.accent)?pet.accent:"#a0dfd5"}">
    <div class="pm-stage"><div class="pm-art">${art(pet)}</div><span>${status}</span></div>
    <h2>${esc(pet.name)}</h2><p>${esc(pet.personality)}</p>
    <div class="pm-row">${pet.archived?button("restore","Restore"):(
      (pet.isActive?button("desktop","Show on desktop"):button("activate","Make active"))+
      button("chat","Chat")+button("edit","Pet settings")
    )}</div>
    <details><summary>Profile options</summary><div class="pm-row">
      ${pet.archived?"":button("rename","Rename")+button("duplicate","Duplicate")+button("portraits","Portrait tools")+
      (pet.isActive?button("deactivate","Deactivate"):"")+button(pet.hidden?"show":"hide",pet.hidden?"Unhide":"Hide")+button("archive","Archive Pet")}
      ${button("delete","Delete Pet")}</div></details></article>`;
}

export function mountManager(host:HTMLElement, go:Destination, refresh:()=>Promise<void>, toast:Report) {
  let page=0;
  let sequence=0;
  let disposeChat:(()=>void)|undefined;
  function cleanup(){
    sequence++;
    disposeChat?.();
    disposeChat=undefined;
  }
  const fail=(error:unknown)=>toast(String(error));
  async function finish(text:string){
    toast(text);
    try { await refresh(); } catch(error){fail(error);}
    if(host.isConnected) await list();
  }
  async function save(draft:Pet) {
    const saved=await savePet(draft);
    await finish(`${saved.name} saved on this device.`);
  }
  function remove(pet:Pet){
    removeDialog(pet,clean=>finish(clean?`${pet.name} was permanently deleted.`:"Pet records deleted. Verified artwork cleanup will retry on restart."));
  }
  function editor(pet:Pet){
    cleanup();
    host.replaceChildren();
    mountStudio(host,pet,save,()=>void list(),pet.id?()=>remove(pet):undefined);
  }
  function desktop(){
    cleanup();
    host.replaceChildren();
    mountDesktopSettings(host,()=>void list());
  }
  function chat(pet:Pet) {
    cleanup();
    host.innerHTML=`<div class="pm-chat"><div class="pm-art">${art(pet)}</div><section></section></div>`;
    const picture=host.querySelector<HTMLElement>(".pm-art")!;
    void loadOriginal(picture,pet);
    const live=(pet.config.species||pet.image)&&typeof livingSession==="function" ? livingSession(picture,pet,msg=>picture.title=msg):undefined;
    const close=mountPetChat(host.querySelector("section")!,pet,false,
      state=>{if(live)live.state(state);else if(pet.config.species || pet.image)picture.innerHTML=petArt(pet,state);},
      async draft=>{
        const saved=await savePet(draft);
        live?.update(saved);
        return saved;
      },()=>void list(),live);
    disposeChat=()=>{close();live?.dispose();};
  }
  async function run(pet:Pet,key:string){
    if(key==="edit") return editor(pet);
    if(key==="delete") return remove(pet);
    if(key==="chat") return chat(pet);
    if(key==="rename") return renameDialog(pet,save);
    if(key==="portraits") {
      host.dispatchEvent(new CustomEvent("bean-pet-portraits",{bubbles:true,detail:pet.id}));
      return;
    }
    if(key==="duplicate") {
      const copy={...pet,id:"",revision:0,isActive:false,hidden:false,archived:false,
        name:Array.from(pet.name).slice(0,41).join("")+" copy",config:{...pet.config}};
      delete copy.config.abilities; // Approval belongs to the original companion.
      if(!pet.image && !pet.config.species){
        const preview=await invoke<{dataUri:string}|null>("portrait_preview",{companionId:pet.id});
        if(preview) copy.image=preview.dataUri;
        else if(/^builtin-(beryl|pip|kumo|lumi|moss|nova|nori|taffy|cinder|puddle|pebble|orbit|fable|coral)$/.test(pet.id)) copy.config.preset=pet.id.slice(8);
      }
      return save(copy);
    }
    if(key==="desktop"){
      await invoke("open_companion_window");
      return finish(`${pet.name} is on your desktop.`);
    }
    await action(pet,key);
    const labels: Record<string,string>={activate:"is active",deactivate:"was deactivated",hide:"is hidden",show:"is available",archive:"was archived",restore:"was restored"};
    await finish(`${pet.name} ${labels[key]}.`);
  }
  async function list(){
    cleanup();
    const token=sequence;
    host.innerHTML=`<div class="pm"><header><div><span class="eyebrow">YOUR LITTLE UNIVERSE</span><h1>Pet <em>Manager.</em></h1></div>
      <div class="pm-row"><button data-desktop-options>Desktop settings</button><button class="pm-add" data-create-pet>＋ Create Pet Studio</button></div></header>
      <p class="pm-count" role="status">Loading your local pets…</p><div class="pm-grid"></div><footer></footer></div>`;
    host.querySelector<HTMLButtonElement>("[data-create-pet]")!.onclick=()=>editor(freshPet());
    const prefs=host.querySelector<HTMLButtonElement>("[data-desktop-options]")!;
    prefs.hidden=!/Windows/i.test(navigator.userAgent);
    prefs.onclick=desktop;
    const count=host.querySelector(".pm-count")!;
    try{
      const ids=await invoke<string[]>("pet_ids");
      const pages=Math.max(1,Math.ceil(ids.length/6));
      page=Math.min(page,pages-1);
      if(token!==sequence || !host.isConnected)return;
      count.textContent=ids.length?`${ids.length} saved on this device · Page ${page+1} of ${pages}`:"Your first pet starts with a sketch, a description or an image. Open Create Pet Studio to begin.";
      const grid=host.querySelector<HTMLElement>(".pm-grid")!;
      for(const id of ids.slice(page*6,page*6+6)){
        const pet=await readPet(id);
        if(token!==sequence || !host.isConnected)return;
        const template=document.createElement("template");
        template.innerHTML=card(pet);
        const item=template.content.firstElementChild as HTMLElement;
        grid.append(item);
        void loadOriginal(item.querySelector(".pm-art")!,pet);
        item.querySelectorAll<HTMLButtonElement>("button").forEach(btn=>{
          btn.onclick=async()=>{
            btn.disabled=true;
            try{await run(pet,btn.dataset.do!);}catch(error){fail(error);}finally{btn.disabled=false;}
          };
        });
      }
      if(pages>1)for(const step of [-1,1]){
        const btn=document.createElement("button");
        btn.textContent=step===1?"Next →":"← Previous";
        btn.disabled=page+step<0 || page+step>=pages;
        btn.onclick=()=>{ page+=step; void list(); };
        host.querySelector("footer")!.append(btn);
      }
    }catch(error){count.textContent="Could not load pets. "+String(error);}
  }
  async function start(){
    if(go==="create")return editor(freshPet());
    if(go==="desktop")return desktop();
    if(go==="delete" || go==="edit"){
      const active=await invoke<{id:string}|null>("active_companion");
      if(active && host.isConnected){
        const pet=await readPet(active.id);
        if(!host.isConnected)return;
        if(go==="edit")return editor(pet);
        await list();
        if(host.isConnected)remove(pet);
        return;
      }
    }
    await list();
  }
  void start().catch(fail);
  return cleanup;
}
