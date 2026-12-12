import test from "node:test";import assert from "node:assert/strict";
import {normalizeInteractionPermissions,isInteractionAllowed} from "../src/life-systems/interaction-permissions.mjs";
test("unspecified interactions are denied by default",()=>assert.equal(isInteractionAllowed({}, "play"),false));
test("sensitive actions require explicit permission and owner initiation",()=>{const p={"read-active-window":true};assert.equal(isInteractionAllowed(p,"read-active-window"),false);assert.equal(isInteractionAllowed(p,"read-active-window",{ownerInitiated:true}),true);});
test("unknown permissions are rejected and unknown actions fail closed",()=>{assert.throws(()=>normalizeInteractionPermissions({shell:true}),/unknown/);assert.equal(isInteractionAllowed({},"shell"),false);});
