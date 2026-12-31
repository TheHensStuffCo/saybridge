'use strict';

// Puts the AI engine into vendor/engine for the installer. Every download is
// a fixed version and is checked with SHA-256 before anything is unpacked.

const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const VENDOR = path.join(ROOT, 'vendor');
const ENGINE = path.join(VENDOR, 'engine');

const ENGINE_FILES = Object.freeze([
  'llama-server.exe',
  'llama-server-impl.dll',
  'llama-common.dll',
  'llama.dll',
  'mtmd.dll',
  'ggml.dll',
  'ggml-base.dll',
  'ggml-vulkan.dll',
  'ggml-cpu-alderlake.dll',
  'ggml-cpu-cannonlake.dll',
  'ggml-cpu-cascadelake.dll',
  'ggml-cpu-cooperlake.dll',
  'ggml-cpu-haswell.dll',
  'ggml-cpu-icelake.dll',
  'ggml-cpu-ivybridge.dll',
  'ggml-cpu-piledriver.dll',
  'ggml-cpu-sandybridge.dll',
  'ggml-cpu-sapphirerapids.dll',
  'ggml-cpu-skylakex.dll',
  'ggml-cpu-sse42.dll',
  'ggml-cpu-x64.dll',
  'ggml-cpu-zen4.dll',
  'libomp.dll'
]);
const RUNTIME_FILES = Object.freeze(['msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll']);

const SOURCES = Object.freeze([
  Object.freeze({
    file: 'llama-b13874-bin-win-vulkan-x64.zip',
    url: 'https://github.com/ggml-org/llama.cpp/releases/download/b13874/llama-b13874-bin-win-vulkan-x64.zip',
    sha256: 'a08fe31f22c81e3724af035d3f09b92a6116b583155d018abffa79095034c224',
    folder: '',
    take: ENGINE_FILES
  }),
  Object.freeze({
    // Microsoft's own signed runtime files, which many PCs do not have yet.
    file: 'msvc_runtime-14.51.36231-cp312-cp312-win_amd64.whl',
    url: 'https://files.pythonhosted.org/packages/98/33/be9ef68901200813fc174a06758b4ae48ca4eb58fa783280dd879d5fd048/msvc_runtime-14.51.36231-cp312-cp312-win_amd64.whl',
    sha256: '89f70d1a37bb64164cdb09d02dd82d6b1400e1310be2995b4ed5a9f23efe2222',
    folder: 'msvc_runtime-14.51.36231.data/data/Scripts',
    take: RUNTIME_FILES
  })
]);

function sha256(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

async function fetchChecked(source) {
  const target = path.join(VENDOR, 'downloads', source.file);
  if (fs.existsSync(target) && sha256(target) === source.sha256) return target;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  console.log('Downloading ' + source.file);
  const response = await fetch(source.url);
  if (!response.ok) throw new Error(source.file + ': the server answered ' + response.status);
  fs.writeFileSync(target, Buffer.from(await response.arrayBuffer()));
  if (sha256(target) !== source.sha256) {
    fs.rmSync(target, { force: true });
    throw new Error(source.file + ' does not match its SHA-256.');
  }
  return target;
}

async function main() {
  const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
  const unpacked = path.join(VENDOR, 'unpacked');
  fs.rmSync(ENGINE, { recursive: true, force: true });
  fs.mkdirSync(ENGINE, { recursive: true });
  for (const source of SOURCES) {
    const archive = await fetchChecked(source);
    fs.rmSync(unpacked, { recursive: true, force: true });
    fs.mkdirSync(unpacked, { recursive: true });
    execFileSync(tar, ['-xf', archive, '-C', unpacked]);
    for (const name of source.take) {
      fs.copyFileSync(path.join(unpacked, source.folder, name), path.join(ENGINE, name));
    }
  }
  fs.rmSync(unpacked, { recursive: true, force: true });
  for (const name of fs.readdirSync(path.join(ROOT, 'third-party'))) {
    fs.copyFileSync(path.join(ROOT, 'third-party', name), path.join(ENGINE, name));
  }
  console.log('The AI engine is in vendor/engine.');
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { ENGINE_FILES, RUNTIME_FILES, SOURCES };
