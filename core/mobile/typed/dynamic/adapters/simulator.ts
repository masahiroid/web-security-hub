import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isRecord } from '../../../../security/typed/owasp';
import type { SimulatorPort } from '../mobileScanService';
import { runChecked, type CommandRunner } from './commandRunner';

/** iOS Simulator control through `xcrun simctl`. */

const XCRUN = '/usr/bin/xcrun';

export interface BootedDevice { udid: string; name: string; runtime: string }

/** Read booted devices from `simctl list devices booted -j`. */
export function parseBootedDevices(json: string): BootedDevice[] {
  let data: unknown;
  try { data = JSON.parse(json); } catch { throw new Error('simctl の出力を読み取れませんでした'); }
  const devices = isRecord(data) && isRecord(data['devices']) ? data['devices'] : {};
  const out: BootedDevice[] = [];
  for (const [runtime, list] of Object.entries(devices)) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (!isRecord(item) || item['state'] !== 'Booted') continue;
      const udid = item['udid'];
      const name = item['name'];
      if (typeof udid === 'string' && typeof name === 'string') out.push({ udid, name, runtime });
    }
  }
  return out;
}

export function selectDevice(devices: readonly BootedDevice[], wanted: string): BootedDevice {
  const matches = devices.filter((device) => device.udid === wanted || device.name === wanted);
  if (matches.length === 1 && matches[0]) return matches[0];
  const booted = devices.map((device) => `${device.name} (${device.udid})`).join(', ') || 'なし';
  if (!matches.length) throw new Error(`起動中のシミュレータ「${wanted}」が見つかりません。起動中: ${booted}。Simulator.app で起動するか、xcrun simctl boot を使ってください。`);
  throw new Error(`「${wanted}」に一致するシミュレータが複数あります。UDID で指定してください: ${booted}`);
}

export function createSimulator(runner: CommandRunner): SimulatorPort {
  return {
    async resolveBooted(device) {
      return selectDevice(parseBootedDevices(await runChecked(runner, XCRUN, ['simctl', 'list', 'devices', 'booted', '-j'])), device);
    },
    async trustRootCertificate(udid, pem) {
      const directory = mkdtempSync(join(tmpdir(), 'wsh-zap-ca-'));
      try {
        const file = join(directory, 'zap-root-ca.pem');
        writeFileSync(file, pem, { mode: 0o600 });
        await runChecked(runner, XCRUN, ['simctl', 'keychain', udid, 'add-root-cert', file]);
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    },
  };
}
