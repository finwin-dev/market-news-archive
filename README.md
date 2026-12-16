# Market News Archive (`market-news-site`)

マーケットブリーフィングおよびクリプト見解ダイジェストを閲覧・検索するための静的 Web アプリケーション（GitHub Pages 向け）です。

## 特徴

- **ビルド不要の ES Modules 構成**: 機能別に `js/` 配下へ分割しており、GitHub Pages でそのまま動作します。
- **多層防御セキュリティ**: ホワイトリスト方式の DOM サニタイザ（`js/sanitize.js`）＋厳格な CSP（`index.html`）＋GAS のデータ専用同期。
- **月別チャンク対応**: GAS が生成する `posts/index.json`（v2 形式）と `posts/YYYY-MM.json` を検証済みキーのみで安全に読み込みます（旧 `posts/articles.json` へのフォールバックにも対応）。
- **軽量インデックスと遅延ロード**: まず本文なしの `data/index.json` で一覧を即時表示し、本文（`html` / `plainText` / `summary`）は必要になった月の `posts/YYYY-MM.json` だけを遅延取得します。未ロード月の本文検索・ティッカー・トレンドタグも、該当月の取得後に反映されます。記事は常に ISO 日付（`date`）の降順、次に `updated` の降順で並びます（`title` では並べません）。
- **市況バナー**: `data/market_regime_daily.json`（任意・GAS 同期の対象外）があれば市況サマリーを表示します。無い・不正な場合は何も表示しません。
- **閲覧機能**: セクション／カテゴリ絞り込み、未読・保存管理（`localStorage`）、1日まとめタイムライン、自動目次、検索ハイライト、ダークモード、文字サイズ切替。

## 運用スケジュール（JST）

記事データは Gemini のスケジュール実行で生成され、GAS 同期（15分おき）でリポジトリへ反映されます。

| 配信 | 実行時刻 | 曜日 | ファイル名の例 |
| --- | --- | --- | --- |
| 朝ブリーフィング | 08:00 | 月〜土 | `YYYY-MM-DD_0800_朝ブリーフィング` |
| クリプト見解ダイジェスト | 12:30 | 毎日（条件発火） | `YYYY-MM-DD_1230_クリプト見解ダイジェスト.json` |
| 夕ブリーフィング | 19:00 | 月〜金 | `YYYY-MM-DD_1900_夕ブリーフィング` |
| 週次まとめ | 19:00 | 日 | `YYYY-MM-DD_1900_週次まとめ.json` |
| 市況レジーム（`publish_market_regime.ps1`） | 07:30・18:30 | — | `data/market_regime_daily.json` |

## ローカルプレビュー

ES Modules と `fetch('posts/...')` を使用するため、`file://` ではなくローカル HTTP サーバー経由で開いてください。

```bash
python3 -m http.server 8000
# ブラウザで http://localhost:8000/ を開く
```

## テスト実行

Node.js 20.11 以上（GitHub Actions CI は Node 22）の標準テストランナーでセキュリティ・単体テストを実行できます（外部パッケージ不要）。

```bash
npm test
# 個別実行: node --test tests/security.test.mjs
#           node --test tests/lazy-sort.test.mjs
```

`npm test` は `package.json` の `node --test "tests/*.test.mjs"` を実行し、`tests/` 配下の全スイートを自動でカバーします（GitHub Actions CI も同じコマンドを実行）。

- `tests/security.test.mjs`: セキュリティ・単体テスト
- `tests/lazy-sort.test.mjs`: 日付降順ソート（#2）・遅延ロード時の検索／ティッカー／トレンドタグ（#3）
- `tests/storage.test.mjs`: `localStorage` 読み書き遮断時の耐性（#4）
- `tests/pwa.test.mjs`: PWA マニフェスト・アイコン・`manifest-src 'self'` CSP 検証（#5）
- `tests/sanitize.test.mjs`: `js/sanitize.js` の XSS ペイロード実行テスト（#6）
- `tests/chunk-fetch.test.mjs`: チャンク取得のキャッシュキー固定・同時実行数制御・失敗クールダウン
- `tests/ci-workflow.test.mjs`: CI ワークフローの最小権限・SHA 固定ガード
- `tests/ticker-compat.test.mjs`: 4列表・ドル記号なし表記でのティッカー抽出とダイジェスト（12:30）／週次（19:00）の表示・並び順（#18）

## GAS 同期のセットアップ（5ファイル構成・記事データ専用）

GAS プロジェクト `market-news-archive-sync` は以下の 5 ファイルで構成されています。

- `Config.gs`: リポジトリ設定・トークン取得（スクリプトプロパティ `GITHUB_TOKEN`）
- `Main.gs`: 定期実行 `syncDriveToGitHub()`（記事データ専用）および手動用 `syncSiteAssetsManual()`
- `GitHubGitApi.gs`: Git Data API によるアトミックコミット
- `DriveCollector.gs`: Drive 記事収集（`gas-sync/DriveCollector.gs` でハードニング済み）
- `MarkdownConverter.gs`: Markdown→HTML 変換（`gas-sync/MarkdownConverter.gs` でハードニング済み）

### トークンとトリガーのルール

1. GitHub で **Fine-Grained Personal Access Token** を作成します（対象: `finwin-dev/market-news-archive` のみ、権限: `Contents: Read and write` のみ）。
2. GAS の「プロジェクトの設定」→「スクリプト プロパティ」に `GITHUB_TOKEN` として保存します。
3. 時間主導型トリガー（15分おき）には **`syncDriveToGitHub` のみ** を設定してください。

## デプロイ運用ルール

- **記事データ（`posts/index.json`, `posts/YYYY-MM.json`）**: GAS が Google Drive のアーカイブフォルダから自動更新します。
- **サイト本体（`index.html`, `style.css`, `js/*`）**: ローカルで `npm test` 後に `git pull --rebase origin main && git push` でデプロイしてください（GAS の定期コミットと競合しないよう rebase を推奨）。
- バックアップフォルダ（`_backup_*/`）や旧 `app.js`、`gas-sync/` は公開リポジトリに含めないよう注意してください。

セキュリティ設計の詳細は `docs/SECURITY.md`、AI エージェント向け開発ガイドは `AGENTS.md` を参照してください。
