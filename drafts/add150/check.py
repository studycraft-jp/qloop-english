#!/usr/bin/env python3
"""追加分 drafts/add150/part{3,4,6,7}.json の形を確かめる。使い方: python drafts/add150/check.py"""
import json, re, pathlib, collections
root = pathlib.Path(__file__).resolve().parents[2]
load = lambda p: json.loads(p.read_text(encoding='utf-8')) if p.exists() else []
old34, old6, old7 = (load(root / f'data/{n}.json') for n in ('part34', 'part6', 'part7'))
PLAN = {3: ('c', 401, 50), 4: ('t', 501, 50), 6: ('s', 901, 50), 7: ('s', 801, 50)}
norm = lambda s: re.sub(r'[^a-z0-9]+', ' ', s.lower()).strip()
def body(x):
    if 'lines' in x: return ' '.join(l['text'] for l in x['lines'])
    if 'passage' in x: return x['passage']
    return ' '.join(p['text'] for p in x['passages'])
def grams(s):
    w = norm(s).split()
    return {' '.join(w[i:i+8]) for i in range(len(w) - 7)}
seen = {}
for x in [y for y in old34 + old6 + old7]:
    for g in grams(body(x)): seen.setdefault(g, x['id'])
bad, warn = [], []
for part, (pre, start, need) in PLAN.items():
    d = load(root / f'drafts/add150/part{part}.json')
    print(f'Part {part}: {len(d)}/{need} セット')
    ans = collections.Counter()
    for k, x in enumerate(d):
        i = x.get('id', '?')
        def ng(m): bad.append(f'{i}: {m}')
        if i != f'{pre}{start + k}': ng(f'id は {pre}{start + k}')
        qs = x.get('questions', [])
        for n, q in enumerate(qs, 1):
            ch, ja = q.get('choices', []), q.get('choices_ja', [])
            if len(ch) != 4 or len(ja) != 4: ng(f'設問{n} choices / choices_ja は4つ')
            elif len({norm(c) for c in ch}) != 4: ng(f'設問{n} 選択肢が重複')
            if q.get('answer') not in (0, 1, 2, 3): ng(f'設問{n} answer は0〜3')
            else: ans[q['answer']] += 1
            if not q.get('explanation_ja'): ng(f'設問{n} explanation_ja がない')
        if part in (3, 4):
            if x.get('part') != part: ng('part の値')
            if len(qs) != 3: ng('設問は3つ')
            if any(not q.get('question') or not q.get('question_ja') for q in qs): ng('question / question_ja')
            sp = x.get('speakers', [])
            if not sp or any(l['s'] not in range(len(sp)) for l in x.get('lines', [])): ng('speakers と s が合わない')
            g = [s.get('gender') for s in sp]
            if g.count('female') > 2 or g.count('male') > 2: ng('同じ性別は2人まで')
            if part == 3:
                if len(x.get('translation_ja', '').split('／')) != len(x.get('lines', [])): ng('translation_ja の「／」区切りと発言の数が違う')
            elif len(sp) != 1 or len(x.get('lines', [])) not in (2, 3): ng('Part 4 は話し手1人、2〜3区切り')
        if part == 6:
            p = x.get('passage', '')
            if len(qs) != 4: ng('設問は4つ')
            if any(p.count(f'[{n}]') != 1 for n in (1, 2, 3, 4)): ng('[1]〜[4] は1回ずつ')
            if [q.get('kind') for q in qs].count('文挿入') != 1 or any(q.get('kind') not in ('文法', '語彙', '文挿入') for q in qs): ng('kind')
            if p.count('\n') != x.get('translation_ja', '').count('\n'): ng('本文と訳の改行の数が違う')
        if part == 7:
            ps = x.get('passages', [])
            want = {'single': (1, (3, 4)), 'double': (2, (4,)), 'triple': (3, (5,))}.get(x.get('format'))
            if not want or len(ps) != want[0] or len(qs) not in want[1]: ng('format / 文書の数 / 設問の数')
            for p in ps:
                if p.get('text', '').count('\n') != p.get('translation_ja', '').count('\n'): ng('本文と訳の改行の数が違う')
            paras = [t.strip() for p in ps for t in p.get('text', '').split('\n') if t.strip()]
            for n, q in enumerate(qs, 1):
                if not q.get('question'): ng(f'設問{n} question がない')
                ev = q.get('evidence')
                if ev is not None and sum(ev.strip() in t for t in paras) != 1: ng(f'設問{n} evidence がちょうど1行にない')
        dup = collections.Counter(seen[g] for g in grams(body(x)) if g in seen)
        if dup: warn.append(f'{i}: 8語以上の同じ並びが {", ".join(dup)} にある（定型句でなければ直す）')
        for g in grams(body(x)): seen.setdefault(g, i)
    total = sum(ans.values())
    allq = [q for x in d for q in x.get('questions', [])]
    if allq:
        long = 0
        for q in allq:
            L = [len(c) for c in q.get('choices', [])]
            a = q.get('answer')
            if len(L) == 4 and a in (0, 1, 2, 3) and L[a] == max(L) and L.count(L[a]) == 1: long += 1
        print(f'  正解が単独で最長 {long}/{len(allq)}')
        if long > len(allq) * 0.30:
            (bad if len(d) == need else warn).append(f'Part {part}: 正解だけ長い設問が多い（{long}/{len(allq)}、30%以下にする）')
    if part in (3, 4) and allq:
        intent = sum(bool(re.search(r'(mean|imply) when .* says|Why does .* say', q.get('question', ''))) for q in allq)
        print(f'  意図を問う設問 {intent}')
        if len(d) == need and intent < 15: bad.append(f'Part {part}: 意図を問う設問が {intent}（15以上にする）')
        flat = lambda s: s.replace('’', "'").replace('“', '"').replace('”', '"').lower()
        for x in d:
            text = flat(' '.join(l.get('text', '') for l in x.get('lines', [])))
            for q in x.get('questions', []):
                m = re.search(r'say[s]?, "(.+?)[,.?!]?"', flat(q.get('question', '')))
                if m and m.group(1) not in text: bad.append(f'{x.get("id")}: 引用が本文にない "{m.group(1)}"')
    if len(d) == need and part in (3, 4):
        t = collections.Counter(x.get('topic') for x in d)
        want_t = {x.get('topic') for x in old34 if x.get('part') == part}
        if set(t) != want_t or any(v != 5 for v in t.values()): bad.append(f'Part {part}: topic は各5（今は {dict(t)}）')
    if len(d) == need and part == 6:
        t = collections.Counter(x.get('docType') for x in d)
        want_t = {'メール': 6, 'お知らせ': 6, '記事': 6, '広告': 6, '社内文書': 6, '案内': 6, '手紙': 7, 'レビュー': 7}
        if dict(t) != want_t: bad.append(f'Part 6: docType の内訳（今は {dict(t)}）')
    if len(d) == need and part == 7:
        f3 = sum(x.get('format') == 'single' and len(x.get('questions', [])) == 3 for x in d)
        if f3 != 22: bad.append(f'Part 7: single の3問は22（今は {f3}）')
    if total:
        print('  正解の位置', {'ABCD'[n]: ans[n] for n in range(4)})
        if len(d) == need and max(ans[n] for n in range(4)) - min(ans[n] for n in range(4)) > 3:
            bad.append(f'Part {part}: 正解の位置の偏り')
    if part == 7 and len(d) == need:
        f = collections.Counter(x.get('format') for x in d)
        if (f['single'], f['double'], f['triple']) != (35, 9, 6): bad.append(f'Part 7: single 35 / double 9 / triple 6（今は {dict(f)}）')
for w in warn: print('注意', w)
for b in bad: print('NG', b)
print('エラー', len(bad), '件')
raise SystemExit(1 if bad else 0)
