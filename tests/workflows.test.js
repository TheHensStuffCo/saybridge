'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

function read(relativePath) {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
}

const ci = read('.github/workflows/ci.yml');

const PINS = {
  'actions/checkout': '11bd71901bbe5b1630ceea73d27597364c9af683',
  'actions/setup-node': '8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce',
};

test('every Action is pinned to its full commit ID', () => {
  const uses = Array.from(ci.matchAll(/uses:\s*([^\s@]+)@([^\s]+)/g));
  assert.ok(uses.length >= 2);
  for (const match of uses) {
    const name = match[1];
    const ref = match[2];
    assert.match(ref, /^[0-9a-f]{40}$/, `${name} must use a full commit ID`);
    assert.equal(PINS[name], ref, `${name} uses an unexpected commit ID`);
  }
  assert.equal(/secrets\./.test(ci), false);
});

test('CI runs on pushes and pull requests with read-only permissions and Node 24', () => {
  assert.match(ci, /on:\s*\n\s+push:\s*\n\s+pull_request:/);
  assert.match(ci, /permissions:\s*\n\s+contents:\s+read/);
  assert.equal(/\bwrite\b/.test(ci), false);
  assert.match(ci, /runs-on:\s*windows-latest/);
  assert.match(ci, /node-version:\s*'24'/);
  assert.match(ci, /run:\s*npm ci/);
  assert.match(ci, /run:\s*npm test/);
});

test('the GitHub release workflow is removed', () => {
  const workflowDir = path.join(ROOT, '.github', 'workflows');
  const workflowFiles = fs.readdirSync(workflowDir)
    .filter((name) => name.endsWith('.yml') || name.endsWith('.yaml'))
    .sort();
  assert.deepEqual(workflowFiles, ['ci.yml']);
  assert.equal(fs.existsSync(path.join(workflowDir, 'release.yml')), false);
  assert.equal(/attest|release create|upload-artifact|download-artifact/.test(ci), false);
});
