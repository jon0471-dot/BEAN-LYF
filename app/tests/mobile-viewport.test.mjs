import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const appRoot = new URL("../", import.meta.url);
const html = readFileSync(new URL("index.html", appRoot), "utf8");
const styles = readFileSync(new URL("src/styles.css", appRoot), "utf8");

test("mobile viewport uses edge-to-edge safe areas and resizes for the software keyboard", () => {
  const viewport = html.match(/<meta name="viewport" content="([^"]+)"/)?.[1] ?? "";
  assert.match(viewport, /width=device-width/);
  assert.match(viewport, /viewport-fit=cover/);
  assert.match(viewport, /interactive-widget=resizes-content/);
});

test("mobile focused controls reserve room above the keyboard and bottom navigation", () => {
  assert.match(styles, /@supports\s*\(min-height:\s*100dvh\)/);
  assert.match(styles, /body,\s*#app,\s*\.app-shell\s*\{\s*min-height:\s*100dvh;/);
  assert.match(styles, /scroll-padding-block:\s*16px calc\(112px \+ env\(safe-area-inset-bottom\)\)/);
  assert.match(styles, /scroll-margin-block:\s*16px calc\(118px \+ env\(safe-area-inset-bottom\)\)/);
});
