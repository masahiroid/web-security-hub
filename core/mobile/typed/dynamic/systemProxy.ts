/** Pure helpers for macOS system proxy settings (networksetup). The simulator uses the host's proxy. */

export interface ProxyState {
  readonly enabled: boolean;
  readonly server: string;
  readonly port: number;
}

export interface ProxyEndpoint {
  readonly host: string;
  readonly port: number;
}

/** One networksetup invocation (arguments only; the adapter adds the program and privilege). */
export type NetworkSetupCommand = readonly string[];

export class ProxyPlanError extends Error {}

/** Parse the output of `networksetup -getwebproxy <service>` or `-getsecurewebproxy <service>`. */
export function parseProxyState(output: string): ProxyState {
  const field = (name: string): string => new RegExp(`^${name}:[ \\t]*(.*)$`, 'm').exec(output)?.[1]?.trim() ?? '';
  const enabled = field('Enabled');
  if (enabled !== 'Yes' && enabled !== 'No') throw new ProxyPlanError('networksetup の出力を読み取れませんでした');
  const port = Number.parseInt(field('Port'), 10);
  return { enabled: enabled === 'Yes', server: field('Server'), port: Number.isFinite(port) ? port : 0 };
}

/**
 * Find the network service that owns a device (for example "en0") in
 * `networksetup -listnetworkserviceorder` output. Disabled services start with "(*)".
 */
export function serviceForDevice(order: string, device: string): string {
  const lines = order.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const header = /^\((?:\d+|\*)\)\s+(.+)$/.exec(lines[index] ?? '');
    const detail = /Device:\s*([^)\s]+)\)/.exec(lines[index + 1] ?? '');
    if (header?.[1] && detail?.[1] === device) return header[1].trim();
  }
  throw new ProxyPlanError(`ネットワークサービスが見つかりません（デバイス ${device}）。--network-service で指定してください。`);
}

/** Extract the interface from `route -n get default`. */
export function defaultRouteDevice(output: string): string {
  const device = /^\s*interface:\s*(\S+)\s*$/m.exec(output)?.[1];
  if (!device) throw new ProxyPlanError('既定の経路のインターフェースが分かりません。--network-service で指定してください。');
  return device;
}

/** Commands that point HTTP and HTTPS traffic of one service at the proxy. */
export function enableCommands(service: string, proxy: ProxyEndpoint): NetworkSetupCommand[] {
  const port = String(proxy.port);
  return [
    ['-setwebproxy', service, proxy.host, port],
    ['-setsecurewebproxy', service, proxy.host, port],
  ];
}

/** Commands that put one service back exactly as it was. */
export function restoreCommands(service: string, web: ProxyState, secure: ProxyState): NetworkSetupCommand[] {
  const restore = (setOption: string, stateOption: string, state: ProxyState): NetworkSetupCommand[] => state.enabled && state.server
    ? [[setOption, service, state.server, String(state.port)]]
    : [[stateOption, service, 'off']];
  return [...restore('-setwebproxy', '-setwebproxystate', web), ...restore('-setsecurewebproxy', '-setsecurewebproxystate', secure)];
}

/** True when the proxy already points at the given endpoint (nothing to change, nothing to restore). */
export function alreadyPointsAt(state: ProxyState, proxy: ProxyEndpoint): boolean {
  return state.enabled && state.server === proxy.host && state.port === proxy.port;
}
