'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { WORD_SETS } = require('../shared/constants');
const {
  originalWordsFor,
  sameWords,
  sanitizeStoredTabs,
  validateTabWords
} = require('../shared/word-rules');

const MAX_WORD_FILE_BYTES = 64 * 1024;

function cloneTabs(tabs) {
  const copy = {};
  for (const set of WORD_SETS) {
    if (Object.prototype.hasOwnProperty.call(tabs, set.id)) {
      copy[set.id] = tabs[set.id].slice();
    }
  }
  return copy;
}

function createWordStore(options) {
  const directory = options.directory;
  const fileName = options.fileName || 'words.json';
  const filePath = path.join(directory, fileName);
  const maxBytes = options.maxBytes || MAX_WORD_FILE_BYTES;

  function load() {
    try {
      const stat = fs.statSync(filePath);
      if (!stat.isFile() || stat.size > maxBytes) return {};
      const text = fs.readFileSync(filePath, 'utf8');
      if (Buffer.byteLength(text, 'utf8') > maxBytes) return {};
      const parsed = JSON.parse(text);
      return sanitizeStoredTabs(parsed);
    } catch (_error) {
      return {};
    }
  }

  function saveTab(tabId, entries) {
    const validation = validateTabWords(tabId, entries, { allowEmpty: true });
    if (!validation.ok) return { ok: false, errors: validation.errors };

    const current = load();
    const original = originalWordsFor(tabId);
    if (sameWords(validation.words, original)) {
      delete current[tabId];
    } else {
      current[tabId] = validation.words.slice();
    }

    const ordered = cloneTabs(current);
    fs.mkdirSync(directory, { recursive: true });
    const data = JSON.stringify(ordered, null, 2) + '\n';
    const tempPath = filePath + '.tmp';
    fs.writeFileSync(tempPath, data, 'utf8');
    try {
      fs.renameSync(tempPath, filePath);
    } catch (_error) {
      fs.writeFileSync(filePath, data, 'utf8');
      try { fs.unlinkSync(tempPath); } catch (_removeError) {}
    }
    return { ok: true, tabs: cloneTabs(ordered) };
  }

  return {
    filePath,
    load,
    saveTab
  };
}

module.exports = {
  createWordStore,
  MAX_WORD_FILE_BYTES
};
