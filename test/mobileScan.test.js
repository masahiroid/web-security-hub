'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseProxyState, serviceForDevice, defaultRouteDevice, enableCommands, restoreCommands, alreadyPointsAt } = require('../core/generated/mobile/typed/dynamic/systemProxy');
const { trafficFindings, normaliseHosts } = require('../core/generated/mobile/typed/dynamic/trafficRules');
const { runMobileScan, platformVersionOf, inScope } = require('../core/generated/mobile/typed/dynamic/mobileScanService');
const { createMacSystemProxy } = require('../core/generated/mobile/typed/dynamic/adapters/macSystemProxy');
const { parseBootedDevices, selectDevice } = require('../core/generated/mobile/typed/dynamic/adapters/simulator');
const { toPem } = require('../core/generated/mobile/typed/dynamic/adapters/zapMobile');
const { parseMobileScanArguments, scenarioSteps, proxyEndpoint, renderMobileMarkdown, createMobileScanCli } = require('../core/generated/mobile/typed/mobileScanCli');
const { UsageError } = require('../core/generated/security/typed/staticScanCli');

const SERVICE_ORDER = `An asterisk (*) denotes that a network service is disabled.
(1) USB 10/100/1G/2.5G LAN
(Hardware Port: USB 10/100/1G/2.5G LAN, Device: en17)

(*) Wi-Fi
(Hardware Port: Wi-Fi, Device: en0)
`;
const PROXY_OFF = 'Enabled: No\nServer: \nPort: 0\nAuthenticated Proxy Enabled: 0\n';
const PROXY_CORP = 'Enabled: Yes\nServer: proxy.corp.example\nPort: 3128\nAuthenticated Proxy Enabled: 0\n';
const ZAP = { host: '127.0.0.1', port: 8090 };

test('system proxy: parse networksetup output, find the service and plan an exact restore', () => {
  assert.deepEqual(parseProxyState(PROXY_CORP), { enabled: true, server: 'proxy.corp.example', port: 3128 });
  assert.deepEqual(parseProxyState(PROXY_OFF), { enabled: false, server: '', port: 0 });
  assert.throws(() => parseProxyState('garbage'));
  assert.equal(serviceForDevice(SERVICE_ORDER, 'en17'), 'USB 10/100/1G/2.5G LAN');
  assert.equal(serviceForDevice(SERVICE_ORDER, 'en0'), 'Wi-Fi');
  assert.throws(() => serviceForDevice(SERVICE_ORDER, 'en9'), /--network-service/);
  assert.equal(defaultRouteDevice('   route to: default\n  interface: en17\n'), 'en17');
  assert.deepEqual(enableCommands('Wi-Fi', ZAP), [['-setwebproxy', 'Wi-Fi', '127.0.0.1', '8090'], ['-setsecurewebproxy', 'Wi-Fi', '127.0.0.1', '8090']]);
  assert.deepEqual(restoreCommands('Wi-Fi', parseProxyState(PROXY_CORP), parseProxyState(PROXY_OFF)), [['-setwebproxy', 'Wi-Fi', 'proxy.corp.example', '3128'], ['-setsecurewebproxystate', 'Wi-Fi', 'off']]);
  assert.equal(alreadyPointsAt({ enabled: true, server: '127.0.0.1', port: 8090 }, ZAP), true);
});

function fakeRunner({ failWhen } = {}) {
  const calls = [];
  const runner = async (program, args, options = {}) => {
    calls.push({ program, args, interactive: Boolean(options.interactive) });
    if (failWhen && failWhen(program, args)) return { status: 1, stdout: '', stderr: 'denied' };
    if (args[0] === '-listnetworkserviceorder') return { status: 0, stdout: SERVICE_ORDER, stderr: '' };
    if (program.endsWith('route')) return { status: 0, stdout: 'interface: en17\n', stderr: '' };
    if (args[0] === '-getwebproxy') return { status: 0, stdout: PROXY_CORP, stderr: '' };
    if (args[0] === '-getsecurewebproxy') return { status: 0, stdout: PROXY_OFF, stderr: '' };
    return { status: 0, stdout: '', stderr: '' };
  };
  return { runner, calls };
}

test('mac proxy adapter: changes directly when allowed, then restores the previous values once', async () => {
  const { runner, calls } = fakeRunner();
  const proxy = createMacSystemProxy(runner);
  await proxy.pointAt(ZAP, 'Wi-Fi');
  await proxy.restore();
  assert.equal(calls.filter((call) => call.program === '/usr/bin/sudo').length, 0);
  assert.deepEqual(calls.filter((call) => call.args[0]?.startsWith('-set')).map((call) => call.args[0]), ['-setwebproxy', '-setsecurewebproxy', '-setwebproxy', '-setsecurewebproxystate']);
});

test('mac proxy adapter: falls back to sudo when a direct change is refused, then restores the previous values once', async () => {
  const { runner, calls } = fakeRunner({ failWhen: (program, args) => program === '/usr/sbin/networksetup' && args[0].startsWith('-set') });
  const proxy = createMacSystemProxy(runner);
  assert.deepEqual(await proxy.pointAt(ZAP, undefined), { service: 'USB 10/100/1G/2.5G LAN', changed: true });
  const sudo = () => calls.filter((call) => call.program === '/usr/bin/sudo').map((call) => call.args.slice(1));
  assert.deepEqual(sudo(), [['-setwebproxy', 'USB 10/100/1G/2.5G LAN', '127.0.0.1', '8090'], ['-setsecurewebproxy', 'USB 10/100/1G/2.5G LAN', '127.0.0.1', '8090']]);
  assert.ok(calls.filter((call) => call.program === '/usr/bin/sudo').every((call) => call.interactive));
  assert.match((await proxy.restore())[0], /元に戻しました/);
  assert.deepEqual(sudo().slice(2), [['-setwebproxy', 'USB 10/100/1G/2.5G LAN', 'proxy.corp.example', '3128'], ['-setsecurewebproxystate', 'USB 10/100/1G/2.5G LAN', 'off']]);
  assert.deepEqual(await proxy.restore(), [], 'a second restore does nothing');
});

test('mac proxy adapter: a failed restore prints the commands to run by hand', async () => {
  let restoring = false;
  const { runner } = fakeRunner({ failWhen: (program, args) => restoring && (program === '/usr/bin/sudo' || args[0].startsWith('-set')) });
  const proxy = createMacSystemProxy(runner);
  await proxy.pointAt(ZAP, 'Wi-Fi');
  restoring = true;
  const lines = await proxy.restore();
  assert.match(lines[0], /戻せませんでした/);
  assert.ok(lines.includes('sudo networksetup "-setwebproxy" "Wi-Fi" "proxy.corp.example" "3128"'));
});

test('simulator and ZAP adapters: booted devices, selection and certificate format', () => {
  const json = JSON.stringify({ devices: { 'com.apple.CoreSimulator.SimRuntime.iOS-27-2': [
    { udid: 'AAA', name: 'iPhone 18 Pro', state: 'Booted' }, { udid: 'BBB', name: 'iPhone 18', state: 'Shutdown' },
  ] } });
  const devices = parseBootedDevices(json);
  assert.deepEqual(devices, [{ udid: 'AAA', name: 'iPhone 18 Pro', runtime: 'com.apple.CoreSimulator.SimRuntime.iOS-27-2' }]);
  assert.equal(selectDevice(devices, 'AAA').name, 'iPhone 18 Pro');
  assert.throws(() => selectDevice(devices, 'iPhone 18'), /見つかりません/);
  assert.throws(() => selectDevice([...devices, { ...devices[0], udid: 'CCC' }], 'iPhone 18 Pro'), /複数/);
  assert.equal(platformVersionOf('com.apple.CoreSimulator.SimRuntime.iOS-27-2'), '27.2');
  assert.equal(platformVersionOf('iOS 18.4.1'), '18.4.1');
  const pem = toPem(Buffer.from([0x30, 0x82, 0x01, 0x0a]));
  assert.match(pem, /^-----BEGIN CERTIFICATE-----\nMIIBCg==\n-----END CERTIFICATE-----\n$/);
  assert.equal(toPem(Buffer.from(`junk${pem}`)), pem);
});

test('traffic rules: nothing observed, and expected hosts that were not observed', () => {
  assert.deepEqual(normaliseHosts(['https://API.example.jp:443/x', 'api.example.jp', 'cdn.example.jp']), ['api.example.jp', 'cdn.example.jp']);
  assert.deepEqual(trafficFindings({ observedHosts: [], expectedHosts: [] }).map((item) => item.id), ['MOBILE-NO-TRAFFIC']);
  const partial = trafficFindings({ observedHosts: ['api.example.jp'], expectedHosts: ['api.example.jp', 'pay.example.jp'] });
  assert.deepEqual(partial.map((item) => [item.id, item.location]), [['MOBILE-HOST-NOT-OBSERVED', 'pay.example.jp']]);
  assert.match(partial[0].remediation, /ピンニング/);
  assert.equal(inScope('https://v2.api.example.jp/x', ['api.example.jp']), true);
  assert.equal(inScope('https://evil-api.example.jp/', ['api.example.jp']), false);
  assert.equal(inScope('https://gateway.icloud.com/', []), true);
});

function fakeDeps({ driverFails = false, pending = [0], alerts = [] } = {}) {
  const events = [];
  let tick = 0;
  return {
    events,
    deps: {
      zap: {
        version: async () => '2.17.1',
        newSession: async (name) => { events.push(`session:${name}`); },
        rootCertificatePem: async () => 'PEM',
        recordsToScan: async () => (pending.length > 1 ? pending.shift() : pending[0]),
        hosts: async () => ['api.example.jp', 'gateway.icloud.com'],
        sites: async () => ['https://api.example.jp', 'https://gateway.icloud.com', 'https://evil-api.example.jp'],
        activeScan: async (site) => { events.push(`active:${site}`); return true; },
        alerts: async () => alerts,
      },
      simulator: {
        resolveBooted: async () => ({ udid: 'AAA', name: 'iPhone 18 Pro', runtime: 'iOS-27-2' }),
        trustRootCertificate: async (udid, pem) => { events.push(`ca:${udid}:${pem}`); },
      },
      systemProxy: {
        pointAt: async () => { events.push('proxy:on'); return { service: 'Wi-Fi', changed: true }; },
        restore: async () => { events.push('proxy:restore'); return ['restored']; },
      },
      driver: {
        run: async (request) => {
          events.push(`run:${request.deviceName}:${request.platformVersion}:${request.bundleId}`);
          if (driverFails) throw new Error('Appium session failed');
          return { stepCount: 3 };
        },
      },
      sleep: async () => { tick += 1000; },
      now: () => tick,
      log: () => {},
      settings: { passiveDrainTimeoutMs: 3000, passiveDrainPollMs: 1000 },
    },
  };
}

const REQUEST = { device: 'iPhone 18 Pro', bundleId: 'jp.example.app', steps: [], proxy: ZAP, useSystemProxy: true, installCertificate: true, hosts: ['api.example.jp', 'pay.example.jp'], sessionName: 'wsh-mobile-1', active: false };

test('scan service: certificate, session, proxy on, app run, proxy restored, scoped findings', async () => {
  const alerts = [
    { pluginId: '10038', alert: 'CSP Header Not Set', riskcode: '2', url: 'https://api.example.jp/v1/me', solution: 'Set CSP' },
    { pluginId: '10035', alert: 'HSTS missing', riskcode: '1', url: 'https://gateway.icloud.com/x' },
  ];
  const { deps, events } = fakeDeps({ pending: [2, 1, 0], alerts });
  const result = await runMobileScan(REQUEST, deps);
  assert.deepEqual(events, ['ca:AAA:PEM', 'session:wsh-mobile-1', 'proxy:on', 'run:iPhone 18 Pro:27.2:jp.example.app', 'proxy:restore']);
  assert.equal(result.passiveScanComplete, true);
  assert.deepEqual(result.findings.map((item) => [item.id, item.location]), [['ZAP-10038', 'https://api.example.jp/v1/me'], ['MOBILE-HOST-NOT-OBSERVED', 'pay.example.jp']]);
  assert.equal(result.findings[0].masvs.id, 'MASVS-NETWORK');
  assert.deepEqual(result.proxyRestore, ['restored']);
});

test('scan service: the proxy is restored when the app run fails, and a slow passive scan is reported', async () => {
  const failing = fakeDeps({ driverFails: true });
  await assert.rejects(runMobileScan(REQUEST, failing.deps), /Appium session failed/);
  assert.equal(failing.events.at(-1), 'proxy:restore');
  const slow = fakeDeps({ pending: [5] });
  const result = await runMobileScan({ ...REQUEST, useSystemProxy: false, installCertificate: false }, slow.deps);
  assert.equal(result.passiveScanComplete, false);
  assert.ok(!slow.events.includes('proxy:on') && !slow.events.some((event) => event.startsWith('ca:')));
});

test('scan service: active scan covers only in-scope sites and needs a scope', async () => {
  const { deps, events } = fakeDeps();
  const result = await runMobileScan({ ...REQUEST, active: true }, deps);
  assert.deepEqual(events.filter((event) => event.startsWith('active:')), ['active:https://api.example.jp']);
  assert.deepEqual(result.activeScans, [{ site: 'https://api.example.jp', completed: true }]);
  const unscoped = fakeDeps();
  await assert.rejects(runMobileScan({ ...REQUEST, active: true, hosts: [] }, unscoped.deps), /--host/);
  assert.deepEqual(unscoped.events, [], 'nothing runs before the scope check');
});

test('CLI: arguments, scenario files and report', async () => {
  const parsed = parseMobileScanArguments(['--device', 'iPhone 18 Pro', '--bundle-id', 'jp.example.app', '--host', 'api.example.jp', '--host', 'pay.example.jp', '--system-proxy', '--zap-proxy', 'http://127.0.0.1:8091', '--json', 'r.json']);
  assert.equal(parsed.systemProxy, true);
  assert.deepEqual(parsed.hosts, ['api.example.jp', 'pay.example.jp']);
  assert.deepEqual(proxyEndpoint(parsed.zapProxy), { host: '127.0.0.1', port: 8091 });
  for (const argv of [[], ['--device', 'x'], ['--device', 'x', '--app', 'a.app', '--bundle-id', 'b'], ['--device', 'x', '--app', 'a', '--fail-on-new-only'], ['--device', 'x', '--app', 'a', '--zap-url', 'ftp://h'], ['--device', 'x', '--app', 'a', 'stray'], ['--device', 'x', '--app', 'a', '--host', 'h', '--active'], ['--device', 'x', '--app', 'a', '--active', '--confirm-authorized']]) {
    assert.throws(() => parseMobileScanArguments(argv), UsageError, argv.join(' '));
  }
  assert.deepEqual(scenarioSteps('{"steps":[{"action":"wait","value":100}]}'), [{ action: 'wait', value: 100 }]);
  assert.equal(parseMobileScanArguments(['--device', 'x', '--app', 'a', '--host', 'h', '--active', '--confirm-authorized']).active, true);
  assert.deepEqual(scenarioSteps('[]'), []);
  assert.throws(() => scenarioSteps('{"x":1}'), /steps/);

  const written = {};
  const out = [];
  const { deps } = fakeDeps({ alerts: [{ pluginId: '10038', alert: 'CSP Header Not Set', riskcode: '3', url: 'https://api.example.jp/a|b' }] });
  const cli = createMobileScanCli({
    scan: (request) => runMobileScan(request, deps),
    readFile: () => '[]',
    writeFile: (file, content) => { written[file] = content; },
    zapApiKey: () => undefined,
    stdout: (line) => out.push(line),
    stderr: () => {},
    now: () => new Date('2026-12-23T12:00:00Z'),
  });
  assert.equal(await cli.run(['--device', 'iPhone 18 Pro', '--bundle-id', 'jp.example.app', '--host', 'api.example.jp', '--json', 'r.json', '--markdown', 'r.md']), 1);
  const report = JSON.parse(written['r.json']);
  assert.equal(report.tool, 'web-security-hub mobile-scan');
  assert.deepEqual(report.observedHosts, ['api.example.jp', 'gateway.icloud.com']);
  assert.match(written['r.md'], /a\\\|b/);
  assert.match(renderMobileMarkdown(report), /Hosts in scope: api\.example\.jp/);
  assert.match(renderMobileMarkdown(report), /Active scan: not run/);
  assert.match(out[0], /jp\.example\.app: 2 hosts observed, 1 findings/);
  assert.equal(await cli.run(['--device', 'iPhone 18 Pro', '--bundle-id', 'jp.example.app', '--host', 'api.example.jp', '--fail-on', 'none']), 0);
});
