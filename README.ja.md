# Web Security Hub — 日本語

[![Release](https://img.shields.io/github/v/release/antennefrance/web-security-hub?filter=desktop-v*&label=release)](https://github.com/antennefrance/web-security-hub/releases/latest)
[![Windows installer CI](https://github.com/antennefrance/web-security-hub/actions/workflows/windows-installer.yml/badge.svg?branch=main)](https://github.com/antennefrance/web-security-hub/actions/workflows/windows-installer.yml?query=branch%3Amain)
[![License: Apache-2.0](https://img.shields.io/github/license/antennefrance/web-security-hub)](LICENSE)
[![DOI](https://img.shields.io/badge/DOI-10.5281%2Fzenodo.23122939-blue)](https://doi.org/10.5281/zenodo.23122939)

[![OpenSSF Best Practices](https://www.bestpractices.dev/projects/15681/badge)](https://www.bestpractices.dev/projects/15681)
[![Website: TIP](https://img.shields.io/badge/website-TIP-0F766E)](https://tip.co.jp/web-security-hub/)
[![Contributions welcome](https://img.shields.io/badge/contributions-welcome-2563EB)](CONTRIBUTING.md)

[![Release asset downloads](https://img.shields.io/github/downloads/antennefrance/web-security-hub/total?label=asset%20downloads)](https://github.com/antennefrance/web-security-hub/releases)
[![macOS Apple Silicon](https://img.shields.io/badge/macOS-Apple%20Silicon-000000?logo=apple)](https://github.com/antennefrance/web-security-hub/releases/latest)
[![Windows x64](https://img.shields.io/badge/Windows-x64-0078D4)](https://github.com/antennefrance/web-security-hub/releases/latest)
[![Documentation: English / Japanese](https://img.shields.io/badge/docs-English%20%2F%20Japanese-0F766E)](docs/training/README.ja.md)

[English README](README.md)

OWASP のリスク分類を基準にした、ローカル実行の Web セキュリティ診断・フォーム回帰テストツールです。テストケースの値生成はルールベースで行います。表示中の SAST 結果を明示許可のうえでレビューする任意のAIレビューアダプターを備えますが、テストケース生成やスキャン本体では使用しません。

## Web Security Hub の特長

- **すべて手元のマシンで動きます。** 検査・テストデータ・レポートはローカルに残り、任意の AI レビューを明示的に許可しない限りクラウドへ送信しません。
- **ZAP だけでは巡回できない画面も、ZAP のルールで検査。** 実際のブラウザがログインし、SPA や複数手順の業務画面をたどった通信を、ZAP の実績あるパッシブ・アクティブ検査ルールに渡します。デスクトップでも CI でも使えます。
- **検査をひとつの作業画面で。** サイトの巡回、フォームテストの生成と再実行、OWASP に沿った動的・静的検査、基準版・変更版・修正版の比較ができます。
- **次の行動につながる証拠。** 指摘はソースとルートに対応付けられ、SARIF や OpenVEX 草案として出力できます。MCP サーバーで、許可した範囲だけ AI アシスタントに結果を読ませられます。

![画面の流れ：サイト設定、テスト生成、ケース編集、回帰比較、動的スキャン、静的解析](docs/images/demo-ja.gif)

## アプリのダウンロード

| OS | インストーラー | 状態 |
|---|---|---|
| macOS / Apple Silicon | [DMG をダウンロード](https://github.com/antennefrance/web-security-hub/releases/download/desktop-v6.5.0/Web-Security-Hub_6.5.0_macos_arm64.dmg) | Developer ID 署名・Apple 公証済み |
| Windows / x64 | [セットアップをダウンロード](https://github.com/antennefrance/web-security-hub/releases/download/desktop-v6.5.0/Web-Security-Hub_6.5.0_windows_x64_setup.exe) | 未署名 |

[配布ファイルと SHA-256](https://github.com/antennefrance/web-security-hub/releases/tag/desktop-v6.5.0)。macOS Intel / Linux はソース版をご利用ください。

## デスクトップ版・ダブルクリック起動

[アプリ版と起動方法](docs/desktop/README.ja.md)。ソース版は macOS の `start.command`、Windows の `start.bat` から環境確認・必要な導入・開始画面へ進めます。従来の CLI も利用できます。Tauri のソースビルドにも対応しています。

## 画像付き研修・ハンズオン

初めての方は [日英の画像付きハンズオン](docs/training/README.ja.md) を参照してください。ローカルのサンプルサイト、変更・修正版の比較、講師用ガイド、再撮影・検証コマンドを同梱しています。起動後は「診断について」からブラウザー版も開けます。

## ドキュメント

- [利用マニュアル](docs/ja/USER_MANUAL.md)
- [仕様書](docs/ja/SPECIFICATION.md)
- [設計書](docs/ja/ARCHITECTURE.md)
- [詳細設計書](docs/ja/DETAILED_DESIGN.md)
- [画面設計書](docs/ja/SCREEN_DESIGN.md)
- [運用・安全管理手順](docs/ja/OPERATIONS.md)
- [多言語対応ガイド](docs/ja/LOCALIZATION.md)

## 起動

```sh
npm install
npx playwright install chromium
npm start
```

`http://localhost:4173` を開きます。

## 機能

- **ハイブリッド DAST** — Playwright が実ブラウザーで SPA・ログイン後画面・JSON シナリオを巡回し、同一オリジンの通信を収集します。ZAP を有効にすると、その通信を ZAP プロキシへ送って既存の Passive / Active Scan Rules も実行します。診断許可の確認が必須です。
- **Playwright シナリオ記録** — 設定済みログイン後にローカルの可視ブラウザーを開き、許可済みの操作をテストケース生成・再実行・DAST で共用する確認可能な保存シナリオへ変換します。パスワードは記録せず、その他の入力値も明示選択が必要です。
- **静的解析 (SAST)** — 指定したローカルソースツリーを解析し、動的コード実行、コマンド実行 API、SQL 文字列連結、秘密情報、TLS 検証無効化の兆候を検出します。`node_modules`、`.git`、ビルド成果物は除外します。
- **フォーム・回帰テストケース作成** — 同じ巡回・ログインシナリオからフォームを発見し、HTML 制約に基づく正常・境界・異常値をペアワイズで組み合わせます。Playwright spec、YAML、HTML レポートを出力します。
- **テストケース管理の基盤** — `site.config.json` の標準変数と `.env`（`SECRET_<NAME>`）のシークレット変数をシナリオステップ内で `{{NAME}}` トークンとして利用できます。`sites/<id>/shared-steps.json` に保存する共有ステップ群は `useSharedStep` ステップから参照でき、`sites/<id>/data/<name>.csv` のデータセットを指定するとシナリオを行ごとに繰り返すデータ駆動テストが行えます。サイトの整理用に `folder` / `labels` メタデータも追加しました。`core/scenario/*` と `/api/sites/:id/{variables,shared-steps,data-sets}` から利用できます。
- **シナリオステップの拡張** — `back`/`forward`/`reload` によるナビゲーション、`uncheck`、`setFile`（`sites/<id>/fixtures/` 配下に限定したアップロード）、`download`（`sites/<id>/downloads/` へ保存）に加え、`branch`（要素の有無・表示・テキストによるif/else分岐）と `loop`（指定回数の繰り返し）に対応しました。`core/scenario/siteScenario.js` で検証し、DAST シナリオ再生とテストケース生成の両方が共通の `core/scenario/stepExecutor.js` を通じて実行するため挙動が一致します。生成される `generated.spec.ts` にも同じロジックをインライン化しています。
- **クロスブラウザ・端末エミュレーション** — `site.config.json` の `browser.engine` で Chromium/Firefox/WebKit を切り替え（`npm install` で3エンジンとも導入）、`browser.device` で Playwright のデバイス定義（例: `"iPhone 14"`）によるビューポート/UA エミュレーションを適用できます。`browser.clientCert` でクライアント証明書も設定可能（パスフレーズは `.env` の `SECRET_CLIENT_CERT_PASSPHRASE`）。
- **認証セッションの保存（SSO・Google認証アプリ向け）** — `core/scenario/authSession.js` が可視ブラウザーを開き、人間が手動でログインします（Google等サードパーティの認証画面自体は意図的に自動操作しません）。ログイン後のCookie/localStorageを`sites/<id>/auth/storageState.json`に保存し、以降のクロール・探索はログイン済み状態から開始できます。ルート: `POST /api/auth-session/{start,stop,cancel}`。
- **探索的クロール** — `core/crawler/explorer.js` が同一オリジンのリンクを辿りつつ、フォーム外にある「破壊的操作らしくない」コントロール（ボタン・タブ・ドロップダウン等）を1つずつ独立した使い捨てタブでクリックし、状態が積み重ならないようにしながらスクリーンショットで画面遷移を地図化します。`<form>`内の要素、および送信/削除/ログアウト/購入等の日英キーワードにラベルが一致する要素はクリックせず「スキップ」として報告します（フォーム送信は一切行いません）。既存のフォームテスト・セキュリティ診断パイプラインの代替ではなく、網羅的な画面探索の補助です。実行: `GET /api/sites/:id/explore/run`（SSE）。結果: `/api/sites/:id/explore-sessions/:sessionId/explore-report.html`。
- **セルフヒーリング（ロケータ自動修復）** — `core/scenario/locatorStrategy.js` が、記録された各click/fill/check/selectステップに構造的な「修復ヒント」（tag・id・data-testid・name・role・aria-label・placeholder・text・class。値そのものは含まない）を保存します。実行時（`core/scenario/stepExecutor.js`）、主セレクタが数秒以内に見つからない場合、修復ヒントから導いたセレクタ候補を順に試し、それでも見つからなければ同じタグを持つ現在のページ上の要素を修復ヒントとの一致度でスコアリングして最も近いものを採用します。修復は無言では行わず、修復の都度 `🩹 セレクタ自動修復 <旧> -> <新>` をログ出力し、`healEvents`配列に記録します。どのセレクタが実際に効かなくなったかを実行結果（将来的にはレポート）で可視化し、テストが記録内容から静かにズレていくのを防ぎます。
- **AIアサーション（任意機能）** — `aiAssert`シナリオステップは、自然言語のアサーションをページのテキストスナップショット（表示テキストと操作要素のアクセシブルネーム／role）と照合します。`core/ai/assertionAdapter.js`の任意の外部AI CLIアダプターを使うため、設定されたAIサービスへページのテキストが送信される場合があります。既定では無効で、サイト単位で`site.config.json`の`ai.assertionsEnabled: true`を設定します。他のステップ種別は決定論的な処理です。アサーション失敗時は理由を添えてステップを失敗とし、結果をログと`aiAssertions`配列に記録します。
- **モバイル（iOS/Android）対応 — Appium経由** — `site.config.json`の`platform: "ios"|"android"`と`mobile`ブロック（`deviceName`・`platformVersion`・`app`または`bundleId`）を設定すると、Playwrightパイプラインの代わりに`core/mobile/*`が使われます。`appiumServer.js`がローカルのAppiumサーバーを起動し（このプロジェクト自身の`node_modules/.bin/appium`を使うため別途グローバルインストール不要）、`mobileSession.js`がWebdriverIOセッションをそこへ確立します（iOSはXCUITest、AndroidはUiAutomator2——ホスト側にXcodeまたはAndroid SDK＋起動中のシミュレータ/エミュレータ/実機は別途必要）。`mobileStepExecutor.js`が`mobileScenario.steps`で定義するWebdriverIOネイティブの小さめのステップ言語（`tap`・`fill`・`wait`・`waitForSelector`・`swipe`・`screenshot`・`loop`）を実行します。実行: `GET /api/sites/:id/mobile/run`（SSE）。

各検出結果には重要度、OWASP 分類、根拠、修正案を表示します。自動検出はレビューの補助であり、脆弱性の確定や安全性の保証ではありません。

コマンドラインや CI から許可済みの対象を診断する方法は、[CI での動的診断（ZAP）](#ci-での動的診断zap)を参照してください。

## CI での静的解析（GitHub Action）

push のたびにリポジトリを検査し、結果を GitHub のコードスキャン画面で確認できます。検査はワークフローの中で実行され、ソースコードを外部サービスへ送信しません。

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
          path: .          # 検査するフォルダー
          fail-on: high    # critical, high, medium, low, info, none
```

| 入力 | 既定値 | 意味 |
|---|---|---|
| `path` | `.` | 検査するフォルダー（リポジトリのルートからの相対パス） |
| `fail-on` | `high` | この重大度以上の指摘があればジョブを失敗にします。`none` は失敗にしません |
| `sarif-file` | `web-security-hub.sarif` | SARIF レポートの出力先 |
| `upload` | `true` | レポートをコードスキャンへアップロードします（`security-events: write` が必要） |

ソース版では、同じ検査を手元で実行できます。

```sh
npm run build:verifier
npm run static-scan -- ./src --sarif report.sarif --markdown report.md --fail-on high
```

終了コード：0＝`--fail-on` 以上の指摘なし、1＝指摘あり、2＝エラー。

## CI での動的診断（ZAP）

リリースのたびに、公開したステージング環境を検査できます。実際のブラウザがサイトを巡回し（必要なら ZAP 経由）、レポートを書き出して、パイプライン用の終了コードを返します。検査は、自分が管理するか明示的に許可を得たシステムに限ってください。

```sh
npm run build:verifier
# パッシブ：ブラウザはページを読むだけ
npm run dynamic-scan -- https://staging.example.com/ --json dynamic.json --markdown dynamic.md --fail-on high

# ZAP 経由（docker compose -f docker-compose.zap.yml up -d で起動）
npm run dynamic-scan -- https://staging.example.com/ --zap-url http://127.0.0.1:8090 --zap-proxy http://127.0.0.1:8090 --json dynamic.json
```

| オプション | 意味 |
|---|---|
| `--json`、`--markdown` | レポートを書き出す。Markdown は GitHub のジョブサマリーにそのまま使えます |
| `--fail-on` | この重大度以上の指摘があれば終了コード 1（既定 `high`、`none` は失敗にしない） |
| `--max-pages`、`--max-depth` | 巡回範囲の上限（最大 500 ページ・深さ 10） |
| `--scenario <file>` | ログインや業務手順の JSON シナリオ（画面と同じ形式） |
| `--zap-url`、`--zap-proxy` | ZAP の API とプロキシのアドレス。API キーは `WSH_ZAP_API_KEY` から読みます |
| `--zap-wait-minutes` | ZAP アクティブスキャンの待ち時間（1〜30 分） |
| `--active --confirm-authorized` | 検査用のリクエストを送り、ZAP があればアクティブスキャンも行う。本番ではなくステージングで |
| `--baseline <前回.json>` | 以前の `--json` レポートと比べ、新規と解消済みの指摘を一覧にする |
| `--fail-on-new-only` | `--baseline` と併用し、新しい指摘だけで失敗にする |

終了コード：0 は `--fail-on` 以上の指摘なし、1 はあり、2 はエラー。指摘は確認の手がかりであり、指摘がなくても安全の証明にはなりません。

## iOS アプリの検査（IPA）

配布前の iOS ビルドを検査します。`.ipa` ファイルは手元のコンピューターで読み取るだけで、どこにも送信しません。アプリのソースコードは不要です。

```bash
npm run ipa-scan -- MyApp.ipa --markdown ipa.md --sarif ipa.sarif --fail-on high
```

次の項目を検査し、指摘ごとに OWASP MASVS の分類と具体的な修正方法を示します。

- App Transport Security の例外（`NSAllowsArbitraryLoads`、平文 HTTP や TLS 1.0/1.1 を許可したドメイン）
- デバッグ可能なビルド（`get-task-allow`）と開発用のプッシュ通知環境
- バイナリの保護（PIE、スタック上の実行、スタック保護）
- アプリや同梱フレームワークに埋め込まれた資格情報（秘密鍵、AWS、Stripe、Slack、GitHub、制限のない Google API キー。レポートでは値を伏せます）
- 平文 HTTP の URL、検証環境や社内ネットワークの接続先、カスタム URL スキーム、Documents フォルダの共有
- 同梱された鍵ファイル、`.env`、Git の管理データ、ソースファイル、データベース

| オプション | 用途 |
|---|---|
| `--json`、`--markdown`、`--html`、`--sarif` | レポートを書き出す |
| `--fail-on` | この重大度以上の指摘があれば終了コード 1 にする（`critical`、`high`（既定）、`medium`、`low`、`info`、`none`） |

Ad Hoc または Development 署名のビルドを使ってください。App Store 版の実行ファイルは暗号化されているため、中の文字列は検査できません（レポートにその旨を表示します）。Xcode のアーカイブ内の `.app` は開発用に署名されているため `get-task-allow` が指摘されます。配布用に書き出してから検査してください。4 GB を超える ZIP64 形式には対応していません。この検査はアプリの中身を調べるもので、サーバーの応答は調べません。API は動的診断で確認してください。

デスクトップアプリでは **iOSアプリ（IPA）** を開き、`.ipa` ファイルの絶対パスを入力して **IPA を検査** を選びます。指摘は画面の表示言語で表示され、HTML・Markdown・JSON・SARIF のレポートが保存されます。

## iOS アプリの動的診断（シミュレータと ZAP）

起動中の iOS シミュレータでアプリを動かし、アプリとサーバーの間の通信を ZAP で記録して Passive Scan にかけます。対象は、開発チームから受け取ったシミュレータ用ビルド（`.app`）か、シミュレータにインストール済みのアプリです。許可を得たシステムだけを検査してください。

```bash
docker compose -f docker-compose.zap.yml up -d
npm run mobile-scan -- --device "iPhone 17" --app MyApp.app --scenario login.json \
  --host api.example.com --system-proxy --json mobile.json --markdown mobile.md
```

- コマンドは次の順に処理します。ZAP のルート証明書をシミュレータに信頼させる → ZAP の新しいセッションを開始する → Appium（XCUITest）でアプリを起動する → シナリオの手順を実行する → ZAP の Passive Scan の完了を待つ → レポートを書き出す。手順は `tap`、`fill`、`wait`、`waitForSelector`、`swipe`、`screenshot`、`loop` です。セレクタは WebdriverIO の書式で、たとえば `~loginButton` のように書きます。
- シミュレータは Mac のネットワーク設定を使います。`--system-proxy` を付けると、実行中だけ Mac の HTTP / HTTPS プロキシを ZAP に向けます。終了後は元の設定に戻し、失敗したときや Ctrl+C で止めたときも戻します。実行中は Mac の他のアプリの通信も ZAP を経由します。macOS が変更を拒否した場合は `sudo` がパスワードを求めます。設定を戻せなかった場合は、手動で戻すコマンドを表示します。`--system-proxy` を付けない場合は、プロキシを自分で設定してください。
- `--host` を指定すると、指摘を自社のサーバー（サブドメインを含む）に絞ります。`--host` で指定したのに ZAP が通信を観測できなかったホストは報告します。証明書ピンニングで ZAP の証明書が拒否されたか、シナリオがその通信まで進まなかったかのどちらかです。このコマンドはピンニングを回避しません。そうした API は、ピンニングを外した検査用ビルドか `npm run dynamic-scan` で検査してください。
- `--active --confirm-authorized` を付けると、続けて、アプリが通信した範囲内のサイトに ZAP の Active Scan を実行します。シミュレータには他のサービスの通信も流れるため `--host` の指定が必須です。攻撃的なリクエストを送るので、検証環境で実行してください。
- `--baseline` と `--fail-on-new-only` は、動的診断と同じく、以前の `--json` レポートとの差分を扱います。

必要なもの：Xcode をインストールした macOS と起動中のシミュレータ、ZAP 用の Docker。既定の経路からネットワークサービスを特定できない場合は、`--network-service` で指定してください。

CI 向けには [docs/examples/ios-app-scan.yml](docs/examples/ios-app-scan.yml) に GitHub Actions の例があります。IPA 検査（どのランナーでも可、SARIF をアップロード）と、macOS ランナーでのシミュレータ診断の両方を含みます。GitHub の macOS ランナーには Docker がないため、ZAP は Homebrew で入れます。ランナー上では `--system-proxy` がパスワードなしでネットワーク設定を変更できます。

## 検証機能

いずれも、内蔵サンプルまたは明示的に許可したローカル対象に対して実行し、結果は非公開のJSONとHTMLとしてこの端末に保存します。日英の画像付きガイドがあります。

### MCPサーバー

MCPに対応したAIアシスタントが、標準入出力を通じて、検証結果の参照、検証の開始、OpenVEXドラフトの準備を行えます。この端末の中で動き、起動時に許可したことだけを提供します。VEXドラフトの承認は、常に人が行います。[ガイド](docs/training/MCP.ja.md)を参照してください。

```sh
npm run build:verifier
node core/verifier/generated/cli/mcp.js --allow-run
```

### OpenVEX

検証の結果を[OpenVEX](https://openvex.dev/) v0.2.0の文書にします。証拠が状態を提案し、名前のあるレビュー担当者が決め、承認したドラフトだけを書き出します。何も見つからなかった検証だけで「影響なし」が作られることはなく、「影響なし」と「修正済み」は、理由を添えたレビュー担当者の判断として記録します。ドラフトと出力はこの端末に保存されます。[画像付きガイド](docs/training/VEX.ja.md)を参照してください。

### 遺伝的探索

3つの条件が同時にそろったときだけ違反になる架空のサンプルを探索します。候補の選択・交叉・突然変異を世代ごとに繰り返し、同じ候補は2回実行しません。別のセッションで独立に再実行して確認できたものだけを結果として数えます。固定ルール、遺伝的アルゴリズム、言語モデルを併用した方式を、同じ試行上限と固定したseedで比較できます。言語モデルは任意で、初期状態では使いません。デスクトップ版で使えるのはこの端末（127.0.0.1）で動くモデルだけです。外部サービスへの送信はコマンドラインからのみで、明示の許可フラグ、APIキーを保持する環境変数名、費用の上限が必要です。[画像付きガイド](docs/training/GENETIC.ja.md)を参照してください。

```sh
npm run verifier:run -- --genetic-fixture --mode changed
npm run verifier:run -- --genetic-compare
```

### ソース検証

SAST個別検出の解析、内蔵のソース・scope照合サンプル、明示許可したローカルJSON APIの検証に対応します。デスクトップ版からZAPを導入し、受動的な証拠を収集することもできます。[画像付きガイド](docs/training/SAST-MAPPING.ja.md)を参照してください。

### サンプル検証

内蔵サンプルの正常版・問題を入れた版・修正版を比較し、所有権、確認手順、入力境界を検証します。実行上限、取消、証拠の確認、HTMLレポートに対応します。[画像付きガイド](docs/training/VERIFIER.ja.md)と[検証機能ガイド](core/verifier/README.md)を参照してください。

```sh
npm run verifier:run -- --mode changed
```

## ZAP との統合

ZAP は本ツールが再実装しない成熟した検査エンジンです。本ツールは Playwright による認証済み探索・シナリオ再生を担当し、ZAP は収集済み通信への既存ルールによる検査を担当します。

ローカル ZAP を起動します（API は localhost にだけ公開されます）。

```sh
docker compose -f docker-compose.zap.yml up -d
```

画面で「ZAP の既存ルールで検査する」を選び、接続確認後に診断します。アクティブ検査は明示的な許可を得たステージング環境にのみ実行してください。終了時は `docker compose -f docker-compose.zap.yml down` を実行します。

`scenarioJson` にはログイン情報と `goto` / `click` / `fill` / `check` / `select` / `wait` ステップを渡せます。情報は保存せず、スキャン結果にも含めません。

## テストケースと脆弱性診断の併用

「テストケース作成」タブは、動的診断タブと同じ開始 URL・認証・シナリオを使用します。まず業務フローをシナリオ化してフォームの正常／境界／異常系を生成し、その後に同じフローを Playwright＋ZAP で巡回すると、画面から到達できない機能も回帰テストと脆弱性検査の両方に含められます。

## 安全な運用

診断対象は必ず自組織または明示的に許可を得た環境に限定してください。パッシブ診断はフォーム送信や侵入試行を行いませんが、テストケース実行と ZAP Active Scan は対象へリクエストを送信します。認証回避や DoS を目的とした検査は含みません。本番環境で実行する前に、ステージング環境で巡回範囲とページ数を小さく設定して影響を確認してください。 検出結果はレビューの手がかりです。何も検出されなくても、対象が安全であることの証明にはなりません。

## 関連するセキュリティーツール

同じ作者による、そのほかのセキュリティーツールです。[TIP](https://tip.co.jp/initiatives/)で公開しています。

| ツール | 内容 |
|---|---|
| [SecuLens](https://github.com/masahiroid/seculens) | SBOMの脆弱性、ライセンスポリシー、静的解析を確認するコマンドラインのセキュリティー診断。[Python版](https://github.com/masahiroid/seculens-python)と[PHP版](https://github.com/masahiroid/seculens-php)もあります。 |
| [SBOM Vulnerability Scanner](https://marketplace.visualstudio.com/items?itemName=masahirocom.sbom-vulnerability-scanner) | SBOMを生成し、既知の脆弱性を確認するVS Code拡張機能。 |
| [Codes Doctor](https://marketplace.visualstudio.com/items?itemName=masahirocom.codes-doctor) | セキュリティー、技術的負債、依存関係を含むコードの健全性をローカルで診断するVS Code拡張機能。 |
| [LLM Security Scanner](https://marketplace.visualstudio.com/items?itemName=masahirocom.llm-security-scan) | 外部入力やLLMの出力から、SQL・シェル・HTMLなどの危険な処理へ至る経路を見つけるローカルの静的解析ツール。 |
| [Model Audit Lite](https://github.com/masahiroid/model-audit-lite) | pickle形式の重みなど、Hugging Faceのモデルに含まれる任意コード実行のリスクを確認する軽量なCLI。 |
| [AgentDojo（日本語版）](https://github.com/masahiroid/agentdojo-ja) | LLMエージェントのプロンプトインジェクション耐性を調べる日本語のベンチマーク。 |
| [Agent Defense Radar](https://huggingface.co/spaces/masahiroid/agent-defense-radar) | 間接プロンプトインジェクションを理解し防御するための可視化ツール。モデルの比較とガード機能の実地テストができます。 |

## ライセンスと著作権

Copyright 2024–2026 Masahiro NAKATSUGAWA.

Web Security Hub は [Apache License 2.0](LICENSE) の下で配布します。著作権および帰属情報は [NOTICE](NOTICE) を参照してください。
