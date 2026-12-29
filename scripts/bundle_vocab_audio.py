"""単語の音声（英語・日本語・例文）を10語ずつ1ファイルにまとめる。

  audio/vocab/{en,ja,ex}-001.mp3 …   10語ぶん（間に無音 0.3 秒）
  data/vocab-audio-v2.json           {id: {en: [src, start, end], ja: …, ex: …}}

使い方:
  python scripts/bundle_vocab_audio.py --from audio       # 1本ずつの mp3 からまとめる
  python scripts/bundle_vocab_audio.py --from audio_new   # 作り直した分だけ差し替える

--from の en/ ja/ ex/ にある {id}.mp3 を使い、無い語は今のまとめファイルから切り出す。
差し替えのある語・まだ無い語を含むファイルだけを作り直す。
"""
from __future__ import annotations

import argparse
import json
import subprocess
from functools import lru_cache
from pathlib import Path

import imageio_ffmpeg

ROOT = Path(__file__).resolve().parent.parent
MAP_JSON = ROOT / "data" / "vocab-audio-v2.json"
VOCAB_JSON = ROOT / "data" / "vocab.json"
RATES = {"en": 22050, "ja": 24000, "ex": 22050}
PER_FILE = 10
LEAD = GAP = 0.30
BITRATE = "64k"
# mp3 の先頭の遅れ（端末で扱いが違う）で語の端が欠けないよう、無音の側へ少し広げて再生する
PAD_START, PAD_END = 0.02, 0.08


def decode(path: Path, sr: int) -> bytes:
    """16bit モノラルの生データにする。"""
    return subprocess.run(
        [imageio_ffmpeg.get_ffmpeg_exe(), "-v", "error", "-i", str(path),
         "-f", "s16le", "-ac", "1", "-ar", str(sr), "pipe:1"],
        check=True, capture_output=True,
    ).stdout


def encode(pcm: bytes, sr: int, out: Path) -> None:
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_name(out.stem + ".tmp.mp3")
    subprocess.run(
        [imageio_ffmpeg.get_ffmpeg_exe(), "-v", "error", "-y", "-f", "s16le", "-ac", "1",
         "-ar", str(sr), "-i", "pipe:0", "-c:a", "libmp3lame", "-b:a", BITRATE, "-f", "mp3", str(tmp)],
        input=pcm, check=True,
    )
    tmp.replace(out)


@lru_cache(maxsize=4)
def decode_bundle(src: str, sr: int) -> bytes:
    return decode(ROOT / src, sr)


def cut(clip: list, sr: int) -> bytes:
    src, start, end = clip
    a = round((start + PAD_START) * sr)
    b = round((end - PAD_END) * sr)
    return decode_bundle(src, sr)[a * 2 : b * 2]


def silence(seconds: float, sr: int) -> bytes:
    return b"\0\0" * round(seconds * sr)


def write_map(audio_map: dict) -> None:
    lines = [f'"{wid}":' + json.dumps(v, separators=(",", ":")) for wid, v in audio_map.items()]
    MAP_JSON.write_text("{\n" + ",\n".join(lines) + "\n}\n", encoding="utf-8")


def bundle(source: Path) -> list[str]:
    """source にある mp3 を取り込む。作り直したファイルの一覧を返す。"""
    ids = [w["id"] for w in json.loads(VOCAB_JSON.read_text("utf-8"))]
    old = json.loads(MAP_JSON.read_text("utf-8")) if MAP_JSON.exists() else {}
    new = {wid: dict(old.get(wid, {})) for wid in ids}
    written: list[str] = []
    for lang, sr in RATES.items():
        for n in range(0, len(ids), PER_FILE):
            group = ids[n : n + PER_FILE]
            files = {wid: source / lang / f"{wid}.mp3" for wid in group}
            if all(lang in old.get(wid, {}) and not files[wid].exists() for wid in group):
                continue
            rel = f"audio/vocab/{lang}-{n // PER_FILE + 1:03d}.mp3"
            pcm = bytearray(silence(LEAD, sr))
            for wid in group:
                if files[wid].exists():
                    clip = decode(files[wid], sr)
                elif lang in old.get(wid, {}):
                    clip = cut(old[wid][lang], sr)
                else:
                    raise FileNotFoundError(f"{wid} の {lang} の音声がありません: {files[wid]}")
                if not clip:
                    raise ValueError(f"{wid} の {lang} の音声が空です")
                start = len(pcm) / 2 / sr
                pcm += clip
                end = len(pcm) / 2 / sr
                new[wid][lang] = [rel, round(start - PAD_START, 4), round(end + PAD_END, 4)]
                pcm += silence(GAP, sr)
            encode(bytes(pcm), sr, ROOT / rel)
            written.append(rel)
    write_map(new)
    decode_bundle.cache_clear()
    return written


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--from", dest="source", type=Path, required=True)
    args = parser.parse_args()
    written = bundle(args.source.resolve())
    print(f"作り直したファイル: {len(written)}")


if __name__ == "__main__":
    main()
