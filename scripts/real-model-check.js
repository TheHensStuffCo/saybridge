'use strict';

const path = require('node:path');
const { createEngine } = require('../src/main/engine');
const { createEngineClient, DEFAULT_TIMEOUT_MS } = require('../src/main/engine-client');
const { MODEL } = require('../src/main/model-file');

const MODEL_PATH =
  (process.argv[2] && path.resolve(process.argv[2])) ||
  path.join(process.env.LOCALAPPDATA || '', 'Saybridge', 'models', MODEL.fileName);
const PHRASES = [
  'water cold please',
  'not hungry',
  'tired home',
  'pain left leg',
  'no hospital',
  'daughter call Sunday',
  'two pills morning',
  'bathroom now',
  'you eat?',
  'TV loud',
  "don't want visitors",
  'medicine already took',
  'not breathe',
  "can't breathe help",
  'not swallow',
  'want carrots',
  'want watch TV',
  'turn on light',
  'need privacy',
  'need print paper now',
  'back pain help'
];

function escapeCell(value) {
  return String(value).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function reasonsText(reasons) {
  if (!reasons || reasons.length === 0) return '';
  return reasons.map((reason) => reason.message || reason.code).join('; ');
}

async function main() {
  const engine = createEngine({
    engineDir: path.join(__dirname, '..', 'vendor', 'engine'),
    modelPath: MODEL_PATH
  });
  const client = createEngineClient({ engine });
  const warm = await client.warmup();
  if (!warm.ok) {
    engine.dispose();
    throw new Error(warm.reason);
  }
  const rows = [];
  let keptCount = 0;
  let rawCount = 0;

  for (let index = 0; index < PHRASES.length; index += 1) {
    const phrase = PHRASES[index];
    const started = Date.now();
    let result;
    try {
      result = await client.suggest({
        text: phrase,
        timeoutMs: DEFAULT_TIMEOUT_MS
      });
    } catch (_error) {
      result = { ok: false, reason: 'unavailable' };
    }
    const seconds = ((Date.now() - started) / 1000).toFixed(2);

    if (result.ok && Array.isArray(result.details)) {
      rawCount += result.details.length;
      keptCount += result.details.filter((detail) => detail.kept).length;
      const rawLines = result.details.map((detail) => {
        const status = detail.kept ? 'KEPT' : 'DISCARDED';
        const why = detail.kept ? 'passed all checks' : reasonsText(detail.reasons);
        return '`' + detail.text + '` — **' + status + '** — ' + why;
      });
      rows.push({
        index: index + 1,
        phrase,
        raw: rawLines.join('<br>') || '(no sentences returned)',
        seconds
      });
    } else {
      rows.push({
        index: index + 1,
        phrase,
        raw: 'No reply — ' + (result.reason || 'unavailable'),
        seconds
      });
    }
  }

  engine.dispose();
  console.log('Model: ' + MODEL.name + ', processor only: ' + engine.isCpuOnly());
  console.log('');
  console.log('| # | Input | Raw sentence(s): kept or discarded and why | Seconds |');
  console.log('|---:|---|---|---:|');
  for (const row of rows) {
    console.log(
      '| ' + row.index + ' | ' + escapeCell(row.phrase) + ' | ' + row.raw + ' | ' + row.seconds + ' |'
    );
  }
  console.log('');
  console.log('Raw choices returned: ' + rawCount + '; kept: ' + keptCount + '; discarded: ' + (rawCount - keptCount));
}

main().catch((error) => {
  console.error('Real model check failed to start: ' + error.message);
  process.exitCode = 1;
});
