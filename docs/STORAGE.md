# 学習データの保存（localStorage）

`js/storage.js` の共通関数を使う。関数へのキー指定は `toeic.` を除いた名前（例：`settings`）にする。独自の保存形式を増やさず、学習データを画面から直接 `localStorage` に書き込まない。

| キー | 内容 |
|---|---|
| `toeic.srs` | （旧版互換・参照終了）旧間隔反復の記録。非破壊で保持 |
| `toeic.flag` | （旧版互換・参照終了）旧チェックの記録。非破壊で保持 |
| `toeic.log` | 日別の学習記録。Part 2 は `ls` |
| `toeic.wrong` | 問題ごとの間違い回数 |
| `toeic.genre` | ジャンル別の正解数・解答数 |
| `toeic.settings` | アプリの設定（テーマ、1日の単語数、試験日 `examDate`、起点 `examStart`、目標スコア `targetScore` など） |
| `toeic.ui.reading` | 最後に開いたリーディングのパート |
| `toeic.ui.listening` | 最後に開いたリスニングのパート |
| `toeic.ui.mock` | 最後に自分で選んだ模試のID（受け終えた回なら、次のまだの回を先に選ぶ） |
| `toeic.solved` | 解いた問題のIDを `1` で記録 |
| `toeic.qflag` | わからなかった問題のIDを `1` で記録。手動で外すまで保持 |
| `toeic.known` | 覚えた単語のIDを `1` で記録（ここに載っていない単語は「あやしい」） |
| `toeic.vseen` | 単語カードで最後に判定した日（`YYYY-MM-DD`）。出題順と今日の完了数に使用 |
| `toeic.history` | 解いた問題の履歴（最新1,000件）。`{ id, k, c, ok, t }` の配列 |
| `toeic.ui.installGuide` | ホーム画面への案内を閉じたか。`{ dismissed: true }` または `{ dismissed: false }` |
| `toeic.mywords` | 自分で追加した単語の配列 `[{ id, word, meaning, example }]`。`id` は `u`〜。学習記録のリセットでは消えない |
| `toeic.ui.demoSeen` | 始める前の画面の動くお手本を見たか。Partごとに `{ p1: 1, ls: 1, … }`。値があるPartは自動で動かさない |
| `toeic.ui.mockSeen` | 模試の追加を知らせるために覚えておく、表示済みの模試IDの配列 |
| `toeic.ui.vocabMigration` | 版2→版3移行時の集計（`prevKnown`, `nextKnown`, `addedFromMastered`, `conflictFlagMastered`） |
| `toeic.adfree` | 友達用リンクで有効化した広告なしの印。`{ v: 1, hash }`。バックアップには含めない |
| `toeic.schema` | データの版。未設定は版1、版2を経て現行は版3 |

- `load('known', {})` は保存値を読み、未保存・壊れたJSON・想定外の型なら第2引数を返す。
- `save('ui.installGuide', { dismissed: true })` は値をJSONで保存し、成功なら `true`、失敗なら `false` を返す。
- 現在の値を変更する場合は `update('settings', {}, current => ({ ...current, rate: 0.9 }))` のように最新の値を読み、その場で同期的に更新する。コールバックは保存する値を返し、`update` の戻り値は `save` と同じ。
- 新機能では `getSolved` / `markSolved`、`getQuestionFlags` / `setQuestionFlag`、`getKnownWords` / `setKnownWord`、`getInstallGuide` / `setInstallGuideDismissed` を使う。チェックを外したIDは保存しない。

アプリ起動時に `toeic.schema` を確認する。版1→版2では `toeic.wrong` の問題IDを `toeic.solved` に追加する。版2→版3では単語の状態を「覚えた／あやしい」の2つに統合するため、旧 `toeic.srs` で `box >= 4` かつ旧 `toeic.flag` が付いていない単語IDを `toeic.known` に追加する（衝突時は `known` 明示 ＞ `flag` ＞ `box >= 4` を優先）。`toeic.srs` と `toeic.flag` は削除せず温存し、書き込みが成功したら版3にする。再実行しても同じ結果になり、旧バックアップの復元後にも同じ移行を行う。

