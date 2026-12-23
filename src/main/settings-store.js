'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DEFAULT_SETTINGS, TEXT_SIZES } = require('../shared/constants');

const SETTING_KEYS = Object.freeze([
  'voiceURI',
  'speed',
  'volume',
  'textSize',
  'highContrast',
  'aiEnabled',
  'aiModel',
  'repeatIgnoreMs'
]);

const MODEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,99}$/;

function clampNumber(value, min, max, fallback) {
  const number = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.min(max, Math.max(min, number));
}

function nearestTextSize(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_SETTINGS.textSize;
  let best = TEXT_SIZES[0];
  let bestDistance = Math.abs(value - best);
  for (const size of TEXT_SIZES) {
    const distance = Math.abs(value - size);
    if (distance < bestDistance) {
      best = size;
      bestDistance = distance;
    }
  }
  return best;
}

function cleanVoiceURI(value, fallback) {
  if (typeof value !== 'string') return fallback;
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 240);
  return cleaned || fallback;
}

function cleanModel(value, fallback) {
  if (typeof value !== 'string') return fallback;
  const cleaned = value.trim();
  if (!MODEL_PATTERN.test(cleaned) || /cloud/i.test(cleaned)) return fallback;
  return cleaned;
}

function normalizeSettings(value, base) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const fallback = base && typeof base === 'object' ? base : DEFAULT_SETTINGS;

  const speed = Math.round(clampNumber(source.speed, 0.5, 1.5, fallback.speed) * 100) / 100;
  const volume = Math.round(clampNumber(source.volume, 0, 1, fallback.volume) * 100) / 100;
  const repeatIgnoreMs = Math.round(
    clampNumber(source.repeatIgnoreMs, 0, 2000, fallback.repeatIgnoreMs) / 100
  ) * 100;

  return {
    voiceURI: cleanVoiceURI(source.voiceURI, fallback.voiceURI),
    speed,
    volume,
    textSize: nearestTextSize(source.textSize !== undefined ? source.textSize : fallback.textSize),
    highContrast:
      typeof source.highContrast === 'boolean' ? source.highContrast : fallback.highContrast,
    aiEnabled: typeof source.aiEnabled === 'boolean' ? source.aiEnabled : fallback.aiEnabled,
    aiModel: cleanModel(source.aiModel, fallback.aiModel),
    repeatIgnoreMs
  };
}

function pickKnownSettings(patch) {
  const picked = {};
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return picked;
  for (const key of SETTING_KEYS) {
    if (Object.prototype.hasOwnProperty.call(patch, key)) picked[key] = patch[key];
  }
  return picked;
}

function createSettingsStore(options) {
  const directory = options.directory;
  const fileName = options.fileName || 'settings.json';
  const filePath = path.join(directory, fileName);

  function load() {
    try {
      const text = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(text);
      return normalizeSettings(parsed, DEFAULT_SETTINGS);
    } catch (_error) {
      return normalizeSettings(DEFAULT_SETTINGS, DEFAULT_SETTINGS);
    }
  }

  function save(patch) {
    const current = load();
    const merged = Object.assign({}, current, pickKnownSettings(patch));
    const next = normalizeSettings(merged, current);

    fs.mkdirSync(directory, { recursive: true });
    const data = JSON.stringify(next, null, 2) + '\n';
    const tempPath = filePath + '.tmp';
    fs.writeFileSync(tempPath, data, 'utf8');
    try {
      fs.renameSync(tempPath, filePath);
    } catch (_error) {
      fs.writeFileSync(filePath, data, 'utf8');
      try { fs.unlinkSync(tempPath); } catch (_removeError) {}
    }
    return Object.assign({}, next);
  }

  return {
    filePath,
    load,
    save
  };
}

module.exports = {
  createSettingsStore,
  normalizeSettings,
  SETTING_KEYS
};
