'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const https = require('node:https');
const path = require('node:path');

const MODEL = Object.freeze({
  name: 'Qwen3-4B-Q4_K_M',
  fileName: 'Qwen3-4B-Q4_K_M.gguf',
  size: 2497280256,
  sha256: '7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5',
  url: 'https://huggingface.co/Qwen/Qwen3-4B-GGUF/resolve/bc640142c66e1fdd12af0bd68f40445458f3869b/Qwen3-4B-Q4_K_M.gguf'
});

const STALL_TIMEOUT_MS = 30000;
const RETRY_DELAYS_MS = Object.freeze([1000, 3000, 10000, 20000, 30000]);
const MAX_REDIRECTS = 5;
const SPARE_BYTES = 500 * 1024 * 1024;

function problem(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}

function isAllowedDownloadUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch (_error) {
    return false;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return false;
  return (
    url.hostname === 'huggingface.co' ||
    url.hostname.endsWith('.huggingface.co') ||
    url.hostname.endsWith('.hf.co')
  );
}

function sizeOf(filePath) {
  try {
    const info = fs.statSync(filePath);
    return info.isFile() ? info.size : -1;
  } catch (_error) {
    return -1;
  }
}

function classify(error) {
  const code = error && error.code;
  if (code === 'disk_space' || code === 'bad_file') return code;
  if (code === 'ENOSPC' || code === 'EDQUOT') return 'disk_space';
  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS' || code === 'EBUSY') return 'cannot_save';
  if (code === 'server_refused' || code === 'blocked_address') return 'other';
  return 'no_internet';
}

function createModelFile(options) {
  const settings = options || {};
  const directory = settings.directory;
  const model = settings.model || MODEL;
  const request = settings.request || https.request;
  const isAllowedUrl = settings.isAllowedUrl || isAllowedDownloadUrl;
  const stallTimeoutMs = settings.stallTimeoutMs || STALL_TIMEOUT_MS;
  const retryDelaysMs = settings.retryDelaysMs || RETRY_DELAYS_MS;
  const freeBytes =
    settings.freeBytes ||
    ((folder) => {
      const info = fs.statfsSync(folder);
      return info.bavail * info.bsize;
    });
  const filePath = path.join(directory, model.fileName);
  const partPath = filePath + '.part';

  // The file gets its full name only after its size and SHA-256 have been checked.
  function isReady() {
    return sizeOf(filePath) === model.size;
  }

  function percentDone() {
    if (isReady()) return 100;
    return Math.min(99, Math.floor((Math.max(0, sizeOf(partPath)) / model.size) * 100));
  }

  function openResponse(url, start, signal, redirects) {
    return new Promise((resolve, reject) => {
      if (!isAllowedUrl(url)) {
        reject(problem('blocked_address'));
        return;
      }
      const headers = { 'User-Agent': 'Saybridge', Accept: 'application/octet-stream' };
      if (start > 0) headers.Range = 'bytes=' + start + '-';
      const req = request(url, { method: 'GET', headers, agent: false, signal }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          req.destroy();
          let next = '';
          try {
            next = new URL(res.headers.location, url).href;
          } catch (_error) {
            next = '';
          }
          if (!next || redirects >= MAX_REDIRECTS) {
            reject(problem('server_refused'));
            return;
          }
          resolve(openResponse(next, start, signal, redirects + 1));
          return;
        }
        resolve({ req, res });
      });
      req.setTimeout(stallTimeoutMs, () => req.destroy(problem('stalled')));
      req.on('error', reject);
      req.end();
    });
  }

  async function downloadPart(signal, onProgress) {
    let start = Math.max(0, sizeOf(partPath));
    if (start > model.size) {
      fs.rmSync(partPath, { force: true });
      start = 0;
    }
    if (start === model.size) return;

    const { req, res } = await openResponse(model.url, start, signal, 0);
    if (res.statusCode === 200) {
      start = 0;
    } else if (res.statusCode === 206) {
      const range = /^bytes (\d+)-\d+\/(\d+)$/.exec(res.headers['content-range'] || '');
      if (!range || Number(range[1]) !== start || Number(range[2]) !== model.size) {
        req.destroy();
        throw problem('server_refused');
      }
    } else {
      req.destroy();
      // A busy server is worth another try. A missing file is not.
      throw problem(res.statusCode >= 500 || res.statusCode === 429 ? 'busy' : 'server_refused');
    }

    const file = await fs.promises.open(partPath, start === 0 ? 'w' : 'a');
    try {
      let written = start;
      for await (const chunk of res) {
        if (written + chunk.length > model.size) throw problem('server_refused');
        await file.writeFile(chunk);
        written += chunk.length;
        onProgress(written);
      }
      if (written !== model.size) throw problem('stalled');
    } finally {
      await file.close();
      req.destroy();
    }
  }

  async function verifyPart(signal) {
    const hash = crypto.createHash('sha256');
    for await (const chunk of fs.createReadStream(partPath, { highWaterMark: 1024 * 1024 })) {
      if (signal && signal.aborted) throw problem('cancelled');
      hash.update(chunk);
    }
    if (hash.digest('hex') !== model.sha256) {
      fs.rmSync(partPath, { force: true });
      throw problem('bad_file');
    }
  }

  function wait(milliseconds, signal) {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', done);
        resolve();
      };
      const timer = setTimeout(done, milliseconds);
      if (signal) signal.addEventListener('abort', done, { once: true });
    });
  }

  async function download(input) {
    const signal = input && input.signal;
    const report = (input && input.onProgress) || (() => {});
    const onVerify = (input && input.onVerify) || (() => {});
    if (isReady()) return { ok: true };

    let lastPercent = -1;
    const onProgress = (written) => {
      const percent = Math.min(99, Math.floor((written / model.size) * 100));
      if (percent === lastPercent) return;
      lastPercent = percent;
      report(percent);
    };

    try {
      fs.mkdirSync(directory, { recursive: true });
      const missing = model.size - Math.max(0, sizeOf(partPath));
      if (freeBytes(directory) < missing + SPARE_BYTES) throw problem('disk_space');

      let failures = 0;
      for (;;) {
        const before = sizeOf(partPath);
        try {
          await downloadPart(signal, onProgress);
          break;
        } catch (error) {
          if (signal && signal.aborted) throw error;
          if (classify(error) !== 'no_internet') throw error;
          // Any progress means that the connection works, so the count starts again.
          failures = sizeOf(partPath) > before ? 1 : failures + 1;
          if (failures > retryDelaysMs.length) throw error;
          await wait(retryDelaysMs[failures - 1], signal);
          if (signal && signal.aborted) throw error;
        }
      }

      onVerify();
      await verifyPart(signal);
      fs.renameSync(partPath, filePath);
      return { ok: true };
    } catch (error) {
      if (signal && signal.aborted) return { ok: false, reason: 'cancelled' };
      return { ok: false, reason: classify(error) };
    }
  }

  return { filePath, partPath, isReady, percentDone, download };
}

module.exports = {
  MODEL,
  STALL_TIMEOUT_MS,
  createModelFile,
  isAllowedDownloadUrl
};
