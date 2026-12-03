'use strict';
// Compatibility entry point; the implementation is TypeScript in core/security/typed.
const { analyzeResponse, analyzeDocument, analyzeSafeActiveNotice } = require('../../generated/security/typed/dynamic/passiveAnalyzer');
module.exports = { analyzeResponse, analyzeDocument, analyzeSafeActiveNotice };
