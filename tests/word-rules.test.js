'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const constants = require('../src/shared/constants');
const rules = require('../src/shared/word-rules');

test('word normalization trims, collapses spaces, straightens curly apostrophes, and keeps capitals', () => {
  assert.equal(rules.normalizeWord('  Aunt   Jo-Ann  '), 'Aunt Jo-Ann');
  assert.equal(rules.normalizeWord('can’t'), "can't");
  assert.equal(rules.normalizeWord('  mother’s   helper '), "mother's helper");
  assert.equal(rules.normalizeWord('Dr.   Pepper'), 'Dr. Pepper');
});

test('word rules allow accents, names, digits, apostrophes, hyphens, periods, and ampersands', () => {
  for (const word of ['café', 'niño', 'Dr. Pepper', 'Aunt Jo-Ann', "can't", "O'Brien", 'R&D', '2 pills', 'turn on']) {
    const result = rules.validateTabWords('everyday', [word]);
    assert.equal(result.ok, true, word);
    assert.deepEqual(result.words, [rules.normalizeWord(word)]);
  }
});

test('word length accepts 24 characters and refuses 25', () => {
  const ok = rules.validateTabWords('everyday', ['a'.repeat(24)]);
  assert.equal(ok.ok, true);
  assert.equal(ok.words[0].length, 24);
  const long = rules.validateTabWords('everyday', ['a'.repeat(25)]);
  assert.equal(long.ok, false);
  assert.deepEqual(long.errors, [{ index: 0, message: rules.INVALID_MESSAGE }]);
});

test('HTML, line breaks, tabs, and other disallowed characters are refused', () => {
  for (const word of ['<b>x</b>', 'line\nbreak', 'line\rbreak', 'a\tb', 'colon:name', 'double"quote', 'slash/word']) {
    const result = rules.validateTabWords('everyday', [word]);
    assert.equal(result.ok, false, word);
    assert.equal(result.errors[0].message, rules.INVALID_MESSAGE);
  }
});

test('empty boxes are allowed, keep the remaining order, and all 12 may be empty', () => {
  const result = rules.validateTabWords('everyday', ['', 'water', '   ', '  food  ', '']);
  assert.equal(result.ok, true);
  assert.deepEqual(result.words, ['water', 'food']);
  assert.equal(result.errors.length, 0);
  const empty = rules.validateTabWords('medical', Array(12).fill(''));
  assert.equal(empty.ok, true);
  assert.deepEqual(empty.words, []);
});

test('duplicates in capitals or core words are refused with a plain message', () => {
  assert.equal(rules.DUPLICATE_MESSAGE, 'This word is already on this tab.');
  const duplicate = rules.validateTabWords('everyday', ['Water', 'water']);
  assert.equal(duplicate.ok, false);
  assert.deepEqual(duplicate.errors, [{ index: 1, message: rules.DUPLICATE_MESSAGE }]);
  assert.equal(rules.validateTabWords('everyday', ['i']).ok, false);
  assert.equal(rules.validateTabWords('everyday', ['I']).ok, false);
  assert.equal(rules.validateTabWords('breakfast', ['Water']).ok, true);
  assert.equal(rules.validateTabWords('breakfast', ['Water', 'WATER']).ok, false);
  assert.equal(rules.validateTabWords('everyday', ['water', 'water', 'food']).errors[0].index, 1);
});

test('validation never changes the frozen original word lists', () => {
  const before = JSON.parse(JSON.stringify({ core: constants.CORE_WORDS, sets: constants.WORD_SETS }));
  const result = rules.validateTabWords('everyday', ['Custom', 'Dr. Pepper']);
  result.words.push('Mutation');
  rules.sanitizeStoredTabs({ everyday: ['Other'], breakfast: ['Eggs'] });
  assert.deepEqual(JSON.parse(JSON.stringify({ core: constants.CORE_WORDS, sets: constants.WORD_SETS })), before);
});

test('stored words ignore unknown tabs, wrong types, too many words, and broken tabs, keeping other tabs', () => {
  const originalMedical = constants.WORD_SETS.find((set) => set.id === 'medical').words;
  const sanitized = rules.sanitizeStoredTabs({
    everyday: ['Water', 5],
    breakfast: ['Eggs', ' Toast '],
    lunch: 'not an array',
    dinner: Array(13).fill('word'),
    hygiene: ['  shower ', 'Soap'],
    unknown: ['Ignored'],
    medical: originalMedical
  });
  assert.deepEqual(sanitized, {
    breakfast: ['Eggs', 'Toast'],
    hygiene: ['shower', 'Soap']
  });
  assert.deepEqual(rules.sanitizeStoredTabs(null), {});
  assert.deepEqual(rules.sanitizeStoredTabs([]), {});
  assert.deepEqual(rules.sanitizeStoredTabs({ everyday: Array(12).fill('') }), {});
});

test('word normalization uses NFC and turns non-breaking spaces into normal spaces', () => {
  assert.equal(rules.normalizeWord('Jose\u0301'), 'Jos\u00e9');
  const duplicate = rules.validateTabWords('everyday', ['Jos\u00e9', 'Jose\u0301']);
  assert.equal(duplicate.ok, false);
  assert.deepEqual(duplicate.errors, [{ index: 1, message: rules.DUPLICATE_MESSAGE }]);
  const nonBreaking = rules.validateTabWords('everyday', ['Dr.\u00a0Pepper']);
  assert.equal(nonBreaking.ok, true);
  assert.deepEqual(nonBreaking.words, ['Dr. Pepper']);
  assert.equal(rules.normalizeWord('Dr.\u00a0Pepper'), 'Dr. Pepper');
});
