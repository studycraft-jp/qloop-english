"""scripts/vocab_audio_pending.json の単語を録り直して、まとめファイルに差し替える。

VOICEVOX Nemo を起動してから:
  python scripts/rerecord_vocab.py --show    # 作る文と日本語の読み（カナ）を確認するだけ
  python scripts/rerecord_vocab.py           # 作って差し替える
声・速さ・音量は regenerate_all_audio.py と同じ。
"""
from __future__ import annotations

import argparse
import json
import shutil
import urllib.parse
import urllib.request

import regenerate_all_audio as regen
from bundle_vocab_audio import ROOT, bundle

PENDING = ROOT / "scripts" / "vocab_audio_pending.json"
OUT = ROOT / "audio_new"


def show(pending: dict, nemo_url: str) -> None:
    style = regen.resolve_nemo_style(nemo_url) if pending["ja"] else None
    for lang, ids in pending.items():
        jobs = regen.build_jobs({f"vocab_{lang}"})
        for job in jobs:
            if job["id"] not in ids:
                continue
            line = f'{lang} {job["id"]} {job["text"]}'
            if lang == "ja":
                url = f"{nemo_url.rstrip('/')}/audio_query?speaker={style}&text={urllib.parse.quote(job['text'])}"
                with urllib.request.urlopen(urllib.request.Request(url, data=b"", method="POST"), timeout=60) as r:
                    line += " → " + json.load(r)["kana"]
            print(line)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--show", action="store_true")
    parser.add_argument("--ljspeech-dir", default=str(regen.DEFAULT_WORDS_MODELS))
    parser.add_argument("--nemo-url", default=regen.DEFAULT_NEMO_URL)
    args = parser.parse_args()
    pending = json.loads(PENDING.read_text("utf-8"))
    if not any(pending.values()):
        print("録り直し待ちはありません")
        return
    if args.show:
        show(pending, args.nemo_url)
        return

    shutil.rmtree(OUT, ignore_errors=True)
    for lang, ids in pending.items():
        if ids:
            regen.main(["--section", f"vocab_{lang}", "--ids", ",".join(ids), "--out-dir", str(OUT),
                        "--ljspeech-dir", args.ljspeech_dir, "--nemo-url", args.nemo_url])
    missing = [f"{lang}/{i}" for lang, ids in pending.items() for i in ids if not (OUT / lang / f"{i}.mp3").exists()]
    if missing:
        raise SystemExit(f"作れなかった音声があります: {missing}")
    written = bundle(OUT)
    PENDING.write_text(json.dumps({"en": [], "ja": [], "ex": []}, indent=1) + "\n", encoding="utf-8")
    shutil.rmtree(OUT)
    print(f"完了。作り直したまとめファイル: {len(written)}")


if __name__ == "__main__":
    main()
