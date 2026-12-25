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
const release = read('.github/workflows/release.yml');
const workflows = ci + '\n' + release;

const PINS = {
  'actions/checkout': '11bd71901bbe5b1630ceea73d27597364c9af683',
  'actions/setup-node': '8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce',
  'actions/upload-artifact': 'ea165f8d65b6e75b540449e92b4886f43607fa02',
  'actions/download-artifact': 'd3f86a106a0bac45b974a628896c90dbdf5c8093',
  'actions/attest': '1e69f48acb82d1966a394da916b4c1698aa569d6'
};

test('every Action is pinned to its full commit ID', () => {
  const uses = Array.from(workflows.matchAll(/uses:\s*([^\s@]+)@([^\s]+)/g));
  assert.ok(uses.length >= 6);
  for (const match of uses) {
    const name = match[1];
    const ref = match[2];
    assert.match(ref, /^[0-9a-f]{40}$/, `${name} must use a full commit ID`);
    assert.equal(PINS[name], ref, `${name} uses an unexpected commit ID`);
  }
  for (const name of Object.keys(PINS)) {
    assert.ok(workflows.includes(`${name}@${PINS[name]}`), `${name} is not used`);
  }
  assert.equal(/secrets\./.test(workflows), false);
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

test('the release workflow is tag-only and always creates a draft release', () => {
  assert.match(release, /on:\s*\n\s+push:\s*\n\s+tags:\s*\n\s+-\s*'v\*'/);
  assert.match(release, /build:[\s\S]*?permissions:\s*\n\s+contents:\s+read/);
  assert.match(
    release,
    /release:[\s\S]*?permissions:\s*\n\s+contents:\s+write\s*\n\s+id-token:\s+write\s*\n\s+attestations:\s+write/
  );
  assert.match(release, /gh attestation verify/);
  assert.equal((release.match(/gh release create/g) || []).length, 1);
  assert.match(release, /gh release create[\s\S]{0,400}--draft/);
  assert.equal(/--draft[=\s]+false/i.test(release), false);
  assert.equal(/gh release (?:edit|upload)/.test(release), false);
  const releaseJob = release.slice(release.indexOf('\n  release:'));
  assert.equal(/npm (?:ci|install)/.test(releaseJob), false);
});
