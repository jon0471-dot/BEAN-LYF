import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const source = readFileSync(new URL("../src/studio-effects.ts", import.meta.url), "utf8");
const js = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
function effects(context, window) {
  const api = {};
  new Function("exports", "require", "AudioContext", "window", js)(api, () => ({}), context, window);
  return api;
}
const { makeSound, verifySound } = effects();

test("all presets preserve the 1.2 second default and verify the requested clip length", async () => {
  for (const name of ["roar", "deep", "fire", "wings", "magic", "steps", "laugh", "breath", "landing"]) {
    const original = makeSound(name);
    assert.equal(original.size, 44 + 28800 * 2);
    assert.deepEqual(await original.arrayBuffer(), await makeSound(name, "1.2").arrayBuffer());
    const short = makeSound(name, ".2");
    assert.equal(short.size, 44 + 4800 * 2);
    assert.ok((await verifySound(short, name, "0.2")).includes("0.2 seconds"));
  }
  const long = makeSound("magic", "5");
  assert.equal(long.size, 44 + 120000 * 2);
  assert.match(await verifySound(long, "magic", "5"), /magic.*5 seconds/);
  assert.ok(new Uint8Array(await long.slice(-24000).arrayBuffer()).some(Boolean));
});

test("unsupported effects and invalid lengths fail without substituting a preset or clamping", async () => {
  assert.throws(() => makeSound("whistle", "2"), /available companion sound/);
  for (const value of ["", "-1", "0.199", "5.01", "2s", "0x2", "NaN", "Infinity"]) {
    assert.throws(() => makeSound("roar", value), /duration/);
  }
  const deep = makeSound("deep", "0.625");
  await assert.rejects(verifySound(deep, "roar", "0.625"), /do not match.*roar/);
  await assert.rejects(verifySound(deep, "deep"), /duration/);
});

test("verification detects malformed headers, truncation, silence and one altered PCM sample", async () => {
  const wave = makeSound("breath");
  await assert.rejects(verifySound(wave.slice(0, -2), "breath"), /length/);
  const bytes = new Uint8Array(await wave.arrayBuffer());
  for (const offset of [0, 4, 8, 12, 16, 20, 22, 24, 28, 32, 34, 36, 40]) {
    const damaged = bytes.slice();
    damaged[offset] ^= 1;
    await assert.rejects(verifySound(new Blob([damaged]), "breath"), /header/);
  }
  bytes[bytes.length - 2] ^= 1;
  await assert.rejects(verifySound(new Blob([bytes]), "breath"), /samples do not match/);
  bytes.fill(0, 44);
  await assert.rejects(verifySound(new Blob([bytes]), "breath"), /silent/);
});

test("reaction clicks use the full requested PCM buffer and allow time for a five-second clip", async () => {
  // Capture a synthetic channel in memory. No browser or audio hardware.
  let channel, timeout;
  class FakeContext {
    createBufferSource() {
      return {
        connect() {},
        start() {
          this.onended();
        },
      };
    }
    createBuffer(_, frames) {
      channel = new Float32Array(frames);
      return { getChannelData: () => channel };
    }
    async resume() {}
    close() {}
  }
  const { triggerEffect } = effects(FakeContext, {
    setTimeout: (_, ms) => (timeout = ms),
    clearTimeout() {},
  });
  triggerEffect({ matches: () => true, closest: () => null, dataset: { sfx: "deep", sfxSeconds: "5" } });
  const wav = Buffer.from(await makeSound("deep", "5").arrayBuffer());
  assert.ok(timeout > 5000);
  assert.equal(channel.length, 120000);
  assert.ok(channel.every((v, i) => v * 32768 === wav.readInt16LE(44 + i * 2)));
});
