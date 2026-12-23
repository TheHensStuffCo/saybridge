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

  const WORD_BUTTONS = Object.freeze([
    'I', 'you', 'want', 'need', 'not', 'water',
    'food', 'bathroom', 'tired', 'cold', 'hot', 'home',
    'family', 'doctor', 'please', 'thank you', 'help', 'pain',
    'yes', 'no', 'more', 'now', 'later', 'medicine'
  ]);

  const TEXT_SIZES = Object.freeze([20, 22, 24, 26, 28, 30, 32]);

  const DEFAULT_SETTINGS = Object.freeze({
    voiceURI: '',
    speed: 1,
    volume: 1,
    textSize: 22,
    highContrast: false,
    aiEnabled: true,
    aiModel: 'qwen3:4b',
    repeatIgnoreMs: 500
  });

  return Object.freeze({
    QUICK_BUTTONS,
    WORD_BUTTONS,
    TEXT_SIZES,
    DEFAULT_SETTINGS
  });
});
