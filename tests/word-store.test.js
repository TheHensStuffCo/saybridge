'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const constants = require('../src/shared/constants');
const { createWordStore, MAX_WORD_FILE_BYTES } = require('../src/main/word-store');
const { createSettingsStore, SETTING_KEYS } = require('../src/main/settings-store');

function withTempDir(run) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sfm-words-'));
  try {
    return run(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('saves only changed tabs to words.json and loads them back', () => {
  withTempDir((dir) => {
    const store = createWordStore({ directory: dir });
    assert.equal(store.filePath, path.join(dir, 'words.json'));
    assert.deepEqual(store.load(), {});

    const original = constants.WORD_SETS[0].words.slice();
    const unchanged = store.saveTab('everyday', original);
    assert.equal(unchanged.ok, true);
    assert.deepEqual(unchanged.tabs, {});
    assert.deepEqual(JSON.parse(fs.readFileSync(store.filePath, 'utf8')), {});

    const saved = store.saveTab('everyday', ['Water', '  Dr.   Pepper  ', '', 'Tea']);
    assert.equal(saved.ok, true);
    assert.deepEqual(saved.tabs, { everyday: ['Water', 'Dr. Pepper', 'Tea'] });
    assert.deepEqual(store.load(), { everyday: ['Water', 'Dr. Pepper', 'Tea'] });
    assert.deepEqual(JSON.parse(fs.readFileSync(store.filePath, 'utf8')), {
      everyday: ['Water', 'Dr. Pepper', 'Tea']
    });
  });
});

test('putting back original words removes only that tab and all empty words save', () => {
  withTempDir((dir) => {
    const store = createWordStore({ directory: dir });
    store.saveTab('everyday', ['Water']);
    store.saveTab('breakfast', ['Eggs']);
    assert.deepEqual(store.load(), { everyday: ['Water'], breakfast: ['Eggs'] });

    const restored = store.saveTab('everyday', constants.WORD_SETS[0].words);
    assert.equal(restored.ok, true);
    assert.deepEqual(restored.tabs, { breakfast: ['Eggs'] });
    assert.deepEqual(JSON.parse(fs.readFileSync(store.filePath, 'utf8')), { breakfast: ['Eggs'] });

    const empty = store.saveTab('breakfast', Array(12).fill(''));
    assert.equal(empty.ok, true);
    assert.deepEqual(empty.tabs, { breakfast: [] });
    assert.deepEqual(store.load(), { breakfast: [] });
  });
});

test('a damaged or oversized words file falls back to original words', () => {
  withTempDir((dir) => {
    const store = createWordStore({ directory: dir });
    fs.writeFileSync(store.filePath, '{broken json', 'utf8');
    assert.deepEqual(store.load(), {});

    fs.writeFileSync(store.filePath, 'x'.repeat(MAX_WORD_FILE_BYTES + 1), 'utf8');
    assert.deepEqual(store.load(), {});

    fs.rmSync(store.filePath);
    assert.deepEqual(store.load(), {});
  });
});

test('one broken tab falls back while another valid tab still loads', () => {
  withTempDir((dir) => {
    const store = createWordStore({ directory: dir });
    fs.writeFileSync(store.filePath, JSON.stringify({
      everyday: ['water', 5],
      breakfast: ['Eggs', 'Toast'],
      lunch: Array(13).fill('word'),
      unknown: ['Nope']
    }), 'utf8');
    assert.deepEqual(store.load(), { breakfast: ['Eggs', 'Toast'] });
  });
});

test('a failed save throws and leaves the previous words file unchanged', () => {
  withTempDir((dir) => {
    const store = createWordStore({ directory: dir });
    store.saveTab('breakfast', ['Eggs']);
    const before = fs.readFileSync(store.filePath, 'utf8');
    fs.mkdirSync(store.filePath + '.tmp');
    assert.throws(() => store.saveTab('breakfast', ['Toast']));
    assert.equal(fs.readFileSync(store.filePath, 'utf8'), before);
    assert.deepEqual(store.load(), { breakfast: ['Eggs'] });
  });
});

test('settings.json and words.json hold separate data and never main-box text', () => {
  withTempDir((dir) => {
    const settingsStore = createSettingsStore({ directory: dir });
    const wordStore = createWordStore({ directory: dir });
    settingsStore.save({
      textSize: 26,
      sentence: 'private main box phrase',
      word: 'water must not go in settings'
    });
    wordStore.saveTab('everyday', ['Water', 'Dr. Pepper']);

    const settingsRaw = fs.readFileSync(path.join(dir, 'settings.json'), 'utf8');
    const wordsRaw = fs.readFileSync(path.join(dir, 'words.json'), 'utf8');
    const settingsDisk = JSON.parse(settingsRaw);
    const wordsDisk = JSON.parse(wordsRaw);
    assert.deepEqual(Object.keys(settingsDisk).sort(), SETTING_KEYS.slice().sort());
    assert.equal(settingsRaw.includes('Water'), false);
    assert.equal(settingsRaw.includes('water must not go in settings'), false);
    assert.equal(settingsRaw.includes('private main box phrase'), false);
    assert.deepEqual(wordsDisk, { everyday: ['Water', 'Dr. Pepper'] });
    assert.equal(wordsRaw.includes('private main box phrase'), false);
    assert.equal(wordsRaw.includes('textSize'), false);
    const files = fs.readdirSync(dir).sort();
    assert.deepEqual(files, ['settings.json', 'words.json']);
  });
});

test('invalid words save nothing and leave the existing words file unchanged', () => {
  withTempDir((dir) => {
    const store = createWordStore({ directory: dir });
    store.saveTab('everyday', ['Water']);
    const before = fs.readFileSync(store.filePath, 'utf8');
    const duplicate = store.saveTab('everyday', ['Water', 'water']);
    assert.equal(duplicate.ok, false);
    assert.equal(duplicate.errors[0].message, 'This word is already on this tab.');
    assert.equal(fs.readFileSync(store.filePath, 'utf8'), before);
    const unknown = store.saveTab('not-a-tab', ['Water']);
    assert.equal(unknown.ok, false);
    assert.equal(fs.readFileSync(store.filePath, 'utf8'), before);
    const tooMany = store.saveTab('everyday', Array(13).fill('word'));
    assert.equal(tooMany.ok, false);
    assert.equal(fs.readFileSync(store.filePath, 'utf8'), before);
  });
});
