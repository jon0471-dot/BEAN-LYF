import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import ts from "typescript";

test("project library binds export to an explicit verified selection and clears stale results", async () => {
  const dom = new JSDOM("<body></body>", { runScripts: "outside-only" });
  const root = dom.window.document.body;
  const source = readFileSync(new URL("../src/projects.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  } });
  const items = ["first", "second"].map(id => ({
    id, digest: id + "-sha", kind: "narration", created: "2026-12-01T00:00:00.000Z",
  }));
  const calls = [];
  const invoke = async (command, args) => {
    calls.push([command, args]);
    if (command === "project_list") return { items, total: 2, pageSize: 100, skipped: 0 };
    if (args.id === "second") throw new Error("File changed");
    return { preview: "<img src=x>", path: "local", manifest: { sha256: { "script.txt": "sha" } } };
  };
  const module = { exports: {} };
  new dom.window.Function("module", "exports", "require", outputText)(
    module, module.exports, () => ({ invoke }),
  );
  const project = module.exports;
  const get = selector => root.querySelector(selector);
  const click = async selector => {
    get(selector).click();
    await new Promise(resolve => setTimeout(resolve, 0));
  };
  root.innerHTML = project.projectsMarkup();
  project.bindProjects(root, false);
  assert.ok(get("[data-library]").hidden);
  root.innerHTML = project.projectsMarkup();
  project.bindProjects(root, true);
  assert.equal(calls.length, 0);
  await click("[data-list]");
  assert.equal(get("[data-choice]").options.length, 2);
  assert.equal(get("[data-copy]").disabled, true);
  await click("[data-open]");
  assert.equal(get("pre").textContent, "<img src=x>");
  assert.equal(get("pre img"), null);
  await click("[data-copy]");
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    ["project_list", { page: 0 }],
    ["project_open", { id: "first", digest: "first-sha" }],
    ["project_export", { id: "first", digest: "first-sha" }],
  ]);
  get("[data-choice]").selectedIndex = 1;
  get("[data-choice]").dispatchEvent(new dom.window.Event("change"));
  assert.equal(get("[data-copy]").disabled, true);
  await click("[data-open]");
  assert.equal(get("[data-copy]").disabled, true);
  assert.equal(get("pre").textContent, "");
  assert.match(get("[role=status]").textContent, /File changed/);
  dom.window.close();
});
