'use strict';

const { SETUP_MODEL, WARMUP_TIMEOUT_MS } = require('./ollama-client');

const OLLAMA_DOWNLOAD_URL = 'https://ollama.com/download/windows';
const SETUP_CHECK_TIMEOUT_MS = 5000;
const WARMUP_FAILURE_MESSAGE =
  'The AI model is downloaded, but it did not start in time. Press Try again.';

function messageForFailure(reason) {
  if (reason === 'no_internet') {
    return 'No internet connection. Check the internet, then press Try again.';
  }
  if (reason === 'disk_space') {
    return 'There is not enough disk space on this PC. Free some space, then press Try again.';
  }
  if (reason === 'ollama_stopped') {
    return 'Ollama stopped. Open Ollama, then press Try again.';
  }
  return 'The AI model could not be downloaded. Press Try again.';
}

function createAiSetupService(options) {
  const settings = options || {};
  const client = settings.client;
  const onState = typeof settings.onState === 'function' ? settings.onState : function () {};
  const checkTimeoutMs = settings.checkTimeoutMs || SETUP_CHECK_TIMEOUT_MS;
  const warmupTimeoutMs = settings.warmupTimeoutMs || WARMUP_TIMEOUT_MS;

  let state = {
    status: 'checking',
    percent: 0,
    message: 'Checking for Ollama...',
    reason: ''
  };
  let activePull = null;
  let warmingPromise = null;
  let warmingController = null;
  let checkPromise = null;
  let warmed = false;

  function getState() {
    return Object.assign({}, state);
  }

  function update(patch) {
    state = Object.assign({}, state, patch);
    const snapshot = getState();
    onState(snapshot);
    return snapshot;
  }

  async function warmUpAndReady() {
    if (warmingPromise) return warmingPromise;
    const controller = new AbortController();
    warmingController = controller;
    update({ status: 'warming', percent: 100, message: 'Starting the AI model...', reason: '' });

    const promise = (async () => {
      let warm;
      try {
        warm = await client.warmup({
          model: SETUP_MODEL,
          signal: controller.signal,
          timeoutMs: warmupTimeoutMs
        });
      } catch (_error) {
        warm = { ok: false, reason: 'unavailable' };
      }
      if (warmingController === controller) warmingController = null;
      if (controller.signal.aborted || (warm && warm.reason === 'cancelled')) {
        return { ok: false, reason: 'cancelled', state: getState() };
      }
      if (warm && warm.ok) {
        warmed = true;
        update({ status: 'ready', percent: 100, message: 'AI is ready.', reason: '' });
        return { ok: true, state: getState() };
      }
      warmed = false;
      update({
        status: 'error',
        percent: 100,
        message: WARMUP_FAILURE_MESSAGE,
        reason: 'warmup_failed'
      });
      return { ok: false, reason: 'warmup_failed', state: getState() };
    })();

    warmingPromise = promise;
    try {
      return await promise;
    } finally {
      if (warmingPromise === promise) warmingPromise = null;
    }
  }

  async function runCheck(automatic) {
    let result;
    try {
      result = await client.listModels({ timeoutMs: checkTimeoutMs });
    } catch (_error) {
      result = { ok: false, reason: 'unavailable' };
    }
    if (activePull || warmingPromise) return getState();

    if (automatic && state.status === 'error' && state.reason !== 'ollama_stopped') {
      return getState();
    }

    if (!result || !result.ok) {
      warmed = false;
      if (automatic && state.status === 'error' && state.reason === 'ollama_stopped') {
        return getState();
      }
      return update({
        status: 'ollama_missing',
        percent: 0,
        message: 'Ollama is not running yet.',
        reason: ''
      });
    }
    if (!Array.isArray(result.models) || !result.models.includes(SETUP_MODEL)) {
      warmed = false;
      return update({
        status: 'model_missing',
        percent: 0,
        message: 'Ollama is running. The AI model is not downloaded yet.',
        reason: ''
      });
    }

    if (warmed) {
      if (
        state.status === 'ready' &&
        state.percent === 100 &&
        state.message === 'AI is ready.' &&
        state.reason === ''
      ) {
        return getState();
      }
      return update({ status: 'ready', percent: 100, message: 'AI is ready.', reason: '' });
    }

    await warmUpAndReady();
    return getState();
  }

  async function check(options) {
    const automatic = Boolean(options && options.automatic === true);
    if (activePull || warmingPromise) return getState();
    if (checkPromise) {
      if (automatic) return checkPromise;
      try {
        await checkPromise;
      } catch (_error) {
        // A manual check still runs fresh after an earlier check fails.
      }
      if (activePull || warmingPromise) return getState();
      return check({ automatic: false });
    }

    let promise;
    promise = (async () => {
      try {
        return await runCheck(automatic);
      } finally {
        if (checkPromise === promise) checkPromise = null;
      }
    })();
    checkPromise = promise;
    return promise;
  }

  function startDownload() {
    if (activePull) return activePull.promise;
    if (warmingPromise) return warmingPromise;
    if (state.status === 'error' && state.reason === 'warmup_failed') {
      return warmUpAndReady();
    }

    const controller = new AbortController();
    warmed = false;
    const record = { controller, promise: null };
    activePull = record;
    update({ status: 'downloading', percent: 0, message: 'Downloading the AI model...', reason: '' });

    record.promise = (async () => {
      let result;
      try {
        result = await client.pullModel({
          signal: controller.signal,
          onProgress: function (percent) {
            if (activePull === record && !controller.signal.aborted) {
              update({
                status: 'downloading',
                percent,
                message: 'Downloading the AI model...',
                reason: ''
              });
            }
          }
        });
      } catch (_error) {
        result = { ok: false, reason: 'other' };
      }

      if (activePull === record) activePull = null;
      if (controller.signal.aborted || (result && result.reason === 'cancelled')) {
        return { ok: false, reason: 'cancelled', state: getState() };
      }
      if (!result || !result.ok) {
        const incoming = result && result.reason ? result.reason : 'other';
        const reason = ['no_internet', 'disk_space', 'ollama_stopped'].includes(incoming)
          ? incoming
          : 'other';
        update({
          status: 'error',
          percent: 0,
          message: messageForFailure(reason),
          reason
        });
        return { ok: false, reason, state: getState() };
      }

      const warmed = await warmUpAndReady();
      if (warmed.ok) return { ok: true, state: getState() };
      return { ok: false, reason: warmed.reason || 'other', state: getState() };
    })();

    return record.promise;
  }

  function cancelDownload() {
    if (!activePull) return getState();
    const record = activePull;
    activePull = null;
    record.controller.abort();
    return update({
      status: 'model_missing',
      percent: 0,
      message: 'Download cancelled. Press Download to resume.',
      reason: ''
    });
  }

  function dispose() {
    if (activePull) {
      const record = activePull;
      activePull = null;
      record.controller.abort();
    }
    if (warmingController) {
      const controller = warmingController;
      warmingController = null;
      controller.abort();
    }
  }

  return {
    getState,
    check,
    startDownload,
    cancelDownload,
    dispose
  };
}

module.exports = {
  SETUP_MODEL,
  OLLAMA_DOWNLOAD_URL,
  SETUP_CHECK_TIMEOUT_MS,
  WARMUP_FAILURE_MESSAGE,
  messageForFailure,
  createAiSetupService
};
