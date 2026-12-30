import { ask } from './sheet.js';
import { load, save, update } from './storage.js';
import { skeleton } from './intro.js';
import { toast, smooth } from './motion.js';
import { answerReason, answerTime, questionTools, readingHtml, readingLayout, shortChoices, esc } from './quiz.js';
import { photoCreditHtml } from './credit.js';
import { playSegments, sequenceSegments, dialogueSegments, speechSupported, stopSpeech, unlockAudio, ICON } from './speech.js';
import { formLink } from './forms.js';
import { bilingualMockSourceHtml, setSplitMode, scrollSourceToEvidence } from './bilingual.js';

const HISTORY = 'mock.history';
const PROGRESS = 'mock.progress';
const LETTERS = 'ABCD';
const names = ['', '写真描写', '応答問題', '会話問題', '説明文問題', '短文穴埋め', '長文穴埋め', '読解問題'];
const clock = ms => {
  const seconds = Math.ceil(ms / 1000);
  return [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':');
};
const stamp = date => new Date(date).toLocaleString('ja-JP', { dateStyle: 'medium', timeStyle: 'short' });
const button = (id, text, style = '') => `<button class="btn ${style}" id="${id}">${text}</button>`;
const actions = (...buttons) => `<div class="actionbar"><div class="in ${buttons.length === 3 ? 'three' : buttons.length === 2 ? 'two' : ''}">${buttons.join('')}</div></div>`;

async function fetchData(file) {
  const res = await fetch('data/' + file);
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}

function unpack(exam, entry) {
  if (exam.id !== entry.id || exam.minutes !== entry.minutes || !exam.version) throw new Error('模試情報の不一致');
  const items = exam.groups.flatMap((group, key) =>
    group.questions.map((q, i) => ({ group, key, q, part: group.part, n: i + 1 })));
  if (items.length !== entry.questions || new Set(items.map(it => it.q.id)).size !== items.length ||
      items.some(({ part, q }) => !names[part] || !q.choices[q.answer])) throw new Error('問題データの不一致');
  return items;
}

// 受け終えた模試のID。一覧に戻ったときに1回だけ、線をのばすのに使う。
let justFinished = null;

/* 横が回、縦が正答率。点は各回のいちばん新しい結果で、縦の列がそのまま回を選ぶボタンになる。 */
function chartHTML(entries, latest, inProgress, label, percent) {
  const width = 32 * entries.length, x = i => 32 * i + 16, y = p => 118 - .92 * p;
  const taken = entries.map((_, i) => i).filter(i => latest(i));
  const at = i => [x(i), y(percent(latest(i)))];
  const lines = taken.slice(1).map((i, k) => `<path class="mock-line" pathLength="1" data-from="${taken[k]}" data-to="${i}" d="M${at(taken[k])}L${at(i)}"/>`).join('');
  const dots = entries.map((_, i) => {
    const h = latest(i);
    if (!h) return `<circle class="mock-dot${inProgress(i) ? ' is-now' : ''}" cx="${x(i)}" cy="118" r="5"/>${inProgress(i) ? `<text class="is-now" x="${x(i)}" y="104">途中</text>` : ''}`;
    const [cx, cy] = at(i);
    return `<g data-point="${i}" style="transform-origin:${cx}px ${cy}px"><circle class="mock-dot is-done" cx="${cx}" cy="${cy}" r="6.5"/><text class="is-score" x="${cx}" y="${cy - 11}">${Number(h.correct)}</text></g>`;
  }).join('');
  // 目盛りの文字は、最後の回の点と重なるときは出さない。
  const scale = [100, 50].map(p => `<path class="mock-scale" d="M0 ${y(p)}H${width}"/>${latest(entries.length - 1) ? '' : `<text class="is-scale" x="${width}" y="${y(p) - 5}">${p}%</text>`}`).join('');
  return `<div class="mock-chart" role="radiogroup" aria-label="模試の回" style="--n:${entries.length}"><i class="mock-mark"></i>
    <svg viewBox="0 0 ${width} 126" aria-hidden="true">${scale}${lines}${dots}</svg>
    <div class="mock-rounds">${entries.map((entry, i) => {
      const h = latest(i);
      const state = inProgress(i) ? '途中' : h ? `正答 ${Number(h.correct)} / ${Number(h.total)}` : 'まだ';
      return `<button type="button" role="radio" data-round="${i}" aria-checked="false" aria-label="${esc(label(entry))}、${state}"><span>${i + 1}</span></button>`;
    }).join('')}</div></div>`;
}

function growLine(chart, index) {
  const run = (node, frames, options) => node?.animate?.(frames, { easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards', ...options });
  const draw = (selector, delay) => run(chart.querySelector(selector),
    [{ strokeDasharray: 1, strokeDashoffset: 1 }, { strokeDasharray: 1, strokeDashoffset: 0 }], { duration: 480, delay });
  const before = !!chart.querySelector(`[data-to="${index}"]`);
  draw(`[data-to="${index}"]`, 200);
  run(chart.querySelector(`[data-point="${index}"]`),
    [{ transform: 'scale(0)' }, { transform: 'scale(1.35)', offset: .7 }, { transform: 'none' }], { duration: 300, delay: before ? 620 : 200 });
  draw(`[data-from="${index}"]`, before ? 820 : 400);
}

export async function renderMock(el) {
  const active = node => el.contains(node) && el.classList.contains('active');
  const find = selector => el.querySelector(selector);
  function loading() {
    el.innerHTML = `<div role="status">${skeleton('mock', '読み込み中…')}</div>`;
    return el.firstElementChild;
  }
  function failed(node) {
    if (!active(node)) return;
    el.innerHTML = '<p role="alert">模試を読み込めませんでした。通信状況を確認してください。</p>' +
      button('retryMock', '再読み込み');
    find('#retryMock').onclick = () => renderMock(el);
  }
  const node = loading();
  let entries;
  try {
    entries = await fetchData('mock-index.json');
    if (!Array.isArray(entries) || !entries.length) throw new Error('一覧がありません');
  } catch { return failed(node); }
  if (!active(node)) return;
  // 前回見たときより回が増えていたら知らせる（初回は記録するだけ）。
  const seen = load('ui.mockSeen', []);
  const added = seen.length ? entries.filter(e => !seen.includes(e.id)) : [];
  if (added.length) toast(`お知らせ：模試 ${added.map(e => e.title.match(/^第\d+回/)?.[0] ?? e.title).join('・')}を追加しました`, { duration: 4000 });
  if (added.length || !seen.length) save('ui.mockSeen', entries.map(e => e.id));
  const history = load(HISTORY, []).filter(h => h && Number.isFinite(h.date));
  const progress = load(PROGRESS, {});
  const shortLabel = entry => entry.short || entry.title.match(/^第\d+回/)?.[0] || entry.title;
  // 受験履歴は新しい順なので、最初に見つかるのがその回のいちばん新しい結果。
  const latest = entry => history.find(h => h.exam === entry.id);
  const percent = h => Math.max(0, Math.min(100, 100 * h.correct / h.total || 0));
  // 途中の回 → 自分で選んだ、まだ受けていない回 → 次のまだの回 → 最後に選んだ回。
  const savedChoice = load('ui.mock', '');
  const first = test => entries.findIndex(test);
  let selected = [first(e => progress[e.id]), first(e => e.id === savedChoice && !latest(e)), first(e => !latest(e)),
    first(e => e.id === savedChoice), 0].find(i => i >= 0);
  let soundOk = false, restart = false;
  // 受け終わって戻ってきたときだけ、その回まで線をのばす。
  const grown = first(e => e.id === justFinished);
  justFinished = null;

  const partText = entry => Array.isArray(entry.partCounts)
    ? `<div class="mock-parts">${entry.partCounts.map((n, i) => `<span>P${i + 1}<b>${n}</b></span>`).join('')}</div>` : '';
  el.innerHTML = `
    <section class="mock-step"><h2><b class="mock-no is-ok">1</b>回を選ぶ</h2>
      ${chartHTML(entries, i => latest(entries[i]), i => progress[entries[i].id], shortLabel, percent)}
      <div class="mock-now"><span id="mockNow" role="status"></span><button type="button" class="linkbtn" id="mockResult">結果を見る</button></div>
    </section>
    <div class="mock-box">
    <section class="mock-step"><h2><b class="mock-no" id="soundNo">2</b>音を確かめる</h2>
      <button type="button" class="mock-sound" id="soundCheck"><span class="mock-wave" aria-hidden="true">${'<i></i>'.repeat(7)}</span><span id="soundLabel"></span></button>
      <p class="hint" id="soundNote" role="status"></p>
    </section>
    <section class="mock-step" aria-label="始める">
      <button type="button" class="cta primary" id="mockStart"><b></b><span></span><i aria-hidden="true">›</i></button>
      <button type="button" class="linkbtn mock-redo" id="mockRedo"></button>
    </section></div>
    <div>
      <ul class="mock-facts">
        <li><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="14" width="4" height="6" rx="1.5"/><rect x="17" y="14" width="4" height="6" rx="1.5"/></svg>音声は1回ずつ。前の問題には戻れません</li>
        <li><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="13" r="8"/><path d="M10 2h4M12 9v4l3 2"/></svg>時間がきたら、自動で採点します</li>
        <li><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M16 5v14"/></svg>途中で止めても、続きからできます</li>
      </ul>
    </div>
    <details class="practice-settings"><summary>くわしい決まり</summary>
      <div id="mockParts"></div>
      <ul class="mock-rules">
        <li>リスニング（Part 1〜4）のあとに、リーディング（Part 5〜7）が続きます。</li>
        <li>リーディングは、問題番号から移動できます。</li>
        <li>未解答は不正解になります。</li>
        <li>画面を離れると中断し、残り時間を保存します。再生中に中断すると、その音声は再生済みになります。</li>
        <li>もう一度受けると、同じ問題が出ます。</li>
        <li>結果は、正答数、パート別正答率、参考スコア帯（目安・公式スコアではありません）で表示します。</li>
        <li>通常の学習記録には影響しません。</li>
      </ul></details>
    <details class="practice-settings"><summary>これまでの結果 <span>${history.length ? history.length + '件' : 'まだありません'}</span></summary>
    ${history.length ? history.map((h, index) =>
      `<button class="cta" data-history="${index}"><b>${esc(h.title)}　${Number(h.correct)} / ${Number(h.total)}</b>
        <span>${esc(stamp(h.date))}　所要時間 ${clock(h.elapsed)}</span><i>›</i></button>`).join('')
      : '<p class="hint">受け終わると、ここで結果を見返せます。</p>'}</details>`;

  const rounds = [...el.querySelectorAll('[data-round]')];
  // はじめての人には、どの回もまだなので、回ごとの状態を書かない。
  find('.mock-now').hidden = !entries.some(e => latest(e) || progress[e.id]);
  const chart = find('.mock-chart'), check = find('#soundCheck'), start = find('#mockStart'), redo = find('#mockRedo');
  function paint() {
    const entry = entries[selected], label = shortLabel(entry), saved = progress[entry.id], last = latest(entry);
    const resume = saved && !restart;
    chart.style.setProperty('--k', selected);
    rounds.forEach((btn, i) => {
      btn.setAttribute('aria-checked', String(i === selected));
      btn.tabIndex = i === selected ? 0 : -1;
    });
    find('#mockNow').textContent = `${label}：${saved ? `${Number(saved.index) + 1}問目で止めています`
      : last ? `前回は 正答 ${Number(last.correct)} / ${Number(last.total)}` : 'まだ受けていません'}`;
    find('#mockResult').hidden = !last;
    find('#mockParts').innerHTML = partText(entry);
    // 続きから始めるときは、音の確認を省ける。
    const passed = soundOk || !!resume;
    find('#soundNo').classList.toggle('is-ok', passed);
    check.classList.toggle('is-ok', passed);
    if (!check.disabled) find('#soundLabel').textContent = soundOk ? '確認済み。もう一度聞く' : resume ? '続きなので、省けます' : '押すと、短い英文が流れます';
    start.disabled = !passed || !speechSupported && !resume;
    start.querySelector('b').textContent = resume ? `${label}の続きから` : restart ? `${label}を最初から始める` : `${label}を始める`;
    start.querySelector('span').textContent = resume ? `${Number(saved.index) + 1}問目から・残り ${clock(saved.left)}`
      : start.disabled ? '先に、音を確かめてください' : `${entry.questions}問・${entry.minutes}分`;
    redo.hidden = !saved;
    redo.textContent = restart ? '続きからに戻す' : '最初からやり直す';
  }
  function choose(index, focus = false) {
    selected = (index + entries.length) % entries.length;
    restart = false;
    save('ui.mock', entries[selected].id);
    paint();
    // 押した数字と、始めるボタンの回がつながって見えるように、ボタンの文字を1回はずませる。
    if (smooth() !== 'auto') start.querySelector('b').animate?.([{ transform: 'translateY(-5px) scale(1.08)' }, { transform: 'none' }], { duration: 200, easing: 'ease-out' });
    if (focus) rounds[selected].focus({ preventScroll: true });
  }
  rounds.forEach((btn, index) => {
    btn.onclick = () => choose(index);
    btn.onkeydown = e => {
      const to = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: entries.length - 1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      choose(to, true);
    };
  });
  const note = (text, error = false) => {
    find('#soundNote').textContent = text;
    find('#soundNote').classList.toggle('audio-error', error);
  };
  if (speechSupported) note('イヤホンを使うときは、先につないでください。');
  else {
    check.disabled = true;
    find('#soundLabel').textContent = '音声を使えません';
    note('この環境では音声を使えません。音声対応のブラウザで開いてください。', true);
  }
  check.onclick = async () => {
    unlockAudio();
    el.addEventListener('view-leave', stopSpeech, { once: true });
    const before = soundOk;
    check.disabled = true;
    check.classList.add('is-playing');
    find('#soundLabel').textContent = '流れています';
    const result = await playSegments(sequenceSegments(['This is a sound check.']), { alive: () => active(check) }).catch(() => false);
    if (!active(check)) return;
    soundOk = result === true;
    check.disabled = false;
    check.classList.remove('is-playing');
    paint();
    if (soundOk && !before) start.classList.add('is-woken');
    note(soundOk ? '聞こえないときは、音量と消音を確認してください。'
      : result === null ? '音声の再生が中断されました。もう一度お試しください。'
      : '音声を再生できませんでした。端末の音量・消音モード・音声設定を確認して再度お試しください。', !soundOk);
  };
  redo.onclick = () => { restart = !restart; paint(); };
  start.onclick = async () => {
    const entry = entries[selected], saved = progress[entry.id];
    if (restart && !(await ask({ title: '中断した回答を消して最初から始めますか？', ok: '消して始める' }))) return;
    stopSpeech();
    open(entry, restart ? null : saved);
  };
  find('#mockResult').onclick = () => { stopSpeech(); open(entries[selected], latest(entries[selected])); };
  paint();
  if (grown >= 0 && smooth() !== 'auto') growLine(chart, grown);

  el.querySelectorAll('[data-history]').forEach(b => b.onclick = () => {
    const result = history[b.dataset.history];
    const entry = entries.find(e => e.id === result.exam);
    if (!entry) {
      alert('この模試は現在の一覧にないため、結果を開けません。受験履歴は保存されています。');
      return;
    }
    stopSpeech();
    open(entry, result);
  });
  function home() {
    stopSpeech();
    setSplitMode(false);
    document.body.classList.remove('inquiz');
    window.scrollTo(0, 0);
    renderMock(el);
  }
  async function open(entry, saved) {
    const pending = loading();
    let exam, items;
    try {
      exam = await fetchData(entry.file);
      items = unpack(exam, entry);
      await Promise.all(exam.groups.filter(g => g.image).map(g => {
        const img = new Image();
        img.src = g.image;
        return img.decode();
      }));
    } catch { return failed(pending); }
    if (!active(pending)) return;
    if (saved && (saved.version !== exam.version || !Array.isArray(saved.answers) ||
        saved.exam !== entry.id || saved.duration !== entry.minutes * 60000 ||
        !Number.isInteger(saved.index) || !items[saved.index] || !Number.isFinite(saved.left) ||
        saved.left < 0 || saved.left > saved.duration || saved.answers.length !== items.length ||
        saved.answers.some((a, i) => a !== null && (!Number.isInteger(a) || !items[i].q.choices[a])) ||
        (saved.date ? !Number.isInteger(saved.correct) : !saved.played || typeof saved.played !== 'object'))) {
      alert('保存時と問題データが異なるため開けません。');
      return home();
    }
    window.scrollTo(0, 0);
    if (saved?.date) {
      document.body.classList.add('inquiz');
      return showScore(el, items, saved, home);
    }
    document.body.classList.add('inquiz');
    takeExam(el, items, saved || {
      attempt: crypto.randomUUID(), exam: exam.id, title: entry.title, version: exam.version,
      index: 0, left: exam.minutes * 60000, duration: exam.minutes * 60000,
      answers: Array(items.length).fill(null), played: {}
    }, home);
  }
}

let mockAudio = {};
let mockAudioPromise = null;
function loadMockAudio() {
  if (!mockAudioPromise) {
    mockAudioPromise = fetch('data/mock-audio.json', { cache: 'no-cache' })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))))
      .then(m => { mockAudio = m && typeof m === 'object' ? m : {}; return mockAudio; })
      .catch(() => { mockAudioPromise = null; return mockAudio; }); // 失敗したら、次の問題で読み直す
  }
  return mockAudioPromise;
}
loadMockAudio();

function play({ group, q, part }, onStart) {
  if (!speechSupported) return Promise.resolve(false);
  unlockAudio();
  let segments;
  if (part <= 2) {
    const texts = q.choices.map((c, k) => LETTERS[k] + '. ' + c.en);
    if (part === 2) texts.unshift(group.source);
    segments = sequenceSegments(texts);
  } else if (part === 3) {
    const lines = group.source.split(' / ').map((text, i) => ({ text, s: i % 2 }));
    segments = dialogueSegments(lines, [{ gender: 'female' }, { gender: 'male' }]);
  } else {
    segments = sequenceSegments([group.source]);
  }
  const fixed = mockAudio[group.questions[0]?.id];
  if (Array.isArray(fixed?.files) && fixed.files.length === segments.length) {
    segments.forEach((seg, idx) => { seg.audio = { src: fixed.files[idx] }; });
  }
  return playSegments(segments, { onStart });
}

function questionHTML(item, chosen, review = false) {
  const { part, group: g, q, n } = item;
  let media = '';
  if (part === 1) {
    media = `<figure class="photo"><img src="${esc(g.image)}" alt="出題写真"></figure>
    ${review ? photoCreditHtml(g.credit) : ''}`;
  }
  // Part 1 の解答中は、写真と A〜D が1画面に収まるよう、4つを横1列に並べる。
  const blind = part === 1 && !review;
  if (part <= 4) media += `${button('mockPlay', `${ICON.play}音声を再生`, 'wide')}<p class="hint" id="mockAudio" role="status"></p>${
    blind ? '<p class="hint mock-reading" id="mockReading" aria-hidden="true"></p>' : ''}`;
  const fit = part >= 6 && !review;
  if (part >= 6) {
    let doc = fit ? g.source.split(/\n{2,}/).map(p => `<p>${esc(p)}</p>`).join('') : esc(g.source);
    if (part === 6) doc = doc.replace(/\[(\d+)\]/g, (_, k) => {
      const blank = g.questions[Number(k) - 1];
      return review ? `<mark class="fill">${esc(blank.choices[blank.answer].en)}</mark>`
        : `<span class="gap ${Number(k) === n ? 'cur' : ''}">${k}</span>`;
    });
    media = fit ? readingHtml(`<div class="doc mock-text">${doc}</div>`,
      `<span class="read-pos">${part === 6 ? '空所' : '設問'} <b>${n}</b> / ${g.questions.length}</span>`) : `<details class="stim" open><summary>本文　設問 ${n} / ${g.questions.length}</summary>
      <div class="doc mock-text">${doc}</div></details>`;
  }
  const prompt = part === 1 ? '写真を最もよく表す文を選んでください。'
    : part === 2 ? '最も適切な応答を選んでください。'
    : part === 6 ? `空所 [${n}] に入るものを選んでください。` : review && part === 5
      ? q.prompt.replace(/-{3,}|_{3,}/, () => q.choices[q.answer].en) : q.prompt;
  // Part 6・7 の解答中は、練習と同じく本文を広くとり、選択肢の文は押したときに開く。
  if (fit) return `<div class="read-fit${part === 6 ? ' has-pills' : ''}">${media}
    <div class="qcard"><p class="qtext">${esc(prompt)}</p></div>
    <ul class="choices${shortChoices(q.choices.map(c => c.en)) ? ' is-short' : ''}" id="readChoices">${q.choices.map((c, k) => `<li><button class="choice" data-k="${k}" aria-pressed="${chosen === k}">
      <span class="key">${LETTERS[k]}</span><span class="ctext">${esc(c.en)}</span></button></li>`).join('')}</ul></div>`;
  return `<div class="qcard${blind ? ' mock-photo-card' : ''}"><div class="qmeta"><span class="tag subj">Part ${part}</span>${names[part]}</div>
    ${blind ? `<p class="qtext">${esc(prompt)}</p>${media}` : `${media}<p class="qtext${!review && (part === 3 || part === 4) ? ' is-steady' : ''}">${esc(prompt)}</p>`}</div>
    <ul class="choices${blind ? ' choices-blind choices-row' : ''}">${q.choices.map((c, k) => {
      const cls = review ? k === q.answer ? 'is-correct' : chosen === k ? 'is-wrong' : '' : '';
      return `<li><button class="choice ${cls}" data-k="${k}" ${review ? 'disabled' : `aria-pressed="${chosen === k}"`}${blind ? ` aria-label="${LETTERS[k]}"` : ''}>
        <span class="key">${LETTERS[k]}</span><span class="ctext">${part <= 2 && !review ? '—' : esc(c.en)}
        ${review ? `<small>${esc(c.ja)}</small>` : ''}</span></button></li>`;
    }).join('')}</ul>${blind ? photoCreditHtml(g.credit, { hideTitle: true }) : ''}`;
}

function takeExam(el, items, state, home) {
  const find = selector => el.querySelector(selector);
  const reading = items.findIndex(item => item.part >= 5);
  let running = false, started, tick, activeAudio, lastSaved, saved = true;
  state.questionTimes ??= {};
  let questionSince = null;
  function checkpoint() {
    if (questionSince === null) return;
    const now = performance.now();
    const i = state.index;
    state.questionTimes[i] = (state.questionTimes[i] ?? 0) + now - questionSince;
    questionSince = now;
  }
  const remaining = () => Math.max(0, state.left - (running ? Date.now() - started : 0));
  function persist() {
    lastSaved = Date.now();
    checkpoint();
    const snapshot = { ...state, left: remaining() };
    saved = update(PROGRESS, {}, all => ({ ...all, [state.exam]: snapshot }));
    const warning = find('#mockWarning');
    if (warning) warning.hidden = saved;
    return saved;
  }
  function stopAudio() {
    activeAudio = null;
    stopSpeech();
  }
  function freeze() {
    checkpoint();
    questionSince = null;
    state.left = remaining();
    running = false;
    clearInterval(tick);
    stopAudio();
    document.removeEventListener('visibilitychange', background);
    window.removeEventListener('pagehide', pause);
  }
  function background() { if (document.hidden) pause(); }
  function pause() {
    if (!running) return;
    if (!remaining()) return finish();
    freeze();
    persist();
    el.innerHTML = `<div class="qcard mock-intro"><h2>一時停止中</h2><b>残り ${clock(state.left)}</b>
      <p class="hint" role="status">${saved ? '回答を保存しました。' : '保存できません。空き容量を確認してください。'}</p>
      ${button('resumeMock', '再開する', 'primary')}${button('leaveMock', '中断して保存する')}</div>`;
    find('#resumeMock').onclick = resume;
    find('#leaveMock').onclick = () => {
      if (persist()) home();
      else alert('保存できませんでした。画面を閉じずに再試行してください。');
    };
    window.scrollTo(0, 0);
  }
  function resume() {
    if (running) return;
    started = Date.now();
    running = true;
    document.addEventListener('visibilitychange', background);
    window.addEventListener('pagehide', pause);
    tick = setInterval(refresh, 250);
    draw();
  }
  function refresh() {
    if (!running) return;
    const ms = remaining();
    if (!ms) return finish();
    const time = find('#mockTime');
    const dialogTime = find('#mockDialogTime');
    if (dialogTime) dialogTime.textContent = '残り ' + clock(ms);
    time.textContent = clock(ms);
    time.classList.toggle('urgent', ms <= 300000);
    if (Date.now() - lastSaved >= 5000) persist();
  }
  function finish() {
    if (!running) return;
    freeze();
    const result = {
      ...state, date: Date.now(), elapsed: state.duration - state.left, total: items.length,
      correct: items.filter(({ q }, i) => state.answers[i] === q.answer).length
    };
    delete result.played;
    justFinished = state.exam;
    function archive() {
      if (!update(HISTORY, [], all => [result, ...all.filter(h => h?.attempt !== result.attempt)])) return false;
      return update(PROGRESS, {}, all => {
        if (all[state.exam]?.attempt === state.attempt) delete all[state.exam];
        return all;
      });
    }
    if (!archive()) {
      persist();
      alert('結果を保存できませんでした。空き容量をご確認ください。');
    }
    showScore(el, items, result, home);
  }
  function submit() {
    const unanswered = state.answers.filter(x => x === null).length;
    if (confirm(`未解答は${unanswered}問です。終了して採点しますか？`)) finish();
    else refresh();
  }
  function navigate(next) {
    if (!running || !remaining()) return finish();
    if (items[state.index].group !== items[next].group) stopAudio();
    checkpoint();
    state.index = next;
    draw();
  }
  function numbers() {
    const dialog = find('#mockNumbers');
    dialog.innerHTML = `<h3>リーディング　<small id="mockDialogTime"></small></h3><p class="hint">灰色は解答済み、白は未解答（${state.answers.slice(reading).filter(x => x === null).length}問）です。</p>
      <div class="mock-grid">${items.slice(reading).map((_, k) => {
        const i = reading + k;
        const done = state.answers[i] !== null;
        return `<button class="btn sm${done ? ' is-answered' : ''}" data-jump="${i}" aria-label="${i + 1}、${done ? '解答済み' : '未解答'}" ${i === state.index ? 'aria-current="step"' : ''}>${i + 1}</button>`;
      }).join('')}</div>
      ${button('mockSubmit', '終了して採点する', 'primary wide')}${button('closeNumbers', '問題に戻る', 'wide')}`;
    dialog.querySelectorAll('[data-jump]').forEach(b => b.onclick = () => {
      dialog.close();
      navigate(Number(b.dataset.jump));
    });
    find('#mockSubmit').onclick = submit;
    find('#closeNumbers').onclick = () => dialog.close();
    dialog.showModal();
    refresh();
  }
  // Part 1：いま読まれている文の記号を、枠と文字で示す。
  function showReading(k) {
    const label = find('#mockReading');
    if (!label) return;
    label.textContent = k < 0 ? '' : `${LETTERS[k]} の文を読んでいます`;
    el.querySelectorAll('.choices-row .choice').forEach((b, i) => b.classList.toggle('is-reading', i === k));
  }
  function audioControls(item, failed = false) {
    loadMockAudio();
    const btn = find('#mockPlay');
    const used = state.played[item.key];
    btn.disabled = !speechSupported || !!used || !!activeAudio;
    btn.innerHTML = !speechSupported ? '音声を利用できません' : activeAudio ? '再生中…'
      : used ? '再生済み' : failed ? '再試行する' : `${ICON.play}音声を再生`;
    find('#mockAudio').textContent = !speechSupported || failed
      ? '音声を確認できません。「次へ」でスキップできます。'
      : item.part >= 3 ? `音声は1回です。設問 ${item.n} / ${item.group.questions.length}` : '音声は1回です。';
    if (!activeAudio) showReading(-1);
    btn.onclick = async () => {
      if (btn.disabled || !running) return;
      const request = { key: item.key };
      activeAudio = request;
      state.played[item.key] = true;
      persist();
      audioControls(item);
      let ok = false;
      try { ok = await play(item, k => { if (activeAudio === request) showReading(k); }); } catch { /* 再試行を案内 */ }
      if (activeAudio !== request) return;
      activeAudio = null;
      if (!ok) delete state.played[item.key];
      persist();
      audioControls(items[state.index], !ok);
    };
  }
  // 同じ文書の間は、読んでいた位置と選択肢の開閉を保つ。
  let view = { key: null };
  function draw() {
    const i = state.index, item = items[i], listening = i < reading;
    const before = find('.read-fit .stimbody');
    if (before) view.scroll = before.scrollTop;
    if (view.key !== item.key) view = { key: item.key, open: false, scroll: 0 };
    questionSince = performance.now();
    el.innerHTML = `<div class="qbar mock-bar">
      ${button('pauseMock', '一時停止', 'sm')}
      <b id="mockTime" role="timer" aria-label="残り時間"></b>
      <span class="cnt">${i + 1} / ${items.length}</span></div>
      <p id="mockWarning" role="alert" hidden>保存できません。空き容量をご確認ください。</p>
      ${questionHTML(item, state.answers[i])}
      ${listening ? actions(button('mockNext', '次へ', 'primary wide'))
        : actions(button('mockPrev', '前へ'), button('mockJump', '一覧'),
          button('mockNext', i === items.length - 1 ? '採点へ' : '次へ', 'primary'))}
      <dialog class="mock-dialog" id="mockNumbers"></dialog>`;
    if (item.part >= 6) readingLayout(el, {
      open: view.open, scroll: view.scroll, onToggle: on => { view.open = on; },
    });
    else questionTools(el, 'p' + item.part, item.q.id, item.q.prompt || item.group.source, item.group.questions.length);
    find('#pauseMock').onclick = pause;
    if (listening) audioControls(item);
    else {
      find('#mockPrev').disabled = i === reading;
      find('#mockPrev').onclick = () => navigate(i - 1);
      find('#mockJump').onclick = numbers;
    }
    el.querySelectorAll('[data-k]').forEach(b => b.onclick = () => {
      if (!remaining()) return finish();
      checkpoint();
      questionSince = null;
      state.answers[i] = Number(b.dataset.k);
      el.querySelectorAll('[data-k]').forEach(c => c.setAttribute('aria-pressed', String(c === b)));
      persist();
    });
    find('#mockNext').onclick = () => {
      if (i === items.length - 1) return numbers();
      if (listening && state.answers[i] === null && !confirm('この問題をスキップしますか？ 前の問題には戻れません。')) return;
      navigate(i + 1);
    };
    persist();
    refresh();
    window.scrollTo(0, 0);
  }
  resume();
}

function showScore(el, items, result, home) {
  const find = selector => el.querySelector(selector);
  const correct = i => result.answers[i] === items[i].q.answer;
  const counts = names.map(() => ({ ok: 0, total: 0 }));
  items.forEach(({ part }, i) => {
    counts[part].total++;
    if (correct(i)) counts[part].ok++;
  });
  const missedPart = counts.reduce((best, part, i) =>
    part.total - part.ok > counts[best].total - counts[best].ok ? i : best, 0);
  const commentary = missedPart
    ? `Part ${missedPart}（${names[missedPart]}）には不正解・未解答が${counts[missedPart].total - counts[missedPart].ok}問あります。全問の見返しで正解の根拠を確認しましょう。`
    : '全問正解です。次の演習でも同じペースで解けるか確かめましょう。';
  const section = parts => {
    const ok = parts.reduce((s, x) => s + x.ok, 0);
    return ok + ' / ' + parts.reduce((s, x) => s + x.total, 0);
  };
  // 学習用の単純な比例換算。公式の換算表や難易度補正は使用しない。
  const center = 10 + 980 * result.correct / items.length;
  const band = Math.max(10, Math.floor((center - 50) / 5) * 5) + '〜' +
    Math.min(990, Math.ceil((center + 50) / 5) * 5);
  function list(index) {
    stopSpeech();
    setSplitMode(false);
    el.innerHTML = `${button('mockHome', '模試一覧に戻る', 'wide')}
      <div class="score session-score done-panel mock-score-panel">
        <b class="mock-score-title">${esc(result.title)}</b>
        <span class="mock-score-label">参考スコア帯</span>
        <div class="big mock-band">${band}<small>点</small></div>
        <div class="mock-score-meta">正答 ${result.correct} / ${items.length}　·　${result.left === 0 ? '時間切れ · ' : ''}所要時間 ${clock(result.elapsed)}</div>
        <small class="mock-score-note">正答率から機械的に換算した目安（10〜990点の比例換算値の前後約50点）です。公式スコアではなく、本番の点数を保証するものではありません。</small></div>
      <div class="mock-sections"><b>リスニング　${section(counts.slice(1, 5))}</b>
        <b>リーディング　${section(counts.slice(5))}</b></div>
      <ul class="rows">${counts.slice(1).map(({ ok, total }, k) =>
        `<li>Part ${k + 1}　${names[k + 1]} <span>${ok} / ${total}　${total ? Math.round(100 * ok / total) + '%' : '—'}</span></li>`).join('')}</ul>
      <h2 class="sec">今回の講評</h2><p>${commentary}</p>
      <h2 class="sec">全問の見返し</h2>
      <ul class="reslist session-list">${items.map(({ part, n, q }, i) => `
        <li><button data-review="${i}"><span class="${correct(i) ? 'o' : 'x'}">${correct(i) ? '○' : '×'}</span>
        <span class="t"><small>第${i + 1}問　Part ${part}　${result.answers[i] == null ? '未解答' : ''}</small>
        ${esc(part === 6 ? '空所 ' + n : q.prompt ?? names[part])}</span>›</button></li>`).join('')}</ul>
      <div class="feedback-inline" id="mockResultFeedback"></div>`;
    find('#mockResultFeedback').append(formLink('feedback'));
    find('#mockHome').onclick = home;
    const rows = el.querySelectorAll('[data-review]');
    rows.forEach((row, i) => row.onclick = () => detail(i));
    if (index == null) window.scrollTo(0, 0);
    else rows[index].scrollIntoView({ block: 'center' });
  }
  function detail(i) {
    stopSpeech();
    const item = items[i], { part, q, group } = item;
    const chosen = result.answers[i];
    if (part !== 5) {
      setSplitMode(true);
      const groupIndices = items.map((it, idx) => it.group === group ? idx : -1).filter(idx => idx >= 0);
      const isSet = groupIndices.length > 1;
      const groupOk = groupIndices.filter(idx => correct(idx)).length;
      const qLabelPrefix = part === 6 ? '空所' : '設問';
      let curIdx = i;

      function sourceHtmlFor(curItem) {
        if (part === 1) {
          return `<div class="split-p1-media">
            <figure class="photo"><img src="${esc(group.image)}" alt="出題写真"></figure>
            ${button('mockPlay', `${ICON.play}音声を再生`, 'wide')}
            <p class="hint" id="mockAudio" role="status"></p>
            ${photoCreditHtml(group.credit)}
          </div>`;
        }
        if (part <= 4) {
          return `${button('mockPlay', `${ICON.play}音声を再生`, 'wide')}<p class="hint" id="mockAudio" role="status"></p>
            ${bilingualMockSourceHtml(group, part)}`;
        }
        return bilingualMockSourceHtml(group, part, part === 6 ? curItem.n : null);
      }

      function bindMockAudio(curItem) {
        if (part > 4) return;
        loadMockAudio();
        const status = find('#mockAudio');
        const btn = find('#mockPlay');
        if (!btn) return;
        btn.disabled = !speechSupported;
        if (!speechSupported) btn.textContent = '音声を利用できません';
        let generation = 0;
        btn.onclick = async () => {
          const current = ++generation;
          status.textContent = '';
          const ok = await play(curItem).catch(() => false);
          if (current === generation && !ok) status.textContent = '音声を再生できませんでした。';
        };
      }

      function renderExplain(idx) {
        curIdx = idx;
        const curItem = items[idx], { q: cq, n: cn } = curItem;
        const cChosen = result.answers[idx];
        const isOk = correct(idx);
        const prompt = part === 1 ? '写真を最もよく表す文を選んでください。'
          : part === 2 ? '最も適切な応答を選んでください。'
          : part === 6 ? `空所 [${cn}] に入るものを選んでください。` : cq.prompt;

        find('.qbar .cnt').textContent = `${idx + 1} / ${items.length}`;
        find('#mockPrev').disabled = !idx;
        find('#mockNext').textContent = idx === items.length - 1 ? '結果一覧' : '次の問題';
        el.querySelectorAll('.set-q-tab').forEach(t =>
          t.setAttribute('aria-selected', String(Number(t.dataset.midx) === idx)));

        const body = find('#mockExplainBody');
        body.innerHTML = `
          <div class="qcard"><div class="qmeta"><span class="tag subj">Part ${part}</span>${names[part]}</div>
            <p class="qtext">${esc(prompt)}</p></div>
          <ul class="choices">${cq.choices.map((c, k) => {
            const cls = k === cq.answer ? 'is-correct' : cChosen === k ? 'is-wrong' : 'is-dim';
            return `<li><button class="choice ${cls}" data-k="${k}" disabled>
              <span class="key">${LETTERS[k]}</span><span class="ctext">${esc(c.en)}<small>${esc(c.ja)}</small></span></button></li>`;
          }).join('')}</ul>
          <div class="fb"><div class="verdict ${isOk ? 'ok' : 'ng'}"><span class="mark">${isOk ? '○' : '×'}</span>
            <div><b>${isOk ? '正解' : '不正解'}</b><span>あなたの解答 ${LETTERS[cChosen] ?? '未解答'} ／ 正解 ${LETTERS[cq.answer]}</span></div></div>
            ${answerReason(cq.explanation)}<div class="expl">${answerReason(cq.explanation, true)}
              ${cq.translation ? `<div class="point"><b>設問の訳</b><p>${esc(cq.translation)}</p></div>` : ''}
            </div></div>`;
        questionTools(body, 'p' + part, cq.id, cq.prompt || group.source, group.questions.length);
        if (Number.isFinite(result.questionTimes?.[idx])) {
          (body.querySelector('.answer-reason') ?? body.querySelector('.verdict')).after(answerTime(result.questionTimes[idx]));
        }
      }

      el.innerHTML = `
        <div class="qbar">
          ${button('mockList', '結果一覧', 'sm')}<span class="cnt">${i + 1} / ${items.length}</span>
          ${button('mockHome', '模試に戻る', 'sm')}
        </div>
        <div class="split-review">
          <section class="split-source" aria-label="本文と訳">${sourceHtmlFor(item)}</section>
          <section class="split-explain" aria-label="解説">
            ${isSet ? `<div class="set-score-bar ${groupOk === groupIndices.length ? 'is-perfect' : ''}">
              <span>このセットの結果</span><b>${groupOk} / ${groupIndices.length} 問正解</b>
            </div>
            <div class="set-q-tabs" role="tablist" aria-label="このセットの設問">
              ${groupIndices.map(gIdx => {
                const okFlag = correct(gIdx);
                return `<button type="button" class="set-q-tab ${okFlag ? 'is-ok' : 'is-ng'}" role="tab" data-midx="${gIdx}" aria-selected="${gIdx === i}">
                  ${qLabelPrefix}${items[gIdx].n} <span class="tab-mark">${okFlag ? '○' : '×'}</span>
                </button>`;
              }).join('')}
            </div>` : ''}
            <div id="mockExplainBody"></div>
          </section>
        </div>
        <div class="actionbar split-actionbar"><div class="in two">
          ${button('mockPrev', '前の問題')}${button('mockNext', i === items.length - 1 ? '結果一覧' : '次の問題', 'primary')}
        </div></div>`;

      bindMockAudio(item);
      renderExplain(i);
      requestAnimationFrame(() => scrollSourceToEvidence(el, true));

      const sourcePane = find('.split-source');
      const explainPane = find('.split-explain');
      el.querySelectorAll('.set-q-tab').forEach(tab => {
        tab.onclick = () => {
          const targetIdx = Number(tab.dataset.midx);
          if (targetIdx === curIdx) return;
          renderExplain(targetIdx);
          explainPane.scrollTop = 0;
          if (part === 6) {
            sourcePane.innerHTML = sourceHtmlFor(items[targetIdx]);
            requestAnimationFrame(() => scrollSourceToEvidence(el, false));
          }
        };
      });
      find('#mockHome').onclick = home;
      find('#mockList').onclick = () => list(curIdx);
      find('#mockPrev').onclick = () => detail(curIdx - 1);
      find('#mockNext').onclick = () => curIdx + 1 < items.length ? detail(curIdx + 1) : list(curIdx);
      return;
    }

    setSplitMode(false);
    el.innerHTML = `<div class="qbar">
      ${button('mockList', '結果一覧', 'sm')}<span class="cnt">${i + 1} / ${items.length}</span>
      ${button('mockHome', '模試に戻る', 'sm')}</div>
      ${questionHTML(item, chosen, true)}
      <div class="fb"><div class="verdict ${correct(i) ? 'ok' : 'ng'}">
        <b>${correct(i) ? '正解' : '不正解'}</b><div>あなたの解答　${LETTERS[chosen] ?? '未解答'}<br>正解　${LETTERS[q.answer]}</div></div>
      ${answerReason(q.explanation)}<div class="expl">${answerReason(q.explanation, true)}
        ${q.translation ? `<div class="point"><b>文の訳</b><p>${esc(q.translation)}</p></div>` : ''}
      </div></div>
      ${actions(button('mockPrev', '前の問題'), button('mockNext', i === items.length - 1 ? '結果一覧' : '次の問題', 'primary'))}`;
    find('#mockHome').onclick = home;
    find('#mockList').onclick = () => list(i);
    find('#mockPrev').disabled = !i;
    find('#mockPrev').onclick = () => detail(i - 1);
    questionTools(el, 'p' + part, q.id, q.prompt || group.source, group.questions.length);
    if (Number.isFinite(result.questionTimes?.[i])) (el.querySelector('.answer-reason') ?? el.querySelector('.verdict')).after(answerTime(result.questionTimes[i]));
    find('#mockNext').onclick = () => i + 1 < items.length ? detail(i + 1) : list(i);
    window.scrollTo(0, 0);
  }
  list();
}
