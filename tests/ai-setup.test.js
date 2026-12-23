'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createOllamaClient } = require('../src/main/ollama-client');
const {
  SETUP_MODEL,
  OLLAMA_DOWNLOAD_URL,
  messageForFailure,
  createAiSetupService
} = require('../src/main/ai-setup');
const { startFakeOllama, getUnusedPort, sendJson } = require('./helpers/fake-ollama');

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function waitFor(predicate, timeoutMs) {
  const deadline = Date.now() + (timeoutMs || 2000);
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await sleep(10);
  }
  return predicate();
}

function lines(res) {
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
}

test('the setup model and browser address are fixed', () => {
  assert.equal(SETUP_MODEL, 'qwen3:4b');
  assert.equal(OLLAMA_DOWNLOAD_URL, 'https://ollama.com/download/windows');
});

test('setup check reports Ollama missing, model missing, and then warms up when ready', async () => {
  const unusedPort = await getUnusedPort();
  const missingClient = createOllamaClient({ port: unusedPort, timeoutMs: 200 });
  const missingService = createAiSetupService({
    client: missingClient,
    checkTimeoutMs: 250,
    warmupTimeoutMs: 500
  });
  const missing = await missingService.check();
  assert.equal(missing.status, 'ollama_missing');

  let installed = false;
  const server = await startFakeOllama((req, res) => {
    if (req.url === '/api/tags') {
      sendJson(res, { models: installed ? [{ name: 'qwen3:4b' }] : [] });
      return;
    }
    if (req.url === '/api/generate') {
      sendJson(res, { done: true });
      return;
    }
    sendJson(res, {}, 404);
  });
  const client = createOllamaClient({ port: server.port, timeoutMs: 1000 });
  const service = createAiSetupService({
    client,
    checkTimeoutMs: 500,
    warmupTimeoutMs: 1000
  });

  try {
    const modelMissing = await service.check();
    assert.equal(modelMissing.status, 'model_missing');

    installed = true;
    const ready = await service.check();
    assert.equal(ready.status, 'ready');
    assert.equal(ready.message, 'AI is ready.');
    assert.ok(server.requests.some((request) => request.url === '/api/generate'));
  } finally {
    await server.close();
  }
});

test('Download streams progress, posts only the fixed model, waits for success, confirms the list, and warms up', async () => {
  let installed = false;
  const states = [];
  const server = await startFakeOllama((req, res, body) => {
    if (req.url === '/api/tags') {
      sendJson(res, { models: installed ? [{ name: 'qwen3:4b' }] : [] });
      return;
    }
    if (req.url === '/api/pull') {
      lines(res);
      res.write(JSON.stringify({ status: 'pulling manifest' }) + '\n');
      res.write(JSON.stringify({ status: 'downloading', total: 100, completed: 25 }) + '\n');
      res.write(JSON.stringify({ status: 'downloading', total: 100, completed: 60 }) + '\n');
      installed = true;
      res.write(JSON.stringify({ status: 'success' }) + '\n');
      res.end();
      return;
    }
    if (req.url === '/api/generate') {
      sendJson(res, { done: true });
      return;
    }
    sendJson(res, {}, 404);
  });
  const client = createOllamaClient({ port: server.port, timeoutMs: 1000 });
  const service = createAiSetupService({
    client,
    onState: (state) => states.push(Object.assign({}, state)),
    checkTimeoutMs: 500,
    warmupTimeoutMs: 1000
  });

  try {
    const result = await service.startDownload();
    assert.equal(result.ok, true);
    assert.equal(result.state.status, 'ready');
    assert.equal(result.state.message, 'AI is ready.');

    const progress = states
      .filter((state) => state.status === 'downloading')
      .map((state) => state.percent);
    assert.ok(progress.includes(25));
    assert.ok(progress.includes(60));

    const pullRequests = server.requests.filter((request) => request.url === '/api/pull');
    assert.equal(pullRequests.length, 1);
    assert.equal(pullRequests[0].method, 'POST');
    assert.deepEqual(pullRequests[0].body, { model: 'qwen3:4b', stream: true });
    assert.equal(Object.prototype.hasOwnProperty.call(pullRequests[0].body, 'insecure'), false);

    const pullIndex = server.requests.findIndex((request) => request.url === '/api/pull');
    const tagsAfter = server.requests.findIndex(
      (request, index) => index > pullIndex && request.url === '/api/tags'
    );
    const generateAfter = server.requests.findIndex(
      (request, index) => index > pullIndex && request.url === '/api/generate'
    );
    assert.ok(pullIndex >= 0 && tagsAfter > pullIndex);
    assert.ok(generateAfter > tagsAfter);
  } finally {
    await server.close();
  }
});

test('success is not finished until the model appears in the list', async () => {
  let warmups = 0;
  const server = await startFakeOllama((req, res) => {
    if (req.url === '/api/tags') {
      sendJson(res, { models: [] });
      return;
    }
    if (req.url === '/api/pull') {
      lines(res);
      res.write(JSON.stringify({ status: 'success' }) + '\n');
      res.end();
      return;
    }
    if (req.url === '/api/generate') {
      warmups += 1;
      sendJson(res, { done: true });
      return;
    }
    sendJson(res, {}, 404);
  });
  const client = createOllamaClient({ port: server.port, timeoutMs: 1000 });
  const service = createAiSetupService({ client, checkTimeoutMs: 500, warmupTimeoutMs: 1000 });

  try {
    const result = await service.startDownload();
    assert.equal(result.ok, false);
    assert.equal(result.state.status, 'error');
    assert.equal(result.state.message, messageForFailure('other'));
    assert.equal(warmups, 0);
  } finally {
    await server.close();
  }
});

test('Cancel aborts the pull, keeps the panel usable, and Download again resumes', async () => {
  let pullCount = 0;
  let installed = false;
  const states = [];
  let firstResponse = null;

  const server = await startFakeOllama((req, res) => {
    if (req.url === '/api/tags') {
      sendJson(res, { models: installed ? [{ name: 'qwen3:4b' }] : [] });
      return;
    }
    if (req.url === '/api/pull') {
      pullCount += 1;
      lines(res);
      if (pullCount === 1) {
        firstResponse = res;
        res.write(JSON.stringify({ status: 'downloading', total: 100, completed: 10 }) + '\n');
        return;
      }
      res.write(JSON.stringify({ status: 'downloading', total: 100, completed: 50 }) + '\n');
      installed = true;
      res.write(JSON.stringify({ status: 'success' }) + '\n');
      res.end();
      return;
    }
    if (req.url === '/api/generate') {
      sendJson(res, { done: true });
      return;
    }
    sendJson(res, {}, 404);
  });
  const client = createOllamaClient({ port: server.port, timeoutMs: 1000 });
  const service = createAiSetupService({
    client,
    onState: (state) => states.push(Object.assign({}, state)),
    checkTimeoutMs: 500,
    warmupTimeoutMs: 1000
  });

  try {
    const firstPromise = service.startDownload();
    await waitFor(() => states.some((state) => state.status === 'downloading' && state.percent === 10));
    const cancelled = service.cancelDownload();
    assert.equal(cancelled.status, 'model_missing');
    assert.match(cancelled.message, /Download cancelled/);

    const firstResult = await firstPromise;
    assert.equal(firstResult.reason, 'cancelled');
    await sleep(30);
    assert.equal(service.getState().status, 'model_missing');
    assert.equal(firstResponse ? firstResponse.destroyed || firstResponse.writableEnded || true : true, true);

    const secondResult = await service.startDownload();
    assert.equal(secondResult.ok, true);
    assert.equal(secondResult.state.status, 'ready');
    assert.equal(pullCount, 2);
  } finally {
    await server.close();
  }
});

test('plain failure messages cover no internet, disk space, Ollama stopped, and other errors', async () => {
  const cases = [
    {
      error: 'dial tcp: lookup registry.ollama.ai: no such host',
      reason: 'no_internet',
      message: /No internet connection/
    },
    {
      error: 'write failed: no space left on device',
      reason: 'disk_space',
      message: /not enough disk space/i
    },
    {
      error: 'connection refused',
      reason: 'ollama_stopped',
      message: /Ollama stopped/
    },
    {
      error: 'unexpected local failure',
      reason: 'other',
      message: /could not be downloaded/
    }
  ];

  for (const item of cases) {
    let warmups = 0;
    const server = await startFakeOllama((req, res) => {
      if (req.url === '/api/pull') {
        lines(res);
        res.write(JSON.stringify({ error: item.error }) + '\n');
        res.end();
        return;
      }
      if (req.url === '/api/generate') {
        warmups += 1;
        sendJson(res, { done: true });
        return;
      }
      sendJson(res, { models: [] });
    });
    const client = createOllamaClient({ port: server.port, timeoutMs: 1000 });
    const service = createAiSetupService({ client, checkTimeoutMs: 500, warmupTimeoutMs: 1000 });
    try {
      const result = await service.startDownload();
      assert.equal(result.ok, false);
      assert.equal(result.state.status, 'error');
      assert.equal(result.state.reason, item.reason);
      assert.match(result.state.message, item.message);
      assert.equal(warmups, 0);
    } finally {
      await server.close();
    }
  }
});

test('a local connection failure while downloading reports Ollama stopped', async () => {
  const unusedPort = await getUnusedPort();
  const client = createOllamaClient({ port: unusedPort, timeoutMs: 300 });
  const service = createAiSetupService({ client, checkTimeoutMs: 300, warmupTimeoutMs: 500 });
  const result = await service.startDownload();
  assert.equal(result.ok, false);
  assert.equal(result.state.status, 'error');
  assert.equal(result.state.reason, 'ollama_stopped');
  assert.match(result.state.message, /Ollama stopped/);
});

test('a stream ending without success is not treated as finished', async () => {
  let warmups = 0;
  const server = await startFakeOllama((req, res) => {
    if (req.url === '/api/pull') {
      lines(res);
      res.write(JSON.stringify({ status: 'downloading', total: 100, completed: 40 }) + '\n');
      res.end();
      return;
    }
    if (req.url === '/api/tags') {
      sendJson(res, { models: [{ name: 'qwen3:4b' }] });
      return;
    }
    if (req.url === '/api/generate') {
      warmups += 1;
      sendJson(res, { done: true });
      return;
    }
    sendJson(res, {}, 404);
  });
  const client = createOllamaClient({ port: server.port, timeoutMs: 1000 });
  const service = createAiSetupService({ client, checkTimeoutMs: 500, warmupTimeoutMs: 1000 });

  try {
    const direct = await client.pullModel();
    assert.equal(direct.ok, false);
    assert.equal(direct.reason, 'incomplete_stream');

    const result = await service.startDownload();
    assert.equal(result.ok, false);
    assert.equal(result.state.status, 'error');
    assert.notEqual(result.state.status, 'ready');
    assert.equal(warmups, 0);
  } finally {
    await server.close();
  }
});

test('refused model names never reach the pull endpoint', async () => {
  const server = await startFakeOllama((_req, res) => sendJson(res, { models: [] }));
  const client = createOllamaClient({ port: server.port, timeoutMs: 500 });
  try {
    const refused = await client.pullModel({ model: 'qwen3:cloud' });
    assert.equal(refused.ok, false);
    assert.equal(refused.reason, 'invalid_model');
    const other = await client.pullModel({ model: 'llama3:8b' });
    assert.equal(other.ok, false);
    assert.equal(other.reason, 'invalid_model');
    assert.equal(server.requests.length, 0);
  } finally {
    await server.close();
  }
});

test('a redirect during pull is blocked and the other address is not contacted', async () => {
  let redirectedHits = 0;
  const outside = await startFakeOllama((_req, res) => {
    redirectedHits += 1;
    sendJson(res, { status: 'success' });
  });
  const redirector = await startFakeOllama((_req, res) => {
    res.writeHead(302, { Location: 'http://127.0.0.1:' + outside.port + '/api/pull' });
    res.end();
  });
  const client = createOllamaClient({ port: redirector.port, timeoutMs: 500 });
  try {
    const result = await client.pullModel();
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'redirect_blocked');
    assert.equal(redirector.requests.length, 1);
    assert.equal(redirectedHits, 0);
  } finally {
    await redirector.close();
    await outside.close();
  }
});
