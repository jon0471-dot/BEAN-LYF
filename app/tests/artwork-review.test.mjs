// Synthetic IPC results are UI fixtures only, never evidence of real LAXII inference.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import ts from 'typescript';

const source = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8')
  .replace(/^import .*?;\s*$/gm, '');
const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.None } }).outputText;
const companion = { id: 'creature-1', name: 'Miso', appearance: 'A cloud fox', personality: 'Gentle',
  purpose: 'Company', accent: '#c99b52', isActive: true, createdAt: 'now', updatedAt: 'now',
  resting: false, interactionCount: 0, lastInteractedAt: null };
const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lZkAAAAASUVORK5CYII=';
const tick = () => new Promise(resolve => setTimeout(resolve, 15));
function running(pending = []) {
  const dom = new JSDOM('<!doctype html><body><div id="app"></div></body>', {
    url: 'http://localhost/', runScripts: 'outside-only', pretendToBeVisual: true });
  const calls = [];
  let current = null, revision = 0;
  dom.window.__invoke = async (method, args) => {
    calls.push({method, args});
    switch (method) {
      case 'list_companions': return [companion];
      case 'local_status': return { appVersion: 'test', dataDirectory: 'test', databaseFile: 'test', companionCount: 1 };
      case 'portrait_preview': return null;
      case 'artwork_state': return { pending, currentAssetId: current, revision, canRollback: revision > 0 };
      case 'artwork_preview': return { assetId: args.assetId, dataUri: image, width: 64,
        height: 64, prompt: 'A cloud fox', generatedUnix: 1234567890 };
      case 'approve_artwork': assert.equal(args.expectedRevision, revision); revision++; current = args.assetId; pending = []; return {};
      case 'reject_artwork': pending = []; return {};
      case 'restore_previous_portrait': assert.equal(args.expectedRevision, revision);
        revision++; current = null; return {};
      default: throw Error(`unexpected mock IPC: ${method}`);
    }
  };
  dom.window.eval(`const invoke = window.__invoke; const isTauri = () => true;\n${js}`);
  return { dom, calls };
}

test('honest empty state and no automatic approval', async () => {
  const { dom, calls } = running();
  await tick();
  dom.window.document.querySelector('[data-page="companions"]').click();
  await tick();
  dom.window.document.querySelector('[data-review]').click();
  await tick();
  const panel = dom.window.document.querySelector('#artwork-review');
  assert.match(panel.textContent, /No pending artwork/);
  assert.equal(panel.querySelector('img'), null);
  assert.equal(calls.some(c => c.method === 'approve_artwork'), false);
  dom.window.close();
});

test('accessible preview requires click, then explicit approval with revision', async () => {
  const { dom, calls } = running([{ assetId: 'a'.repeat(64), status: 'pending' }]);
  await tick();
  dom.window.document.querySelector('[data-page="companions"]').click();
  await tick();
  dom.window.document.querySelector('[data-review]').click();
  await tick();
  assert.equal(calls.some(c => c.method === 'artwork_preview'), false);
  dom.window.document.querySelector('#artwork-review button').click();
  await tick();
  const panel = dom.window.document.querySelector('#artwork-review');
  assert.match(panel.querySelector('img').alt, /Miso/);
  assert.equal(panel.getAttribute('aria-label'), 'Companion artwork review');
  assert.match(panel.textContent, /A cloud fox/);
  assert.equal(calls.some(c => c.method === 'approve_artwork'), false);
  [...panel.querySelectorAll('button')].find(b => b.textContent === 'Approve as portrait').click();
  await tick();
  const approval = calls.find(c => c.method === 'approve_artwork');
  assert.deepEqual(JSON.parse(JSON.stringify(approval.args)), { companionId: 'creature-1',
    assetId: 'a'.repeat(64), expectedRevision: 0 });
  dom.window.close();
});

test('rejection leaves portrait approval command untouched', async () => {
  const { dom, calls } = running([{ assetId: 'b'.repeat(64), status: 'pending' }]);
  await tick(); dom.window.document.querySelector('[data-page="companions"]').click();
  await tick(); dom.window.document.querySelector('[data-review]').click();
  await tick(); dom.window.document.querySelector('#artwork-review button').click();
  await tick();
  [...dom.window.document.querySelectorAll('#artwork-review button')]
    .find(b => b.textContent === 'Reject artwork').click();
  await tick();
  assert.equal(calls.filter(c => c.method === 'reject_artwork').length, 1);
  assert.equal(calls.some(c => c.method === 'approve_artwork'), false);
  dom.window.close();
});


test('rollback control appears only after approval and is explicit', async () => {
  const { dom, calls } = running([{ assetId: 'c'.repeat(64), status: 'pending' }]);
  await tick(); dom.window.document.querySelector('[data-page="companions"]').click();
  await tick(); dom.window.document.querySelector('[data-review]').click();
  await tick();
  assert.equal(dom.window.document.querySelector('#artwork-review').textContent.includes('Restore previous portrait'), false);
  dom.window.document.querySelector('#artwork-review button').click();
  await tick();
  [...dom.window.document.querySelectorAll('#artwork-review button')]
    .find(b => b.textContent === 'Approve as portrait').click();
  await tick();
  const button = [...dom.window.document.querySelectorAll('#artwork-review button')]
    .find(b => b.textContent === 'Restore previous portrait');
  assert.ok(button);
  assert.equal(calls.some(c => c.method === 'restore_previous_portrait'), false);
  button.click(); await tick();
  assert.equal(calls.filter(c => c.method === 'restore_previous_portrait').length, 1);
  dom.window.close();
});
