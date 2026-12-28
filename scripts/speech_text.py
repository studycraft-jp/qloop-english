"""英語の読み上げ用に文を整える（画面に出す data の文は変えない）。"""

import re

_DIGITS = ["oh", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"]


def _phone(m: re.Match[str]) -> str:
    return ", ".join(" ".join(_DIGITS[int(d)] for d in part) for part in m.groups())


def speech_text(text: str) -> str:
    # espeak は「Ms.」を「エム・エス」と読む
    text = re.sub(r"\bMs\.", "Miz", text)
    # 電話番号のハイフンは「dash」と読まれるので、1桁ずつ読む
    return re.sub(r"\b(\d{3})-(\d{4})\b", _phone, text)
