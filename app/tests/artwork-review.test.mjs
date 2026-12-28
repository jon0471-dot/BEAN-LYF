// Synthetic IPC results are UI fixtures only, never evidence of real LAXII inference.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import ts from 'typescript';
import { installLatestElementRequestGuard } from './support/latest-element-request-harness.mjs';

const source = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8')
  .replace(/^import .*?;\s*$/gm, '');
const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.None } }).outputText;
const helpers = ['pet-art', 'studio-intent', 'studio-inspection', 'portrait-review'].map(name => [
  './' + name, ts.transpileModule(readFileSync(new URL('../src/' + name + '.ts', import.meta.url), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }
  }).outputText
]);
const companion = { id: 'creature-1', name: 'Miso', appearance: 'A cloud fox', personality: 'Gentle',
  purpose: 'Company', accent: '#c99b52', isActive: true, createdAt: 'now', updatedAt: 'now',
  resting: false, interactionCount: 0, lastInteractedAt: null };
const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lZkAAAAASUVORK5CYII=';
const tick = () => new Promise(resolve => setTimeout(resolve, 15));
function running(pending = [], options = {}) {
  const dom = new JSDOM('<!doctype html><body><div id="app"></div></body>', {
    url: 'http://localhost/', runScripts: 'outside-only', pretendToBeVisual: true });
  const calls = [];
  let current = options.approved?.assetId ?? null, revision = 0, generatedPending = [], polls = 0;
  dom.window.__invoke = async (method, args) => {
    calls.push({method, args});
    switch (method) {
      case 'list_companions': return [companion];
      case 'local_status': return { appVersion: 'test', dataDirectory: 'test', databaseFile: 'test', companionCount: 1 };
      case 'portrait_preview': return options.approved ?? null;
      case 'artwork_state': return { pending: [...pending, ...generatedPending], currentAssetId: current, revision, canRollback: revision > 0 };
      case 'artwork_preview': return options.preview?.(args.assetId) ?? { assetId: args.assetId, dataUri: image, width: 64,
        height: 64, prompt: 'A cloud fox', generatedUnix: 1234567890 };
      case 'approve_artwork': assert.equal(args.expectedRevision, revision); revision++; current = args.assetId; pending = []; return {};
      case 'reject_artwork':
        pending = pending.filter(p => p.assetId !== args.assetId);
        generatedPending = generatedPending.filter(p => p.assetId !== args.assetId);
        return {};
      case 'restore_previous_portrait': assert.equal(args.expectedRevision, revision);
        revision++; current = null; return {};
      case 'reference_generate': return { status: 'accepted', request_id: 'guided-1' };
      case 'riishe_request':
        if (args.method === 'image.generate.start') return { status: 'accepted', request_id: 'image-request-1' };
        if (args.method === 'image.poll') {
          generatedPending = [{ assetId: 'd'.repeat(64), status: 'pending' }];
          if (options.earlyResult && polls++) return { status: 'completed', events: [], has_more: false };
          return { status: options.earlyResult ? 'running' : 'completed', events: [{ kind: 'result', asset_id: 'd'.repeat(64), sha256: 'd'.repeat(64), width: 512, height: 512 }], has_more: false };
        }
        if (args.method === 'image.close') return { status: 'closed' };
        if (args.method === 'image.cancel') return { status: 'cancelling' };
        throw Error('unexpected local method ' + args.method);
      default: throw Error(`unexpected mock IPC: ${method}`);
    }
  };
  const modules = {};
  for (const [key, code] of helpers) {
    new dom.window.Function('exports', 'require', code)(modules[key] = {}, name => modules[name]);
  }
  dom.window.portraitReview = modules['./portrait-review'];
  dom.window.eval(`${installLatestElementRequestGuard(dom.window)}\nconst invoke = window.__invoke; const isTauri = () => true;\n${js}`);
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
  assert.match(dom.window.document.querySelector('.artwork-generation').textContent, /Rejected proposal’s recorded brief · A cloud fox/);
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


test('generation stores a pending artwork proposal and never auto-approves it', async () => {
  const { dom, calls } = running();
  await tick(); dom.window.document.querySelector('[data-page="companions"]').click();
  await tick(); dom.window.document.querySelector('[data-review]').click();
  await tick();
  const panel = dom.window.document.querySelector('#artwork-review');
  const appearance = panel.querySelector('#artwork-appearance');
  appearance.value = 'A small silver cloud fox with amber eyes';
  panel.querySelector('#artwork-generate').click();
  for (let i = 0; i < 12; i++) await tick();
  const start = calls.find(c => c.method === 'riishe_request' && c.args.method === 'image.generate.start');
  assert.ok(start, 'explicit create action must start the local LAXII route');
  assert.equal(start.args.params.companion_id, 'creature-1');
  assert.equal(start.args.params.name, 'Miso');
  assert.equal(start.args.params.appearance, 'A small silver cloud fox with amber eyes');
  assert.ok(calls.some(c => c.method === 'riishe_request' && c.args.method === 'image.poll'));
  assert.ok(calls.some(c => c.method === 'riishe_request' && c.args.method === 'image.close'));
  assert.ok(dom.window.document.querySelector('#artwork-review').textContent.includes('Open pending artwork preview'));
  assert.equal(calls.some(c => c.method === 'approve_artwork'), false);
  assert.equal(calls.some(c => c.method === 'restore_previous_portrait'), false);
  dom.window.close();
});

const referenceBytes = readFileSync(new URL('../public/branding/bean-lyf-logo-light.png', import.meta.url));

async function openGenerator(...args) {
  const { dom, calls } = running(...args);
  const get = selector => dom.window.document.querySelector(selector);
  await tick();
  get('[data-page="companions"]').click();
  await tick();
  get('[data-review]').click();
  await tick();
  const input = get('#artwork-reference');
  const select = (bytes, type = 'image/png') => {
    const file = new dom.window.File([bytes], 'private.png', { type });
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new dom.window.Event('change'));
  };
  return { dom, calls, get, select };
}

test('reference guidance requires fresh consent per selection and passes only the approved PNG to native inference', async () => {
  const { dom, calls, get, select } = await openGenerator();
  const consent = get('#reference-consent');
  const generate = get('#artwork-generate');
  let reads = 0;
  const read = dom.window.FileReader.prototype.readAsArrayBuffer;
  dom.window.FileReader.prototype.readAsArrayBuffer = function (file) { reads++; return read.call(this, file); };
  select(referenceBytes);
  generate.click();
  assert.equal(generate.disabled, true);
  assert.equal(reads, 0);
  consent.click();
  assert.equal(generate.disabled, false);
  select(referenceBytes);
  assert.equal(consent.checked, false);
  assert.equal(generate.disabled, true);
  consent.click();
  generate.click();
  generate.click();
  for (let i = 0; i < 40 && !calls.some(c => c.args?.method === 'image.close'); i++) await tick();
  assert.equal(reads, 1);
  const starts = calls.filter(c => c.method === 'reference_generate');
  assert.equal(starts.length, 1);
  const payload = starts[0].args;
  assert.deepEqual(Object.keys(payload).sort(), ['consent', 'pngBase64', 'request']);
  assert.equal(payload.consent, true);
  assert.equal(payload.request.companion_id, companion.id);
  assert.equal(payload.request.appearance, companion.appearance);
  assert.equal(payload.pngBase64, referenceBytes.toString('base64'));
  assert.ok(calls.some(c => c.args?.method === 'image.poll' && c.args.params.request_id === 'guided-1'));
  assert.ok(calls.some(c => c.args?.method === 'image.close' && c.args.params.request_id === 'guided-1'));
  assert.equal(calls.some(c => c.args?.method === 'image.generate.start' || c.method === 'approve_artwork'), false);
  assert.equal(get('#reference-consent').checked, false);
  assert.equal(get('#artwork-reference').value, '');
  assert.equal(dom.window.localStorage.length, 0);
  dom.window.close();
});

test('reference selection blocks invalid sizes, types, headers and dimensions without falling back to generation', async () => {
  const { dom, calls, get, select } = await openGenerator();
  const consent = get('#reference-consent');
  const generate = get('#artwork-generate');
  for (const [bytes, type] of [[new Uint8Array(0)], [new Uint8Array(4 * 1024 * 1024 + 1)], [referenceBytes, 'image/jpeg']]) {
    select(bytes, type);
    assert.equal(consent.closest('label').hidden, true);
    assert.equal(generate.disabled, true);
  }
  const small = Buffer.from(referenceBytes);
  small.writeUInt32BE(63, 16);
  const large = Buffer.from(referenceBytes);
  large.writeUInt32BE(1025, 20);
  const grayscale = Buffer.from(referenceBytes);
  grayscale[25] = 0;
  for (const bytes of [Buffer.from('invalid'), small, large, grayscale]) {
    select(bytes);
    consent.click();
    generate.click();
    for (let i = 0; i < 40 && consent.disabled; i++) await tick();
    assert.equal(consent.checked, false);
    assert.equal(generate.disabled, true);
    assert.match(get('#artwork-generation-status').textContent, /Choose a/);
  }
  assert.equal(calls.some(c => c.method === 'reference_generate' || c.method === 'riishe_request'), false);
  dom.window.close();
});

test('cancel during reference read discards permission and never starts a job', async () => {
  const { dom, calls, get, select } = await openGenerator();
  select(referenceBytes);
  get('#reference-consent').click();
  get('#artwork-generate').click();
  get('#artwork-cancel').click();
  await tick();
  assert.equal(calls.some(c => c.method === 'reference_generate' || c.method === 'riishe_request'), false);
  assert.equal(get('#reference-consent').checked, false);
  assert.equal(get('#artwork-generate').disabled, true);
  assert.match(get('#artwork-generation-status').textContent, /cancelled/);
  dom.window.close();
});

test('cancelling during pixel inspection consumes permission before any native generation', async () => {
  const { dom, calls, get, select } = await openGenerator();
  let finish;
  dom.window.Image = class {
    decode() { return new Promise(resolve => { finish = resolve; }); }
  };
  select(referenceBytes);
  get('#reference-consent').click();
  get('#artwork-generate').click();
  for (let i = 0; i < 40 && !finish; i++) await tick();
  assert.equal(typeof finish, 'function');
  get('#artwork-cancel').click();
  finish();
  await tick();
  assert.equal(calls.some(c => c.method === 'reference_generate' || c.method === 'riishe_request'), false);
  assert.equal(get('#reference-consent').checked, false);
  assert.match(get('#artwork-generation-status').textContent, /cancelled/);
  dom.window.close();
});

test('only the matching proposal gets a one-use comparison, preserves its brief on rejection and waits for approval', async () => {
  const approved = { assetId: 'a'.repeat(64), dataUri: 'data:image/png;base64,YQ==' };
  const pending = [{ assetId: 'b'.repeat(64), status: 'pending' }];
  const { dom, calls, get, select } = await openGenerator(pending, { approved, earlyResult: true });
  // Supply sampled pixels for three inputs while exercising the real inspection and comparison code.
  dom.window.Image = class { naturalWidth = 1; naturalHeight = 1; async decode() {} };
  dom.window.HTMLCanvasElement.prototype.getContext = () => ({
    drawImage(source) { this.src = source.src; },
    getImageData() {
      const rgb = this.src === approved.dataUri ? [0, 0, 255] : this.src === image ? [0, 255, 0] : [255, 0, 0];
      return { data: new Uint8ClampedArray([...rgb, 255]) };
    },
  });
  const brief = 'A fox with cyan eyes and a silver crown, no scarf.';
  const style = 'Ink wash <b>study</b>';
  get('#artwork-appearance').value = brief;
  get('#artwork-style').value = style;
  select(referenceBytes);
  get('#reference-consent').click();
  get('#artwork-generate').click();
  for (let i = 0; i < 60 && !calls.some(c => c.args?.method === 'image.close'); i++) await tick();
  const buttons = dom.window.document.querySelectorAll('#artwork-review > button[aria-label]');
  assert.equal(buttons.length, 2);
  assert.equal(calls.some(c => c.method === 'artwork_preview'), false);
  buttons[0].click();
  await tick();
  assert.doesNotMatch(get('#artwork-preview').textContent, /#ff0000|One-time reference → proposal/);
  buttons[1].click();
  await tick();
  const review = get('#artwork-preview').textContent;
  assert.match(review, /Approved portrait → proposal .*#0000ff → #00ff00/);
  assert.match(review, /One-time reference → proposal .*#ff0000 → #00ff00/);
  assert.match(review, /NEEDS USER INPUT · Subject · Fox/);
  assert.match(review, /NEEDS USER INPUT · Accessory · Crown/);
  assert.match(review, /NEEDS USER INPUT · Exclude · scarf/);
  assert.match(review, /Measurements cannot confirm identity/);
  assert.doesNotMatch(review, /COMPLETED|identity verified/i);
  assert.equal(get('#artwork-preview b'), null);
  assert.equal(get('#artwork-preview details img').src, approved.dataUri);
  get('#artwork-preview .secondary-button').click();
  await tick();
  assert.equal(get('#artwork-appearance').value, brief);
  assert.equal(get('#artwork-style').value, style);
  assert.equal(get('#reference-consent').checked, false);
  assert.equal(calls.filter(c => c.method === 'reference_generate').length, 1);
  assert.equal(calls.some(c => c.method === 'approve_artwork'), false);
  assert.equal(dom.window.localStorage.length, 0);
  dom.window.close();
});

test('unresolved requests and isolated pixel edits never start a whole portrait redraw', async () => {
  const { dom, calls, get } = await openGenerator();
  for (const [text, state] of [
    ['Make it better', /NEEDS USER INPUT/],
    ['Change only the eyes to cyan', /NOT SUPPORTED/],
  ]) {
    get('#artwork-appearance').value = text;
    get('#artwork-generate').click();
    await tick();
    assert.match(get('#artwork-generation-status').textContent, state);
    assert.equal(get('#artwork-appearance').value, text);
  }
  assert.equal(calls.some(c => c.method === 'reference_generate' || c.method === 'riishe_request'), false);
  dom.window.close();
});

test('a delayed preview cannot replace the newer selection or attach the wrong decision', async () => {
  const first = 'a'.repeat(64), last = 'b'.repeat(64);
  const pending = [first, last].map(assetId => ({ assetId, status: 'pending' }));
  let release;
  const slow = new Promise(resolve => { release = resolve; });
  const preview = async assetId => {
    if (assetId === first) await slow;
    return { assetId, dataUri: image, prompt: assetId === first ? 'Old prompt' : 'Latest prompt', width: 64, height: 64 };
  };
  const { dom, calls, get } = await openGenerator(pending, { preview });
  const buttons = dom.window.document.querySelectorAll('#artwork-review > button[aria-label]');
  buttons[0].click();
  buttons[1].click();
  await tick();
  release();
  await tick();
  const text = get('#artwork-preview').textContent;
  assert.match(text, /Latest prompt/);
  assert.match(text, /Pixel measurements unavailable/);
  assert.doesNotMatch(text, /Old prompt/);
  get('#artwork-preview .primary-button').click();
  await tick();
  assert.equal(calls.find(c => c.method === 'approve_artwork').args.assetId, last);
  dom.window.close();
});
