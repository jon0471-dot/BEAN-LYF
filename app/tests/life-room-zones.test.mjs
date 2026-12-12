import test from "node:test";import assert from "node:assert/strict";
import {validateRoomZones,findRoomZone} from "../src/life-systems/room-zones.mjs";
const zones=[{id:"sleep",label:"Sleep corner",x:0,y:0,width:.4,height:.5},{id:"play",label:"Play area",x:.5,y:.2,width:.5,height:.8}];
test("normalized zones select a room area by point",()=>assert.equal(findRoomZone(zones,.2,.2).id,"sleep"));
test("zones reject duplicate IDs and out-of-bounds geometry",()=>{assert.equal(validateRoomZones([zones[0],zones[0]]).valid,false);assert.equal(validateRoomZones([{id:"x",label:"X",x:.8,y:0,width:.5,height:.5}]).valid,false);});
test("points outside normalized room bounds are rejected",()=>assert.throws(()=>findRoomZone(zones,2,0),/outside/));
