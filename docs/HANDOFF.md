# 引き継ぎメモ（2026-12-21 更新）

- 完了（`feature/photo-credits-2026-12-21`、最新 `origin/main` ベース）: 写真クレジット表示の統一（`js/credit.js` 新設: 版ごとのCCライセンスURLリンク、2.0/3.0作品タイトル表示、CC BY/BY-SA縮小・同一条件共有表示の統一）を `js/part1.js`・`js/mock.js` に適用。
- 完了: `terms.html` 第3条にCCライセンス素材の例外規定を追記し、利用者向けクレジットページ `credits.html`（`js/credits.js`）を新設。記録タブフッター（`js/stats.js`）・`terms.html`・`privacy.html`・`sitemap.xml` からリンク。
- 完了: 公開リポジトリから未参照参考画像2点（`docs/ref/current-word-list.jpg`, `docs/ref/fish-app-install-guide.jpg`）を削除。`docs/CREDITS.md` の模試写真サイズ記載を実態（960×640）に修正。`sw.js` を `v89` → `v90` へ更新（`js/adfree.js` 等の最新変更を保持）。
- 確認済み: ローカルHTTPサーバー配信での各HTML/JS/JSON応答、`sw.js` キャッシュ一覧整合、`js/adfree.js`・記録タブ合言葉カード等の維持、`data/*.json`・学習記録キー未変更を確認。
- 次のステップ: Cloudflare Pages のプレビューURLで実表示確認後、`main` へマージして本番（`https://english.studycraftjp.com/`）へ反映。
