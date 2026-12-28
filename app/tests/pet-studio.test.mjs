import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import ts from "typescript";

const transpile = file => ts.transpileModule(readFileSync(new URL("../src/" + file + ".ts", import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const renderCode = transpile("pet-art"), editorCode = transpile("pet-studio");
const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lZkAAAAASUVORK5CYII=";
const fresh = () => ({ name: "", accent: "#e8a850", appearance: "", personality: "Friendly", id: "",
  config: {}, image: null, revision: 0, hidden: false, archived: false, isActive: false });
const tick = () => new Promise(resolve => setTimeout(resolve, 10));

function studio(pet = fresh(), invoke) {
  const { window: w } = new JSDOM("<!doctype html><main></main>", { runScripts: "outside-only" });
  const art = {}, ui = {}, saved = [], removed = [];
  w.Function("exports", "require", renderCode)(art, () => undefined);
  const intent = {};
  w.Function("exports","require",transpile("studio-intent"))(intent,()=>art);
  w.Function("exports", "require", editorCode)(ui, id => id === "./pet-art" ? art : id === "./studio-intent" ? intent : { invoke, isTauri: () => !!invoke });
  const get = selector => w.document.querySelector(selector);
  const set = (key, value) => {
    const input = get(`[data-key="${key}"]`);
    input.value = value;
    input.dispatchEvent(new w.Event("input", { bubbles: true }));
  };
  const click = key => get(`[data-action="${key}"]`).click();
  ui.mountStudio(get("main"), pet, async draft => saved.push(draft), () => {}, () => removed.push(pet.id));
  return { art, ui, get, set, click, saved, removed, w };
}

test("Offline description fills a live editable design with separate persona and language", () => {
  const pet = fresh();
  const { get, set, click, saved } = studio(pet);
  assert.equal(get("[data-action=generate]").hidden, true);
  click("save");
  assert.equal(saved.length, 0);
  set("name", "Koi");
  set("appearanceBrief", "I want a small blue robot with glowing cyan eyes, headphones, a cute personality and anime-inspired expressions.");
  click("interpret");
  assert.equal(get("[data-key=species]").value, "Robot");
  assert.equal(get("[data-key=personality]").value, "Cute");
  assert.equal(get("[data-key=skin]").value, "#518bea");
  assert.equal(get("[data-key=eyeColor]").value, "#00e6ff");
  assert.equal(get("[data-key=eyes]").value, "Gem");
  assert.equal(get("[data-key=accessory]").value, "Headphones");
  assert.equal(get("[data-key=height]").value, "76");
  set("appearanceBrief", "My pet is a funny anime robot. It speaks Tamil and English, calls me bro, jokes occasionally and helps me with programming.");
  click("interpret");
  set("hair", "Waves");
  set("tail", "Fox");
  set("background", "Halo");
  set("language", "ta");
  set("greeting", "Welcome!");
  set("instructions", "Speak gently");
  assert.equal(get(".pet-art").dataset.back, "Halo");
  click("save");
  assert.equal(saved[0].personality, "Funny");
  assert.equal(saved[0].config.language, "ta");
  assert.match(saved[0].config.personalityDescription, /Tamil and English/);
  assert.equal(saved[0].config.greeting, "Welcome!");
  assert.deepEqual(pet, fresh());
  const reload = studio({ ...saved[0], id: "one", revision: 5 });
  assert.equal(reload.get("[data-key=hair]").value, "Waves");
  assert.equal(reload.get("[data-key=tail]").value, "Fox");
  assert.equal(reload.get("[data-key=instructions]").value, "Speak gently");
  reload.click("delete");
  assert.deepEqual(reload.removed, ["one"]);
});

test("All species and eight expressions produce bounded SVG with separate gradient IDs", () => {
  const { art, get, set, w } = studio();
  assert.equal(art.species.length, 9);
  assert.equal(art.expressions.length, 8);
  const ids = new Set();
  for (const key of art.species) {
    set("species", key);
    const node = get(".pet-art svg");
    assert.ok(node);
    const gradient = node.querySelector("[id]").id;
    assert.ok(!ids.has(gradient));
    ids.add(gradient);
  }
  for (const state of art.expressions) {
    get(`button[data-state="${state}"]`).click();
    assert.equal(get(".pet-art").dataset.state, state);
    assert.ok(get(".pet-art-mouth"));
  }
  const attack = '"><script>danger()</script>';
  const markup = art.petArt({ ...fresh(), image: png + attack, accent: attack,
    config: { skin: attack, background: attack, height: attack, animation: attack } }, attack);
  const wrapper = w.document.createElement("div");
  wrapper.innerHTML = markup;
  assert.equal(wrapper.querySelector("script,img"), null);
  assert.equal(wrapper.querySelector(".pet-art").dataset.state, "idle");
});

test("Picture imports validate bytes and dimensions before decoding", async () => {
  const { ui } = studio();
  const raw = Buffer.from(png.split(",")[1], "base64");
  const header = ui.checkHeader(Uint8Array.from(raw).buffer);
  assert.equal(header.width, 1);
  assert.equal(header.mime, "image/png");
  assert.equal(ui.checkHeader(Uint8Array.from([71,73,70,56,57,97,1,0,1,0]).buffer).mime, "image/gif");
  assert.throws(() => ui.checkHeader(new ArrayBuffer(0)), /PNG/);
  raw.writeUInt32BE(2049,16);
  await assert.rejects(ui.readPicture(new Blob([raw])), /2048/);
  await assert.rejects(ui.readPicture(new Blob(["<svg/>"], {type: "image/png"})), /PNG/);
  await assert.rejects(ui.readPicture({ size: 4194305 }), /4 MiB/);
});

test("Sheet validation protects frame boundaries and supports expressions and drawn replacement", () => {
  const pet = { ...fresh(), name: "Jump", image: png, config: { pixelWidth: "256", pixelHeight: "64" } };
  const { get, set, saved, click } = studio(pet);
  set("frames", "3");
  click("save");
  assert.equal(saved.length, 0);
  set("frames", "4");
  set("frame_excited", "2");
  get("button[data-state=excited]").click();
  assert.match(get(".pet-crop img").style.transform, /-25%/);
  click("save");
  assert.equal(saved[0].config.frame_excited, "2");
  assert.equal(saved[0].image, png);
  const next = studio(saved[0]);
  next.click("drawn");
  next.click("save");
  assert.equal(next.saved[0].image, null);
  assert.equal(next.saved[0].config.frame_excited, undefined);
  assert.equal(pet.image, png);
});

test("Transient model preview requires explicit approval, closes the job and never auto-saves", async () => {
  const calls = [];
  const { w, get, saved, click } = studio({ ...fresh(), name: "Azure" }, async (command, { method, params }) => {
    calls.push({ command, method, params });
    if (method === "status") return { specialists: [{id:"LAXII", route_available:true}] };
    if (method === "image.generate.start") return { status:"accepted", request_id:"job" };
    if (method === "image.poll") return { status:"completed", events:[{kind:"preview", data_uri:png}] };
    return {status:"closed"};
  });
  w.Image = class { async decode() {} naturalWidth = 1; naturalHeight = 1; };
  await tick();
  assert.equal(get("[data-action=generate]").hidden, false);
  click("generate");
  await tick();
  assert.equal(calls[1].params.preview_only, true);
  assert.equal(calls.at(-1).method, "image.close");
  assert.equal(get(".ps-proposal").hidden, false);
  click("save");
  assert.equal(saved.length, 0);
  click("discard");
  assert.ok(get(".ps-figure svg"));
  click("generate");
  await tick();
  click("apply");
  assert.equal(saved.length, 0);
  click("save");
  assert.equal(saved[0].image, png);
});

test("Legacy artwork survives persona-only edits, including engine and memory preferences", () => {
  const legacy = { ...fresh(), id: "a", revision: 7, name: "Kumo", personality: "Playful", appearance: "Fox",
    config: { engine: "GIFTZ", memory: "off" } };
  const { click, set, saved } = studio(legacy);
  set("speakingStyle", "Warm");
  click("save");
  assert.equal(saved[0].revision, 7);
  assert.equal(saved[0].appearance, "Fox");
  assert.equal(saved[0].config.species, undefined);
  assert.equal(saved[0].config.personalityDescription, "Playful");
  assert.equal(saved[0].config.engine, "GIFTZ");
  assert.equal(saved[0].config.memory, "off");
});
