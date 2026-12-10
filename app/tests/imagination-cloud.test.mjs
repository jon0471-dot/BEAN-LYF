import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import ts from "typescript";

const mainSource = readFileSync(new URL("../src/main.ts", import.meta.url), "utf8");
const helperSource = readFileSync(new URL("../src/cloud-settings-storage.ts", import.meta.url), "utf8");
const helperJs = ts.transpileModule(helperSource, { compilerOptions: {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
} }).outputText;
const helperModule = { exports: {} };
new Function("module", "exports", helperJs)(helperModule, helperModule.exports);
const cloudSource = readFileSync(new URL("../src/imagination-cloud.ts", import.meta.url), "utf8")
  .replace(/^import .*?;\s*$/gm, "")
  .replace(/^import \{\s*readCloudSettings,[\s\S]*?\} from "\.\/cloud-settings-storage";\s*$/m, "");
const js = ts.transpileModule(cloudSource, { compilerOptions: {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None,
} }).outputText;
const tick = () => new Promise(resolve => setTimeout(resolve, 30));

test("pet click opens the adjacent Imagination Cloud, routes to the selected local specialist, and Escape collapses it", async () => {
  assert.match(mainSource, /id="imagination-cloud"/);
  assert.match(mainSource, /data-cloud-toggle/);
  const dom = new JSDOM('<!doctype html><body data-surface="companion"><div id="app">' +
    '<div class="companion-window"><section class="companion-presence">' +
    '<button id="floating-creature" type="button">pet</button>' +
    '<button data-cloud-toggle type="button" aria-expanded="false">cloud</button></section>' +
    '<section class="imagination-cloud" id="imagination-cloud" hidden>' +
    '<button data-cloud-settings-toggle type="button">settings</button>' +
    '<div id="cloud-settings" hidden>' +
    '<input type="checkbox" data-cloud-setting="openOnPetClick" checked>' +
    '<input type="checkbox" data-cloud-setting="historyConsent">' +
    '<input type="checkbox" data-cloud-setting="closeOnBlur" checked>' +
    '<select data-cloud-setting="preferredSide"><option value="auto">Auto</option><option value="left">Left</option><option value="right">Right</option></select></div>' +
    '<div id="cloud-history" hidden></div><label for="cloud-specialist">Assistant</label>' +
    '<select id="cloud-specialist"><option value="RIISHE">RIISHE</option></select>' +
    '<small id="cloud-specialist-status"></small><p id="cloud-status"></p><div id="cloud-messages"></div>' +
    '<form id="cloud-form"><textarea id="cloud-prompt"></textarea><button id="cloud-send" type="submit">Send</button>' +
    '<button id="cloud-stop" type="button">Stop</button></form>' +
    '<button data-cloud-history type="button">History</button><button data-cloud-new type="button">New</button>' +
    '<button data-cloud-close type="button">Close</button></section></div></div></body>',
    { url: "http://localhost/", runScripts: "outside-only", pretendToBeVisual: true });
  const calls = [];
  const sizing = { size: null, position: null };
  let focusCallback;
  const windowApi = {
    outerPosition: async () => ({ x: 1200, y: 160 }),
    outerSize: async () => ({ width: 340, height: 390 }),
    scaleFactor: async () => 1,
    currentMonitor: async () => ({ position: { x: 0, y: 0 }, size: { width: 1920, height: 1080 } }),
    setSize: async value => { sizing.size = value; },
    setPosition: async value => { sizing.position = value; },
    onFocusChanged: async callback => { focusCallback = callback; return () => {}; },
  };
  dom.window.__cloudSettings = helperModule.exports;
  dom.window.__invoke = async (command, args) => {
    calls.push({ command, args });
    if (command !== "riishe_request") throw Error("unexpected command " + command);
    if (args.method === "specialists.list") return { status: "success", specialists: [
      { id: "RIISHE", responsibility: "conversation and reasoning", modalities: ["text"],
        status: "operational", operational: true, route_available: true, chat_supported: true,
        chat_available: true, reason: "" },
      { id: "GIFTZ", responsibility: "coding", modalities: ["text"], status: "configured_unverified",
        operational: false, route_available: true, chat_supported: true, chat_available: true, reason: "" },
      { id: "LAXII", responsibility: "image creation", modalities: ["image"], status: "unavailable",
        operational: false, route_available: false, chat_supported: false, chat_available: false, reason: "No image route" }
    ] };
    if (args.method === "specialist.chat.start") return { status: "accepted", request_id: "request-1" };
    if (args.method === "chat.poll") return { status: "completed", events: [{ kind: "token", text: "Hello from GIFTZ." }], has_more: false };
    return { status: "closed" };
  };
  dom.window.__isTauri = () => true;
  dom.window.__getCurrentWindow = () => windowApi;
  dom.window.__currentMonitor = async () => ({ position: { x: 0, y: 0 }, size: { width: 1920, height: 1080 } });
  dom.window.__LogicalSize = class { constructor(width, height) { this.width = width; this.height = height; } };
  dom.window.__LogicalPosition = class { constructor(x, y) { this.x = x; this.y = y; } };
  dom.window.crypto.randomUUID = () => "cloud-conversation";
  dom.window.__cloudSettings = helperModule.exports;
  dom.window.eval("const invoke = window.__invoke; const isTauri = window.__isTauri;" +
    "const getCurrentWindow = window.__getCurrentWindow; const currentMonitor = window.__currentMonitor;" +
    "const LogicalSize = window.__LogicalSize;" +
    "const LogicalPosition = window.__LogicalPosition;" +
    "const { readCloudSettings, writeCloudSettings } = window.__cloudSettings;\n" + js);
  await tick();
  dom.window.document.querySelector("#floating-creature").click();
  await tick();
  const surface = dom.window.document.querySelector(".companion-window");
  const cloud = dom.window.document.querySelector("#imagination-cloud");
  assert.equal(surface.classList.contains("cloud-open"), true);
  assert.equal(cloud.hidden, false);
  assert.equal(sizing.size.width, 740);
  assert.equal(dom.window.document.querySelector("[data-cloud-toggle]").getAttribute("aria-expanded"), "true");

  dom.window.document.querySelector("[data-cloud-settings-toggle]").click();
  assert.equal(dom.window.document.querySelector("#cloud-settings").hidden, false);
  const consent = dom.window.document.querySelector('[data-cloud-setting="historyConsent"]');
  consent.checked = true;
  consent.dispatchEvent(new dom.window.Event("change"));
  assert.equal(JSON.parse(dom.window.localStorage.getItem("bean-lyf-imagination-cloud-settings")).historyConsent, true);

  const specialist = dom.window.document.querySelector("#cloud-specialist");
  assert.equal(specialist.querySelector('option[value="LAXII"]').disabled, true);
  specialist.value = "GIFTZ";
  specialist.dispatchEvent(new dom.window.Event("change"));
  const prompt = dom.window.document.querySelector("#cloud-prompt");
  prompt.value = "Help me write a Python function";
  dom.window.document.querySelector("#cloud-form").dispatchEvent(new dom.window.Event("submit", { cancelable: true }));
  await tick(); await tick(); await tick();
  assert.match(dom.window.document.querySelector("#cloud-messages").textContent, /Hello from GIFTZ\./);
  const startCall = calls.find(item => item.args && item.args.method === "specialist.chat.start");
  assert.ok(startCall, "cloud must start a local specialist generation");
  assert.equal(startCall.args.params.specialist_id, "GIFTZ");
  assert.equal(startCall.args.params.history_consent, true);

  dom.window.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape" }));
  await tick();
  assert.equal(surface.classList.contains("cloud-open"), false);
  assert.equal(cloud.hidden, true);
  assert.equal(sizing.size.width, 340);
  if (focusCallback) focusCallback({ payload: false });
  dom.window.close();
});
