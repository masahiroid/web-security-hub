'use strict';
// Compatibility entry point; the implementation is TypeScript in core/security/typed.
const path = require('path');
const { createRunId, createStaticReportStore } = require('../generated/security/typed/staticReport');
const { sastMetadataHtml, sastMetadataMarkdown, sastSarifMetadata, sastSarifLocation } = require('../verifier/generated/adapters/sastReportMetadata');

const store = createStaticReportStore({
  reportRoot: path.join(require('../paths').ARTIFACTS_DIR, 'static-scans'),
  metadata: { html: sastMetadataHtml, markdown: sastMetadataMarkdown, sarifMetadata: sastSarifMetadata, sarifLocation: sastSarifLocation },
});
const { REPORT_ROOT, persistStaticReport, renderMarkdown, renderHtml, renderSarif } = store;

module.exports = { REPORT_ROOT, createRunId, persistStaticReport, renderMarkdown, renderHtml, renderSarif };
