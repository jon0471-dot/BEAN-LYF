import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import ts from "typescript";

const source = readFileSync(new URL("../src/browser-download.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;

function loadHelper(dom) {
  const helper = { exports: {} };
  new Function("module", "exports", "Blob", "URL", "document", "window", javascript)(
    helper, helper.exports, dom.window.Blob, dom.window.URL, dom.window.document, dom.window,
  );
  return helper.exports;
}

test("browser backup keeps its object URL alive until after the anchor click", () => {
  const dom = new JSDOM("<!doctype html><body></body>", { url: "http://localhost/", runScripts: "outside-only" });
  const created = [];
  const revoked = [];
  const scheduled = [];
  let clicked = false;
  dom.window.URL.createObjectURL = (blob) => {
    created.push(blob);
    return "blob:bean-lyf-backup";
  };
  dom.window.URL.revokeObjectURL = (url) => revoked.push(url);
  dom.window.setTimeout = (callback, delay) => {
    scheduled.push({ callback, delay });
    return 1;
  };
  dom.window.HTMLAnchorElement.prototype.click = function () {
    clicked = this.isConnected && this.download === "bean-lyf-companions.json";
  };
  const { downloadJsonFile } = loadHelper(dom);
  downloadJsonFile("bean-lyf-companions.json", "{\"format\":\"bean-lyf-companions\"}");

  assert.equal(clicked, true);
  assert.equal(created.length, 1);
  assert.equal(created[0].type, "application/json");
  assert.equal(dom.window.document.querySelector("a"), null);
  assert.equal(revoked.length, 0);
  assert.equal(scheduled.length, 1);
  assert.equal(scheduled[0].delay, 1000);

  scheduled[0].callback();
  assert.deepEqual(revoked, ["blob:bean-lyf-backup"]);
  dom.window.close();
});

test("browser backup rejects invalid filenames before creating an object URL", () => {
  const dom = new JSDOM("<!doctype html><body></body>", { url: "http://localhost/", runScripts: "outside-only" });
  let created = 0;
  dom.window.URL.createObjectURL = () => { created += 1; return "blob:test"; };
  dom.window.URL.revokeObjectURL = () => {};
  const { downloadJsonFile } = loadHelper(dom);
  assert.throws(() => downloadJsonFile(" ", "{}"), /invalid local JSON download/);
  assert.equal(created, 0);
  dom.window.close();
});
