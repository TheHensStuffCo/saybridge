'use strict';

const childProcess = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');

const ENGINE_HOST = '127.0.0.1';
const ENGINE_EXE = 'llama-server.exe';
const START_TIMEOUT_MS = 180000;
const POLL_MS = 250;

function findFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, ENGINE_HOST, () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
}

function engineArgs(options) {
  const args = [
    '--model', options.modelPath,
    '--host', ENGINE_HOST,
    '--port', String(options.port),
    '--ctx-size', '2048',
    '--parallel', '1',
    '--cache-ram', '0',
    '--no-ui',
    '--no-slots',
    '--offline',
    '--log-disable'
  ];
  if (options.cpuOnly) args.push('--device', 'none');
  return args;
}

// Settings from other AI programs on this PC must not change how the engine runs.
function engineEnvironment(source, apiKey) {
  const env = {};
  for (const [key, value] of Object.entries(source)) {
    if (/^(LLAMA|GGML|HF|HUGGING)_/i.test(key)) continue;
    env[key] = value;
  }
  env.LLAMA_API_KEY = apiKey;
  return env;
}

function checkHealth(port) {
  return new Promise((resolve) => {
    const req = http.request(
      { hostname: ENGINE_HOST, port, path: '/health', method: 'GET', agent: false, timeout: 2000 },
      (res) => {
        res.resume();
        resolve(res.statusCode === 200);
      }
    );
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(false));
    req.end();
  });
}

function createEngine(options) {
  const engineDir = options.engineDir;
  const modelPath = options.modelPath;
  const spawn = options.spawn || childProcess.spawn;
  const startTimeoutMs = options.startTimeoutMs || START_TIMEOUT_MS;
  const exePath = path.join(engineDir, ENGINE_EXE);

  let current = null;
  let starting = null;
  let cpuOnly = false;
  let disposed = false;

  function isInstalled() {
    return fs.existsSync(exePath);
  }

  function kill(record) {
    if (!record || record.exited) return;
    record.stopping = true;
    try {
      record.child.kill();
    } catch (_error) {
      // The engine has already gone.
    }
  }

  async function launch() {
    const port = await findFreePort();
    if (disposed) return { ok: false, reason: 'cancelled' };
    const apiKey = crypto.randomBytes(24).toString('hex');
    const record = { port, apiKey, exited: false, stopping: false, ready: false, child: null };
    try {
      record.child = spawn(exePath, engineArgs({ modelPath, port, cpuOnly }), {
        cwd: engineDir,
        env: engineEnvironment(process.env, apiKey),
        windowsHide: true,
        stdio: 'ignore'
      });
    } catch (_error) {
      return { ok: false, reason: 'engine_failed' };
    }
    current = record;
    const gone = () => {
      record.exited = true;
      if (current === record) current = null;
      // A graphics driver fault can end the engine later. Use the processor from then on.
      if (record.ready && !record.stopping) cpuOnly = true;
    };
    record.child.once('error', gone);
    record.child.once('exit', gone);

    const deadline = Date.now() + startTimeoutMs;
    while (!record.exited && !disposed) {
      if (await checkHealth(port)) {
        if (record.exited) break;
        record.ready = true;
        return { ok: true };
      }
      if (Date.now() >= deadline) {
        kill(record);
        return { ok: false, reason: 'timeout' };
      }
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    }
    const cancelled = disposed || record.stopping;
    kill(record);
    return { ok: false, reason: cancelled ? 'cancelled' : 'engine_failed' };
  }

  async function startOnce() {
    if (!isInstalled()) return { ok: false, reason: 'engine_missing' };
    let result = await launch();
    if (!result.ok && !cpuOnly && (result.reason === 'engine_failed' || result.reason === 'timeout')) {
      cpuOnly = true;
      result = await launch();
    }
    return result;
  }

  function start() {
    if (disposed) return Promise.resolve({ ok: false, reason: 'cancelled' });
    if (current && current.ready && !current.exited) return Promise.resolve({ ok: true });
    if (starting) return starting;
    const promise = startOnce()
      .catch(() => ({ ok: false, reason: 'engine_failed' }))
      .finally(() => {
        if (starting === promise) starting = null;
      });
    starting = promise;
    return promise;
  }

  function getConnection() {
    if (!current || !current.ready || current.exited) return null;
    return { host: ENGINE_HOST, port: current.port, apiKey: current.apiKey };
  }

  function stop() {
    kill(current);
    current = null;
  }

  function dispose() {
    disposed = true;
    stop();
  }

  return {
    start,
    stop,
    dispose,
    getConnection,
    isInstalled,
    isStarting: () => starting !== null,
    isCpuOnly: () => cpuOnly
  };
}

module.exports = {
  ENGINE_HOST,
  ENGINE_EXE,
  createEngine,
  engineArgs,
  engineEnvironment
};
