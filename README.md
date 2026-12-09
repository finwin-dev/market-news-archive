# Market News Archive (`market-news-site`)

マーケットブリーフィングおよびクリプト見解ダイジェストを閲覧・検索するための静的 Web アプリケーション（GitHub Pages 向け）です。

## 特徴

- **ビルド不要の ES Modules 構成**: 機能別に `js/` 配下へ分割しており、GitHub Pages でそのまま動作します。
- **多層防御セキュリティ**: ホワイトリスト方式の DOM サニタイザ（`js/sanitize.js`）＋厳格な CSP（`index.html`）＋GAS のデータ専用同期。
- **月別チャンク対応**: GAS が生成する `posts/index.json`（v2 形式）と `posts/YYYY-MM.json` を検証済みキーのみで安全に読み込みます（旧 `posts/articles.json` へのフォールバックにも対応）。
- **閲覧機能**: セクション／カテゴリ絞り込み、未読・保存管理（`localStorage`）、1日まとめタイムライン、自動目次、検索ハイライト、ダークモード、文字サイズ切替。

## ローカルプレビュー

ES Modules と `fetch('posts/...')` を使用するため、`file://` ではなくローカル HTTP サーバー経由で開いてください。

```bash
python3 -m http.server 8000
# ブラウザで http://localhost:8000/ を開く
```

## テスト実行

Node.js 18 以上の標準テストランナーでセキュリティ・単体テストを実行できます（外部パッケージ不要）。

```bash
npm test
# または: node --test tests/security.test.mjs
```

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
