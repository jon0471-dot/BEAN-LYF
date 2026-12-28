import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { JSDOM } from "jsdom";
import ts from "typescript";

const source = readFileSync(new URL("../src/pet-art.ts", import.meta.url), "utf8");
const code = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const art = {};
new Function("exports", "require", code)(art, () => undefined);
const brief = Object.freeze({
  subject: "Fox",
  species: "Animal",
  height: "76",
  skin: "#191970",
  eyeColor: "#00e6ff",
  tail: "Fox",
  tailPattern: "Galaxy",
  bodyMarkings: "Stars",
  markingColor: "#e9b754",
});
const render = (patch = {}, state = "idle") =>
  JSDOM.fragment(art.petArt({ config: { ...brief, ...patch }, accent: "#be3771" }, state));

test("the cosmic fox has its own anatomy, exact palette and no preset scarf or floating stars", () => {
  const doc = render();
  const svg = doc.querySelector('svg[data-subject="Fox"]');
  assert.match(svg.querySelector("g").getAttribute("transform"), /scale\(0\.76\)/);
  assert.equal(svg.querySelector(".fox-torso").getAttribute("fill"), brief.skin);
  assert.equal(svg.querySelectorAll(".pet-head .fox-ear").length, 2);
  assert.ok(svg.querySelector(".pet-head .fox-muzzle").getAttribute("d"));
  assert.equal(svg.querySelectorAll(".fox-paw").length, 2);
  const irises = svg.querySelectorAll(".pet-eye .fox-iris");
  assert.equal(irises.length, 2);
  for (const eye of irises) assert.equal(eye.getAttribute("fill"), brief.eyeColor);
  const stars = svg.querySelector('[data-markings="Stars"]');
  assert.equal(stars.getAttribute("fill"), brief.markingColor);
  assert.ok(stars.querySelectorAll("path[d]").length >= 6);
  const brush = svg.querySelector('.pet-tail[data-tail="Fox"]');
  assert.equal(brush.querySelector("path").getAttribute("fill"), brief.skin);
  const galaxy = brush.querySelector('[data-pattern="Galaxy"]');
  assert.ok(galaxy.querySelector('path[fill^="url("]'));
  assert.ok(galaxy.closest("[clip-path]"));
  assert.equal(doc.querySelector(".pet-art").dataset.effect, "None");
  assert.equal(doc.querySelector("i, [data-clothing], [data-accessory]"), null);
  assert.doesNotMatch(svg.outerHTML, /#be3771/);
});

test("body markings, tail, tail pattern and wearables can each be removed independently", () => {
  const bare = render({ bodyMarkings: "None", tailPattern: "None" });
  assert.ok(bare.querySelector(".pet-tail path[d]"));
  assert.equal(bare.querySelector("[data-markings], [data-pattern], radialGradient, linearGradient"), null);
  const noTail = render({ tail: "None" });
  assert.ok(noTail.querySelector("[data-markings]"));
  assert.equal(noTail.querySelector(".pet-tail, [data-pattern]"), null);
  assert.equal(render({ ears: "None" }).querySelector(".fox-ear"), null);
  assert.equal(render({ ears: "Fox" }).querySelectorAll(".fox-ear").length, 2);
  const dressed = render({ clothing: "Scarf", accessory: "Headphones" });
  assert.ok(dressed.querySelector('[data-clothing="Scarf"] path[fill="#be3771"]'));
  assert.ok(dressed.querySelector('.pet-head [data-accessory="Headphones"] rect[fill="#be3771"]'));
  assert.equal(render({ clothing: "Scarf" }).querySelector("[data-accessory]"), null);
  assert.equal(render({ accessory: "Headphones" }).querySelector("[data-clothing]"), null);
});

test("changing only the eye color preserves all other paths, attributes and paints", () => {
  const original = render().querySelector("svg");
  const changed = render({ eyeColor: "#c71585" }).querySelector("svg");
  const normalize = (svg) => svg.outerHTML.replaceAll(/bean\d+-/g, "bean-");
  assert.equal(changed.querySelectorAll('.fox-iris[fill="#c71585"]').length, 2);
  assert.equal(normalize(original).replaceAll(brief.eyeColor, "#c71585"), normalize(changed));
  const ids = new Set();
  for (const svg of [original, changed]) {
    for (const node of svg.querySelectorAll("[id]")) {
      assert.ok(!ids.has(node.id));
      ids.add(node.id);
    }
    for (const [, id] of svg.outerHTML.matchAll(/url\(#([\w-]+)\)/g)) assert.ok(svg.querySelector("#" + id));
  }
});

test("fox poses keep the animation, head trigger, speech and perch targets", () => {
  for (const state of art.expressions) {
    const doc = render({ motion: "jump", trigger: "head", perch: "edge", onClick: "dance" }, state);
    assert.equal(doc.querySelector(".pet-art").dataset.state, state);
    const body = doc.querySelector('.studio-body[data-move="jump"][data-trigger="head"][data-clip="dance"]');
    assert.ok(body.querySelector(".pet-head .pet-face .pet-art-mouth"));
    assert.equal(body.querySelectorAll(".pet-eye").length, 2);
    assert.ok(body.querySelector(".studio-ledge"));
  }
});

test("a tail alone does not convert an existing Animal or an imported picture to a fox", () => {
  const legacy = art.baseLook("Animal");
  assert.equal(legacy.ears, "Cat");
  assert.equal(legacy.tail, "Fox");
  assert.equal(legacy.clothing, "Scarf");
  assert.doesNotMatch(art.petArt({ config: legacy }), /data-subject="Fox"|fox-torso/);
  const image = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP\/\/\/ywAAAAAAQABAAACAUwAOw==";
  const imported = JSDOM.fragment(art.petArt({ config: brief, image }));
  assert.equal(imported.querySelector("img").getAttribute("src"), image);
  assert.equal(imported.querySelector("svg"), null);
});

test("fox config values cannot inject SVG markup", () => {
  const invalid = '"><script>bad()</script>';
  const doc = render({
    skin: invalid,
    eyeColor: invalid,
    markingColor: invalid,
    clothing: invalid,
    accessory: invalid,
  });
  assert.equal(doc.querySelector("script, [data-clothing], [data-accessory]"), null);
  assert.doesNotMatch(doc.querySelector("svg").outerHTML, /bad\(\)/);
});
