'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

function read(relativePath) {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
}

const packageJson = JSON.parse(read('package.json'));
const mainJs = read('src/main/main.js');
const appJs = read('src/renderer/app.js');
const readme = read('README.md');

test('package metadata and the pinned builder are exact for the 0.4.0 trial', () => {
  assert.equal(packageJson.name, 'saybridge');
  assert.equal(packageJson.version, '0.4.0');
  assert.equal(
    packageJson.description,
    'Assistive speech app that turns a few words into a spoken sentence.'
  );
  assert.deepEqual(packageJson.author, {
    name: 'The HensStuff Co',
    email: 'devrequest@thekacklinghens.com'
  });
  assert.equal(packageJson.private, true);
  assert.equal(packageJson.license, 'AGPL-3.0-only');
  assert.equal(packageJson.devDependencies.electron, '45.8.2');
  assert.equal(packageJson.devDependencies['electron-builder'], '26.18.0');
  assert.equal(packageJson.dependencies, undefined);
  assert.equal(packageJson.scripts['dist:win'], 'node scripts/get-engine.js && electron-builder --win --publish never');
});

test('the About line reads Trial version from package.json through the main process', () => {
  assert.match(mainJs, /const packageInfo = require\('\.\.\/\.\.\/package\.json'\)/);
  assert.match(mainJs, /version:\s*packageInfo\.version/);
  assert.match(appJs, /appInfo\.version \? 'Trial version ' \+ appInfo\.version : null/);
  assert.match(readme, /Trial version 0\.4\.0/);
});

test('the default Windows build is an unsigned per-user x64 NSIS install with shortcuts and no publishing', () => {
  const build = packageJson.build;
  assert.equal(build.appId, 'HensStuffCo.Saybridge');
  assert.equal(build.productName, 'Saybridge');
  assert.equal(build.artifactName, 'Saybridge-Setup-${version}.${ext}');
  assert.equal(build.asar, true);
  assert.equal(build.directories.output, 'dist');
  assert.equal(build.win.icon, 'build/icon.ico');
  assert.deepEqual(build.win.target, [{ target: 'nsis', arch: ['x64'] }]);
  assert.equal(build.nsis.oneClick, true);
  assert.equal(build.nsis.runAfterFinish, true);
  assert.equal(build.nsis.allowToChangeInstallationDirectory, undefined);
  assert.equal(build.nsis.perMachine, false);
  assert.equal(build.nsis.allowElevation, false);
  assert.equal(build.nsis.createDesktopShortcut, true);
  assert.equal(build.nsis.createStartMenuShortcut, true);
  assert.equal(build.nsis.shortcutName, 'Saybridge');
  assert.equal(build.nsis.uninstallDisplayName, 'Saybridge 0.4.0');
  assert.equal(build.nsis.include, 'build/installer.nsh');
  assert.equal(build.nsis.deleteAppDataOnUninstall, false);
  assert.deepEqual(build.publish, []);
  assert.match(mainJs, /app\.setAppUserModelId\('HensStuffCo\.Saybridge'\)/);
  assert.equal(/autoUpdater/.test(mainJs), false);
  assert.equal(/electron-updater|sentry|telemetry/i.test(read('package.json')), false);
});

test('packaging includes only src, data, package.json, LICENSE and the word-list license in app.asar', () => {
  const files = packageJson.build.files;
  assert.ok(files.includes('src/**/*'));
  assert.ok(files.includes('data/**/*'));
  assert.ok(files.includes('package.json'));
  assert.ok(files.includes('LICENSE'));
  assert.ok(files.includes('data/english-words-LICENSE.txt'));
  for (const entry of files) {
    assert.match(entry, /^(src\/|data\/|package\.json$|LICENSE$)/);
  }
  assert.equal(files.some((entry) => /tests|scripts|README|build|screenshots/i.test(entry)), false);
  assert.match(read('.gitignore'), /^dist\/$/m);
  assert.match(readme, /app\.asar/);
  assert.match(readme, /Settings stay in `%APPDATA%\\Saybridge`/);
  assert.match(readme, /Uninstalling Saybridge also removes the downloaded AI model/);
});

test('the full AGPL-3.0-only license and public repository documents are present', () => {
  const license = read('LICENSE');
  assert.match(license, /GNU AFFERO GENERAL PUBLIC LICENSE/);
  assert.match(license, /Version 3, 19 November 2007/);
  assert.match(license, /<https:\/\/www\.gnu\.org\/licenses\/>\.\s*$/);
  assert.ok(license.length > 30000);
  assert.match(readme, /Not a medical device\. Do not rely on it to call for help in an emergency\./);
  assert.match(readme, /The Windows download is on the \[GitHub Releases page\]\(https:\/\/github\.com\/TheHensStuffCo\/saybridge\/releases\)\./);
  assert.match(readme, /The app and installer are code-signed with a Certum open source certificate\./);
  assert.match(readme, /Windows may still show a warning at first, because the app is new\./);
  assert.match(readme, /The publisher shown there starts with "Open Source Developer"\./);
  assert.match(readme, /`SHA256SUMS\.txt` is on the release page to check the download\./);
  assert.match(readme, /`npm run dist:win` makes an unsigned build/);
  assert.equal(readme.includes('not signed yet'), false);
  assert.equal(readme.includes('not code-signed'), false);
  assert.equal(readme.includes('unknown-publisher'), false);
  assert.equal(readme.includes('GitHub build record'), false);
  assert.equal(readme.includes('This version is local-only and is not published.'), false);
  assert.match(read('CHANGELOG.md'), /^# Changelog\r?\n\r?\n## 0\.4\.0\r?\n/);
  assert.match(read('SECURITY.md'), /Report a vulnerability/);
  assert.match(read('CHANGELOG.md'), /GitHub Releases page/);
  assert.match(read('CHANGELOG.md'), /Certum open source certificate/);
  assert.match(read('CHANGELOG.md'), /SHA256SUMS\.txt/);
  const releaseNotes = read('docs/release-notes/v0.4.0.md');
  assert.match(releaseNotes, /trial version/i);
  assert.match(releaseNotes, /GitHub Releases page/);
  assert.match(releaseNotes, /Certum open source certificate/);
  assert.match(releaseNotes, /SHA256SUMS\.txt/);
  assert.equal(fs.existsSync(path.join(ROOT, 'docs', 'release-notes', 'v0.2.2.md')), true);
  assert.equal(fs.existsSync(path.join(ROOT, 'docs', 'release-notes', 'v0.2.1.md')), false);
  assert.match(readme, /Saybridge-Setup-0\.4\.0\.exe/);
});

test('the original speech-bubble bridge icon exists at Windows icon sizes including 16 px', () => {
  const ico = fs.readFileSync(path.join(ROOT, 'build', 'icon.ico'));
  assert.equal(ico.readUInt16LE(0), 0);
  assert.equal(ico.readUInt16LE(2), 1);
  const count = ico.readUInt16LE(4);
  assert.ok(count >= 4);
  const sizes = [];
  for (let index = 0; index < count; index += 1) {
    const entry = 6 + index * 16;
    const width = ico[entry] === 0 ? 256 : ico[entry];
    const height = ico[entry + 1] === 0 ? 256 : ico[entry + 1];
    assert.equal(width, height);
    sizes.push(width);
  }
  for (const size of [16, 32, 48, 256]) {
    assert.ok(sizes.includes(size), `missing ${size}px icon`);
  }
  const png = fs.readFileSync(path.join(ROOT, 'build', 'icon.png'));
  assert.equal(png.readUInt32BE(16), 256);
  assert.equal(png.readUInt32BE(20), 256);
});

test('the test script is exactly node --test', () => {
  assert.equal(packageJson.scripts.test, 'node --test');
});

test('.gitattributes contains the eol=lf line', () => {
  assert.match(read('.gitattributes'), /^\* text=auto eol=lf$/m);
});

test('the NSIS script removes the updater copy, and the AI model only in a real uninstall', () => {
  const nsh = read('build/installer.nsh');
  const updater = [
    'Delete "$LOCALAPPDATA\\saybridge-updater\\installer.exe"',
    'RMDir "$LOCALAPPDATA\\saybridge-updater"'
  ];
  const body = (macro) => {
    const start = nsh.indexOf('!macro ' + macro + '\n');
    assert.ok(start >= 0, `missing ${macro}`);
    return nsh.slice(start, nsh.indexOf('!macroend', start))
      .split('\n').map((line) => line.trim()).filter((line) => line && !line.startsWith(';')).slice(1);
  };
  const { MODEL } = require('../src/main/model-file');
  const models = '$LOCALAPPDATA\\Saybridge\\models';
  assert.deepEqual(body('customInstall'), updater);
  assert.deepEqual(body('customUnInstall'), [
    ...updater,
    '${GetParameters} $R0',
    'ClearErrors',
    '${GetOptions} $R0 "/KEEP_APP_DATA" $R1',
    '${If} ${Errors}',
    `Delete "${models}\\${MODEL.fileName}"`,
    `Delete "${models}\\${MODEL.fileName}.part"`,
    `RMDir "${models}"`,
    'RMDir "$LOCALAPPDATA\\Saybridge"',
    '${EndIf}'
  ]);
  assert.equal(nsh.includes('/r'), false);
});

test('the AI engine is a fixed, checked download that goes beside the app with its licenses', () => {
  const { ENGINE_FILES, RUNTIME_FILES, SOURCES } = require('../scripts/get-engine');
  assert.deepEqual(packageJson.build.extraResources, [{ from: 'vendor/engine', to: 'engine' }]);
  assert.match(read('.gitignore'), /^vendor\/$/m);
  assert.deepEqual(SOURCES.flatMap((source) => source.take), [...ENGINE_FILES, ...RUNTIME_FILES]);
  for (const source of SOURCES) {
    assert.match(source.url, /^https:\/\/(github\.com\/ggml-org\/llama\.cpp|files\.pythonhosted\.org)\//);
    assert.match(source.sha256, /^[0-9a-f]{64}$/);
  }
  for (const name of ['llama.cpp', 'LLVM-OpenMP', 'cpp-httplib', 'jsonhpp', 'shaderc']) {
    assert.ok(read('third-party/LICENSE-' + name + '.txt').length > 500, name);
  }
});
