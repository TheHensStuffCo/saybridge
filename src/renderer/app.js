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
    speechPanel: document.querySelector('.speech-panel'),
    voiceNotice: document.getElementById('voice-notice'),
    stop: document.getElementById('stop'),
    again: document.getElementById('again'),
    aiStatus: document.getElementById('ai-status'),
    settingsOpen: document.getElementById('settings-open'),
    settingsDialog: document.getElementById('settings-dialog'),
    settingsClose: document.getElementById('settings-close'),
    voiceSelect: document.getElementById('voice-select'),
    voiceHelp: document.getElementById('voice-help'),
    speed: document.getElementById('speed'),
    speedOutput: document.getElementById('speed-output'),
    volume: document.getElementById('volume'),
    volumeOutput: document.getElementById('volume-output'),
    textSize: document.getElementById('text-size'),
    textSizeOutput: document.getElementById('text-size-output'),
    highContrast: document.getElementById('high-contrast'),
    aiEnabled: document.getElementById('ai-enabled'),
    aiModel: document.getElementById('ai-model'),
    aiModelHelp: document.getElementById('ai-model-help'),
    repeatIgnore: document.getElementById('repeat-ignore'),
    repeatOutput: document.getElementById('repeat-output'),
    settingsAbout: document.getElementById('settings-about')
  };

  let controller = null;
  let speech = null;
  let appInfo = null;
  let unsubscribeAiStatus = null;
  let modelRequestSerial = 0;
  const choiceElements = [];
  const CHOICE_SAMPLE_TEXT = 'Could you please help me get to the bathroom before my medicine?';
  let choiceProbe = null;
  let currentState = null;

  function createButton(label, className, onClick) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = label;
    button.addEventListener('click', onClick);
    return button;
  }

  function choiceTextFits(button, text) {
    const buttonRect = button.getBoundingClientRect();
    const textRect = text.getBoundingClientRect();
    const style = window.getComputedStyle(button);
    const top = buttonRect.top + parseFloat(style.borderTopWidth) + parseFloat(style.paddingTop);
    const bottom = buttonRect.bottom - parseFloat(style.borderBottomWidth) - parseFloat(style.paddingBottom);
    return textRect.top >= top - 1 && textRect.bottom <= bottom + 1;
  }

  function fitChoiceText(button, text, minPixels, allowScroll) {
    button.classList.remove('is-scrollable');
    text.style.fontSize = '';
    let size = parseFloat(window.getComputedStyle(text).fontSize);
    if (!Number.isFinite(size)) return false;
    if (size < minPixels) {
      text.style.fontSize = minPixels + 'px';
      size = minPixels;
    }
    while (!choiceTextFits(button, text) && size > minPixels) {
      size = Math.max(minPixels, size - 1);
      text.style.fontSize = size + 'px';
    }
    const fits = choiceTextFits(button, text);
    if (allowScroll && !fits) button.classList.add('is-scrollable');
    return fits;
  }

  function updateChoiceHeight() {
    if (!choiceProbe || !elements.choiceList) return;
    const width = elements.choiceList.getBoundingClientRect().width;
    if (!width) return;
    choiceProbe.root.style.width = width + 'px';
    const height = Math.ceil(choiceProbe.root.getBoundingClientRect().height) + 4;
    document.documentElement.style.setProperty('--choice-height', Math.max(88, height) + 'px');
  }

  function fitSpokenSentence() {
    const element = elements.spokenSentence;
    if (!element) return;
    element.classList.remove('is-scrollable');
    element.style.fontSize = '';
    let size = parseFloat(window.getComputedStyle(element).fontSize);
    if (!Number.isFinite(size)) return;
    if (size < 28) {
      element.style.fontSize = '28px';
      size = 28;
    }
    while (element.scrollHeight > element.clientHeight + 1 && size > 28) {
      size = Math.max(28, size - 1);
      element.style.fontSize = size + 'px';
    }
    if (element.scrollHeight > element.clientHeight + 1) {
      element.classList.add('is-scrollable');
    }
  }

  function setChoiceAppearance(parts, choice) {
    parts.label.textContent = choice.label;
    parts.text.textContent = choice.text;
    parts.button.dataset.state = choice.state;
    parts.button.disabled = choice.state !== 'ready';
    delete parts.button.dataset.suppressed;
    const ariaLabel =
      choice.state === 'ready'
        ? choice.label + '. ' + choice.text + ' Press to speak.'
        : choice.label + '. ' + choice.text;
    parts.button.setAttribute('aria-label', ariaLabel);
  }

  function fitAllText() {
    updateChoiceHeight();
    updateChoiceHeight();
    if (!currentState) return;
    currentState.choices.forEach(function (choice, index) {
      const parts = choiceElements[index];
      if (parts) setChoiceAppearance(parts, choice);
    });
    choiceElements.forEach(function (parts, index) {
      const choice = currentState.choices[index];
      if (!choice) return;
      const fits = fitChoiceText(parts.button, parts.text, 28, index === 0);
      if (index > 0 && choice.state === 'ready' && !fits) {
        parts.text.textContent = 'No suggestion.';
        parts.button.dataset.state = 'empty';
        parts.button.disabled = true;
        parts.button.dataset.suppressed = 'true';
        parts.button.setAttribute('aria-label', choice.label + '. No suggestion.');
        fitChoiceText(parts.button, parts.text, 28, false);
      }
    });
    fitSpokenSentence();
  }

  function formatSeconds(milliseconds) {
    const seconds = Number(milliseconds) / 1000;
    return seconds.toFixed(1) + (seconds === 1 ? ' second' : ' seconds');
  }

  function setControlValue(control, value) {
    const stringValue = String(value);
    if (control.value !== stringValue) control.value = stringValue;
  }

  function render(state) {
    const settings = state.settings;
    currentState = state;
    document.documentElement.dataset.textSize = String(settings.textSize);
    document.documentElement.dataset.contrast = settings.highContrast ? 'high' : 'normal';

    if (elements.wordsInput.value !== state.text) {
      elements.wordsInput.value = state.text;
    }

    elements.aiNotice.textContent = state.aiNotice;
    elements.spokenSentence.textContent = state.spokenText || 'Nothing yet';
    elements.spokenSentence.dataset.empty = state.spokenText ? 'false' : 'true';
    elements.voiceNotice.textContent = state.voiceNotice;
    elements.again.disabled = !state.canSayAgain;
    fitAllText();

    setControlValue(elements.speed, settings.speed);
    elements.speedOutput.textContent = Number(settings.speed).toFixed(1);
    const volumePercent = Math.round(Number(settings.volume) * 100);
    setControlValue(elements.volume, volumePercent);
    elements.volumeOutput.textContent = volumePercent + '%';
    setControlValue(elements.textSize, settings.textSize);
    elements.textSizeOutput.textContent = settings.textSize + ' px';
    elements.highContrast.checked = Boolean(settings.highContrast);
    elements.aiEnabled.checked = Boolean(settings.aiEnabled);
    elements.aiModel.disabled =
      !settings.aiEnabled || elements.aiModel.dataset.loading === 'true';
    setControlValue(elements.repeatIgnore, Number(settings.repeatIgnoreMs) / 1000);
    elements.repeatOutput.textContent = formatSeconds(settings.repeatIgnoreMs);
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
        if (button.dataset.suppressed === 'true') return;
        if (controller) controller.pressChoice(index);
      });
      elements.choiceList.appendChild(button);
      choiceElements.push({ button: button, label: label, text: text });
    }

    const probe = document.createElement('div');
    probe.className = 'choice choice-probe';
    probe.setAttribute('aria-hidden', 'true');
    const probeLabel = document.createElement('span');
    probeLabel.className = 'choice-label';
    probeLabel.textContent = 'My exact words';
    const probeText = document.createElement('span');
    probeText.className = 'choice-text';
    probeText.textContent = CHOICE_SAMPLE_TEXT;
    probe.appendChild(probeLabel);
    probe.appendChild(probeText);
    document.body.appendChild(probe);
    choiceProbe = { root: probe, text: probeText };
  }

  function populateVoiceSelect() {
    if (!speech) return;
    const voices = speech.getLocalVoices();
    const current = controller ? controller.getSnapshot().settings.voiceURI : '';
    elements.voiceSelect.textContent = '';

    if (voices.length === 0) {
      const option = document.createElement('option');
      option.value = '';
      option.textContent = 'No Windows voices found';
      elements.voiceSelect.appendChild(option);
      elements.voiceSelect.disabled = true;
      elements.voiceHelp.textContent =
        'No Windows voices were found. Sentences still show in large text.';
      return;
    }

    elements.voiceSelect.disabled = false;
    let selected = voices[0].voiceURI;
    voices.forEach(function (voice) {
      const option = document.createElement('option');
      option.value = voice.voiceURI;
      option.textContent = voice.name + (voice.lang ? ' — ' + voice.lang : '');
      elements.voiceSelect.appendChild(option);
      if (voice.voiceURI === current) selected = voice.voiceURI;
    });
    elements.voiceSelect.value = selected;
    elements.voiceHelp.textContent = 'Only voices installed on this PC are shown.';
  }

  function applyAiStatus(status) {
    if (!elements.aiStatus) return;
    if (status && typeof status.message === 'string' && status.message) {
      elements.aiStatus.textContent = status.message;
      elements.aiStatus.dataset.state = typeof status.state === 'string' ? status.state : '';
    }
  }

  async function populateModelSelect() {
    const current = controller ? controller.getSnapshot().settings.aiModel : '';
    const serial = ++modelRequestSerial;
    elements.aiModel.textContent = '';
    elements.aiModel.dataset.loading = 'true';
    elements.aiModel.disabled = true;
    const loading = document.createElement('option');
    loading.value = '';
    loading.textContent = 'Checking local models...';
    loading.disabled = true;
    loading.selected = true;
    elements.aiModel.appendChild(loading);

    let result = { ok: false, reason: 'unavailable' };
    if (window.speakForMe && typeof window.speakForMe.listModels === 'function') {
      try {
        result = await window.speakForMe.listModels();
      } catch (_error) {
        result = { ok: false, reason: 'unavailable' };
      }
    }
    if (serial !== modelRequestSerial) return;

    delete elements.aiModel.dataset.loading;
    const models = result && result.ok && Array.isArray(result.models) ? result.models : [];
    elements.aiModel.textContent = '';

    if (!models.includes(current)) {
      const missing = document.createElement('option');
      missing.value = '';
      missing.textContent =
        (current || 'No local model') +
        (result && result.ok ? ' (not installed or not allowed)' : ' (unavailable)');
      missing.disabled = true;
      missing.selected = true;
      elements.aiModel.appendChild(missing);
    }

    models.forEach(function (name) {
      const option = document.createElement('option');
      option.value = name;
      option.textContent = name;
      elements.aiModel.appendChild(option);
    });

    if (models.includes(current)) elements.aiModel.value = current;
    elements.aiModelHelp.textContent =
      result && result.ok
        ? 'Local Ollama models only. Cloud models are hidden and refused.'
        : 'Ollama is not running. Local models can be listed when it starts.';

    const snapshot = controller ? controller.getSnapshot() : null;
    elements.aiModel.disabled = !snapshot || !snapshot.settings.aiEnabled || models.length === 0;
  }

  function previewSettings(patch) {
    if (controller) controller.updateSettings(patch);
  }

  async function persistSettings(patch) {
    if (controller) controller.updateSettings(patch);
    if (!window.speakForMe || typeof window.speakForMe.saveSettings !== 'function') return;
    try {
      const saved = await window.speakForMe.saveSettings(patch);
      if (saved && controller) controller.updateSettings(saved);
    } catch (_error) {
      // Keep the in-memory settings usable if disk persistence fails.
    }
  }

  function bindSettingsEvents() {
    elements.settingsOpen.addEventListener('click', function () {
      populateVoiceSelect();
      populateModelSelect();
      if (typeof elements.settingsDialog.showModal === 'function') {
        elements.settingsDialog.showModal();
      } else {
        elements.settingsDialog.setAttribute('open', '');
      }
      if (!elements.voiceSelect.disabled) {
        elements.voiceSelect.focus();
      } else {
        elements.settingsClose.focus();
      }
    });

    elements.settingsClose.addEventListener('click', function () {
      elements.settingsDialog.close();
    });

    elements.settingsDialog.addEventListener('close', function () {
      elements.settingsOpen.focus();
    });

    elements.voiceSelect.addEventListener('change', function () {
      if (elements.voiceSelect.value) {
        persistSettings({ voiceURI: elements.voiceSelect.value });
      }
    });

    elements.speed.addEventListener('input', function () {
      previewSettings({ speed: Number(elements.speed.value) });
    });
    elements.speed.addEventListener('change', function () {
      persistSettings({ speed: Number(elements.speed.value) });
    });

    elements.volume.addEventListener('input', function () {
      previewSettings({ volume: Number(elements.volume.value) / 100 });
    });
    elements.volume.addEventListener('change', function () {
      persistSettings({ volume: Number(elements.volume.value) / 100 });
    });

    elements.textSize.addEventListener('input', function () {
      previewSettings({ textSize: Number(elements.textSize.value) });
    });
    elements.textSize.addEventListener('change', function () {
      persistSettings({ textSize: Number(elements.textSize.value) });
    });

    elements.highContrast.addEventListener('change', function () {
      persistSettings({ highContrast: elements.highContrast.checked });
    });

    elements.aiEnabled.addEventListener('change', function () {
      persistSettings({ aiEnabled: elements.aiEnabled.checked });
      if (elements.aiEnabled.checked) populateModelSelect();
    });

    elements.aiModel.addEventListener('change', function () {
      if (elements.aiModel.value) {
        persistSettings({ aiModel: elements.aiModel.value });
      }
    });

    elements.repeatIgnore.addEventListener('input', function () {
      previewSettings({ repeatIgnoreMs: Math.round(Number(elements.repeatIgnore.value) * 1000) });
    });
    elements.repeatIgnore.addEventListener('change', function () {
      persistSettings({
        repeatIgnoreMs: Math.round(Number(elements.repeatIgnore.value) * 1000)
      });
    });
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

    bindSettingsEvents();
    window.addEventListener('resize', fitAllText);
  }

  async function init() {
    try {
      if (window.speakForMe && typeof window.speakForMe.getAppInfo === 'function') {
        appInfo = await window.speakForMe.getAppInfo();
      }
    } catch (_error) {
      appInfo = null;
    }

    let savedSettings = null;
    try {
      if (window.speakForMe && typeof window.speakForMe.getSettings === 'function') {
        savedSettings = await window.speakForMe.getSettings();
      }
    } catch (_error) {
      savedSettings = null;
    }

    if (appInfo && appInfo.appName) {
      document.title = appInfo.appName;
      elements.appName.textContent = appInfo.appName;
    }
    if (appInfo) {
      const parts = [appInfo.appName, appInfo.publisher, appInfo.contact].filter(Boolean);
      elements.settingsAbout.textContent =
        parts.join(' · ') + (appInfo.disclaimer ? ' — ' + appInfo.disclaimer : '');
    }

    buildStaticControls();
    bindEvents();

    const synth = window.speechSynthesis || null;
    speech = createSpeech(synth, window.SpeechSynthesisUtterance);
    speech.refreshVoices();

    const initialSettings = Object.assign(
      {},
      constants.DEFAULT_SETTINGS,
      savedSettings && typeof savedSettings === 'object' ? savedSettings : {}
    );

    const bridge = window.speakForMe;
    const ai = bridge && typeof bridge.suggest === 'function'
      ? {
          suggest: function (requestId, text) {
            return bridge.suggest(requestId, text);
          },
          cancel: function (requestId) {
            if (typeof bridge.cancelAi === 'function') {
              Promise.resolve(bridge.cancelAi(requestId)).catch(function () {});
            }
          }
        }
      : null;

    controller = createController({
      quickButtons: constants.QUICK_BUTTONS,
      settings: initialSettings,
      speech: speech,
      ai: ai,
      onChange: render
    });

    if (bridge && typeof bridge.onAiStatus === 'function') {
      unsubscribeAiStatus = bridge.onAiStatus(applyAiStatus);
    }
    if (bridge && typeof bridge.getAiStatus === 'function') {
      try {
        applyAiStatus(await bridge.getAiStatus());
      } catch (_error) {
        // The header keeps its initial status until the next event.
      }
    }

    populateVoiceSelect();
    populateModelSelect();

    function voicesChanged() {
      speech.refreshVoices();
      populateVoiceSelect();
      if (controller) controller.refreshVoiceAvailability();
    }

    if (synth && typeof synth.addEventListener === 'function') {
      synth.addEventListener('voiceschanged', voicesChanged);
    }

    controller.refreshVoiceAvailability();

    window.addEventListener('beforeunload', function () {
      if (controller) {
        controller.stop();
        controller.cancelPendingAi();
      }
      if (typeof unsubscribeAiStatus === 'function') unsubscribeAiStatus();
    });
  }

  init();
})();
