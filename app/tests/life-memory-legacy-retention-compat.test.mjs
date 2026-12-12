import test from "node:test"; import assert from "node:assert/strict";
import { rankMemories, pruneMemories } from "../src/life-systems/memory-recall.mjs";
test("retention remains compatible with timestamp-only legacy snapshots",()=>{assert.equal(pruneMemories([{createdAt:1},{createdAt:2}],1)[0].createdAt,2);});
test("memory search still requires searchable text",()=>{assert.throws(()=>rankMemories([{createdAt:1}],"garden"),TypeError);});
