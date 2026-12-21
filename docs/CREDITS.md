# Q Loop English の出典とクレジット

2026年12月16日確認。対象はローカルの `origin/main`（`22d5d05`）。公開サイトの配信内容との同一性は未確認。

## 単語と問題

- 単語5,000語は「TOEICでよく出る」という指示で、品詞・分野ごとにAI（サブエージェント）が生成し、重複除去・整形した。外部の単語リストは読み込んでいない。特定の単語帳の並び順はなぞっていない。根拠はClaude Code担当者の報告（2026年12月16日の確認依頼）と、収録結果の [vocab.json](../data/vocab.json)。
- 2026年12月14日までのClaude Code担当分は、担当者報告によれば教材を読み込まずオリジナル生成。Part 2の初期200問の収録履歴は `54dbb3b`、`58cdc21`、`70acb7c`。Part 3・4の134セットは `e23e8f1`、`6068663` で収録され、両コミットにClaudeの共同著者記録がある。設問・選択肢・スクリプトへの訳の追加は `322a5ea`。
- Part 2の残り50問（l201〜l250）は `8de337d`。作業の引き継ぎではAntigravity担当。このコミットに含まれるのは [listening.json](../data/listening.json) の変更で、執筆時に開いた資料名・サイト・既存問題の範囲は未確認。
- 第1回ハーフ模試100問はCodexが新規作成した（`4403ed4`、[mock01.json](../data/mock01.json)）。依頼は、市販・公式教材からの転載や模倣を禁じ、既存CC確認済み写真から新しい問題を作るものだった。Part 1の3問では既存の ph008・ph041・ph099 の写真と出典を参照した。既存のPart別データは重複確認にも使用した。作業記録から具体的に確認できた参照先は上記。公式教材・市販教材・外部サイトを実際に開いたことを示す記録は確認できず、それらを一切開かなかったかは未確認。

## Part 1の写真

Wikimedia Commonsから採用した100枚。写真ごとの作品名、作者表示、ライセンス、原典URLは [part1.json](../data/part1.json) の `credit` に記録している。演習では [part1.js](../js/part1.js) と [credit.js](../js/credit.js) が作者・版ごとのライセンスURLリンク・原典リンクを表示する（CC 2.0/3.0 は解答後・一覧で作品タイトルも表示）。写真はアプリ用に幅640pxへ縮小しており、CC BY / CC BY-SA 写真すべてに縮小表示を統一明記した（CC BY-SA 写真は改変画像の同一条件共有も明記）。利用者向けの一覧ページは [credits.html](../credits.html)。

| credit.license の集計 | 枚数 |
|---|---:|
| CC BY-SA 4.0 | 41 |
| CC BY 2.0 | 26 |
| CC0 | 16 |
| CC BY-SA 2.0 | 5 |
| CC BY-SA 3.0 | 4 |
| CC BY 4.0 | 3 |
| Public domain | 3 |
| CC BY 3.0 | 2 |

ph098 は「Allentown Project 042」。原典の説明に英語版からの初回投稿者として Chrisking の名があり、権利者によるライセンス表示を伴う。帰属名として Chrisking を採用した。[Wikimedia Commons の原典](https://commons.wikimedia.org/wiki/File:Allentown_Project_042.jpg)

### 模試専用 Part 1 写真（`img/mock/`）

通常演習（`img/p1/`）とは重複しない Wikimedia Commons の CC0 写真を縮小（高さ約640px・幅960px）して採用し、各模試 JSON の `credit` に記録している。

- **第2回ハーフ模試（[mock02.json](../data/mock02.json)）**
  - `img/mock/m02_p1_01.jpg`: `File:Desks in an open office space (Unsplash).jpg` / Crew crew / CC0 / [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Desks_in_an_open_office_space_(Unsplash).jpg)
  - `img/mock/m02_p1_02.jpg`: `File:Library Books Bookshelves (Unsplash).jpg` / Davide Cantelli cant89 / CC0 / [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Library_Books_Bookshelves_(Unsplash).jpg)
  - `img/mock/m02_p1_03.jpg`: `File:Fruits and Vegetables (Unsplash).jpg` / Peter Feghali peterf / CC0 / [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Fruits_and_Vegetables_(Unsplash).jpg)
- **第3回ハーフ模試（[mock03.json](../data/mock03.json)）**
  - `img/mock/m03_p1_01.jpg`: `File:Street Fruit Seller at work (Unsplash).jpg` / Igor Ovsyannykov igorovsyannykov / CC0 / [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Street_Fruit_Seller_at_work_(Unsplash).jpg)
  - `img/mock/m03_p1_02.jpg`: `File:Conference room behind glass (Unsplash).jpg` / Crew crew / CC0 / [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Conference_room_behind_glass_(Unsplash).jpg)
  - `img/mock/m03_p1_03.jpg`: `File:Reading room (Unsplash).jpg` / Samuel Zeller samuelzeller / CC0 / [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Reading_room_(Unsplash).jpg)

## 英語音声

固定MP3はPiperで事前生成する。Part 1・2はlessac、Part 3・4は下記4話者、模試はlessacとryanを使用する設定。根拠は [Part 1](../scripts/generate_part1_mp3.py)、[Part 2](../scripts/generate_part2_mp3.py)、[Part 3・4](../scripts/generate_part34_mp3.py)、[模試](../scripts/generate_mock_mp3.py) の生成スクリプト。単語英語5,000件は `85ec333` の `generate_vocab_en_mp3.py` がlessacを指定し、`3a388d7` で追加完了。

旧 [rhasspy/piper のライセンス](https://github.com/rhasspy/piper/blob/master/LICENSE.md) はMIT。確認時のローカルPythonの `piper-tts 1.9.2` のパッケージ表記はGPL-3.0-or-later。収録時のエンジンの正確な版・モデルファイルのハッシュは未確認。スクリプトの取得先はモデル配布元の可変の `main`。

| 使用モデル | 配布元のモデルカードで確認できる学習データの条件 |
|---|---|
| [en_US-lessac-medium](https://huggingface.co/rhasspy/piper-voices/blob/main/en/en_US/lessac/medium/MODEL_CARD) | Lessac Blizzard 2013。[研究用データの個別契約](https://www.cstr.ed.ac.uk/projects/blizzard/2013/lessac_blizzard2013/license.html)を参照。 |
| [en_US-amy-medium](https://huggingface.co/rhasspy/piper-voices/blob/main/en/en_US/amy/medium/MODEL_CARD) | [MycroftAI/mimic3-voices](https://github.com/MycroftAI/mimic3-voices) を参照。対応する個別ライセンスは未確認。 |
| [en_US-ryan-medium](https://huggingface.co/rhasspy/piper-voices/blob/main/en/en_US/ryan/medium/MODEL_CARD) | RyanSpeech、CC BY-NC-SA 4.0。 |
| [en_US-joe-medium](https://huggingface.co/rhasspy/piper-voices/blob/main/en/en_US/joe/medium/MODEL_CARD) | 学習データ欄にCC0の記載。 |

上表の根拠は各カードのDataset欄。生成に使用した各モデル重み自体の個別許諾、生成MP3の再配布に適用される条件は未確認。

## 日本語音声

単語の日本語音声は **VOICEVOX:No.7**（ノーマル、speaker 29）。[生成スクリプト](../scripts/generate_vocab_ja_voicevox.py) と [利用規約ページのクレジット](../terms.html) で確認した。現行の表記は個人の非商用利用について公式が指定する文字列と一致する。商用利用はNo.7の条件を参照。[VOICEVOX音声モデル規約](https://github.com/VOICEVOX/voicevox_vvm/blob/main/TERMS.txt)・[No.7公式利用規約](https://voiceseven.com/)・[VOICEVOXソフトウェア利用規約](https://voicevox.hiroshiba.jp/term/)

[Azure Speech用スクリプト](../scripts/generate_vocab_ja_mp3.py) は存在する。導入コミット `9fa40d5` 時点の `audio/ja` は0件。対象版の全5,000ファイルのGit blobを、VOICEVOX生成と記録されたコミットと照合した。内訳は `4ae59f3` の10件、`dc01e73` の1,990件、`7e84ae7` の2,000件、`604927b` の1,000件。Azure製として収録されたファイルは履歴上0件。

## フォント、ライブラリ、ロゴ

- 表示フォントには **LINE Seed JP**（© LY Corporation、[SIL Open Font License 1.1](../fonts/OFL.txt)）を使用している。外部CDNは使用せず、アプリおよび問題データで使用する文字セット（2,815文字）にサブセット化した WOFF2（Bold / ExtraBold の2ウェイト）を [fonts/](../fonts/) にローカル同梱し、`sw.js` でオフラインキャッシュする。
- [style.css](../css/style.css) の `--f-body` は `"LINE Seed JP",system-ui,-apple-system,"Hiragino Sans","Yu Gothic UI",Meiryo,sans-serif`。
- ブラウザで動くアプリ本体は素のHTML・CSS・JavaScriptで構成する。外部CDNや外部ライブラリの読み込みはない。根拠は [index.html](../index.html)、[style.css](../css/style.css)、[js/](../js/)。
- [Q Loopのマーク](../icons/q-loop.svg) とアイコン・OGP画像は自作（紺地 `#1D4E89`・淡紺の吹き出し `#DCE8F5`・紺Q `#1D4E89`・赤いしっぽ `#C0392B` のB1デザイン）。
