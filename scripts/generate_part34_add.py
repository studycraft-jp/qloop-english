"""まだ音声の無い Part 3・4 だけを、ほかの問題と同じ声・設定で作る。

声と設定は regenerate_all_audio.py のものをそのまま使う。
できた MP3 は audio/p34/ に入れ、data/part34-audio.json にも登録する。

使い方:
  python scripts/generate_part34_add.py --dry-run   # 本数と声を確かめる
  python scripts/generate_part34_add.py             # 作って登録する
モデルの場所が既定と違うときは --ljspeech-dir / --kokoro-dir を付ける。
"""
from __future__ import annotations

import json
import shutil
import sys
import tempfile
from pathlib import Path

import regenerate_all_audio as rg

MANIFEST = rg.ROOT / "data" / "part34-audio.json"


def run(argv: list[str], staging: Path) -> None:
    manifest = json.loads(MANIFEST.read_text("utf-8"))
    jobs = [j for j in rg.build_jobs({"part34"}) if j["id"].rsplit("_", 1)[0] not in manifest]
    if not jobs:
        print("音声の無い問題はありません")
        return
    print(f"対象: {len({j['id'].rsplit('_', 1)[0] for j in jobs})}セット")
    rg.build_jobs = lambda sections: jobs
    rg.main(["--section", "part34", "--out-dir", str(staging), "--force", *argv])
    if "--dry-run" in argv:
        return

    missing = [j["id"] for j in jobs
               if not (staging / j["rel_path"]).exists() or (staging / j["rel_path"]).stat().st_size == 0]
    if missing:
        sys.exit(f"作れなかった音声があるので登録しません: {missing[:10]}")
    for j in jobs:
        dst = rg.ROOT / "audio" / j["rel_path"]
        shutil.copyfile(staging / j["rel_path"], dst)
        sid = j["id"].rsplit("_", 1)[0]
        manifest.setdefault(sid, {"files": []})["files"].append(f"audio/{j['rel_path']}")
    MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(f"登録しました: {len(jobs)}本")


def main(argv: list[str]) -> None:
    # 作業用の MP3 はリポジトリの外に置き、終わったら消す
    with tempfile.TemporaryDirectory() as tmp:
        run(argv, Path(tmp))


if __name__ == "__main__":
    main(sys.argv[1:])
