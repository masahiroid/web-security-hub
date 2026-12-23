import type { SystemProxyPort } from '../mobileScanService';
import { alreadyPointsAt, defaultRouteDevice, enableCommands, parseProxyState, restoreCommands, serviceForDevice, type NetworkSetupCommand, type ProxyEndpoint } from '../systemProxy';
import { runChecked, type CommandRunner } from './commandRunner';

/**
 * macOS system proxy through networksetup. Administrators can usually change it directly; when that is
 * refused, the change is retried with sudo, which asks for a password in the terminal.
 */

const NETWORKSETUP = '/usr/sbin/networksetup';
const ROUTE = '/sbin/route';
const SUDO = '/usr/bin/sudo';

export function createMacSystemProxy(runner: CommandRunner): SystemProxyPort {
  let pending: NetworkSetupCommand[] = [];

  async function apply(commands: readonly NetworkSetupCommand[]): Promise<void> {
    for (const command of commands) {
      const direct = await runner(NETWORKSETUP, command);
      if (direct.status === 0) continue;
      await runChecked(runner, SUDO, [NETWORKSETUP, ...command], { interactive: true });
    }
  }

  return {
    async pointAt(proxy: ProxyEndpoint, requestedService: string | undefined) {
      const service = requestedService ?? serviceForDevice(
        await runChecked(runner, NETWORKSETUP, ['-listnetworkserviceorder']),
        defaultRouteDevice(await runChecked(runner, ROUTE, ['-n', 'get', 'default'])),
      );
      const web = parseProxyState(await runChecked(runner, NETWORKSETUP, ['-getwebproxy', service]));
      const secure = parseProxyState(await runChecked(runner, NETWORKSETUP, ['-getsecurewebproxy', service]));
      if (alreadyPointsAt(web, proxy) && alreadyPointsAt(secure, proxy)) return { service, changed: false };
      // Record the restore plan before changing anything, so an interruption mid-way still restores.
      pending = restoreCommands(service, web, secure);
      await apply(enableCommands(service, proxy));
      return { service, changed: true };
    },
    async restore() {
      const commands = pending;
      pending = [];
      if (!commands.length) return [];
      try {
        await apply(commands);
        return [`Mac のプロキシ設定を元に戻しました（${commands[0]?.[1] ?? ''}）`];
      } catch (error) {
        const manual = commands.map((command) => `sudo networksetup ${command.map((part) => JSON.stringify(part)).join(' ')}`);
        return [`Mac のプロキシ設定を戻せませんでした: ${error instanceof Error ? error.message : String(error)}`, '次のコマンドで手動で戻してください:', ...manual];
      }
    },
  };
}
