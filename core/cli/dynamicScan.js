'use strict';
// Compatibility entry point; the implementation is TypeScript in core/security/typed.
const fs = require('fs');
const path = require('path');
const { createDynamicScanCli, ZAP_API_KEY_ENV } = require('../generated/security/typed/dynamicScanCli');
const { scanDynamic } = require('../security/dynamicScanner');

const cli = createDynamicScanCli({
  scanDynamic,
  readFile: (file) => fs.readFileSync(file, 'utf8'),
  writeFile: (file, content) => { fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true }); fs.writeFileSync(file, content, 'utf8'); },
  zapApiKey: () => process.env[ZAP_API_KEY_ENV] || undefined,
  stdout: (line) => process.stdout.write(`${line}\n`),
  stderr: (line) => process.stderr.write(`${line}\n`),
  now: () => new Date(),
});
cli.run(process.argv.slice(2)).then((code) => { process.exitCode = code; });
