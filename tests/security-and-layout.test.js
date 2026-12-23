'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

function read(relativePath) {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
}

const mainJs = read('src/main/main.js');
const preloadJs = read('src/preload/preload.js');
const html = read('src/renderer/index.html');
const css = read('src/renderer/styles.css');
const appJs = read('src/renderer/app.js');
const brandJs = read('src/brand.js');
const packageJson = JSON.parse(read('package.json'));

test('Electron is pinned and there are no runtime packages', () => {
  assert.equal(packageJson.devDependencies.electron, '45.8.2');
  assert.equal(packageJson.dependencies, undefined);
});

test('the window uses context isolation, sandbox, no Node, no spellcheck, and denies navigation and permissions', () => {
  assert.match(mainJs, /contextIsolation:\s*true/);
  assert.match(mainJs, /sandbox:\s*true/);
  assert.match(mainJs, /nodeIntegration:\s*false/);
  assert.match(mainJs, /spellcheck:\s*false/);
  assert.match(mainJs, /setWindowOpenHandler\(\(\)\s*=>\s*\(\{\s*action:\s*'deny'\s*\}\)\)/);
  assert.match(mainJs, /on\('will-navigate',\s*\(event\)\s*=>\s*event\.preventDefault\(\)\)/);
  assert.match(mainJs, /on\('will-redirect',\s*\(event\)\s*=>\s*event\.preventDefault\(\)\)/);
  assert.match(mainJs, /setPermissionRequestHandler\([\s\S]*?callback\(false\)\)/);
  assert.match(mainJs, /setPermissionCheckHandler\(\(\)\s*=>\s*false\)/);
  assert.match(mainJs, /on\('will-download',\s*\(event\)\s*=>\s*event\.preventDefault\(\)\)/);
  assert.match(mainJs, /connect-src 'none'/);
  assert.match(html, /connect-src 'none'/);
});

test('all IPC handlers check the sender', () => {
  const handlerCount = (mainJs.match(/ipcMain\.handle\(/g) || []).length;
  const senderChecks = (mainJs.match(/^\s+requireTrustedSender\(event\);/gm) || []).length;
  assert.ok(handlerCount >= 7);
  assert.equal(senderChecks, handlerCount);
});

test('renderer and preload contain no network APIs; only the main Ollama client uses HTTP', () => {
  const rendererFiles = [
    appJs,
    read('src/renderer/controller.js'),
    read('src/renderer/speech.js'),
    preloadJs
  ];
  for (const source of rendererFiles) {
    assert.equal(/\bfetch\s*\(/.test(source), false);
    assert.equal(/XMLHttpRequest/.test(source), false);
    assert.equal(/WebSocket/.test(source), false);
    assert.equal(/EventSource/.test(source), false);
    assert.equal(/sendBeacon/.test(source), false);
    assert.equal(/\bnet\.request\b/.test(source), false);
    assert.equal(/\bhttps?\.request\b/.test(source), false);
  }
  const ollamaJs = read('src/main/ollama-client.js');
  assert.match(ollamaJs, /hostname:\s*OLLAMA_HOST/);
  assert.match(ollamaJs, /const OLLAMA_HOST = '127\.0\.0\.1'/);
  assert.match(ollamaJs, /const OLLAMA_PORT = 11434/);
  assert.match(ollamaJs, /ALLOWED_PATHS/);
});

test('the display name is Saybridge, the package is saybridge, and the publisher is The HensStuff Co', () => {
  const brand = require('../src/brand');
  assert.equal(brand.publisher, 'The HensStuff Co');
  assert.equal(brand.contact, 'devrequest@thekacklinghens.com');
  assert.equal(brand.appName, 'Saybridge');
  assert.equal(packageJson.name, 'saybridge');
  assert.match(mainJs, /app\.setAppUserModelId\('HensStuffCo\.Saybridge'\)/);
  assert.match(html, /<title>Saybridge<\/title>/);
  assert.match(html, /<h1 id="app-name">Saybridge<\/h1>/);
  assert.equal(read('src/preload/preload.js').includes("exposeInMainWorld('saybridge'"), true);
  assert.match(read('src/renderer/app.js'), /window\.saybridge/);
  assert.match(read('README.md'), /^# Saybridge\n/);
  assert.match(read('README.md'), /%APPDATA%\\Saybridge\\settings\.json/);
  assert.match(appJs, /document\.title = appInfo\.appName/);
  assert.match(appJs, /elements\.appName\.textContent = appInfo\.appName/);
  assert.match(appJs, /parts\.join\(' · '\)/);
});

test('startup warm-up may take 60 seconds, but sentence requests still have 15 seconds', () => {
  const clientJs = read('src/main/ollama-client.js');
  assert.match(clientJs, /const DEFAULT_TIMEOUT_MS = 15000/);
  assert.match(clientJs, /const WARMUP_TIMEOUT_MS = 60000/);
  assert.match(mainJs, /timeoutMs:\s*WARMUP_TIMEOUT_MS/);
  assert.match(mainJs, /timeoutMs:\s*DEFAULT_TIMEOUT_MS/);
});

test('the model is unloaded on app close', () => {
  assert.match(mainJs, /on\('before-quit'/);
  assert.match(mainJs, /ollamaClient[\s\S]{0,80}\.unload\(/);
});

test('Make sentences keeps startup loading alive, Loading has a fallback, and immediate reopen is not blocked', () => {
  const suggestStart = mainJs.indexOf("ipcMain.handle('ai:suggest'");
  const cancelStart = mainJs.indexOf("ipcMain.handle('ai:cancel'", suggestStart);
  assert.ok(suggestStart >= 0 && cancelStart > suggestStart);
  const suggestBlock = mainJs.slice(suggestStart, cancelStart);
  assert.equal(suggestBlock.includes('cancelWarmup('), false);
  assert.match(suggestBlock, /catch \(_error\)[\s\S]*setAiStatus\(failure\.state, failure\.message\)/);
  assert.match(mainJs, /result\.reason === 'cancelled'[\s\S]*?setAiStatus\('unavailable'/);

  const quitStart = mainJs.indexOf("app.on('before-quit'");
  assert.ok(quitStart >= 0);
  const quitBlock = mainJs.slice(quitStart);
  const releaseAt = quitBlock.indexOf('releaseSingleInstanceLock()');
  const unloadAt = quitBlock.indexOf('.unload(');
  assert.ok(releaseAt >= 0 && unloadAt > releaseAt, 'release the lock before waiting to unload');
});

test('quick controls and speech stay outside the scrolling middle area', () => {
  const layoutStart = html.indexOf('<main class="layout">');
  const layoutEnd = html.indexOf('</main>', layoutStart);
  assert.ok(layoutStart >= 0 && layoutEnd > layoutStart);
  const layout = html.slice(layoutStart, layoutEnd);

  const quickStart = layout.indexOf('class="panel quick-panel"');
  const workspaceStart = layout.indexOf('<div class="workspace">');
  const speechStart = layout.indexOf('<section class="speech-panel"');
  assert.ok(quickStart >= 0 && workspaceStart > quickStart);
  assert.ok(speechStart > workspaceStart);

  const workspaceSegment = layout.slice(workspaceStart, speechStart);
  const openDivs = (workspaceSegment.match(/<div\b/g) || []).length;
  const closeDivs = (workspaceSegment.match(/<\/div>/g) || []).length;
  assert.equal(openDivs, closeDivs, 'workspace must close before the speech panel');

  const speechSegment = layout.slice(speechStart);
  assert.match(speechSegment, /id="stop"/);
  assert.match(speechSegment, /id="again"/);
  assert.match(speechSegment, /id="spoken-sentence"/);
});

test('layout CSS locks the outer window and scrolls only the workspace', () => {
  assert.match(css, /body\s*\{[^}]*overflow:\s*hidden;/s);
  assert.match(css, /\.app\s*\{[^}]*height:\s*100vh;/s);
  assert.match(css, /\.layout\s*\{[^}]*grid-template-rows:\s*auto minmax\(0,\s*1fr\) auto;/s);
  assert.match(css, /\.workspace\s*\{[^}]*overflow-y:\s*auto;/s);
  assert.match(css, /\.workspace\s*\{[^}]*overflow-x:\s*hidden;/s);
  assert.match(css, /\.word-grid\s*\{[^}]*repeat\(auto-fit,\s*minmax\(104px,\s*1fr\)\)/s);
  assert.match(css, /\.spoken\s*\{[^}]*font-size:\s*clamp\(40px,\s*calc\(var\(--base\) \* 2\.08\),\s*56px\)/s);
  assert.match(css, /html\[data-text-size="32"\] \.word-grid/);
});

test('choice buttons size from a 12-word sample, stay fixed without AI scrolling, and allow only exact words and the spoken sentence to scroll', () => {
  assert.match(css, /--choice-height:\s*132px/);
  assert.match(css, /--speech-height:\s*calc\(var\(--base\) \* 6\)/);
  assert.match(css, /\.choice-list\s*\{[^}]*grid-template-rows:\s*repeat\(4,\s*var\(--choice-height\)\)/s);
  assert.match(css, /\.choice-text\s*\{[^}]*overflow:\s*visible/s);
  assert.match(css, /\.choice-probe\s*\{[^}]*position:\s*fixed/s);
  assert.match(css, /\.choice\.is-scrollable\s*\{[^}]*overflow-y:\s*auto/s);
  assert.match(css, /\.choice\.is-scrollable \.choice-text/s);
  assert.match(css, /\.speech-panel\s*\{[^}]*height:\s*var\(--speech-height\)/s);
  assert.match(css, /\.speech-panel\s*\{[^}]*overflow:\s*hidden/s);
  assert.match(css, /\.spoken\s*\{[^}]*overflow:\s*hidden/s);
  assert.match(css, /\.spoken\.is-scrollable\s*\{[^}]*overflow-y:\s*auto/s);
  assert.equal(/\.speech-panel\.is-scrollable/.test(css), false);
  assert.match(appJs, /CHOICE_SAMPLE_TEXT = 'Could you please help me get to the bathroom before my medicine\?'/);
  assert.match(appJs, /updateChoiceHeight\(\)/);
  assert.match(appJs, /fitChoiceText\(parts\.button, parts\.text, 28, index === 0\)/);
  assert.match(appJs, /fitSpokenSentence\(\)/);
  assert.match(appJs, /element\.classList\.add\('is-scrollable'\)/);
  assert.equal(/panel\.classList\.add\('is-scrollable'\)/.test(appJs), false);
  assert.match(html, /class="long-heading"/);
  assert.match(html, /class="short-heading"/);
  assert.match(css, /@media \(max-height: 780px\)[\s\S]*?\.layout \.hint\s*\{[^}]*display:\s*none/s);
  assert.match(css, /@media \(max-height: 780px\)[\s\S]*?\.short-heading\s*\{[^}]*display:\s*inline/s);
});

test('an AI sentence that still does not fit at 28 px becomes No suggestion and is disabled, then is rechecked', () => {
  assert.match(appJs, /index > 0 && choice\.state === 'ready' && !fits/);
  assert.match(appJs, /parts\.text\.textContent = 'No suggestion\.'/);
  assert.match(appJs, /parts\.button\.dataset\.state = 'empty'/);
  assert.match(appJs, /parts\.button\.disabled = true/);
  assert.match(appJs, /parts\.button\.dataset\.suppressed = 'true'/);
  assert.match(appJs, /button\.dataset\.suppressed === 'true'\) return/);
  assert.match(appJs, /currentState\.choices\.forEach\(function \(choice, index\)/);
  assert.match(appJs, /setChoiceAppearance\(parts, choice\)/);
  assert.match(appJs, /window\.addEventListener\('resize', fitAllText\)/);
  assert.match(appJs, /document\.documentElement\.dataset\.textSize = String\(settings\.textSize\)/);
});

test('full headings stay accessible and small-window Settings stays at least 64 px', () => {
  assert.match(html, /id="quick-heading" aria-label="Quick speak"/);
  assert.match(html, /id="composer-heading" aria-label="Your words"/);
  assert.match(html, /id="choices-heading" aria-label="Choose a sentence"/);
  assert.match(html, /id="speech-heading" aria-label="Speaking"/);
  assert.match(css, /@media \(max-height: 780px\)[\s\S]*?\.topbar \.btn\s*\{[^}]*min-height:\s*64px/s);
  assert.equal(/\.topbar \.btn\s*\{[^}]*min-height:\s*56px/s.test(css), false);
});

test('the four fixed choice positions and the 24 word buttons are present', () => {
  const constants = require('../src/shared/constants');
  assert.equal(constants.WORD_BUTTONS.length, 24);
  assert.deepEqual(constants.WORD_BUTTONS.slice(0, 16), [
    'I', 'you', 'want', 'need', 'not', 'water',
    'food', 'bathroom', 'tired', 'cold', 'hot', 'home',
    'family', 'doctor', 'please', 'thank you'
  ]);
  assert.deepEqual(
    constants.QUICK_BUTTONS.map((item) => [item.label, item.sentence]),
    [
      ['Yes', 'Yes.'],
      ['No', 'No.'],
      ['Help', 'I need help, please.'],
      ['Pain', 'I am in pain.'],
      ['Wait', 'Please give me a moment.']
    ]
  );
  assert.match(appJs, /for \(let index = 0; index < 4; index \+= 1\)/);
});
