import { load, getSettings, setSettings, recordResult, recordHistory, getSolved, getQuestionFlags, setQuestionFlag, saveLastChoice } from './storage.js';
import { dateStr } from './srs.js';
import { stopSpeech, SPEEDS, speedLabel, normalizeSpeed } from './speech.js';
import { setSplitMode, scrollSourceToEvidence } from './bilingual.js';
import { smooth, refocusSelect, toast } from './motion.js';
import { addDemo, markDemoSeen } from './demo.js';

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

// 画面が替わった直後の二度押しで、同じ場所に出た次のボタンまで押さないようにする。
export function afterPause(fn) {
  const shown = performance.now();
  return () => { if (performance.now() - shown >= 500) fn(); };
}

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
    pace.textContent = '目安 ' + PACE.p7 + '秒／設問' + (count > 1 ? '（この資料は約' + Math.round(PACE.p7 * count / 60) + '分）' : '');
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
  // 「」の中の句点では切らない。
  const first = explanation.match(/^(?:「[^」\n]*」|『[^』\n]*』|[^。！？\n])+[。！？]?/)?.[0] ?? explanation;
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
const EXAM = { p1: 6, ls: 25, p3: 13, p4: 10, p5: 30, p6: 4, p7: 15 };
const DEFAULT_COUNT = { p1: 6, ls: 10, p3: 3, p4: 3, p5: 10, p6: 3, p7: 2 };

// Part 3・4・6・7 は、会話や文書の1セット（設問つき）を1問と数える。
export const SET_UNIT = { p3: '会話1つと設問3つ', p4: 'トーク1つと設問3つ', p6: '文書1つと空所4つ', p7: '文書1組と設問3〜5つ' };
const questionCount = (kind, items) => SET_UNIT[kind] ? new Set(items.map(item => item.set)).size : items.length;

const PACE = { p5: 20, p6: 30, p7: 60 };

// 1問にかかる秒数の目安。リスニングは収録音声の長さの平均に、答える時間を足したもの。
const SECONDS = { p1: 16, ls: 14, talk: 24, p3: 18, p4: 18, ...PACE };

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
      <b>合計 ${clockText(elapsed)}</b><span>平均 ${(elapsed / 1000 / count).toFixed(1)}秒／${SET_UNIT[kind] ? '設問' : '問'}</span>
      <small>Part ${kind.slice(1)} の目安　約${PACE[kind]}秒／${SET_UNIT[kind] ? '設問' : '問'}</small>
    </div>`;
  }
  return { start, stop, summary, confirmExit(open) { confirming = open; sync(); } };
}

// 固定／全文の選択は、演習や見返しの間だけ保持する。
export function passageLayout(kind) {
  let fixed = true;
  return el => {
    if (kind !== 'p6') return;
    const body = el.querySelector('.stimbody');
    const toggle = document.createElement('button');
    toggle.className = 'btn sm passage-toggle';
    body.before(toggle);
    body.tabIndex = 0;
    function layout() {
      body.classList.toggle('fixed-passage', fixed);
      toggle.textContent = fixed ? '本文の固定を解除' : '本文を固定する';
      const gap = body.querySelector('.gap.cur');
      if (fixed && gap) {
        const top = gap.getBoundingClientRect().top - body.getBoundingClientRect().top;
        body.scrollTop += top - body.clientHeight / 2;
      }
    }
    toggle.onclick = () => { fixed = !fixed; layout(); };
    layout();
  };
}

// From / To / Date のような「項目: 値」が続く行は、段落ごとの間をあけずにまとめる。
const FIELD = /^[A-Z][^:]{0,24}: \S.{0,60}$/;
export const linesHtml = (text, inline = esc) => {
  const lines = text.split('\n');
  const field = lines.map(t => FIELD.test(t));
  return lines.map((t, i) => {
    const joined = field[i] && (field[i - 1] || field[i + 1]);
    return `<p${joined ? ` class="field${field[i + 1] ? '' : ' is-last'}"` : ''}>${inline(t)}</p>`;
  }).join('');
};

// 語句だけの短い選択肢は、開いたときに2列で並べて本文の場所を残す。
export const shortChoices = texts => texts.every(t => t.length <= 22 && t.split(' ').every(word => word.length <= 11));

// Part 6・7 の解答画面の、本文と切り替えの段。続けて設問と選択肢（id は readChoices）を置く。
// 番号と開閉のボタンは本文の上に置く。選択肢が1列と2列で高さを変えても、場所が動かない。
export const readingHtml = (passage, position = '') => `<div class="read-row">${position}<button type="button" class="btn sm read-toggle" aria-expanded="false" aria-controls="readChoices"></button></div>
  <section class="stim" aria-label="本文">
    <div class="read-head"></div>
    <div class="read-body"><div class="stimbody">${passage}</div></div>
  </section>`;

// Part 6・7 の解答画面。残りの高さをすべて本文に使い、設問と A〜D は下に短く置く（css の .read-fit）。
// 選択肢の文はボタンで開け閉めする（練習は開いて、模試は閉じて始める）。本文は下側だけが縮むので、読んでいた行は動かない。
// 文書が複数のときは、文書名を押すとその先頭へ移る。Part 6 は解いている空所が隠れるときだけ、そこまで本文を送る。
export function readingLayout(el, { kind = 'p7', documents = [], count = 1, open = false, scroll = 0, onToggle } = {}) {
  const fit = el.querySelector('.read-fit');
  const head = fit.querySelector('.read-head');
  const body = fit.querySelector('.stimbody');
  body.tabIndex = 0;
  head.hidden = !documents.length;
  head.innerHTML = documents.length ? `<div class="doc-tabs" role="group" aria-label="文書を切り替え">
      ${documents.map((name, k) => `<button type="button" class="doc-tab" data-doc="${k}"><b>${k + 1}</b> ${esc(name)}</button>`).join('')}
      <i class="doc-line" aria-hidden="true"></i></div>` : '';
  if (kind === 'p7') body.querySelector('.dh')?.insertAdjacentHTML('beforeend',
    `<small class="read-pace">目安 ${Math.max(1, Math.round(PACE.p7 * count / 60))}分</small>`);

  const toggle = fit.querySelector('.read-toggle');
  const setOpen = on => {
    fit.classList.toggle('is-open', on);
    toggle.setAttribute('aria-expanded', String(on));
    toggle.textContent = on ? '選択肢を閉じる' : '選択肢を開く';
  };
  const gap = body.querySelector('.gap.cur');
  const showGap = () => {
    if (!gap || !gap.isConnected) return;
    const box = body.getBoundingClientRect(), at = gap.getBoundingClientRect();
    const scale = box.height / body.clientHeight || 1;
    const top = (at.top - box.top) / scale, bottom = (at.bottom - box.top) / scale;
    if (top >= 30 && bottom <= body.clientHeight - 36) return;
    body.scrollTo({ top: Math.max(0, body.scrollTop + top - body.clientHeight * .4), behavior: smooth() });
  };
  setOpen(open);
  toggle.onclick = () => {
    setOpen(!fit.classList.contains('is-open'));
    onToggle?.(fit.classList.contains('is-open'));
    showGap();
  };
  body.scrollTop = scroll;
  requestAnimationFrame(() => {
    if (!body.isConnected) return;
    if (scroll) body.scrollTop = scroll;
    showGap();
  });

  const tabs = [...head.querySelectorAll('.doc-tab')];
  if (!tabs.length) return;
  const docs = [...body.querySelectorAll('.doc')];
  const line = head.querySelector('.doc-line');
  let current = -1, holdUntil = 0;
  const mark = k => {
    if (k === current) return;
    current = k;
    tabs.forEach((tab, i) => tab.setAttribute('aria-current', String(i === k)));
    line.style.transform = `translateX(${tabs[k].offsetLeft}px) scaleX(${tabs[k].offsetWidth / 100})`;
  };
  const sync = () => {
    if (performance.now() < holdUntil) return;
    const atEnd = body.scrollTop > 0 && body.scrollTop + body.clientHeight >= body.scrollHeight - 2;
    const at = body.scrollTop + body.clientHeight * .35;
    const k = atEnd ? docs.length - 1 : docs.filter(doc => doc.offsetTop <= at).length - 1;
    mark(Math.max(0, k));
  };
  body.addEventListener('scroll', sync, { passive: true });
  tabs.forEach((tab, k) => tab.onclick = () => {
    // 押した文書までの移動中に、途中の文書へ印が移らないようにする。
    holdUntil = performance.now() + 600;
    mark(k);
    body.scrollTo({ top: Math.max(0, docs[k].offsetTop - 4), behavior: smooth() });
  });
  mark(0);
}

// 1問分の記録を保存する。1つでも保存できなければ false。
export function saveAnswer(kind, id, chosen, ok, review, genre) {
  return [recordResult(dateStr(), kind, id, ok, review, genre), recordHistory(kind, id, chosen, ok), saveLastChoice(id, chosen)].every(Boolean);
}
// 保存できないことは、1回の演習で1度だけ知らせる。
export function warnUnsaved(results) {
  if (results.every(r => r.saved !== false)) toast('記録を保存できませんでした。端末の空き容量を確認してください。', { duration: 6000 });
}

export function bindQuizExit(el, results, timer, leave, hasDraft = () => false) {
  el.querySelector('#qExit').onclick = () => {
    const draft = hasDraft();
    if (!results.length && !draft) return leave();
    const unsaved = results.some(r => r.saved === false);
    const note = (draft ? '採点前の答えは消えます。' : '') + (unsaved ? '端末の空き容量が足りず、保存できていない記録があります。'
      : !results.length ? '' : draft ? '採点した分は保存済みです。' : '解答した分は保存済みです。');
    const dialog = document.createElement('dialog');
    dialog.className = 'timer-dialog exit-dialog';
    dialog.setAttribute('aria-labelledby', 'exitMessage');
    dialog.innerHTML = `<p id="exitMessage">演習を終了しますか？<br><span class="exit-note">${note}途中からの再開はできないため、次回は新しい演習として始まります。</span></p>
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

function addQuestionCount(el, kind, pool, total, onExam, typeSummary, onCount) {
  const exam = EXAM[kind];
  // セットの Part は数え方が変わったので、前の「設問の数」とは別の名前で覚える。
  const countKey = SET_UNIT[kind] ? `${kind}set` : kind;
  const saved = getSettings().questionCounts?.[countKey];
  const count = Number.isSafeInteger(saved) && saved > 0 && saved <= total ? saved : DEFAULT_COUNT[kind];
  const start = el.querySelector('.cta.primary');
  const part = kind === 'ls' ? 2 : kind.slice(1);
  const presets = [...new Set([5, DEFAULT_COUNT[kind], exam])].filter(n => n <= total).sort((a, b) => a - b);
  el.querySelector('[data-fold="count"] > div').innerHTML = `
      <div class="count-seg slide-seg" role="group" aria-label="1回の問題数">
        <i class="seg-mark" aria-hidden="true"></i>
        ${presets.map(n => `<button class="count-seg-btn" type="button" data-count="${n}" aria-pressed="false">${n}問<small ${n === exam ? '' : `data-minutes="${n}"`}>${n === exam ? '本番と同じ' : ''}</small></button>`).join('')}
        <button class="count-seg-btn" type="button" data-custom aria-pressed="false">自分で</button>
      </div>
      <div class="count-custom" hidden>
        <input id="count-${kind}" type="number" min="1" max="${total}" aria-label="自分で決める問題数" aria-describedby="countNote-${kind}" required inputmode="numeric" value="${count}"><span aria-hidden="true">問</span>
      </div>
      <p id="countNote-${kind}" class="hint count-note" role="status"></p>`;
  start.insertAdjacentHTML('afterend', `
    <details class="practice-settings">
    <summary>出題設定　<span></span></summary>
    <p class="hint">本番の目安　Part ${part} は ${exam}問${kind === 'ls' ? '（応答問題）' : ''} ／ ${part <= 4 ? 'リスニング' : 'リーディング'}全体で${SET_UNIT[kind] ? '設問' : ''}100${SET_UNIT[kind] ? 'こ' : '問'}</p></details>`);
  const input = el.querySelector('.count-custom input');
  const note = el.querySelector('.count-note');
  const settings = el.querySelector('.practice-settings');
  const seg = el.querySelector('.count-seg');
  const segBtns = seg.querySelectorAll('.count-seg-btn');
  const customBtn = seg.querySelector('[data-custom]');
  const customRow = el.querySelector('.count-custom');
  // 「自分で」を開いている間は、打った数が用意した数と同じでも選択を移さない。
  let customOpen = !presets.includes(count);
  const sizeEl = start.querySelector('[data-size]');
  const toggle = addPracticeMode(el, kind);
  function syncCountSeg() {
    const val = valid() ? input.valueAsNumber : NaN;
    const custom = customOpen && !Number.isNaN(val);
    customRow.hidden = !customOpen;
    customBtn.innerHTML = custom ? `${val}問<small>自分で</small>` : '自分で';
    segBtns.forEach(btn => btn.setAttribute('aria-pressed', String(btn === customBtn ? customOpen : !customOpen && val === Number(btn.dataset.count))));
    slideMark(seg);
  }
  function describe() {
    const label = PACE[kind] ? 'タイマー' : '本番モード';
    const parts = [];
    if (typeSummary) parts.push(`種類：${typeSummary}`);
    parts.push(`${label}${toggle.checked ? 'ON' : 'OFF'}`);
    settings.querySelector('summary span').textContent = parts.join('・');
    onCount(valid() ? input.valueAsNumber : null);
  }
  toggle.addEventListener('change', describe);
  describe();
  function preview(value) {
    const size = String(Math.min(value, questionCount(kind, pool())));
    if (sizeEl.textContent && sizeEl.textContent !== size) {
      sizeEl.classList.remove('is-bump');
      void sizeEl.offsetWidth;
      sizeEl.classList.add('is-bump');
    }
    sizeEl.textContent = size;
    const short = value > questionCount(kind, pool());
    note.textContent = short ? `現在の条件に合う${questionCount(kind, pool())}問を出題します。`
      : SET_UNIT[kind] ? `1問は、${SET_UNIT[kind]}です。` : '';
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
    if (value !== counts?.[countKey]) {
      setSettings({ questionCounts: { ...counts, [countKey]: value } });
      if (getSettings().questionCounts?.[countKey] !== value) {
        note.textContent = '問題数を保存できませんでした。';
        return false;
      }
    }
    return true;
  }
  input.oninput = validate;
  // 先に blur しても不正な入力を残し、直後の開始操作でも必ず検査する。
  input.onblur = commit;
  input.onchange = commit;
  input.onkeydown = event => { if (event.key === 'Enter' && commit()) input.blur(); };
  segBtns.forEach(btn => {
    btn.onclick = () => {
      customOpen = btn === customBtn;
      if (customOpen) { validate(); return; }
      const targetCount = Number(btn.dataset.count);
      input.value = targetCount;
      if (commit() && targetCount === exam) onExam?.();
    };
  });
  syncCountSeg();
  preview(count);
  return (pool, start) => {
    commit(); // 問題数を保存できなくても、演習は始める
    if (!valid()) { customOpen = true; syncCountSeg(); input.focus(); return; }
    start(pool, input.valueAsNumber);
  };
}

// 選択中のボタンの下に敷く印を、選んだ位置まで滑らせる。
function slideMark(box) {
  const buttons = [...box.querySelectorAll('button:not([hidden])')];
  const k = buttons.findIndex(b => b.getAttribute('aria-pressed') === 'true');
  box.classList.toggle('has-mark', k >= 0);
  box.style.setProperty('--n', buttons.length);
  if (k >= 0) box.style.setProperty('--k', k);
}

// 出題の条件を1枚のガラスのカードにまとめて、いつも開いたまま並べる。
function addPicks(el, listening) {
  const items = [['group', 'どの問題'], ['count', '問題数'], ...(listening ? [['speed', '速度']] : [])];
  const box = document.createElement('div');
  box.className = 'picks';
  box.innerHTML = items.map(([key, label]) =>
    `<div data-fold="${key}"><p class="pick-label">${label}</p><div></div></div>`).join('');
  return { box, fold: key => box.querySelector(`[data-fold="${key}"] > div`) };
}

// 速度は解く前に決める。次に開いたときも同じ速度になる。
function addSpeedSeg(parent, onChange) {
  const current = () => normalizeSpeed(getSettings().listeningSpeed);
  parent.innerHTML = `<div class="count-seg slide-seg" role="group" aria-label="速度"><i class="seg-mark" aria-hidden="true"></i>${
    SPEEDS.map(f => `<button type="button" class="count-seg-btn" data-speed="${f}">${speedLabel(f)}</button>`).join('')}</div>`;
  const seg = parent.firstElementChild;
  const show = () => {
    seg.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.speed) === current())));
    slideMark(seg);
  };
  seg.querySelectorAll('button').forEach(b => {
    b.onclick = () => { setSettings({ listeningSpeed: Number(b.dataset.speed) }); show(); onChange(); };
  });
  show();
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
  // 画面に出す言葉。左の名前は出題の条件として使っているので変えない。
  const groupNames = { 収録問題: ['すべて', 'すべて'], 新規問題: ['まだの問題', 'まだ'], 要注意: ['見直す問題', '見直し'] };
  let activeGroup = Object.hasOwn(groups, el.dataset.practiceGroup) && groups[el.dataset.practiceGroup].length
    ? el.dataset.practiceGroup
    : '収録問題';
  el.dataset.practiceGroup = activeGroup;

  const groupBar = document.createElement('div');
  groupBar.className = 'group-cards slide-seg';
  groupBar.setAttribute('role', 'group');
  groupBar.setAttribute('aria-label', 'どの問題から出すか');
  groupBar.innerHTML = '<i class="seg-mark" aria-hidden="true"></i>' + Object.keys(groupNames).map(name => {
    const count = questionCount(kind, groups[name]);
    return `<button type="button" class="group-chip" data-group="${name}" aria-pressed="${name === activeGroup}" ${count ? '' : 'disabled'}>${groupNames[name][1]}<span class="cn">${count}<small>問</small></span></button>`;
  }).join('');

  // 上から「始める → お手本 → 出題の条件 → 出題設定」の順に並べる。
  const button = el.querySelector('.cta.primary');
  const picks = addPicks(el, !PACE[kind]);
  el.prepend(picks.box);
  picks.fold('group').append(groupBar);
  const demo = typeFilter?.demo ?? kind;
  addDemo(el, demo);
  el.prepend(button);
  slideMark(groupBar);

  const selectedTypeLabel = typeFilter
    ? (typeFilter.options.find(o => o.value === typeFilter.value)?.label ?? '')
    : '';
  const typePart = typeFilter && typeFilter.value !== typeFilter.resetValue ? selectedTypeLabel : '';
  const pool = () => groups[activeGroup] ?? questions;
  let count = null;
  function describe(value = count) {
    count = value;
    const speed = normalizeSpeed(getSettings().listeningSpeed);
    const size = questionCount(kind, pool());
    const perQuestion = size ? pool().length / size : 1; // セットの Part は、1問の中の設問の数
    const minutes = n => `約${Math.max(1, Math.round(n * perQuestion * SECONDS[demo] / (PACE[kind] ? 1 : speed) / 60))}分`;
    el.querySelectorAll('[data-minutes]').forEach(node => { node.textContent = minutes(Number(node.dataset.minutes)); });
    const short = count > size ? `（全部で${size}問）` : '';
    button.querySelector('[data-condition]').textContent =
      [typePart, count && minutes(Math.min(count, size)) + short].filter(Boolean).join('・');
  }
  const begin = addQuestionCount(el, kind, pool, total, onExam, selectedTypeLabel, describe);
  if (picks.fold('speed')) addSpeedSeg(picks.fold('speed'), () => describe());
  const settings = el.querySelector('.practice-settings');
  picks.box.after(settings);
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
    settings.querySelector('summary').after(typeLabelEl);
    typeSelect.onchange = () => {
      el.dataset.practiceFocus = 'type';
      typeFilter.onChange(typeSelect.value);
    };
    if (el.dataset.practiceFocus === 'type') {
      delete el.dataset.practiceFocus;
      refocusSelect(typeSelect);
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
      showGroup();
      update();
    }
  };
  function showGroup() {
    groupBar.querySelectorAll('.group-chip').forEach(b =>
      b.setAttribute('aria-pressed', String(b.dataset.group === activeGroup)));
    slideMark(groupBar);
  }
  button.after(clear);

  const update = () => {
    el.querySelector('.count-custom input').dispatchEvent(new Event('input'));
    button.disabled = !pool().length;
    clear.hidden = !button.disabled;
    if (button.disabled) el.querySelector('.count-note').textContent = 'この条件に合う問題がありません。';
  };
  groupBar.querySelectorAll('.group-chip').forEach(chip => {
    chip.onclick = () => {
      if (chip.disabled) return;
      activeGroup = chip.dataset.group;
      el.dataset.practiceGroup = activeGroup;
      showGroup();
      update();
    };
  });
  update();
  button.onclick = () => {
    delete el.dataset.practiceSettingsOpen;
    markDemoSeen(demo);
    begin(pool(), start);
  };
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
      <ul class="choices${hidden && kind === 'p1' ? ' choices-blind' : ''}${kind === 'p5' ? ' is-inline' : ''}">${q.choices.map((c, k) => `<li><button class="choice" data-k="${k}" aria-pressed="false">
        <span class="key">${LETTERS[k]}</span><span class="ctext">${hidden ? '—' : esc(c)}</span></button></li>`).join('')}</ul>
      <div id="qFb"></div>
      <div class="actionbar"><div class="in"><span class="hint" id="answerHint">選択肢を選んで「解答する」を押してください。</span><button class="btn primary wide" id="qConfirm" hidden>解答する</button><button class="btn primary wide" id="qNext" hidden></button></div></div>`;
    questionTools(el, kind, q.id, q.sentence || q.script || q.question);
    timer.start(el);
    playback = once ? {} : null;
    const onSkip = () => { timer.stop(); skipped++; i++; show(); };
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
    const saved = saveAnswer(kind, q.id, k, ok, review, q.genre);
    if (!saved) warnUnsaved(results);
    results.push({ q, ok, duration, chosen: k, id: q.id, saved });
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
      el.querySelector('#qNext').onclick = afterPause(() => { stopSpeech(); setSplitMode(false); i++; show(); });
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
    next.onclick = afterPause(() => { stopSpeech(); i++; show(); });
    positionAnswer(el);
  }

  show();
}

export const partialNotice = '<p class="hint">他の設問の正解・解説は、この資料を全問解答すると表示します。</p>';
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
  // まちがえた問題は、最初の1問を開いた状態で先に出す。開閉と解き直しの状態は、解説から戻っても保つ。
  const missed = results.map((r, j) => (r.ok ? -1 : j)).filter(j => j >= 0);
  const opened = new Set(missed.slice(0, 1));
  const fixed = new Set();
  const canRetry = opts.kind === 'p5';
  // 続けて解くときは、設定画面に戻ってから同じ条件の「始める」を押したのと同じ動きにする。
  // 条件に合う問題がなくなって分類が変わるときは、始めずに設定画面で止まる。
  const again = !!opts.practice && results.length > 0;
  function restart() {
    const group = el.dataset.practiceGroup;
    leave();
    const start = el.querySelector('.cta.primary');
    if (start && !start.disabled && el.dataset.practiceGroup === group) start.click();
  }
  const rowText = ({ q, set, n }) => (set ? summaryText(set, q, n) : summaryText?.(q) ?? q.id);
  const rowTag = ({ q, set, n }) => (set ? `${title(set)} 設問${n}` : summaryTag?.(q));
  // 写真描写の一覧用テキストは正解の文なので、まちがえた問題の見出しには出さない。
  const missText = record => (opts.kind === 'p1' ? '写真に合う文を選ぶ問題' : rowText(record));
  const inSets = !!SET_UNIT[opts.kind];
  const amount = n => (inSets ? `設問${n}こ` : `${n}問`);
  const setList = [...new Set(results.map(r => r.set))];
  const number = j => (inSets ? setList.indexOf(results[j].set) : j) + 1; // 第何問か
  const missTitle = () => {
    const rest = missed.length - fixed.size;
    return rest ? `見返すのは ${amount(rest)}` : 'まちがえた問題を全部解き直しました';
  };

  function missHtml(j) {
    const record = results[j], { q, chosen } = record;
    const line = (label, k, cls) => `<div class="${cls}"><dt>${label}</dt><dd><b>${LETTERS[k]}</b> ${esc(q.choices[k])}${choiceJaHtml(q, k)}</dd></div>`;
    return `<li class="miss" data-miss="${j}">
      <button type="button" class="miss-head" aria-expanded="${opened.has(j)}" aria-controls="miss-${j}">
        <span class="${fixed.has(j) ? 'o' : 'x'}" data-mark aria-label="${fixed.has(j) ? '解き直して正解' : '不正解'}">${fixed.has(j) ? '○' : '×'}</span>
        <span class="t"><small>第${number(j)}問　${esc(rowTag(record))}</small>${esc(missText(record))}</span><i class="chev" aria-hidden="true"></i>
      </button>
      <div class="miss-body" id="miss-${j}" ${opened.has(j) ? '' : 'hidden'}>
        <div data-answer>
          <dl class="miss-answer">${line('あなたの答え', chosen, 'ng')}${line('正解', q.answer, 'ok')}</dl>
          ${answerReason(q.explanation_ja)}
        </div>
        <div data-retry hidden></div>
        <div class="miss-actions">
          ${canRetry ? '<button type="button" class="btn sm" data-act="retry">もう一度解く</button>' : ''}
          <button type="button" class="btn sm" data-result="${j}">${bind ? 'もう一度聞く・解説を見る' : hasPassage(j) ? '本文と解説を見る' : '解説を全部見る'}</button>
        </div>
      </div></li>`;
  }
  function hasPassage(j) { return !!results[j].set; }

  // その場での解き直し。成績や記録には入れない。
  function retry(item, j) {
    const { q } = results[j];
    const answerBox = item.querySelector('[data-answer]');
    const box = item.querySelector('[data-retry]');
    const button = item.querySelector('[data-act="retry"]');
    answerBox.hidden = true;
    button.hidden = true;
    box.hidden = false;
    box.innerHTML = `<ul class="choices">${q.choices.map((c, k) => `<li><button type="button" class="choice" data-k="${k}">
      <span class="key">${LETTERS[k]}</span><span class="ctext">${esc(c)}</span></button></li>`).join('')}</ul>
      <p class="hint" role="status">ここでの答えは記録に入りません。</p>`;
    const note = box.querySelector('[role="status"]');
    box.querySelectorAll('.choice').forEach(choice => choice.onclick = () => {
      if (Number(choice.dataset.k) !== q.answer) {
        choice.classList.add('is-wrong');
        choice.disabled = true;
        note.textContent = 'ちがいます。残りから選んでみましょう。';
        return;
      }
      choice.classList.add('is-correct');
      box.querySelectorAll('.choice').forEach(x => { x.disabled = true; });
      note.textContent = '正解です。';
      fixed.add(j);
      const mark = item.querySelector('[data-mark]');
      mark.className = 'o is-fixed';
      mark.textContent = '○';
      mark.setAttribute('aria-label', '解き直して正解');
      el.querySelector('#missTitle').textContent = missTitle();
      const all = el.querySelector('#qMissed'), rest = missed.length - fixed.size;
      if (rest) all.textContent = `間違えた${amount(rest)}をもう一度`;
      else all?.remove();
      answerBox.hidden = false;
      const next = missed.find(m => m > j && !fixed.has(m)) ?? missed.find(m => !fixed.has(m));
      if (next === undefined) return;
      const go = document.createElement('button');
      go.type = 'button';
      go.className = 'btn sm primary';
      go.textContent = inSets ? `次の×へ（第${number(next)}問 ${results[next].n}）` : `第${next + 1}問へ`;
      go.onclick = () => {
        toggleMiss(j, false);
        toggleMiss(next, true);
        const head = el.querySelector(`[data-miss="${next}"] .miss-head`);
        head.focus({ preventScroll: true });
        head.scrollIntoView({ block: 'center', behavior: smooth() });
      };
      item.querySelector('.miss-actions').prepend(go);
    });
  }
  function toggleMiss(j, open) {
    const item = el.querySelector(`[data-miss="${j}"]`);
    if (open) opened.add(j); else opened.delete(j);
    item.querySelector('.miss-head').setAttribute('aria-expanded', String(open));
    item.querySelector('.miss-body').hidden = !open;
  }

  function list(index) {
    stopSpeech();
    setSplitMode(false);
    const rightRows = results.map((record, j) => (record.ok ? `<li><button data-result="${j}">
          <span class="o" aria-label="正解">○</span>
          <span class="t"><small>第${number(j)}問　${esc(rowTag(record))}</small>${esc(rowText(record))}</span><span aria-hidden="true">›</span>
        </button></li>` : '')).join('');
    el.innerHTML = `
      <div class="score session-score">${results.length
        ? `<div class="gauge"><svg viewBox="0 0 200 110" aria-hidden="true" fill="none" stroke-width="18" stroke-linecap="round"><path class="g-back" d="M20 100a80 80 0 0 1 160 0"/>${pct ? `<path class="g-fill" d="M20 100a80 80 0 0 1 160 0" pathLength="100" stroke-dasharray="${pct} 100"/>` : ''}</svg><div class="big">${correct}<small> / ${results.length}</small></div></div>
        <div class="g-chips"><span class="ok">○ 正解 ${correct}</span><span class="ng">× 不正解 ${missed.length}</span></div>
        <p class="hint">${inSets ? `${setList.length}問・設問${results.length}こ　` : ''}正答率 ${pct}%${skipped ? `（スキップした${amount(skipped)}を除く）` : ''}</p>
        ${missed.length > fixed.size ? `<button type="button" class="btn primary wide" id="qMissed">間違えた${amount(missed.length - fixed.size)}を${canRetry ? 'もう一度' : '見直す'}</button>` : ''}
        ${missed.length ? '' : '<p>全問正解です。次は別の問題で確かめましょう。</p>'}
        ${timer?.summary(results.length) ?? ''}`
        : `<div class="big">採点なし</div><p class="hint">音声の再生失敗により ${amount(skipped)}をスキップしました。学習記録・誤答数には反映していません。</p>`}</div>
      ${missed.length ? `<h2 class="miss-title" id="missTitle" role="status">${missTitle()}</h2>
      <ul class="reslist miss-list">${missed.map(missHtml).join('')}</ul>` : ''}
      ${rightRows ? `<details class="right-fold" ${missed.length ? '' : 'open'}><summary>正解した ${amount(correct)}</summary>
      <ul class="reslist session-list">${rightRows}</ul></details>` : ''}
      <div class="feedback-inline" id="quizResultFeedback"></div>
      <div class="actionbar"><div class="in${again ? ' two' : ''}">
        <button class="btn ${again ? '' : 'primary wide'}" id="qBack">${again ? '設定に戻る' : homeLabel}</button>
        ${again ? '<button class="btn primary" id="qAgain">つづけて解く</button>' : ''}</div></div>`;
    el.querySelector('#quizResultFeedback').append(formLink('feedback'));
    el.querySelector('#qMissed')?.addEventListener('click', () => {
      const j = missed.find(m => !fixed.has(m)) ?? missed[0];
      toggleMiss(j, true);
      const item = el.querySelector(`[data-miss="${j}"]`);
      const retryButton = item.querySelector('[data-act="retry"]:not([hidden])');
      if (retryButton) retryButton.click();
      item.querySelector('.miss-head').focus({ preventScroll: true });
      item.scrollIntoView({ block: 'start', behavior: smooth() });
    });
    el.querySelector('#qBack').onclick = afterPause(leave);
    if (again) el.querySelector('#qAgain').onclick = afterPause(restart);
    el.querySelectorAll('[data-result]').forEach(button => button.onclick = () => detail(Number(button.dataset.result)));
    el.querySelectorAll('.miss').forEach(item => {
      const j = Number(item.dataset.miss);
      item.querySelector('.miss-head').onclick = () => toggleMiss(j, !opened.has(j));
      item.querySelector('[data-act="retry"]')?.addEventListener('click', () => retry(item, j));
    });
    if (index === undefined) window.scrollTo(0, 0);
    else {
      if (results[index].ok) el.querySelector('.right-fold').open = true;
      else toggleMiss(index, true);
      const row = results[index].ok ? el.querySelector(`[data-result="${index}"]`) : el.querySelector(`[data-miss="${index}"] .miss-head`);
      row.focus({ preventScroll: true });
      row.scrollIntoView({ block: 'center' });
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
