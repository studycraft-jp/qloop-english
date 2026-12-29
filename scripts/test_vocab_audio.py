import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
load = lambda p: json.loads((ROOT / p).read_text("utf-8"))


class VocabAudioTest(unittest.TestCase):
    def test_every_word_has_three_clips(self):
        audio = load("data/vocab-audio-v2.json")
        self.assertEqual(list(audio), [w["id"] for w in load("data/vocab.json")])
        for wid, clips in audio.items():
            self.assertEqual(sorted(clips), ["en", "ex", "ja"], wid)
            for src, start, end in clips.values():
                self.assertTrue((ROOT / src).is_file(), src)
                self.assertTrue(0 < start < end, wid)

    def test_nothing_waits_for_rerecording(self):
        """公開の前に rerecord_vocab.py を実行する。"""
        pending = load("scripts/vocab_audio_pending.json")
        self.assertEqual(sum(map(len, pending.values())), 0, "録り直し待ちがあります")


if __name__ == "__main__":
    unittest.main()
