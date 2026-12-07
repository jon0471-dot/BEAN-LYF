// UI-only mocked IPC. Rust/SQLite regression tests prove actual persistence separately.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import ts from 'typescript';
const source = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8').replace(/^import .*?;\s*$/gm, '');
const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
const tick = () => new Promise(resolve => setTimeout(resolve, 25));
const owner = { id:'owner-beryl', name:'Beryl', appearance:'Original owner Beryl', personality:'The original personality', purpose:'Company', accent:'#a58bc7', isActive:true, createdAt:'before', updatedAt:'before', resting:false, interactionCount:0, lastInteractedAt:null };
const ids = ['beryl','kumo','pip','lumi','moss','nova'];
test('six distinct free illustrations preview first, then explicit adoption, favorite and restore', async () => {
 const dom = new JSDOM('<!doctype html><body><div id="app"></div></body>', { url:'http://localhost/', runScripts:'outside-only', pretendToBeVisual:true });
 const calls=[]; let current=owner.id, adopted=false, favorite=false;
 const library=()=>ids.map(presetId=>({ presetId, name:presetId, appearance:`An original ${presetId} silhouette`, personality:'gentle', purpose:'company', description:`Meet ${presetId}`, preferredInteraction:'gentle pets', accent:'#a58bc7', companionId:presetId==='kumo'&&adopted?'builtin-kumo':null, favorite:presetId==='kumo'&&favorite, isActive:current===`builtin-${presetId}` }));
 dom.window.__invoke=async(method,args)=>{
  calls.push({method,args});
  if(method==='list_companions') return [owner,...(adopted?[{...owner,id:'builtin-kumo',name:'kumo',isActive:current==='builtin-kumo'}]:[])];
  if(method==='local_status') return {appVersion:'test',dataDirectory:'temp',databaseFile:'test',companionCount:adopted?2:1};
  if(method==='list_free_creatures') return library();
  if(method==='adopt_free_creature'){assert.equal(args.presetId,'kumo');adopted=true;current='builtin-kumo';return;}
  if(method==='favorite_free_creature'){favorite=args.favorite;return;}
  if(method==='restore_previous_companion'){current=owner.id;return;}
  if(method==='portrait_preview') return null;
  throw Error(`unexpected mock IPC: ${method}`);
 };
 dom.window.eval(`const invoke=window.__invoke; const isTauri=()=>true;\n${js}`);
 await tick();
 dom.window.document.querySelector('[data-page="collection"]').click(); await tick();
 assert.equal(dom.window.document.querySelectorAll('.free-creature-tile').length,6);
 assert.equal(new Set([...dom.window.document.querySelectorAll('.free-creature-tile img')].map(img=>img.getAttribute('src'))).size,6);
 assert.equal(calls.some(c=>c.method==='adopt_free_creature'),false);
 dom.window.document.querySelector('[data-preview-preset="kumo"]').click();
 assert.match(dom.window.document.querySelector('.free-creature-preview').textContent,/Meet kumo/);
 dom.window.document.querySelector('[data-adopt="kumo"]').click(); await tick();
 assert.equal(calls.filter(c=>c.method==='adopt_free_creature').length,1);
 dom.window.document.querySelector('[data-favorite="kumo"]').click(); await tick(); assert.equal(favorite,true);
 dom.window.document.querySelector('[data-restore-companion]').click(); await tick();
 assert.equal(current,owner.id); assert.equal(owner.appearance,'Original owner Beryl'); dom.window.close();
});

test('free prompt library contains ten categories with ten original copyable prompts each', async () => {
 const dom = new JSDOM('<!doctype html><body><div id="app"></div></body>', { url:'http://localhost/', runScripts:'outside-only', pretendToBeVisual:true });
 let copied = '';
 Object.defineProperty(dom.window.navigator, 'clipboard', { configurable:true, value:{ writeText:async value=>{copied=value;} } });
 const library=()=>ids.map(presetId=>({ presetId, name:presetId, appearance:`An original ${presetId} silhouette`, personality:'gentle', purpose:'company', description:`Meet ${presetId}`, preferredInteraction:'gentle pets', accent:'#a58bc7', companionId:null, favorite:false, isActive:false }));
 dom.window.__invoke=async(method)=>{
  if(method==='list_companions') return [owner];
  if(method==='local_status') return {appVersion:'test',dataDirectory:'temp',databaseFile:'test',companionCount:1};
  if(method==='list_free_creatures') return library();
  if(method==='portrait_preview') return null;
  throw Error(`unexpected mock IPC: ${method}`);
 };
 dom.window.eval(`const invoke=window.__invoke; const isTauri=()=>true;\\n${js}`);
 await tick();
 dom.window.document.querySelector('[data-page="collection"]').click(); await tick();
 const categories=dom.window.document.querySelectorAll('[data-prompt-category]');
 assert.equal(categories.length,10);
 assert.equal(dom.window.document.querySelector('[data-prompt-count]').dataset.promptCount,'100');
 assert.equal(dom.window.document.querySelectorAll('.prompt-idea-card').length,10);
 for (const category of [...categories]) {
  dom.window.document.querySelector('[data-prompt-category="' + category.dataset.promptCategory + '"]').click();
  assert.equal(dom.window.document.querySelectorAll('.prompt-idea-card').length,10);
  assert.equal(dom.window.document.querySelectorAll('[data-copy-prompt]').length,10);
 }
 dom.window.document.querySelector('[data-prompt-category="plant-pals"]').click();
 assert.match(dom.window.document.querySelector('.prompt-idea-grid').textContent,/Sproutacus/);
 dom.window.document.querySelector('[data-copy-prompt="sproutacus"]').click(); await tick();
 assert.match(copied,/Create an original cute living plant mascot illustration named "Sproutacus"/);
 dom.window.document.querySelector('[data-copy-category="plant-pals"]').click(); await tick();
 assert.match(copied,/9\\. Mint Condition/);
 assert.match(copied,/Chilli Chuckles/);
 dom.window.close();
});
