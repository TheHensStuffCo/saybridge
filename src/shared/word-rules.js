(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./constants'));
  } else {
    root.SFMWordRules = factory(root.SFMConstants);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (constants) {
  'use strict';

  const MAX_WORD_LENGTH = 24;
  const MAX_WORDS_PER_TAB = 12;
  const WORD_PATTERN = /^(?![\s\S]*[\r\n])[\p{L}\p{M}0-9 '&.-]+$/u;
  const DUPLICATE_MESSAGE = 'This word is already on this tab.';
  const INVALID_MESSAGE = 'Use 1 to 24 letters, numbers, spaces, apostrophes, hyphens, periods or &.';
  const TOO_MANY_MESSAGE = 'Use 12 words or fewer.';
  const UNKNOWN_TAB_MESSAGE = 'This tab cannot be changed.';

  function normalizeWord(value) {
    if (typeof value !== 'string') return '';
    return value.normalize('NFC').replace(/\u00a0/g, ' ').replace(/[\u2018\u2019]/g, "'").trim().replace(/ +/g, ' ');
  }

  function isCoreWord(word) {
    const lower = String(word).toLowerCase();
    return constants.CORE_WORDS.some((core) => core.toLowerCase() === lower);
  }

  function isValidWord(word) {
    return (
      typeof word === 'string' &&
      word.length >= 1 &&
      word.length <= MAX_WORD_LENGTH &&
      WORD_PATTERN.test(word)
    );
  }

  function isKnownTabId(tabId) {
    return constants.WORD_SETS.some((set) => set.id === tabId);
  }

  function originalWordsFor(tabId) {
    const set = constants.WORD_SETS.find((item) => item.id === tabId);
    return set ? set.words.slice() : null;
  }

  function sameWords(left, right) {
    return (
      Array.isArray(left) &&
      Array.isArray(right) &&
      left.length === right.length &&
      left.every((word, index) => word === right[index])
    );
  }

  function validateTabWords(tabId, entries, options) {
    const allowEmpty = !options || options.allowEmpty !== false;
    if (!isKnownTabId(tabId)) {
      return { ok: false, words: [], errors: [{ index: 0, message: UNKNOWN_TAB_MESSAGE }] };
    }
    if (!Array.isArray(entries)) {
      return { ok: false, words: [], errors: [{ index: 0, message: INVALID_MESSAGE }] };
    }
    if (entries.length > MAX_WORDS_PER_TAB) {
      return {
        ok: false,
        words: [],
        errors: [{ index: MAX_WORDS_PER_TAB, message: TOO_MANY_MESSAGE }]
      };
    }

    const words = [];
    const errors = [];
    for (let index = 0; index < entries.length; index += 1) {
      const raw = entries[index];
      if (typeof raw !== 'string') {
        errors.push({ index, message: INVALID_MESSAGE });
        continue;
      }
      const word = normalizeWord(raw);
      if (word === '') {
        if (!allowEmpty) errors.push({ index, message: INVALID_MESSAGE });
        continue;
      }
      if (!isValidWord(word)) {
        errors.push({ index, message: INVALID_MESSAGE });
        continue;
      }
      const lower = word.toLowerCase();
      if (isCoreWord(word) || words.some((item) => item.toLowerCase() === lower)) {
        errors.push({ index, message: DUPLICATE_MESSAGE });
        continue;
      }
      words.push(word);
    }
    return { ok: errors.length === 0, words, errors };
  }

  function sanitizeStoredTabs(value) {
    const result = {};
    if (!value || typeof value !== 'object' || Array.isArray(value)) return result;
    for (const set of constants.WORD_SETS) {
      if (!Object.prototype.hasOwnProperty.call(value, set.id)) continue;
      const validation = validateTabWords(set.id, value[set.id], { allowEmpty: false });
      if (!validation.ok) continue;
      if (sameWords(validation.words, set.words)) continue;
      result[set.id] = validation.words.slice();
    }
    return result;
  }

  return Object.freeze({
    MAX_WORD_LENGTH,
    MAX_WORDS_PER_TAB,
    WORD_PATTERN,
    DUPLICATE_MESSAGE,
    INVALID_MESSAGE,
    TOO_MANY_MESSAGE,
    UNKNOWN_TAB_MESSAGE,
    normalizeWord,
    isCoreWord,
    isValidWord,
    isKnownTabId,
    originalWordsFor,
    sameWords,
    validateTabWords,
    sanitizeStoredTabs
  });
});
