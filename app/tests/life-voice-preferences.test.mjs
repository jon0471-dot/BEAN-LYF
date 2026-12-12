import test from "node:test";
import assert from "node:assert/strict";
import { normalizeVoicePreferences, shouldSpeak } from "../src/life-systems/voice-preferences.mjs";
test("voice stays disabled unless the owner opts in",()=>assert.equal(normalizeVoicePreferences().enabled,false));
test("speech requires owner initiation and available text",()=>{const p={enabled:true};assert.equal(shouldSpeak(p,{ownerInitiated:true,textAvailable:true}),true);assert.equal(shouldSpeak(p,{ownerInitiated:false,textAvailable:true}),false);});
test("invalid volume and locale are rejected",()=>{assert.throws(()=>normalizeVoicePreferences({volume:101}),/volume/);assert.throws(()=>normalizeVoicePreferences({locale:"../../x"}),/locale/);});
