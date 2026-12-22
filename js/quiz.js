import { load, getSettings, setSettings, recordResult, recordHistory, getSolved, getQuestionFlags, setQuestionFlag, saveLastChoice } from './storage.js';
import { dateStr } from './srs.js';
import { stopSpeech } from './speech.js';
import { setSplitMode, scrollSourceToEvidence } from './bilingual.js';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function safeHttpsUrl(url) {
  if (typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!/^https:\/\//i.test(trimmed)) return '';
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' ? parsed.href : '';
  } catch {
    return '';
  }
}
export const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };

import { formLink } from './forms.js';

const LETTERS = 'ABCD';

export function positionAnswer(el) {
  const card = el.querySelector('.qcard');
  const top = el.querySelector('.qbar').getBoundingClientRect().bottom;
  const bottom = el.querySelector('.actionbar').getBoundingClientRect().top;
  const answer = el.querySelector('.is-correct').getBoundingClientRect();
  const start = card.getBoundingClientRect().top;
  // 問題と正解が収まるときは両方を残す。長い問題では正解を固定バーの内側に置く。
  const offset = Math.min(start - top - 6, answer.top - top - 6);
  if (offset < 0 || answer.bottom > bottom - 6) {
    window.scrollBy(0, Math.max(Math.min(0, offset), answer.bottom - bottom + 6));
  }
}

export function answerTime(ms) {
  const label = document.createElement('p');
  label.className = 'hint';
  label.textContent = 'この設問の解答時間 ' + (ms / 1000).toFixed(1) + '秒';
  return label;
}

export function questionTools(el, kind, id, prompt, count = 1) {
  const tools = document.createElement('div');
  tools.className = 'question-tools';
  if (kind === 'p7') {
    const pace = document.createElement('small');
    pace.textContent = '目安 ' + PACE.p7 + '秒／問' + (count > 1 ? '（この資料は約' + Math.round(PACE.p7 * count / 60) + '分）' : '');
    tools.append(pace);
  }
  if (tools.childElementCount && !el.querySelector('.question-tools')) el.querySelector('.choices').after(tools);
  const explanation = el.querySelector('.expl');
  if (explanation) {
    const links = document.createElement('div');
    links.className = 'expl-links';
    links.append(
      formLink('report', id, kind === 'ls' ? 2 : kind.slice(1), prompt || el.querySelector('.qtext')?.textContent || ''),
      formLink('feedback'),
    );
    explanation.append(links);
  }
}

// 教材の最初の一文を理由として先に示し、残りの説明・訳はその後で読めるようにする。
export function answerReason(text, details = false) {
  const explanation = String(text ?? '').trim();
  const first = explanation.match(/^[^。！？\n]+[。！？]?/)?.[0] ?? explanation;
  if (details) {
    const rest = explanation.slice(first.length).trim();
    return rest ? `<h3>詳しい解説</h3><p>${esc(rest)}</p>` : '';
  }
  return first ? `<p class="answer-reason">${esc(first)}</p>` : '';
}

export function choiceBadgeHtml(idx, answer, chosen) {
  if (idx === answer && idx === chosen) return '<span class="choice-badge ok">あなたの解答・正解</span>';
  if (idx === answer) return '<span class="choice-badge ok">正解</span>';
  if (idx === chosen) return '<span class="choice-badge ng">あなたの解答</span>';
  return '';
}

export const choiceJaHtml = (q, idx) =>
  q?.choices_ja?.[idx] ? `<small class="choice-ja">${esc(q.choices_ja[idx])}</small>` : '';

export function addQuestionFlag(el, id) {
  const button = document.createElement('button');
  button.className = 'btn sm question-flag';
  button.textContent = '⚑ 要注意にチェック（正解でも可）';
  button.setAttribute('aria-pressed', String(!!getQuestionFlags()[id]));
  button.onclick = () => {
    const marked = button.getAttribute('aria-pressed') !== 'true';
    if (setQuestionFlag(id, marked)) button.setAttribute('aria-pressed', String(marked));
    else alert('チェックを保存できませんでした。');
  };
  el.querySelector('#qFb .expl').after(button);
}

// TOEIC L&R 公開テストの設問数（IIBC「テストの形式と構成」）。
const EXAM = { p1: 6, ls: 25, p3: 39, p4: 30, p5: 30, p6: 16, p7: 54 };
const DEFAULT_COUNT = { p1: 6, ls: 10, p3: 9, p4: 9, p5: 10, p6: 12, p7: 6 };

const PACE = { p5: 20, p6: 30, p7: 60 };

function addPracticeMode(el, kind) {
  const reading = !!PACE[kind];
  const key = reading ? 'practiceTimer' : 'listeningExamMode';
  const label = reading ? '練習タイマー' : '本番モード';
  const hint = reading ? '解答中の時間を計ります。'
    : kind === 'p3' || kind === 'p4' ? 'オンは音声ごとに1回、オフは何度でも聞けます。'
      : 'オンは解答前に1回、オフは何度でも聞けます。';
  el.querySelector('.practice-settings').insertAdjacentHTML('beforeend', `
    <label class="practice-mode">
      <span><b>${label}</b><small>${hint}</small></span>
      <input type="checkbox" role="switch" aria-label="${label}" ${getSettings()[key] === true ? 'checked' : ''}>
    </label>`);
  const toggle = el.querySelector('.practice-mode input');
  toggle.onchange = () => {
    setSettings({ [key]: toggle.checked });
    if (getSettings()[key] !== toggle.checked) {
      toggle.checked = !toggle.checked;
      alert('設定を保存できませんでした。');
    }
  };
  return toggle;
}

function clockText(ms) {
  const seconds = Math.floor(ms / 1000);
  return [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':');
}

// 画面の更新回数ではなく、解答中だけの経過時間を合算する。
export function createPracticeTimer(kind, practice) {
  const visible = practice && PACE[kind] && getSettings().practiceTimer === true;
  let active = false, questionStart = 0;
  let confirming = false, elapsed = 0, since = null, interval, display, dialog;
  function paint() {
    const total = elapsed + (since === null ? 0 : performance.now() - since);
    const text = clockText(total);
    if (display && display.textContent !== text) display.textContent = text;
  }
  function pause() {
    if (since === null) return;
    elapsed += performance.now() - since;
    since = null;
    clearInterval(interval);
    paint();
  }
  function sync() {
    if (!active || confirming || document.hidden || dialog?.open) return pause();
    if (since !== null) return;
    since = performance.now();
    if (visible) interval = setInterval(paint, 250);
  }
  function start(el) {
    questionStart = elapsed;
    active = true;
    document.addEventListener('visibilitychange', sync);
    if (!visible) return sync();
    const bar = el.querySelector('.qbar');
    bar.insertAdjacentHTML('beforeend', `
      <button class="timer-pause" type="button" aria-label="一時停止">
        <span role="timer" aria-label="経過時間"></span><span aria-hidden="true">Ⅱ</span>
      </button>
      <dialog class="timer-dialog" aria-label="一時停止中">
        <p>一時停止中です。</p>
        <button class="btn primary wide">再開する</button>
      </dialog>`);
    display = bar.querySelector('[role=timer]');
    dialog = bar.querySelector('dialog');
    bar.querySelector('.timer-pause').onclick = () => { pause(); dialog.showModal(); };
    dialog.querySelector('button').onclick = () => dialog.close();
    dialog.onclose = sync;
    paint();
    sync();
  }
  function stop() {
    active = false;
    pause();
    document.removeEventListener('visibilitychange', sync);
    if (dialog) {
      dialog.onclose = null;
      dialog.closest('.qbar').querySelector('.timer-pause').disabled = true;
      dialog = null;
    }
    return elapsed - questionStart;
  }
  function summary(count) {
    if (!visible) return '';
    return `<div class="timer-result">
      <b>合計 ${clockText(elapsed)}</b><span>平均 ${(elapsed / 1000 / count).toFixed(1)}秒／問</span>
      <small>Part ${kind.slice(1)} の目安　約${PACE[kind]}秒／問</small>
    </div>`;
  }
  return { start, stop, summary, confirmExit(open) { confirming = open; sync(); } };
}

// 固定／全文の選択は、演習や見返しの間だけ保持する。
export function passageLayout(kind) {
  let fixed = true;
  return el => {
    if (kind !== 'p6' && kind !== 'p7') return;
    const body = el.querySelector('.stimbody');
    const toggle = document.createElement('button');
    toggle.className = 'btn sm passage-toggle';
    body.before(toggle);
    let jumpBtn = null;
    if (kind === 'p7') {
      toggle.classList.add('reading-toggle');
      jumpBtn = document.createElement('button');
      jumpBtn.type = 'button';
      jumpBtn.className = 'btn sm passage-jump';
      jumpBtn.textContent = '設問へ ↓';
      jumpBtn.onclick = () => el.querySelector('.qcard')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      toggle.after(jumpBtn);
    }
    body.tabIndex = 0;
    function layout() {
      body.classList.toggle('fixed-passage', fixed);
      el.querySelector('.stim')?.classList.toggle('is-fixed', fixed && kind === 'p7');
      toggle.textContent = fixed ? '本文の固定を解除' : '本文を固定する';
      if (jumpBtn) jumpBtn.hidden = fixed;
      const gap = body.querySelector('.gap.cur');
      if (fixed && gap) {
        const top = gap.getBoundingClientRect().top - body.getBoundingClientRect().top;
        body.scrollTop += top - body.clientHeight / 2;
      }
    }
    toggle.onclick = () => {
      const readingTop = el.querySelector('.qbar').getBoundingClientRect().bottom + toggle.offsetHeight;
      const offset = fixed ? body.scrollTop : Math.max(0, readingTop - body.getBoundingClientRect().top);
      fixed = !fixed;
      layout();
      if (kind === 'p7') {
        if (fixed) body.scrollTop = offset;
        const top = body.getBoundingClientRect().top + (fixed ? 0 : offset);
        window.scrollBy(0, top - readingTop);
      }
    };
    layout();
  };
}

export function bindQuizExit(el, results, timer, leave) {
  el.querySelector('#qExit').onclick = () => {
    if (!results.length) return leave();
    const dialog = document.createElement('dialog');
    dialog.className = 'timer-dialog exit-dialog';
    dialog.setAttribute('aria-labelledby', 'exitMessage');
    dialog.innerHTML = `<p id="exitMessage">演習を終了しますか？<br><span class="exit-note">解答した分は保存済みです。途中からの再開はできないため、次回は新しい演習として始まります。</span></p>
      <form method="dialog">
        <button class="btn primary" value="continue">続ける</button>
        <button class="btn" value="exit">終了する</button>
      </form>`;
    el.append(dialog);
    timer?.confirmExit(true);
    dialog.onclose = () => {
      dialog.remove();
      if (dialog.returnValue === 'exit') leave();
      else timer?.confirmExit(false);
    };
    dialog.showModal();
  };
}

function addQuestionCount(el, kind, pool, total, onExam, typeSummary = '') {
  const exam = EXAM[kind];
  const saved = getSettings().questionCounts?.[kind];
  const count = Number.isSafeInteger(saved) && saved > 0 && saved <= total ? saved : DEFAULT_COUNT[kind];
  const start = el.querySelector('.cta.primary');
  el.prepend(start);
  const part = kind === 'ls' ? 2 : kind.slice(1);
  start.insertAdjacentHTML('beforebegin', `
    <details class="practice-settings">
    <summary>出題設定　<span></span></summary>
    <div class="question-count">
      <label for="count-${kind}">1回の問題数</label>
      <div><input id="count-${kind}" type="number" min="1" max="${total}" aria-describedby="countNote-${kind}" required inputmode="numeric" value="${count}"> 問</div>
    </div>
    <p class="hint">本番の目安　Part ${part} は ${exam}問${kind === 'ls' ? '（応答問題）' : ''} ／ ${part <= 4 ? 'リスニング' : 'リーディング'}全体で100問</p>
    <p id="countNote-${kind}" class="hint count-note" role="status"></p></details>
    <div class="count-seg" role="group" aria-label="1回の問題数">
      <button class="count-seg-btn" type="button" data-count="5" aria-pressed="false">5問</button>
      <button class="count-seg-btn" type="button" data-count="${exam}" aria-pressed="false">${exam}問</button>
    </div>`);
  const input = el.querySelector('.question-count input');
  const note = el.querySelector('.count-note');
  const settings = el.querySelector('.practice-settings');
  const segBtns = el.querySelectorAll('.count-seg-btn');
  const toggle = addPracticeMode(el, kind);
  function syncCountSeg() {
    const val = valid() ? input.valueAsNumber : NaN;
    segBtns.forEach(btn => btn.setAttribute('aria-pressed', String(val === Number(btn.dataset.count))));
  }
  function describe() {
    const label = PACE[kind] ? 'タイマー' : '本番モード';
    const parts = [];
    if (typeSummary) parts.push(`種類：${typeSummary}`);
    parts.push(valid() ? input.valueAsNumber + '問' : '要確認');
    parts.push(`${label}${toggle.checked ? 'ON' : 'OFF'}`);
    settings.querySelector('summary span').textContent = parts.join('・');
  }
  toggle.addEventListener('change', describe);
  describe();
  function preview(value) {
    start.querySelector('[data-size]').textContent = Math.min(value, pool().length);
    note.textContent = value > pool().length ? `現在の条件に合う${pool().length}問を出題します。` : '';
  }
  function valid() {
    return input.validity.valid && Number.isSafeInteger(input.valueAsNumber);
  }
  function validate() {
    describe();
    syncCountSeg();
    const ok = valid();
    input.setAttribute('aria-invalid', String(!ok));
    if (ok) preview(input.valueAsNumber);
    else note.textContent = `1〜${total}の整数を入力してください。`;
    return ok;
  }
  function commit() {
    if (!validate()) return false;
    const value = input.valueAsNumber;
    const counts = getSettings().questionCounts;
    if (value !== counts?.[kind]) {
      setSettings({ questionCounts: { ...counts, [kind]: value } });
      if (getSettings().questionCounts?.[kind] !== value) {
        note.textContent = '問題数を保存できませんでした。';
        return false;
      }
    }
    return true;
  }
  input.oninput = validate;
  // 先に blur しても不正な入力を残し、直後の開始操作でも必ず検査する。
  input.onblur = commit;
  input.onkeydown = event => { if (event.key === 'Enter' && commit()) input.blur(); };
  segBtns.forEach(btn => {
    btn.onclick = () => {
      const targetCount = Number(btn.dataset.count);
      input.value = targetCount;
      if (commit() && targetCount === exam) onExam?.();
    };
  });
  syncCountSeg();
  preview(count);
  return (pool, start) => {
    if (!commit()) { settings.open = true; input.focus(); return; }
    start(pool, input.valueAsNumber);
  };
}

export function addSinglePractice(el, questions, options, onExit, total, onExam, typeFilter) {
  addPracticeGroups(el, questions, options.kind, total, (pool, count) => {
    runQuiz(el, { ...options, practice: true, items: shuffle(pool).slice(0, count), onExit });
  }, onExam, typeFilter);
}

// 分類は全Part共通（収録問題／新規問題／要注意）。種類で絞り込んだ後の設問に適用する。
export function addPracticeGroups(el, questions, kind, total, start, onExam, typeFilter) {
  const solved = getSolved();
  const flags = getQuestionFlags();
  const wrong = load('wrong', {});
  const groups = {
    収録問題: questions,
    新規問題: questions.filter(q => !solved[q.id]),
    要注意: questions.filter(q => flags[q.id] || wrong[q.id]),
  };
  const groupNames = ['収録問題', '新規問題', '要注意'];
  const summaryCard = el.querySelector('.summary');
  if (summaryCard) {
    summaryCard.innerHTML = groupNames.map(name =>
      `<div class="stat"><div class="num">${groups[name].length}</div><div class="lbl">${name}</div></div>`
    ).join('');
  }
  let activeGroup = Object.hasOwn(groups, el.dataset.practiceGroup) && groups[el.dataset.practiceGroup].length
    ? el.dataset.practiceGroup
    : '収録問題';
  el.dataset.practiceGroup = activeGroup;

  const groupBar = document.createElement('div');
  groupBar.className = 'chips group-chips';
  groupBar.setAttribute('role', 'group');
  groupBar.setAttribute('aria-label', '問題の分類');
  groupBar.innerHTML = groupNames.map(name => {
    const count = groups[name].length;
    return `<button type="button" class="chip group-chip" data-group="${name}" aria-pressed="${name === activeGroup}" ${count ? '' : 'disabled'}>${name}<span class="cn">${count}</span></button>`;
  }).join('');
  summaryCard?.after(groupBar);

  const selectedTypeLabel = typeFilter
    ? (typeFilter.options.find(o => o.value === typeFilter.value)?.label ?? '')
    : '';
  const button = el.querySelector('.cta.primary');
  const pool = () => groups[activeGroup] ?? questions;
  const begin = addQuestionCount(el, kind, pool, total, onExam, selectedTypeLabel);
  const settings = el.querySelector('.practice-settings');
  settings.open = el.dataset.practiceSettingsOpen === 'true';
  settings.addEventListener('toggle', () => { el.dataset.practiceSettingsOpen = String(settings.open); });

  if (typeFilter) {
    const typeLabelEl = document.createElement('label');
    typeLabelEl.className = 'word-range';
    const typeSelect = document.createElement('select');
    typeSelect.className = 'practice-type';
    typeSelect.innerHTML = typeFilter.options.map(o =>
      `<option value="${esc(o.value)}" ${o.value === typeFilter.value ? 'selected' : ''}>${esc(o.label)}（${o.count}）</option>`
    ).join('');
    typeLabelEl.append('種類', typeSelect);
    settings.querySelector('.question-count').before(typeLabelEl);
    typeSelect.onchange = () => {
      el.dataset.practiceFocus = 'type';
      typeFilter.onChange(typeSelect.value);
    };
    if (el.dataset.practiceFocus === 'type') {
      delete el.dataset.practiceFocus;
      typeSelect.focus({ preventScroll: true });
    }
  }

  const clear = document.createElement('button');
  clear.type = 'button';
  clear.className = 'btn sm';
  clear.textContent = '条件を解除';
  clear.onclick = () => {
    delete el.dataset.practiceGroup;
    if (typeFilter && typeFilter.value !== typeFilter.resetValue) {
      typeFilter.onChange(typeFilter.resetValue);
    } else {
      activeGroup = '収録問題';
      groupBar.querySelectorAll('.group-chip').forEach(b =>
        b.setAttribute('aria-pressed', String(b.dataset.group === activeGroup)));
      update();
    }
  };
  button.after(clear);

  const update = () => {
    const typePart = selectedTypeLabel && selectedTypeLabel !== 'すべて' ? selectedTypeLabel : '';
    button.querySelector('[data-condition]').textContent = [typePart, activeGroup].filter(Boolean).join('・');
    el.querySelector('.question-count input').dispatchEvent(new Event('input'));
    button.disabled = !pool().length;
    clear.hidden = !button.disabled;
    if (button.disabled) el.querySelector('.count-note').textContent = 'この条件に合う問題がありません。';
  };
  groupBar.querySelectorAll('.group-chip').forEach(chip => {
    chip.onclick = () => {
      if (chip.disabled) return;
      activeGroup = chip.dataset.group;
      el.dataset.practiceGroup = activeGroup;
      groupBar.querySelectorAll('.group-chip').forEach(b =>
        b.setAttribute('aria-pressed', String(b.dataset.group === activeGroup)));
      update();
    };
  });
  update();
  button.onclick = () => { delete el.dataset.practiceSettingsOpen; begin(pool(), start); };
}

// 4択の共通部品（Part 5・リスニングで共用）
// opts: items, kind('p5'|'ls'), question(item)→HTML, bind?(el,item), hideChoices?(item)→bool,
//       extra?(item)→HTML, summaryText?(item)→string, summaryTag?(item)→string, review?, onExit()
export function runQuiz(el, opts) {
  const { items, kind, question, bind, hideChoices, extra, afterAnswer, review = false, onExit } = opts;
  let i = 0, skipped = 0;
  const results = [];
  const timer = createPracticeTimer(kind, opts.practice);
  const once = opts.practice && bind && getSettings().listeningExamMode === true;
  let playback;
  document.body.classList.add('inquiz');
  window.scrollTo(0, 0);

  const leave = () => { timer?.stop(); stopSpeech(); setSplitMode(false); document.body.classList.remove('inquiz'); onExit(); window.scrollTo(0, 0); };

  function show() {
    setSplitMode(false);
    window.scrollTo(0, 0);
    if (i >= items.length) return showResults(el, results, opts, leave, timer, skipped);
    const q = items[i];
    const hidden = hideChoices?.(q);
    let selected = null;
    const rem = items.length - i - 1;
    el.innerHTML = `
      <div class="qbar">
        <button class="btn sm exit-button" id="qExit">終了</button>
        <span class="cnt">${i + 1}/${items.length}（残り${rem}問）</span>
        <div class="prog"><span style="width:${i / items.length * 100}%"></span></div>
      </div>
      <div class="qcard">${question(q)}</div>
      <ul class="choices${hidden && kind === 'p1' ? ' choices-blind' : ''}">${q.choices.map((c, k) => `<li><button class="choice" data-k="${k}" aria-pressed="false">
        <span class="key">${LETTERS[k]}</span><span class="ctext">${hidden ? '—' : esc(c)}</span></button></li>`).join('')}</ul>
      <div id="qFb"></div>
      <div class="actionbar"><div class="in"><span class="hint" id="answerHint">選択肢を選んで「解答する」を押してください。</span><button class="btn primary wide" id="qConfirm" hidden>解答する</button><button class="btn primary wide" id="qNext" hidden></button></div></div>`;
    questionTools(el, kind, q.id, q.sentence || q.script || q.question);
    timer.start(el);
    playback = once ? {} : null;
    const onSkip = once ? null : () => { timer.stop(); skipped++; i++; show(); };
    bind?.(el, q, playback, { onSkip, solving: true });
    bindQuizExit(el, results, timer, leave);
    const confirmBtn = el.querySelector('#qConfirm');
    const hint = el.querySelector('#answerHint');
    el.querySelectorAll('.choice').forEach(b => b.onclick = () => {
      selected = +b.dataset.k;
      el.querySelectorAll('.choice').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
      hint.hidden = true;
      confirmBtn.hidden = false;
    });
    confirmBtn.onclick = () => {
      if (selected === null) return;
      confirmBtn.hidden = true;
      answer(q, selected, hidden);
    };
  }

  function answer(q, k, hidden) {
    const duration = timer.stop();
    el.querySelector('.prog span').style.width = ((i + 1) / items.length * 100) + '%';
    stopSpeech();
    if (playback) {
      playback.render = null;
      bind(el, q);
    }
    const ok = k === q.answer;
    results.push({ q, ok, duration, chosen: k, id: q.id });
    recordResult(dateStr(), kind, q.id, ok, review, q.genre);
    recordHistory(kind, q.id, k, ok);
    saveLastChoice(q.id, k);
    if (opts.reviewSource) {
      setSplitMode(true);
      const qHtml = (opts.reviewQuestion ?? question)(q);
      const extraHtml = (opts.reviewExtra ?? extra)?.(q) ?? '';
      el.innerHTML = `
        <div class="qbar">
          <button class="btn sm exit-button" id="qExit">終了</button>
          <span class="cnt">${i + 1}/${items.length}（残り${items.length - i - 1}問）</span>
          <div class="prog"><span style="width:${(i + 1) / items.length * 100}%"></span></div>
        </div>
        <div class="split-review">
          <section class="split-source" aria-label="本文と訳">${opts.reviewSource(q)}</section>
          <section class="split-explain" aria-label="解説">
            <div class="qcard">${qHtml}</div>
            <ul class="choices">${q.choices.map((choice, idx) => `
              <li class="choice ${idx === q.answer ? 'is-correct' : idx === k ? 'is-wrong' : 'is-dim'}">
                <span class="key">${LETTERS[idx]}</span><span class="ctext">${esc(choice)}${choiceJaHtml(q, idx)}</span>${choiceBadgeHtml(idx, q.answer, k)}
              </li>`).join('')}</ul>
            <div id="qFb"><div class="fb">
              <div class="verdict ${ok ? 'ok' : 'ng'}"><span class="mark">${ok ? '○' : '×'}</span>
                <div><b>${ok ? '正解' : '不正解'}</b><span>正解は ${LETTERS[q.answer]}. ${esc(q.choices[q.answer])}</span></div></div>
              ${answerReason(q.explanation_ja)}<div class="expl">${answerReason(q.explanation_ja, true)}${extraHtml}</div>
            </div></div>
          </section>
        </div>
        <div class="actionbar split-actionbar"><div class="in">
          <button class="btn primary wide" id="qNext">${i + 1 >= items.length ? '結果を見る' : '次の問題へ'}</button>
        </div></div>`;
      if (playback) playback.render = null;
      bind?.(el, q);
      bindQuizExit(el, results, timer, leave);
      el.querySelector('#qFb .expl').after(answerTime(duration));
      addQuestionFlag(el, q.id);
      questionTools(el, kind, q.id, q.sentence || q.script || q.question);
      afterAnswer?.(el, q);
      el.querySelector('#qNext').onclick = () => { stopSpeech(); setSplitMode(false); i++; show(); };
      return;
    }
    if (kind === 'p5') {
      const blank = el.querySelector('.qcard .blank');
      if (blank) {
        blank.textContent = q.choices[q.answer];
        blank.classList.add('filled');
      }
    }
    el.querySelectorAll('.choice').forEach((b, idx) => {
      b.disabled = true;
      b.removeAttribute('aria-pressed');
      const ctext = b.querySelector('.ctext');
      if (hidden) ctext.textContent = q.choices[idx];
      const ja = choiceJaHtml(q, idx);
      if (ja) ctext.insertAdjacentHTML('beforeend', ja);
      if (idx === q.answer) b.classList.add('is-correct');
      else if (idx === k) b.classList.add('is-wrong');
      else b.classList.add('is-dim');
      const badge = choiceBadgeHtml(idx, q.answer, k);
      if (badge) b.insertAdjacentHTML('beforeend', badge);
    });
    const fb = el.querySelector('#qFb');
    fb.innerHTML = `<div class="fb">
      <div class="verdict ${ok ? 'ok' : 'ng'}"><span class="mark">${ok ? '○' : '×'}</span>
        <div><b>${ok ? '正解' : '不正解'}</b><span>正解は ${LETTERS[q.answer]}. ${esc(q.choices[q.answer])}</span></div></div>
      ${answerReason(q.explanation_ja)}<div class="expl">${answerReason(q.explanation_ja, true)}${extra?.(q) ?? ''}</div></div>`;
    fb.querySelector('.expl').after(answerTime(duration));
    addQuestionFlag(el, q.id);
    questionTools(el, kind, q.id, q.sentence || q.script || q.question);
    afterAnswer?.(el, q);
    const next = el.querySelector('#qNext');
    el.querySelector('#answerHint').hidden = true;
    next.hidden = false;
    next.textContent = i + 1 >= items.length ? '結果を見る' : '次へ';
    next.onclick = () => { stopSpeech(); i++; show(); };
    positionAnswer(el);
  }

  show();
}

export const partialNotice = '<p class="hint">他の設問の正解・解説・全文訳は、この資料を全問解答すると表示します。</p>';
export const singlePartialNotice = '<p class="hint">他の設問の正解・解説は、通常演習でこの資料を全問解答すると表示します。</p>';

export function findEvidenceParagraph(root, q) {
  const phrase = typeof q?.evidence === 'string' ? q.evidence.trim() : '';
  if (!phrase) return null;
  const paras = [...root.querySelectorAll('.stimbody .doc p:not(.dh)')].filter(p => p.textContent.trim());
  const matches = paras.filter(p => p.textContent.includes(phrase));
  return matches.length === 1 ? matches[0] : null;
}

export function bindPart7Evidence(root, getQuestion) {
  root.querySelectorAll('.evidence-btn').forEach(btn => {
    const target = findEvidenceParagraph(root, getQuestion(btn));
    if (!target) btn.textContent = '本文全体を見る';
    btn.onclick = () => {
      const stim = root.querySelector('.stim');
      if (stim) stim.open = true;
      root.querySelectorAll('.evidence-hit').forEach(node => node.classList.remove('evidence-hit'));
      if (target) {
        target.classList.add('evidence-hit');
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else {
        stim?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    };
  });
}

// 終了した回だけをメモリで見返す。解答処理・成績の記録は呼ばない。
export function showResults(el, results, opts, leave, timer, skipped = 0) {
  const layoutPassage = passageLayout(opts.kind);
  const { summaryText, summaryTag, title, question, stimulus, bind, extra, afterAnswer } = opts;
  const correct = results.filter(r => r.ok).length;
  const pct = results.length ? Math.round(correct / results.length * 100) : 0;
  const homeLabel = opts.homeLabel ?? (el.id === 'view-stats' ? '記録に戻る' : '演習の設定に戻る');
  function list(index) {
    stopSpeech();
    setSplitMode(false);
    el.innerHTML = `
      <button class="btn wide" id="qHome">${homeLabel}</button>
      <div class="score session-score">${results.length
        ? `<div class="big">${correct}<small> / ${results.length}</small></div>
        <p class="hint">正答率 ${pct}%${skipped ? `（スキップ ${skipped} 問を除く）` : ''}</p>
        <p><b>今回の講評</b>　${correct === results.length ? '全問正解です。次は別の問題で確かめましょう。'
          : `第${results.findIndex(r => !r.ok) + 1}問を見返して、自分の選択肢と正解の違いを解説で確認しましょう。`}</p>
        ${timer?.summary(results.length) ?? ''}`
        : `<div class="big">採点なし</div><p class="hint">音声の再生失敗により ${skipped} 問をスキップしました。学習記録・誤答数には反映していません。</p>`}</div>
      ${results.length ? `<h2 class="sec">解いた問題を見返す</h2>
      <ul class="reslist session-list">${results.map(({ q, set, n, ok }, j) => {
        const text = set ? summaryText(set, q, n) : summaryText?.(q) ?? q.id;
        const tag = set ? `${title(set)} 設問${n}` : summaryTag?.(q);
        return `<li><button data-result="${j}">
          <span class="${ok ? 'o' : 'x'}" aria-label="${ok ? '正解' : '不正解'}">${ok ? '○' : '×'}</span>
          <span class="t"><small>第${j + 1}問　${esc(tag)}</small>${esc(text)}</span><span aria-hidden="true">›</span>
        </button></li>`;
      }).join('')}</ul>` : ''}
      <div class="feedback-inline" id="quizResultFeedback"></div>
      <div class="actionbar"><div class="in"><button class="btn primary wide" id="qBack">${homeLabel}</button></div></div>`;
    el.querySelector('#quizResultFeedback').append(formLink('feedback'));
    el.querySelector('#qHome').onclick = el.querySelector('#qBack').onclick = leave;
    const rows = el.querySelectorAll('[data-result]');
    rows.forEach((button, j) => button.onclick = () => detail(j));
    if (index === undefined) window.scrollTo(0, 0);
    else {
      rows[index].focus({ preventScroll: true });
      rows[index].scrollIntoView({ block: 'center' });
    }
  }

  function detail(index) {
    stopSpeech();
    const { q, id, set, n, chosen, ok } = results[index];
    const { filled, showFull, allAnswered = showFull } = results[index];
    if (opts.reviewSource) {
      setSplitMode(true);
      const sameSetIndices = set
        ? results.map((r, idx) => r.set === set ? idx : -1).filter(idx => idx >= 0)
        : [];
      const qLabelPrefix = opts.kind === 'p6' ? '空所' : '設問';
      const qHtml = (opts.reviewQuestion ?? question)(q, set, n);
      const extraHtml = (opts.reviewExtra ?? extra)?.(q, set, n, true) ?? '';
      const tabsHtml = sameSetIndices.length > 1 ? `<div class="set-q-tabs" role="tablist" aria-label="このセットの設問">
        ${sameSetIndices.map(rIdx => {
          const rec = results[rIdx];
          return `<button type="button" class="set-q-tab ${rec.ok ? 'is-ok' : 'is-ng'}" role="tab" data-ridx="${rIdx}" aria-selected="${rIdx === index}">
            ${qLabelPrefix}${rec.n} <span class="tab-mark">${rec.ok ? '○' : '×'}</span>
          </button>`;
        }).join('')}
      </div>` : '';
      el.innerHTML = `
        <div class="qbar">
          <button class="btn sm" id="qResults">結果一覧</button>
          <span class="cnt">${index + 1} / ${results.length}</span>
          <button class="btn sm" id="qHome">${homeLabel}</button>
        </div>
        <div class="split-review">
          <section class="split-source" aria-label="本文と訳">${opts.reviewSource(set ?? q, { n, q, filled, answered: true, showFull: true })}</section>
          <section class="split-explain" aria-label="解説">
            ${tabsHtml}
            <div class="qcard">${qHtml}</div>
            <ul class="choices">${q.choices.map((choice, k) => `
              <li class="choice ${k === q.answer ? 'is-correct' : k === chosen ? 'is-wrong' : 'is-dim'}">
                <span class="key">${LETTERS[k]}</span><span class="ctext">${esc(choice)}${choiceJaHtml(q, k)}</span>${choiceBadgeHtml(k, q.answer, chosen)}
              </li>`).join('')}</ul>
            <div id="qFb"><div class="fb">
              <div class="verdict ${ok ? 'ok' : 'ng'}"><span class="mark">${ok ? '○' : '×'}</span>
                <div><b>${ok ? '正解' : '不正解'}</b><span>自分の答え ${LETTERS[chosen]} ／ 正解 ${LETTERS[q.answer]}</span></div></div>
              ${answerReason(q.explanation_ja)}<div class="expl">${answerReason(q.explanation_ja, true)}
                ${set && !allAnswered ? (showFull ? singlePartialNotice : partialNotice) : ''}${extraHtml}</div>
            </div></div>
          </section>
        </div>
        <div class="actionbar split-actionbar"><div class="in two">
          <button class="btn" id="qPrev" ${index ? '' : 'disabled'}>前の問題</button>
          <button class="btn primary" id="qNext">${index + 1 < results.length ? '次の問題' : '結果一覧'}</button>
        </div></div>`;
      bind?.(el, set ?? q);
      questionTools(el, opts.kind, id, q.sentence || q.script || q.question || set?.passage);
      el.querySelector('#qFb .expl').after(answerTime(results[index].duration));
      addQuestionFlag(el, id);
      afterAnswer?.(el, q);
      el.querySelectorAll('.set-q-tab').forEach(tab => {
        tab.onclick = () => {
          const targetIdx = Number(tab.dataset.ridx);
          if (targetIdx !== index) detail(targetIdx);
        };
      });
      el.querySelector('#qResults').onclick = () => list(index);
      el.querySelector('#qHome').onclick = leave;
      el.querySelector('#qPrev').onclick = () => detail(index - 1);
      el.querySelector('#qNext').onclick = () => index + 1 < results.length ? detail(index + 1) : list(index);
      requestAnimationFrame(() => scrollSourceToEvidence(el, true));
      return;
    }
    setSplitMode(false);
    el.innerHTML = `
      <div class="qbar">
        <button class="btn sm" id="qResults">結果一覧</button>
        <span class="cnt">${index + 1} / ${results.length}</span>
        <button class="btn sm" id="qHome">${homeLabel}</button>
      </div>
      ${set ? `<details class="stim" open><summary>${esc(title(set))}</summary>
        <div class="stimbody">${stimulus(set, { n, filled, answered: true, showFull })}</div></details>` : ''}
      <div class="qcard">${question(q, set, n)}</div>
      <ul class="choices">${q.choices.map((choice, k) => `
        <li class="choice ${k === q.answer ? 'is-correct' : k === chosen ? 'is-wrong' : 'is-dim'}">
          <span class="key">${LETTERS[k]}</span><span class="ctext">${esc(choice)}${choiceJaHtml(q, k)}</span>${choiceBadgeHtml(k, q.answer, chosen)}
        </li>`).join('')}</ul>
      <div id="qFb"><div class="fb">
        <div class="verdict ${ok ? 'ok' : 'ng'}"><b>${ok ? '正解' : '不正解'}</b>
          <div>あなたの解答　${LETTERS[chosen]}<br>正解　${LETTERS[q.answer]}</div></div>
        ${answerReason(q.explanation_ja)}<div class="expl">${opts.kind === 'p7' && set ? `<p><button type="button" class="btn sm evidence-btn" data-qidx="${n - 1}">本文の根拠へ</button></p>` : ''}${answerReason(q.explanation_ja, true)}
          ${set && !allAnswered ? (showFull ? singlePartialNotice : partialNotice) : ''}${extra?.(q, set, n, showFull) ?? ''}</div>
      </div></div>
      <div class="actionbar"><div class="in two">
        <button class="btn" id="qPrev" ${index ? '' : 'disabled'}>前の問題</button>
        <button class="btn primary" id="qNext">${index + 1 < results.length ? '次の問題' : '結果一覧'}</button>
      </div></div>`;
    if (opts.kind === 'p5') {
      const blank = el.querySelector('.qcard .blank');
      if (blank) {
        blank.textContent = q.choices[q.answer];
        blank.classList.add('filled');
      }
    }
    bind?.(el, set ?? q);
    questionTools(el, opts.kind, id, q.sentence || q.script || q.question || set?.passage);
    el.querySelector('#qFb .expl').after(answerTime(results[index].duration));
    addQuestionFlag(el, id);
    afterAnswer?.(el, q);
    if (set) layoutPassage(el);
    if (opts.kind === 'p7' && set) bindPart7Evidence(el, () => q);
    el.querySelector('#qResults').onclick = () => list(index);
    el.querySelector('#qHome').onclick = leave;
    el.querySelector('#qPrev').onclick = () => detail(index - 1);
    el.querySelector('#qNext').onclick = () => index + 1 < results.length ? detail(index + 1) : list(index);
    window.scrollTo(0, 0);
  }
  list();
}
