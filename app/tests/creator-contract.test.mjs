import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync(new URL('../src/creator-contract.ts', import.meta.url), 'utf8');
const js = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const loaded = { exports: {} };
new Function('module', 'exports', js)(loaded, loaded.exports);
const api = loaded.exports;

const timestamp = '2026-12-08T00:00:00.000Z';
const profile = {
  schemaVersion: 1,
  id: 'character-001',
  name: 'Miso',
  kind: 'creature',
  description: 'A small cloud fox companion.',
  appearance: { traits: ['soft silver fur', 'amber eyes'], palette: ['#c9cbd2', '#c99b52'] },
  artDirection: { style: 'illustration_2d' },
  referenceAssetIds: [],
  currentVersion: 1,
  createdAt: timestamp,
  updatedAt: timestamp,
};
const asset = {
  schemaVersion: 1,
  id: 'asset-001',
  characterId: 'character-001',
  origin: 'user_import',
  relativePath: 'characters/character-001/assets/asset-001.png',
  mediaType: 'image/png',
  byteLength: 1024,
  sha256: 'a'.repeat(64),
  width: 512,
  height: 512,
  sourceAssetIds: [],
  reviewState: 'pending_review',
  createdAt: timestamp,
};

test('accepts a versioned character profile and rejects unknown schema versions', () => {
  assert.equal(api.validateCharacterProfileV1(profile).valid, true);
  assert.equal(api.validateCharacterProfileV1({ ...profile, schemaVersion: 2 }).valid, false);
});

test('character versions must match the exact immutable profile snapshot', () => {
  const version = {
    characterId: profile.id,
    version: 1,
    profileSnapshot: profile,
    reviewState: 'draft',
    createdAt: timestamp,
  };
  assert.equal(api.validateCharacterVersionV1(version).valid, true);
  assert.equal(api.validateCharacterVersionV1({ ...version, version: 2 }).valid, false);
  assert.equal(api.validateCharacterVersionV1({ ...version, reviewState: 'approved' }).valid, false);
});

test('relative paths reject traversal, absolute paths and Windows path separators', () => {
  assert.equal(api.isSafeRelativeAssetPath(asset.relativePath), true);
  for (const path of ['/absolute/file.png', '../outside.png', 'characters/../secret.png',
    'C:\\\\Users\\\\image.png', 'characters\\\\image.png', 'characters//image.png', './image.png']) {
    assert.equal(api.isSafeRelativeAssetPath(path), false, path);
  }
});

test('asset contract enforces file bounds, lowercase hashes and valid provenance', () => {
  assert.equal(api.validateCharacterAssetV1(asset).valid, true);
  assert.equal(api.validateCharacterAssetV1({ ...asset, byteLength: 0 }).valid, false);
  assert.equal(api.validateCharacterAssetV1({ ...asset, sha256: 'A'.repeat(64) }).valid, false);
  assert.equal(api.validateCharacterAssetV1({ ...asset, width: 8192, height: 8192 }).valid, false);
});

test('local generated assets require explicit model and runtime provenance', () => {
  assert.equal(api.validateCharacterAssetV1({ ...asset, origin: 'local_generated' }).valid, false);
  const generated = {
    modelId: 'tiny-sd',
    modelVersion: 'cad0bd7',
    modelSha256: 'b'.repeat(64),
    runtimeId: 'stable-diffusion.cpp',
    runtimeRevision: 'c'.repeat(40),
    runtimeSha256: 'd'.repeat(64),
    requestId: 'request-001',
    generatedAt: timestamp,
  };
  assert.equal(api.validateCharacterAssetV1({
    ...asset, origin: 'local_generated', provenance: generated,
  }).valid, true);
});

test('edited assets require a source and cannot reference themselves', () => {
  assert.equal(api.validateCharacterAssetV1({ ...asset, origin: 'edited' }).valid, false);
  assert.equal(api.validateCharacterAssetV1({
    ...asset, origin: 'edited', sourceAssetIds: ['asset-002'],
  }).valid, true);
  assert.equal(api.validateCharacterAssetV1({
    ...asset, origin: 'edited', sourceAssetIds: ['asset-001'],
  }).valid, false);
});

test('human image consent requires an affirmative permission confirmation', () => {
  const consent = {
    schemaVersion: 1,
    assetId: 'asset-001',
    consentVersion: 'human-image-v1',
    consentedAt: timestamp,
    permissionConfirmed: true,
  };
  assert.equal(api.validateHumanImageConsentV1(consent).valid, true);
  assert.equal(api.validateHumanImageConsentV1({ ...consent, permissionConfirmed: false }).valid, false);
});

test('creator briefs are reviewable and reject unsupported style or invalid references', () => {
  const brief = {
    schemaVersion: 1,
    id: 'brief-001',
    name: 'Miso',
    subjectKind: 'creature',
    description: 'A silver cloud fox.',
    appearance: profile.appearance,
    artDirection: profile.artDirection,
    referenceAssetIds: [],
    state: 'ready_for_review',
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  assert.equal(api.validateCreatorBriefV1(brief).valid, true);
  assert.equal(api.validateCreatorBriefV1({
    ...brief, artDirection: { style: 'unrestricted_style' },
  }).valid, false);
  assert.equal(api.validateCreatorBriefV1({
    ...brief, referenceAssetIds: ['bad id'],
  }).valid, false);
});

test("relative asset paths reject Windows device names in any segment", () => {
  for (const path of [
    "characters/CON/file.png", "characters/NUL.txt", "characters/AUX", "characters/PRN.png",
    "characters/COM1", "characters/LPT9.data",
  ]) {
    assert.equal(api.isSafeRelativeAssetPath(path), false, path);
  }
});

test("relative asset paths reject Windows trailing-dot and trailing-space aliases", () => {
  for (const path of [
    "characters/name./file.png", "characters/name /file.png",
    "characters/file.png.", "characters/file.png ",
  ]) {
    assert.equal(api.isSafeRelativeAssetPath(path), false, path);
  }
  assert.equal(api.isSafeRelativeAssetPath("characters/character-01/assets/portrait.png"), true);
});

test("creator profile timestamps must be chronologically ordered", () => {
  assert.equal(api.validateCharacterProfileV1({
    ...profile, createdAt: "2026-12-09T00:00:00.000Z", updatedAt: "2026-12-08T00:00:00.000Z",
  }).valid, false);
});

test("version createdAt must match the saved profile snapshot timestamp", () => {
  const version = {
    characterId: profile.id, version: profile.currentVersion,
    profileSnapshot: profile, reviewState: "draft", createdAt: timestamp,
  };
  assert.equal(api.validateCharacterVersionV1(version).valid, true);
  assert.equal(api.validateCharacterVersionV1({ ...version, createdAt: "2026-12-09T00:00:00.000Z" }).valid, false);
});

test("creator briefs enforce native unlinked-reference and timestamp rules", () => {
  const brief = {
    schemaVersion: 1, id: "brief-001", name: "Miso", subjectKind: "creature",
    description: "A cloud fox.", appearance: profile.appearance,
    artDirection: profile.artDirection, referenceAssetIds: [], state: "draft",
    createdAt: timestamp, updatedAt: timestamp,
  };
  assert.equal(api.validateCreatorBriefV1(brief).valid, true);
  assert.equal(api.validateCreatorBriefV1({ ...brief, referenceAssetIds: ["asset-1"] }).valid, false);
  assert.equal(api.validateCreatorBriefV1({
    ...brief, createdAt: "2026-12-09T00:00:00.000Z", updatedAt: timestamp,
  }).valid, false);
});

test("RFC3339 timestamps reject impossible calendar dates and clock components", () => {
  for (const invalid of [
    "2026-02-30T00:00:00.000Z",
    "2026-04-31T12:00:00Z",
    "2026-13-01T00:00:00Z",
    "2026-01-01T24:00:00Z",
    "2026-01-01T10:60:00Z",
    "2026-01-01T10:00:60Z",
    "2026-01-01T10:00:00+25:00",
    "2026-01-01T10:00:00+05:60",
  ]) {
    assert.equal(api.validateCharacterProfileV1({ ...profile, createdAt: invalid }).valid, false, invalid);
  }
});

test("RFC3339 timestamps accept real leap days and supported timezone offsets", () => {
  assert.equal(api.validateCharacterProfileV1({
    ...profile, createdAt: "2024-02-29T23:59:59.123456789Z",
    updatedAt: "2024-03-01T05:29:59.123456789+05:30",
  }).valid, true);
  assert.equal(api.validateCharacterProfileV1({
    ...profile, createdAt: "2026-12-08T00:00:00-04:00",
    updatedAt: "2026-12-08T04:00:00Z",
  }).valid, true);
});


test("creator brief validator only accepts states supported by native save operations", () => {
  const brief = {
    schemaVersion: 1, id: "brief-001", name: "Miso", subjectKind: "creature",
    description: "A silver cloud fox.", appearance: profile.appearance,
    artDirection: profile.artDirection, referenceAssetIds: [],
    createdAt: timestamp, updatedAt: timestamp,
  };
  assert.equal(api.validateCreatorBriefV1({ ...brief, state: "draft" }).valid, true);
  assert.equal(api.validateCreatorBriefV1({ ...brief, state: "ready_for_review" }).valid, true);
  assert.equal(api.validateCreatorBriefV1({ ...brief, state: "approved" }).valid, false);
  assert.equal(api.validateCreatorBriefV1({ ...brief, state: "rejected" }).valid, false);
});
