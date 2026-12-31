'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { MODEL, createModelFile, isAllowedDownloadUrl } = require('../src/main/model-file');

const CONTENT = crypto.randomBytes(200000);

async function withDownload(handler, run, overrides) {
  const requests = [];
  const server = http.createServer((req, res) => {
    requests.push({ url: req.url, range: req.headers.range || '', userAgent: req.headers['user-agent'] });
    handler(req, res, requests.length);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'sfm-model-'));
  const model = {
    fileName: 'model.gguf',
    size: CONTENT.length,
    sha256: crypto.createHash('sha256').update(CONTENT).digest('hex'),
    url: 'http://127.0.0.1:' + server.address().port + '/model'
  };
  const options = Object.assign({
    directory,
    model,
    request: http.request,
    isAllowedUrl: (url) => url.startsWith('http://127.0.0.1:'),
    stallTimeoutMs: 150,
    retryDelaysMs: [5, 5]
  }, overrides);
  try {
    await run({ file: createModelFile(options), requests, directory, options });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

function sendRange(req, res, until) {
  const start = Number((/^bytes=(\d+)-$/.exec(req.headers.range || '') || [0, 0])[1]);
  const end = CONTENT.length - 1;
  res.writeHead(start ? 206 : 200, start ? { 'Content-Range': `bytes ${start}-${end}/${CONTENT.length}` } : {});
  if (until === undefined) res.end(CONTENT.subarray(start));
  else res.write(CONTENT.subarray(start, until));
}

test('the model is one fixed file from one fixed place', () => {
  assert.equal(MODEL.size, 2497280256);
  assert.match(MODEL.sha256, /^[0-9a-f]{64}$/);
  assert.match(MODEL.url, /^https:\/\/huggingface\.co\/Qwen\/Qwen3-4B-GGUF\/resolve\/[0-9a-f]{40}\/Qwen3-4B-Q4_K_M\.gguf$/);
  assert.equal(isAllowedDownloadUrl(MODEL.url), true);
  assert.equal(isAllowedDownloadUrl('https://us.aws.cdn.hf.co/file'), true);
  for (const url of [
    'http://huggingface.co/a', 'https://huggingface.co.example.com/a', 'https://nothf.co/a',
    'https://user@huggingface.co/a', 'https://huggingface.co:8443/a', 'file:///c:/a', 'no'
  ]) assert.equal(isAllowedDownloadUrl(url), false, url);
});

test('a download follows a redirect, reports progress, and gets its name only when checked', async () => {
  await withDownload((req, res) => {
    if (req.url === '/model') res.writeHead(302, { Location: '/real' }).end();
    else sendRange(req, res);
  }, async ({ file, requests, directory }) => {
    const seen = [];
    let verifiedBeforeName = false;
    assert.equal(file.isReady(), false);
    const result = await file.download({
      onProgress: (percent) => seen.push(percent),
      onVerify: () => { verifiedBeforeName = !file.isReady(); }
    });
    assert.deepEqual(result, { ok: true });
    assert.equal(verifiedBeforeName, true);
    assert.equal(file.isReady(), true);
    assert.equal(seen.at(-1), 99);
    assert.deepEqual(fs.readdirSync(directory), ['model.gguf']);
    assert.equal(requests[0].userAgent, 'Saybridge');
    await file.download();
    assert.equal(requests.length, 2, 'a finished file is not downloaded again');
  });
});

test('a stalled or dropped download carries on from where it stopped', async () => {
  await withDownload((req, res, count) => {
    if (count === 1) sendRange(req, res, 50000);
    else if (count === 2) sendRange(req, res, 90000);
    else if (count === 3) res.destroy();
    else if (count === 4) res.writeHead(503).end();
    else sendRange(req, res);
  }, async ({ file, requests }) => {
    assert.deepEqual(await file.download(), { ok: true });
    assert.deepEqual(requests.map((request) => request.range), [
      '', 'bytes=50000-', 'bytes=90000-', 'bytes=90000-', 'bytes=90000-'
    ].slice(0, requests.length));
    assert.equal(fs.readFileSync(file.filePath).equals(CONTENT), true);
  }, { retryDelaysMs: [5, 5, 5] });
});

test('a paused download keeps its part, also for the next start of the app', async () => {
  await withDownload((req, res, count) => sendRange(req, res, count === 1 ? 80000 : undefined),
    async ({ file, options, requests }) => {
      const abort = new AbortController();
      const pending = file.download({ signal: abort.signal, onProgress: () => abort.abort() });
      assert.deepEqual(await pending, { ok: false, reason: 'cancelled' });
      const part = fs.statSync(file.partPath).size;
      assert.ok(part > 0 && part <= 80000);
      const again = createModelFile(options);
      assert.deepEqual(await again.download(), { ok: true });
      assert.equal(requests[1].range, 'bytes=' + part + '-');
    });
});

test('no internet, a missing file, a damaged file, a full disk, and other addresses are told apart', async () => {
  await withDownload((_req, res) => res.destroy(), async ({ file, requests }) => {
    assert.deepEqual(await file.download(), { ok: false, reason: 'no_internet' });
    assert.equal(requests.length, 3);
  });
  await withDownload((_req, res) => res.writeHead(404).end(), async ({ file, requests }) => {
    assert.deepEqual(await file.download(), { ok: false, reason: 'other' });
    assert.equal(requests.length, 1);
  });
  await withDownload((_req, res) => res.end(Buffer.alloc(CONTENT.length)), async ({ file, directory }) => {
    assert.deepEqual(await file.download(), { ok: false, reason: 'bad_file' });
    assert.deepEqual(fs.readdirSync(directory), []);
  });
  await withDownload((_req, res) => res.end(), async ({ file, requests }) => {
    assert.deepEqual(await file.download(), { ok: false, reason: 'disk_space' });
    assert.equal(requests.length, 0);
  }, { freeBytes: () => 1000 });
  await withDownload((_req, res) => res.writeHead(302, { Location: 'http://example.com/' }).end(), async ({ file }) => {
    assert.deepEqual(await file.download(), { ok: false, reason: 'other' });
  });
});
