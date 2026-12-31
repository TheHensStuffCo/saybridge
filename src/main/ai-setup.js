'use strict';

const { WARMUP_TIMEOUT_MS } = require('./engine-client');

const RETRY_AFTER_MS = 60000;

const FAILURE_MESSAGES = Object.freeze({
  no_internet:
    'The download stopped. Check the internet. Saybridge tries again every minute and carries on from where it stopped.',
  disk_space:
    'There is not enough space on this PC. The AI needs about 3 GB. Free some space, then press Try again.',
  cannot_save: 'Windows did not let Saybridge save the AI. Restart the PC, then press Try again.',
  bad_file: 'The download was damaged, so it was removed. Press Try again to download it again.',
  engine_missing: 'Part of Saybridge is missing. Install Saybridge again.',
  start_failed: 'The AI is downloaded, but it did not start. Close other programs, then press Try again.',
  other: 'The AI could not be downloaded. Press Try again.'
});

function createAiSetupService(options) {
  const client = options.client;
  const modelFile = options.modelFile;
  const onState = options.onState || function () {};
  const isEngineInstalled = options.isEngineInstalled || (() => true);
  const warmupTimeoutMs = options.warmupTimeoutMs || WARMUP_TIMEOUT_MS;
  const retryAfterMs = options.retryAfterMs || RETRY_AFTER_MS;

  let state = { status: 'checking', percent: 0, message: 'Checking the AI...', reason: '' };
  let active = null;
  let lastRun = Promise.resolve();
  let retryTimer = null;

  function getState() {
    return Object.assign({}, state);
  }

  function update(status, percent, message, reason) {
    state = { status, percent, message, reason: reason || '' };
    onState(getState());
  }

  function fail(value) {
    const reason = Object.hasOwn(FAILURE_MESSAGES, value) ? value : 'other';
    update('error', modelFile.percentDone(), FAILURE_MESSAGES[reason], reason);
    if (reason === 'no_internet') {
      retryTimer = setTimeout(() => start(), retryAfterMs);
      if (typeof retryTimer.unref === 'function') retryTimer.unref();
    }
  }

  async function run(signal, mayDownload) {
    if (signal.aborted) return;
    if (!isEngineInstalled()) {
      fail('engine_missing');
      return;
    }

    if (!modelFile.isReady()) {
      if (!mayDownload) {
        update('paused', modelFile.percentDone(), 'The AI is not downloaded yet. Press Download to get it.');
        return;
      }
      const text = 'Downloading the AI...';
      update('downloading', modelFile.percentDone(), text);
      const result = await modelFile.download({
        signal,
        onProgress: (percent) => {
          if (!signal.aborted) update('downloading', percent, text);
        },
        onVerify: () => {
          if (!signal.aborted) update('verifying', 100, 'Checking the download...');
        }
      });
      if (signal.aborted) return;
      if (!result.ok) {
        fail(result.reason);
        return;
      }
    }

    update('starting', 100, 'Starting the AI...');
    const warm = await client.warmup({ signal, timeoutMs: warmupTimeoutMs });
    if (signal.aborted) return;
    if (warm.ok) update('ready', 100, 'AI is ready.');
    else fail(warm.reason === 'engine_missing' ? 'engine_missing' : 'start_failed');
  }

  function clearRetry() {
    clearTimeout(retryTimer);
    retryTimer = null;
  }

  // One run at a time. A second request joins the run that is going.
  function start(input) {
    if (active) return active.promise;
    clearRetry();
    const controller = new AbortController();
    const mayDownload = !(input && input.download === false);
    const record = { controller, promise: null };
    active = record;
    // A stopped run may still be closing its file, so the next run waits for it.
    record.promise = lastRun
      .then(() => run(controller.signal, mayDownload))
      .catch(() => {
        if (!controller.signal.aborted) fail('other');
      })
      .then(() => {
        if (active === record) active = null;
      });
    lastRun = record.promise;
    return record.promise;
  }

  function stop() {
    clearRetry();
    if (!active) return;
    const record = active;
    active = null;
    record.controller.abort();
  }

  function pause() {
    if (state.status !== 'downloading') return getState();
    stop();
    update('paused', modelFile.percentDone(), 'The download is paused. Press Download to carry on.');
    return getState();
  }

  return { getState, start, stop, pause };
}

module.exports = {
  FAILURE_MESSAGES,
  RETRY_AFTER_MS,
  createAiSetupService
};
