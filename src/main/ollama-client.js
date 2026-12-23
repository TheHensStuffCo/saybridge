'use strict';

const http = require('node:http');
const { validateCandidates } = require('./sentence-validator');

const OLLAMA_HOST = '127.0.0.1';
const OLLAMA_PORT = 11434;
const OLLAMA_BASE_URL = 'http://' + OLLAMA_HOST + ':' + OLLAMA_PORT;
const DEFAULT_TIMEOUT_MS = 30000;
const WARMUP_TIMEOUT_MS = 180000;
const KEEP_ALIVE = '60m';
const SETUP_MODEL = 'qwen3:4b';
const MAX_RESPONSE_BYTES = 1024 * 1024;
const ALLOWED_PATHS = new Set(['/api/tags', '/api/chat', '/api/generate', '/api/pull']);
const MODEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,99}$/;

const SENTENCE_SCHEMA = Object.freeze({
  type: 'object',
  properties: {
    sentences: {
      type: 'array',
      minItems: 0,
      maxItems: 3,
      items: { type: 'string' }
    }
  },
  required: ['sentences'],
  additionalProperties: false
});

const SYSTEM_PROMPT = `You help an adult who has trouble speaking. They give a few words. Guess what they most likely want to say to the person next to them, and write it as up to three short, natural sentences.
Return JSON only: {"sentences":["..."]}.
Rules:
- Each choice is ONE sentence of 12 words or fewer, ending in . ? or !
- Use the person's own words. Keep every one of them, in the same form. Do not swap in a different word.
- The words may be in a mixed-up order.
- A thing or a place usually means they want it or want to go there. A feeling or a body part is about them.
- "no" or "not" before a thing usually means they do not want it.
- Keep every "no" or "not", every number and every person.
- Do not add facts, names, places, times or reasons.
- If only one or two sentences make sense, return only those.
Examples:
"juice orange please" -> {"sentences":["Could I have some orange juice, please?","I want orange juice, please.","Please get me some orange juice."]}
"no shots" -> {"sentences":["I do not want any shots.","Please, no shots.","No shots for me."]}
"bed sleepy" -> {"sentences":["I am sleepy and want to go to bed.","I feel sleepy, please help me to bed."]}
"radio quiet" -> {"sentences":["The radio is too quiet.","The radio is quiet."]}
"lunch already ate" -> {"sentences":["I already ate lunch.","I already ate my lunch."]}
"son visit Friday" -> {"sentences":["My son will visit on Friday.","Is my son going to visit on Friday?"]}`;

function formatUserMessage(text) {
  return '"' + text + '" ->';
}

function hasRemoteValue(value, depth) {
  const level = depth || 0;
  if (!value || typeof value !== 'object' || level > 3) return false;
  for (const [key, field] of Object.entries(value)) {
    if (key === 'remote_host' || key === 'remote_model') {
      if (typeof field === 'string' && field.trim() !== '') return true;
      if (typeof field === 'number' && Number.isFinite(field)) return true;
      if (field === true) return true;
      if (field && typeof field === 'object' && Object.keys(field).length > 0) return true;
    }
    if (field && typeof field === 'object' && hasRemoteValue(field, level + 1)) return true;
  }
  return false;
}

function isCloudModel(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return true;
  if (hasRemoteValue(entry, 0)) return true;
  const candidates = [];
  for (const key of ['name', 'model', 'tag']) {
    if (typeof entry[key] === 'string') candidates.push(entry[key]);
  }
  return candidates.some((value) => /cloud/i.test(value));
}

function modelName(entry) {
  if (!entry || typeof entry !== 'object') return '';
  if (typeof entry.name === 'string') return entry.name.trim();
  if (typeof entry.model === 'string') return entry.model.trim();
  return '';
}

function mapRequestError(error) {
  if (!error) return { ok: false, reason: 'unavailable' };
  if (error.code === 'timeout') return { ok: false, reason: 'timeout' };
  if (error.code === 'aborted') return { ok: false, reason: 'cancelled' };
  return { ok: false, reason: 'unavailable' };
}

function classifyPullError(message) {
  const text = String(message || '').toLowerCase();
  if (/no space left|not enough (disk )?space|insufficient (disk )?space|disk full|enospc/.test(text)) {
    return 'disk_space';
  }
  if (/connection refused|econnrefused|ollama.*stopped/.test(text)) return 'ollama_stopped';
  if (/no such host|lookup |temporary failure|network|dial tcp|internet|tls|proxy|i\/o timeout|timeout|eof|connection reset/.test(text)) {
    return 'no_internet';
  }
  return 'other';
}

function parseStructuredReply(content) {
  if (typeof content !== 'string' || content.trim() === '') return null;
  let parsed;
  try {
    parsed = JSON.parse(content.trim());
  } catch (_error) {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const keys = Object.keys(parsed);
  if (keys.length !== 1 || keys[0] !== 'sentences') return null;
  if (!Array.isArray(parsed.sentences)) return null;
  if (parsed.sentences.length > 3) return null;
  if (!parsed.sentences.every((sentence) => typeof sentence === 'string')) return null;
  return parsed.sentences;
}

function createOllamaClient(options) {
  const settings = options || {};
  const port = settings.port === undefined ? OLLAMA_PORT : settings.port;
  const transport = settings.transport || http;
  const defaultTimeoutMs =
    typeof settings.timeoutMs === 'number' && settings.timeoutMs > 0
      ? settings.timeoutMs
      : DEFAULT_TIMEOUT_MS;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Invalid local Ollama port');
  }

  let useGenerate = false;

  function requestJson(request) {
    return new Promise((resolve, reject) => {
      const path = request.path;
      const method = request.method || 'GET';
      if (!ALLOWED_PATHS.has(path)) {
        const error = new Error('Blocked Ollama path');
        error.code = 'blocked_request';
        reject(error);
        return;
      }

      const timeoutMs = request.timeoutMs;
      if (typeof timeoutMs !== 'number' || timeoutMs <= 0) {
        const error = new Error('Request timed out');
        error.code = 'timeout';
        reject(error);
        return;
      }

      if (request.signal && request.signal.aborted) {
        const error = new Error('Request cancelled');
        error.code = 'aborted';
        reject(error);
        return;
      }

      let settled = false;
      let timer = null;
      let req = null;
      let res = null;
      let bodyText = null;

      function cleanup() {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        if (request.signal) request.signal.removeEventListener('abort', onAbort);
      }

      function finish(error, value) {
        if (settled) return;
        settled = true;
        cleanup();
        if (error) reject(error);
        else resolve(value);
      }

      function stopWith(error) {
        if (settled) return;
        finish(error);
        if (res) res.destroy();
        if (req) req.destroy();
      }

      function onAbort() {
        const error = new Error('Request cancelled');
        error.code = 'aborted';
        stopWith(error);
      }

      if (request.body !== undefined) {
        try {
          bodyText = JSON.stringify(request.body);
        } catch (_error) {
          const error = new Error('Invalid request body');
          error.code = 'blocked_request';
          reject(error);
          return;
        }
      }

      const headers = {
        Host: OLLAMA_HOST + ':' + port,
        Accept: 'application/json',
        Connection: 'close'
      };
      if (bodyText !== null) {
        headers['Content-Type'] = 'application/json';
        headers['Content-Length'] = Buffer.byteLength(bodyText, 'utf8');
      }

      try {
        req = transport.request(
          {
            hostname: OLLAMA_HOST,
            port,
            path,
            method,
            headers,
            agent: false
          },
          (response) => {
            res = response;
            if (settled) {
              res.resume();
              return;
            }
            if (res.statusCode >= 300 && res.statusCode < 400) {
              res.resume();
              const error = new Error('Redirects are blocked');
              error.code = 'redirect_blocked';
              finish(error);
              return;
            }
            if (res.statusCode < 200 || res.statusCode >= 300) {
              res.resume();
              const error = new Error('Ollama request failed');
              error.code = 'http_error';
              error.statusCode = res.statusCode;
              finish(error);
              return;
            }

            let data = '';
            res.setEncoding('utf8');
            res.on('data', (chunk) => {
              if (settled) return;
              data += chunk;
              if (Buffer.byteLength(data, 'utf8') > MAX_RESPONSE_BYTES) {
                const error = new Error('Ollama response too large');
                error.code = 'response_too_large';
                stopWith(error);
              }
            });
            res.on('end', () => {
              if (settled) return;
              try {
                finish(null, JSON.parse(data));
              } catch (_error) {
                const error = new Error('Ollama returned invalid JSON');
                error.code = 'invalid_json';
                finish(error);
              }
            });
            res.on('aborted', () => {
              const error = new Error('Ollama response aborted');
              error.code = 'response_aborted';
              finish(error);
            });
            res.on('error', (error) => finish(error));
          }
        );
      } catch (error) {
        finish(error);
        return;
      }

      if (request.signal) request.signal.addEventListener('abort', onAbort, { once: true });
      if (request.signal && request.signal.aborted) {
        onAbort();
        return;
      }

      timer = setTimeout(() => {
        const error = new Error('Request timed out');
        error.code = 'timeout';
        stopWith(error);
      }, timeoutMs);

      req.on('error', (error) => {
        if (!settled) finish(error);
      });

      if (bodyText !== null) req.write(bodyText);
      req.end();
    });
  }

  async function readRawModels(signal, timeoutMs) {
    const payload = await requestJson({
      method: 'GET',
      path: '/api/tags',
      signal,
      timeoutMs
    });
    return payload && Array.isArray(payload.models) ? payload.models : [];
  }

  async function listModels(options) {
    const request = options || {};
    const timeoutMs = request.timeoutMs || defaultTimeoutMs;
    try {
      const entries = await readRawModels(request.signal, timeoutMs);
      const names = [];
      for (const entry of entries) {
        if (isCloudModel(entry)) continue;
        const name = modelName(entry);
        if (name && !names.includes(name)) names.push(name);
      }
      return { ok: true, models: names };
    } catch (error) {
      return mapRequestError(error);
    }
  }

  async function inspectModel(model, signal, timeoutMs) {
    if (typeof model !== 'string' || !MODEL_PATTERN.test(model)) {
      return { ok: false, reason: 'invalid_model' };
    }
    if (/cloud/i.test(model)) {
      return { ok: false, reason: 'cloud_refused' };
    }

    let entries;
    try {
      entries = await readRawModels(signal, timeoutMs);
    } catch (error) {
      return mapRequestError(error);
    }

    let match = null;
    for (const entry of entries) {
      if (modelName(entry) === model) {
        match = entry;
        break;
      }
    }

    if (!match) {
      const cloudMatch = entries.find((entry) => isCloudModel(entry) && modelName(entry) === model);
      if (cloudMatch) return { ok: false, reason: 'cloud_refused' };
      return { ok: false, reason: 'model_missing' };
    }
    if (isCloudModel(match)) {
      return { ok: false, reason: 'cloud_refused' };
    }
    return { ok: true };
  }

  function requestOptions() {
    return {
      temperature: 0.2,
      top_p: 0.9,
      num_predict: 320
    };
  }

  function remainingTimeout(deadline) {
    return deadline - Date.now();
  }

  async function callChat(model, text, signal, timeoutMs) {
    const payload = await requestJson({
      method: 'POST',
      path: '/api/chat',
      signal,
      timeoutMs,
      body: {
        model,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: formatUserMessage(text) }
        ],
        stream: false,
        think: false,
        keep_alive: KEEP_ALIVE,
        format: SENTENCE_SCHEMA,
        options: requestOptions()
      }
    });
    const content = payload && payload.message && payload.message.content;
    return parseStructuredReply(content);
  }

  async function callGenerate(model, text, signal, timeoutMs) {
    const prompt = SYSTEM_PROMPT + '\n\n' + formatUserMessage(text);
    const payload = await requestJson({
      method: 'POST',
      path: '/api/generate',
      signal,
      timeoutMs,
      body: {
        model,
        prompt,
        stream: false,
        think: false,
        keep_alive: KEEP_ALIVE,
        format: SENTENCE_SCHEMA,
        options: requestOptions()
      }
    });
    const content = payload && payload.response;
    return parseStructuredReply(content);
  }

  async function suggest(request) {
    const input = request || {};
    const text = typeof input.text === 'string' ? input.text.trim() : '';
    const model = typeof input.model === 'string' ? input.model.trim() : '';
    const signal = input.signal;
    const timeoutMs =
      typeof input.timeoutMs === 'number' && input.timeoutMs > 0
        ? input.timeoutMs
        : defaultTimeoutMs;

    if (!text) return { ok: false, reason: 'empty' };
    if (text.length > 1000) return { ok: false, reason: 'text_too_long' };

    const deadline = Date.now() + timeoutMs;
    const inspected = await inspectModel(model, signal, remainingTimeout(deadline));
    if (!inspected.ok) return inspected;

    let mode = useGenerate ? 'generate' : 'chat';
    let sentences = null;

    try {
      if (mode === 'chat') {
        sentences = await callChat(model, text, signal, remainingTimeout(deadline));
        if (sentences === null) {
          useGenerate = true;
          mode = 'generate';
        }
      }
      if (sentences === null) {
        const left = remainingTimeout(deadline);
        if (left <= 0) return { ok: false, reason: 'timeout' };
        sentences = await callGenerate(model, text, signal, left);
      }
    } catch (error) {
      return mapRequestError(error);
    }

    if (sentences === null) {
      return { ok: false, reason: 'invalid_reply' };
    }

    const validation = validateCandidates(text, sentences);
    return {
      ok: true,
      sentences: validation.kept.slice(0, 3),
      discarded: validation.discarded,
      details: validation.details,
      source: validation.source,
      mode
    };
  }

  async function warmup(request) {
    const input = request || {};
    const model = typeof input.model === 'string' ? input.model.trim() : '';
    const signal = input.signal;
    const timeoutMs =
      typeof input.timeoutMs === 'number' && input.timeoutMs > 0
        ? input.timeoutMs
        : WARMUP_TIMEOUT_MS;
    const deadline = Date.now() + timeoutMs;

    const inspected = await inspectModel(model, signal, remainingTimeout(deadline));
    if (!inspected.ok) return inspected;

    try {
      await requestJson({
        method: 'POST',
        path: '/api/generate',
        signal,
        timeoutMs: remainingTimeout(deadline),
        body: {
          model,
          prompt: '',
          stream: false,
          think: false,
          keep_alive: KEEP_ALIVE
        }
      });
      return { ok: true };
    } catch (error) {
      return mapRequestError(error);
    }
  }

  async function unload(request) {
    const input = request || {};
    const model = typeof input.model === 'string' ? input.model.trim() : '';
    const timeoutMs =
      typeof input.timeoutMs === 'number' && input.timeoutMs > 0 ? input.timeoutMs : 3000;
    if (!model || !MODEL_PATTERN.test(model) || /cloud/i.test(model)) {
      return { ok: false, reason: 'invalid_model' };
    }
    try {
      await requestJson({
        method: 'POST',
        path: '/api/generate',
        timeoutMs,
        body: {
          model,
          prompt: '',
          stream: false,
          keep_alive: 0
        }
      });
      return { ok: true };
    } catch (error) {
      return mapRequestError(error);
    }
  }

  function requestPullStream(signal, onProgress) {
    return new Promise((resolve) => {
      let settled = false;
      let req = null;
      let res = null;
      let buffer = '';
      let sawSuccess = false;

      function cleanup() {
        if (signal) signal.removeEventListener('abort', onAbort);
      }

      function finish(result) {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(result);
      }

      function destroy() {
        if (res) {
          res.destroy();
          res = null;
        }
        if (req) {
          req.destroy();
          req = null;
        }
      }

      function fail(reason, message) {
        finish({ ok: false, reason, message: message || '' });
        destroy();
      }

      function onAbort() {
        fail('cancelled', '');
      }

      if (signal && signal.aborted) {
        resolve({ ok: false, reason: 'cancelled' });
        return;
      }

      const bodyText = JSON.stringify({ model: SETUP_MODEL, stream: true });
      const headers = {
        Host: OLLAMA_HOST + ':' + port,
        Accept: 'application/x-ndjson',
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(bodyText, 'utf8'),
        Connection: 'close'
      };

      function processLine(line) {
        if (settled) return;
        const trimmed = line.trim();
        if (!trimmed) return;
        let event;
        try {
          event = JSON.parse(trimmed);
        } catch (_error) {
          fail('other', 'Ollama returned an invalid response while downloading.');
          return;
        }
        if (!event || typeof event !== 'object' || Array.isArray(event)) return;
        if (typeof event.error === 'string' && event.error.trim() !== '') {
          fail(classifyPullError(event.error), event.error);
          return;
        }
        if (event.error) {
          fail('other', 'Ollama reported an error while downloading.');
          return;
        }
        if (event.status === 'success') {
          sawSuccess = true;
          return;
        }
        if (
          typeof event.total === 'number' &&
          typeof event.completed === 'number' &&
          event.total > 0
        ) {
          const percent = Math.max(0, Math.min(100, Math.floor((event.completed / event.total) * 100)));
          if (typeof onProgress === 'function') {
            try {
              onProgress(percent);
            } catch (_error) {
              // A listener error does not stop the download.
            }
          }
        }
      }

      try {
        req = transport.request(
          {
            hostname: OLLAMA_HOST,
            port,
            path: '/api/pull',
            method: 'POST',
            headers,
            agent: false
          },
          (response) => {
            res = response;
            if (settled) {
              res.resume();
              return;
            }
            if (res.statusCode >= 300 && res.statusCode < 400) {
              res.resume();
              fail('redirect_blocked', 'Redirects are blocked');
              return;
            }
            if (res.statusCode < 200 || res.statusCode >= 300) {
              res.resume();
              fail('other', 'Ollama could not start the download.');
              return;
            }

            res.setEncoding('utf8');
            res.on('data', (chunk) => {
              if (settled) return;
              buffer += chunk;
              let index = buffer.indexOf('\n');
              while (index >= 0 && !settled) {
                const line = buffer.slice(0, index);
                buffer = buffer.slice(index + 1);
                processLine(line);
                index = buffer.indexOf('\n');
              }
            });
            res.on('end', () => {
              if (settled) return;
              if (buffer.trim()) processLine(buffer);
              if (settled) return;
              if (!sawSuccess) {
                finish({ ok: false, reason: 'incomplete_stream', message: 'The download ended before it finished.' });
                return;
              }
              finish({ ok: true });
            });
            res.on('aborted', () => {
              if (!settled) finish({ ok: false, reason: 'ollama_stopped', message: 'Ollama stopped.' });
            });
            res.on('error', (error) => {
              if (!settled) fail(classifyPullError(error && error.message ? error.message : ''), error && error.message);
            });
          }
        );
      } catch (error) {
        finish({
          ok: false,
          reason: classifyPullError(error && error.message ? error.message : ''),
          message: error && error.message ? error.message : ''
        });
        return;
      }

      if (signal) signal.addEventListener('abort', onAbort, { once: true });
      if (signal && signal.aborted) {
        onAbort();
        return;
      }
      req.on('error', (error) => {
        if (settled) return;
        const code = error && error.code;
        if (code === 'ECONNREFUSED' || code === 'ECONNRESET' || code === 'EPIPE') {
          finish({ ok: false, reason: 'ollama_stopped', message: 'Ollama stopped.' });
          return;
        }
        finish({
          ok: false,
          reason: classifyPullError(error && error.message ? error.message : ''),
          message: error && error.message ? error.message : ''
        });
      });
      req.write(bodyText);
      req.end();
    });
  }

  async function pullModel(options) {
    const input = options || {};
    if (input.model !== undefined && input.model !== SETUP_MODEL) {
      return { ok: false, reason: 'invalid_model' };
    }
    const signal = input.signal;
    const onProgress = typeof input.onProgress === 'function' ? input.onProgress : null;
    if (signal && signal.aborted) {
      return { ok: false, reason: 'cancelled' };
    }
    const streamed = await requestPullStream(signal, onProgress);
    if (!streamed.ok) return streamed;

    const confirmTimeout =
      typeof input.confirmTimeoutMs === 'number' && input.confirmTimeoutMs > 0
        ? input.confirmTimeoutMs
        : defaultTimeoutMs;
    const confirmed = await inspectModel(SETUP_MODEL, signal, confirmTimeout);
    if (!confirmed.ok) {
      if (confirmed.reason === 'model_missing') return { ok: false, reason: 'model_not_listed' };
      return confirmed;
    }
    return { ok: true, model: SETUP_MODEL, percent: 100 };
  }

  return {
    port,
    listModels,
    suggest,
    warmup,
    unload,
    pullModel,
    getPreferredMode: () => (useGenerate ? 'generate' : 'chat')
  };
}

module.exports = {
  createOllamaClient,
  isCloudModel,
  parseStructuredReply,
  OLLAMA_HOST,
  OLLAMA_PORT,
  OLLAMA_BASE_URL,
  DEFAULT_TIMEOUT_MS,
  WARMUP_TIMEOUT_MS,
  KEEP_ALIVE,
  SETUP_MODEL,
  classifyPullError,
  SENTENCE_SCHEMA,
  SYSTEM_PROMPT,
  formatUserMessage
};
