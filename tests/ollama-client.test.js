'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const {
  createOllamaClient,
  isCloudModel,
  OLLAMA_HOST,
  OLLAMA_PORT,
  OLLAMA_BASE_URL,
  DEFAULT_TIMEOUT_MS,
  WARMUP_TIMEOUT_MS,
  KEEP_ALIVE,
  SENTENCE_SCHEMA,
  SYSTEM_PROMPT,
  formatUserMessage
} = require('../src/main/ollama-client');
const { startFakeOllama, sendJson } = require('./helpers/fake-ollama');

const TWELVE_TEST_PHRASES = [
  'water cold please', 'not hungry', 'tired home', 'pain left leg', 'no hospital',
  'daughter call Sunday', 'two pills morning', 'bathroom now', 'you eat?', 'TV loud',
  "don't want visitors", 'medicine already took'
];

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

test('production Ollama constants are fixed to 127.0.0.1:11434 and the 30/180 second timeouts', () => {
  assert.equal(OLLAMA_HOST, '127.0.0.1');
  assert.equal(OLLAMA_PORT, 11434);
  assert.equal(OLLAMA_BASE_URL, 'http://127.0.0.1:11434');
  assert.equal(DEFAULT_TIMEOUT_MS, 30000);
  assert.equal(WARMUP_TIMEOUT_MS, 180000);
  assert.equal(KEEP_ALIVE, '60m');
});

test('the default client can only send to 127.0.0.1:11434', async () => {
  let captured = null;
  const transport = {
    request(options, _callback) {
      captured = options;
      const req = new EventEmitter();
      req.write = () => {};
      req.destroy = () => {};
      req.end = () => {
        const error = new Error('offline');
        error.code = 'ECONNREFUSED';
        req.emit('error', error);
      };
      return req;
    }
  };
  const client = createOllamaClient({ transport, timeoutMs: 1000 });
  const result = await client.listModels();
  assert.equal(result.ok, false);
  assert.equal(captured.hostname, '127.0.0.1');
  assert.equal(captured.port, 11434);
  assert.equal(captured.path, '/api/tags');
  assert.equal(captured.method, 'GET');
});

test('cloud models are hidden and refused before any generation request', async () => {
  assert.equal(isCloudModel({ name: 'qwen3:cloud' }), true);
  assert.equal(isCloudModel({ name: 'llama3:8b', remote_host: 'https://ollama.com' }), true);
  assert.equal(isCloudModel({ name: 'gemma3:4b', remote_model: 'gemma3:27b' }), true);
  assert.equal(isCloudModel({ name: 'qwen3:4b' }), false);
  assert.equal(isCloudModel({ name: 'mistral:7b', remote_host: '' }), false);

  const server = await startFakeOllama((req, res) => {
    if (req.url === '/api/tags') {
      sendJson(res, {
        models: [
          { name: 'qwen3:4b' },
          { name: 'qwen3:cloud' },
          { name: 'llama3:8b', remote_host: 'https://ollama.com' },
          { name: 'gemma3:4b', remote_model: 'gemma3:27b' },
          { name: 'mistral:7b', remote_host: '' }
        ]
      });
      return;
    }
    sendJson(res, { message: { content: '{"sentences":["Should not be used."]}' } });
  });

  try {
    const client = createOllamaClient({ port: server.port, timeoutMs: 2000 });
    const listed = await client.listModels();
    assert.equal(listed.ok, true);
    assert.deepEqual(listed.models, ['qwen3:4b', 'mistral:7b']);

    const requestsBefore = server.requests.length;
    const tagged = await client.suggest({ text: 'blue cup please', model: 'qwen3:cloud' });
    assert.equal(tagged.ok, false);
    assert.equal(tagged.reason, 'cloud_refused');
    assert.equal(server.requests.length, requestsBefore);

    const remoteHost = await client.suggest({ text: 'blue cup please', model: 'llama3:8b' });
    assert.equal(remoteHost.ok, false);
    assert.equal(remoteHost.reason, 'cloud_refused');
    assert.equal(
      server.requests.some((request) => request.url === '/api/chat' || request.url === '/api/generate'),
      false
    );
  } finally {
    await server.close();
  }
});

test('model list checks remote fields and cloud tags again before each request', async () => {
  let tagsMode = 'local';
  const server = await startFakeOllama((req, res) => {
    if (req.url === '/api/tags') {
      if (tagsMode === 'local') {
        sendJson(res, { models: [{ name: 'qwen3:4b' }] });
      } else {
        sendJson(res, {
          models: [{ name: 'qwen3:4b', remote_host: 'https://ollama.com' }]
        });
      }
      return;
    }
    sendJson(res, { message: { content: '{"sentences":["My blue cup is here."]}' } });
  });

  try {
    const client = createOllamaClient({ port: server.port, timeoutMs: 2000 });
    const first = await client.suggest({ text: 'blue cup please', model: 'qwen3:4b' });
    assert.equal(first.ok, true);
    assert.equal(first.mode, 'chat');

    tagsMode = 'remote';
    const second = await client.suggest({ text: 'blue cup please', model: 'qwen3:4b' });
    assert.equal(second.ok, false);
    assert.equal(second.reason, 'cloud_refused');
    assert.equal(
      server.requests.filter((request) => request.url === '/api/chat').length,
      1
    );
  } finally {
    await server.close();
  }
});

test('invalid /api/chat schema falls back to /api/generate and future requests use generate', async () => {
  const server = await startFakeOllama((req, res, body) => {
    if (req.url === '/api/tags') {
      sendJson(res, { models: [{ name: 'qwen3:4b' }] });
      return;
    }
    if (req.url === '/api/chat') {
      sendJson(res, { message: { role: 'assistant', content: 'I need a blue cup.' } });
      return;
    }
    if (req.url === '/api/generate') {
      assert.equal(body.keep_alive, '60m');
      assert.equal(body.think, false);
      sendJson(res, {
        response: JSON.stringify({
          sentences: [
            'I need a blue cup.',
            'I want my blue cup.',
            'Can you bring my blue cup?'
          ]
        })
      });
      return;
    }
    sendJson(res, {});
  });

  try {
    const client = createOllamaClient({ port: server.port, timeoutMs: 3000 });
    const first = await client.suggest({ text: 'blue cup please', model: 'qwen3:4b' });
    assert.equal(first.ok, true);
    assert.equal(first.mode, 'generate');
    assert.equal(first.sentences.length, 3);
    assert.equal(client.getPreferredMode(), 'generate');
    assert.deepEqual(
      server.requests.map((request) => request.url),
      ['/api/tags', '/api/chat', '/api/generate']
    );

    const chatBody = server.requests[1].body;
    assert.equal(chatBody.think, false);
    assert.equal(chatBody.keep_alive, '60m');
    assert.deepEqual(chatBody.format, SENTENCE_SCHEMA);
    assert.equal(chatBody.messages[0].content, SYSTEM_PROMPT);
    assert.equal(chatBody.messages[1].content, '"blue cup please" ->');
    const generateBody = server.requests[2].body;
    assert.equal(generateBody.prompt, SYSTEM_PROMPT + '\n\n"blue cup please" ->');

    const second = await client.suggest({ text: 'blue cup please', model: 'qwen3:4b' });
    assert.equal(second.ok, true);
    assert.equal(second.mode, 'generate');
    assert.equal(
      server.requests.filter((request) => request.url === '/api/chat').length,
      1
    );
  } finally {
    await server.close();
  }
});

test('every model request uses a 60-minute keep-alive and unload sends keep_alive 0', async () => {
  const server = await startFakeOllama((req, res, body) => {
    if (req.url === '/api/tags') {
      sendJson(res, { models: [{ name: 'qwen3:4b' }] });
      return;
    }
    if (req.url === '/api/chat') {
      sendJson(res, { message: { content: '{"sentences":["My blue cup is here."]}' } });
      return;
    }
    if (req.url === '/api/generate') {
      if (body.prompt === '') {
        sendJson(res, { response: '', done: true });
      } else {
        sendJson(res, { response: '{"sentences":["My blue cup is here."]}' });
      }
      return;
    }
    sendJson(res, {});
  });

  try {
    const client = createOllamaClient({ port: server.port, timeoutMs: 3000 });
    const warm = await client.warmup({ model: 'qwen3:4b', timeoutMs: 60000 });
    assert.equal(warm.ok, true);
    const suggestion = await client.suggest({ text: 'blue cup please', model: 'qwen3:4b' });
    assert.equal(suggestion.ok, true);
    const unloaded = await client.unload({ model: 'qwen3:4b' });
    assert.equal(unloaded.ok, true);

    const generateBodies = server.requests
      .filter((request) => request.url === '/api/generate')
      .map((request) => request.body);
    assert.equal(generateBodies.length, 2);
    assert.equal(generateBodies[0].keep_alive, '60m');
    assert.equal(generateBodies[1].keep_alive, 0);

    const chatBody = server.requests.find((request) => request.url === '/api/chat').body;
    assert.equal(chatBody.keep_alive, '60m');
  } finally {
    await server.close();
  }
});

test('the system prompt matches the audited text word for word', () => {
  const expected = `You help an adult who has trouble speaking. They give a few words. Guess what they most likely want to say to the person next to them, and write it as up to three short, natural sentences.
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
  assert.equal(SYSTEM_PROMPT, expected);
  assert.equal(formatUserMessage('water cold please'), '"water cold please" ->');
  for (const phrase of TWELVE_TEST_PHRASES) {
    assert.equal(SYSTEM_PROMPT.includes('"' + phrase + '" ->'), false);
  }
});

test('timeout is reported correctly even after the reply has started', async () => {
  const server = await startFakeOllama((req, res) => {
    if (req.url === '/api/tags') {
      sendJson(res, { models: [{ name: 'qwen3:4b' }] });
      return;
    }
    if (req.url === '/api/chat') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.write('{"message":{"content":"{"');
      const timer = setTimeout(() => {
        if (!res.writableEnded) res.end('sentences":[]}}"}');
      }, 1500);
      timer.unref();
      res.on('close', () => clearTimeout(timer));
      return;
    }
    sendJson(res, {});
  });

  try {
    const client = createOllamaClient({ port: server.port, timeoutMs: 3000 });
    const started = Date.now();
    const result = await client.suggest({ text: 'blue cup please', model: 'qwen3:4b', timeoutMs: 350 });
    const elapsed = Date.now() - started;
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'timeout');
    assert.ok(elapsed < 1200, 'timeout should not wait for the delayed reply: ' + elapsed);
  } finally {
    await server.close();
  }
});

test('cancellation is reported correctly even after the reply has started', async () => {
  let markChatStarted;
  const chatStarted = new Promise((resolve) => { markChatStarted = resolve; });
  const server = await startFakeOllama((req, res) => {
    if (req.url === '/api/tags') {
      sendJson(res, { models: [{ name: 'qwen3:4b' }] });
      return;
    }
    if (req.url === '/api/chat') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.write('{"message":{"content":"{"');
      markChatStarted();
      const timer = setTimeout(() => {
        if (!res.writableEnded) res.end('sentences":[]}}"}');
      }, 1500);
      timer.unref();
      res.on('close', () => clearTimeout(timer));
      return;
    }
    sendJson(res, {});
  });

  try {
    const client = createOllamaClient({ port: server.port, timeoutMs: 3000 });
    const abort = new AbortController();
    const pending = client.suggest({
      text: 'blue cup please',
      model: 'qwen3:4b',
      signal: abort.signal,
      timeoutMs: 3000
    });
    await chatStarted;
    await sleep(40);
    abort.abort();
    const result = await pending;
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'cancelled');
  } finally {
    await server.close();
  }
});

test('a redirect from the local server is not followed', async () => {
  let redirectedHits = 0;
  const outside = await startFakeOllama((_req, res) => {
    redirectedHits += 1;
    sendJson(res, { models: [{ name: 'qwen3:4b' }] });
  });
  const redirector = await startFakeOllama((_req, res) => {
    res.writeHead(302, { Location: 'http://127.0.0.1:' + outside.port + '/api/tags' });
    res.end();
  });

  try {
    const client = createOllamaClient({ port: redirector.port, timeoutMs: 2000 });
    const result = await client.listModels();
    assert.equal(result.ok, false);
    assert.equal(redirector.requests.length, 1);
    assert.equal(redirectedHits, 0);
  } finally {
    await redirector.close();
    await outside.close();
  }
});
