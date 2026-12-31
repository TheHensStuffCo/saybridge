'use strict';

const { createOllamaClient, DEFAULT_TIMEOUT_MS } = require('../src/main/ollama-client');

const MODEL = 'qwen3:4b';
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
  const client = createOllamaClient();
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
        model: MODEL,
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

  console.log('Model: ' + MODEL + ' at 127.0.0.1:11434');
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

main().catch(() => {
  console.error('Real model check failed to start.');
  process.exitCode = 1;
});
