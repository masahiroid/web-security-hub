'use strict';
// Compatibility entry point; the implementation is TypeScript in core/security/typed.
const { createScenarioRunner } = require('../../generated/security/typed/dynamic/scenarioRunner');
const { runSteps } = require('../../scenario/stepExecutor');

const { runScenario } = createScenarioRunner({ runSteps });

module.exports = { runScenario };
