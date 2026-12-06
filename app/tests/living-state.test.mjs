import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync(new URL('../src/living-state.ts', import.meta.url), 'utf8');
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS,
  target: ts.ScriptTarget.ES2022 } }).outputText;
const module = { exports: {} };
new Function('module', 'exports', js)(module, module.exports);
const { initialLivingState, transitionLiving, moodMessage } = module.exports;

test('rest and wake never produce an interaction or fake inference', () => {
  let state = initialLivingState(true);
  assert.equal(transitionLiving(state, 'attention', 'playful').mood, 'sleeping');
  assert.equal(transitionLiving(state, 'pet', 'gentle').touches, 0);
  state = transitionLiving(state, 'wake', 'gentle');
  assert.equal(state.mood, 'idle');
  assert.equal(moodMessage(state.mood, 'Miso'), 'Miso is here with you.');
  assert.equal(transitionLiving(state, 'nap', 'gentle').mood, 'sleeping');
});

test('repeated touches respect a companion personality without random switching', () => {
  const touches = (personality) => {
    let state = initialLivingState(false);
    const moods = [];
    for (let i = 0; i < 4; i++) {
      state = transitionLiving(state, 'pet', personality); moods.push(state.mood);
    }
    return moods;
  };
  assert.deepEqual(touches('Gentle and calm'), ['happy', 'happy', 'curious', 'comfort']);
  assert.deepEqual(touches('Playful and bold'), ['happy', 'happy', 'curious', 'excited']);
  assert.equal(transitionLiving(initialLivingState(false), 'attention', 'gentle').mood, 'curious');
});
