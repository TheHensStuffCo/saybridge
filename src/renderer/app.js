(function () {
  'use strict';

  const constants = window.SFMConstants;
  const createSpeech = window.SFMSpeech.createSpeech;
  const createController = window.SFMController.createController;

  const elements = {
    appName: document.getElementById('app-name'),
    quickButtons: document.getElementById('quick-buttons'),
    wordButtons: document.getElementById('word-buttons'),
    wordsInput: document.getElementById('words-input'),
    undo: document.getElementById('undo'),
    clear: document.getElementById('clear'),
    makeSentences: document.getElementById('make-sentences'),
    choiceList: document.getElementById('choice-list'),
    aiNotice: document.getElementById('ai-notice'),
    spokenSentence: document.getElementById('spoken-sentence'),
    voiceNotice: document.getElementById('voice-notice'),
    stop: document.getElementById('stop'),
    again: document.getElementById('again')
  };

  let controller = null;
  const choiceElements = [];

  function createButton(label, className, onClick) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = label;
    button.addEventListener('click', onClick);
    return button;
  }

  function render(state) {
    document.documentElement.dataset.textSize = String(state.settings.textSize);
    document.documentElement.dataset.contrast = state.settings.highContrast ? 'high' : 'normal';

    if (elements.wordsInput.value !== state.text) {
      elements.wordsInput.value = state.text;
    }

    state.choices.forEach(function (choice, index) {
      const parts = choiceElements[index];
      if (!parts) return;
      parts.label.textContent = choice.label;
      parts.text.textContent = choice.text;
      parts.text.classList.toggle(
        'is-scrollable',
        parts.text.scrollHeight > parts.text.clientHeight + 6
      );
      parts.button.dataset.state = choice.state;
      parts.button.disabled = choice.state !== 'ready';
      const ariaLabel =
        choice.state === 'ready'
          ? choice.label + '. ' + choice.text + '. Press to speak.'
          : choice.label + '. ' + choice.text;
      parts.button.setAttribute('aria-label', ariaLabel);
    });

    elements.aiNotice.textContent = state.aiNotice;
    elements.spokenSentence.textContent = state.spokenText || 'Nothing yet';
    elements.spokenSentence.dataset.empty = state.spokenText ? 'false' : 'true';
    elements.voiceNotice.textContent = state.voiceNotice;
    elements.again.disabled = !state.canSayAgain;
  }

  function buildStaticControls() {
    constants.QUICK_BUTTONS.forEach(function (item) {
      const button = createButton(item.label, 'btn quick-btn', function () {
        if (controller) controller.pressQuickButton(item.id);
      });
      button.dataset.quickId = item.id;
      elements.quickButtons.appendChild(button);
    });

    constants.WORD_BUTTONS.forEach(function (word) {
      const button = createButton(word, 'btn word-btn', function () {
        if (controller) controller.addWord(word);
      });
      button.dataset.word = word;
      elements.wordButtons.appendChild(button);
    });

    for (let index = 0; index < 4; index += 1) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'choice';
      button.dataset.choiceIndex = String(index);
      const label = document.createElement('span');
      label.className = 'choice-label';
      const text = document.createElement('span');
      text.className = 'choice-text';
      button.appendChild(label);
      button.appendChild(text);
      button.addEventListener('click', function () {
        if (controller) controller.pressChoice(index);
      });
      elements.choiceList.appendChild(button);
      choiceElements.push({ button: button, label: label, text: text });
    }
  }

  function bindEvents() {
    elements.wordsInput.addEventListener('input', function () {
      if (controller) controller.setText(elements.wordsInput.value);
    });

    elements.wordsInput.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        if (controller) controller.makeSentences();
      }
    });

    elements.undo.addEventListener('click', function () {
      if (controller) controller.undoWord();
    });
    elements.clear.addEventListener('click', function () {
      if (controller) controller.clearText();
    });
    elements.makeSentences.addEventListener('click', function () {
      if (controller) controller.makeSentences();
    });
    elements.stop.addEventListener('click', function () {
      if (controller) controller.stop();
    });
    elements.again.addEventListener('click', function () {
      if (controller) controller.sayAgain();
    });
  }

  async function init() {
    let info = null;
    try {
      if (window.speakForMe && typeof window.speakForMe.getAppInfo === 'function') {
        info = await window.speakForMe.getAppInfo();
      }
    } catch (_error) {
      info = null;
    }
    if (info && info.appName) {
      document.title = info.appName;
      elements.appName.textContent = info.appName;
    }

    buildStaticControls();
    bindEvents();

    const synth = window.speechSynthesis || null;
    const speech = createSpeech(synth, window.SpeechSynthesisUtterance);
    speech.refreshVoices();

    controller = createController({
      quickButtons: constants.QUICK_BUTTONS,
      settings: Object.assign({}, constants.DEFAULT_SETTINGS),
      speech: speech,
      onChange: render
    });

    function voicesChanged() {
      speech.refreshVoices();
      if (controller) controller.refreshVoiceAvailability();
    }

    if (synth && typeof synth.addEventListener === 'function') {
      synth.addEventListener('voiceschanged', voicesChanged);
    }

    controller.refreshVoiceAvailability();

    window.addEventListener('beforeunload', function () {
      if (controller) controller.stop();
    });
  }

  init();
})();
