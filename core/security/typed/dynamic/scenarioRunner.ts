import type { Page } from 'playwright';
import { isRecord } from '../owasp';

/**
 * Runs a login (if configured) followed by the scenario's steps, via the shared step executor
 * (core/scenario) so DAST crawling and form-test generation stay behaviorally identical.
 */

export const NAVIGATION_TIMEOUT_MS = 30_000;
const POST_LOGIN_LOAD_TIMEOUT_MS = 10_000;

export interface ScenarioAiOptions {
  enabled?: boolean;
  locale?: string | undefined;
}

export interface ScenarioStepContext {
  siteId?: string | undefined;
  onProgress?: ((line: string) => void) | undefined;
  healEvents?: unknown[] | undefined;
  ai?: ScenarioAiOptions | undefined;
  aiAssertions?: Array<Record<string, unknown>> | undefined;
}

export interface ScenarioRunnerDeps {
  runSteps(page: Page, steps: unknown, ctx: ScenarioStepContext): Promise<void>;
}

export interface ScenarioRunResult {
  healEvents: unknown[];
  aiAssertions: Array<Record<string, unknown>>;
}

function optionalString(value: unknown, field: string): string | undefined {
  if (value === undefined || typeof value === 'string') return value;
  throw new TypeError(`scenario.login.${field} must be a string`);
}

export function createScenarioRunner({ runSteps }: ScenarioRunnerDeps) {
  async function runScenario(page: Page, targetUrl: string, scenario?: unknown, onProgress: (line: string) => void = () => {}, siteId?: string, ai?: ScenarioAiOptions): Promise<ScenarioRunResult> {
    const record = isRecord(scenario) ? scenario : undefined;
    const login = isRecord(record?.['login']) ? record['login'] : undefined;
    const loginUrl = login?.['url'];
    if (login && loginUrl) {
      onProgress('シナリオ: ログイン画面へ移動');
      await page.goto(String(loginUrl), { waitUntil: 'domcontentloaded', timeout: NAVIGATION_TIMEOUT_MS });
      const usernameSelector = optionalString(login['usernameSelector'], 'usernameSelector');
      const passwordSelector = optionalString(login['passwordSelector'], 'passwordSelector');
      const submitSelector = optionalString(login['submitSelector'], 'submitSelector');
      const username = optionalString(login['username'], 'username');
      const password = optionalString(login['password'], 'password');
      if (usernameSelector && username !== undefined) await page.locator(usernameSelector).fill(username);
      if (passwordSelector && password !== undefined) await page.locator(passwordSelector).fill(password);
      if (submitSelector) {
        await page.locator(submitSelector).click();
        await page.waitForLoadState('domcontentloaded', { timeout: POST_LOGIN_LOAD_TIMEOUT_MS }).catch(() => {});
      }
    } else {
      await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: NAVIGATION_TIMEOUT_MS });
    }
    const healEvents: unknown[] = [];
    const aiAssertions: Array<Record<string, unknown>> = [];
    await runSteps(page, record?.['steps'], { siteId, onProgress, healEvents, ai, aiAssertions });
    return { healEvents, aiAssertions };
  }
  return { runScenario };
}
