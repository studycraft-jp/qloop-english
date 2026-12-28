"""Generate English example-sentence MP3 clips for vocab using Piper TTS.

Matches the commercial-safe English voice and loudness settings in
`scripts/regenerate_all_audio.py`:
  - Voice:   Piper `en_US-ljspeech-medium`
  - Speed:   1.3x (`length_scale = 1.0 / 1.3`)
  - Format:  Mono, 22050 Hz, 48 kbps MP3 (`libmp3lame`)
  - Audio:   `apad=pad_dur=0.4,loudnorm=I=-16:TP=-1.5:LRA=7,aresample=22050,atrim=...` (+0.05s tail pad)

Outputs:
  - `audio/ex/{id}.mp3`
  - Adds `"ex": "audio/ex/{id}.mp3"` to each entry in `data/vocab-audio.json`
    without modifying existing `"en"` or `"ja"` fields.

Resumable:
  - Skips clips whose MP3 already exists and is non-empty (unless `--force`).
  - Periodically persists `data/vocab-audio.json` via atomic replace.

Usage:
  python scripts/generate_vocab_ex_mp3.py 20
  python scripts/generate_vocab_ex_mp3.py 1-20
  python scripts/generate_vocab_ex_mp3.py 21-5000 --workers 4
  python scripts/generate_vocab_ex_mp3.py all --workers 4
  python scripts/generate_vocab_ex_mp3.py v001 v002 --force
"""

from __future__ import annotations

import argparse
import io
import json
import re
import shutil
import subprocess
import sys
import tempfile
import time
import wave
from concurrent.futures import ProcessPoolExecutor, as_completed
from pathlib import Path

from speech_text import speech_text

SPEED = 1.3
TARGET_SR = 22050
BITRATE = "48k"
TAIL_PAD = 0.05

ROOT = Path(__file__).resolve().parent.parent
VOCAB_JSON = ROOT / "data" / "vocab.json"
AUDIO_MAP_JSON = ROOT / "data" / "vocab-audio.json"
OUT_DIR = ROOT / "audio" / "ex"

DEFAULT_LJSPEECH_DIR = Path(r"C:\Users\22aoi\OneDrive\デスクトップ\Q loop Words\音声移行\models")
FALLBACK_LJSPEECH_DIR = Path(tempfile.gettempdir()) / "piper-models"

# Worker-local state for multiprocessing
_W_VOICE = None
_W_CFG = None
_W_FFMPEG = None


def find_ffmpeg() -> str:
    try:
        import imageio_ffmpeg  # type: ignore

        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        exe = shutil.which("ffmpeg")
        if exe:
            return exe
        raise FileNotFoundError("ffmpeg not found (neither imageio_ffmpeg nor system PATH)")


def resolve_ljspeech(model_dir: Path | None) -> tuple[Path, Path]:
    candidates = [model_dir] if model_dir else []
    candidates += [DEFAULT_LJSPEECH_DIR, FALLBACK_LJSPEECH_DIR]
    for d in candidates:
        if not d:
            continue
        onnx = d / "en_US-ljspeech-medium.onnx"
        cfg = d / "en_US-ljspeech-medium.onnx.json"
        if onnx.exists() and cfg.exists():
            return onnx, cfg
    raise FileNotFoundError(
        "en_US-ljspeech-medium.onnx(.json) not found in "
        + ", ".join(str(c) for c in candidates if c)
    )


def encode_mp3_loudnorm(
    ffmpeg: str,
    wav_bytes: bytes,
    out_mp3: Path,
    target_sr: int = TARGET_SR,
    bitrate: str = BITRATE,
    tail_pad: float = TAIL_PAD,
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
            "-threads", "1",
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
    if not tmp_mp3.exists() or tmp_mp3.stat().st_size == 0:
        tmp_mp3.unlink(missing_ok=True)
        raise ValueError("Encoded MP3 is 0 bytes")
    tmp_mp3.replace(out_mp3)


def _init_worker(onnx_path: str, cfg_path: str, ffmpeg_exe: str, ort_threads: int = 0) -> None:
    global _W_VOICE, _W_CFG, _W_FFMPEG
    try:
        from piper_tts import PiperVoice, SynthesisConfig  # type: ignore
        from piper_tts.config import PiperConfig  # type: ignore
        from piper_tts.voice import ESPEAK_DATA_DIR  # type: ignore
    except ImportError:
        from piper import PiperVoice, SynthesisConfig  # type: ignore
        from piper.config import PiperConfig  # type: ignore
        from piper.voice import ESPEAK_DATA_DIR  # type: ignore

    if ort_threads > 0:
        import onnxruntime

        cfg_dict = json.loads(Path(cfg_path).read_text(encoding="utf-8"))
        sess_opts = onnxruntime.SessionOptions()
        sess_opts.intra_op_num_threads = ort_threads
        sess_opts.inter_op_num_threads = 1
        session = onnxruntime.InferenceSession(
            onnx_path,
            sess_options=sess_opts,
            providers=["CPUExecutionProvider"],
        )
        _W_VOICE = PiperVoice(
            config=PiperConfig.from_dict(cfg_dict),
            session=session,
            espeak_data_dir=Path(ESPEAK_DATA_DIR),
            download_dir=Path.cwd(),
        )
    else:
        _W_VOICE = PiperVoice.load(onnx_path, config_path=cfg_path)
    _W_CFG = SynthesisConfig(length_scale=1.0 / SPEED)
    _W_FFMPEG = ffmpeg_exe


def _process_one(job: tuple[str, str, str]) -> tuple[str, float, str | None]:
    wid, text, out_path_str = job
    out_mp3 = Path(out_path_str)
    try:
        buf = io.BytesIO()
        with wave.open(buf, "wb") as wf:
            _W_VOICE.synthesize_wav(text, wf, syn_config=_W_CFG)
        wav_bytes = buf.getvalue()
        encode_mp3_loudnorm(_W_FFMPEG, wav_bytes, out_mp3)
        return wid, out_mp3.stat().st_size / 1024.0, None
    except Exception as exc:
        return wid, 0.0, str(exc)


def save_audio_map(audio_map: dict) -> None:
    tmp_path = AUDIO_MAP_JSON.with_suffix(".json.tmp")
    tmp_path.write_text(
        json.dumps(audio_map, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    tmp_path.replace(AUDIO_MAP_JSON)


def select_targets(all_words: list[dict], specs: list[str]) -> list[dict]:
    if not specs or specs == ["all"]:
        return all_words
    if len(specs) == 1 and re.fullmatch(r"\d+-\d+", specs[0]):
        s_idx, e_idx = map(int, specs[0].split("-"))
        return all_words[max(0, s_idx - 1) : e_idx]
    if len(specs) == 1 and specs[0].isdigit():
        return all_words[: int(specs[0])]
    wanted = set(specs)
    return [w for w in all_words if w["id"] in wanted]


def main(argv: list[str]) -> None:
    parser = argparse.ArgumentParser(
        description="Generate English vocab example MP3s (Piper en_US-ljspeech-medium, 1.3x, 48k mono, -16 LUFS)"
    )
    parser.add_argument(
        "targets",
        nargs="*",
        default=["all"],
        help="Target selection: 'all', count (e.g. '20'), 1-based range (e.g. '1-20'), or word IDs (e.g. 'v001 v002')",
    )
    parser.add_argument("--ljspeech-dir", type=Path, default=None, help="Directory containing en_US-ljspeech-medium.onnx(.json)")
    parser.add_argument("--force", action="store_true", help="Regenerate even if MP3 already exists")
    parser.add_argument("--workers", type=int, default=1, help="Number of worker processes (default: 1)")
    parser.add_argument("--save-every", type=int, default=100, help="Persist vocab-audio.json every N generated clips")
    args = parser.parse_args(argv)

    all_words = json.loads(VOCAB_JSON.read_text(encoding="utf-8"))
    targets = select_targets(all_words, args.targets)
    if not targets:
        print("No matching vocab entries.", file=sys.stderr)
        sys.exit(1)

    empty_ex = [w["id"] for w in targets if not str(w.get("example", "")).strip()]
    if empty_ex:
        print(f"ERROR: Empty example text found for {len(empty_ex)} entries: {empty_ex[:10]}", file=sys.stderr)
        sys.exit(1)

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    audio_map = json.loads(AUDIO_MAP_JSON.read_text(encoding="utf-8")) if AUDIO_MAP_JSON.exists() else {}

    pending_jobs: list[tuple[str, str, str]] = []
    skipped = 0
    map_updated = False

    for w in targets:
        wid = w["id"]
        text = speech_text(str(w["example"]).strip())
        out_mp3 = OUT_DIR / f"{wid}.mp3"
        rel_path = f"audio/ex/{wid}.mp3"
        if not args.force and out_mp3.exists() and out_mp3.stat().st_size > 0:
            skipped += 1
            entry = audio_map.setdefault(wid, {})
            if entry.get("ex") != rel_path:
                entry["ex"] = rel_path
                map_updated = True
        else:
            pending_jobs.append((wid, text, str(out_mp3)))

    t_start = time.perf_counter()
    generated = 0
    failed: list[dict] = []

    if pending_jobs:
        ffmpeg = find_ffmpeg()
        lj_onnx, lj_json = resolve_ljspeech(args.ljspeech_dir)
        workers = max(1, min(args.workers, len(pending_jobs)))
        print(
            f"Starting {len(pending_jobs)} pending jobs (skipped={skipped}, workers={workers}, speed={SPEED}x) "
            f"using {lj_onnx.name}",
            flush=True,
        )

        def handle_result(wid: str, kb: float, err: str | None) -> None:
            nonlocal generated, map_updated
            if err is not None:
                failed.append({"id": wid, "error": err})
                print(f"[FAIL] {wid}: {err}", flush=True)
                return
            generated += 1
            entry = audio_map.setdefault(wid, {})
            entry["ex"] = f"audio/ex/{wid}.mp3"
            map_updated = True
            done_now = generated + len(failed)
            if generated <= 5 or generated % args.save_every == 0 or done_now == len(pending_jobs):
                elapsed = time.perf_counter() - t_start
                rate = generated / elapsed if elapsed > 0 else 0.0
                print(
                    f"[{done_now + skipped}/{len(targets)}] {wid} ({kb:.1f} KB) | "
                    f"generated={generated}, skipped={skipped}, failed={len(failed)} ({rate:.1f} clips/s)",
                    flush=True,
                )
            if generated % args.save_every == 0:
                save_audio_map(audio_map)
                map_updated = False

        if workers == 1:
            _init_worker(str(lj_onnx), str(lj_json), ffmpeg, ort_threads=0)
            for job in pending_jobs:
                wid, kb, err = _process_one(job)
                handle_result(wid, kb, err)
        else:
            with ProcessPoolExecutor(
                max_workers=workers,
                initializer=_init_worker,
                initargs=(str(lj_onnx), str(lj_json), ffmpeg, 1),
            ) as pool:
                futures = [pool.submit(_process_one, job) for job in pending_jobs]
                for fut in as_completed(futures):
                    wid, kb, err = fut.result()
                    handle_result(wid, kb, err)

    if map_updated:
        save_audio_map(audio_map)

    elapsed = time.perf_counter() - t_start
    total_bytes = sum(
        (OUT_DIR / f"{w['id']}.mp3").stat().st_size
        for w in targets
        if (OUT_DIR / f"{w['id']}.mp3").exists()
    )
    print(
        f"Done: targets={len(targets)}, generated={generated}, skipped={skipped}, "
        f"failed={len(failed)}, size={total_bytes / 1024 / 1024:.2f} MB, elapsed={elapsed:.1f}s"
    )
    if failed:
        sys.exit(1)


if __name__ == "__main__":
    main(sys.argv[1:])
