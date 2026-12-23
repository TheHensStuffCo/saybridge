'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createController } = require('../src/renderer/controller');
const { createOllamaClient } = require('../src/main/ollama-client');
const { QUICK_BUTTONS, DEFAULT_SETTINGS } = require('../src/shared/constants');
const { getUnusedPort } = require('./helpers/fake-ollama');

function createFakeSpeech(options) {
  const settings = options || {};
  const calls = [];
  let stops = 0;
  return {
    calls,
    get stops() { return stops; },
    speak(text, speechSettings) {
      calls.push({ text, settings: Object.assign({}, speechSettings) });
      return { ok: settings.ok !== false };
    },
    stop() { stops += 1; },
    hasVoices() { return settings.hasVoices !== false; }
  };
}

function createClock(start) {
  let value = start || 1000;
  return {
    now: () => value,
    advance: (milliseconds) => { value += milliseconds; }
  };
}

function makeController(overrides) {
  const clock = createClock(1000);
  const speech = (overrides && overrides.speech) || createFakeSpeech();
  const controller = createController({
    quickButtons: QUICK_BUTTONS,
    settings: Object.assign({}, DEFAULT_SETTINGS, (overrides && overrides.settings) || {}),
    speech,
    ai: overrides && overrides.ai ? overrides.ai : null,
    clock: clock.now,
    onChange: overrides && overrides.onChange ? overrides.onChange : function () {}
  });
  return { controller, speech, clock };
}

test('nothing is spoken until a sentence, quick button, or Say again is pressed', async () => {
  let resolveSuggestion;
  const ai = {
    suggest() {
      return new Promise((resolve) => { resolveSuggestion = resolve; });
    },
    cancel() {}
  };
  const { controller, speech } = makeController({ ai });

  controller.refreshVoiceAvailability();
  controller.setText('blue cup please');
  const pending = controller.makeSentences();
  assert.equal(speech.calls.length, 0);

  resolveSuggestion({ ok: true, sentences: ['My blue cup is on the table.'] });
  await pending;
  assert.equal(speech.calls.length, 0);
  assert.equal(controller.getSnapshot().choices[1].state, 'ready');

  controller.pressChoice(1);
  assert.equal(speech.calls.length, 1);
  assert.equal(speech.calls[0].text, 'My blue cup is on the table.');

  controller.pressQuickButton('yes');
  assert.equal(speech.calls.length, 2);
  assert.equal(speech.calls[1].text, 'Yes.');

  controller.sayAgain();
  assert.equal(speech.calls.length, 3);
  assert.equal(speech.calls[2].text, 'Yes.');
});

test('quick buttons and exact words work when Ollama is stopped', async () => {
  const unusedPort = await getUnusedPort();
  const client = createOllamaClient({ port: unusedPort, timeoutMs: 1500 });
  const ai = {
    suggest: (_id, text) =>
      client.suggest({ text, model: 'qwen3:4b', timeoutMs: 1500 }),
    cancel() {}
  };
  const { controller, speech, clock } = makeController({ ai });

  controller.pressQuickButton('help');
  assert.equal(speech.calls[0].text, 'I need help, please.');

  clock.advance(600);
  controller.setText('red cup please');
  controller.pressChoice(0);
  assert.equal(speech.calls[1].text, 'red cup please');
  assert.equal(controller.getSnapshot().choices[0].state, 'ready');

  const hadSuggestions = await controller.makeSentences();
  assert.equal(hadSuggestions, false);
  const snapshot = controller.getSnapshot();
  assert.equal(snapshot.aiNotice, 'No suggestions. You can still use your own words.');
  assert.equal(snapshot.choices[0].state, 'ready');
  assert.equal(snapshot.choices[0].text, 'red cup please');
  assert.equal(snapshot.choices.slice(1).every((choice) => choice.state !== 'ready'), true);
  assert.equal(speech.calls.length, 2);
});

test('an old AI answer is ignored after the text changes, and the request is cancelled', async () => {
  const pendingResolvers = [];
  const cancelCalls = [];
  const ai = {
    suggest() {
      return new Promise((resolve) => { pendingResolvers.push(resolve); });
    },
    cancel(requestId) { cancelCalls.push(requestId); }
  };
  const { controller, speech } = makeController({ ai });

  controller.setText('old made up words');
  const pending = controller.makeSentences();
  assert.equal(pendingResolvers.length, 1);

  controller.setText('new made up words');
  assert.equal(cancelCalls.length, 1);
  pendingResolvers[0]({ ok: true, sentences: ['An old made up answer.'] });
  await pending;

  const snapshot = controller.getSnapshot();
  assert.equal(snapshot.text, 'new made up words');
  assert.equal(snapshot.choices[0].text, 'new made up words');
  assert.equal(snapshot.choices.some((choice) => choice.text === 'An old made up answer.'), false);
  assert.equal(snapshot.choices.slice(1).every((choice) => choice.state === 'idle'), true);
  assert.equal(speech.calls.length, 0);
});

test('AI off makes no AI call, while exact words and quick buttons still work', async () => {
  let suggestCalls = 0;
  const ai = {
    suggest() {
      suggestCalls += 1;
      return Promise.resolve({ ok: true, sentences: ['Should not appear.'] });
    },
    cancel() {}
  };
  const { controller, speech, clock } = makeController({ ai });
  controller.updateSettings({ aiEnabled: false });
  controller.setText('warm blanket');
  const result = await controller.makeSentences();
  assert.equal(result, false);
  assert.equal(suggestCalls, 0);
  assert.match(controller.getSnapshot().aiNotice, /AI is off/);
  clock.advance(600);
  controller.pressChoice(0);
  assert.equal(speech.calls[0].text, 'warm blanket');
  clock.advance(600);
  controller.pressQuickButton('no');
  assert.equal(speech.calls[1].text, 'No.');
});

test('Undo last word removes a whole word button such as “thank you”', () => {
  const { controller, clock } = makeController();

  controller.addWord('I');
  clock.advance(600);
  controller.addWord('thank you');
  assert.equal(controller.getSnapshot().text, 'I thank you');
  clock.advance(600);
  controller.undoWord();
  assert.equal(controller.getSnapshot().text, 'I');
  clock.advance(600);
  controller.undoWord();
  assert.equal(controller.getSnapshot().text, '');
});

test('typing after a word button still lets Undo remove the whole button after the typed word', () => {
  const { controller, clock } = makeController();
  controller.addWord('thank you');
  controller.setText('thank you now');
  controller.undoWord();
  assert.equal(controller.getSnapshot().text, 'thank you');
  clock.advance(600);
  controller.undoWord();
  assert.equal(controller.getSnapshot().text, '');
});

test('repeat presses are ignored for the configured time, but Stop always works', () => {
  const { controller, speech, clock } = makeController();
  controller.pressQuickButton('pain');
  controller.pressQuickButton('pain');
  assert.equal(speech.calls.length, 1);

  clock.advance(499);
  controller.pressQuickButton('pain');
  assert.equal(speech.calls.length, 1);

  clock.advance(1);
  controller.pressQuickButton('pain');
  assert.equal(speech.calls.length, 2);

  controller.stop();
  controller.stop();
  assert.equal(speech.stops, 2);
});

test('the four choice positions stay fixed and fewer passing sentences leave empty slots', async () => {
  const ai = {
    suggest() {
      return Promise.resolve({ ok: true, sentences: ['One made up line.', 'Two made up line.'] });
    },
    cancel() {}
  };
  const { controller } = makeController({ ai });
  controller.setText('made up words');
  await controller.makeSentences();
  const snapshot = controller.getSnapshot();
  assert.equal(snapshot.choices.length, 4);
  assert.equal(snapshot.choices[0].label, 'My exact words');
  assert.equal(snapshot.choices[1].state, 'ready');
  assert.equal(snapshot.choices[2].state, 'ready');
  assert.equal(snapshot.choices[3].state, 'empty');
  assert.equal(snapshot.choices[3].text, 'No suggestion.');
});

test('with no local voice the sentence still appears in the large-text field', () => {
  const speech = createFakeSpeech({ ok: false, hasVoices: false });
  const { controller } = makeController({ speech });
  controller.refreshVoiceAvailability();
  controller.setText('green cup please');
  controller.pressChoice(0);
  const snapshot = controller.getSnapshot();
  assert.equal(snapshot.spokenText, 'green cup please');
  assert.match(snapshot.voiceNotice, /No Windows voices were found/);
  assert.equal(snapshot.voiceNotice.includes('large text'), true);
});
