'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createAiSetupService, FAILURE_MESSAGES } = require('../src/main/ai-setup');

function makeSetup(options) {
  const settings = options || {};
  const statuses = [];
  const calls = { downloads: 0, warmups: 0 };
  let ready = Boolean(settings.ready);
  let running = 0;
  const modelFile = {
    isReady: () => ready,
    percentDone: () => (ready ? 100 : settings.percent || 0),
    async download(input) {
      calls.downloads += 1;
      running += 1;
      assert.equal(running, 1, 'two downloads must never write at the same time');
      try {
        if (settings.download) return await settings.download(input, calls, () => { ready = true; });
        input.onProgress(40);
        input.onVerify();
        ready = true;
        return { ok: true };
      } finally {
        running -= 1;
      }
    }
  };
  const client = {
    async warmup(input) {
      calls.warmups += 1;
      return settings.warmup ? settings.warmup(input, calls) : { ok: true };
    }
  };
  const setup = createAiSetupService({
    client,
    modelFile,
    onState: (state) => statuses.push(state.status),
    isEngineInstalled: settings.isEngineInstalled,
    retryAfterMs: settings.retryAfterMs
  });
  return { setup, statuses, calls };
}

const untilAborted = (input) => new Promise((resolve) => {
  input.signal.addEventListener('abort', () => setTimeout(() => resolve({ ok: false, reason: 'cancelled' }), 20));
});

test('a first start downloads, checks, and starts the AI without any questions', async () => {
  const { setup, statuses, calls } = makeSetup();
  const first = setup.start();
  assert.equal(setup.start(), first, 'a second start joins the first');
  await first;
  assert.deepEqual(statuses, ['downloading', 'downloading', 'verifying', 'starting', 'ready']);
  assert.deepEqual(calls, { downloads: 1, warmups: 1 });
});

test('later starts do not download anything', async () => {
  const { setup, statuses, calls } = makeSetup({ ready: true });
  await setup.start();
  assert.deepEqual(statuses, ['starting', 'ready']);
  assert.equal(calls.downloads, 0);
});

test('a paused download stays paused until Download is pressed', async () => {
  const { setup, calls } = makeSetup({
    percent: 30,
    download: (input, seen, finish) => {
      if (seen.downloads === 1) return untilAborted(input);
      finish();
      return { ok: true };
    }
  });
  setup.start();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(setup.pause().status, 'paused');
  assert.equal(setup.getState().percent, 30);
  await setup.start({ download: false });
  assert.equal(setup.getState().status, 'paused');
  assert.equal(calls.downloads, 1);
  await setup.start();
  assert.equal(setup.getState().status, 'ready');
});

test('every failure has a plain message, and a stopped run stays silent', async () => {
  for (const reason of ['disk_space', 'cannot_save', 'bad_file', 'other']) {
    const { setup } = makeSetup({ download: () => ({ ok: false, reason }) });
    await setup.start();
    const state = setup.getState();
    assert.deepEqual([state.status, state.reason, state.message], ['error', reason, FAILURE_MESSAGES[reason]]);
  }
  const missing = makeSetup({ isEngineInstalled: () => false });
  await missing.setup.start();
  assert.equal(missing.setup.getState().reason, 'engine_missing');
  assert.equal(missing.calls.downloads, 0);
  const slow = makeSetup({ ready: true, warmup: () => ({ ok: false, reason: 'timeout' }) });
  await slow.setup.start();
  assert.equal(slow.setup.getState().reason, 'start_failed');
  const thrown = makeSetup({ ready: true, warmup: () => { throw new Error('x'); } });
  await thrown.setup.start();
  assert.equal(thrown.setup.getState().reason, 'other');
  const stopped = makeSetup({ ready: true, warmup: untilAborted });
  const run = stopped.setup.start();
  await new Promise((resolve) => setImmediate(resolve));
  stopped.setup.stop();
  await run;
  assert.deepEqual(stopped.statuses, ['starting']);
  for (const message of Object.values(FAILURE_MESSAGES)) assert.equal(/ollama|gguf|sha/i.test(message), false);
});

test('without internet the download tries again by itself, and stops trying when told to', async () => {
  const options = {
    retryAfterMs: 20,
    download: (_input, seen, finish) => {
      if (seen.downloads < 3) return { ok: false, reason: 'no_internet' };
      finish();
      return { ok: true };
    }
  };
  const { setup } = makeSetup(options);
  await setup.start();
  assert.equal(setup.getState().reason, 'no_internet');
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(setup.getState().status, 'ready');

  const off = makeSetup(options);
  await off.setup.start();
  off.setup.stop();
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal(off.calls.downloads, 1);
});
