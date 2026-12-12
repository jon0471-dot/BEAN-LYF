import test from "node:test";import assert from "node:assert/strict";import {summarizeCharacterProfileChanges} from "../src/creator-systems/character-profile-diff.mjs";
const p={id:"c1",name:"Miso",kind:"animal",description:"fox",appearance:{traits:["silver"],palette:["#aaa"]},artDirection:{style:"2d_illustration"},referenceAssetIds:[]};
test("profile diff reports only changed identity fields",()=>assert.deepEqual(summarizeCharacterProfileChanges(p,{...p,name:"Miso Fox"}),{characterId:"c1",changed:true,changedFields:["name"]}));
test("nested object key order does not create false changes",()=>assert.equal(summarizeCharacterProfileChanges(p,{...p,appearance:{palette:["#aaa"],traits:["silver"]}}).changed,false));
test("profiles with different IDs cannot be compared as versions",()=>assert.throws(()=>summarizeCharacterProfileChanges(p,{...p,id:"c2"}),/same character/));
