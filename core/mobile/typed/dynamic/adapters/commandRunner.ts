import { spawn } from 'node:child_process';

/** Runs host programs. Output is captured; interactive mode hands the terminal over (for a sudo password prompt). */

export interface CommandResult {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

export type CommandRunner = (program: string, args: readonly string[], options?: { interactive?: boolean }) => Promise<CommandResult>;

/** Longest time one host command may run before it is stopped. */
export const COMMAND_TIMEOUT_MS = 120_000;

export const runCommand: CommandRunner = (program, args, options = {}) => new Promise((resolve, reject) => {
  const child = spawn(program, [...args], { stdio: options.interactive ? ['inherit', 'pipe', 'inherit'] : ['ignore', 'pipe', 'pipe'], timeout: COMMAND_TIMEOUT_MS });
  let stdout = '';
  let stderr = '';
  child.stdout?.on('data', (chunk: Buffer) => { stdout += chunk.toString('utf8'); });
  child.stderr?.on('data', (chunk: Buffer) => { stderr += chunk.toString('utf8'); });
  child.on('error', reject);
  child.on('close', (code) => resolve({ status: code ?? 1, stdout, stderr }));
});

export async function runChecked(runner: CommandRunner, program: string, args: readonly string[], options?: { interactive?: boolean }): Promise<string> {
  const result = await runner(program, args, options);
  if (result.status !== 0) throw new Error(`${program} ${args[0] ?? ''} failed: ${(result.stderr || result.stdout).trim().slice(0, 500)}`);
  return result.stdout;
}
