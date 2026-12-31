(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.SFMConstants = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const QUICK_BUTTONS = Object.freeze([
    Object.freeze({ id: 'yes', label: 'Yes', sentence: 'Yes.' }),
    Object.freeze({ id: 'no', label: 'No', sentence: 'No.' }),
    Object.freeze({ id: 'help', label: 'Help', sentence: 'I need help, please.' }),
    Object.freeze({ id: 'pain', label: 'Pain', sentence: 'I am in pain.' }),
    Object.freeze({ id: 'wait', label: 'Wait', sentence: 'Please give me a moment.' })
  ]);

  const CORE_WORDS = Object.freeze([
    'I', 'you', 'want', 'need', 'not', 'please',
    'yes', 'no', 'more', 'help', 'now', 'later'
  ]);

  function wordSet(id, label, words) {
    return Object.freeze({ id, label, words: Object.freeze(words) });
  }

  const WORD_SETS = Object.freeze([
    wordSet('everyday', 'Everyday', ['water', 'food', 'bathroom', 'tired', 'cold', 'hot', 'home', 'family', 'doctor', 'pain', 'medicine', 'thank you']),
    wordSet('breakfast', 'Breakfast', ['eggs', 'toast', 'cereal', 'oatmeal', 'pancakes', 'bacon', 'fruit', 'yogurt', 'coffee', 'tea', 'milk', 'juice']),
    wordSet('lunch', 'Lunch', ['sandwich', 'soup', 'salad', 'burger', 'pizza', 'chips', 'cheese', 'crackers', 'water', 'soda', 'napkin', 'thirsty']),
    wordSet('dinner', 'Dinner', ['chicken', 'beef', 'fish', 'pasta', 'rice', 'potatoes', 'carrots', 'bread', 'salt', 'dessert', 'cut', 'full']),
    wordSet('hygiene', 'Hygiene', ['toilet', 'shower', 'wash', 'brush', 'teeth', 'hair', 'shave', 'soap', 'towel', 'tissue', 'clothes', 'privacy']),
    wordSet('living-room', 'Living room', ['TV', 'watch', 'remote', 'channel', 'turn on', 'turn off', 'loud', 'quiet', 'music', 'light', 'book', 'blanket']),
    wordSet('office', 'Office', ['computer', 'phone', 'email', 'print', 'paper', 'pen', 'meeting', 'call', 'file', 'desk', 'break', 'finished']),
    wordSet('medical', 'Medical', ['pain', 'medicine', 'doctor', 'nurse', 'dizzy', 'sick', "can't breathe", 'chest', 'headache', 'stomach', 'back', 'hospital'])
  ]);

  const TEXT_SIZES = Object.freeze([20, 22, 24, 26, 28, 30, 32]);

  const DEFAULT_SETTINGS = Object.freeze({
    voiceURI: '',
    speed: 1,
    volume: 1,
    textSize: 22,
    highContrast: false,
    aiEnabled: true,
    aiDownloadPaused: false,
    repeatIgnoreMs: 500
  });

  return Object.freeze({
    QUICK_BUTTONS,
    CORE_WORDS,
    WORD_SETS,
    TEXT_SIZES,
    DEFAULT_SETTINGS
  });
});
