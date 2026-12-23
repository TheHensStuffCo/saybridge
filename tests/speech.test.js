'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createSpeech } = require('../src/renderer/speech');

function FakeUtterance(text) {
  this.text = text;
  this.voice = null;
  this.lang = '';
  this.rate = 1;
  this.volume = 1;
}

function createFakeSynth(voices) {
  const spoken = [];
  let cancels = 0;
  return {
    voices,
    spoken,
    get cancels() { return cancels; },
    paused: false,
    getVoices() { return this.voices; },
    speak(utterance) { spoken.push(utterance); },
    cancel() { cancels += 1; },
    resume() {}
  };
}

const LOCAL_ONE = { name: 'Fake Local One', voiceURI: 'fake-local-1', lang: 'en-US', localService: true };
const LOCAL_TWO = { name: 'Fake Local Two', voiceURI: 'fake-local-2', lang: 'en-GB', localService: true };
const REMOTE = { name: 'Remote Voice', voiceURI: 'fake-remote', lang: 'en-US', localService: false };

test('only localService true voices are offered', () => {
  const synth = createFakeSynth([LOCAL_ONE, REMOTE, LOCAL_TWO]);
  const speech = createSpeech(synth, FakeUtterance);
  const voices = speech.refreshVoices();
  assert.deepEqual(voices.map((voice) => voice.voiceURI), ['fake-local-1', 'fake-local-2']);
  assert.equal(speech.hasVoices(), true);
});

test('speaking requires an explicit call and uses the chosen local voice settings', () => {
  const synth = createFakeSynth([LOCAL_ONE, LOCAL_TWO]);
  const speech = createSpeech(synth, FakeUtterance);
  speech.refreshVoices();
  assert.equal(synth.spoken.length, 0);

  const result = speech.speak('A made-up test line.', {
    voiceURI: 'fake-local-2',
    speed: 1.2,
    volume: 0.6
  });
  assert.equal(result.ok, true);
  assert.equal(synth.spoken.length, 1);
  assert.equal(synth.spoken[0].text, 'A made-up test line.');
  assert.equal(synth.spoken[0].voice, LOCAL_TWO);
  assert.equal(synth.spoken[0].rate, 1.2);
  assert.equal(synth.spoken[0].volume, 0.6);
});

test('no local voice means no speech attempt and an on-screen reason from the controller', () => {
  const synth = createFakeSynth([REMOTE]);
  const speech = createSpeech(synth, FakeUtterance);
  speech.refreshVoices();
  const result = speech.speak('A made-up test line.', {
    voiceURI: '',
    speed: 1,
    volume: 1
  });
  assert.deepEqual(result, { ok: false, reason: 'no-local-voice' });
  assert.equal(synth.spoken.length, 0);
  assert.equal(speech.hasVoices(), false);
});

test('Stop cancels immediately', () => {
  const synth = createFakeSynth([LOCAL_ONE]);
  const speech = createSpeech(synth, FakeUtterance);
  speech.refreshVoices();
  speech.speak('A made-up test line.', { voiceURI: '', speed: 1, volume: 1 });
  speech.stop();
  assert.equal(synth.cancels, 2);
});
