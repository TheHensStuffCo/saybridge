'use strict';

const packageJson = require('../package.json');
const build = JSON.parse(JSON.stringify(packageJson.build));

build.directories = Object.assign({}, build.directories, { output: 'dist-signed' });
build.forceCodeSigning = true;
build.win = Object.assign({}, build.win, {
  signtoolOptions: {
    certificateSha1: 'C41748A01A674AD3DF72CE25CCB7E6B34FCED1C9',
    rfc3161TimeStampServer: 'http://time.certum.pl',
    signingHashAlgorithms: ['sha256']
  }
});

module.exports = build;
