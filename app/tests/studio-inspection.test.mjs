import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const compile = (name) =>
  ts.transpileModule(readFileSync(new URL("../src/" + name + ".ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
const artwork = {};
new Function("exports", "require", compile("pet-art"))(artwork, () => {});
const inspection = new Function("exports", "require", "Image", "document", compile("studio-inspection"));
function api(Image, document) {
  const methods = {};
  inspection(methods, () => artwork, Image, document);
  return methods;
}
const { inspectPixels, comparePictures } = api();
const blue = [25, 25, 112, 255],
  cyan = [0, 255, 255, 255],
  clear = [255, 0, 0, 0];
const row = (...pixels) => inspectPixels(new Uint8ClampedArray(pixels.flat()), pixels.length, 1);

test("dominant colours use actual visible samples, grouped by shade and weighted by opacity", () => {
  const picture = row(blue, blue, [26, 26, 113, 255], cyan, cyan, [255, 0, 0, 1], clear, clear);
  assert.deepEqual(picture.palette, ["#191970", "#00ffff", "#ff0000"]);
  assert.equal(picture.coverage, 0.75);
  assert.deepEqual(picture.bounds, { width: 0.75, height: 1 });
  assert.equal(row(...Array.from({ length: 10 }, (_, i) => [i * 20, 0, 0, 255])).palette.length, 6);
});

test("empty and opaque backgrounds provide no evidence of subject shape or identity", () => {
  const empty = row(clear, clear);
  assert.deepEqual(empty.palette, []);
  assert.equal(empty.bounds, null);
  assert.match(empty.note, /No visible pixels/);
  assert.match(row(blue).note, /No transparent outline/);
  const comparison = comparePictures(empty, row([0, 0, 0, 0], clear));
  assert.match(comparison, /No difference detected in these measurements/);
  assert.match(comparison, /Identity, details and motion need review/);
  assert.doesNotMatch(comparison, /passed|verified|completed/i);
});

test("comparison reports colour, proportion and layout changes independently", () => {
  const original = row(clear, blue, blue, clear);
  assert.match(comparePictures(original, row(cyan, cyan)), /Canvas 4 × 1 → 2 × 1/);
  assert.match(comparePictures(original, row(clear, blue, clear, clear)), /Visible span 50% × 100% → 25% × 100%/);
  assert.match(comparePictures(original, row(clear, cyan, cyan, clear)), /Dominant colours #191970 → #00ffff/);
  const moved = comparePictures(row(blue, cyan), row(cyan, blue));
  assert.match(moved, /grid points differ/);
  assert.doesNotMatch(moved, /Dominant colours|Visible span/);
});

test("canvas sampling is bounded and a GIF frame cannot verify an animation", async () => {
  const canvas = {
    getContext: () => ({
      drawImage(_image, x, y, w, h) {
        assert.deepEqual([x, y, w, h], [0, 0, 128, 1]);
      },
      getImageData() {
        return { data: new Uint8ClampedArray(128 * 4).fill(255) };
      },
    }),
  };
  class Image {
    naturalWidth = 2048;
    naturalHeight = 1;
    async decode() {}
  }
  const { inspectPicture } = api(Image, { createElement: () => canvas });
  const gif = await inspectPicture("data:image/gif;base64,R0lGODlh");
  assert.deepEqual([gif.width, gif.height, gif.format], [2048, 1, "gif"]);
  assert.match(gif.note, /One GIF frame/);
  assert.match(comparePictures(gif, gif), /one frame per image/);
  assert.ok(!JSON.stringify(gif).includes("data:image"));
  const png = await inspectPicture("data:image/png;base64,iVBORw0KGgo=");
  assert.equal(png.format, "png");
  assert.deepEqual(png.palette, ["#ffffff"]);
});

test("external URLs, oversized data and invalid samples fail before drawing", async () => {
  for (const uri of [
    "https://example.com/pet.png",
    "data:image/svg+xml;base64,QQ==",
    "data:image/png;base64," + "A".repeat(Math.ceil((4 * 1024 * 1024) / 3) * 4),
  ]) {
    await assert.rejects(api().inspectPicture(uri), /local PNG or GIF/);
  }
  assert.throws(() => inspectPixels(new Uint8ClampedArray(4), 2, 1), /Invalid/);
  assert.throws(() => inspectPixels(new Uint8ClampedArray(129 * 4), 129, 1), /Invalid/);
  class Image {
    naturalWidth = 1;
    naturalHeight = 1;
    async decode() {}
  }
  const noCanvas = api(Image, { createElement: () => ({ getContext: () => null }) });
  await assert.rejects(noCanvas.inspectPicture("data:image/png;base64,iVBORw0KGgo="), /unavailable/);
});
