'use strict';
// Compatibility entry point; the implementation is TypeScript in core/security/typed.
const { chromium } = require('playwright');
const { createDynamicScanner } = require('../generated/security/typed/dynamicScanner');
const { runScenario } = require('./dynamic/scenarioRunner');

const { scanDynamic } = createDynamicScanner({ launchBrowser: () => chromium.launch({ headless: true }), runScenario });

module.exports = { scanDynamic };
