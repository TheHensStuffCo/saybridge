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
  const NO_SUGGESTIONS_MESSAGE =
    'No suggestions. You can still use your own words.';
  const AI_OFF_MESSAGE =
    'AI is off. You can still use your own words.';

  function createController(options) {
    const quickButtons = options.quickButtons || [];
    const speech = options.speech;
    const ai = options.ai || null;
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
      voiceNotice: '',
      undoStack: []
    };

    const lastPress = new Map();
    let nextRequestId = 0;
    let activeRequestId = 0;

    function aiPlaceholder() {
      if (!settings.aiEnabled) return { text: 'AI is off.', state: 'off' };
      return { text: 'Press Make sentences.', state: 'idle' };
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

    function cancelActiveAi() {
      if (!activeRequestId) return;
      const requestId = activeRequestId;
      activeRequestId = 0;
      if (ai && typeof ai.cancel === 'function') {
        try {
          ai.cancel(requestId);
        } catch (_error) {
          // The renderer still ignores any answer for this request.
        }
      }
    }

    function resetAiArea() {
      resetAiSlots();
      state.aiNotice = '';
    }

    function applyTextChange(next, keepUndoStack) {
      if (next === state.text) return false;
      cancelActiveAi();
      if (!keepUndoStack) state.undoStack = [];
      state.text = next;
      resetAiArea();
      emit();
      return true;
    }

    function setText(value) {
      const next = typeof value === 'string' ? value : '';
      if (next === state.text) return;
      const appending = next.length > state.text.length && next.startsWith(state.text);
      applyTextChange(next, appending);
    }

    function addWord(word) {
      if (!allowedPress('word:' + word)) return false;
      const before = state.text;
      const needsSpace = before.length > 0 && !/\s$/.test(before);
      const next = before + (needsSpace ? ' ' : '') + word;
      cancelActiveAi();
      state.undoStack.push({ before: before, after: next, word: word });
      state.text = next;
      resetAiArea();
      emit();
      return true;
    }

    function undoWord() {
      if (!allowedPress('undo')) return false;
      let next = state.text;
      const top = state.undoStack[state.undoStack.length - 1];
      if (top && top.after === state.text) {
        state.undoStack.pop();
        next = top.before;
      } else {
        next = state.text.replace(/\s+$/, '').replace(/\s*\S+$/, '');
      }
      if (next === state.text) return false;
      cancelActiveAi();
      state.text = next;
      resetAiArea();
      emit();
      return true;
    }

    function clearText() {
      if (!allowedPress('clear')) return false;
      state.undoStack = [];
      applyTextChange('', false);
      return true;
    }

    async function makeSentences() {
      if (!allowedPress('make')) return false;
      const source = state.text.trim();
      if (!source) {
        cancelActiveAi();
        resetAiArea();
        state.aiNotice = 'Type or press some words first.';
        emit();
        return false;
      }

      if (!settings.aiEnabled) {
        cancelActiveAi();
        resetAiArea();
        state.aiNotice = AI_OFF_MESSAGE;
        emit();
        return false;
      }

      cancelActiveAi();

      if (!ai || typeof ai.suggest !== 'function') {
        resetAiArea();
        state.aiSlots = [0, 1, 2].map(function () {
          return { text: 'No suggestion.', state: 'empty' };
        });
        state.aiNotice = NO_SUGGESTIONS_MESSAGE;
        emit();
        return false;
      }

      const requestId = ++nextRequestId;
      activeRequestId = requestId;
      state.aiSlots = [0, 1, 2].map(function () {
        return { text: 'Thinking...', state: 'thinking' };
      });
      state.aiNotice = '';
      emit();

      try {
        const result = await ai.suggest(requestId, source);
        if (activeRequestId !== requestId || state.text.trim() !== source) return false;
        activeRequestId = 0;

        const sentences =
          result && result.ok && Array.isArray(result.sentences)
            ? result.sentences.filter(function (item) {
                return typeof item === 'string' && item.trim() !== '';
              }).slice(0, 3)
            : [];

        if (sentences.length > 0) {
          state.aiSlots = [0, 1, 2].map(function (_, index) {
            return index < sentences.length
              ? { text: sentences[index], state: 'ready' }
              : { text: 'No suggestion.', state: 'empty' };
          });
          state.aiNotice = '';
        } else {
          state.aiSlots = [0, 1, 2].map(function () {
            return { text: 'No suggestion.', state: 'empty' };
          });
          state.aiNotice = NO_SUGGESTIONS_MESSAGE;
        }
        emit();
        return sentences.length > 0;
      } catch (_error) {
        if (activeRequestId !== requestId) return false;
        activeRequestId = 0;
        state.aiSlots = [0, 1, 2].map(function () {
          return { text: 'No suggestion.', state: 'empty' };
        });
        state.aiNotice = NO_SUGGESTIONS_MESSAGE;
        emit();
        return false;
      }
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
      const slot = state.aiSlots[index - 1];
      if (!slot || slot.state !== 'ready') return false;
      speakSentence(slot.text);
      return true;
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
            if (key === 'aiEnabled' || key === 'aiModel') aiChanged = true;
          }
        }
      });
      if (aiChanged) {
        cancelActiveAi();
        resetAiArea();
        if (!settings.aiEnabled) state.aiNotice = AI_OFF_MESSAGE;
      }
      if (changed) emit();
      return getSnapshot();
    }

    function cancelPendingAi() {
      cancelActiveAi();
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
      updateSettings,
      cancelPendingAi
    };
  }

  return { createController };
});
