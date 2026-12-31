'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');

function read(relativePath) {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
}

const THUMBPRINT = 'C41748A01A674AD3DF72CE25CCB7E6B34FCED1C9';
const packageJson = JSON.parse(read('package.json'));
const signed = require('../scripts/electron-builder.signed');
const { ENGINE_FILES, RUNTIME_FILES } = require('../scripts/get-engine');
const signScript = read('scripts/sign-release.ps1');

test('the signed build changes only output, forceCodeSigning, and what is signed', () => {
  const base = packageJson.build;
  assert.notEqual(signed, base);
  assert.notEqual(signed.directories, base.directories);
  assert.notEqual(signed.win, base.win);
  assert.deepEqual(signed.directories, Object.assign({}, base.directories, { output: 'dist-signed' }));
  assert.equal(signed.forceCodeSigning, true);
  assert.deepEqual(signed.win, Object.assign({}, base.win, {
    signExts: ENGINE_FILES.filter((name) => name.endsWith('.dll')).map((name) => '\\engine\\' + name),
    signtoolOptions: {
      certificateSha1: THUMBPRINT,
      rfc3161TimeStampServer: 'http://time.certum.pl',
      signingHashAlgorithms: ['sha256']
    }
  }));
  for (const name of RUNTIME_FILES) {
    assert.equal(signed.win.signExts.some((ending) => ('C:\\x\\engine\\' + name).endsWith(ending)), false);
  }
  assert.deepEqual(signed.nsis, base.nsis);
  assert.equal(signed.artifactName, base.artifactName);
  assert.equal(signed.appId, base.appId);
  assert.equal(base.directories.output, 'dist');
  assert.equal(base.forceCodeSigning, undefined);
  assert.equal(base.win.signtoolOptions, undefined);
});

test('package.json keeps the default build unsigned and dist-signed is ignored', () => {
  const raw = read('package.json');
  assert.equal(packageJson.build.forceCodeSigning, undefined);
  assert.equal(packageJson.build.win.signtoolOptions, undefined);
  assert.equal(/certificateSha1|rfc3161TimeStampServer|signingHashAlgorithms|forceCodeSigning|signtoolOptions/.test(raw), false);
  assert.match(read('.gitignore'), /^dist-signed\/$/m);
});

test('sign-release.ps1 contains every required stop check and signing step', () => {
  const required = [
    'if ($MustBeClosed -and (Get-Process -Name "$MustBeClosed*"',
    'git status --porcelain',
    "Join-Path $RepoRoot 'node_modules'",
    'C:\\Program Files (x86)\\Windows Kits\\10\\bin',
    "$_.Directory.Name -eq 'x64'",
    'signtool.exe',
    'Cert:\\CurrentUser\\My',
    '$cert.HasPrivateKey',
    '$cert.NotAfter -lt (Get-Date)',
    'Connect SimplySign Desktop',
    'if ($CheckOnly)',
    "Write-Output 'Ready to sign'",
    'npm.cmd test',
    '$LASTEXITCODE -ne 0',
    'git rev-parse HEAD',
    'get-engine.js',
    "O=Microsoft Corporation",
    'win-unpacked\\resources\\engine',
    "if ($answer -cne 'SIGN')",
    'dist-signed',
    'Remove-Item -LiteralPath $signedOutput -Recurse -Force',
    '$env:SIGNTOOL_PATH = $signtool.FullName',
    'node_modules\\.bin\\electron-builder.cmd',
    '--win --publish never --config scripts/electron-builder.signed.js',
    'verify /pa /all',
    'Get-AuthenticodeSignature',
    "$signature.Status -ne 'Valid'",
    '$signature.SignerCertificate.Thumbprint -ne $Thumbprint',
    '$signature.TimeStamperCertificate',
    'SHA256SUMS.txt',
    'UTF8Encoding($false)',
    'Now disconnect SimplySign Desktop.'
  ];
  for (const fragment of required) {
    assert.ok(signScript.includes(fragment), `missing from sign-release.ps1: ${fragment}`);
  }
});

test('sign-release.ps1 parses without errors in Windows PowerShell', () => {
  const scriptPath = path.join(ROOT, 'scripts', 'sign-release.ps1').replace(/'/g, "''");
  const command = "$tokens = $null; $errors = $null; [System.Management.Automation.Language.Parser]::ParseFile('" + scriptPath + "', [ref]$tokens, [ref]$errors) | Out-Null; if ($errors.Count -gt 0) { $errors | ForEach-Object { Write-Output $_.Message }; exit 1 }";
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
    encoding: 'utf8',
    timeout: 30000
  });
  assert.equal(result.error, undefined, result.error && result.error.message);
  assert.equal(result.status, 0, (result.stderr || result.stdout || '').trim());
});
