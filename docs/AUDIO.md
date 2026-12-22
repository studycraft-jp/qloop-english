# 音声の作り方（固定MP3）

2026年12月22日更新。将来の商用利用（広告・課金）に対応するため、全12,617本を商用利用可能な声へ1.3倍速・-16 LUFS正規化で再生成した。ライセンスと出典の詳細は [CREDITS.md](CREDITS.md) および [credits.html](../credits.html)。

## 使用モデル・エンジン一覧

| 役割 | エンジン・モデル | 版 / 識別 | ライセンス | モデルファイル・SHA-256 | 取得日・備考 |
|---|---|---|---|---|---|
| 英語・女性1（7,227本） | Piper TTS `en_US-ljspeech-medium` | `piper-tts 1.9.2` / HF commit `bae641d` | 学習データ: Public Domain（[MODEL_CARD](licenses/en_US-ljspeech-medium-MODEL_CARD.txt)）、配布リポジトリ: MIT | `en_US-ljspeech-medium.onnx`（63,531,379 B）<br>`6f52a751e2349abe7a76735eb09dc1875298c77ea2342ffd2fef79ff81b87f22`<br>`en_US-ljspeech-medium.onnx.json`（4,972 B）<br>`141d612cc0a95ed7efc1ca936b845c2364967f2e9217c5dbfcf69fc4d6c65860` | 2026-12-21取得（HF公式SHA-256と一致） |
| 英語・女性2（21本）<br>英語・男性1（354本）<br>英語・男性2（15本） | Kokoro-82M（通常版 fp32）<br>`af_heart` / `am_puck` / `am_fenrir` | `kokoro-onnx 0.6.1` / `model-files-v1.1` | Apache License 2.0（[ライセンス文](licenses/kokoro-APACHE-2.0.txt)） | `kokoro-v1.0.onnx`（325,532,387 B）<br>`7d5df8ecf7d4b1878015a32686053fd0eebe2bc377234608764cc0ef3636a6c5`<br>`voices-v1.0.bin`（28,214,398 B）<br>`bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d` | ローカル取得日時 2026-12-16（通常版fp32） |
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
- **日本語の読み上げ整形**: 各意味（`、／/;；` 区切り）の冒頭の `〜` / `～` と直後の助詞（`〜を`・`〜に`・`〜が` 等）を省略する既存ルールを適用。助詞のみで成り立つ語（例：`v2347` `〜まで` → `まで`）が空にならないよう後続文字がある場合のみ省略する。
- **話者割り当て（現行維持）**:
  - 単語（英）・Part 1・Part 2: `en_US-ljspeech-medium`
  - Part 3・4: セットの話者を `speakers` の順に割り当て（女性: `ljspeech` → `af_heart`、男性: `am_puck` → `am_fenrir`）
  - 模試: Part 1・2・4 は `ljspeech`、Part 3 は偶数行 `ljspeech`／奇数行 `am_puck`
  - 単語（日）: VOICEVOX Nemo 女声6（`style_id=10006`）

## ファイル構成・生成実績（2026-12-22）

| 範囲 | 置き場所 | 命名 | 対応表 | 件数 | 容量 |
|---|---|---|---|---:|---:|
| 単語（英） | `audio/en/` | `v001.mp3`〜 | `data/vocab-audio.json` | 5,000 | 22.79 MB |
| 単語（日） | `audio/ja/` | `v001.mp3`〜 | `data/vocab-audio.json` | 5,000 | 35.35 MB |
| Part 1 | `audio/p1/` | `ph001_0.mp3`〜 | `data/part1-audio.json` | 400 | 7.99 MB |
| Part 2 | `audio/p2/` | `l001_0.mp3`〜 | `data/part2-audio.json` | 1,215 | 23.86 MB |
| Part 3・4 | `audio/p34/` | `c301_0.mp3`、`t401_0.mp3`〜 | `data/part34-audio.json` | 705 | 30.47 MB |
| 模試 | `audio/mock/` | `m01-001_0.mp3`〜 | `data/mock-audio.json` | 297 | 9.77 MB |
| **合計** | | | | **12,617** | **130.23 MB** |

- 声別内訳: `ljspeech` 7,227本 / `am_puck` 354本 / `af_heart` 21本 / `am_fenrir` 15本 / `VOICEVOX Nemo 女声6` 5,000本（生成失敗 0件、欠け 0件、余り 0件）。
- 旧音声（lessac / amy / ryan / joe / VOICEVOX:No.7、149.03 MB）は公開確認完了までリポジトリ外バックアップに退避し、確認完了後に削除する。
