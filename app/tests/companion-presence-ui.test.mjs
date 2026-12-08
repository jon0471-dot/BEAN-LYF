import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const mainSource = readFileSync(new URL("../src/main.ts", import.meta.url), "utf8");
const behaviorSource = readFileSync(new URL("../src/companion-behavior.ts", import.meta.url), "utf8");
const styles = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");

const start = mainSource.indexOf("function companionWindowMarkup(active: Companion | undefined): string {");
const end = mainSource.indexOf("\nasync function renderCompanionWindow(): Promise<void>", start);
assert.notEqual(start, -1, "companion markup should exist");
assert.notEqual(end, -1, "companion markup should end before window binding");
const markup = mainSource.slice(start, end);

test("floating pet keeps secondary actions inside one overflow menu", () => {
  const menuStart = markup.indexOf('<div class="companion-menu-items">');
  assert.notEqual(menuStart, -1, "overflow menu should exist");
  const menuEnd = markup.indexOf("</div>", menuStart);
  const menu = markup.slice(menuStart, menuEnd);

  assert.match(menu, /data-pet/, "Say hello stays in the menu");
  assert.match(menu, /data-cloud-toggle/, "chat cloud can also be opened from the menu");
  assert.match(menu, /data-open-section="settings"/, "settings stay in the menu");
  assert.match(menu, /data-top-toggle/, "always-on-top stays in the menu");
  assert.match(menu, /data-open-main/, "main app shortcut stays in the menu");
  assert.match(menu, /data-close/, "hide action stays in the menu");
  assert.doesNotMatch(markup, /class="companion-window-actions"/, "no action row should sit beside the pet");
});

test("pet click remains the primary chat-cloud entry and pet care controls mount into the menu", () => {
  assert.match(markup, /id="floating-creature"/);
  assert.match(markup, /Tap your companion to open its chat cloud/);
  assert.match(behaviorSource, /querySelector<HTMLElement>\("\.companion-menu-items"\)/);
  assert.match(behaviorSource, /menuItems\.querySelector<HTMLButtonElement>\("\[data-mood-toggle\]"\)/);
  assert.match(behaviorSource, /petButton\.insertAdjacentElement\("afterend", napButton\)/);
});

test("mouse click focus does not leave a square outline around the pet; keyboard focus remains visible", () => {
  assert.match(styles, /\.floating-creature-button:focus\s*\{\s*outline:\s*none;/);
  assert.match(styles, /\.floating-creature-button:focus-visible/);
});
