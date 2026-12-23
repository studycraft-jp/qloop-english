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

通常演習（`img/p1/`）とは重複しない Wikimedia Commons の CC0 写真を縮小（第2・3回は高さ約640px・幅960px、第4回以降は幅640px）して採用し、各模試 JSON の `credit` に記録している。

- **第2回ハーフ模試（[mock02.json](../data/mock02.json)）**
  - `img/mock/m02_p1_01.jpg`: `File:Desks in an open office space (Unsplash).jpg` / Crew crew / CC0 / [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Desks_in_an_open_office_space_(Unsplash).jpg)
  - `img/mock/m02_p1_02.jpg`: `File:Library Books Bookshelves (Unsplash).jpg` / Davide Cantelli cant89 / CC0 / [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Library_Books_Bookshelves_(Unsplash).jpg)
  - `img/mock/m02_p1_03.jpg`: `File:Fruits and Vegetables (Unsplash).jpg` / Peter Feghali peterf / CC0 / [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Fruits_and_Vegetables_(Unsplash).jpg)
- **第3回ハーフ模試（[mock03.json](../data/mock03.json)）**
  - `img/mock/m03_p1_01.jpg`: `File:Street Fruit Seller at work (Unsplash).jpg` / Igor Ovsyannykov igorovsyannykov / CC0 / [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Street_Fruit_Seller_at_work_(Unsplash).jpg)
  - `img/mock/m03_p1_02.jpg`: `File:Conference room behind glass (Unsplash).jpg` / Crew crew / CC0 / [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Conference_room_behind_glass_(Unsplash).jpg)
  - `img/mock/m03_p1_03.jpg`: `File:Reading room (Unsplash).jpg` / Samuel Zeller samuelzeller / CC0 / [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Reading_room_(Unsplash).jpg)
- **第4回ハーフ模試（[mock04.json](../data/mock04.json)）**
  - `img/mock/m04_p1_01.jpg`: `File:Large meeting room (Unsplash).jpg` / Breather breather / CC0 / [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Large_meeting_room_(Unsplash).jpg)
  - `img/mock/m04_p1_02.jpg`: `File:Brewing coffee in a jug (Unsplash).jpg` / Karl Fredrickson kfred / CC0 / [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Brewing_coffee_in_a_jug_(Unsplash).jpg)
  - `img/mock/m04_p1_03.jpg`: `File:Curved wooden bridge (Unsplash).jpg` / Brage Neslein Korsnes bragekorsnes / CC0 / [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Curved_wooden_bridge_(Unsplash).jpg)
- **第5回ハーフ模試（[mock05.json](../data/mock05.json)）**
  - `img/mock/m05_p1_01.jpg`: `File:Kitchen (Unsplash).jpg` / Naomi Hébert naomish / CC0 / [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Kitchen_(Unsplash).jpg)
  - `img/mock/m05_p1_02.jpg`: `File:Empty train aisle (Unsplash).jpg` / Andrew Scofield apotropaic / CC0 / [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Empty_train_aisle_(Unsplash).jpg)
  - `img/mock/m05_p1_03.jpg`: `File:Woodworking workshop (Unsplash).jpg` / s w wengenroad / CC0 / [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Woodworking_workshop_(Unsplash).jpg)
- **第6回ハーフ模試（[mock06.json](../data/mock06.json)）**
  - `img/mock/m06_p1_01.jpg`: `File:Coffee and coffee cake (Unsplash).jpg` / Stephanie McCabe stephaniemccabe / CC0 / [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Coffee_and_coffee_cake_(Unsplash).jpg)
  - `img/mock/m06_p1_02.jpg`: `File:Passenger train crosses the river bridge (Unsplash).jpg` / Ezra Jeffrey emcomeau / CC0 / [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Passenger_train_crosses_the_river_bridge_(Unsplash).jpg)
  - `img/mock/m06_p1_03.jpg`: `File:Bike parked on corner of street (Unsplash).jpg` / wu yi takeshi2 / CC0 / [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Bike_parked_on_corner_of_street_(Unsplash).jpg)
- **第7回ハーフ模試（[mock07.json](../data/mock07.json)）**
  - `img/mock/m07_p1_01.jpg`: `File:Head shaved by barber (Unsplash).jpg` / Phùng Hải pminhai / CC0 / [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Head_shaved_by_barber_(Unsplash).jpg)
  - `img/mock/m07_p1_02.jpg`: `File:Row of wooden boats (Unsplash).jpg` / David Cohen dcp / CC0 / [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Row_of_wooden_boats_(Unsplash).jpg)
  - `img/mock/m07_p1_03.jpg`: `File:White bench yellow tulips (Unsplash).jpg` / Dimitri Tyan dimitri_tyan / CC0 / [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:White_bench_yellow_tulips_(Unsplash).jpg)
- **第8回ハーフ模試（[mock08.json](../data/mock08.json)）**
  - `img/mock/m08_p1_01.jpg`: `File:Merida canoe (Unsplash).jpg` / Kenny Abella abellakenny2010 / CC0 / [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Merida_canoe_(Unsplash).jpg)
  - `img/mock/m08_p1_02.jpg`: `File:Loaves of Bread (Unsplash).jpg` / Clark Young clark1 / CC0 / [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Loaves_of_Bread_(Unsplash).jpg)
  - `img/mock/m08_p1_03.jpg`: `File:Red bicycle (Unsplash).jpg` / Dakota Corbin thedakotacorbin / CC0 / [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Red_bicycle_(Unsplash).jpg)
- **第9回ハーフ模試（[mock09.json](../data/mock09.json)）**
  - `img/mock/m09_p1_01.jpg`: `File:Piano time (Unsplash).jpg` / Tadas Mikuckis tadasmikuckis / CC0 / [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Piano_time_(Unsplash).jpg)
  - `img/mock/m09_p1_02.jpg`: `File:A tent in the snow at Stevens Pass (Unsplash).jpg` / frigid frigid / CC0 / [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:A_tent_in_the_snow_at_Stevens_Pass_(Unsplash).jpg)
  - `img/mock/m09_p1_03.jpg`: `File:Antique sewing machine (Unsplash).jpg` / Annie Spratt anniespratt / CC0 / [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Antique_sewing_machine_(Unsplash).jpg)
- **第10回ハーフ模試（[mock10.json](../data/mock10.json)）**
  - `img/mock/m10_p1_01.jpg`: `File:Cooking Onions (Unsplash).jpg` / Fancy Crave fancycraveofficial / CC0 / [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Cooking_Onions_(Unsplash).jpg)
  - `img/mock/m10_p1_02.jpg`: `File:Tourist beach chairs at Rantum beach (Unsplash).jpg` / Michael Kleinjohann freshmademedia / CC0 / [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Tourist_beach_chairs_at_Rantum_beach_(Unsplash).jpg)
  - `img/mock/m10_p1_03.jpg`: `File:Spiral staircase (Unsplash).jpg` / chuttersnap chuttersnap / CC0 / [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Spiral_staircase_(Unsplash).jpg)

## 英語音声

2026年12月22日に、商用利用可能な以下の音声へ全7,617本（1.3倍速・-16 LUFS正規化）を再生成した。その後に追加した第4〜10回模試の679本も同じ声・同じ設定で生成し、現在は8,296本。生成手順・モデルファイルのSHA-256ハッシュ・生成設定の詳細は [AUDIO.md](AUDIO.md) を参照。

| 役割 | モデル・話者 | 本数 | ライセンス・根拠 |
|---|---|---:|---|
| 英語・女性1（単語・Part 1・2・3・4・模試） | [Piper TTS](https://github.com/rhasspy/piper) `en_US-ljspeech-medium` | 7,822 | 学習データ（LJ Speech）はパブリックドメイン（[MODEL_CARD 写し](licenses/en_US-ljspeech-medium-MODEL_CARD.txt)）、配布リポジトリはMIT。クレジット表記不要。 |
| 英語・女性2（Part 3・4） | Kokoro-82M（fp32）`af_heart` | 21 | Apache License 2.0（[ライセンス文](licenses/kokoro-APACHE-2.0.txt)）。 |
| 英語・男性1（Part 3・4・模試） | Kokoro-82M（fp32）`am_puck` | 438 | Apache License 2.0（[ライセンス文](licenses/kokoro-APACHE-2.0.txt)）。 |
| 英語・男性2（Part 3・4） | Kokoro-82M（fp32）`am_fenrir` | 15 | Apache License 2.0（[ライセンス文](licenses/kokoro-APACHE-2.0.txt)）。 |

※ 旧音声（lessac / amy / ryan / joe）は2026年12月22日の再生成により差し替え済み。

## 日本語音声

単語の日本語音声（5,000本）は **VOICEVOX Nemo**（女声6・ノーマル、`style_id=10006`、`VOICEVOX Nemo 0.26.0`）で1.3倍速・-16 LUFS正規化により再生成した。クレジット表記「VOICEVOX Nemo」により商用・非商用で利用可能（[VOICEVOX Nemo 利用規約](https://voicevox.hiroshiba.jp/nemo/term/)）。クレジットは [利用規約](../terms.html)・[クレジット一覧](../credits.html)・単語聞き流し画面（[vocabaudio.js](../js/vocabaudio.js)）に表示している。

※ 旧音声（VOICEVOX:No.7）は2026年12月22日の再生成により差し替え済み。

## フォント、ライブラリ、ロゴ

- 表示フォントには **LINE Seed JP**（© LY Corporation、[SIL Open Font License 1.1](../fonts/OFL.txt)）を使用している。外部CDNは使用せず、アプリおよび問題データで使用する文字セット（2,815文字）にサブセット化した WOFF2（Bold / ExtraBold の2ウェイト）を [fonts/](../fonts/) にローカル同梱し、`sw.js` でオフラインキャッシュする。
- [style.css](../css/style.css) の `--f-body` は `"LINE Seed JP",system-ui,-apple-system,"Hiragino Sans","Yu Gothic UI",Meiryo,sans-serif`。
- ブラウザで動くアプリ本体は素のHTML・CSS・JavaScriptで構成する。外部CDNや外部ライブラリの読み込みはない。根拠は [index.html](../index.html)、[style.css](../css/style.css)、[js/](../js/)。
- [Q Loopのマーク](../icons/q-loop.svg) とアイコン・OGP画像は自作（紺地 `#1D4E89`・淡紺の吹き出し `#DCE8F5`・紺Q `#1D4E89`・赤いしっぽ `#C0392B` のB1デザイン）。
