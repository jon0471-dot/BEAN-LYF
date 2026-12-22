// UI fixture: status only. This does not load a model or prove inference.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import ts from 'typescript';
import { installLatestElementRequestGuard } from './support/latest-element-request-harness.mjs';

const source = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8')
  .replace(/^import .*?;\s*$/gm, '');
const js = ts.transpileModule(source, { compilerOptions: {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None,
} }).outputText;
const tick = () => new Promise(resolve => setTimeout(resolve, 25));

test('missing locked RIISHE model displays local setup without HTML injection or fake generation', async () => {
  const dom = new JSDOM('<!doctype html><body><div id="app"></div></body>', {
    url: 'http://localhost/', runScripts: 'outside-only', pretendToBeVisual: true,
  });
  const calls = [];
  dom.window.__invoke = async (method) => {
    calls.push(method);
    if (method === 'list_companions') return [];
    if (method === 'local_status') return { appVersion: 'test', dataDirectory: 'test', databaseFile: 'test', companionCount: 0 };
    if (method === 'riishe_request') return { available: false, reason: 'The locked RIISHE model is not installed.',
      model_setup: { model_id: 'riishe-qwen35-9b-q4km', model_file: 'Qwen3.5-9B-Q4_K_M.gguf',
        model_sha256: 'a'.repeat(64), model_directories: ['C:\\Models\\<img src=x onerror=alert(1)>'],
        runtime_file: 'C:\\BEAN\\llama-server.exe', runtime_configured: false } };
    throw Error(`unexpected IPC ${method}`);
  };
  dom.window.eval(`${installLatestElementRequestGuard(dom.window)}\nconst invoke = window.__invoke; const isTauri = () => true;\n${js}`);
  await tick();
  dom.window.document.querySelector('[data-page="create"]').click();
  await tick();
  const setup = dom.window.document.querySelector('#chat-model-setup');
  assert.equal(setup.hidden, false);
  assert.match(setup.textContent, /No model is downloaded automatically/);
  assert.match(setup.textContent, /Qwen3.5-9B-Q4_K_M.gguf/);
  assert.equal(setup.querySelector('img'), null);
  assert.equal(calls.filter(x => x === 'riishe_request').length, 1);
  const selector = dom.window.document.querySelector('#chat-specialist');
  selector.value = 'LAXII'; selector.dispatchEvent(new dom.window.Event('change'));
  assert.equal(dom.window.document.querySelector('#chat-send').disabled, true);
  dom.window.document.querySelector('#chat-prompt').value = 'make an image';
  dom.window.document.querySelector('#chat-form').dispatchEvent(new dom.window.Event('submit', { cancelable: true }));
  await tick();
  assert.equal(calls.filter(x => x === 'riishe_request').length, 1, 'unavailable specialist never routes through RIISHE');
  dom.window.close();
});

test("history deletion is per conversation, explicit and blocked on consent withdrawal", async () => {
  const dom = new JSDOM('<!doctype html><body><div id="app"></div></body>', {
    url: "http://localhost/", runScripts: "outside-only", pretendToBeVisual: true,
  });
  const calls = [];
  const get = selector => dom.window.document.querySelector(selector);
  dom.window.__invoke = async (command, args) => {
    if (command === "list_companions") return [];
    if (command === "local_status") return { appVersion: "test", companionCount: 0 };
    if (command !== "riishe_request") throw Error(command);
    calls.push(args);
    if (args.method === "history.list") return { status: "success",
      conversations: [{ conversation_id: "example", latest_content: "<img src=x>", message_count: 2 }] };
    return { status: "success" };
  };
  dom.window.eval(`${installLatestElementRequestGuard(dom.window)}\nconst invoke = window.__invoke; const isTauri = () => true;\n${js}`);
  await tick();
  get('[data-page="create"]').click();
  await tick();
  get("#chat-consent").click();
  get("#chat-list").click();
  await tick();
  assert.equal(get("#chat-saved img"), null);
  assert.equal(get("#chat-saved small").textContent, "<img src=x>");
  const stale = get("#chat-saved details button");
  stale.click();
  get("#chat-saved summary").click();
  get("#chat-consent").click();
  stale.click();
  assert.equal(calls.some(c => c.method === "history.delete"), false);
  get("#chat-consent").click();
  get("#chat-list").click();
  await tick();
  get("#chat-saved summary").click();
  get("#chat-saved details button").click();
  await tick();
  assert.deepEqual(JSON.parse(JSON.stringify(calls.at(-1))), { method: "history.delete", params: {
    conversation_id: "example", history_consent: true, confirmed: true,
  } });
  assert.equal(get("#chat-saved details"), null);
  dom.window.close();
});
