# Changelog

## Unreleased

- New example GitHub Actions workflow, `docs/examples/ios-app-scan.yml`: inspect the IPA with SARIF upload, and scan the app on a macOS runner with ZAP installed by Homebrew.
- New **iOS App (IPA)** tab in the desktop app: inspect an `.ipa` file by its path, read the findings in Japanese, English or French with their MASVS group, and download the saved HTML, Markdown, JSON and SARIF reports.
- New `npm run mobile-scan` command: run an iOS app on a booted Simulator with Appium while ZAP records and passively scans its traffic. It trusts ZAP's certificate in the simulator, can point the Mac's proxy at ZAP for the run and restore it afterwards (`--system-proxy`), limits findings to your servers (`--host`) and reports servers whose traffic could not be seen, for example because of certificate pinning. `--active --confirm-authorized` adds a ZAP active scan of those servers. Reports are JSON or Markdown, with baseline comparison and an exit code for CI.
- `docker-compose.zap.yml` now starts ZAP on port 8090 inside the container as well. Before, ZAP forwarded API calls made through the published port instead of answering them.
- New `npm run ipa-scan` command: inspect an iOS app archive (`.ipa`) without its source code. It checks App Transport Security, debuggable builds, binary hardening, embedded credentials, plain-HTTP and staging endpoints, URL schemes and bundled files, gives an OWASP MASVS group and a fix for each finding, writes JSON, Markdown, HTML or SARIF, and sets the exit code for CI. The archive is read locally and is not uploaded.
- Fixed: the ZAP active scan of the dynamic assessment (interface and `npm run dynamic-scan --active`) sent no test requests, because it asked ZAP to scan only an in-scope context that was never defined. It now scans the target URL and the pages below it. Reports also show how many requests the active scan sent (`zap.requestsSent`).

## 6.5.0

- `npm run dynamic-scan` is ready for CI: it writes JSON and Markdown reports, can crawl through ZAP (`--zap-url`, `--zap-proxy`), accepts a login or business-flow scenario, and exits with 1 when findings at or above `--fail-on` exist. `--baseline` lists new and resolved findings compared with an earlier report, and `--fail-on-new-only` fails only on new ones. Active testing requires both `--active` and `--confirm-authorized`. The command now prints a one-line summary instead of the full result; use `--json` for the full report.

## 6.4.0

- New GitHub Action: add `antennefrance/web-security-hub@v6.4.0` to a workflow to scan your repository on every push and see the findings in GitHub code scanning. The job can fail when findings at or above a chosen severity exist. The scan runs inside your workflow; source code is not sent to another service.
- New `npm run static-scan` command in the source edition: scan a folder and write SARIF, JSON, Markdown or HTML reports, with an exit code for CI.
- The README opens with a short animated tour of the interface.

## 6.3.2

- Dynamic scan findings (missing security headers, HTTP use, cookies, mixed content, password forms, inline event handlers and the safe-mode notice) are now shown in English or French when that interface language is selected. Previously they were always shown in Japanese.
- The illustrated course uses screenshots of the current interface.
- Updated Tauri (2.13.1), acorn (8.19.2) and development tools.

## 6.3.1

- The Windows source launcher now unpacks its private Node.js with the system tar tool, because Expand-Archive fails on current Windows PowerShell builds. If the unpacked runtime is incomplete, the launcher stops with a clear message.
- Updated Playwright (1.66.1), Tauri (2.13.0), express-rate-limit (8.7.6) and development tools.

## 6.3.0

- Model-assisted search ("Model on this machine") works with Ollama and mlx_lm servers in addition to llama.cpp. Models that think before answering are asked to answer directly, so their output no longer runs out of the response allowance. mlx_lm does not enforce the response shape, so candidates from a model that answers in another shape are not used and the search continues without them.
- Update Appium (4.1.0) and the source-only iOS automation driver (13.9.1). The driver no longer bundles copies of glob, minimatch and ws affected by published advisories. Desktop installers do not include these tools.
- Update css-what (used by WebdriverIO) and the desktop app's JSON library (serde_json 1.0.157) to versions with published security fixes.

## 6.2.2

- Security checks report clearer errors for malformed input: a scenario login whose selector, username or password is not text is rejected with a message, and unexpected responses from a local ZAP instance (non-object replies, non-text request headers, a non-text base URL setting) are ignored or replaced by defaults instead of causing later failures.
- Update cross-spawn, glob, minimatch and ws, and the desktop app's cookie and URL libraries, to versions with published security fixes.

## 6.2.1

- Update the source-only iOS automation driver and WebdriverIO (10.2.0). The driver no longer bundles copies of shell-quote (critical command-injection advisory GHSA-pqg4-j6r4-53mv), follow-redirects, qs and body-parser affected by published advisories. Desktop installers do not include these tools.

## 6.2.0

- Form test generation reports a manual forms file with the wrong shape (not a list, or a form or field without its URL, fields, selector or type) with a clear message instead of failing later.

## 6.1.0

- Search (GA) shows live progress while a search runs: current generation, candidates evaluated, HTTP trials used and best score so far, followed by the independent re-execution step.

## 6.0.1

- Read local report and evidence files in a way that cannot be redirected between the check and the read, including on platforms without no-follow file opens.
- Stricter validation of file paths and command-line plan files, fuller escaping of displayed text, rate limits on more local requests, and linear-time patterns for path and email checks.
- Update Express rate limiting, Appium, Tauri, the MCP server's HTTP libraries (Hono) and production dependencies with published security fixes.

## 6.0.0

- MCP server (source edition): AI assistants that support the Model Context Protocol can read verification reports, start sample verifications and genetic searches, and prepare OpenVEX drafts over standard input and output. Permissions (run, code snippets, VEX) are chosen when the server starts and tools that are not allowed are not offered. One job runs at a time with per-minute limits, results are aggregate by default, and approving a VEX draft stays with a person. Illustrated bilingual guide included.

## 5.0.0

- OpenVEX review and export: evidence-derived suggestions, reviewer decisions with justifications, named approval and versioned revisions. No status is derived from the absence of findings. Drafts and exports stay in private local storage. New "VEX" workspace and bilingual illustrated guide.
- Require Node.js 24 or later. The desktop installers bundle Node.js 24.22.1; the source launcher installs the same pinned runtime when no suitable one is found.
- New specification, architecture, detailed design and screen design documents in English and Japanese. Related security tools are introduced in the READMEs.

## 4.0.0

- Backport the upstream glib VariantStrIter soundness fix (GHSA-wrw7-89jp-8q8g / RUSTSEC-2024-0429) into the Linux-only GTK3 dependency using a documented Cargo path patch. An optimized forward/reverse string-iteration regression test exercises the corrected out-pointer.

- Update the source-only mobile toolkit to WebdriverIO 10.1.0, removing the vulnerable extract-zip dependency path (CVE-2026-56876 / GHSA-jmr9-qjv8-65gv and GHSA-7pqw-9j4j-h8q3). Source checkouts need Node.js 22.19.0 or later; existing desktop installer assets are unchanged. A loopback W3C session regression test verifies session creation and deletion; hardware acceptance remains separate.
- Add strict ESLint checks, push/PR/weekly quality and CodeQL analysis, dependency updates and release gates. Preserve original causes in wrapped errors.
- Publish the private vulnerability reporting process and clarify security, testing and cryptography practices.

- Genetic search over a synthetic compound-condition sample: typed genomes, tournament selection, crossover, mutation, carried elites, diversity and stagnation limits, deterministic replay from seed, and independent re-execution in a separate session before a violation is reported. A candidate is never executed twice.
- Optional language-model candidate supply (off by default): strict per-gene response schema, bounded retries with explicit fallback, call/token/cost budgets, redacted feedback, loopback-local runtimes such as llama.cpp. Remote sending needs explicit command-line permission, an API-key environment variable name and a cost ceiling.
- "Search (GA)" workspace and CLI (`--genetic-fixture`, `--genetic-compare`): comparison of fixed rules, GA and GA with model under one HTTP trial budget and pre-fixed seeds, with reproduction rate, trials to first reproduction, measured points, duplicates, time and tokens. Environment-failed runs are retried and excluded from rates.
- Bilingual illustrated hands-on guide for genetic search. Existing sample verification, source verification and CLI remain available.

## 3.0.0

- Individual SAST finding identities, source digests/spans and bounded file-local Express route attribution; ambiguous/unsupported routes stay explicit.
- Desktop sample and explicitly authorized local JSON API verification, normal-control-first execution, source rechecks and cancellation. Source-only results remain under investigation.
- Optional GUI/CLI installation of pinned ZAP and Java, fresh owned sessions, passive evidence correlated by five IDs and message ID, bounded queue waits and parent-death cleanup.
- Private JSON/HTML source reports, inline report reading, bilingual illustrated instructions and five control tabs within the desktop workspace.
- Strict TypeScript additions, transport/lifecycle/evidence separation and bounded anonymous response streaming. Existing fixture campaigns and CLI remain available.
- Updated optional-toolkit dependency overrides; remaining source-only archive advisory scope is documented in SECURITY.md.

## 2.0.0

Local deterministic fixture campaigns, private evidence reports, bilingual desktop training, notarized macOS and Windows installers.
