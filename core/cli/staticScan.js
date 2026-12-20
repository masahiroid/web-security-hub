'use strict';
// Compatibility entry point; the implementation is TypeScript in core/security/typed.
const fs = require('fs');
const path = require('path');
const { createStaticScanCli } = require('../generated/security/typed/staticScanCli');
const { scanStatic } = require('../security/staticScanner');
const { createRunId, renderSarif, renderMarkdown, renderHtml } = require('../security/staticReport');

const cli = createStaticScanCli({
  scanStatic,
  renderSarif,
  renderMarkdown,
  renderHtml,
  createRunId,
  writeFile: (file, content) => { fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true }); fs.writeFileSync(file, content, 'utf8'); },
  stdout: (line) => process.stdout.write(`${line}\n`),
  stderr: (line) => process.stderr.write(`${line}\n`),
  now: () => new Date(),
});
process.exitCode = cli.run(process.argv.slice(2));
