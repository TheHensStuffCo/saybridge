'use strict';

const http = require('node:http');
const { validateCandidates } = require('./sentence-validator');

const DEFAULT_TIMEOUT_MS = 30000;
const WARMUP_TIMEOUT_MS = 180000;
const MAX_RESPONSE_BYTES = 1024 * 1024;
const COMPLETION_PATH = '/completion';

const SENTENCE_SCHEMA = Object.freeze({
  type: 'object',
  properties: {
    sentences: {
      type: 'array',
      minItems: 1,
      maxItems: 3,
      items: { type: 'string', maxLength: 120 }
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
"not move" -> {"sentences":["I can't move.","Help, I can't move."]}
"bed sleepy" -> {"sentences":["I am sleepy and want to go to bed.","I feel sleepy, please help me to bed."]}
"radio quiet" -> {"sentences":["The radio is too quiet.","The radio is quiet."]}
"lunch already ate" -> {"sentences":["I already ate lunch.","I already ate my lunch."]}
"son visit Friday" -> {"sentences":["My son will visit on Friday.","Is my son going to visit on Friday?"]}`;

function formatUserMessage(text) {
  return '"' + text + '" ->';
}

// The model uses these marks to see where each message starts and ends.
// Typed words must not be able to add their own.
function cleanUserText(text) {
  return text.replace(/<\|/g, '< |').replace(/<\/?think>/gi, ' ');
}

function promptStart() {
  return '<|im_start|>system\n' + SYSTEM_PROMPT + '<|im_end|>\n<|im_start|>user\n';
}

function buildPrompt(text) {
  return (
    promptStart() +
    formatUserMessage(cleanUserText(text)) +
    '<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n'
  );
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
  if (!Array.isArray(parsed.sentences) || parsed.sentences.length > 3) return null;
  if (!parsed.sentences.every((sentence) => typeof sentence === 'string')) return null;
  return parsed.sentences;
}

function failure(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}

function reasonFor(error) {
  const code = error && error.code;
  return ['timeout', 'cancelled', 'invalid_reply'].includes(code) ? code : 'unavailable';
}

function waitFor(promise, signal, timeoutMs) {
  return new Promise((resolve, reject) => {
    const done = (error, value) => {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
      if (error) reject(error);
      else resolve(value);
    };
    const onAbort = () => done(failure('cancelled'));
    const timer = setTimeout(() => done(failure('timeout')), timeoutMs);
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    promise.then((value) => done(null, value), done);
  });
}

function createEngineClient(options) {
  const engine = options.engine;
  const transport = options.transport || http;

  function complete(connection, body, signal, timeoutMs) {
    return new Promise((resolve, reject) => {
      if (signal && signal.aborted) {
        reject(failure('cancelled'));
        return;
      }
      if (timeoutMs <= 0) {
        reject(failure('timeout'));
        return;
      }

      let settled = false;
      let req = null;
      const finish = (error, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', onAbort);
        if (error) {
          reject(error);
          // Closing the connection also stops the engine from working on the answer.
          if (req) req.destroy();
        } else {
          resolve(value);
        }
      };
      const onAbort = () => finish(failure('cancelled'));
      const timer = setTimeout(() => finish(failure('timeout')), timeoutMs);
      if (signal) signal.addEventListener('abort', onAbort, { once: true });

      const bodyText = JSON.stringify(body);
      req = transport.request(
        {
          hostname: connection.host,
          port: connection.port,
          path: COMPLETION_PATH,
          method: 'POST',
          agent: false,
          headers: {
            Accept: 'application/json',
            Authorization: 'Bearer ' + connection.apiKey,
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(bodyText, 'utf8')
          }
        },
        (res) => {
          if (res.statusCode !== 200) {
            res.resume();
            finish(failure('http_error'));
            return;
          }
          let data = '';
          let size = 0;
          res.setEncoding('utf8');
          res.on('data', (chunk) => {
            size += Buffer.byteLength(chunk, 'utf8');
            if (size > MAX_RESPONSE_BYTES) finish(failure('invalid_reply'));
            else data += chunk;
          });
          res.on('end', () => {
            try {
              finish(null, JSON.parse(data));
            } catch (_error) {
              finish(failure('invalid_reply'));
            }
          });
          res.on('aborted', () => finish(failure('unavailable')));
          res.on('error', finish);
        }
      );
      req.on('error', finish);
      req.end(bodyText);
    });
  }

  async function warmup(input) {
    const signal = input && input.signal;
    const deadline = Date.now() + ((input && input.timeoutMs) || WARMUP_TIMEOUT_MS);
    try {
      const started = await engine.start();
      if (!started.ok) return started;
      const connection = engine.getConnection();
      if (!connection) return { ok: false, reason: 'unavailable' };
      // Reading the fixed instructions now makes the first real answer faster.
      await complete(
        connection,
        { prompt: promptStart(), n_predict: 1, cache_prompt: true },
        signal,
        deadline - Date.now()
      );
      return { ok: true };
    } catch (error) {
      return { ok: false, reason: reasonFor(error) };
    }
  }

  async function suggest(input) {
    const text = input && typeof input.text === 'string' ? input.text.trim() : '';
    const signal = input && input.signal;
    const deadline = Date.now() + ((input && input.timeoutMs) || DEFAULT_TIMEOUT_MS);
    if (!text) return { ok: false, reason: 'empty' };
    if (text.length > 1000) return { ok: false, reason: 'text_too_long' };

    let sentences;
    try {
      // Words can be entered while the AI is still starting.
      if (!engine.getConnection() && engine.isStarting()) {
        await waitFor(engine.start(), signal, deadline - Date.now());
      }
      const connection = engine.getConnection();
      if (!connection) return { ok: false, reason: 'unavailable' };
      const reply = await complete(
        connection,
        {
          prompt: buildPrompt(text),
          temperature: 0.2,
          top_p: 0.9,
          top_k: 20,
          n_predict: 200,
          cache_prompt: true,
          json_schema: SENTENCE_SCHEMA
        },
        signal,
        deadline - Date.now()
      );
      sentences = parseStructuredReply(reply && reply.content);
    } catch (error) {
      return { ok: false, reason: reasonFor(error) };
    }
    if (sentences === null) return { ok: false, reason: 'invalid_reply' };

    const validation = validateCandidates(text, sentences);
    return {
      ok: true,
      sentences: validation.kept.slice(0, 3),
      discarded: validation.discarded,
      details: validation.details,
      source: validation.source
    };
  }

  return { warmup, suggest };
}

module.exports = {
  createEngineClient,
  buildPrompt,
  parseStructuredReply,
  formatUserMessage,
  DEFAULT_TIMEOUT_MS,
  WARMUP_TIMEOUT_MS,
  SENTENCE_SCHEMA,
  SYSTEM_PROMPT
};
