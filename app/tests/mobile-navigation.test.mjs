import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../src/main.ts", import.meta.url), "utf8");

test("More navigation exposes its controlled panel to assistive technology", () => {
  assert.match(source, /aria-controls="mobile-more-panel"/);
  assert.match(source, /aria-expanded="false"/);
  assert.match(source, /class="mobile-more-panel" id="mobile-more-panel"/);
  assert.match(source, /const syncExpanded = \(\) => mobileMoreSummary\.setAttribute\("aria-expanded", String\(mobileMore\.open\)\)/);
});

test("More navigation closes after selecting a destination", () => {
  assert.match(source, /element\.closest\("\.mobile-more"\) && mobileMore && mobileMoreSummary/);
  assert.match(source, /mobileMore\.open = false;\s*mobileMoreSummary\.setAttribute\("aria-expanded", "false"\);\s*\}\s*navigate\(page\)/);
});

test("Escape closes More and restores focus to its summary", () => {
  assert.match(source, /event\.key !== "Escape" \|\| !mobileMore\.open/);
  assert.match(source, /mobileMore\.open = false;\s*syncExpanded\(\);\s*mobileMoreSummary\.focus\(\)/);
  assert.match(source, /event\.preventDefault\(\);\s*event\.stopPropagation\(\);/);
});
