(function () {
  'use strict';

  const constants = window.SFMConstants;
  const wordRules = window.SFMWordRules;
  const createSpeech = window.SFMSpeech.createSpeech;
  const createController = window.SFMController.createController;

  const elements = {
    appName: document.getElementById('app-name'),
    quickButtons: document.getElementById('quick-buttons'),
    wordTabs: document.getElementById('word-tabs'),
    wordButtons: document.getElementById('word-buttons'),
    wordSettingsOpen: document.getElementById('word-settings-open'),
    wordDialog: document.getElementById('word-dialog'),
    wordDialogBody: document.querySelector('.word-dialog-body'),
    wordDialogActions: document.querySelector('.word-dialog-actions'),
    wordDialogTabs: document.getElementById('word-dialog-tabs'),
    wordFields: document.getElementById('word-fields'),
    wordDialogError: document.getElementById('word-dialog-error'),
    wordSaved: document.getElementById('word-saved'),
    wordSave: document.getElementById('word-save'),
    wordCancel: document.getElementById('word-cancel'),
    wordRestore: document.getElementById('word-restore'),
    wordConfirm: document.getElementById('word-confirm'),
    wordConfirmSave: document.getElementById('word-confirm-save'),
    wordConfirmDiscard: document.getElementById('word-confirm-discard'),
    wordConfirmKeep: document.getElementById('word-confirm-keep'),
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
    setupOpen: document.getElementById('setup-open'),
    settingsSetupField: document.getElementById('settings-setup-field'),
    settingsSetupOpen: document.getElementById('settings-setup-open'),
    setupDialog: document.getElementById('setup-dialog'),
    setupClose: document.getElementById('setup-close'),
    setupReady: document.getElementById('setup-ready'),
    setupReadyClose: document.getElementById('setup-ready-close'),
    setupSteps: document.getElementById('setup-steps'),
    setupOllamaState: document.getElementById('setup-ollama-state'),
    setupOpenDownload: document.getElementById('setup-open-download'),
    setupCheck: document.getElementById('setup-check'),
    setupModelState: document.getElementById('setup-model-state'),
    setupDownload: document.getElementById('setup-download'),
    setupCancel: document.getElementById('setup-cancel'),
    setupProgress: document.getElementById('setup-progress'),
    setupProgressBar: document.getElementById('setup-progress-bar'),
    setupError: document.getElementById('setup-error'),
    setupTryAgain: document.getElementById('setup-try-again'),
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
  let latestAiStatus = { state: 'loading', message: 'Checking local AI...' };
  let latestSetupState = { status: 'checking', percent: 0, message: 'Checking for Ollama...', reason: '' };
  let setupPollTimer = null;
  let setupCheckInFlight = false;
  let customWords = {};
  let activeWordSetId = constants.WORD_SETS[0].id;
  let editingWordSetId = constants.WORD_SETS[0].id;
  const wordTabButtons = [];
  const wordBoxes = [];
  const wordErrors = [];
  let wordBaseline = [];
  let pendingWordAction = null;
  let wordFocusBeforeConfirm = null;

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
    updateSetupButtons();
  }

  function addWordButton(word, className) {
    const button = createButton(word, className, function () {
      if (controller) controller.addWord(word);
    });
    button.dataset.word = word;
    elements.wordButtons.appendChild(button);
  }

  function wordsForTab(id) {
    if (Object.prototype.hasOwnProperty.call(customWords, id)) {
      return customWords[id].slice();
    }
    const set = constants.WORD_SETS.find(function (item) { return item.id === id; });
    return set ? set.words.slice() : [];
  }

  function showWordSet(id) {
    const set = constants.WORD_SETS.find(function (item) { return item.id === id; });
    if (!set) return;
    activeWordSetId = id;
    elements.wordButtons.textContent = '';
    constants.CORE_WORDS.forEach(function (word) { addWordButton(word, 'btn word-btn core-word'); });
    wordsForTab(id).forEach(function (word) { addWordButton(word, 'btn word-btn'); });
    Array.from(elements.wordTabs.children).forEach(function (button) {
      button.setAttribute('aria-pressed', String(button.dataset.wordSet === id));
    });
  }

  function buildStaticControls() {
    constants.QUICK_BUTTONS.forEach(function (item) {
      const button = createButton(item.label, 'btn quick-btn', function () {
        if (controller) controller.pressQuickButton(item.id);
      });
      button.dataset.quickId = item.id;
      elements.quickButtons.appendChild(button);
    });

    constants.WORD_SETS.forEach(function (set) {
      const button = createButton(set.label, 'btn word-tab', function () { showWordSet(set.id); });
      button.dataset.wordSet = set.id;
      elements.wordTabs.appendChild(button);
    });
    showWordSet(constants.WORD_SETS[0].id);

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

  function wordValuesFromWords(words) {
    const values = [];
    for (let index = 0; index < wordRules.MAX_WORDS_PER_TAB; index += 1) {
      values.push(typeof words[index] === 'string' ? words[index] : '');
    }
    return values;
  }

  function currentWordValues() {
    return wordBoxes.map(function (box) { return box.value; });
  }

  function clearWordErrors() {
    wordErrors.forEach(function (error) {
      error.textContent = '';
      error.hidden = true;
    });
    wordBoxes.forEach(function (box) { box.removeAttribute('aria-invalid'); });
  }

  function hideWordMessages() {
    elements.wordDialogError.textContent = '';
    elements.wordDialogError.hidden = true;
    elements.wordSaved.textContent = '';
  }

  function showWordValidationErrors(errors) {
    clearWordErrors();
    hideWordMessages();
    let firstIndex = -1;
    (errors || []).forEach(function (error) {
      if (!error || !Number.isInteger(error.index) || error.index < 0 || error.index >= wordBoxes.length) return;
      if (firstIndex === -1) firstIndex = error.index;
      wordErrors[error.index].textContent = error.message;
      wordErrors[error.index].hidden = false;
      wordBoxes[error.index].setAttribute('aria-invalid', 'true');
    });
    if (firstIndex >= 0) wordBoxes[firstIndex].focus();
  }

  function showWordSaveFailure() {
    clearWordErrors();
    hideWordMessages();
    elements.wordDialogError.textContent = 'Your words could not be saved.';
    elements.wordDialogError.hidden = false;
  }

  function wordDialogIsDirty() {
    const values = currentWordValues();
    return values.some(function (value, index) { return value !== wordBaseline[index]; });
  }

  function updateWordDialogTabs() {
    wordTabButtons.forEach(function (button) {
      button.setAttribute('aria-pressed', String(button.dataset.wordSet === editingWordSetId));
    });
  }

  function fillWordDialog(tabId) {
    editingWordSetId = tabId;
    const values = wordValuesFromWords(wordsForTab(tabId));
    wordBoxes.forEach(function (box, index) { box.value = values[index]; });
    wordBaseline = values.slice();
    clearWordErrors();
    hideWordMessages();
    updateWordDialogTabs();
  }

  function hideWordConfirm() {
    elements.wordConfirm.hidden = true;
    if (elements.wordDialogBody) elements.wordDialogBody.inert = false;
    if (elements.wordDialogActions) elements.wordDialogActions.inert = false;
  }

  function showWordConfirm(action) {
    const active = document.activeElement;
    wordFocusBeforeConfirm =
      active &&
      active !== document.body &&
      elements.wordDialog.contains(active) &&
      !elements.wordConfirm.contains(active)
        ? active
        : null;
    pendingWordAction = action;
    if (elements.wordDialogBody) elements.wordDialogBody.inert = true;
    if (elements.wordDialogActions) elements.wordDialogActions.inert = true;
    elements.wordConfirm.hidden = false;
    elements.wordConfirmSave.focus();
  }

  function switchWordTab(tabId) {
    if (!wordRules.isKnownTabId(tabId)) return;
    hideWordConfirm();
    pendingWordAction = null;
    wordFocusBeforeConfirm = null;
    fillWordDialog(tabId);
  }

  function focusWordTabButton(tabId) {
    const button = wordTabButtons.find(function (item) { return item.dataset.wordSet === tabId; });
    if (button) button.focus();
  }

  function requestWordTabSwitch(tabId) {
    if (tabId === editingWordSetId) return;
    if (wordDialogIsDirty()) {
      showWordConfirm({ type: 'tab', tabId: tabId });
      return;
    }
    switchWordTab(tabId);
  }

  function openWordDialog() {
    if (!elements.wordDialog) return;
    fillWordDialog(activeWordSetId);
    hideWordConfirm();
    pendingWordAction = null;
    wordFocusBeforeConfirm = null;
    if (!elements.wordDialog.open) {
      if (typeof elements.wordDialog.showModal === 'function') elements.wordDialog.showModal();
      else elements.wordDialog.setAttribute('open', '');
    }
    wordTabButtons.forEach(function (button) {
      if (button.dataset.wordSet === editingWordSetId) button.focus();
    });
  }

  function closeWordDialog() {
    hideWordConfirm();
    pendingWordAction = null;
    wordFocusBeforeConfirm = null;
    if (elements.wordDialog && elements.wordDialog.open) elements.wordDialog.close();
  }

  function requestCloseWordDialog() {
    if (wordDialogIsDirty()) {
      showWordConfirm({ type: 'close' });
      return;
    }
    closeWordDialog();
  }

  function handleWordDialogCancel() {
    if (!elements.wordConfirm.hidden) {
      confirmWordKeepEditing();
      return;
    }
    requestCloseWordDialog();
  }

  async function saveWordDialog() {
    const tabId = editingWordSetId;
    const values = currentWordValues();
    const validation = wordRules.validateTabWords(tabId, values, { allowEmpty: true });
    if (!validation.ok) {
      showWordValidationErrors(validation.errors);
      return false;
    }
    let result;
    try {
      if (!window.saybridge || typeof window.saybridge.saveWords !== 'function') {
        throw new Error('missing');
      }
      result = await window.saybridge.saveWords(tabId, values);
    } catch (_error) {
      result = { ok: false, saveFailed: true };
    }
    if (!result || !result.ok) {
      if (result && Array.isArray(result.errors) && result.errors.length) {
        showWordValidationErrors(result.errors);
      } else {
        showWordSaveFailure();
      }
      return false;
    }
    customWords = wordRules.sanitizeStoredTabs(result.tabs || {});
    const savedValues = wordValuesFromWords(wordsForTab(tabId));
    wordBoxes.forEach(function (box, index) { box.value = savedValues[index]; });
    wordBaseline = savedValues.slice();
    clearWordErrors();
    hideWordMessages();
    elements.wordSaved.textContent = 'Saved.';
    showWordSet(activeWordSetId);
    return true;
  }

  async function confirmWordSave() {
    const action = pendingWordAction;
    wordFocusBeforeConfirm = null;
    hideWordConfirm();
    pendingWordAction = null;
    const saved = await saveWordDialog();
    if (!saved) return;
    if (action && action.type === 'close') {
      closeWordDialog();
    } else if (action && action.type === 'tab') {
      switchWordTab(action.tabId);
      focusWordTabButton(action.tabId);
    }
  }

  function confirmWordDiscard() {
    const action = pendingWordAction;
    wordFocusBeforeConfirm = null;
    hideWordConfirm();
    pendingWordAction = null;
    if (action && action.type === 'close') {
      closeWordDialog();
    } else if (action && action.type === 'tab') {
      switchWordTab(action.tabId);
      focusWordTabButton(action.tabId);
    }
  }

  function confirmWordKeepEditing() {
    const target = wordFocusBeforeConfirm;
    wordFocusBeforeConfirm = null;
    hideWordConfirm();
    pendingWordAction = null;
    if (
      target &&
      target.isConnected &&
      typeof target.focus === 'function' &&
      elements.wordDialog.contains(target) &&
      !target.hidden &&
      !target.disabled
    ) {
      target.focus();
      if (document.activeElement === target) return;
    }
    if (wordBoxes.length) wordBoxes[0].focus();
  }

  function restoreOriginalWords() {
    const values = wordValuesFromWords(wordRules.originalWordsFor(editingWordSetId) || []);
    wordBoxes.forEach(function (box, index) { box.value = values[index]; });
    clearWordErrors();
    hideWordMessages();
  }

  function buildWordDialogControls() {
    constants.WORD_SETS.forEach(function (set) {
      const button = createButton(set.label, 'btn word-tab', function () {
        requestWordTabSwitch(set.id);
      });
      button.dataset.wordSet = set.id;
      elements.wordDialogTabs.appendChild(button);
      wordTabButtons.push(button);
    });
    for (let index = 0; index < wordRules.MAX_WORDS_PER_TAB; index += 1) {
      const row = document.createElement('div');
      row.className = 'word-field';
      const label = document.createElement('label');
      label.htmlFor = 'word-input-' + (index + 1);
      label.textContent = 'Word ' + (index + 1);
      const input = document.createElement('input');
      input.type = 'text';
      input.id = 'word-input-' + (index + 1);
      input.className = 'word-input';
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.setAttribute('aria-describedby', 'word-error-' + (index + 1));
      input.addEventListener('input', function () {
        clearWordErrors();
        hideWordMessages();
      });
      const error = document.createElement('p');
      error.id = 'word-error-' + (index + 1);
      error.className = 'word-error';
      error.setAttribute('role', 'alert');
      error.hidden = true;
      row.appendChild(label);
      row.appendChild(input);
      row.appendChild(error);
      elements.wordFields.appendChild(row);
      wordBoxes.push(input);
      wordErrors.push(error);
    }
  }

  function bindWordEvents() {
    elements.wordSettingsOpen.addEventListener('click', openWordDialog);
    elements.wordSave.addEventListener('click', saveWordDialog);
    elements.wordCancel.addEventListener('click', requestCloseWordDialog);
    elements.wordRestore.addEventListener('click', restoreOriginalWords);
    elements.wordConfirmSave.addEventListener('click', confirmWordSave);
    elements.wordConfirmDiscard.addEventListener('click', confirmWordDiscard);
    elements.wordConfirmKeep.addEventListener('click', confirmWordKeepEditing);
    elements.wordDialog.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      if (event.repeat) return;
      handleWordDialogCancel();
    });
    elements.wordDialog.addEventListener('cancel', function (event) {
      event.preventDefault();
      handleWordDialogCancel();
    });
    elements.wordDialog.addEventListener('close', function () {
      hideWordConfirm();
      pendingWordAction = null;
      wordFocusBeforeConfirm = null;
      if (elements.wordSettingsOpen) elements.wordSettingsOpen.focus();
    });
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

  function updateSetupButtons() {
    const enabled = controller ? controller.getSnapshot().settings.aiEnabled : true;
    const state = latestAiStatus && latestAiStatus.state;
    const show = Boolean(
      enabled && ['unavailable', 'model_missing', 'error', 'downloading'].includes(state)
    );
    if (elements.setupOpen) elements.setupOpen.hidden = !show;
    if (elements.settingsSetupOpen) elements.settingsSetupOpen.hidden = !show;
    if (elements.settingsSetupField) elements.settingsSetupField.hidden = !show;
  }

  function applyAiStatus(status) {
    if (!elements.aiStatus) return;
    if (status && typeof status.message === 'string' && status.message) {
      latestAiStatus = {
        state: typeof status.state === 'string' ? status.state : '',
        message: status.message
      };
      elements.aiStatus.textContent = status.message;
      elements.aiStatus.dataset.state = latestAiStatus.state;
    }
    updateSetupButtons();
  }

  function renderSetupState(next) {
    if (!elements.setupDialog) return;
    const state = next && typeof next === 'object' ? next : latestSetupState;
    latestSetupState = Object.assign(
      { status: 'checking', percent: 0, message: '', reason: '' },
      state
    );
    const status = latestSetupState.status || 'checking';
    const percent = Math.max(0, Math.min(100, Math.round(Number(latestSetupState.percent) || 0)));
    const isReady = status === 'ready';

    elements.setupReady.hidden = !isReady;
    elements.setupSteps.hidden = isReady;
    elements.setupClose.hidden = isReady;
    if (isReady) {
      elements.setupProgress.hidden = true;
      elements.setupProgressBar.hidden = true;
      elements.setupError.hidden = true;
      return;
    }

    elements.setupClose.hidden = false;
    elements.setupProgressBar.hidden = status !== 'downloading';
    elements.setupProgressBar.value = percent;
    elements.setupProgress.hidden = status !== 'downloading' && status !== 'warming';
    elements.setupProgress.textContent =
      status === 'downloading'
        ? 'Downloading: ' + percent + '%'
        : status === 'warming'
          ? 'Download complete. Starting AI...'
          : '';
    elements.setupCancel.hidden = status !== 'downloading';
    elements.setupDownload.hidden =
      status === 'downloading' || status === 'warming' || status === 'error';
    elements.setupDownload.disabled =
      status === 'checking' ||
      status === 'ollama_missing' ||
      status === 'downloading' ||
      status === 'warming' ||
      status === 'error';
    elements.setupTryAgain.hidden = status !== 'error';
    elements.setupError.hidden = status !== 'error';
    elements.setupError.textContent =
      status === 'error'
        ? latestSetupState.message || 'The AI model could not be downloaded. Press Try again.'
        : '';
    elements.setupOllamaState.textContent =
      status === 'checking'
        ? 'Checking for Ollama...'
        : status === 'ollama_missing'
          ? 'Ollama is not found yet. Install it, then press Check again.'
          : status === 'error' && latestSetupState.reason === 'ollama_stopped'
            ? 'Ollama is not running. Open Ollama from the Start menu, then press Check again.'
            : 'Ollama is running.';
    elements.setupModelState.textContent =
      status === 'checking'
        ? ''
        : status === 'ollama_missing'
          ? 'Install Ollama first.'
          : status === 'model_missing'
            ? latestSetupState.message || 'The AI model is not downloaded yet.'
            : status === 'downloading'
              ? 'Downloading the AI model...'
              : status === 'warming'
                ? 'Starting the AI model...'
                : '';
  }

  async function runSetupCheck(showChecking) {
    if (setupCheckInFlight) return;
    if (!window.saybridge || typeof window.saybridge.checkAiSetup !== 'function') {
      renderSetupState({
        status: 'error',
        percent: 0,
        message: 'The AI model could not be downloaded. Press Try again.',
        reason: 'other'
      });
      return;
    }
    setupCheckInFlight = true;
    if (
      showChecking &&
      latestSetupState.status !== 'downloading' &&
      latestSetupState.status !== 'warming'
    ) {
      renderSetupState({ status: 'checking', percent: 0, message: 'Checking for Ollama...', reason: '' });
    }
    try {
      const state = await window.saybridge.checkAiSetup({ automatic: !showChecking });
      if (state) renderSetupState(state);
    } catch (_error) {
      renderSetupState({
        status: 'error',
        percent: 0,
        message: 'The AI model could not be downloaded. Press Try again.',
        reason: 'other'
      });
    } finally {
      setupCheckInFlight = false;
    }
  }

  async function startSetupDownload() {
    if (!window.saybridge || typeof window.saybridge.startAiDownload !== 'function') return;
    if (latestSetupState.status === 'downloading' || latestSetupState.status === 'warming') return;
    try {
      const result = await window.saybridge.startAiDownload();
      if (result && result.state) renderSetupState(result.state);
    } catch (_error) {
      renderSetupState({
        status: 'error',
        percent: 0,
        message: 'The AI model could not be downloaded. Press Try again.',
        reason: 'other'
      });
    }
  }

  async function cancelSetupDownload() {
    if (!window.saybridge || typeof window.saybridge.cancelAiDownload !== 'function') return;
    try {
      const state = await window.saybridge.cancelAiDownload();
      if (state) renderSetupState(state);
    } catch (_error) {
      // Keep the current visible setup state if cancellation fails.
    }
  }

  async function openOllamaDownloadPage() {
    if (!window.saybridge || typeof window.saybridge.openOllamaDownloadPage !== 'function') return;
    try {
      await window.saybridge.openOllamaDownloadPage();
    } catch (_error) {
      // The setup panel keeps working if the browser cannot be opened.
    }
  }

  function openSetupDialog() {
    if (!elements.setupDialog) return;
    if (elements.settingsDialog && elements.settingsDialog.open) elements.settingsDialog.close();
    if (!elements.setupDialog.open) {
      if (typeof elements.setupDialog.showModal === 'function') elements.setupDialog.showModal();
      else elements.setupDialog.setAttribute('open', '');
    }
    renderSetupState(latestSetupState);
    runSetupCheck(true);
    if (setupPollTimer) clearInterval(setupPollTimer);
    setupPollTimer = window.setInterval(function () { runSetupCheck(false); }, 5000);
    if (!elements.setupClose.hidden) elements.setupClose.focus();
    else elements.setupReadyClose.focus();
  }

  function closeSetupDialog() {
    if (elements.setupDialog && elements.setupDialog.open) elements.setupDialog.close();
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
    if (window.saybridge && typeof window.saybridge.listModels === 'function') {
      try {
        result = await window.saybridge.listModels();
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
    if (!window.saybridge || typeof window.saybridge.saveSettings !== 'function') return;
    try {
      const saved = await window.saybridge.saveSettings(patch);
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
    elements.setupOpen.addEventListener('click', openSetupDialog);
    elements.settingsSetupOpen.addEventListener('click', openSetupDialog);
    elements.setupClose.addEventListener('click', closeSetupDialog);
    elements.setupReadyClose.addEventListener('click', closeSetupDialog);
    elements.setupOpenDownload.addEventListener('click', openOllamaDownloadPage);
    elements.setupCheck.addEventListener('click', function () { runSetupCheck(true); });
    elements.setupDownload.addEventListener('click', startSetupDownload);
    elements.setupTryAgain.addEventListener('click', startSetupDownload);
    elements.setupCancel.addEventListener('click', cancelSetupDownload);
    elements.setupDialog.addEventListener('close', function () {
      if (setupPollTimer) clearInterval(setupPollTimer);
      setupPollTimer = null;
    });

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

    bindWordEvents();
    bindSettingsEvents();
    window.addEventListener('resize', fitAllText);
  }

  async function init() {
    try {
      if (window.saybridge && typeof window.saybridge.getAppInfo === 'function') {
        appInfo = await window.saybridge.getAppInfo();
      }
    } catch (_error) {
      appInfo = null;
    }

    let savedSettings = null;
    try {
      if (window.saybridge && typeof window.saybridge.getSettings === 'function') {
        savedSettings = await window.saybridge.getSettings();
      }
    } catch (_error) {
      savedSettings = null;
    }

    let savedWords = null;
    try {
      if (window.saybridge && typeof window.saybridge.getWords === 'function') {
        savedWords = await window.saybridge.getWords();
      }
    } catch (_error) {
      savedWords = null;
    }
    customWords = wordRules.sanitizeStoredTabs(savedWords && savedWords.ok ? savedWords.tabs : {});

    if (appInfo && appInfo.appName) {
      document.title = appInfo.appName;
      elements.appName.textContent = appInfo.appName;
    }
    if (appInfo) {
      const parts = [
        appInfo.appName,
        appInfo.publisher,
        appInfo.contact,
        appInfo.version ? 'Trial version ' + appInfo.version : null
      ].filter(Boolean);
      elements.settingsAbout.textContent =
        parts.join(' · ') + (appInfo.disclaimer ? ' — ' + appInfo.disclaimer : '');
    }

    buildStaticControls();
    buildWordDialogControls();
    bindEvents();

    const synth = window.speechSynthesis || null;
    speech = createSpeech(synth, window.SpeechSynthesisUtterance);
    speech.refreshVoices();

    const initialSettings = Object.assign(
      {},
      constants.DEFAULT_SETTINGS,
      savedSettings && typeof savedSettings === 'object' ? savedSettings : {}
    );

    const bridge = window.saybridge;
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
    if (bridge && typeof bridge.onAiSetupState === 'function') {
      bridge.onAiSetupState(renderSetupState);
    }
    if (bridge && typeof bridge.getAiSetupState === 'function') {
      try {
        renderSetupState(await bridge.getAiSetupState());
      } catch (_error) {
        // The setup panel gets a fresh state when it opens.
      }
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
    updateSetupButtons();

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
