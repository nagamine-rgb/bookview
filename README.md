# BookView

PDF・EPUB・ZIP/CBZ・画像フォルダを読める Windows 用ブックビューアです。AI（Gemini / Claude / OpenAI / OpenAI互換）に、読んでいる本について質問できます。

## 主な機能

- **本棚**：本のフォルダを登録すると、中の本が表紙付きで一覧表示されます（サブフォルダごとに整理、検索、並べ替え）
- **形式**：PDF、EPUB（縦書き・固定レイアウト対応）、ZIP/CBZ（Shift_JIS のファイル名も対応）、JPG/PNG/BMP/GIF/WebP、画像の入ったフォルダ
- **読み方**：右綴じ・左綴じの切り替え、見開き（表紙を単独で表示）、拡大縮小、全画面表示、目次、サムネイル一覧
- **しおり**：フォルダで分類、メモの追加、すべての本のしおりを横断して検索
- **AIチャット**（画面右側）：表示中のページや本全体について質問、要約、翻訳、解説
- **画像検索**：表示中のページ画像をコピーして Google レンズを開きます
- **NotebookLM**：本のファイルの場所と NotebookLM を開き、会話をコピーできます
- PDF / EPUB / CBZ をダブルクリックすると、このアプリで開くように設定できます

## インストール

1. [Releases](../../releases) から `BookView_x.x.x_x64-setup.exe` をダウンロードします
   （Releases にない場合は [Actions](../../actions) の最新の実行結果にある `BookView-windows` からダウンロードできます）
2. ダウンロードしたファイルを実行します
   - 「Windows によって PC が保護されました」と表示されたら、「詳細情報」→「実行」を選びます（署名していないアプリのため表示されます）

## AI の設定

1. 右上の「AI設定」（本を開いているときは AI 欄の ⚙）を開きます
2. 使いたいサービスの API キーを入力し、「接続テスト」を押します
   - Gemini: https://aistudio.google.com/apikey
   - Claude: https://console.anthropic.com/settings/keys
   - OpenAI: https://platform.openai.com/api-keys
   - LM Studio や Ollama などは「OpenAI互換」にサーバーのアドレス（例: `http://localhost:1234/v1`）を入力します
3. 「一覧を取得」を押すと、そのサービスで使えるモデルが AI 欄のモデル選択に表示されます

API キーと読書データは、このPCのアプリ用フォルダ（`%APPDATA%\com.nagamine.bookview`）にだけ保存されます。AI 機能の料金は、各サービスの API 料金がかかります。

## 開発

- フロントエンド: `web/`（HTML / JavaScript。ビルド不要）
- アプリ本体: `src-tauri/`（Tauri 2 / Rust）
- `main` に push すると GitHub Actions が Windows 用インストーラーを作ります。`v*` のタグを付けると Releases に公開されます

ローカルでビルドする場合（Windows）:

```
npm install -g @tauri-apps/cli@2
tauri build
```
