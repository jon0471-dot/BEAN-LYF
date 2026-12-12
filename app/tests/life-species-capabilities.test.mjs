import test from "node:test";
import assert from "node:assert/strict";
import { speciesActions, isSpeciesActionAllowed, validateSpeciesAction } from "../src/life-systems/species-capabilities.mjs";
test("species actions expose a fresh immutable-by-copy list", () => { const a=speciesActions("animal"); a.push("fly"); assert.equal(isSpeciesActionAllowed("animal","fly"),false); });
test("care actions differ by subject kind", () => { assert.equal(isSpeciesActionAllowed("animal","feed"),true); assert.equal(isSpeciesActionAllowed("human_avatar","feed"),false); });
test("unknown kinds fail closed", () => { assert.throws(()=>speciesActions("unknown"),/unsupported/); assert.deepEqual(validateSpeciesAction("creature","dance").valid,false); });
