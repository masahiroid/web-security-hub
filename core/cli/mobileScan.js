'use strict';
// Compatibility entry point; the implementation is TypeScript in core/mobile/typed.
const fs = require('fs');
const path = require('path');
const { createMobileScanCli, ZAP_API_KEY_ENV } = require('../generated/mobile/typed/mobileScanCli');
const { runMobileScan } = require('../generated/mobile/typed/dynamic/mobileScanService');
const { createZapMobile } = require('../generated/mobile/typed/dynamic/adapters/zapMobile');
const { createSimulator } = require('../generated/mobile/typed/dynamic/adapters/simulator');
const { createMacSystemProxy } = require('../generated/mobile/typed/dynamic/adapters/macSystemProxy');
const { runCommand } = require('../generated/mobile/typed/dynamic/adapters/commandRunner');
const { ZapClient } = require('../generated/security/typed/zapClient');

const log = (line) => process.stderr.write(`${line}\n`);

/** Appium + XCUITest through the existing mobile toolkit (loaded on demand: it is large). */
const driver = {
  async run(request, onLog) {
    const { MobileSession } = require('../mobile/mobileSession');
    const { runMobileSteps } = require('../mobile/mobileStepExecutor');
    const { normalizeMobileSteps } = require('../mobile/mobileScenario');
    const steps = normalizeMobileSteps(request.steps);
    const session = new MobileSession({ platform: 'ios', deviceName: request.deviceName, platformVersion: request.platformVersion, app: request.app && path.resolve(request.app), bundleId: request.bundleId, log: () => {} });
    const instance = await session.start();
    try {
      await runMobileSteps(instance, steps, { siteId: 'mobile-scan', sessionId: 'mobile-scan', onProgress: onLog });
      return { stepCount: steps.length };
    } finally {
      await session.stop();
    }
  },
};

const systemProxy = createMacSystemProxy(runCommand);
let restoring = false;
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    if (restoring) return;
    restoring = true;
    log(`${signal}: Mac のプロキシ設定を元に戻してから終了します`);
    systemProxy.restore().then((lines) => { for (const line of lines) log(line); }).finally(() => process.exit(130));
  });
}

const cli = createMobileScanCli({
  scan: (request, zap) => runMobileScan(request, {
    zap: createZapMobile(new ZapClient({ baseUrl: zap.baseUrl, apiKey: zap.apiKey })),
    simulator: createSimulator(runCommand),
    systemProxy,
    driver,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: () => Date.now(),
    log,
  }),
  readFile: (file) => fs.readFileSync(file, 'utf8'),
  writeFile: (file, content) => { fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true }); fs.writeFileSync(file, content, 'utf8'); },
  zapApiKey: () => process.env[ZAP_API_KEY_ENV] || undefined,
  stdout: (line) => process.stdout.write(`${line}\n`),
  stderr: log,
  now: () => new Date(),
});
cli.run(process.argv.slice(2)).then((code) => { process.exitCode = code; });
