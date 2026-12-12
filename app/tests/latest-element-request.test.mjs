import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const source = readFileSync(new URL("../src/latest-element-request.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const helper = { exports: {} };
new Function("module", "exports", javascript)(helper, helper.exports);

test("latest-element guard prevents an older portrait response overwriting a newer request", () => {
  const guard = helper.exports.createLatestElementRequestGuard();
  const host = {};
  const older = guard.begin(host);
  const newer = guard.begin(host);
  assert.equal(guard.isCurrent(host, older), false);
  assert.equal(guard.isCurrent(host, newer), true);
});

test("latest-element guard tracks each DOM host independently", () => {
  const guard = helper.exports.createLatestElementRequestGuard();
  const firstHost = {};
  const secondHost = {};
  const first = guard.begin(firstHost);
  const second = guard.begin(secondHost);
  assert.equal(guard.isCurrent(firstHost, first), true);
  assert.equal(guard.isCurrent(secondHost, second), true);
  guard.begin(firstHost);
  assert.equal(guard.isCurrent(secondHost, second), true);
  assert.equal(guard.isCurrent(firstHost, first), false);
});
