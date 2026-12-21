import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import ts from "typescript";

const source = readFileSync(new URL("../src/pet-desktop.ts", import.meta.url), "utf8");
const code = ts.transpileModule(source, { compilerOptions: {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
} }).outputText;
const tick = () => new Promise(resolve => setImmediate(resolve));

function createSurface({ platform = "companion", tauri = true, overrides = {}, reject = false } = {}) {
  const dom = new JSDOM("<!doctype html><button id='pet'></button><section id='host'></section>", { runScripts: "outside-only" });
  const { window } = dom;
  const host = window.document.getElementById("host");
  const settings = {
    displays: [
      { origin: [-2160, -200], size: [2160, 1400], selected: true },
      { origin: [0, 0], size: [1920, 1040], selected: false },
    ],
    size: [340, 390], alwaysOnTop: true, lowResource: false,
    startup: false, startupError: null, minimizeToTray: false, trayAvailable: true, ...overrides,
  };
  const actions = [];
  const api = {
    isTauri: () => tauri,
    getCurrentWindow: () => ({ label: platform, startDragging: async () => { actions.push("drag"); } }),
    async invoke(command, args) {
      if (command === "pet_desktop_settings") return structuredClone(settings);
      if (command === "set_companion_click_through") {
        actions.push({ through: args.enabled });
        return;
      }
      assert.equal(command, "pet_desktop_update");
      const action = structuredClone(args.action);
      actions.push(action);
      if (reject) throw new Error("Command denied");
      if (action.kind === "placement") {
        settings.size = action.size;
        for (const display of settings.displays) display.selected = String(display.origin) === String(action.screen);
      } else {
        settings[action.kind] = action.enabled;
      }
    },
  };
  const exports = {};
  window.Function("exports", "require", code)(exports, () => api);
  const query = selector => host.querySelector(selector);
  const change = (selector, value) => {
    const field = query(selector);
    field.value = value;
    field.dispatchEvent(new window.Event("change"));
  };
  const open = () => exports.mountDesktopSettings(host, () => actions.push("close"));
  return { window, query, settings, actions, open, change, exports };
}

test("all desktop switches persist by name without taking startup arguments", async () => {
  const { window, open, actions, query } = createSurface();
  open();
  await tick();
  assert.deepEqual(actions, []);
  assert.match(query("[data-start-help]").textContent, /saves local model and runtime paths on this PC for sign-in/);
  assert.match(query("[data-start-help]").textContent, /Turn it off to forget them/);
  for (const option of ["alwaysOnTop", "startup", "lowResource", "minimizeToTray"]) {
    const checkbox = query("[data-switch=" + option + "]");
    checkbox.click();
    const enabled = option !== "alwaysOnTop";
    await tick();
    assert.deepEqual(actions.at(-1), { kind: option, enabled });
    assert.equal(checkbox.checked, enabled);
  }
  assert.equal(window.document.documentElement.classList.contains("low-resource"), true);
  query("[data-pass]").click();
  await tick();
  assert.deepEqual(actions.slice(-2), [{ through: true }, "close"]);
  window.close();
});

test("size and corner use signed display coordinates and preserve custom sizes", async () => {
  const { window, open, change, query, actions } = createSurface({ overrides: { size:[305,361] } });
  open();
  await tick();
  assert.equal(query("[data-size]").value, "305,361");
  assert.equal(query("[data-screen]").value, "-2160,-200");
  query("[data-corner=topLeft]").click();
  await tick();
  assert.deepEqual(actions.at(-1), { kind: "placement", corner: "topLeft", screen: [-2160,-200], size: [305,361] });
  change("[data-screen]", "0,0");
  await tick();
  assert.deepEqual(actions.at(-1), { kind: "placement", corner: "bottomRight", screen: [0,0], size: [305,361] });
  change("[data-size]", "420,490");
  await tick();
  assert.deepEqual(actions.at(-1), { kind: "placement", corner: undefined, screen: [0,0], size: [420,490] });
  window.close();
});

test("unavailable native integrations stay disabled and failed changes roll back", async () => {
  const { window, open, query } = createSurface({
    platform: "main", reject: true,
    overrides: { startup: null, startupError: "Another installation", trayAvailable: false },
  });
  open();
  await tick();
  assert.equal(query("[data-pass]").hidden, true);
  assert.equal(query("[data-switch=startup]").disabled, true);
  assert.equal(query("[data-start-help]").textContent, "Another installation");
  assert.equal(query("[data-switch=minimizeToTray]").disabled, true);
  const onTop = query("[data-switch=alwaysOnTop]");
  onTop.click();
  await tick();
  assert.equal(onTop.checked, true);
  assert.match(query("[role=status]").textContent, /Command denied/);
  window.close();
});

test("browser preview offers no inactive desktop controls", () => {
  const { window, open, query, actions } = createSurface({ tauri:false });
  open();
  assert.equal(query("fieldset").hidden, true);
  query("[data-done]").click();
  assert.deepEqual(actions, ["close"]);
  window.close();
});

test("dragging the portrait suppresses the synthetic click, preserving short taps and keyboard activation", () => {
  const { window, actions, exports } = createSurface();
  const pet = window.document.getElementById("pet");
  exports.bindPetDrag(pet);
  pet.addEventListener("click", () => actions.push("activate"));
  const event = (type, clientX, detail = 1) => {
    const mouse = new window.MouseEvent(type, { clientX, detail, button: 0, buttons: 1 });
    Object.assign(mouse, { pointerId: 1, isPrimary: true });
    pet.dispatchEvent(mouse);
  };
  event("pointerdown", 1);
  event("pointermove", 4);
  event("pointerup", 4);
  event("click", 4);
  event("pointerdown", 8);
  event("pointermove", 20);
  event("pointermove", 22);
  event("pointerup", 25);
  event("click", 25);
  event("click", 0, 0);
  assert.deepEqual(actions, ["activate","drag","activate"]);
  window.close();
});
