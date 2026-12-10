import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const source = readFileSync(new URL("../src/companion-behavior.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

test("incomplete companion surfaces are retried after later DOM mutations", () => {
  let observerCallback;
  let bubbleQueries = 0;
  const surface = {
    dataset: { companionId: "companion-one" },
    classList: { contains: () => false },
    querySelector(selector) {
      if (selector === "#companion-bubble") bubbleQueries += 1;
      return null;
    },
  };
  const app = {
    querySelector(selector) {
      return selector === ".companion-window" ? surface : null;
    },
  };
  const document = {
    querySelector(selector) { return selector === "#app" ? app : null; },
  };
  class MockMutationObserver {
    constructor(callback) { observerCallback = callback; }
    observe() {}
  }
  const module = { exports: {} };
  const mockedRequire = (name) => {
    if (name === "@tauri-apps/api/core") {
      return { invoke: async () => undefined, isTauri: () => false };
    }
    if (name === "./companion-behavior.css") return {};
    if (name === "./living-state") {
      return {
        initialLivingState: () => ({}),
        transitionLiving: (state) => state,
        moodMessage: () => "",
      };
    }
    if (name === "./behavior") return { chooseBehaviour: () => ({animation:"",message:""}) };
    if (name === "./companion-storage") return { updateBrowserCompanionRecord: () => {} };
    throw new Error("Unexpected import: " + name);
  };

  new Function("module", "exports", "require", "document", "MutationObserver", javascript)(
    module, module.exports, mockedRequire, document, MockMutationObserver,
  );

  assert.equal(bubbleQueries, 1, "initial attach should inspect the missing bubble");
  observerCallback();
  assert.equal(
    bubbleQueries,
    2,
    "a later mutation must retry the incomplete surface instead of skipping a prematurely initialized WeakSet entry",
  );
});

test("surface is marked initialized only after all required elements are found", () => {
  const readiness = source.indexOf(
    'if (!bubble || !creature || !petButton || !menuItems || !companionId) return;',
  );
  const initialized = source.indexOf("initialized.add(surface)");
  assert.notEqual(readiness, -1);
  assert.notEqual(initialized, -1);
  assert.ok(initialized > readiness, "the initialized marker must follow readiness validation");
});

test("floating companion keeps one-time initialization and MutationObserver retry hooks", () => {
  assert.match(source, /if \(!surface \|\| initialized\.has\(surface\) \|\| surface\.classList\.contains\("empty-companion"\)\) return;/);
  assert.match(source, /new MutationObserver\(attachLivingBehaviour\)/);
  assert.match(source, /observer\.observe\(app, \{ childList: true, subtree: true \}\)/);
  assert.match(source, /attachLivingBehaviour\(\);/);
});
