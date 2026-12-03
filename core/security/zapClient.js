'use strict';
// Compatibility entry point; the implementation is TypeScript in core/security/typed.
const { ZapClient, zapAlertsToFindings, mapCasesToAlerts } = require('../generated/security/typed/zapClient');
module.exports = { ZapClient, zapAlertsToFindings, mapCasesToAlerts };
