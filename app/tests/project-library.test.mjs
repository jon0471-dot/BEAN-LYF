import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import ts from "typescript";

function libraryFixture(invoke) {
  const dom = new JSDOM("<body></body>", { runScripts: "outside-only" });
  const root = dom.window.document.body;
  const source = readFileSync(new URL("../src/projects.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  } });
  const module = { exports: {} };
  new dom.window.Function("module", "exports", "require", outputText)(
    module, module.exports, () => ({ invoke, listen: async () => () => {} }),
  );
  const project = module.exports;
  const get = selector => root.querySelector(selector);
  const click = async selector => {
    get(selector).click();
    await new Promise(resolve => setTimeout(resolve, 0));
  };
  return { dom, project, root, get, click };
}

test("project library binds export to an explicit verified selection and clears stale results", async () => {
  const items = ["first", "second"].map(id => ({
    id, digest: id + "-sha", kind: "narration", created: "2026-12-01T00:00:00.000Z",
  }));
  const calls = [];
  const { dom, project, root, get, click } = libraryFixture(async (command, args) => {
    calls.push([command, args]);
    if (command === "project_list") return { items, total: 2, pageSize: 100, skipped: 0 };
    if (args.id === "second") throw new Error("File changed");
    return { preview: "<img src=x>", path: "local", manifest: { sha256: { "script.txt": "sha" } } };
  });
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
  assert.ok(get("[data-sandbox]").hidden);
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

test("only reopened supported drafts can check an example and Enter never creates a project", async () => {
  const calls = [];
  const { dom, project, root, get, click } = libraryFixture(async (command, args) => {
    calls.push([command, args]);
    if (command === "project_list") return {
      items: [{ id: "square", digest: "pinned", kind: "rust_function", created: "2026-12-01T00:00:00.000Z" }],
      pageSize: 100, total: 1, skipped: 0,
    };
    if (command === "project_check") return { actual: "9", passed: args.expected === "9" };
    return {
      preview: "fn square(x: i32, positive: bool) -> i32 { x*x }", path: "local",
      manifest: { sha256: { "lib.rs": "hash" } },
      sandbox: { parameters: ["x: i32", "positive: bool"], returns: "i32" },
    };
  });
  root.innerHTML = project.projectsMarkup();
  project.bindProjects(root, true);
  get("textarea").value = "Square";
  await click("[type=submit]");
  assert.ok(get("[data-sandbox]").hidden);
  await click("[data-list]");
  assert.ok(get("[data-check]").disabled);
  await click("[data-open]");
  assert.equal(get("[data-sandbox]").hidden, false);
  assert.match(get("[data-signature]").textContent, /x: i32, positive: bool/);
  get("[data-arguments]").value = "3, ";
  get("[data-expected]").value = " 9 ";
  await click("[data-check]");
  assert.equal(calls.length, 3);
  get("[data-arguments]").value = " 3, true ";
  const enter = new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
  get("[data-expected]").dispatchEvent(enter);
  assert.ok(enter.defaultPrevented);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(calls.length, 4);
  assert.deepEqual(JSON.parse(JSON.stringify(calls[3])), ["project_check", {
    id: "square", digest: "pinned", arguments: ["3", "true"], expected: "9",
  }]);
  assert.match(get("[data-verdict]").textContent, /Passed.*9/);
  get("[data-expected]").value = "8";
  get("[data-expected]").dispatchEvent(new dom.window.Event("input"));
  assert.equal(get("[data-verdict]").textContent, "");
  await click("[data-check]");
  assert.match(get("[data-verdict]").textContent, /Failed.*8.*9/);
  await click("[data-list]");
  assert.ok(get("[data-sandbox]").hidden);
  assert.equal(get("[data-arguments]").value, "");
  dom.window.close();
});

test("checks stay single-flight, reject stale results and hide unsupported signatures", async () => {
  const items = ["constant", "unsupported"].map(id => ({
    id, digest: id + "-sha", kind: "rust_function", created: "2026-12-01T00:00:00.000Z",
  }));
  let finish;
  let checks = 0;
  const { dom, project, root, get, click } = libraryFixture(async (command, args) => {
    if (command === "project_list") return { items, total: 2, pageSize: 100, skipped: 0 };
    if (command === "project_check") {
      checks++;
      assert.equal(args.arguments.length, 0);
      return new Promise(resolve => { finish = resolve; });
    }
    return {
      preview: "source", path: "local", manifest: { sha256: { "lib.rs": "hash" } },
      sandbox: args.id === "constant" ? { parameters: [], returns: "bool" } : null,
    };
  });
  root.innerHTML = project.projectsMarkup();
  project.bindProjects(root, true);
  await click("[data-list]");
  await click("[data-open]");
  assert.ok(get("[data-arguments]").parentElement.hidden);
  get("[data-expected]").value = "true";
  get("[data-check]").click();
  get("[data-check]").click();
  assert.equal(checks, 1);
  assert.ok(get("[data-check]").disabled);
  assert.ok(get("[data-copy]").disabled);
  assert.ok(get("[data-choice]").disabled);
  get("[data-choice]").selectedIndex = 1;
  get("[data-choice]").dispatchEvent(new dom.window.Event("change"));
  finish({ actual: "true", passed: true });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(get("[data-verdict]").textContent, "");
  assert.ok(get("[data-sandbox]").hidden);
  await click("[data-open]");
  assert.ok(get("[data-check]").disabled);
  assert.ok(get("[data-sandbox]").hidden);
  assert.equal(get("[data-copy]").disabled, false);
  dom.window.close();
});
