import { ask, nil } from './sheet.js';
import { formLink } from './forms.js';
import { load, getSettings, setSettings, exportBackup, parseBackup, restoreBackup, resetLearning, getQuestionFlags, getLastChoices, getHistory } from './storage.js';
import { dateStr, addDays } from './srs.js';
import { runQuiz, esc, shuffle, choiceBadgeHtml, choiceJaHtml, answerReason, questionTools, addQuestionFlag, passageLayout, bindPart7Evidence } from './quiz.js';
import { runSetQuiz, setQuestions } from './setquiz.js';
import { p5Options } from './part5.js';
import { p6Options } from './part6.js';
import { p7Options } from './part7.js';
import { lsOptions } from './listening.js';
import { p3Options, p4Options } from './part34.js';
import { p1Options } from './part1.js';
import { speechSupported, stopSpeech } from './speech.js';
import { getPlanState, statsCountdownHTML, examSettingsHTML, bindExamSettings } from './plan.js';
import { setSplitMode, scrollSourceToEvidence } from './bilingual.js';
import { isAdFree, applyAdFreeInput } from './adfree.js';

// 記録タブ最下部の「合言葉入力カード」を表示するか（true に戻すと再表示される）
const SHOW_ADFREE_CARD = false;

// 学習の種類（ログのキー）。単語以外は [正解数, 解答数]
const KINDS = [['p1', 'Part 1'], ['ls', 'Part 2'], ['p3', 'Part 3'], ['p4', 'Part 4'], ['p5', 'Part 5'], ['p6', 'Part 6'], ['p7', 'Part 7']];
const sumKinds = d => KINDS.reduce(([c, n], [k]) => [c + (d?.[k]?.[0] ?? 0), n + (d?.[k]?.[1] ?? 0)], [0, 0]);
const activity = d => d ? (d.vocab ?? 0) + sumKinds(d)[1] : 0;
const pct = ([c, n]) => n ? `${Math.round(c / n * 100)}%` : '—';
const accClass = (c, n) => !n ? '' : c / n >= 0.8 ? 'good' : c / n >= 0.6 ? 'mid' : 'bad';

export function streak(log, today, restDays = getPlanState().restDays) {
  const active = d => activity(log[d]) > 0;
  const keep = d => active(d) || restDays[d] === 1;
  let day = keep(today) ? today : addDays(today, -1); // 今日まだなら昨日から数える
  let n = 0;
  let steps = 0;
  while (steps < 4000 && keep(day)) {
    if (active(day)) n++;
    day = addDays(day, -1);
    steps++;
  }
  return n;
}

function questionsMatching(data, matches) {
  const parts = [
    [p1Options, data.part1 ?? []], [lsOptions, data.listening],
    [p3Options, (data.part34 ?? []).filter(s => s.part === 3)],
    [p4Options, (data.part34 ?? []).filter(s => s.part === 4)],
    [p5Options, data.part5], [p6Options, data.part6 ?? []], [p7Options, data.part7 ?? []],
  ];
  return parts.flatMap(([options, source]) => {
    const questions = options.title ? setQuestions(source) : source.map(q => ({ id: q.id, q }));
    return questions.filter(item => matches(item, options)).map(item => ({ ...item, options }));
  });
}

function flaggedQuestions(data) {
  const flags = getQuestionFlags();
  return questionsMatching(data, item => flags[item.id]);
}

const normalize = text => String(text ?? '').normalize('NFKC').toLowerCase().trim();

function showQuestions(el, data, query = null, limit = 50) {
  const searching = query !== null;
  const keyword = normalize(query);
  const items = !searching ? flaggedQuestions(data) : !keyword ? [] : questionsMatching(data, ({ q, set, n, id }, options) => {
    const preview = set ? options.summaryText(set, q, n) : options.summaryText(q);
    return [id, preview, q.question_ja, q.explanation_ja, ...q.choices].some(value => normalize(value).includes(keyword));
  });
  el.innerHTML = `
    <button class="btn sm" id="flagBack">← 記録に戻る</button>
    <h2 class="sec">${searching ? '問題検索' : '要注意の問題'}</h2>
    ${searching ? `<form class="question-search">
      <input class="vl-search" type="search" aria-label="問題のキーワード" placeholder="キーワード・問題ID" value="${esc(query)}">
      <button class="btn" type="submit">検索</button>${keyword && !items.length ? '<button class="btn sm" type="button" id="clearQuery">条件を解除</button>' : ''}</form>` : ''}
    ${!searching || keyword ? `<p class="hint" role="status">${items.length} 問</p>` : ''}
    ${!items.length && (!searching || keyword) ? `<div class="empty">${nil('該当する問題はありません')}</div>` : ''}
    ${(searching ? items.slice(0, limit) : items).map(({ options, set, q, n, id }, index) => {
      const part = options.kind === 'ls' ? 2 : Number(options.kind.slice(1));
      const label = set ? options.title(set) : options.summaryTag?.(q);
      // 写真描写の結果用テキストには正解が含まれるため、一覧には写真を使う。
      const preview = part === 1
        ? `<img src="${esc(q.image)}" alt="出題写真" loading="lazy" width="96">`
        : esc(set ? options.summaryText(set, q, n) : options.summaryText(q));
      const disabled = part <= 4 && !speechSupported;
      return `<button class="cta flagged-item" data-index="${index}" ${disabled ? 'disabled' : ''}>
        <b>Part ${part} · ${esc(label)} ${set ? '設問 ' + n : esc(id)}</b>
        <span>${preview}</span><i>→</i></button>`;
    }).join('')}
    ${searching && items.length > limit ? '<button class="btn wide" id="moreQuestions">さらに表示</button>' : ''}`;
  if (searching) {
    const form = el.querySelector('.question-search');
    form.querySelector('#clearQuery')?.addEventListener('click', () => {
      showQuestions(el, data, '');
      el.querySelector('.question-search input').focus();
    });
    form.onsubmit = event => {
      event.preventDefault();
      showQuestions(el, data, form.querySelector('input').value.trim());
    };
    const more = el.querySelector('#moreQuestions');
    if (more) more.onclick = () => {
      showQuestions(el, data, query, limit + 50);
      el.querySelectorAll('.flagged-item')[limit]?.scrollIntoView({ block: 'center' });
    };
  }
  el.querySelector('#flagBack').onclick = () => renderStats(el, data);
  el.querySelectorAll('.flagged-item').forEach(button => {
    button.onclick = () => {
      const { options, set, q, id } = items[button.dataset.index];
      const onExit = () => showQuestions(el, data, query, limit);
      const homeLabel = searching ? '検索結果に戻る' : '要注意一覧に戻る';
      if (set) runSetQuiz(el, { ...options, homeLabel, sets: [set], onlyIds: new Set([id]), onExit });
      else {
        const item = options.kind === 'p1' ? { ...q, genre: 'Part 1' } : q;
        runQuiz(el, { ...options, homeLabel, items: [item], onExit });
      }
    };
  });
  window.scrollTo(0, 0);
}

function showReviewPreview(el, data, heading, entries, onStart, size = `${entries.length} 問`) {
  const LETTERS = 'ABCD';
  const last = getLastChoices();
  el.innerHTML = `
    <button class="btn sm" id="rvBack">← 記録に戻る</button>
    <h2 class="sec">${esc(heading)}（${size}）</h2>
    <p class="hint">間違えた問題の一覧を確認してから復習を始められます。正解すると間違いリストから消えます。</p>
    <button class="cta primary" id="rvStart"><b>復習を始める（${size}）</b><span>ランダム順で出題</span><i>→</i></button>
    <ul class="rows review-preview">${entries.map(({ id, label, preview }) => {
      const prev = Number.isInteger(last[id]) ? `前回の解答：${LETTERS[last[id]]}` : '';
      return `<li class="row review-preview-row">
        <span class="name">${esc(label)}</span>
        ${prev ? `<span class="meta">${prev}</span>` : ''}
        <span class="review-preview-text">${preview}</span>
      </li>`;
    }).join('')}</ul>`;
  el.querySelector('#rvBack').onclick = () => renderStats(el, data);
  el.querySelector('#rvStart').onclick = onStart;
  window.scrollTo(0, 0);
}

const rowIcon = (path, tone) => `<span class="row-icon-box tone-${tone}" aria-hidden="true"><svg class="word-icon" viewBox="0 0 24 24"><path d="${path}"/></svg></span>`;
const ICON_SEARCH = 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm9 16-4.3-4.3';
const ICON_FLAG = 'M5 21V4c5-4 9 4 15 0v10c-6 4-10-4-15 0';
const ICON_HISTORY = 'M12 7v5l3 2M12 3a9 9 0 1 0 9 9 9 9 0 0 0-9-9z';
const ICON_REVIEW = 'M3 12a9 9 0 1 0 3-6.7L3 8m0-5v5h5';

const HIST_LETTERS = 'ABCD';
const KIND_LABEL = Object.fromEntries(KINDS);

function historyDateParts(sec) {
  const d = new Date(sec * 1000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return { dateKey: `${y}-${m}-${day}`, dateDisp: `${y}/${d.getMonth() + 1}/${d.getDate()}`, time: `${hh}:${mm}` };
}

function showHistory(el, data, state = {}) {
  stopSpeech();
  setSplitMode(false);
  document.body.classList.remove('inquiz');
  const partFilter = state.part ?? 'all';
  const resultFilter = state.result ?? 'all';
  const limit = state.limit ?? 50;

  const lookup = new Map();
  for (const item of questionsMatching(data, () => true)) {
    lookup.set(`${item.options.kind}:${item.id}`, item);
    if (!lookup.has(item.id)) lookup.set(item.id, item);
  }

  const allResolved = getHistory().slice().reverse().map(entry => {
    const item = lookup.get(`${entry.k}:${entry.id}`) ?? lookup.get(entry.id);
    return item ? { entry, item } : null;
  }).filter(Boolean);

  const byPart = partFilter === 'all' ? allResolved : allResolved.filter(x => x.entry.k === partFilter);
  const wrongCount = byPart.filter(x => x.entry.ok === 0).length;
  const okCount = byPart.filter(x => x.entry.ok === 1).length;
  const filtered = resultFilter === 'ng' ? byPart.filter(x => x.entry.ok === 0)
    : resultFilter === 'ok' ? byPart.filter(x => x.entry.ok === 1)
      : byPart;

  const today = dateStr();
  const yesterday = addDays(today, -1);
  const shown = filtered.slice(0, limit);
  const groupedHtml = [];
  let prevDate = '';
  shown.forEach(({ entry, item }, index) => {
    const { dateKey, dateDisp, time } = historyDateParts(entry.t);
    if (dateKey !== prevDate) {
      if (prevDate) groupedHtml.push('</ul>');
      const heading = dateKey === today ? '今日' : dateKey === yesterday ? '昨日' : dateDisp;
      groupedHtml.push(`<h3 class="hist-date">${esc(heading)}</h3><ul class="reslist session-list hist-list">`);
      prevDate = dateKey;
    }
    const { options, set, q, n, id } = item;
    const partName = KIND_LABEL[entry.k] ?? `Part ${options.kind.slice(1)}`;
    const subTag = set ? `${options.title(set)} 設問${n}` : (options.summaryTag?.(q) || id);
    const preview = entry.k === 'p1'
      ? `写真描写（${esc(id)}）`
      : esc(set ? options.summaryText(set, q, n) : options.summaryText(q));
    groupedHtml.push(`<li><button type="button" data-hidx="${index}">
      <span class="${entry.ok ? 'o' : 'x'}" aria-label="${entry.ok ? '正解' : '不正解'}">${entry.ok ? '○' : '×'}</span>
      <span class="t"><small>${esc(partName)} · ${esc(subTag)} · ${time}</small>${preview}</span>
      <span aria-hidden="true">›</span>
    </button></li>`);
  });
  if (prevDate) groupedHtml.push('</ul>');

  el.innerHTML = `
    <div><button class="btn sm" id="histBack">← 記録に戻る</button></div>
    <h2 class="sec">解いた問題の履歴</h2>
    <div class="hist-filters">
      <label class="word-range">パート<select id="histPart">
        <option value="all" ${partFilter === 'all' ? 'selected' : ''}>すべて（${allResolved.length}）</option>
        ${KINDS.map(([k, name]) => {
          const c = allResolved.filter(x => x.entry.k === k).length;
          return `<option value="${k}" ${partFilter === k ? 'selected' : ''}>${name}（${c}）</option>`;
        }).join('')}
      </select></label>
      <div class="chips hist-chips" role="group" aria-label="正誤で絞り込み">
        <button type="button" class="chip" data-res="all" aria-pressed="${resultFilter === 'all'}">すべて<span class="cn">${byPart.length}</span></button>
        <button type="button" class="chip" data-res="ng" aria-pressed="${resultFilter === 'ng'}">不正解<span class="cn">${wrongCount}</span></button>
        <button type="button" class="chip" data-res="ok" aria-pressed="${resultFilter === 'ok'}">正解<span class="cn">${okCount}</span></button>
      </div>
    </div>
    <p class="hint" role="status">${filtered.length} 件表示（最新1,000件まで自動保存）</p>
    ${shown.length ? groupedHtml.join('') : `<div class="empty">${nil('該当する履歴はありません')}</div>`}
    ${filtered.length > limit ? '<button type="button" class="btn wide" id="histMore">さらに表示</button>' : ''}`;

  el.querySelector('#histBack').onclick = () => renderStats(el, data);
  el.querySelector('#histPart').onchange = e => {
    showHistory(el, data, { part: e.target.value, result: resultFilter, limit: 50 });
  };
  el.querySelectorAll('.hist-chips .chip').forEach(btn => {
    btn.onclick = () => showHistory(el, data, { part: partFilter, result: btn.dataset.res, limit: 50 });
  });
  el.querySelector('#histMore')?.addEventListener('click', () => {
    showHistory(el, data, { part: partFilter, result: resultFilter, limit: limit + 50 });
  });
  el.querySelectorAll('[data-hidx]').forEach(btn => {
    btn.onclick = () => showHistoryDetail(el, data, filtered, Number(btn.dataset.hidx), { part: partFilter, result: resultFilter, limit });
  });
  if (state.focusIndex !== undefined) {
    const row = el.querySelector(`[data-hidx="${state.focusIndex}"]`);
    if (row) {
      row.focus({ preventScroll: true });
      row.scrollIntoView({ block: 'center' });
      return;
    }
  }
  window.scrollTo(0, 0);
}

function showHistoryDetail(el, data, list, index, state) {
  stopSpeech();
  document.body.classList.add('inquiz');
  const { entry, item } = list[index];
  const { options, set, q, n, id } = item;
  const chosen = entry.c;
  const ok = entry.ok === 1;
  const { dateDisp, time } = historyDateParts(entry.t);
  const filled = set ? Object.fromEntries(set.questions.map((sq, k) => [k + 1, sq.choices[sq.answer]])) : {};
  const layoutPassage = passageLayout(options.kind);

  if (options.reviewSource) {
    setSplitMode(true);
    const qHtml = (options.reviewQuestion ?? options.question)(q, set, n);
    const extraHtml = (options.reviewExtra ?? options.extra)?.(q, set, n, true) ?? '';
    el.innerHTML = `
      <div class="qbar">
        <button class="btn sm" id="histListBtn">履歴一覧</button>
        <span class="cnt">${index + 1} / ${list.length}</span>
        <button class="btn sm" id="histStatsBtn">記録に戻る</button>
      </div>
      <div class="split-review">
        <section class="split-source" aria-label="本文と訳">${options.reviewSource(set ?? q, { n, q, filled, answered: true, showFull: true })}</section>
        <section class="split-explain" aria-label="解説">
          <p class="hint hist-detail-time">${esc(dateDisp)} ${time} に解答</p>
          <div class="qcard">${qHtml}</div>
          <ul class="choices">${q.choices.map((choice, k) => `
            <li class="choice ${k === q.answer ? 'is-correct' : k === chosen ? 'is-wrong' : 'is-dim'}">
              <span class="key">${HIST_LETTERS[k]}</span><span class="ctext">${esc(choice)}${choiceJaHtml(q, k)}</span>${choiceBadgeHtml(k, q.answer, chosen)}
            </li>`).join('')}</ul>
          <div id="qFb"><div class="fb">
            <div class="verdict ${ok ? 'ok' : 'ng'}"><span class="mark">${ok ? '○' : '×'}</span>
              <div><b>${ok ? '正解' : '不正解'}</b><span>あなたの解答 ${HIST_LETTERS[chosen] ?? '—'} ／ 正解 ${HIST_LETTERS[q.answer]}</span></div></div>
            ${answerReason(q.explanation_ja)}<div class="expl">${answerReason(q.explanation_ja, true)}${extraHtml}</div>
          </div></div>
        </section>
      </div>
      <div class="actionbar split-actionbar"><div class="in two">
        <button class="btn" id="hPrev" ${index ? '' : 'disabled'}>前の履歴</button>
        <button class="btn primary" id="hNext">${index + 1 < list.length ? '次の履歴' : '履歴一覧'}</button>
      </div></div>`;
    if (speechSupported) options.bind?.(el, set ?? q);
    questionTools(el, options.kind, id, q.sentence || q.script || q.question || set?.passage);
    addQuestionFlag(el, id);
    options.afterAnswer?.(el, q);
    el.querySelector('#histListBtn').onclick = () => showHistory(el, data, { ...state, focusIndex: index });
    el.querySelector('#histStatsBtn').onclick = () => { stopSpeech(); setSplitMode(false); renderStats(el, data); };
    el.querySelector('#hPrev').onclick = () => showHistoryDetail(el, data, list, index - 1, state);
    el.querySelector('#hNext').onclick = () => index + 1 < list.length
      ? showHistoryDetail(el, data, list, index + 1, state)
      : showHistory(el, data, { ...state, focusIndex: index });
    requestAnimationFrame(() => scrollSourceToEvidence(el, true));
    return;
  }

  setSplitMode(false);
  el.innerHTML = `
    <div class="qbar">
      <button class="btn sm" id="histListBtn">履歴一覧</button>
      <span class="cnt">${index + 1} / ${list.length}</span>
      <button class="btn sm" id="histStatsBtn">記録に戻る</button>
    </div>
    <p class="hint hist-detail-time">${esc(dateDisp)} ${time} に解答</p>
    ${set ? `<details class="stim" open><summary>${esc(options.title(set))}</summary>
      <div class="stimbody">${options.stimulus(set, { n, filled, answered: true, showFull: true })}</div></details>` : ''}
    <div class="qcard">${options.question(q, set, n)}</div>
    <ul class="choices">${q.choices.map((choice, k) => `
      <li class="choice ${k === q.answer ? 'is-correct' : k === chosen ? 'is-wrong' : 'is-dim'}">
        <span class="key">${HIST_LETTERS[k]}</span><span class="ctext">${esc(choice)}${choiceJaHtml(q, k)}</span>${choiceBadgeHtml(k, q.answer, chosen)}
      </li>`).join('')}</ul>
    <div id="qFb"><div class="fb">
      <div class="verdict ${ok ? 'ok' : 'ng'}"><b>${ok ? '正解' : '不正解'}</b>
        <div>あなたの解答　${HIST_LETTERS[chosen] ?? '—'}<br>正解　${HIST_LETTERS[q.answer]}</div></div>
      ${answerReason(q.explanation_ja)}<div class="expl">${options.kind === 'p7' && set ? `<p><button type="button" class="btn sm evidence-btn" data-qidx="${n - 1}">本文の根拠へ</button></p>` : ''}${answerReason(q.explanation_ja, true)}${options.extra?.(q, set, n, true) ?? ''}</div>
    </div></div>
    <div class="actionbar"><div class="in two">
      <button class="btn" id="hPrev" ${index ? '' : 'disabled'}>前の履歴</button>
      <button class="btn primary" id="hNext">${index + 1 < list.length ? '次の履歴' : '履歴一覧'}</button>
    </div></div>`;

  if (options.kind === 'p5') {
    const blank = el.querySelector('.qcard .blank');
    if (blank) {
      blank.textContent = q.choices[q.answer];
      blank.classList.add('filled');
    }
  }
  if (speechSupported) options.bind?.(el, set ?? q);
  questionTools(el, options.kind, id, q.sentence || q.script || q.question || set?.passage);
  addQuestionFlag(el, id);
  options.afterAnswer?.(el, q);
  if (set) layoutPassage(el);
  if (options.kind === 'p7' && set) bindPart7Evidence(el, () => q);

  el.querySelector('#histListBtn').onclick = () => showHistory(el, data, { ...state, focusIndex: index });
  el.querySelector('#histStatsBtn').onclick = () => { stopSpeech(); renderStats(el, data); };
  el.querySelector('#hPrev').onclick = () => showHistoryDetail(el, data, list, index - 1, state);
  el.querySelector('#hNext').onclick = () => index + 1 < list.length
    ? showHistoryDetail(el, data, list, index + 1, state)
    : showHistory(el, data, { ...state, focusIndex: index });
  window.scrollTo(0, 0);
}

export function renderStats(el, data) {
  setSplitMode(false);
  document.body.classList.remove('inquiz');
  const log = load('log', {});
  const wrong = load('wrong', {});
  const genre = load('genre', {});
  const today = dateStr();
  const t = log[today] ?? {};
  const [tc, tn] = sumKinds(t);
  const partTotals = Object.fromEntries(KINDS.map(([k]) => [k, [0, 0]]));
  for (const d of Object.values(log)) for (const [k] of KINDS) {
    partTotals[k][0] += d[k]?.[0] ?? 0; partTotals[k][1] += d[k]?.[1] ?? 0;
  }
  const row = (name, c, n) => `<li class="row"><span class="name">${esc(name)}</span>
      <span class="acc ${n ? accClass(c, n) : ''}">${n ? pct([c, n]) : '未解答'}</span>
      <div class="bar"><span style="width:${n ? c / n * 100 : 0}%"></span></div>
      <span class="meta">${n ? `${c} / ${n} 正解` : '未解答'}</span></li>`;
  const hasAnyPart = KINDS.some(([k]) => partTotals[k][1] > 0);
  const partRows = hasAnyPart ? KINDS.map(([k, name]) => row(name, ...partTotals[k])).join('') : '';

  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const step = Math.max(1, Math.ceil(Math.max(...days.map(d => activity(log[d]))) / 2));
  const max = step * 2;
  const bars = days.map(d => `<div class="bar-col ${d === today ? 'today' : ''}">
      <div class="bar-track" title="${d}　${activity(log[d])}問"><div class="col" style="height:${activity(log[d]) / max * 100}%"></div></div>
      <span aria-label="${d}、${activity(log[d])}問">${+d.slice(5, 7)}/${+d.slice(8)}</span></div>`).join('');

  // ジャンル・種類別。Part 3/4 はパート別の行と同じなので除く。接頭辞なしは Part 5 のジャンル。
  const genreRows = Object.entries(genre).filter(([g]) => !g.startsWith('Part '))
    .sort((a, b) => a[1][0] / a[1][1] - b[1][0] / b[1][1])
    .map(([g, [c, n]]) => row(/^P[67] /.test(g) ? g.replace(/^P(\d) /, 'Part $1　') : `Part 5　${g}`, c, n)).join('');

  const wrongP5 = data.part5.filter(q => wrong[q.id]);
  const wrongLs = data.listening.filter(q => wrong[q.id]);
  const wrongP1 = (data.part1 ?? []).filter(q => wrong[q.id]).map(q => ({ ...q, genre: 'Part 1' }));
  // セット問題: 間違えた設問のid（"<セットid>-<番号>"）と、それを含むセット
  const setWrong = sets => {
    const ids = new Set(), hit = [];
    for (const set of sets ?? []) {
      let any = false;
      set.questions.forEach((_, k) => { const id = `${set.id}-${k + 1}`; if (wrong[id]) { ids.add(id); any = true; } });
      if (any) hit.push(set);
    }
    return { ids, sets: hit };
  };
  const w6 = setWrong(data.part6), w7 = setWrong(data.part7);
  const w3 = setWrong((data.part34 ?? []).filter(s => s.part === 3)), w4 = setWrong((data.part34 ?? []).filter(s => s.part === 4));
  const s = getSettings();
  const historyCount = getHistory().length;
  const hasActivity = Object.values(log).some(day => activity(day) > 0)
    || Object.keys(wrong).length > 0 || Object.keys(getQuestionFlags()).length > 0 || historyCount > 0;

  const flaggedCount = flaggedQuestions(data).length;
  const reviewParts = [
    ['rvP1', 'リスニング Part 1', wrongP1.length, true], ['rvLs', 'リスニング Part 2', wrongLs.length, true],
    ['rvP3', 'リスニング Part 3', w3.sets.length, true], ['rvP4', 'リスニング Part 4', w4.sets.length, true],
    ['rvP5', 'Part 5', wrongP5.length, false], ['rvP6', 'Part 6', w6.sets.length, false], ['rvP7', 'Part 7', w7.sets.length, false],
  ].filter(([, , n]) => n > 0);
  el.innerHTML = `
    <h2 class="sec" data-day="${today}">今日の学習</h2>
    ${!hasActivity ? `<div class="panel"><p>1問解くと、ここに学習記録が表示されます。</p>
      <button class="btn primary" id="firstPractice">リーディングを練習する</button>
      <button class="btn" id="findQuestions">問題を探す</button></div>` : `<div class="summary">
      <div class="stat"><div class="num">${streak(log, today)}<small> 日</small></div><div class="lbl">連続学習</div></div>
      <div class="stat"><div class="num">${t.vocab ?? 0}<small> 枚</small></div><div class="lbl">今日の単語</div></div>
      <div class="stat"><div class="num">${pct([tc, tn])}</div><div class="lbl">今日の正答率${tn ? `（${tn}回答）` : ''}</div></div>
    </div>

    <h2 class="sec">問題の復習</h2>
    <div class="list-card review-list">
    <button class="cta has-icon" id="findQuestions">${rowIcon(ICON_SEARCH, 'navy')}<b>問題を探す</b><span>キーワード・問題ID</span><i>›</i></button>
    <button class="cta has-icon" id="flagList" ${flaggedCount ? '' : 'disabled'}>${rowIcon(ICON_FLAG, 'yellow')}<b>要注意の問題一覧</b><span>${flaggedCount} 問</span><i>›</i></button>
    <button class="cta has-icon" id="historyList" ${historyCount ? '' : 'disabled'}>${rowIcon(ICON_HISTORY, 'green')}<b>解いた問題の履歴</b><span>${historyCount} 件</span><i>›</i></button>
      <h3>間違えた問題の復習</h3>
    ${reviewParts.length
      ? reviewParts.map(([id, name, n, audio]) => `<button class="cta has-icon" id="${id}" ${!audio || speechSupported ? '' : 'disabled'}>${rowIcon(ICON_REVIEW, 'red')}<b>${name}</b><span>${n} 問</span><i>›</i></button>`).join('')
      : '<p class="hint" style="padding:10px 14px">復習待ちの問題はありません。</p>'}
    </div>
    <p class="hint practice-note">復習で正解すると、間違いリストから消えます。要注意のチェックは解説で外せます。</p>

    <h2 class="sec">直近7日の学習量</h2>
    <div class="panel"><div class="activity-chart">
      <div class="chart-axis"><span>${max}</span><span>${step}</span><span>0</span></div>
      <div class="bars">${bars}</div></div><small class="hint">単位は問です。単語カード1枚と、Part 3・4・6・7の設問1つを、それぞれ1問と数えます。</small></div>
    ${partRows ? `<h2 class="sec">パート別の正答率</h2><ul class="rows">${partRows}</ul>` : ''}
    ${genreRows ? `<details class="stats-group"><summary>種類別の正答率</summary><ul class="rows">${genreRows}</ul></details>` : ''}
    `}
    ${statsCountdownHTML(today)}
    <details class="stats-group" id="statsSettings"><summary><b class="closed-label">設定</b><b class="open-label">設定を閉じる</b></summary>
    <div class="panel">
      ${examSettingsHTML(today)}
      <label>読み上げ速度 <b id="rateV">${Number(s.rate).toFixed(1)}倍</b><input id="setRate" type="range" min="0.6" max="1.2" step="0.1" value="${s.rate}"></label>
      <p class="hint">遅い 0.6倍 〜 速い 1.2倍。練習中は、ここで選んだ速さが基準です。</p>
      <label class="chk"><input id="setAuto" type="checkbox" role="switch" ${s.autoSpeak !== false ? 'checked' : ''}> 単語カードが出たら自動で発音する</label>
      <label class="chk"><input id="setFlick" type="checkbox" role="switch" ${s.flick !== false ? 'checked' : ''}> 単語カードを左右のフリックで仕分ける</label>
      <button class="btn" id="checkUpdate" type="button">アプリの新しい版を確認</button>
      <p class="hint" id="updateStatus" role="status"></p>
      <button class="btn install-guide-restore" id="restoreInstallGuide" type="button">ホーム画面への追加方法を表示</button>
      <div class="reset-setting">
        <button class="btn danger" id="resetLearning">学習記録をリセット</button>
        <p class="hint">単語・問題の学習履歴、復習リスト、模試の記録が消えます。テーマ・読み上げ速度・試験日などの設定と表示状態は残ります。</p>
      </div>
      <input type="file" id="bkFile" accept="application/json,.json" hidden>
    </div></details>
    <details class="stats-group"><summary>記録・バックアップ</summary><div class="panel">
      <p>学習記録はこのブラウザに保存されます。端末の変更やブラウザのデータ削除の前に、ファイルに書き出してください。</p>
      <p class="hint">iPhoneではSafariとホーム画面のアプリで記録が分かれることがあります。使い続ける方でバックアップを読み込めます。</p>
      <p class="hint" id="bkStatus" role="status"></p>
      <button class="btn" id="bkExport">バックアップを書き出す</button>
      <button class="btn" id="bkImport">バックアップを読み込む</button>
    </div></details>
    ${SHOW_ADFREE_CARD ? `<section class="panel adfree-card" aria-label="合言葉の入力">
      <h3>合言葉を持っている人へ</h3>
      ${isAdFree()
        ? '<p class="hint">この端末では合言葉が適用済みです。広告は表示されません。</p>'
        : `<p class="hint">もらったリンクを、普段使っているこの画面に貼り付けてください。</p>
      <div class="adfree-row">
        <input id="adfreeInput" type="text" placeholder="リンクを貼り付け" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="合言葉リンク">
        <button class="btn primary sm" id="adfreeApply" type="button">適用</button>
      </div>
      <p class="hint" id="adfreeStatus" role="status"></p>`}
    </section>` : ''}
    <footer class="trademark-note">
      <nav class="footer-links" aria-label="アプリ情報・お問い合わせ">
        <div class="footer-row">
          <a href="privacy.html">プライバシーポリシー</a>
          <a href="terms.html">利用規約</a>
          <a href="credits.html">クレジット</a>
          <a href="https://www.instagram.com/qloop_english/" target="_blank" rel="noopener noreferrer">Instagram</a>
          <a href="https://x.com/qloop_english" target="_blank" rel="noopener noreferrer">X</a>
        </div>
        <div class="footer-feedback-row" id="footerFeedback"></div>
      </nav>
      <div class="footer-legal">
        <p>TOEIC®はETSの登録商標です。本サービスはETSの承認・推奨を受けたものではありません（非公式アプリです）。</p>
        <p lang="en">TOEIC is a registered trademark of ETS. This product is not endorsed or approved by ETS.</p>
      </div>
    </footer>`;

  el.querySelector('#footerFeedback').append(formLink('feedback'));
  const adfreeInput = el.querySelector('#adfreeInput');
  if (adfreeInput) {
    const applyAdfree = async () => {
      const status = el.querySelector('#adfreeStatus');
      const ok = await applyAdFreeInput(adfreeInput.value).catch(() => false);
      if (ok) {
        adfreeInput.value = '';
        el.querySelector('.adfree-card').innerHTML =
          '<h3>合言葉を持っている人へ</h3><p class="hint">適用しました。この端末では広告が表示されません。</p>';
      } else {
        status.textContent = '合言葉が確認できませんでした。リンク全体を貼り付けているか確認してください。';
      }
    };
    el.querySelector('#adfreeApply').onclick = applyAdfree;
    adfreeInput.addEventListener('keydown', e => { if (e.key === 'Enter') applyAdfree(); });
  }
  const settings = el.querySelector('#statsSettings');
  const openGoal = el.querySelector('#openExamSettings');
  if (openGoal) {
    settings.ontoggle = () => {
      openGoal.textContent = settings.open ? '閉じる' : '設定する';
      openGoal.setAttribute('aria-expanded', String(settings.open));
    };
    openGoal.onclick = () => {
      settings.open = !settings.open;
      if (settings.open) el.querySelector('#statsGoalDate').focus();
    };
  }
  el.querySelector('#firstPractice')?.addEventListener('click', () => document.querySelector('.tab[data-view=part5]').click());
  el.querySelector('#findQuestions').onclick = () => showQuestions(el, data, '');
  el.querySelector('#flagList')?.addEventListener('click', () => showQuestions(el, data));
  el.querySelector('#historyList')?.addEventListener('click', () => showHistory(el, data));
  const review = (name, items, opts) => {
    const entries = items.map(q => ({
      id: q.id,
      label: `${name} · ${q.id}`,
      preview: opts.kind === 'p1' ? `<img src="${esc(q.image)}" alt="出題写真" loading="lazy" width="80">` : esc(opts.summaryText(q)),
    }));
    showReviewPreview(el, data, `${name} の復習`, entries, () =>
      runQuiz(el, { items: shuffle(items), ...opts, review: true, onExit: () => renderStats(el, data) }));
  };
  el.querySelector('#rvP5')?.addEventListener('click', () => review('Part 5', wrongP5, p5Options));
  el.querySelector('#rvP1')?.addEventListener('click', () => review('Part 1', wrongP1, p1Options));
  el.querySelector('#rvLs')?.addEventListener('click', () => review('Part 2', wrongLs, lsOptions));
  const reviewSets = (name, w, opts) => {
    const entries = setQuestions(w.sets).filter(it => w.ids.has(it.id)).map(({ set, q, n, id }) => ({
      id,
      label: `${opts.title(set)} · 設問 ${n}`,
      preview: esc(opts.summaryText(set, q, n)),
    }));
    showReviewPreview(el, data, `${name} の復習`, entries, () =>
      runSetQuiz(el, { sets: shuffle(w.sets), onlyIds: w.ids, ...opts, review: true, onExit: () => renderStats(el, data) }),
      `${w.sets.length}問・設問${entries.length}こ`);
  };
  el.querySelector('#rvP6')?.addEventListener('click', () => reviewSets('Part 6', w6, p6Options));
  el.querySelector('#rvP7')?.addEventListener('click', () => reviewSets('Part 7', w7, p7Options));
  el.querySelector('#rvP3')?.addEventListener('click', () => reviewSets('Part 3', w3, p3Options));
  el.querySelector('#rvP4')?.addEventListener('click', () => reviewSets('Part 4', w4, p4Options));
  bindExamSettings(el, () => {
    renderStats(el, data);
    el.querySelector('#statsSettings').open = true;
    el.querySelector('#statsGoalDate').focus();
  });

  el.querySelector('#setRate').oninput = e => {
    setSettings({ rate: +e.target.value });
    el.querySelector('#rateV').textContent = Number(e.target.value).toFixed(1) + '倍';
  };
  el.querySelector('#setAuto').onchange = e => setSettings({ autoSpeak: e.target.checked });
  el.querySelector('#setFlick').onchange = e => setSettings({ flick: e.target.checked });

  function showBackupDate() {
    const last = getSettings().lastBackupDate;
    const date = typeof last === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(last) && addDays(last, 0) === last ? last : '';
    const remind = !date || date <= addDays(dateStr(), -30);
    el.querySelector('#bkStatus').textContent = '最終バックアップ日　' + (date || '未保存') +
      (remind ? '　学習記録のバックアップをおすすめします。' : '');
  }
  showBackupDate();
  el.querySelector('#bkExport').onclick = () => {
    const date = dateStr();
    try {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(exportBackup(date))], { type: 'application/json' }));
      a.download = `toeic-backup-${date}.json`;
      a.click();
      if (setSettings({ lastBackupDate: date })) showBackupDate();
      else alert('最終バックアップ日を保存できませんでした。');
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch { alert('バックアップを書き出せませんでした。'); }
  };
  el.querySelector('#bkImport').onclick = () => el.querySelector('#bkFile').click();
  el.querySelector('#bkFile').onchange = async e => {
    const input = e.target;
    const file = input.files[0];
    if (!file) return;
    try {
      const json = await file.text();
      parseBackup(json);
      if (!(await ask({ title: '今の記録を上書きして読み込みますか？', ok: '上書きして読み込む' }))) return;
      restoreBackup(json);
      location.reload();
    } catch { alert('読み込めませんでした。バックアップファイルを確認してください。'); }
    finally { input.value = ''; }
  };

  el.querySelector('#resetLearning').onclick = async () => {
    if (!(await ask({ title: 'リセットの確認に進みますか？', text: '先にバックアップを書き出すことをおすすめします。', ok: '進む' }))) return;
    if (!(await ask({ title: '学習記録をすべて消しますか？', text: '単語・問題の履歴、復習リスト、模試の記録が消えます。テーマ・読み上げ速度・試験日などの設定と表示状態は残ります。', ok: 'すべて消す' }))) return;
    if (resetLearning()) location.reload();
    else alert('学習記録をリセットできませんでした。');
  };
}
