import test from "node:test";
import assert from "node:assert/strict";
import { normalizeSoundPolicy, resolveSoundOutput } from "../src/life-systems/sound-accessibility.mjs";
test("background audio is opt-in and captions default on",()=>{const p=normalizeSoundPolicy();assert.equal(p.backgroundAudioEnabled,false);assert.equal(p.captionsEnabled,true);});
test("quiet hours mute playback without disabling captions",()=>assert.deepEqual(resolveSoundOutput({}, {quietHours:true}),{effects:false,backgroundAudio:false,volume:0,captions:true}));
test("volume and boolean fields are validated",()=>{assert.throws(()=>normalizeSoundPolicy({volume:-1}),/volume/);assert.throws(()=>normalizeSoundPolicy({effectsEnabled:1}),/boolean/);});
