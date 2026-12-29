# 音声の作り方（固定MP3）

2026年12月28日更新。将来の商用利用（広告・課金）に対応するため、全12,617本を商用利用可能な声へ1.3倍速・-16 LUFS正規化で再生成した。ライセンスと出典の詳細は [CREDITS.md](CREDITS.md) および [credits.html](../credits.html)。

## 使用モデル・エンジン一覧

| 役割 | エンジン・モデル | 版 / 識別 | ライセンス | モデルファイル・SHA-256 | 取得日・備考 |
|---|---|---|---|---|---|
| 英語・女性1（8,201本） | Piper TTS `en_US-ljspeech-medium` | `piper-tts 1.9.2` / HF commit `bae641d` | 学習データ: Public Domain（[MODEL_CARD](licenses/en_US-ljspeech-medium-MODEL_CARD.txt)）、配布リポジトリ: MIT | `en_US-ljspeech-medium.onnx`（63,531,379 B）<br>`6f52a751e2349abe7a76735eb09dc1875298c77ea2342ffd2fef79ff81b87f22`<br>`en_US-ljspeech-medium.onnx.json`（4,972 B）<br>`141d612cc0a95ed7efc1ca936b845c2364967f2e9217c5dbfcf69fc4d6c65860` | 2026-12-21取得（HF公式SHA-256と一致） |
| 英語・女性2（41本）<br>英語・男性1（814本）<br>英語・男性2（27本） | Kokoro-82M（通常版 fp32）<br>`af_heart` / `am_puck` / `am_fenrir` | `kokoro-onnx 0.6.1` / `model-files-v1.1` | Apache License 2.0（[ライセンス文](licenses/kokoro-APACHE-2.0.txt)） | `kokoro-v1.0.onnx`（325,532,387 B）<br>`7d5df8ecf7d4b1878015a32686053fd0eebe2bc377234608764cc0ef3636a6c5`<br>`voices-v1.0.bin`（28,214,398 B）<br>`bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d` | ローカル取得日時 2026-12-16（通常版fp32） |
| 日本語（5,000本） | VOICEVOX Nemo 女声6（ノーマル） | `VOICEVOX Nemo 0.26.0` / `style_id=10006` | クレジット表記「VOICEVOX Nemo」で商用・非商用利用可（[公式利用規約](https://voicevox.hiroshiba.jp/nemo/term/)） | ローカルエンジン（`http://127.0.0.1:50121`）経由で合成 | 2026-12-21導入確認 |

## 生成設定（2026-12-22 全件再生成）

- **統合スクリプト**: [regenerate_all_audio.py](../scripts/regenerate_all_audio.py)
- **話速**: 全5声とも **生成時に 1.3倍速を指定**（後処理での倍速化なし）
  - Piper: `SynthesisConfig(length_scale=1 / 1.3)`
  - Kokoro: `kokoro.create(..., speed=1.3, lang="en-us")`
  - VOICEVOX Nemo: `audio_query` の `speedScale = 1.3`
- **音量正規化**: ffmpeg（`imageio-ffmpeg 0.8.2` 同梱）で `apad=pad_dur=0.4,loudnorm=I=-16:TP=-1.5:LRA=7` により約 **-16 LUFS** へ正規化し、元の長さ＋末尾 0.05 秒の無音にトリムしてモノラル MP3 エンコード。
  - 単語（`en` / `ja`）: 48 kbps（`en` 22.05 kHz / `ja` 24 kHz）
  - Part 1〜4・模試（`p1` / `p2` / `p34` / `mock`）: 64 kbps（Piper 22.05 kHz / Kokoro 24 kHz）
- **日本語の読み上げ整形**: 各意味（`、／/;；` 区切り）の冒頭の `〜` / `～` と直後の助詞（`〜を`・`〜に`・`〜が` 等）を省略する。助詞のみで成り立つ語（例：`v2347` `〜まで` → `まで`）が空にならないよう後続文字がある場合のみ省略する。例外と ID 別の上書きは下の「日本語の読み修正」を参照。
- **話者割り当て（現行維持）**:
  - 単語（英）・Part 1・Part 2: `en_US-ljspeech-medium`
  - Part 3・4: セットの話者を `speakers` の順に割り当て（女性: `ljspeech` → `af_heart`、男性: `am_puck` → `am_fenrir`）
  - 模試: Part 1・2・4 は `ljspeech`、Part 3 は偶数行 `ljspeech`／奇数行 `am_puck`（1人目が男性の8組は偶数行 `am_puck`／奇数行 `ljspeech`、話し手が男性の Part 4 は `am_puck`。対象はスクリプトの `MOCK_MALE_FIRST`・`MOCK_MALE_TALK`）
  - 単語（日）: VOICEVOX Nemo 女声6（`style_id=10006`）

## ファイル構成・生成実績（2026-12-29）

| 範囲 | 置き場所 | 命名 | 対応表 | 件数 | 容量 |
|---|---|---|---|---:|---:|
| 単語（英） | `audio/en/` | `v001.mp3`〜 | `data/vocab-audio.json` | 5,000 | 22.79 MB |
| 単語（日） | `audio/ja/` | `v001.mp3`〜 | `data/vocab-audio.json` | 5,000 | 35.35 MB |
| Part 1 | `audio/p1/` | `ph001_0.mp3`〜 | `data/part1-audio.json` | 400 | 7.99 MB |
| Part 2 | `audio/p2/` | `l001_0.mp3`〜 | `data/part2-audio.json` | 1,215 | 23.86 MB |
| Part 3・4 | `audio/p34/` | `c301_0.mp3`、`t401_0.mp3`〜 | `data/part34-audio.json` | 1,492 | 67.65 MB |
| 模試 | `audio/mock/` | `m01-001_0.mp3`〜 | `data/mock-audio.json` | 976 | 33.67 MB |
| **合計** | | | | **14,083** | **191.98 MB** |

- 声別内訳: `ljspeech` 8,201本 / `am_puck` 814本 / `af_heart` 41本 / `am_fenrir` 27本 / `VOICEVOX Nemo 女声6` 5,000本（生成失敗 0件、欠け 0件、余り 0件）。
- 12,617本の全件再生成のあとに、第4〜6回模試の291本と、第7〜10回模試の388本（`ljspeech` 340本・`am_puck` 48本）を同じ声・同じ設定で追加した。
- 2026-12-29に、追加した Part 3・4 の66セット（c368〜c400、t468〜t500）の337本（`ljspeech` 164本・`am_puck` 159本・`af_heart` 8本・`am_fenrir` 6本）を `generate_part34_add.py` で同じ声・同じ設定で作った。耳では未確認。
- 2026-12-29に、追加した Part 3・4 の100セット（c401〜c450、t501〜t550）の450本（`ljspeech` 218本・`am_puck` 214本・`af_heart` 12本・`am_fenrir` 6本）を `generate_part34_add.py` で同じ声・同じ設定で作った。本数・0バイトなし・既存の音声が変わっていないことを確認。音量は ebur128 の中央値 -17.4 LUFS（既存の Part 3・4 の1,042本も同じ）。音声認識で台本と突き合わせたが、耳では未確認。
- 旧音声（lessac / amy / ryan / joe / VOICEVOX:No.7、149.03 MB）は公開確認完了までリポジトリ外バックアップに退避し、確認完了後に削除する。

## 単語の音声のまとめ（2026-12-29）

単語の英語・日本語・例文は、それぞれ10語を1ファイル（語の間は無音0.3秒、64 kbps）にまとめ、`audio/vocab/` の1,500ファイルにした。下の表の単語の本数は、まとめる前の録音の数。作り直し方は CLAUDE.md の「単語の音声」。

## 英語の読み上げ用の置き換え（2026-12-28）

`scripts/speech_text.py` で、合成する直前の文だけを置き換える（`data` の文は変えない）。`Ms.` は「エム・エス」と読まれるので `Miz`、`555-0142` の形の電話番号はハイフンが「dash」と読まれるので1桁ずつの英単語にする。`regenerate_all_audio.py` で使う。このとき問題・模試31本と単語の例文25本（`Ms.`）、模試2本（電話番号）を作り直した。

単語の例文（5,000本）は `ljspeech` で作る。下の本数表には含まない。

## 内容を直した問題の声（2026-12-28）

内容を直したときに `af_heart` で作っていた371本（Part 1 の `ph037`・`ph041`・`ph081`、模試 `m05-001`、Part 2 の84問、`t430`、模試 Part 3 の女性のせりふ8組、単語 `v2865`）を、同じ文のまま `en_US-ljspeech-medium` で作り直した。`af_heart` は Part 3・4 の2人目の女性だけに使う（この時点で21本）。

## 日本語の読み修正（2026-12-22）

単語の日本語意味音声72語を修正対象にし、72本を再生成した（内容が変わったのは71本。`v4783` は旧テキストと解析結果が同じため、ファイルも一致）。内訳は整形規則の改訂で解消13件、ID別上書き59件。

- **整形規則（`clean_ja_meaning`）の改訂**
  - 「〜できる／できない／では…／でない…／である…／にもかかわらず／とは…」で始まる断片と「〜よりも」だけの断片は、助詞を残す。
  - 英字を含む括弧は括弧ごと除く（大文字略語だけなら残す。「…」内に日本語があればそれは残す）。注記の括弧（米・英・形・集合的・原料・範囲）と、「〜」「…」で始まる括弧も除く。それ以外の語義の括弧は中身を読む。
  - 「…＋助詞」と残った「…」を除く。
- **上書き表**: `scripts/vocab_ja_overrides.json`。`text` が読み上げ用テキスト、`pause` は休止秒数（話速をかける前の値。`v411` のみ 0.52）。`meaning` が作成時と違うと生成がエラーになる。`v4869`（過去最高値）は現行の読みが正しいので入れない。`v4256` の「町区」は現行の読みのまま。
- **対象指定**: `--ids` / `--id-file`（`--section vocab_ja` 専用）。今回の対象一覧は `scripts/vocab_ja_fix_ids.txt`。
- **検証**: 72語の `audio_query` の kana が監査の想定と一致（72/72）。全 `audio/` 12,908本の SHA-256 を前後比較し、変化は上記71本だけ。固定テストは `python scripts/test_clean_ja_meaning.py`。無音長（`silencedetect`、-40dB）は `v411` 約0.41秒、`v4783` 約0.37秒。アクセントや聞こえ方の試聴はしていない。
- **生成方法**: CLAUDE.md の「単語の音声」を参照。
