'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  createSettingsStore,
  normalizeSettings,
  SETTING_KEYS
} = require('../src/main/settings-store');
const { DEFAULT_SETTINGS } = require('../src/shared/constants');

function withTempDir(run) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sfm-settings-'));
  try {
    return run(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('settings normalize ranges, sizes, booleans, and drop the old AI model name', () => {
  const normalized = normalizeSettings({
    voiceURI: 'Fake Local Voice',
    speed: 9,
    volume: -2,
    textSize: 99,
    highContrast: true,
    aiEnabled: false,
    aiModel: 'qwen3:4b',
    aiDownloadPaused: 'yes',
    repeatIgnoreMs: 12345,
    sentence: 'This must never be saved.',
    unknown: true
  });

  assert.deepEqual(normalized, {
    voiceURI: 'Fake Local Voice',
    speed: 1.5,
    volume: 0,
    textSize: 32,
    highContrast: true,
    aiEnabled: false,
    aiDownloadPaused: false,
    repeatIgnoreMs: 2000
  });
  assert.equal(Object.prototype.hasOwnProperty.call(normalized, 'sentence'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(normalized, 'unknown'), false);
});

test('the store keeps only settings.json and never saves phrase text', () => {
  withTempDir((dir) => {
    const store = createSettingsStore({ directory: dir });
    const defaultSettings = store.load();
    assert.deepEqual(defaultSettings, Object.assign({}, DEFAULT_SETTINGS));

    const saved = store.save({
      textSize: 26,
      highContrast: true,
      aiEnabled: false,
      speed: 1.2,
      volume: 0.8,
      repeatIgnoreMs: 700,
      sentence: 'private made-up phrase',
      notes: 'private notes'
    });

    assert.equal(saved.textSize, 26);
    assert.equal(saved.highContrast, true);
    assert.equal(saved.aiEnabled, false);
    assert.equal(saved.speed, 1.2);
    assert.equal(saved.volume, 0.8);
    assert.equal(saved.repeatIgnoreMs, 700);

    const files = fs.readdirSync(dir);
    assert.deepEqual(files, ['settings.json']);
    const raw = fs.readFileSync(path.join(dir, 'settings.json'), 'utf8');
    const disk = JSON.parse(raw);
    assert.deepEqual(Object.keys(disk).sort(), SETTING_KEYS.slice().sort());
    assert.equal(raw.includes('private made-up phrase'), false);
    assert.equal(raw.includes('private notes'), false);
    assert.equal(JSON.stringify(disk).includes('sentence'), false);

    const reloaded = store.load();
    assert.deepEqual(reloaded, saved);
  });
});

test('a corrupt settings file falls back to defaults without touching phrase state', () => {
  withTempDir((dir) => {
    const store = createSettingsStore({ directory: dir });
    fs.writeFileSync(path.join(dir, 'settings.json'), '{broken json', 'utf8');
    assert.deepEqual(store.load(), Object.assign({}, DEFAULT_SETTINGS));
  });
});

test('unknown prototype-like fields in a save patch are ignored', () => {
  withTempDir((dir) => {
    const store = createSettingsStore({ directory: dir });
    const patch = JSON.parse('{"__proto__":{"polluted":true},"speed":1.1}');
    const saved = store.save(patch);
    assert.equal({}.polluted, undefined);
    assert.equal(saved.speed, 1.1);
    assert.deepEqual(
      Object.keys(saved).sort(),
      SETTING_KEYS.slice().sort()
    );
  });
});
