import test from "node:test";import assert from "node:assert/strict";
import {allowedZoneActions,isRoomActionAllowed,validateRoomAction} from "../src/life-systems/room-zone-rules.mjs";
test("room zones expose only their intended care actions",()=>{assert.equal(isRoomActionAllowed("sleep","nap"),true);assert.equal(isRoomActionAllowed("sleep","feed"),false);});
test("unknown zones fail closed",()=>{assert.deepEqual(allowedZoneActions("unknown"),[]);assert.equal(validateRoomAction("unknown","play").valid,false);});
test("returned action arrays cannot mutate policy",()=>{const a=allowedZoneActions("play");a.push("shell");assert.equal(isRoomActionAllowed("play","shell"),false);});
