'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

function read(relativePath) {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
}

const html = read('src/renderer/index.html');
const appJs = read('src/renderer/app.js');
const css = read('src/renderer/styles.css');
const mainJs = read('src/main/main.js');
const preloadJs = read('src/preload/preload.js');
const readme = read('README.md');
const changelog = read('CHANGELOG.md');
const releaseNotes = read('docs/release-notes/v0.3.0.md');

test('Settings has the Word buttons section and its own dialog', () => {
  assert.match(html, /<section class="settings-group" aria-labelledby="word-settings-heading">[\s\S]*?<h3 id="word-settings-heading">Word buttons<\/h3>[\s\S]*?<button id="word-settings-open"[^>]*>Change word buttons<\/button>/);
  assert.match(html, /<dialog id="word-dialog" class="settings-dialog word-dialog"/);
  assert.match(html, /The 12 shaded words stay the same on every tab\./);
  assert.match(html, /id="word-restore"[^>]*>Put back the original words<\/button>/);
  assert.match(html, /id="word-save"[^>]*>Save<\/button>/);
  assert.match(html, /id="word-cancel"[^>]*>Cancel<\/button>/);
});

test('the word dialog asks before discarding and never uses alert or confirm', () => {
  assert.match(html, /Save your changes\?/);
  assert.match(html, /id="word-confirm-save"[^>]*>Save<\/button>/);
  assert.match(html, /id="word-confirm-discard"[^>]*>Do not save<\/button>/);
  assert.match(html, /id="word-confirm-keep"[^>]*>Keep editing<\/button>/);
  assert.equal(/\balert\s*\(|\bconfirm\s*\(/.test(appJs), false);
  assert.match(appJs, /addEventListener\('cancel'/);
  assert.match(appJs, /wordDialogIsDirty\(\)/);
});

test('word labels, boxes, errors, messages, and values are created safely', () => {
  assert.match(appJs, /label\.textContent = 'Word ' \+ \(index \+ 1\)/);
  assert.match(appJs, /input\.setAttribute\('aria-describedby', 'word-error-' \+ \(index \+ 1\)\)/);
  assert.match(appJs, /elements\.wordSaved\.textContent = 'Saved\.'/);
  assert.match(appJs, /'Your words could not be saved\.'/);
  assert.match(appJs, /button\.setAttribute\('aria-pressed'/);
  assert.equal(/innerHTML|outerHTML|insertAdjacentHTML/.test(appJs), false);
  assert.equal(/console\.(log|error|warn|info)/.test(appJs), false);
  assert.equal(/console\.(log|error|warn|info)/.test(mainJs), false);
  assert.equal(/console\.(log|error|warn|info)/.test(read('src/main/word-store.js')), false);
});

test('word IPC calls are narrow, named, and sender checked', () => {
  assert.match(mainJs, /ipcMain\.handle\('words:get', \(event\) => \{\s*requireTrustedSender\(event\);/);
  assert.match(mainJs, /ipcMain\.handle\('words:save', \(event, payload\) => \{\s*requireTrustedSender\(event\);/);
  assert.match(preloadJs, /getWords: \(\) => ipcRenderer\.invoke\('words:get'\)/);
  assert.match(preloadJs, /saveWords: \(tabId, words\) => ipcRenderer\.invoke\('words:save', \{ tabId, words \}\)/);
  assert.match(mainJs, /wordStore\.saveTab\(payload\.tabId, payload\.words\)/);
  assert.match(mainJs, /wordStore\.load\(\)/);
});

test('dialog layout keeps controls large, scrolls inside, and keeps actions visible', () => {
  assert.match(css, /\.word-dialog\[open\]\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*column;[^}]*overflow:\s*hidden;/s);
  assert.match(css, /\.word-dialog-body\s*\{[^}]*overflow-y:\s*auto;/s);
  assert.match(css, /\.word-dialog-actions\s*\{[^}]*flex:\s*0 0 auto;/s);
  assert.match(css, /\.word-input\s*\{[^}]*min-height:\s*64px;[^}]*font-size:\s*max\(20px,\s*var\(--base\)\);/s);
  assert.match(css, /\.word-dialog \.btn\s*\{[^}]*min-height:\s*64px;[^}]*font-size:\s*max\(20px,\s*var\(--base\)\);/s);
  assert.match(css, /html\[data-contrast="high"\] \.word-input/);
  assert.match(css, /\.btn\.word-btn\s*\{[^}]*min-width:\s*0;[^}]*height:\s*auto;[^}]*overflow-wrap:\s*anywhere;/s);
});

test('privacy text and docs describe words.json and keep uninstall data', () => {
  assert.match(html, /Settings and your word buttons are saved on this PC only\. Nothing you type in the main box or say is saved\./);
  assert.match(readme, /words\.json/);
  assert.match(readme, /holds only the words changed for each tab/);
  assert.match(readme, /Uninstalling Saybridge leaves Ollama and its downloaded models untouched\. It keeps `settings\.json` and `words\.json`/);
  assert.match(readme, /Nothing typed in the main box or said is saved or logged\./);
  assert.match(changelog, /Change word buttons/);
  assert.match(changelog, /words\.json/);
  assert.match(releaseNotes, /Change word buttons/);
  assert.match(releaseNotes, /words\.json/);
  assert.match(releaseNotes, /Nothing typed in the main box or said is saved\./);
});

test('opening and saving the word dialog never touches the main text or AI', () => {
  const openStart = appJs.indexOf('function openWordDialog()');
  const closeStart = appJs.indexOf('function closeWordDialog()', openStart);
  const saveStart = appJs.indexOf('async function saveWordDialog()');
  const confirmStart = appJs.indexOf('async function confirmWordSave()', saveStart);
  assert.ok(openStart >= 0 && closeStart > openStart);
  assert.ok(saveStart >= 0 && confirmStart > saveStart);
  const openBlock = appJs.slice(openStart, closeStart);
  const saveBlock = appJs.slice(saveStart, confirmStart);
  for (const block of [openBlock, saveBlock]) {
    assert.equal(/controller|speech|wordsInput|suggest|cancelAi|saveSettings/.test(block), false);
  }
  assert.equal(/saveWords\([^)]*wordsInput/.test(appJs), false);
});
