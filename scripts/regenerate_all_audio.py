"""Regenerate all 13,296 Q Loop English audio clips with commercial-safe voices at 1.3x speed.

Voices:
  - English female #1 (was lessac, 7,819 clips): Piper `en_US-ljspeech-medium` (length_scale=1/1.3)
  - English female #2 (was amy, 21 clips):       Kokoro `af_heart` (fp32, speed=1.3)
  - English male   #1 (was ryan, 441 clips):     Kokoro `am_puck` (fp32, speed=1.3)
  - English male   #2 (was joe, 15 clips):       Kokoro `am_fenrir` (fp32, speed=1.3)
  - Japanese vocab    (was No.7, 5,000 clips):   VOICEVOX Nemo 女声6 style_id=10006 (speedScale=1.3)

Safety:
  - Writes to a staging directory (`audio_new/` by default) so existing `audio/` is NOT overwritten.
  - Resumable: skips already-generated non-empty MP3s unless `--force` is specified.
  - Logs any failed clip to `<out-dir>/generation_report.json` without guessing or filling.

Usage:
  python scripts/regenerate_all_audio.py --dry-run
  python scripts/regenerate_all_audio.py --section vocab_en
  python scripts/regenerate_all_audio.py --section part1 part2 part34 mock
  python scripts/regenerate_all_audio.py --section vocab_ja
  python scripts/regenerate_all_audio.py --section all
  python scripts/regenerate_all_audio.py --section vocab_ja --id-file scripts/vocab_ja_fix_ids.txt --dry-run
"""

from __future__ import annotations

import argparse
import io
import json
import os
import re
import subprocess
import sys
import time
import unicodedata
import urllib.parse
import urllib.request
import wave
from collections import Counter
from pathlib import Path

import imageio_ffmpeg
import soundfile as sf

from speech_text import speech_text

SPEED = 1.3
ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
DEFAULT_OUT_DIR = ROOT / "audio_new"
JA_OVERRIDES = ROOT / "scripts" / "vocab_ja_overrides.json"
EN_OVERRIDES = ROOT / "scripts" / "vocab_en_overrides.json"
VOCAB_SECTIONS = {"vocab_en", "vocab_ja", "vocab_ex"}

DEFAULT_WORDS_MODELS = Path(r"C:\Users\22aoi\OneDrive\デスクトップ\Q loop Words\音声移行\models")
DEFAULT_TEMP_KOKORO = Path(os.environ.get("TEMP", "")) / "kokoro-models"
DEFAULT_NEMO_URL = "http://127.0.0.1:50121"

LETTERS = "ABCD"
# 1人目が男性役の模試 Part 3（男声→女声の順で作る）
MOCK_MALE_FIRST = {"m02-018", "m03-027", "m04-024", "m04-033", "m05-024", "m06-024", "m06-021", "m06-033"}
# 話し手が男性の模試 Part 4
MOCK_MALE_TALK = {"m07-048", "m08-048", "m09-039"}
ABBR = re.compile(r"\b(?:Mr|Mrs|Ms|Dr|St|Prof|a\.m|p\.m)\.$", re.IGNORECASE)
SENT_SPLIT = re.compile(r'([.?!]["\')]?)\s+(?=[A-Z0-9"\'(])')

EXPECTED_COUNTS = {
    "ljspeech": 7819,
    "af_heart": 21,
    "am_puck": 441,
    "am_fenrir": 15,
    "nemo_female6": 5000,
}


def split_sentences(text: str) -> list[str]:
    s = str(text or "")

    def repl(m: re.Match[str]) -> str:
        prefix = s[: m.start() + len(m.group(1))]
        return m.group(0) if ABBR.search(prefix) else f"{m.group(1)}\n"

    return [line.strip() for line in SENT_SPLIT.sub(repl, s).split("\n") if line.strip()]


# 助詞を残す「〜」始まりの表現（「〜できる」が「きる」にならないようにする）
KEEP_PARTICLE = re.compile(
    r"^[〜～](?:(?=できる|できない|では|でない|である|にもかかわらず|とは)|(?=よりも$))"
)
ANNOTATIONS = {"米", "英", "形", "集合的", "原料", "範囲"}
PARTICLES = "について|に対して|にとって|によって|を|に|が|は|へ|と|で|から|まで|より|の"


def _clean_bracket(m: re.Match[str]) -> str:
    """括弧ごと消すのは注記だけ。語義の一部（費用を）などは中身を残す。"""
    inner = m.group(1).strip()
    plain = unicodedata.normalize("NFKC", inner)
    if re.search(r"[A-Za-z]", plain):
        if re.fullmatch(r"[A-Z]+", plain):  # 大文字略語（IPO など）は読む
            return inner
        gloss = [g for g in re.findall(r"「([^」]*)」", inner) if re.search(r"[ぁ-んァ-ヶ一-龠]", g)]
        return "、" + "、".join(gloss) + "、" if gloss else ""
    if inner in ANNOTATIONS or inner.startswith(("〜", "～", "…")):
        return ""
    return inner


def clean_ja_meaning(text: str) -> str:
    """Strip leading tilde + particle (〜を/〜に/〜が etc.) while keeping standalone meanings."""
    out: list[str] = []
    for part in re.split(r"[、／/;；]", str(text or "")):
        p = part.strip()
        p = re.sub(r"^[（(][〜～][^（）()]*[）)]", "", p)
        p = re.sub(r"[（(]([^（）()]*)[）)]", _clean_bracket, p)
        p = re.sub(rf"…+(?:{PARTICLES})", "", p).replace("…", "")
        if not KEEP_PARTICLE.match(p):
            p = re.sub(r"^[〜～](について|に対して|にとって|によって)(?=.)", "", p)
            p = re.sub(r"^[〜～](を|に|が|は|へ|と|で|から|まで|より|の)(?=.)", "", p)
        p = p.replace("〜", "").replace("～", "")
        p = re.sub(r"[（）()]", "", p)
        p = p.strip("、 　")
        if p:
            out.append(p)
    return "、".join(out)


def load_ja_overrides() -> dict[str, dict]:
    return json.loads(JA_OVERRIDES.read_text("utf-8"))


def ja_reading_text(word: dict, overrides: dict[str, dict]) -> str:
    """日本語音声の読み上げ用テキスト。ID別の上書きがあれば優先する。"""
    o = overrides.get(word["id"])
    if o is None:
        return clean_ja_meaning(word.get("meaning", ""))
    if o["meaning"] != word.get("meaning", ""):
        raise ValueError(
            f"{word['id']}: meaning が上書き表の作成時から変わっています。{JA_OVERRIDES.name} を見直してください"
        )
    return o["text"]


def set_pause(query: dict, seconds: float) -> None:
    """読点などの休止の長さ（話速をかける前の秒数）を差し替える。"""
    pauses = [a["pause_mora"] for a in query["accent_phrases"] if a.get("pause_mora")]
    if not pauses:
        raise ValueError("pause を指定した読み上げテキストに休止がありません")
    for mora in pauses:
        mora["vowel_length"] = seconds


def en_override(table: dict, wid: str, key: str, original: str) -> str:
    """読み分けを間違える語は、vocab_en_overrides.json の [[音素]] 入りの文で作る。"""
    o = table.get(wid)
    if o is None:
        return original
    if o[key] != original:
        raise ValueError(f"{wid}: vocab_en_overrides.json の {key} が vocab.json と違います")
    return o["text"]


def build_jobs(sections: set[str]) -> list[dict]:
    jobs: list[dict] = []

    if sections & VOCAB_SECTIONS:
        vocab = json.loads((DATA_DIR / "vocab.json").read_text("utf-8"))
        en_overrides = json.loads(EN_OVERRIDES.read_text("utf-8"))
        if "vocab_en" in sections:
            for w in vocab:
                wid = w["id"]
                jobs.append({
                    "section": "vocab_en",
                    "id": wid,
                    "rel_path": f"en/{wid}.mp3",
                    "voice": "ljspeech",
                    "text": en_override(en_overrides["word"], wid, "word", w["word"]),
                    "sr": 22050,
                    "bitrate": "48k",
                })
        if "vocab_ex" in sections:
            for w in vocab:
                wid = w["id"]
                jobs.append({
                    "section": "vocab_ex",
                    "id": wid,
                    "rel_path": f"ex/{wid}.mp3",
                    "voice": "ljspeech",
                    "text": en_override(en_overrides["ex"], wid, "example", w["example"].strip()),
                    "sr": 22050,
                    "bitrate": "48k",
                })
        if "vocab_ja" in sections:
            overrides = load_ja_overrides()
            for w in vocab:
                wid = w["id"]
                ja_text = ja_reading_text(w, overrides)
                jobs.append({
                    "section": "vocab_ja",
                    "id": wid,
                    "rel_path": f"ja/{wid}.mp3",
                    "voice": "nemo_female6",
                    "text": ja_text,
                    "pause": overrides.get(wid, {}).get("pause"),
                    "sr": 24000,
                    "bitrate": "48k",
                })

    if "part1" in sections:
        part1 = json.loads((DATA_DIR / "part1.json").read_text("utf-8"))
        for q in part1:
            qid = q["id"]
            for idx, choice in enumerate(q["choices"]):
                jobs.append({
                    "section": "part1",
                    "id": f"{qid}_{idx}",
                    "rel_path": f"p1/{qid}_{idx}.mp3",
                    "voice": "ljspeech",
                    "text": f"{LETTERS[idx]}. {choice}",
                    "sr": 22050,
                    "bitrate": "64k",
                })

    if "part2" in sections:
        part2 = json.loads((DATA_DIR / "listening.json").read_text("utf-8"))
        for q in part2:
            qid = q["id"]
            parts = split_sentences(q["script"]) if q.get("type") == "talk" else [q["script"]]
            texts = list(parts)
            if q.get("readChoices"):
                texts += [f"{LETTERS[k]}. {c}" for k, c in enumerate(q["choices"])]
            for idx, txt in enumerate(texts):
                jobs.append({
                    "section": "part2",
                    "id": f"{qid}_{idx}",
                    "rel_path": f"p2/{qid}_{idx}.mp3",
                    "voice": "ljspeech",
                    "text": txt,
                    "sr": 22050,
                    "bitrate": "64k",
                })

    if "part34" in sections:
        part34 = json.loads((DATA_DIR / "part34.json").read_text("utf-8"))
        pools = {
            "female": ["ljspeech", "af_heart"],
            "male": ["am_puck", "am_fenrir"],
        }
        for s in part34:
            sid = s["id"]
            counts = {"female": 0, "male": 0}
            sp_voices: list[str] = []
            for sp in s.get("speakers", []):
                g = "male" if sp.get("gender") == "male" else "female"
                sp_voices.append(pools[g][counts[g] % len(pools[g])])
                counts[g] += 1
            if not sp_voices:
                sp_voices = ["ljspeech"]
            for idx, ln in enumerate(s["lines"]):
                v = sp_voices[ln["s"]] if 0 <= ln["s"] < len(sp_voices) else sp_voices[0]
                jobs.append({
                    "section": "part34",
                    "id": f"{sid}_{idx}",
                    "rel_path": f"p34/{sid}_{idx}.mp3",
                    "voice": v,
                    "text": ln["text"],
                    "sr": 22050 if v == "ljspeech" else 24000,
                    "bitrate": "64k",
                })

    if "mock" in sections:
        mock_files = sorted(
            p for p in DATA_DIR.glob("mock*.json")
            if p.name not in ("mock-index.json", "mock-audio.json")
        )
        for mf in mock_files:
            exam = json.loads(mf.read_text("utf-8"))
            for g in exam.get("groups", []):
                part = g.get("part", 0)
                if part > 4:
                    continue
                gid = g["questions"][0]["id"]
                if part <= 2:
                    q = g["questions"][0]
                    clips = [(f"{LETTERS[k]}. {c['en']}", "ljspeech") for k, c in enumerate(q["choices"])]
                    if part == 2:
                        clips.insert(0, (g["source"], "ljspeech"))
                elif part == 3:
                    parts = g["source"].split(" / ")
                    first, second = ("am_puck", "ljspeech") if gid in MOCK_MALE_FIRST else ("ljspeech", "am_puck")
                    clips = [(txt, first if i % 2 == 0 else second) for i, txt in enumerate(parts)]
                else:
                    clips = [(g["source"], "am_puck" if gid in MOCK_MALE_TALK else "ljspeech")]
                for idx, (txt, v) in enumerate(clips):
                    jobs.append({
                        "section": "mock",
                        "id": f"{gid}_{idx}",
                        "rel_path": f"mock/{gid}_{idx}.mp3",
                        "voice": v,
                        "text": txt,
                        "sr": 22050 if v == "ljspeech" else 24000,
                        "bitrate": "64k",
                    })

    for job in jobs:
        if job["section"] != "vocab_ja":
            job["text"] = speech_text(job["text"])

    return jobs


def resolve_ljspeech(model_dir: Path) -> tuple[Path, Path]:
    onnx = model_dir / "en_US-ljspeech-medium.onnx"
    cfg = model_dir / "en_US-ljspeech-medium.onnx.json"
    if onnx.exists() and cfg.exists():
        return onnx, cfg
    raise FileNotFoundError(f"en_US-ljspeech-medium.onnx(.json) not found in {model_dir}")


def resolve_kokoro(kokoro_dir: Path | None) -> tuple[Path, Path]:
    candidates = [kokoro_dir] if kokoro_dir else []
    candidates += [DEFAULT_WORDS_MODELS, DEFAULT_TEMP_KOKORO]
    for d in candidates:
        if not d:
            continue
        m = d / "kokoro-v1.0.onnx"
        v = d / "voices-v1.0.bin"
        if m.exists() and v.exists():
            return m, v
    raise FileNotFoundError("kokoro-v1.0.onnx / voices-v1.0.bin not found")


def resolve_nemo_style(nemo_url: str) -> int:
    url = nemo_url.rstrip("/") + "/speakers"
    with urllib.request.urlopen(url, timeout=15) as r:
        speakers = json.loads(r.read().decode("utf-8"))
    styles = [
        st for sp in speakers
        if unicodedata.normalize("NFKC", sp["name"]).strip() in {"女声6", "女性6"}
        for st in sp.get("styles", [])
    ]
    if len(styles) > 1:
        styles = [st for st in styles if st["name"] == "ノーマル"]
    if len(styles) != 1 or not isinstance(styles[0]["id"], int):
        raise RuntimeError("Could not uniquely identify VOICEVOX Nemo 女声6 (ノーマル)")
    return styles[0]["id"]


def encode_mp3_loudnorm(
    ffmpeg: str,
    wav_bytes: bytes,
    out_mp3: Path,
    target_sr: int,
    bitrate: str,
    tail_pad: float = 0.05,
) -> None:
    with wave.open(io.BytesIO(wav_bytes), "rb") as wf:
        orig_sr = wf.getframerate()
        orig_frames = wf.getnframes()
    if orig_frames <= 0:
        raise ValueError("Synthesized WAV has 0 frames")
    orig_dur = orig_frames / orig_sr
    target_frames = round((orig_dur + tail_pad) * target_sr)

    af = (
        f"apad=pad_dur=0.4,"
        f"loudnorm=I=-16:TP=-1.5:LRA=7,"
        f"aresample={target_sr},"
        f"atrim=end_sample={target_frames}"
    )
    out_mp3.parent.mkdir(parents=True, exist_ok=True)
    tmp_mp3 = out_mp3.with_name(out_mp3.stem + ".tmp.mp3")
    subprocess.run(
        [
            ffmpeg, "-v", "error", "-y",
            "-i", "pipe:0",
            "-af", af,
            "-ac", "1",
            "-ar", str(target_sr),
            "-c:a", "libmp3lame",
            "-b:a", bitrate,
            "-f", "mp3",
            str(tmp_mp3),
        ],
        input=wav_bytes,
        check=True,
    )
    if tmp_mp3.stat().st_size == 0:
        tmp_mp3.unlink(missing_ok=True)
        raise ValueError("Encoded MP3 is 0 bytes")
    tmp_mp3.replace(out_mp3)


def main(argv: list[str]) -> None:
    parser = argparse.ArgumentParser(description="Regenerate Q Loop English audio (1.3x, -16 LUFS)")
    parser.add_argument(
        "--section",
        nargs="+",
        default=["all"],
        choices=["all", "en", "vocab_en", "vocab_ja", "vocab_ex", "part1", "part2", "part34", "mock"],
    )
    parser.add_argument("--out-dir", type=Path, default=DEFAULT_OUT_DIR)
    parser.add_argument("--ljspeech-dir", type=Path, default=DEFAULT_WORDS_MODELS)
    parser.add_argument("--kokoro-dir", type=Path, default=None)
    parser.add_argument("--nemo-url", default=DEFAULT_NEMO_URL)
    parser.add_argument("--force", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    ids_group = parser.add_mutually_exclusive_group()
    ids_group.add_argument("--ids", help="対象の単語IDをカンマ区切りで指定（単語の section 専用）")
    ids_group.add_argument("--id-file", type=Path, help="対象の単語IDを書いたファイル（単語の section 専用）")
    parser.add_argument("--report-name", default="generation_report.json")
    args = parser.parse_args(argv)

    sections: set[str] = set()
    for s in args.section:
        if s == "all":
            sections.update(["vocab_en", "vocab_ja", "part1", "part2", "part34", "mock"])
        elif s == "en":
            sections.update(["vocab_en", "part1", "part2", "part34", "mock"])
        else:
            sections.add(s)

    wanted: list[str] | None = None
    if args.ids is not None or args.id_file is not None:
        if len(sections) != 1 or not sections <= VOCAB_SECTIONS:
            parser.error("--ids / --id-file は単語の --section を1つだけ指定して使ってください")
        raw = args.ids if args.ids is not None else args.id_file.read_text("utf-8")
        wanted = [x for x in re.split(r"[,\s]+", raw) if x]
        if not wanted:
            parser.error("対象IDが空です")

    jobs = build_jobs(sections)
    if wanted is not None:
        unknown = sorted(set(wanted) - {j["id"] for j in jobs})
        if unknown:
            parser.error(f"存在しないIDがあります: {unknown}")
        jobs = [j for j in jobs if j["id"] in set(wanted)]
    voice_counts = Counter(j["voice"] for j in jobs)
    empty_texts = [j for j in jobs if not str(j["text"]).strip()]
    print(f"Planned jobs: {len(jobs)} | Voices: {dict(voice_counts)} | Empty texts: {len(empty_texts)}")
    if sections == {"vocab_en", "vocab_ja", "part1", "part2", "part34", "mock"}:
        diffs = {
            k: (voice_counts.get(k, 0), EXPECTED_COUNTS[k])
            for k in EXPECTED_COUNTS
            if voice_counts.get(k, 0) != EXPECTED_COUNTS[k]
        }
        print("Expected count check:", "EXACT MATCH (13,296)" if not diffs else f"MISMATCH: {diffs}")
    if empty_texts:
        print("ERROR: Empty texts found:", [j["id"] for j in empty_texts[:10]])
        sys.exit(1)
    if args.dry_run:
        if wanted is not None:
            if sections == {"vocab_ja"}:
                n_over = sum(j["id"] in load_ja_overrides() for j in jobs)
                print(f"対象: {len(jobs)}件（clean_ja_meaning {len(jobs) - n_over} / ID別上書き {n_over}）")
            print(",".join(j["id"] for j in jobs))
        return

    needed_voices = set(voice_counts.keys())
    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()

    piper_voice = None
    piper_cfg = None
    if "ljspeech" in needed_voices:
        from piper import PiperVoice, SynthesisConfig
        lj_onnx, lj_json = resolve_ljspeech(args.ljspeech_dir)
        piper_voice = PiperVoice.load(str(lj_onnx), config_path=str(lj_json))
        piper_cfg = SynthesisConfig(length_scale=1.0 / SPEED)
        print(f"Loaded Piper ljspeech: {lj_onnx}", flush=True)

    kokoro = None
    if needed_voices & {"af_heart", "am_puck", "am_fenrir"}:
        from kokoro_onnx import Kokoro
        k_onnx, k_voices = resolve_kokoro(args.kokoro_dir)
        kokoro = Kokoro(str(k_onnx), str(k_voices))
        print(f"Loaded Kokoro fp32: {k_onnx}", flush=True)

    nemo_style_id = None
    if "nemo_female6" in needed_voices:
        nemo_style_id = resolve_nemo_style(args.nemo_url)
        print(f"Connected VOICEVOX Nemo ({args.nemo_url}), style_id={nemo_style_id}", flush=True)

    args.out_dir.mkdir(parents=True, exist_ok=True)
    t_start = time.perf_counter()
    generated = 0
    skipped = 0
    failed: list[dict] = []

    for idx, job in enumerate(jobs, 1):
        out_mp3 = args.out_dir / job["rel_path"]
        if not args.force and out_mp3.exists() and out_mp3.stat().st_size > 0:
            skipped += 1
            continue
        try:
            v = job["voice"]
            txt = job["text"]
            if v == "ljspeech":
                buf = io.BytesIO()
                with wave.open(buf, "wb") as wf:
                    piper_voice.synthesize_wav(txt, wf, syn_config=piper_cfg)
                wav_bytes = buf.getvalue()
            elif v in ("af_heart", "am_puck", "am_fenrir"):
                samples, sr = kokoro.create(txt, voice=v, speed=SPEED, lang="en-us")
                buf = io.BytesIO()
                sf.write(buf, samples, sr, format="WAV", subtype="PCM_16")
                wav_bytes = buf.getvalue()
            elif v == "nemo_female6":
                q_url = f"{args.nemo_url.rstrip('/')}/audio_query?speaker={nemo_style_id}&text={urllib.parse.quote(txt)}"
                req = urllib.request.Request(q_url, data=b"", method="POST")
                with urllib.request.urlopen(req, timeout=60) as r:
                    query = json.loads(r.read().decode("utf-8"))
                if job["pause"] is not None:
                    set_pause(query, job["pause"])
                query["speedScale"] = SPEED
                query["outputSamplingRate"] = 24000
                query["outputStereo"] = False
                s_req = urllib.request.Request(
                    f"{args.nemo_url.rstrip('/')}/synthesis?speaker={nemo_style_id}",
                    data=json.dumps(query).encode("utf-8"),
                    headers={"Content-Type": "application/json"},
                    method="POST",
                )
                with urllib.request.urlopen(s_req, timeout=60) as r:
                    wav_bytes = r.read()
            else:
                raise ValueError(f"Unknown voice: {v}")

            encode_mp3_loudnorm(ffmpeg, wav_bytes, out_mp3, job["sr"], job["bitrate"])
            generated += 1
        except Exception as exc:
            failed.append({"id": job["id"], "rel_path": job["rel_path"], "voice": job["voice"], "error": str(exc)})
            print(f"[FAIL] {job['rel_path']} ({job['voice']}): {exc}", flush=True)

        if generated > 0 and (generated % 100 == 0 or idx == len(jobs)):
            elapsed = time.perf_counter() - t_start
            rate = generated / elapsed if elapsed > 0 else 0
            print(f"[{idx}/{len(jobs)}] generated={generated}, skipped={skipped}, failed={len(failed)} ({rate:.1f} clips/s)", flush=True)

    total_bytes = sum(
        (args.out_dir / j["rel_path"]).stat().st_size
        for j in jobs
        if (args.out_dir / j["rel_path"]).exists()
    )
    report = {
        "sections": sorted(sections),
        "speed": SPEED,
        "planned": len(jobs),
        "generated": generated,
        "skipped": skipped,
        "failed_count": len(failed),
        "failed": failed,
        "voice_counts": dict(voice_counts),
        "total_mb": round(total_bytes / 1024 / 1024, 2),
        "elapsed_s": round(time.perf_counter() - t_start, 1),
    }
    report_path = args.out_dir / args.report_name
    report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("Report written:", report_path)
    print(json.dumps({k: v for k, v in report.items() if k != "failed"}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main(sys.argv[1:])
