# Q Loop English（TOEIC学習PWA）

**作業前に `docs/TASKS.md` を読むこと。自分の担当以外は変更しないこと。**

> このファイルと `AGENTS.md` は同じ内容に保つ。どちらかを変えたら、もう一方も同じように変えること。
> （Claude Code は `CLAUDE.md`、Codex と Antigravity は `AGENTS.md` を読む）

## 概要

- 個人用の無料TOEIC学習アプリ。サーバー・ログイン・課金なし。iPhoneのホーム画面に追加して使うPWA。
- 公開URL：https://studycraft-jp.github.io/qloop-english/ （GitHub Pages、`main` の直下を公開）
- ビルド不要。素のHTML／CSS／JavaScript（ES Modules）。外部ライブラリは使わない。
- 画面はすべて日本語。文言を変えるときは、既存の言い回し（です・ます調、短い案内文）に合わせる。

## ファイル構成

```
index.html / manifest.webmanifest / sw.js
css/style.css            共通CSS（赤×紺、白無地、LINE Seed JP、ダークモード対応）
js/app.js                タブ切替、data/*.json の読み込み
js/storage.js            localStorage の読み書き（load / save / getSettings）
js/srs.js                間隔反復（箱0〜5）
js/speech.js             読み上げ（Web Speech API）
js/vocab.js, vocablist.js   単語帳（フラッシュカード）、単語一覧
js/quiz.js, setquiz.js      4択の共通部品（単問／セット問題）
js/segview.js, trhtml.js     パート切替ボタン付きの画面、訳の表示部品
js/reading.js, part5.js, part6.js, part7.js          リーディング
js/listeningtab.js, listening.js, part1.js, part34.js リスニング
js/stats.js              記録タブ、設定、バックアップ
data/*.json              単語・問題（vocab / part1 / part5 / part6 / part7 / part34 / listening）
img/p1/                  Part 1 の写真（出典は data/part1.json に記載）
```

## 守ること

- **localStorage のキーは `toeic.` で始まる。** 主なキー：`srs`、`wrong`、`log`、`genre`、`flag`、`settings`、`ui.reading`、`ui.listening`。バックアップの書き出し・読み込みは `toeic.*` を丸ごと扱う。キーを増やすときは、共通の保存の仕組みを使う。
- **既存の学習履歴を消さない。** キー名や形を変えるときは、古いデータの移行を必ず付ける。
- **`sw.js` の `VERSION`：** `js/`、`css/`、`index.html`、アイコンを変えたら、`'v10'` → `'v11'` のように必ず上げる。上げないと、iPhone に古いアプリが残る。`data/*.json` だけの変更なら上げなくてよい。新しい JS ファイルは `sw.js` の `FILES` にも追加する。
- **データの `id` は変えない。** 学習記録と結びついている（単語は `v001`〜、Part 5 は `p001`〜など）。追加するときは、続きの番号を使う。
- 単語・問題は、オリジナルの例文・例題にする。市販の問題集や公式問題の文を写さない。
- 公開リポジトリなので、APIキー、トークン、個人のメールアドレス、本名、学校名をコード・データ・コミットメッセージに入れない。コミットのメールは、GitHub の noreply アドレスを使う。
- **Part 7 の `evidence`（本文の根拠フレーズ）：** `data/part7.json` の設問に、本文から逐語で切り出した短いフレーズを入れる。解説画面で該当文がハイライトされる。フレーズは、その資料の本文（1行＝1段落）のうち**ちょうど1行**にだけ含まれること。主旨・NOT・複数段落にまたがる設問は付けない。問題を追加・本文を直したら `python scripts/check_part7_evidence.py` を実行し、エラーが 0 件であることを確認する（`-v` で未指定の設問も見られる）。
- **問題追加時の `choices_ja` と対訳対応：** Part 1〜7 の問題を追加するときは、解説画面で全選択肢の下に訳を出すため、必ず `choices` と同じ数の日本語訳配列 `choices_ja` を付ける（模試は各選択肢オブジェクトの `ja`）。また、本文・スクリプトの和訳（`translation_ja` / `script_ja` / 模試の `translation`）は解説画面で1文ずつ対訳表示するため、英文と段落数・文数（Part 3 は `／` 区切りの話者ターン数）を揃える。
- `main` に直接コミットしない。`docs/TASKS.md` のブランチ名で作業する。

## 学習データの保存

`js/storage.js` の共通関数を使う。キー指定は `toeic.` を除いた名前（例：`settings`）。学習データを画面から直接 `localStorage` に書き込まない。キー一覧・関数の使い方・データ移行は **`docs/STORAGE.md`**（保存まわりを触るときだけ読む）。

## 作業の進め方（使用量の節約・引き継ぎ）

- `data/*.json` は大きいので丸ごと読まない。形は `docs/samples/*.json`（各1件）で確認する。件数や重複の確認・変換・ID採番は、スクリプトを書いてローカルで実行する。
- 1タスク＝1セッション。別の機能に移るときは新しいセッションにする。
- レビューは `git diff` だけを見て行う。実装と別のツールに頼む。
- 終わるとき・ツールを切り替えるときは `docs/HANDOFF.md` を最新に上書きする（5〜10行、履歴は残さない）。

## 固定 MP3 音声（問題・単語・模試を追加したとき）

- 英語（Part 1〜4・模試・単語）は Piper TTS（MIT・無料・ローカル実行）、日本語（単語聞き流し）は VOICEVOX Nemo 女声6（`style_id=10006`・要クレジット表記「VOICEVOX Nemo」）で事前生成した MP3 を `audio/` と `data/*-audio.json` に配置している。
- **未生成の ID があっても壊れない**：`data/*-audio.json` に未登録の ID は自動でブラウザの音声合成（Web Speech API）にフォールバックする。
- 問題・模試・単語を追加したあと、以下をローカル実行すると **未生成の ID だけ自動で差分生成** される（`data/*.json` と `audio/` のみの追加なら `sw.js` の `VERSION` は上げなくてよい）：
  - Part 1：`python scripts/generate_part1_mp3.py all`
  - Part 2：`python scripts/generate_part2_mp3.py all`
  - Part 3・4：`python scripts/generate_part34_mp3.py all`
  - 模試：`python scripts/generate_mock_mp3.py all`
  - 単語（英語）：`python scripts/generate_vocab_en_mp3.py all`
  - 単語（日本語）：下の「単語の日本語音声」の手順を使う（`generate_vocab_ja_voicevox.py` は旧い声 No.7 用なので**使わない**）

### 単語の日本語音声

- 声と設定：VOICEVOX Nemo 女声6（`style_id=10006`）、1.3倍速、-16 LUFS、モノラル MP3 24kHz 48kbps。VOICEVOX Nemo エンジン（`http://127.0.0.1:50121`）を起動しておく。
- 生成は `scripts/regenerate_all_audio.py`。**必ず ID を指定**して、直す・追加する語だけを作る（指定しないと全5,000本が対象になる）。
  1. 対象確認：`python scripts/regenerate_all_audio.py --section vocab_ja --ids v001,v002 --dry-run`（ファイルで渡すなら `--id-file <ファイル>`）
  2. 生成：同じ指定で `--dry-run` を外し、`--out-dir <空のフォルダ>` を付ける
  3. できた `ja/*.mp3` を `audio/ja/` にコピーする。新しい ID は `data/vocab-audio.json` にも登録する（このスクリプトは書き換えない）
- 読み間違いは `scripts/vocab_ja_overrides.json`（ID別：`word`・`meaning`・読み上げ `text`・任意の休止秒数 `pause`）で直す。表示用の `meaning` は変えない。`meaning` を変えた語は上書き表も見直す（食い違うと生成がエラーになる）。
- 整形規則を変えたら `python scripts/test_clean_ja_meaning.py` を実行する（上書きの件数もテストしているので、増やしたら件数を直す）。

## 動作確認

```
python -m http.server 8000
```

ブラウザで `http://localhost:8000` を開く（`file://` では JSON を読めない）。Service Worker が古い版を返すことがあるので、確認前に Ctrl+Shift+R か、別のポート番号を使う。確認が終わったら、サーバーは自分で止める。
