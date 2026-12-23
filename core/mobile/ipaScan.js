'use strict';
// Compatibility entry point; the implementation is TypeScript in core/mobile/typed.
const path = require('path');
const { createIpaReportStore, IPA_REPORT_FILES } = require('../generated/mobile/typed/ipa/ipaReportStore');

const store = createIpaReportStore({ reportRoot: path.join(require('../paths').ARTIFACTS_DIR, 'ipa-scans') });

module.exports = { REPORT_ROOT: store.REPORT_ROOT, IPA_REPORT_FILES, scanIpaFile: store.scanAndPersist };
