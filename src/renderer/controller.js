(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.SFMController = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const NO_VOICE_MESSAGE =
    'No Windows voices were found. Your sentence will still show in large text.';

  function createController(options) {
    const quickButtons = options.quickButtons || [];
    const speech = options.speech;
    const clock = options.clock || function () { return Date.now(); };
    const onChange = options.onChange || function () {};
    const settings = Object.assign({}, options.settings);

    const state = {
      settings,
      text: '',
      aiSlots: [],
      aiNotice: '',
      spokenText: '',
      lastSentence: '',
      voiceNotice: ''
    };

    const lastPress = new Map();

    function aiPlaceholder() {
      if (!settings.aiEnabled) return { text: 'AI is off.', state: 'off' };
      return { text: 'AI is not included yet.', state: 'unavailable' };
    }

    function resetAiSlots() {
      state.aiSlots = [aiPlaceholder(), aiPlaceholder(), aiPlaceholder()].map(function (slot) {
        return { text: slot.text, state: slot.state };
      });
    }

    function getSnapshot() {
      const exactText = state.text.trim();
      return {
        settings: Object.assign({}, state.settings),
        text: state.text,
        exactText,
        choices: [
          {
            index: 0,
            label: 'My exact words',
            text: exactText || 'Your words appear here',
            state: exactText ? 'ready' : 'empty',
            exact: true
          }
        ].concat(state.aiSlots.map(function (slot, index) {
          return {
            index: index + 1,
            label: 'Suggestion ' + (index + 1),
            text: slot.text,
            state: slot.state,
            exact: false
          };
        })),
        aiNotice: state.aiNotice,
        spokenText: state.spokenText,
        lastSentence: state.lastSentence,
        voiceNotice: state.voiceNotice,
        canSayAgain: Boolean(state.lastSentence)
      };
    }

    function emit() {
      onChange(getSnapshot());
    }

    function allowedPress(key) {
      if (key === 'stop') return true;
      const now = clock();
      const previous = lastPress.get(key);
      if (previous !== undefined && now - previous < settings.repeatIgnoreMs) return false;
      lastPress.set(key, now);
      return true;
    }

    function resetAiArea() {
      resetAiSlots();
      state.aiNotice = '';
    }

    function setText(value) {
      const next = typeof value === 'string' ? value : '';
      if (next === state.text) return;
      state.text = next;
      resetAiArea();
      emit();
    }

    function addWord(word) {
      if (!allowedPress('word:' + word)) return false;
      const current = state.text;
      const needsSpace = current.length > 0 && !/\s$/.test(current);
      setText(current + (needsSpace ? ' ' : '') + word);
      return true;
    }

    function undoWord() {
      if (!allowedPress('undo')) return false;
      const next = state.text.replace(/\s+$/, '').replace(/\s*\S+$/, '');
      setText(next);
      return true;
    }

    function clearText() {
      if (!allowedPress('clear')) return false;
      setText('');
      return true;
    }

    function makeSentences() {
      if (!allowedPress('make')) return false;
      if (!state.text.trim()) {
        resetAiArea();
        state.aiNotice = 'Type or press some words first.';
        emit();
        return false;
      }
      resetAiArea();
      state.aiNotice = 'Your exact words are ready above.';
      emit();
      return true;
    }

    function speakSentence(sentence) {
      if (!sentence || !speech || typeof speech.speak !== 'function') return { ok: false };
      const result = speech.speak(sentence, settings);
      state.spokenText = sentence;
      state.lastSentence = sentence;
      if (result && result.ok) {
        state.voiceNotice = '';
      } else {
        state.voiceNotice = NO_VOICE_MESSAGE;
      }
      emit();
      return result;
    }

    function pressQuickButton(id) {
      if (!allowedPress('quick:' + id)) return false;
      const button = quickButtons.find(function (item) { return item.id === id; });
      if (!button) return false;
      speakSentence(button.sentence);
      return true;
    }

    function pressChoice(index) {
      if (!allowedPress('choice:' + index)) return false;
      if (index === 0) {
        const exact = state.text.trim();
        if (!exact) return false;
        speakSentence(exact);
        return true;
      }
      return false;
    }

    function sayAgain() {
      if (!state.lastSentence) return false;
      if (!allowedPress('again')) return false;
      speakSentence(state.lastSentence);
      return true;
    }

    function stop() {
      if (speech && typeof speech.stop === 'function') speech.stop();
      return true;
    }

    function refreshVoiceAvailability() {
      const hasVoices = speech && typeof speech.hasVoices === 'function' ? speech.hasVoices() : true;
      state.voiceNotice = hasVoices ? '' : NO_VOICE_MESSAGE;
      emit();
    }

    function updateSettings(patch) {
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return getSnapshot();
      const keys = [
        'voiceURI',
        'speed',
        'volume',
        'textSize',
        'highContrast',
        'aiEnabled',
        'aiModel',
        'repeatIgnoreMs'
      ];
      let changed = false;
      let aiChanged = false;
      keys.forEach(function (key) {
        if (Object.prototype.hasOwnProperty.call(patch, key) && patch[key] !== undefined) {
          if (patch[key] !== settings[key]) {
            settings[key] = patch[key];
            changed = true;
            if (key === 'aiEnabled') aiChanged = true;
          }
        }
      });
      if (aiChanged) resetAiArea();
      if (changed) emit();
      return getSnapshot();
    }

    resetAiSlots();

    return {
      getSnapshot,
      setText,
      addWord,
      undoWord,
      clearText,
      makeSentences,
      pressQuickButton,
      pressChoice,
      sayAgain,
      stop,
      refreshVoiceAvailability,
      updateSettings
    };
  }

  return { createController };
});
