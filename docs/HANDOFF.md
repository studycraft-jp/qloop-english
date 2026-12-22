# 引き継ぎメモ（2026-12-22 更新）

- 完了（`feature/voice-regenerate-2026-12-21`）: Q Loop English の全12,617本を商用利用可能な5声（Piper `en_US-ljspeech-medium` 7,227 / Kokoro fp32 `af_heart` 21・`am_puck` 354・`am_fenrir` 15 / VOICEVOX Nemo 女声6 5,000）へ1.3倍速・-16 LUFS正規化で全件再生成（失敗0件・計130.23 MB、旧149.03 MBから18.80 MB削減）。
- 完了: 旧 `audio/` はリポジトリ外の `C:\Users\22aoi\toeic_audio_backup_2026-12-21` へ退避し、新音声へ差し替え。`data/part1-audio.json`・`data/part2-audio.json` の `voice` 記載を更新（問題データ・ID・学習記録キーは未変更）。
- 完了: `docs/AUDIO.md`（モデル版・SHA-256・設定・実績）、`docs/CREDITS.md`、`docs/licenses/en_US-ljspeech-medium-MODEL_CARD.txt`、`docs/licenses/kokoro-APACHE-2.0.txt`、`credits.html`、`terms.html`、`js/vocabaudio.js`、`sw.js`（`v90` → `v91`、`/audio/` キャッシュ非経由）を更新。
- 次のステップ: ユーザーの承認後にコミット・`main` マージ・プッシュし、本番（`https://english.studycraftjp.com/`）および iPhone Safari／ホーム画面アプリで代表音声の再生を確認。確認完了後に退避済み旧音声の削除可否を相談する。
