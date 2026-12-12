import test from "node:test"; import assert from "node:assert/strict";
import { rankMemories, pruneMemories } from "../src/life-systems/memory-recall.mjs";
test("memory ranking rejects NaN and infinite timestamps",()=>{assert.throws(()=>rankMemories([{text:"garden",createdAt:NaN}],"garden"),TypeError);assert.throws(()=>rankMemories([{text:"garden",createdAt:Infinity}],"garden"),TypeError);});
test("memory pruning rejects malformed records rather than sorting unstable values",()=>{assert.throws(()=>pruneMemories([{text:"bad",createdAt:-1}]),TypeError);assert.throws(()=>pruneMemories([{createdAt:1}]),TypeError);});
test("valid memories retain relevance and recency ranking",()=>{const results=rankMemories([{text:"garden",createdAt:1},{text:"garden walk",createdAt:2}],"garden");assert.equal(results[0].createdAt,2);assert.equal(pruneMemories(results,1).length,1);});
