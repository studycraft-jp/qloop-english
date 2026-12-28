// 単語の聞き流し：「英語 → 間 → 日本語」を続けて再生する。画面は Q Loop Words の聞き流しと同じ並び。
// 間隔反復と日別ログには書き込まない。「チェック」「覚えた」を押したときだけ、その単語の状態を変える。
import { getKnownWords, checkedTest, setKnownWord, getSettings, setSettings } from './storage.js';
import { playSegments, stopSpeech, speechSupported, unlockAudio, unlockSpeech, clipSeconds } from './speech.js';
import { BLOCK, rangeLabel, priorityOptions, priorityLabel } from './vocablist.js';
import { put, move, still } from './motion.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const TARGETS = [
  ['all', 'すべて'], ['unsure', 'チェック'], ['known', '覚えた'],
];
const LEGACY_TARGET_MAP = { flag: 'unsure', new: 'unsure', learning: 'unsure', done: 'known', known: 'known' };
const GAPS = [0, 0.5, 1, 2, 3];
const LISTEN_SPEEDS = [0.75, 1, 1.25, 1.5, 2];
const DEFAULTS = { target: 'all', priority: 0, range: -1, order: 'seq', gap: 2, speed: 1, example: false };
const NEAR = 3;      // 今の単語の前後に、画面へ用意しておく数
const LINE_GAP = 94; // 今の単語と、となりの単語の間（px）
const LINE_STEP = 38;
const PAGE = 50;     // 下の一覧に一度に出す数

function readPrefs(words) {
  const saved = getSettings().vocabListen;
  const p = { ...DEFAULTS, ...(saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {}) };
  if (Object.hasOwn(LEGACY_TARGET_MAP, p.target)) p.target = LEGACY_TARGET_MAP[p.target];
  if (!TARGETS.some(([k]) => k === p.target)) p.target = DEFAULTS.target;
  if (![0, 1, 2, 3].includes(p.priority)) p.priority = 0;
  if (!(Number.isInteger(p.range) && (p.range === -1 || (p.range >= 0 && p.range < words.length && p.range % BLOCK === 0)))) p.range = -1;
  if (!['seq', 'shuffle'].includes(p.order)) p.order = 'seq';
  if (!GAPS.includes(p.gap)) p.gap = DEFAULTS.gap;
  if (!LISTEN_SPEEDS.includes(p.speed)) p.speed = DEFAULTS.speed;
  p.example = p.example === true;
  // 順番どおりに聞いたときの続きの場所。{ 範囲などの条件: 単語のid }
  p.at = p.at && typeof p.at === 'object' && !Array.isArray(p.at) ? p.at : {};
  return p;
}

function shuffled(list, avoidFirstId = null) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  if (avoidFirstId != null && a.length > 1 && a[0].id === avoidFirstId) {
    [a[0], a[a.length - 1]] = [a[a.length - 1], a[0]];
  }
  return a;
}

// 日本語の読み上げ用に、記号や補足の括弧を整える。
const forJapanese = text => String(text ?? '').replace(/[〜～~]/g, '').replace(/[／/;；]/g, '、');

let vocabAudio = {};
let vocabAudioPromise = null;
function loadVocabAudio() {
  if (!vocabAudioPromise) {
    vocabAudioPromise = fetch('data/vocab-audio.json', { cache: 'no-cache' })
      .then(r => (r.ok ? r.json() : {}))
      .then(m => { vocabAudio = m && typeof m === 'object' ? m : {}; return vocabAudio; })
      .catch(() => vocabAudio);
  }
  return vocabAudioPromise;
}
loadVocabAudio();

const symbol = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const PREV = symbol('M6 5v14M19 5 9 12l10 7z');
const NEXT = symbol('M18 5v14M5 5l10 7-10 7z');
const PLAY = symbol('M7 4v16l13-8z');
const PAUSE = symbol('M7 4h3v16H7zM14 4h3v16h-3z');

export function renderVocabListen(el, words, onBack, initialOrder) {
  let prefs = readPrefs(words);
  if (initialOrder === 'seq' || initialOrder === 'shuffle') {
    prefs = { ...prefs, order: initialOrder };
  }
  let known = getKnownWords();
  let list = [];
  let index = 0;
  let playing = false;
  let session = 0;
  let wakeLock = null;
  let lines = new Map(); // 画面にある単語の行（list の番号 → 要素）
  let told = true;       // 今の単語の意味を見せてよい。再生中は日本語の読み上げから
  let hideMeaning = false;
  let status = '';
  let page = 0;          // 下の一覧に出しているページ
  let browsing = false;  // 一覧の別のページを見ている間は、再生に合わせてめくらない
  const $ = q => el.querySelector(q);

  const spotKey = () => [prefs.range, prefs.priority, prefs.target].join('_');
  function savePrefs(patch) {
    prefs = { ...prefs, ...patch };
    return setSettings({ vocabListen: prefs });
  }
  function savePlace() {
    if (prefs.order === 'seq' && list[index]) savePrefs({ at: { ...prefs.at, [spotKey()]: list[index].id } });
  }

  function pick() {
    known = getKnownWords();
    const isChecked = checkedTest(known);
    const selected = words.filter((w, i) =>
      (prefs.range === -1 || (i >= prefs.range && i < prefs.range + BLOCK)) &&
      (!prefs.priority || (w.priority ?? 2) === prefs.priority) &&
      (prefs.target === 'all' ? true
        : prefs.target === 'known' ? !!known[w.id]
          : isChecked(w.id)));
    return prefs.order === 'shuffle' ? shuffled(selected) : selected;
  }

  const rangeOpts = () => {
    let html = `<option value="-1" ${prefs.range === -1 ? 'selected' : ''}>すべて</option>`;
    for (let i = 0; i < words.length; i += BLOCK) {
      html += `<option value="${i}" ${prefs.range === i ? 'selected' : ''}>${rangeLabel(words.length, i)}</option>`;
    }
    return html;
  };

  async function keepAwake(on) {
    try {
      if (on && !wakeLock && navigator.wakeLock) {
        const lock = wakeLock = await navigator.wakeLock.request('screen');
        lock.addEventListener?.('release', () => { if (wakeLock === lock) wakeLock = null; });
        if (!playing) keepAwake(false);
      } else if (!on && wakeLock) {
        const lock = wakeLock;
        wakeLock = null;
        await lock.release();
      }
    } catch { wakeLock = null; }
  }

  /* ---------- 画面 ---------- */
  const choices = (key, label, options) => `
    <div class="lset"><span id="la-${key}">${label}</span><div class="lpick" role="group" aria-labelledby="la-${key}">${options.map(([value, text]) =>
      `<button type="button" data-set="${key}" data-v="${value}" aria-pressed="${String(prefs[key]) === String(value)}">${text}</button>`).join('')}</div></div>`;

  function render() {
    document.body.classList.add('inquiz');
    window.scrollTo(0, 0);
    el.innerHTML = `
      <div class="vlisten">
        <div class="lhead"><button class="vexit" id="laExit" type="button" aria-label="戻る">←</button><h1>聞き流し</h1><span class="cnt" id="laCount"></span></div>
        <p class="hint" id="laScope"></p>
        <div class="ly" id="laLines"><div class="lytime" aria-hidden="true"><i id="laTime"></i></div></div>
        <p class="vex lyex" id="laEx" lang="en" hidden></p>
        <p class="hint play-status" id="laNow" role="status"></p>
        <div class="lbtns">
          <button class="btn" id="laPrev" type="button" aria-label="前の単語">${PREV}前へ</button>
          <button class="btn primary" id="laPlay" type="button"></button>
          <button class="btn" id="laNext" type="button" aria-label="次の単語">次へ${NEXT}</button>
        </div>
        <div class="lbtns lmarks">
          <button class="btn" id="laHide" type="button"></button>
          <button class="btn ng" type="button" data-mark="unsure">チェック</button>
          <button class="btn ok" type="button" data-mark="know">覚えた</button>
        </div>
        <details class="lsettings">
          <summary class="btn">聞き流し設定</summary>
          ${choices('gap', '英語と日本語の間', GAPS.map(g => [g, `${g}秒`]))}
          ${choices('speed', '読み上げ速度', LISTEN_SPEEDS.map(s => [s, `${s}倍`]))}
          ${choices('order', '順番', [['seq', '順番'], ['shuffle', 'ランダム']])}
          ${choices('target', '対象', TARGETS)}
          <label class="word-range">範囲<select id="laRange">${rangeOpts()}</select></label>
          <label class="word-range">優先度<select id="laPriority">${priorityOptions(prefs.priority)}</select></label>
          <label class="chk"><input type="checkbox" role="switch" id="laExample" ${prefs.example ? 'checked' : ''}> 例文も読む（英語のみ）</label>
          <p class="hint">端末によっては、画面を消したりほかのアプリに切り替えたりすると止まります。</p>
        </details>
        <h2 class="sec" id="laListTitle"></h2>
        <ul class="rows lrows" id="laRows"></ul>
        <div class="lpages" id="laPages"></div>
      </div>`;

    $('#laExit').onclick = leave;
    $('#laPlay').onclick = () => (playing ? pause() : play());
    $('#laPrev').onclick = () => jump(index - 1);
    $('#laNext').onclick = () => jump(index + 1);
    $('#laHide').onclick = () => { hideMeaning = !hideMeaning; sync(0); };
    el.querySelectorAll('[data-mark]').forEach(b => { b.onclick = () => mark(b.dataset.mark === 'know'); });
    // 前後の単語や一覧の単語を押すと、そこから流す
    $('#laLines').onclick = e => { const line = e.target.closest('.ln'); if (line) jump(Number(line.dataset.i), true); };
    $('#laRows').onclick = e => {
      const row = e.target.closest('[data-i]');
      if (!row) return;
      browsing = false;
      jump(Number(row.dataset.i), true);
      window.scrollTo(0, 0);
    };
    el.querySelectorAll('[data-set]').forEach(b => {
      b.onclick = () => {
        const key = b.dataset.set;
        const value = ['gap', 'speed'].includes(key) ? Number(b.dataset.v) : b.dataset.v;
        if (prefs[key] === value) return;
        savePrefs({ [key]: value });
        b.parentElement.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
        if (['order', 'target'].includes(key)) rebuild();
      };
    });
    const change = (id, key, parse, again) => {
      $('#' + id).onchange = e => { savePrefs({ [key]: parse(e.target) }); if (again) rebuild(); else sync(0); };
    };
    change('laPriority', 'priority', t => Number(t.value), true);
    change('laRange', 'range', t => Number(t.value), true);
    change('laExample', 'example', t => t.checked, false);
    rebuild();
  }

  function rebuild() {
    const wasPlaying = playing;
    halt();
    list = pick();
    const at = prefs.order === 'seq' ? prefs.at[spotKey()] : null;
    let place = list.findIndex(w => w.id === at);
    // 前回の単語が「覚えた」などで対象から外れていたら、その次の単語から続ける。
    if (at && place < 0) {
      const rest = new Set(words.slice(words.findIndex(w => w.id === at) + 1));
      if (rest.size < words.length) place = list.findIndex(w => rest.has(w));
    }
    index = Math.max(0, place);
    status = '';
    told = true;
    browsing = false;
    for (const line of lines.values()) line.remove();
    lines = new Map();
    const where = [
      prefs.range === -1 ? 'すべての単語' : rangeLabel(words.length, prefs.range),
      prefs.priority ? priorityLabel({ priority: prefs.priority }) : '',
      prefs.target === 'all' ? '' : TARGETS.find(([k]) => k === prefs.target)[1],
    ].filter(Boolean).join('・');
    $('#laScope').textContent = `${where}・${list.length.toLocaleString('ja-JP')}語。英語→日本語を${prefs.order === 'shuffle' ? 'ランダム' : '順'}に流します。`;
    $('#laListTitle').textContent = `この範囲の単語（${list.length.toLocaleString('ja-JP')}語）`;
    page = Math.floor(index / PAGE);
    drawRows();
    sync(0);
    if (wasPlaying && list.length) play();
    else keepAwake(false);
  }

  const stateTag = w => (known[w.id] ? '<span class="tag lok">覚えた</span>'
    : checkedTest(known)(w.id) ? '<span class="tag lng">チェック</span>' : '<span class="tag">未学習</span>');

  function drawRows() {
    const from = page * PAGE, pages = Math.ceil(list.length / PAGE);
    $('#laRows').innerHTML = list.slice(from, from + PAGE).map((w, k) => `
      <li><button type="button" data-i="${from + k}"><span class="lw" lang="en">${esc(w.word)}</span><span class="lm">${esc(w.meaning)}</span><span class="ls">${stateTag(w)}</span></button></li>`).join('');
    $('#laRows').hidden = !list.length;
    const nav = $('#laPages');
    nav.hidden = pages < 2;
    nav.innerHTML = `<button class="btn sm" type="button" data-page="-1" ${page ? '' : 'disabled'}>前の${PAGE}語</button>
      <span class="hint">${(from + 1).toLocaleString('ja-JP')}〜${Math.min(list.length, from + PAGE).toLocaleString('ja-JP')}語目</span>
      <button class="btn sm" type="button" data-page="1" ${page < pages - 1 ? '' : 'disabled'}>次の${PAGE}語</button>`;
    nav.querySelectorAll('[data-page]').forEach(b => {
      b.onclick = () => {
        page += Number(b.dataset.page);
        browsing = page !== Math.floor(index / PAGE);
        drawRows();
        markRow();
        $('#laListTitle').scrollIntoView({ block: 'start' });
      };
    });
  }
  function markRow() {
    const now = Math.floor(index / PAGE);
    if (now === page) browsing = false;
    else if (!browsing) { page = now; drawRows(); }
    const old = $('#laRows .playing');
    old?.classList.remove('playing');
    old?.removeAttribute('aria-current');
    const row = $(`#laRows [data-i="${index}"]`);
    row?.classList.add('playing');
    row?.setAttribute('aria-current', 'true');
  }

  /* ---------- 歌詞のように送る行 ---------- */
  const spot = d => (d
    ? { transform: `translateY(${Math.sign(d) * (LINE_GAP + (Math.abs(d) - 1) * LINE_STEP)}px) scale(.6)`, opacity: Math.abs(d) > 2 ? 0 : 0.8 - Math.abs(d) * 0.2 }
    : { transform: 'none', opacity: 1 });
  function makeLine(j) {
    const w = list[j], line = document.createElement('button');
    line.type = 'button';
    line.className = `ln${w.word.length > 30 ? ' xlong' : w.word.length > 14 ? ' long' : ''}`;
    line.dataset.i = j;
    line.innerHTML = `<b lang="en">${esc(w.word)}</b><span class="st"></span><span class="ja"></span>`;
    return line;
  }
  // 今の番号に画面を合わせる。t は行を送る時間
  function sync(t = 360) {
    const box = $('#laLines');
    if (!box) return;
    const has = !!list.length;
    for (let j = Math.max(0, index - NEAR); j <= Math.min(list.length - 1, index + NEAR); j++) {
      if (lines.has(j)) continue;
      const line = makeLine(j);
      box.append(line);
      lines.set(j, line);
      put(line, { ...spot(j - index), opacity: 0 });
    }
    for (const [j, line] of lines) {
      const d = j - index, far = Math.abs(d) > 2;
      if (Math.abs(d) > NEAR) { lines.delete(j); line.remove(); continue; }
      line.classList.toggle('now', !d);
      line.disabled = far;
      line.querySelector('.st').innerHTML = d ? '' : stateTag(list[j]);
      if (d) line.querySelector('.ja').textContent = '';
      move(line, spot(d), t);
    }
    $('#laCount').textContent = has ? `${(index + 1).toLocaleString('ja-JP')} / ${list.length.toLocaleString('ja-JP')}` : '0 / 0';
    $('#laNow').textContent = has ? status : '条件に合う単語がありません。聞き流し設定を変えてください。';
    $('#laPlay').innerHTML = playing ? `${PAUSE}一時停止` : `${PLAY}再生`;
    $('#laPlay').disabled = !has;
    $('#laPrev').disabled = !has || index === 0;
    $('#laNext').disabled = !has || index >= list.length - 1;
    $('#laHide').textContent = `意味を${hideMeaning ? '表示' : '隠す'}`;
    $('#laHide').disabled = !has;
    el.querySelectorAll('[data-mark]').forEach(b => { b.disabled = !has; });
    const ex = $('#laEx');
    ex.hidden = !prefs.example || !has;
    ex.textContent = has ? list[index].example ?? '' : '';
    markRow();
    tell();
  }
  function tell() {
    const line = lines.get(index);
    if (!line) return;
    const ja = line.querySelector('.ja');
    ja.textContent = hideMeaning ? '（意味を隠しています）' : list[index].meaning;
    move(ja, { opacity: hideMeaning || told ? 1 : 0 }, 160);
  }
  // 時間の線を from% から to% まで sec 秒でのばす
  function timeLine(from, to = from, sec = 0) {
    const bar = $('#laTime');
    if (!bar) return;
    put(bar, { width: `${from}%` });
    if (sec) bar.style.transition = `width ${sec}s linear`;
    bar.style.width = `${to}%`;
  }

  function mark(know) {
    const w = list[index];
    if (!w) return;
    if (!setKnownWord(w.id, know)) return alert('保存できませんでした。もう一度お試しください。');
    known = getKnownWords();
    const tag = lines.get(index)?.querySelector('.st');
    if (tag) {
      tag.innerHTML = stateTag(w);
      if (!still()) tag.animate?.([{ transform: 'scale(1)' }, { transform: 'scale(1.15)' }, { transform: 'scale(1)' }], { duration: 220, easing: 'ease-out' });
    }
    const row = $(`#laRows [data-i="${index}"] .ls`);
    if (row) row.innerHTML = stateTag(w);
  }

  /* ---------- 再生 ---------- */
  const speed = () => Math.min(2, Math.max(0.5, Math.round(getSettings().rate * prefs.speed * 100) / 100));

  async function play() {
    if (!list.length || !speechSupported) return;
    unlockAudio();
    unlockSpeech();
    playing = true;
    const token = ++session;
    keepAwake(true);
    told = false;
    status = '';
    timeLine(0);
    sync();
    await loadVocabAudio();
    while (playing && token === session && index < list.length) {
      const w = list[index];
      const fixed = vocabAudio[w.id];
      const example = prefs.example && !!w.example;
      const gap = prefs.gap;
      const segments = [
        { text: w.word, gap: gap * 1000 },
        { text: forJapanese(w.meaning), lang: 'ja-JP', gap: example ? 600 : 1200 },
      ];
      if (example) segments.push({ text: w.example, gap: 1200, optional: true });
      ['en', 'ja', 'ex'].forEach((k, i) => { if (segments[i] && fixed?.[k]) segments[i].audio = { src: fixed[k] }; });
      const next = vocabAudio[list[index + 1]?.id];
      // 線の長さの目安。収録音声の長さがわからないときは、文字の数から見積もる
      const seconds = async i => {
        const s = segments[i];
        return (await clipSeconds(s.audio?.src) ?? Math.max(0.8, s.text.length / (i === 1 ? 7 : 13))) / speed();
      };
      const onStart = async k => {
        if (token !== session) return;
        if (k === 1) { told = true; tell(); }
        // 線は1語ぶんを止めずに1本で伸ばす。区切りごとに、残りの時間に合わせ直すだけ
        const rest = await Promise.all(segments.map((s, i) => (i < k ? 0 : seconds(i).then(sec => sec + s.gap / 1000))));
        if (token !== session) return;
        const bar = $('#laTime');
        const at = k && bar?.parentElement.clientWidth ? bar.offsetWidth / bar.parentElement.clientWidth * 100 : 0;
        timeLine(at, 100, rest.reduce((a, b) => a + b, 0));
        if (k === 1) { clipSeconds(next?.en); clipSeconds(next?.ja); }
      };
      const result = await playSegments(segments, {
        rate: speed,
        onStart,
        alive: () => el.classList.contains('active') && !!$('.vlisten'),
      });
      if (token !== session) return;
      if (result === null) { pause(); return; }
      const end = result && index >= list.length - 1;
      if (result === false || end) {
        playing = false;
        session++;
        keepAwake(false);
        told = true;
        timeLine(0);
        status = end ? '最後まで再生しました。' : '音声を再生できませんでした。もう一度「再生」を押してください。';
        if (end) {
          if (prefs.order === 'shuffle') { list = shuffled(list, w.id); redeal(); }
          index = 0;
          savePlace();
        }
        sync();
        return;
      }
      index++;
      savePlace();
      told = false;
      timeLine(0);
      sync();
    }
  }
  // ランダムをもう一周するとき、並べ直した順番で画面を作り直す
  function redeal() {
    for (const line of lines.values()) line.remove();
    lines = new Map();
    page = 0;
    drawRows();
  }
  function halt() {
    session++;
    if (playing) stopSpeech();
    playing = false;
    timeLine(0);
  }
  function pause() {
    halt();
    keepAwake(false);
    told = true;
    sync();
  }
  // 再生中なら移った先から続け、停止中なら意味まで見せる。start なら止まっていても流し始める
  function jump(to, start = false) {
    if (to < 0 || to >= list.length) return;
    const on = playing || start;
    halt();
    index = to;
    savePlace();
    status = '';
    if (on) play();
    else { told = true; sync(); }
  }

  function leave() {
    dispose();
    document.body.classList.remove('inquiz');
    onBack();
    window.scrollTo(0, 0);
  }

  // ほかのアプリに移ると画面を消さない指定が外れるので、戻ったときにつけ直す。
  const onVisible = () => { if (!document.hidden && playing) keepAwake(true); };
  document.addEventListener('visibilitychange', onVisible);

  function dispose() {
    viewObserver.disconnect();
    document.removeEventListener('visibilitychange', onVisible);
    if (playing) { session++; playing = false; stopSpeech(); }
    keepAwake(false);
  }

  // タブ切替で非表示になったら止める。同じタブで中身が差し替わったら後片付けする。
  const viewObserver = new MutationObserver(() => {
    if (!$('.vlisten')) dispose();
    else if (!el.classList.contains('active') && playing) pause();
  });
  viewObserver.observe(el, { attributes: true, attributeFilter: ['class'], childList: true });

  render();
}
