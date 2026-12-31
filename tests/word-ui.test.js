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

test('Escape is handled on keydown with repeat protection and shared cancel steps', () => {
  assert.match(appJs, /addEventListener\('keydown', function \(event\) \{/);
  const keydownStart = appJs.indexOf("elements.wordDialog.addEventListener('keydown'");
  const cancelStart = appJs.indexOf("elements.wordDialog.addEventListener('cancel'", keydownStart);
  assert.ok(keydownStart >= 0 && cancelStart > keydownStart);
  const keydownBlock = appJs.slice(keydownStart, cancelStart);
  assert.match(keydownBlock, /if \(event\.key !== 'Escape'\) return;/);
  const preventIndex = keydownBlock.indexOf('event.preventDefault();');
  const repeatIndex = keydownBlock.indexOf('if (event.repeat) return;');
  const handlerIndex = keydownBlock.indexOf('handleWordDialogCancel();');
  assert.ok(preventIndex >= 0 && repeatIndex > preventIndex && handlerIndex > repeatIndex);
  const closeStart = appJs.indexOf("elements.wordDialog.addEventListener('close'", cancelStart);
  assert.ok(closeStart > cancelStart);
  const cancelBlock = appJs.slice(cancelStart, closeStart);
  assert.match(cancelBlock, /event\.preventDefault\(\);/);
  assert.match(cancelBlock, /handleWordDialogCancel\(\);/);
  const handlerStart = appJs.indexOf('function handleWordDialogCancel()');
  const saveStart = appJs.indexOf('async function saveWordDialog()', handlerStart);
  assert.ok(handlerStart >= 0 && saveStart > handlerStart);
  const handlerBlock = appJs.slice(handlerStart, saveStart);
  assert.match(handlerBlock, /if \(!elements\.wordConfirm\.hidden\) \{\s*confirmWordKeepEditing\(\);\s*return;\s*\}/);
  assert.match(handlerBlock, /requestCloseWordDialog\(\);/);
});

test('word dialog messages and question stay fixed and Saved stays live when empty', () => {
  const bodyStart = html.indexOf('<div class="word-dialog-body">');
  const statusStart = html.indexOf('<div class="word-dialog-status">');
  const actionsStart = html.indexOf('<div class="word-dialog-actions">');
  assert.ok(bodyStart >= 0 && statusStart > bodyStart && actionsStart > statusStart);
  const bodyBlock = html.slice(bodyStart, statusStart);
  const statusBlock = html.slice(statusStart, actionsStart);
  for (const id of ['word-dialog-error', 'word-saved', 'word-confirm']) {
    assert.equal(bodyBlock.includes('id="' + id + '"'), false, id);
    assert.equal(statusBlock.includes('id="' + id + '"'), true, id);
  }
  assert.match(statusBlock, /<p id="word-saved"[^>]*><\/p>/);
  assert.equal(/<p id="word-saved"[^>]*\bhidden\b/.test(statusBlock), false);
  assert.equal(/wordSaved\.hidden/.test(appJs), false);
  assert.match(appJs, /elements\.wordSaved\.textContent = '';/);
  assert.match(css, /\.word-dialog-status\s*\{[^}]*flex:\s*0 0 auto;/s);
  assert.match(css, /\.word-dialog-body\s*\{[^}]*flex:\s*1 1 auto;[^}]*min-height:\s*0;[^}]*overflow-y:\s*auto;/s);
  assert.match(css, /\.word-dialog-status > \*:not\(\[hidden\]\):not\(:empty\)\s*\{[^}]*margin:/s);
  assert.match(css, /\.word-saved:empty\s*\{[^}]*height:\s*0;[^}]*margin:\s*0;/s);
});

test('the save question makes the background inert and always clears it when closed', () => {
  assert.match(appJs, /wordDialogBody:\s*document\.querySelector\('\.word-dialog-body'\)/);
  assert.match(appJs, /wordDialogActions:\s*document\.querySelector\('\.word-dialog-actions'\)/);
  const hideStart = appJs.indexOf('function hideWordConfirm()');
  const showStart = appJs.indexOf('function showWordConfirm(action)', hideStart);
  const switchStart = appJs.indexOf('function switchWordTab(tabId)', showStart);
  assert.ok(hideStart >= 0 && showStart > hideStart && switchStart > showStart);
  const hideBlock = appJs.slice(hideStart, showStart);
  const showBlock = appJs.slice(showStart, switchStart);
  assert.match(hideBlock, /elements\.wordConfirm\.hidden = true;/);
  assert.match(hideBlock, /elements\.wordDialogBody\.inert = false;/);
  assert.match(hideBlock, /elements\.wordDialogActions\.inert = false;/);
  assert.match(showBlock, /elements\.wordDialogBody\.inert = true;/);
  assert.match(showBlock, /elements\.wordDialogActions\.inert = true;/);
  assert.match(showBlock, /elements\.wordConfirm\.hidden = false;/);
});

test('focus returns to the tab button or the control that opened the question', () => {
  assert.match(appJs, /let wordFocusBeforeConfirm = null;/);
  const showStart = appJs.indexOf('function showWordConfirm(action)');
  const switchStart = appJs.indexOf('function switchWordTab(tabId)', showStart);
  const showBlock = appJs.slice(showStart, switchStart);
  assert.match(showBlock, /const active = document\.activeElement;/);
  assert.match(showBlock, /wordFocusBeforeConfirm =/);
  const focusHelperStart = appJs.indexOf('function focusWordTabButton(tabId)');
  const openStart = appJs.indexOf('function openWordDialog()', focusHelperStart);
  assert.ok(focusHelperStart >= 0 && openStart > focusHelperStart);
  assert.match(appJs.slice(focusHelperStart, openStart), /if \(button\) button\.focus\(\);/);
  const confirmSaveStart = appJs.indexOf('async function confirmWordSave()');
  const discardStart = appJs.indexOf('function confirmWordDiscard()', confirmSaveStart);
  const keepStart = appJs.indexOf('function confirmWordKeepEditing()', discardStart);
  const restoreStart = appJs.indexOf('function restoreOriginalWords()', keepStart);
  assert.ok(confirmSaveStart >= 0 && discardStart > confirmSaveStart && keepStart > discardStart && restoreStart > keepStart);
  const saveBlock = appJs.slice(confirmSaveStart, discardStart);
  const discardBlock = appJs.slice(discardStart, keepStart);
  const keepBlock = appJs.slice(keepStart, restoreStart);
  assert.match(saveBlock, /switchWordTab\(action\.tabId\);\s*focusWordTabButton\(action\.tabId\);/);
  assert.match(discardBlock, /switchWordTab\(action\.tabId\);\s*focusWordTabButton\(action\.tabId\);/);
  assert.match(keepBlock, /const target = wordFocusBeforeConfirm;/);
  assert.match(keepBlock, /target\.focus\(\);/);
  assert.match(keepBlock, /if \(document\.activeElement === target\) return;/);
  assert.match(keepBlock, /wordBoxes\[0\]\.focus\(\)/);
  assert.match(keepBlock, /hideWordConfirm\(\);/);
});
