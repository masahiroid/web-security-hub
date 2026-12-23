# Web Security Hub 

[![Release](https://img.shields.io/github/v/release/antennefrance/web-security-hub?filter=desktop-v*&label=release)](https://github.com/antennefrance/web-security-hub/releases/latest)
[![Windows installer CI](https://github.com/antennefrance/web-security-hub/actions/workflows/windows-installer.yml/badge.svg?branch=main)](https://github.com/antennefrance/web-security-hub/actions/workflows/windows-installer.yml?query=branch%3Amain)
[![License: Apache-2.0](https://img.shields.io/github/license/antennefrance/web-security-hub)](LICENSE)
[![DOI](https://img.shields.io/badge/DOI-10.5281%2Fzenodo.23122939-blue)](https://doi.org/10.5281/zenodo.23122939)

[![OpenSSF Best Practices](https://www.bestpractices.dev/projects/15681/badge)](https://www.bestpractices.dev/projects/15681)
[![Website: TIP](https://img.shields.io/badge/website-TIP-0F766E)](https://tip.co.jp/en/web-security-hub/)
[![Contributions welcome](https://img.shields.io/badge/contributions-welcome-2563EB)](CONTRIBUTING.md)

[![Release asset downloads](https://img.shields.io/github/downloads/antennefrance/web-security-hub/total?label=asset%20downloads)](https://github.com/antennefrance/web-security-hub/releases)
[![macOS Apple Silicon](https://img.shields.io/badge/macOS-Apple%20Silicon-000000?logo=apple)](https://github.com/antennefrance/web-security-hub/releases/latest)
[![Windows x64](https://img.shields.io/badge/Windows-x64-0078D4)](https://github.com/antennefrance/web-security-hub/releases/latest)
[![Documentation: English / Japanese](https://img.shields.io/badge/docs-English%20%2F%20Japanese-0F766E)](docs/training/README.md)

[日本語の README](README.ja.md)

Web Security Hub is a locally run web-security assessment and form-regression testing tool aligned with OWASP risk categories. Test-case values are generated using deterministic, rule-based logic. An optional AI review adapter can review displayed SAST findings after explicit user authorization; it is not part of test-case generation or scanning.

## Why Web Security Hub

- **Runs entirely on your machine.** Scans, test data and reports stay local; nothing is sent to a cloud service unless you explicitly allow the optional AI review.
- **ZAP rules where ZAP cannot crawl alone.** A real browser signs in, follows SPAs and multi-step business flows, and feeds that traffic to ZAP's established Passive and Active Scan Rules — on the desktop or in CI.
- **One workspace for the whole check.** Crawl a site, generate and replay form tests, run OWASP-aligned dynamic and static scans, and compare baseline, changed and fixed versions.
- **Evidence you can act on.** Findings link to source and route, export as SARIF and OpenVEX drafts, and an MCP server lets AI assistants read results with your permission.

![Tour: site settings, test generation, case editor, regression comparison, dynamic scan and static analysis](docs/images/demo-en.gif)

## Download the application

| Platform | Installer | Status |
|---|---|---|
| macOS / Apple Silicon | [Download DMG](https://github.com/antennefrance/web-security-hub/releases/download/desktop-v6.5.0/Web-Security-Hub_6.5.0_macos_arm64.dmg) | Developer ID signed and Apple notarized |
| Windows / x64 | [Download setup](https://github.com/antennefrance/web-security-hub/releases/download/desktop-v6.5.0/Web-Security-Hub_6.5.0_windows_x64_setup.exe) | Unsigned |

[Release files and SHA-256 checksums](https://github.com/antennefrance/web-security-hub/releases/tag/desktop-v6.5.0). Use the source edition on Intel Macs or Linux.

## Desktop and double-click startup

See [desktop usage and setup](docs/desktop/README.md). Source launchers prepare the environment and open the setup screen; existing CLI commands remain available. Tauri source builds and native build workflows are also available.

## Illustrated training and hands-on course

Start with the [illustrated bilingual course](docs/training/README.md). Includes a local sample site, changed/fixed comparisons, instructor guides, and repeatable capture/verification commands. The About tab links to the browser edition.

## Documentation

- [User manual](docs/USER_MANUAL.md)
- [Specification](docs/SPECIFICATION.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Detailed design](docs/DETAILED_DESIGN.md)
- [Screen design](docs/SCREEN_DESIGN.md)
- [Operations and security procedure](docs/OPERATIONS.md)
- [Localization guide](docs/LOCALIZATION.md)

## Start the application

```sh
npm install
npx playwright install chromium
npm start
```

Open `http://localhost:4173`.

## Capabilities

- **Hybrid DAST** — Playwright uses a real browser to crawl SPAs, authenticated pages, and JSON scenarios, and collects same-origin traffic. When ZAP is enabled, the traffic is replayed through the ZAP proxy so its existing Passive and Active Scan Rules can be used. Confirmation that you are authorized to test the target is required.
- **Playwright scenario recorder** — Opens a local visible browser after configured login and turns authorized interactions into a reviewable saved scenario for test generation, replay, and DAST. Passwords are never recorded; other input values require an explicit opt-in.
- **Static analysis (SAST)** — Scans a selected local source tree for dynamic code execution, command-execution APIs, SQL string concatenation, possible secrets, and disabled TLS verification. `node_modules`, `.git`, and build outputs are excluded.
- **Form and regression test-case generation** — Discovers forms from the same crawl and authenticated scenarios, then produces pairwise combinations of valid, boundary, and invalid values based on HTML constraints. It exports Playwright specs, YAML, and HTML reports.
- **Test-case management foundation** — Standard variables (`site.config.json`) and secret variables (`.env`, `SECRET_<NAME>`) usable as `{{NAME}}` tokens in scenario steps; reusable shared step groups (`sites/<id>/shared-steps.json`) referenced via a `useSharedStep` step; data-driven scenario execution from a CSV data set (`sites/<id>/data/<name>.csv`), running the same scenario once per row; and `folder`/`labels` metadata for organizing sites. Available via `core/scenario/*` and the `/api/sites/:id/{variables,shared-steps,data-sets}` endpoints.
- **Extended scenario steps** — `back`/`forward`/`reload` navigation, `uncheck`, `setFile` (upload, confined to `sites/<id>/fixtures/`) and `download` (saved to `sites/<id>/downloads/`), plus `branch` (if/else on element existence/visibility/text) and `loop` (repeat N times), all normalized/validated in `core/scenario/siteScenario.js` and executed by the single shared `core/scenario/stepExecutor.js` used by both DAST scenario replay and test-case generation. The same behavior is inlined into every generated `generated.spec.ts` so replayed specs match live execution.
- **Cross-browser and device emulation** — `site.config.json`'s `browser.engine` selects Chromium, Firefox, or WebKit (all three are installed by `npm install`); `browser.device` applies a Playwright device descriptor (e.g. `"iPhone 14"`) for viewport/UA emulation; `browser.clientCert` configures a client TLS certificate (passphrase via `.env` `SECRET_CLIENT_CERT_PASSPHRASE`).
- **Saved auth sessions (for SSO/Google-login apps)** — `core/scenario/authSession.js` opens a visible browser for a human to log in by hand (we deliberately never automate a third-party identity provider's own login form), then saves the resulting cookies/localStorage (`sites/<id>/auth/storageState.json`) so later crawls and explorations start already signed in. Routes: `POST /api/auth-session/{start,stop,cancel}`.
- **Exploratory crawler** — `core/crawler/explorer.js` follows same-origin links and clicks non-form, non-destructive-looking controls (buttons, tabs, dropdown togglers) one at a time in an isolated throwaway tab so nothing compounds across clicks, screenshotting the resulting state to build a map of reachable screens. Anything inside a `<form>`, or whose label matches a destructive-keyword list (submit/delete/logout/purchase/... in Japanese and English), is reported as skipped rather than clicked — this is coverage exploration, not a replacement for the dedicated form-testing/security-scanning pipeline, and it does not submit forms. Run via `GET /api/sites/:id/explore/run` (SSE); results at `/api/sites/:id/explore-sessions/:sessionId/explore-report.html`.
- **Self-healing locators** — `core/scenario/locatorStrategy.js` saves a structural "heal hint" (tag, id, data-testid, name, role, aria-label, placeholder, text, classes — no field values) alongside every recorded click/fill/check/select step. At execution time (`core/scenario/stepExecutor.js`), if a step's primary selector doesn't resolve within a few seconds, it tries selectors derived from the heal hint, then a similarity scan of same-tag elements on the live page, scored by how many of those attributes still match. Healing is never silent: every healed step logs `🩹 セレクタ自動修復 <old> -> <new>` and is collected into a `healEvents` array so a run's results (and, eventually, its report) show exactly which selectors no longer match, rather than the test silently drifting from what was recorded.
- **AI assertions (opt-in)** — An `aiAssert` scenario step checks a natural-language assertion against a text-only page snapshot (visible text and interactive elements’ accessible names/roles). It uses the optional external AI CLI adapter in `core/ai/assertionAdapter.js`; this may transmit page text to the configured AI service. Disabled by default: enable it per site with `ai.assertionsEnabled: true` in `site.config.json`. Other step types remain deterministic. A failed assertion fails the step with its stated reason; results are logged and collected in `aiAssertions`.
- **Mobile (iOS/Android) via Appium** — `site.config.json`'s `platform: "ios"|"android"` plus a `mobile` block (`deviceName`, `platformVersion`, `app` or `bundleId`) switches a site from the Playwright pipeline to `core/mobile/*`: `appiumServer.js` starts a local Appium server (this project's own `node_modules/.bin/appium` — no separate global install), `mobileSession.js` opens a WebdriverIO session against it (XCUITest for iOS, UiAutomator2 for Android — you still need Xcode or the Android SDK + a running simulator/emulator/device on the host), and `mobileStepExecutor.js` runs a smaller, WebdriverIO-native step language (`tap`, `fill`, `wait`, `waitForSelector`, `swipe`, `screenshot`, `loop`) defined under `mobileScenario.steps`. Run via `GET /api/sites/:id/mobile/run` (SSE).

Every finding includes severity, an OWASP category, evidence, and remediation guidance. Automated findings support human review; they do not prove a vulnerability or guarantee security.

To assess an authorized target from the command line or CI, see [Dynamic scan in CI (ZAP)](#dynamic-scan-in-ci-zap).

## Static analysis in CI (GitHub Action)

Scan your repository on every push and see the results in GitHub code scanning. The scan runs inside your workflow; source code is not sent to another service.

```yaml
name: Web Security Hub
on: [push, pull_request]
permissions:
  contents: read
  security-events: write
jobs:
  scan:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: antennefrance/web-security-hub@v6.5.0
        with:
          path: .          # folder to scan
          fail-on: high    # critical, high, medium, low, info or none
```

| Input | Default | Meaning |
|---|---|---|
| `path` | `.` | Folder to scan, relative to the repository root |
| `fail-on` | `high` | Fail the job when findings at or above this severity exist; `none` never fails |
| `sarif-file` | `web-security-hub.sarif` | Where the SARIF report is written |
| `upload` | `true` | Upload the report to code scanning (needs `security-events: write`) |

The same scan runs locally from a source checkout:

```sh
npm run build:verifier
npm run static-scan -- ./src --sarif report.sarif --markdown report.md --fail-on high
```

Exit codes: 0 no findings at or above `--fail-on`, 1 such findings exist, 2 error.

## Dynamic scan in CI (ZAP)

Check a deployed staging site after every release. A real browser crawls the site, optionally through ZAP, and the command writes reports and sets the exit code for your pipeline. Scan only systems you own or are explicitly authorized to test.

```sh
npm run build:verifier
# Passive: the browser only reads pages
npm run dynamic-scan -- https://staging.example.com/ --json dynamic.json --markdown dynamic.md --fail-on high

# Through ZAP (start it with docker compose -f docker-compose.zap.yml up -d)
npm run dynamic-scan -- https://staging.example.com/ --zap-url http://127.0.0.1:8090 --zap-proxy http://127.0.0.1:8090 --json dynamic.json
```

| Option | Meaning |
|---|---|
| `--json`, `--markdown` | Write the report; the Markdown fits a GitHub job summary |
| `--fail-on` | Exit with 1 when findings at or above this severity exist (default `high`; `none` never fails) |
| `--max-pages`, `--max-depth` | Limit the crawl (up to 500 pages and depth 10) |
| `--scenario <file>` | JSON scenario for login and business flows, as in the interface |
| `--zap-url`, `--zap-proxy` | ZAP API and proxy addresses; an API key is read from `WSH_ZAP_API_KEY` |
| `--zap-wait-minutes` | How long to wait for a ZAP Active Scan (1–30 minutes) |
| `--active --confirm-authorized` | Send test requests and, with ZAP, run an Active Scan. Use staging, not production |
| `--baseline <previous.json>` | List new and resolved findings compared with an earlier `--json` report |
| `--fail-on-new-only` | With `--baseline`, fail only on new findings |

Exit codes: 0 no findings at or above `--fail-on`, 1 such findings exist, 2 error. Findings are leads for review; a run with no findings does not prove the site is safe.

## iOS app inspection (IPA)

Check an iOS build before you distribute it. The command reads the `.ipa` file on your computer; nothing is uploaded, and the app's source code is not needed.

```bash
npm run ipa-scan -- MyApp.ipa --markdown ipa.md --sarif ipa.sarif --fail-on high
```

It reports, with an OWASP MASVS group and a concrete fix for each finding:

- App Transport Security exceptions (`NSAllowsArbitraryLoads`, plain-HTTP or TLS 1.0/1.1 exception domains)
- Debuggable builds (`get-task-allow`) and the development push environment
- Binary hardening (PIE, executable stack, stack protection)
- Credentials embedded in the app or its frameworks (private keys, AWS, Stripe, Slack, GitHub and unrestricted Google API keys; values are masked in reports)
- Plain-HTTP URLs, staging or private-network endpoints, custom URL schemes and shared Documents folders
- Bundled key material, `.env` files, Git data, source files and databases

| Option | Purpose |
|---|---|
| `--json`, `--markdown`, `--html`, `--sarif` | Write reports |
| `--fail-on` | Exit with 1 when findings at or above this severity exist (`critical`, `high` (default), `medium`, `low`, `info`, `none`) |

Use an Ad Hoc or Development build. App Store binaries are encrypted, so text inside them cannot be checked; the report says so. An `.app` from an Xcode archive is signed for development and therefore reports `get-task-allow`; export it for distribution first. ZIP64 archives (larger than 4 GB) are not supported. The command checks what is inside the app, not how its servers respond; use the dynamic scan for the API.

In the desktop app, open **iOS App (IPA)**, enter the absolute path of the `.ipa` file and select **Inspect IPA**. The findings appear in the interface language, and the HTML, Markdown, JSON and SARIF reports are saved for download.

## iOS app dynamic scan (Simulator and ZAP)

Run your app on a booted iOS Simulator while ZAP records and passively scans the traffic between the app and its servers. Use the simulator build (`.app`) your developers provide, or an app already installed on the simulator. Scan only systems you are authorized to test.

```bash
docker compose -f docker-compose.zap.yml up -d
npm run mobile-scan -- --device "iPhone 17" --app MyApp.app --scenario login.json \
  --host api.example.com --system-proxy --json mobile.json --markdown mobile.md
```

- The command trusts ZAP's root certificate in the simulator, starts a new ZAP session, launches the app with Appium (XCUITest), runs the scenario steps (`tap`, `fill`, `wait`, `waitForSelector`, `swipe`, `screenshot`, `loop`; selectors as in WebdriverIO, for example `~loginButton`), waits for ZAP's passive scan and writes the report.
- The simulator uses the Mac's network settings. `--system-proxy` points the Mac's HTTP and HTTPS proxy at ZAP for the run and restores the previous setting afterwards, also when the run fails or you press Ctrl+C. Other apps on the Mac also go through ZAP during the run. If macOS refuses the change, `sudo` asks for your password; if restoring fails, the command prints what to run. Without `--system-proxy`, set the proxy yourself.
- `--host` limits findings to your own servers (subdomains included). A host given with `--host` that ZAP did not see is reported: either certificate pinning rejected ZAP's certificate, or the scenario did not reach that request. The command does not bypass pinning; scan such APIs with a test build without pinning, or with `npm run dynamic-scan`.
- `--active --confirm-authorized` then runs ZAP's active scan rules against the in-scope sites the app contacted. It needs `--host`, because the simulator also carries other services' traffic, and it sends attack requests: use a staging environment.
- `--baseline` and `--fail-on-new-only` compare with an earlier `--json` report, as in the dynamic scan.

Requirements: macOS with Xcode and a booted simulator, Docker for ZAP. `--network-service` chooses the network service when the default route cannot be matched to one.

For CI, [docs/examples/ios-app-scan.yml](docs/examples/ios-app-scan.yml) is a GitHub Actions workflow with both checks: the IPA inspection on any runner with SARIF upload, and the simulator scan on a macOS runner. GitHub's macOS runners have no Docker, so the example installs ZAP with Homebrew; the runner lets `--system-proxy` change the network settings without a password.

## Verification workspaces

Each workspace runs against a built-in sample or an explicitly authorized local target, keeps results as private JSON and HTML on your machine, and has an illustrated guide in English and Japanese.

### MCP server

Let an MCP-capable AI assistant read verification results, start verifications and prepare OpenVEX drafts over standard input and output. It runs on your machine and offers only what you allow when you start it; approving a VEX draft always stays with a person. See the [illustrated guide](docs/training/MCP.md).

```sh
npm run build:verifier
node core/verifier/generated/cli/mcp.js --allow-run
```

### OpenVEX

Turn verification results into an [OpenVEX](https://openvex.dev/) v0.2.0 document. Evidence suggests a status, a named reviewer decides, and only an approved draft is exported. A verification that finds nothing never produces "not affected" on its own; that status and "fixed" are recorded as the reviewer's decision with a justification. Drafts and exports stay on your machine. See the [illustrated guide](docs/training/VEX.md).

### Genetic search

Search a synthetic sample whose violation needs three conditions at once. Candidates are selected, recombined and mutated over generations; the same candidate is never executed twice, and a result counts only after an independent re-execution in a separate session. Fixed rules, the genetic algorithm and the algorithm with a language model can be compared under the same trial limit and fixed seeds. A language model is optional and off by default. The desktop app uses only models running on this machine (127.0.0.1); sending to a remote service is available from the command line only and requires an explicit permission flag, the name of an environment variable holding the API key, and a cost ceiling. See the [illustrated guide](docs/training/GENETIC.md).

```sh
npm run verifier:run -- --genetic-fixture --mode changed
npm run verifier:run -- --genetic-compare
```

### Source verification

Analyze individual SAST findings, run the built-in source/scope sample or an explicitly authorized local JSON API, and optionally install ZAP from the desktop app to collect passive evidence. See the [illustrated guide](docs/training/SAST-MAPPING.md).

### Sample verification

Compare baseline, deliberately changed and fixed versions of a built-in sample for ownership, confirmation workflow and input boundaries, with execution limits, cancellation, evidence inspection and HTML reports. See the [illustrated guide](docs/training/VERIFIER.md) and the [verifier guide](core/verifier/README.md).

```sh
npm run verifier:run -- --mode changed
```

## ZAP integration

ZAP remains the mature scan engine rather than being reimplemented here. This application handles authenticated exploration and scenario replay with Playwright; ZAP evaluates the collected traffic with its established rules.

Start local ZAP (its API is exposed only on localhost):

```sh
docker compose -f docker-compose.zap.yml up -d
```

In the interface, select **Scan with ZAP rules**, verify connectivity, then run the assessment. Run active scans only on a staging environment for which you have explicit authorization. Stop ZAP when finished:

```sh
docker compose -f docker-compose.zap.yml down
```

`scenarioJson` accepts login data and `goto`, `click`, `fill`, `check`, `select`, and `wait` steps. This data is not persisted or included in scan results.

## Combining test cases and vulnerability assessments

The **Test Case Generation** tab uses the same start URL, authentication, and scenario as the dynamic-assessment tab. First model a business flow as a scenario and generate normal, boundary, and invalid form tests. Then crawl the same flow with Playwright and ZAP. This brings functionality that cannot be reached through ordinary navigation into both regression tests and security assessment.

## Safe operation

Limit all targets to systems you own or environments for which you have explicit authorization. Passive assessment does not submit forms or attempt intrusion. Test-case execution and ZAP Active Scan do send requests to the target. The product does not include authentication-bypass or denial-of-service testing. Before testing production, validate impact with a small crawl scope and page limit in staging. Findings are leads for review: a run that finds nothing does not prove that a target is safe.

## Related security tools

Other security tools from the same author, published at [TIP](https://tip.co.jp/en/initiatives/):

| Tool | What it does |
|---|---|
| [SecuLens](https://github.com/masahiroid/seculens) | Command-line security assessment covering SBOM vulnerabilities, license policy and static analysis. Also for [Python](https://github.com/masahiroid/seculens-python) and [PHP](https://github.com/masahiroid/seculens-php). |
| [SBOM Vulnerability Scanner](https://marketplace.visualstudio.com/items?itemName=masahirocom.sbom-vulnerability-scanner) | VS Code extension that generates an SBOM and checks it for known vulnerabilities. |
| [Codes Doctor](https://marketplace.visualstudio.com/items?itemName=masahirocom.codes-doctor) | VS Code extension that diagnoses code health locally, including security issues, technical debt and dependencies. |
| [LLM Security Scanner](https://marketplace.visualstudio.com/items?itemName=masahirocom.llm-security-scan) | Local static analyzer that finds paths from external input or LLM output to dangerous sinks such as SQL, shell or HTML. |
| [Model Audit Lite](https://github.com/masahiroid/model-audit-lite) | Lightweight CLI that checks Hugging Face models for arbitrary-code-execution risks such as pickle weights. |
| [AgentDojo (Japanese)](https://github.com/masahiroid/agentdojo-ja) | Japanese benchmark for the prompt-injection resistance of LLM agents. |
| [Agent Defense Radar](https://huggingface.co/spaces/masahiroid/agent-defense-radar) | Visualization for understanding and defending against indirect prompt injection, with model comparison and live guard testing. |

## License and copyright

Copyright 2024–2026 Masahiro NAKATSUGAWA.

Web Security Hub is distributed under the [Apache License 2.0](LICENSE). See [NOTICE](NOTICE) for copyright and attribution information.
