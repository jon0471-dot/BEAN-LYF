import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import ts from "typescript";

const compile = (name) =>
  ts.transpileModule(readFileSync(new URL("../src/" + name + ".ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
const code = ["studio-effects", "pet-art"].map(compile);
function scene(t) {
  const { window } = new JSDOM('<button id="floating-creature"></button>', { runScripts: "outside-only" });
  t.after(() => window.close());
  window.Blob = Blob;
  const exports = {};
  for (const script of code) window.Function("exports", "require", script)(exports, () => ({}));
  return { ...exports, window, pet: window.document.querySelector("button") };
}

test("each generated sound is a distinct bounded mono PCM WAV with silent edges", async (t) => {
  const { makeSound } = scene(t);
  const waves = new Set();
  for (const name of ["roar", "deep", "fire", "wings", "magic"]) {
    const bytes = Buffer.from(await makeSound(name).arrayBuffer());
    assert.equal(bytes.toString("ascii", 0, 4), "RIFF");
    assert.equal(bytes.readUInt32LE(4), bytes.length - 8);
    assert.equal(bytes.readUInt16LE(22), 1);
    assert.equal(bytes.readUInt32LE(24), 24000);
    assert.equal(bytes.readUInt32LE(40), bytes.length - 44);
    const pcm = Array.from({ length: (bytes.length - 44) / 2 }, (_, i) => bytes.readInt16LE(44 + 2 * i));
    assert.ok(Math.max(...pcm) > 1000);
    assert.equal(pcm[0], 0);
    assert.ok(Math.abs(pcm.at(-1)) < 10);
    waves.add(bytes.toString("base64"));
  }
  assert.equal(waves.size, 5);
  assert.throws(() => makeSound("file:///user"));
});

test("dragon flight, edited eyes, pointer bounds and click behaviour survive profile serialization", (t) => {
  const { window, petArt, pet, installEffects } = scene(t);
  const config = {
    studioDragon: "yes",
    skin: "#7750ab",
    eyeColor: "#e2c990",
    speed: "1.5",
    motion: "fly",
    follow: "yes",
    studioEffect: "fire",
  };
  pet.innerHTML = petArt(JSON.parse(JSON.stringify({ config })));
  const dispose = installEffects(window.document.body);
  assert.equal(pet.querySelectorAll(".wyrm-wing").length, 2);
  assert.ok(pet.querySelector('.wyrm-eye [fill="#e2c990"]'));
  const body = pet.querySelector(".studio-body");
  assert.equal(body.dataset.move, "fly");
  assert.equal(parseFloat(body.style.getPropertyValue("--beat")), 1 / 1.5);
  pet.querySelector(".pet-art").getBoundingClientRect = () => ({ width: 100, height: 100, left: 0, top: 0 });
  pet.dispatchEvent(new window.MouseEvent("pointermove", { bubbles: true, clientX: 400 }));
  assert.equal(body.style.translate, "8px -8px");
  pet.click();
  pet.click();
  assert.equal(pet.querySelectorAll(".studio-burst").length, 1);
  assert.ok(pet.querySelector(".studio-burst path"));
  pet.querySelector(".studio-burst").remove();
  pet.classList.add("studio-paused");
  pet.click();
  assert.equal(pet.querySelector(".studio-burst"), null);
  pet.classList.remove("studio-paused");
  dispose();
  pet.click();
  assert.equal(pet.querySelector(".studio-burst"), null);
});

test("studio effects reject markup, unsupported behaviour and arbitrary sound paths", (t) => {
  const { petArt, triggerEffect, pet } = scene(t);
  const payload = '"><img src=x onerror=alert(1)>';
  pet.innerHTML = petArt({
    config: { studioDragon: "yes", sound: payload, studioEffect: payload, motion: payload, speed: payload },
  });
  triggerEffect(pet);
  assert.equal(pet.querySelector(".studio-burst, img, script, [onerror]"), null);
});
