'use strict';
// Compatibility entry point; the implementation is TypeScript in core/security/typed.
const { createStaticScanner } = require('../generated/security/typed/staticScanner');
const { createStaticFileAnalysis } = require('../verifier/generated/adapters/staticFileAnalysis');
const { staticMatches } = require('../verifier/generated/domain/staticRules');

const { scanStatic } = createStaticScanner({ createStaticFileAnalysis, staticMatches });

module.exports = { scanStatic };
