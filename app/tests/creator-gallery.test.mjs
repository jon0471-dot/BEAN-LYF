import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
const source = readFileSync(new URL("../src/creator-gallery.ts", import.meta.url), "utf8");
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const loaded = { exports: {} };
new Function("module", "exports", js)(loaded, loaded.exports);
const api = loaded.exports;
test("gallery only accepts bounded PNG data URIs from the native preview contract", () => {
  assert.equal(api.isSafeArtworkDataUri("data:image/png;base64,aGVsbG8="), true);
  assert.equal(api.isSafeArtworkDataUri("https://example.com/image.png"), false);
  assert.equal(api.isSafeArtworkDataUri("data:text/html;base64,PHNjcmlwdD4="), false);
  assert.equal(api.isSafeArtworkDataUri("data:image/png;base64,not safe!"), false);
  assert.equal(api.isSafeArtworkDataUri("data:image/png;base64," + "a".repeat(16 * 1024 * 1024)), false);
});
test("gallery page explains local review and keeps output separate from identity data", () => {
  const markup = api.creatorGalleryPageMarkup();
  assert.match(markup, /Portrait/);
  assert.match(markup, /gallery-workspace/);
  assert.match(markup, /without changing a companion identity/);
});
test("gallery text escaping prevents markup injection in companion metadata", () => {
  assert.equal(api.escapeGalleryText('<img src=x onerror="bad">'), '&lt;img src=x onerror=&quot;bad&quot;&gt;');
});
