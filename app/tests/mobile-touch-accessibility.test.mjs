import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const styles = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");

test("mobile primary actions and navigation meet a 44px minimum touch height", () => {
  const block = styles.match(/@media \(max-width: 680px\) \{\s*\.mobile-nav-item,[\s\S]*?\n\}/)?.[0] ?? "";
  assert.ok(block, "mobile touch target block must exist");
  assert.match(block, /\.mobile-nav-item/);
  assert.match(block, /\.mobile-more > summary/);
  assert.match(block, /\.mobile-more-panel \.mobile-nav-item/);
  assert.match(block, /\.page-content \.primary-button/);
  assert.match(block, /\.page-content \.secondary-button/);
  assert.match(block, /min-height:\s*44px/);
});

test("reduced motion preference suppresses long animations and transitions", () => {
  const blocks = [...styles.matchAll(/@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\n\}/g)].map((match) => match[0]);
  const block = blocks.find((candidate) => candidate.includes("animation-duration"));
  assert.ok(block, "global reduced motion rule must exist");
  assert.match(block, /animation-duration:\s*0\.01ms\s*!important/);
  assert.match(block, /animation-iteration-count:\s*1\s*!important/);
  assert.match(block, /transition-duration:\s*0\.01ms\s*!important/);
  assert.match(block, /scroll-behavior:\s*auto\s*!important/);
});
