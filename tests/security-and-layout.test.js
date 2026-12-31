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

test('startup warm-up may take 180 seconds, but sentence requests still have 30 seconds', () => {
  const clientJs = read('src/main/ollama-client.js');
  assert.match(clientJs, /const DEFAULT_TIMEOUT_MS = 30000/);
  assert.match(clientJs, /const WARMUP_TIMEOUT_MS = 180000/);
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
  assert.match(css, /\.word-grid\s*\{[^}]*repeat\(auto-fit,\s*minmax\(max\(104px,\s*calc\(\(100% - 40px\) \/ 6\)\),\s*1fr\)\)/s);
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

test('AI setup UI, fixed setup model, fixed browser address, and local-only pull security are in place', () => {
  const setupJs = read('src/main/ai-setup.js');
  const ollamaJs = read('src/main/ollama-client.js');
  assert.match(setupJs, /const OLLAMA_DOWNLOAD_URL = 'https:\/\/ollama\.com\/download\/windows'/);
  assert.match(setupJs, /const \{ SETUP_MODEL, WARMUP_TIMEOUT_MS \} = require\('\.\/ollama-client'\)/);
  assert.match(ollamaJs, /const SETUP_MODEL = 'qwen3:4b'/);
  assert.match(mainJs, /shell\.openExternal\(OLLAMA_DOWNLOAD_URL\)/);
  assert.equal((mainJs.match(/openExternal\(/g) || []).length, 1);
  assert.match(mainJs, /ipcMain\.handle\('ai:setup-open-download', async \(event\)/);
  assert.match(preloadJs, /openOllamaDownloadPage: \(\) => ipcRenderer\.invoke\('ai:setup-open-download'\)/);
  assert.match(mainJs, /ipcMain\.handle\('ai:setup-download', \(event\)/);
  assert.match(preloadJs, /startAiDownload: \(\) => ipcRenderer\.invoke\('ai:setup-download'\)/);
  assert.match(ollamaJs, /JSON\.stringify\(\{ model: SETUP_MODEL, stream: true \}\)/);
  assert.equal(/insecure/.test(ollamaJs), false);
  assert.equal(/insecure/.test(setupJs), false);
  assert.match(mainJs, /Downloading AI model\.\.\. ' \+ \(state\.percent \|\| 0\) \+ '%'/);
  assert.match(mainJs, /if \(setupService\) setupService\.dispose\(\)/);

  assert.match(html, /id="setup-open" class="btn setup-btn" type="button"[^>]*>Set up AI<\/button>/);
  assert.match(html, /id="settings-setup-open" class="btn" type="button"[^>]*>Set up AI<\/button>/);
  assert.match(html, /Step 1: Install Ollama/);
  assert.match(html, /Ollama is a free program that runs the AI on this PC\./);
  assert.match(html, /id="setup-open-download"[^>]*>Open the Ollama download page<\/button>/);
  assert.match(html, /id="setup-check"[^>]*>Check again<\/button>/);
  assert.match(html, /Step 2: Download the AI model/);
  assert.match(html, /The AI model is about 2\.5 GB\. It needs the internet once and may take a while\./);
  assert.match(html, /id="setup-download"[^>]*>Download<\/button>/);
  assert.match(html, /id="setup-cancel"[^>]*>Cancel<\/button>/);
  assert.match(html, /AI is ready\./);
  assert.match(html, /id="setup-ready-close"[^>]*>Close<\/button>/);
  assert.match(html, /You can close this and keep using Saybridge\. My exact words and the quick buttons work without AI\./);
  assert.match(html, /id="setup-try-again"[^>]*>Try again<\/button>/);

  const headerEnd = html.indexOf('</header>');
  const setupOpenAt = html.indexOf('id="setup-open"');
  const mainStart = html.indexOf('<main class="layout">');
  assert.ok(setupOpenAt > 0 && setupOpenAt < headerEnd && headerEnd < mainStart);
  assert.match(appJs, /window\.setInterval\(function \(\) \{ runSetupCheck\(false\); \}, 5000\)/);
  assert.match(appJs, /'Downloading: ' \+ percent \+ '%'/);
  assert.match(appJs, /checkAiSetup\(\{ automatic: !showChecking \}\)/);
  assert.match(mainJs, /setupService\.check\(\{ automatic: Boolean\(options && options\.automatic\) \}\)/);
  assert.match(
    css,
    /\.setup-dialog \.btn:disabled\s*\{[^}]*border-color:\s*var\(--border\);[^}]*border-style:\s*dashed;[^}]*background:\s*var\(--disabled-bg\);[^}]*color:\s*var\(--disabled-text\);/s
  );
});

test('the four fixed choice positions, core words, and eight word sets are present', () => {
  const constants = require('../src/shared/constants');
  assert.deepEqual([...constants.CORE_WORDS], [
    'I', 'you', 'want', 'need', 'not', 'please',
    'yes', 'no', 'more', 'help', 'now', 'later'
  ]);
  assert.deepEqual(constants.WORD_SETS.map((set) => set.label), [
    'Everyday', 'Breakfast', 'Lunch', 'Dinner', 'Hygiene', 'Living room', 'Office', 'Medical'
  ]);
  constants.WORD_SETS.forEach((set) => {
    assert.equal(set.words.length, 12, set.label);
    assert.equal(new Set([...constants.CORE_WORDS, ...set.words]).size, 24, set.label);
  });
  // The Everyday set plus the core words keeps every word button from 0.2.2.
  assert.deepEqual([...constants.CORE_WORDS, ...constants.WORD_SETS[0].words].sort(), [
    'I', 'you', 'want', 'need', 'not', 'water', 'food', 'bathroom', 'tired', 'cold', 'hot', 'home',
    'family', 'doctor', 'please', 'thank you', 'help', 'pain', 'yes', 'no', 'more', 'now', 'later', 'medicine'
  ].sort());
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

test('word set tabs sit in the scrolling area and never change the text or speak', () => {
  assert.match(html, /<div class="workspace">\s*<div id="word-tabs" class="word-tabs" role="group" aria-label="Word sets"><\/div>/);
  const start = appJs.indexOf('function showWordSet(id)');
  const end = appJs.indexOf('function buildStaticControls()');
  assert.ok(start >= 0 && end > start);
  const block = appJs.slice(start, end);
  assert.match(block, /setAttribute\('aria-pressed'/);
  assert.equal(/controller|speech|wordsInput|saveSettings/.test(block), false);
  assert.match(css, /\.btn\.word-tab\s*\{[^}]*min-height:\s*64px/s);
  assert.match(css, /\.composer-actions\s*\{[^}]*position:\s*sticky/s);
});
