import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import ts from "typescript";

const source = readFileSync(new URL("../src/pet-manager.ts", import.meta.url), "utf8");
const code = ts.transpileModule(source, { compilerOptions: {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
} }).outputText;
const tick = () => new Promise(resolve => setImmediate(resolve));

async function manager({ go = "manager", names = ["Pico", "Echo"], reject = false, clean = true } = {}) {
  const { window } = new JSDOM("<!doctype html><main></main>", { runScripts: "outside-only" });
  // jsdom lacks native modal methods. Retain the real DOM events and form control rules.
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  window.HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new window.Event("close"));
  };
  const find = selector => window.document.querySelector(selector);
  const ui = { window, find, writes: [], notices: [], refreshes: 0, stopped: 0 };
  const exports = {};
  const data = new Map();
  const api = {
    petArt: () => '<span class="pet-art"></span>',
    mountStudio(_host, pet, save, cancel, remove) { ui.editor = { pet, save, cancel, remove }; },
    mountDesktopSettings(_host, close) { ui.closeSettings = close; },
    mountPetChat(_host, pet, _voice, _state, _save, close) {
      ui.chat = { pet, close };
      return () => { ui.stopped++; };
    },
    async invoke(command, args) {
      if (command === "pet_ids") return [...data.keys()];
      if (command === "pet_profile") return structuredClone(data.get(args.id));
      if (command === "active_companion") return [...data.values()].find(pet => pet.isActive);
      if (command === "portrait_preview") return null;
      ui.writes.push({ command, ...structuredClone(args) });
      if (reject) throw new Error("Reopen this pet before continuing");
      if (command === "pet_save") {
        const { draft } = args;
        const saved = { ...draft, id: draft.id || "new", revision: draft.revision + 1 };
        data.set(saved.id, saved);
        return saved;
      }
      assert.equal(command, "pet_action");
      const { id, action } = args;
      const pet = data.get(id);
      assert.equal(args.revision, pet.revision);
      if (action === "delete") data.delete(id);
      if (action === "activate") {
        for (const current of data.values()) current.isActive = current.id === id;
      }
      if (action === "deactivate") pet.isActive = false;
      if (["archive", "restore"].includes(action)) pet.archived = action === "archive";
      if (["hide", "show"].includes(action)) pet.hidden = action === "hide";
      pet.revision++;
      return clean;
    },
  };
  window.Function("exports", "require", code)(exports, () => api);
  for (const [i, name] of names.entries()) {
    const id = "pet-" + i;
    data.set(id, { ...exports.freshPet(), id, name, isActive: i === 0, revision: 2,
      config: { species: "Robot", language: "ta", engine: "RIISHE" } });
  }
  ui.cleanup = exports.mountManager(find("main"), go, async () => { ui.refreshes++; }, message => ui.notices.push(message));
  ui.type = value => {
    const input = find("dialog input");
    input.value = value;
    input.dispatchEvent(new window.Event("input"));
  };
  ui.press = async (action, card = 1) => {
    const button = find("article:nth-child(" + card + ") [data-do=" + action + "]");
    assert.ok(button, "Expected " + action + " on card " + card);
    button.click();
    await tick();
  };
  await tick();
  return ui;
}

test("manager creates a new draft, returns after save, and renames the intended pet safely", async () => {
  const ui = await manager({ names: [] });
  ui.find("[data-create-pet]").click();
  const { pet, save, remove } = ui.editor;
  assert.equal(pet.id, "");
  assert.equal(remove, undefined);
  await save({ ...pet, name: "Mira", appearance: "Blue", config: { species: "Alien" } });
  assert.equal(ui.find("article h2").textContent, "Mira");
  await ui.press("rename");
  ui.type("  Ada <img>  ");
  ui.find("dialog [type=submit]").click();
  await tick();
  assert.equal(ui.find("dialog"), null);
  assert.equal(ui.find("article h2").textContent, "Ada <img>");
  assert.equal(ui.find("article h2 img"), null);
  assert.equal(ui.writes[1].draft.id, "new");
  assert.equal(ui.writes[1].draft.revision, 1);
  assert.equal(ui.refreshes, 2);
  ui.window.close();
});

test("duplication keeps assistant settings but resets identity and active state", async () => {
  const ui = await manager();
  await ui.press("duplicate");
  const { draft } = ui.writes[0];
  assert.equal(draft.name, "Pico copy");
  assert.equal(draft.id, "");
  assert.equal(draft.revision, 0);
  assert.equal(draft.isActive, false);
  assert.deepEqual(draft.config, { species: "Robot", language: "ta", engine: "RIISHE" });
  assert.equal(ui.window.document.querySelectorAll("article").length, 3);
  ui.window.close();
});

test("switch, hide, unhide, archive and restore use current IDs and revisions", async () => {
  const ui = await manager();
  for (const action of ["activate","hide","show","deactivate","archive"]) await ui.press(action, 2);
  assert.equal(ui.find("article:nth-child(2) [data-do=chat]"), null);
  assert.equal(ui.find("article:nth-child(2) [data-do=edit]"), null);
  await ui.press("restore", 2);
  assert.ok(ui.find("article:nth-child(2) [data-do=chat]"));
  assert.deepEqual(ui.writes.map(({ id, revision }) => [id, revision]), [2,3,4,5,6,7].map(i => ["pet-1",i]));
  assert.equal(ui.refreshes, 6);
  ui.window.close();
});

test("delete supports cancel and requires exact typed name, even for matching names", async () => {
  const ui = await manager({ names: ["Pico", "Pico"] });
  await ui.press("delete", 2);
  assert.match(ui.find("dialog h2").textContent, /Pico/);
  assert.ok(ui.find("dialog .pm-art .pet-art"));
  assert.match(ui.find("dialog").textContent, /chat history/);
  const submit = ui.find("dialog [type=submit]");
  assert.equal(submit.disabled, true);
  for (const incorrect of ["pico", "Pico ", "Pi"]) {
    ui.type(incorrect);
    assert.equal(submit.disabled, true);
    submit.click();
  }
  ui.find("dialog [data-cancel]").click();
  assert.equal(ui.find("dialog"), null);
  assert.deepEqual(ui.writes, []);
  await ui.press("delete", 2);
  ui.type("Pico");
  const confirm = ui.find("dialog [type=submit]");
  confirm.click();
  confirm.click();
  await tick();
  assert.deepEqual(ui.writes, [{ command: "pet_action", id: "pet-1", revision: 2,
    action: "delete", confirmation: "Pico" }]);
  assert.equal(ui.window.document.querySelectorAll("article").length, 1);
  assert.equal(ui.find("article").dataset.active, "true");
  assert.equal(ui.find("dialog"), null);
  assert.match(ui.notices[0], /permanently deleted/);
  ui.window.close();
});

test("an active profile menu deletion failure stays open and can be cancelled", async () => {
  const ui = await manager({ go:"delete", reject:true });
  ui.type("Pico");
  ui.find("dialog [type=submit]").click();
  await tick();
  assert.match(ui.find("dialog [role=alert]").textContent, /Reopen/);
  assert.equal(ui.find("dialog input").disabled, false);
  ui.find("dialog [data-cancel]").click();
  assert.equal(ui.find("dialog"), null);
  assert.equal(ui.refreshes, 0);
  assert.equal(ui.window.document.querySelectorAll("article").length, 2);
  ui.window.close();
});

test("pet settings delete targets that pet and distinguishes pending asset cleanup", async () => {
  const ui = await manager({ clean:false });
  await ui.press("edit", 2);
  ui.editor.remove();
  ui.type("Echo");
  ui.find("dialog [type=submit]").click();
  await tick();
  assert.equal(ui.writes[0].id, "pet-1");
  assert.match(ui.notices[0], /retry/);
  assert.equal(ui.find("article h2").textContent, "Pico");
  ui.window.close();
});

test("closing chat or leaving the manager disposes each chat exactly once", async () => {
  const ui = await manager();
  await ui.press("chat", 2);
  assert.equal(ui.chat.pet.name, "Echo");
  ui.chat.close();
  await tick();
  assert.equal(ui.stopped, 1);
  ui.find("[data-desktop-options]").click();
  ui.closeSettings();
  await tick();
  await ui.press("chat");
  ui.cleanup();
  ui.cleanup();
  assert.equal(ui.stopped, 2);
  ui.window.close();
});
