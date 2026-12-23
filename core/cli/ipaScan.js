'use strict';
// Compatibility entry point; the implementation is TypeScript in core/mobile/typed.
const fs = require('fs');
const path = require('path');
const { createIpaScanCli } = require('../generated/mobile/typed/ipaScanCli');

const cli = createIpaScanCli({
  fileSize: (file) => fs.statSync(file).size,
  readFile: (file) => fs.readFileSync(file),
  baseName: (file) => path.basename(file),
  writeFile: (file, content) => { fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true }); fs.writeFileSync(file, content, 'utf8'); },
  stdout: (line) => process.stdout.write(`${line}\n`),
  stderr: (line) => process.stderr.write(`${line}\n`),
  now: () => new Date(),
});
process.exitCode = cli.run(process.argv.slice(2));
