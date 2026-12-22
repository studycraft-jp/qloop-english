"""日本語音声の読み上げ整形と上書き表のテスト。 python scripts/test_clean_ja_meaning.py"""

import unittest

from regenerate_all_audio import clean_ja_meaning, ja_reading_text, load_ja_overrides

CASES = [
    ("能力のある、〜できる", "能力のある、できる"),
    ("〜できない", "できない"),
    ("〜ではあるが", "ではあるが"),
    ("〜ではなくむしろ", "ではなくむしろ"),
    ("〜ではないか", "ではないか"),
    ("〜でない限り", "でない限り"),
    ("一方で、〜であるのに", "一方で、であるのに"),
    ("〜にもかかわらず", "にもかかわらず"),
    ("〜とは対照的に", "とは対照的に"),
    ("〜よりも", "よりも"),
    ("基準（複数形はcriteria）", "基準"),
    ("新規株式公開（IPO）", "新規株式公開IPO"),
    ("地下鉄（米）、地下道（英）、過去分詞（形）", "地下鉄、地下道、過去分詞"),
    ("…を延期する", "延期する"),
    ("（費用を）払い戻す", "費用を払い戻す"),
    # 現行どおりの助詞省略
    ("〜を延期する", "延期する"),
    ("〜について話し合う", "話し合う"),
    ("〜まで", "まで"),
    ("（〜を）避ける", "避ける"),
]


class CleanJaMeaningTest(unittest.TestCase):
    def test_cases(self):
        for src, want in CASES:
            with self.subTest(src=src):
                self.assertEqual(clean_ja_meaning(src), want)

    def test_overrides(self):
        overrides = load_ja_overrides()
        self.assertNotIn("v4869", overrides)  # 「過去最高値」は現行の読みが正しい
        self.assertEqual(len(overrides), 59)
        for wid, o in overrides.items():
            word = {"id": wid, "meaning": o["meaning"]}
            self.assertEqual(ja_reading_text(word, overrides), o["text"])
            with self.assertRaises(ValueError):
                ja_reading_text({"id": wid, "meaning": o["meaning"] + "x"}, overrides)


if __name__ == "__main__":
    unittest.main()
