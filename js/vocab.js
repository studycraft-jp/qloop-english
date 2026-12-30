import { load, applyCard, getSettings, setSettings, getKnownWords, getVocabSeen, checkedTest, getMyWords } from './storage.js';
import { dateStr } from './srs.js';
import { stopSpeech, speechSupported, playSegments, unlockAudio, ICON } from './speech.js';
import { streak } from './stats.js';
import { finishHtml } from './finish.js';
import { renderHomePlan } from './plan.js';
import { renderVocabList, rangeOptions, inRange, priorityLabel, rangeLabel, BLOCK, priorityOptions } from './vocablist.js';
import { renderVocabListen } from './vocabaudio.js';
import { vocabClips } from './vocabclips.js';
import { formLink } from './forms.js';
import { staggerOnce } from './intro.js';
import { refocusSelect, still, put, move, swipe } from './motion.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let vocabAudio = {};
vocabClips().then(m => { vocabAudio = m; });

const icon = path => `<svg class="word-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
const check = icon('M5 12l4 4L19 6');
const chevron = icon('M9 5l7 7-7 7');
const undoIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 7 4 12l5 5M4 12h10a6 6 0 0 1 6 6"/></svg>';
const DOUBLE_TAP_MS = 250; // カードが替わった直後の二度押しで、次の語まで振り分けない

function wordRow(id, label, subtext, symbol, tone) {
  return `<button class="word-row" id="${id}"><span class="row-icon-box tone-${tone}" aria-hidden="true">${symbol}</span><b>${label}</b>
    <span>${subtext}</span>${chevron}</button>`;
}

function progressRing(completed, remaining, allKnown = false) {
  if (allKnown) {
    return `<div class="daily-ring" role="img" aria-label="全部覚えた！">
      <svg class="ring-track" viewBox="0 0 140 140" aria-hidden="true">
        <circle cx="70" cy="70" r="64"/>
        <circle class="ring-fill" cx="70" cy="70" r="64"/>
      </svg>
      ${check}<b>全部覚えた！</b><span>お疲れさまです</span>
    </div>`;
  }
  const planned = completed + remaining;
  const fraction = planned ? completed / planned : 0;
  // 両端では破線を使わず、12時位置の描画誤差を避ける。
  const arc = fraction > 0 && fraction < 1
    ? `pathLength="100" stroke-dasharray="100" stroke-dashoffset="${100 * (1 - fraction)}" transform="rotate(-90 70 70)"`
    : '';
  return `<div class="daily-ring" role="img" aria-label="今日の単語 残り${remaining}語、完了${completed}語、予定${planned}語">
    <svg class="ring-track" viewBox="0 0 140 140" aria-hidden="true">
      <circle cx="70" cy="70" r="64"/>
      ${fraction > 0 ? `<circle class="ring-fill" cx="70" cy="70" r="64" ${arc}/>` : ''}
    </svg>
    ${remaining ? `<span>今日の残り</span><strong>${remaining}</strong><span>完了 ${completed} / ${planned}</span>`
      : planned ? `${check}<b>完了</b><span>今日 ${completed} 語達成</span>`
        : '<b>予定なし</b><span>今日の単語</span>'}
  </div>`;
}

// 単語を追加・削除したとき、開いているホームのタイルの語数を直す。
let refreshTiles = null;
window.addEventListener('mywords-changed', () => refreshTiles?.());

export function renderVocab(el, data, part) {
  const words = data.vocab;
  let queue = [], done = 0, total = 0;
  let tally = { unsure: 0, know: 0 };
  let answered = []; // 振り分けた順の記録。「1つ戻す」で後ろから戻す

  function leave() { stopSpeech(); document.body.classList.remove('inquiz'); start(); }

  let extra = false; // 今日の分のあとに続けている回

  function begin(list, isExtra = false) {
    extra = isExtra;
    queue = list.slice();
    done = 0;
    total = queue.length;
    tally = { unsure: 0, know: 0 };
    answered = [];
    showCard();
  }

  // 今の学習設定。範囲と優先度は、今の単語データに合う値だけを使う。
  function studySettings() {
    const { newPerDay, vocabStart, vocabPriority } = getSettings();
    return {
      limit: Number.isInteger(newPerDay) && newPerDay >= 1 && newPerDay <= 100 ? newPerDay : 10,
      range: Number.isInteger(vocabStart) && words[vocabStart] && vocabStart % BLOCK === 0 ? vocabStart : -1,
      priority: [1, 2, 3].includes(vocabPriority) ? vocabPriority : 0,
    };
  }
  const inSettings = ({ range, priority }) => words.filter((w, i) => inRange(i, range) && (!priority || (w.priority ?? 2) === priority));
  // まだ見ていない順、最後に見た日が古い順
  const oldestFirst = (list, vseen) => list.slice().sort((a, b) => {
    const sa = vseen[a.id] ?? '', sb = vseen[b.id] ?? '';
    return sa === sb ? 0 : sa < sb ? -1 : 1;
  });

  // 今日の分が終わったあとに続ける単語。1日の単語数と同じ数を、同じ選び方で出す。
  // 今日見ていない単語がなくなったら、今日チェックに入れた単語をもう一度出す。
  function moreWords() {
    const settings = studySettings(), known = getKnownWords(), vseen = getVocabSeen(), today = dateStr();
    const left = inSettings(settings).filter(w => !known[w.id]);
    const fresh = left.filter(w => vseen[w.id] !== today);
    const list = oldestFirst(fresh.length ? fresh : left, vseen).slice(0, settings.limit);
    return { list, label: !list.length ? '' : fresh.length ? `あと${list.length}語続ける` : `今日のチェックをもう一度（${list.length}語）` };
  }

  function start(expanded = false) {
    answered = [];
    document.body.classList.remove('inquiz');
    if (!words.length) {
      el.innerHTML = `<div class="empty">単語データがありません。data/vocab.json に追加してください。</div>`;
      return;
    }
    const known = getKnownWords();
    const vseen = getVocabSeen();
    const knownCount = words.filter(w => known[w.id]).length;
    const unknownCount = words.length - knownCount;
    const isChecked = checkedTest(known);
    const unsureCount = words.filter(w => isChecked(w.id)).length;
    const knownPct = words.length ? (knownCount / words.length) * 100 : 0;
    const today = dateStr();
    const { range, priority, ...saved } = studySettings();
    let limit = saved.limit;
    const selected = inSettings({ range, priority });
    const unsureSelected = selected.filter(w => !known[w.id]);
    const completed = words.filter(w => vseen[w.id] === today).length;
    const days = streak(load('log', {}), today);
    // タイルの語数は、押したときに開く一覧とそろえる（追加した単語は、絞り込んでいないときだけ一覧に出る）。
    function tileCounts() {
      const mine = getMyWords();
      const text = n => `${n.toLocaleString('ja-JP')} 語`;
      return {
        vList: text(selected.length + (range === -1 && !priority ? mine.length : 0)),
        vKnown: text(knownCount + mine.filter(w => known[w.id]).length),
        vUnsure: text(unsureCount + mine.filter(w => isChecked(w.id)).length),
      };
    }
    refreshTiles = () => {
      for (const [id, text] of Object.entries(tileCounts())) {
        const node = el.querySelector(`#${id} > span:not(.row-icon-box)`);
        if (node) node.textContent = text;
      }
    };
    let q = [];
    let more = null; // 今日の分が終わっているときに、続けて出す単語

    function buildTodayQueue(limitVal) {
      const room = Math.max(0, limitVal - completed);
      if (!room) return [];
      return oldestFirst(unsureSelected.filter(w => vseen[w.id] !== today), vseen).slice(0, room);
    }

    el.innerHTML = `
      <section aria-label="今日の学習" data-day="${today}"><h2 class="sec">今日の学習</h2>
      <div id="vPlan" aria-live="polite"></div>
      <button class="btn primary daily-start" id="vStart">
        <span id="vStartLabel"></span>${icon('M4 12h16m-7-7 7 7-7 7')}</button>
      </section>
      <div id="examPlan"></div>
      <div class="word-heading"><h2>単語帳</h2><span>覚えた ${knownCount.toLocaleString('ja-JP')} / ${words.length.toLocaleString('ja-JP')} 語</span></div>
      <div class="vocab-progress" role="progressbar" aria-label="覚えた単語の進捗" aria-valuemin="0" aria-valuemax="${words.length}" aria-valuenow="${knownCount}">
        <span style="width:${knownPct}%"></span>
      </div>
      <div class="list-card word-tiles">
        ${wordRow('vList', '単語一覧', tileCounts().vList, icon('M4 5h16v14H4zM8 9h8M8 13h5'), 'navy')}
        ${wordRow('vKnown', '覚えた', tileCounts().vKnown, check, 'red')}
        ${wordRow('vUnsure', 'チェック', tileCounts().vUnsure, icon('M6 21V4h11v9H6'), 'yellow')}
        ${speechSupported ? `${wordRow('vListenSeq', '順番に聞き流す', '英語 → 日本語', icon('M4 15v-3a8 8 0 0 1 16 0v3M4 15h3v5H4zM17 15h3v5h-3z'), 'green')}
        ${wordRow('vListenRandom', 'ランダムに聞き流す', '英語 → 日本語', icon('M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5'), 'green')}` : ''}
      </div>
      <p class="hint">覚えた単語は出題から外れます。チェックした単語はまた出てきます。</p>
      <details class="study-settings list-card" ${expanded ? 'open' : ''}>
        <summary><b class="closed-label">学習設定</b><b class="open-label">学習設定を閉じる</b> <span>${rangeLabel(words.length, range)} · ${priority ? priorityLabel({ priority }) : '全優先度'}</span></summary>
        <label class="word-range">出題する単語の範囲<select id="vRange">${rangeOptions(words, range, known, priority)}</select></label>
        <label class="word-range">優先度<select id="vPriority">${priorityOptions(priority)}</select></label>
        <p class="hint">優先度は仕事や出張で使う場面を想定した目安です。チェックした単語から、まだ見ていない順・最後に見た日が古い順に出題します。</p>
        <div class="daily-setting">
          <label for="vLimit">1日の単語数</label>
          <div class="stepper">
            <button type="button" data-step="-1" aria-label="1日の単語数を減らす">${icon('M5 12h14')}</button>
            <input id="vLimit" type="number" inputmode="numeric" min="1" max="100" required value="${limit}" aria-describedby="limitHint">
            <button type="button" data-step="1" aria-label="1日の単語数を増やす">${icon('M5 12h14M12 5v14')}</button>
          </div>
        </div>
        <p class="hint" id="limitHint" role="status"></p>
      </details>`;

    staggerOnce(el.querySelector('.list-card'));
    const input = el.querySelector('#vLimit');
    const hint = el.querySelector('#limitHint');
    const launch = el.querySelector('#vStart');
    const buttons = el.querySelectorAll('[data-step]');
    function refreshPlan() {
      q = buildTodayQueue(limit);
      const allDone = unknownCount === 0;
      const condDone = !allDone && unsureSelected.length === 0;
      const planEl = el.querySelector('#vPlan');
      if (allDone) {
        planEl.innerHTML = `
          ${progressRing(completed, 0, true)}
          <div class="daily-breakdown">全 ${words.length.toLocaleString('ja-JP')} 語を覚えました${days ? `　·　<span>連続 ${days} 日</span>` : ''}</div>
          <div class="all-known-actions"><button type="button" class="btn sm" id="vReturnUnsure">覚えた単語をチェックに戻す</button></div>`;
        planEl.querySelector('#vReturnUnsure').onclick = () => renderVocabList(el, words, start, 'known');
        launch.hidden = true;
        return;
      }
      if (condDone) {
        planEl.innerHTML = `
          ${progressRing(completed, 0, true)}
          <div class="daily-breakdown">この条件の単語は全部覚えました${days ? `　·　<span>連続 ${days} 日</span>` : ''}</div>
          <p class="hint">学習設定で範囲や優先度を変えるか、覚えた単語からチェックに戻せます。</p>
          <div class="all-known-actions"><button type="button" class="btn sm" id="vReturnUnsure">覚えた単語を見る</button></div>`;
        planEl.querySelector('#vReturnUnsure').onclick = () => renderVocabList(el, words, start, 'known', range, priority);
        launch.hidden = true;
        return;
      }
      const reachedLimit = !q.length && unsureSelected.length > 0;
      planEl.innerHTML = `
        ${progressRing(completed, q.length)}
        <div class="daily-breakdown">残り ${unsureSelected.length.toLocaleString('ja-JP')} 語${days ? `　·　<span>連続 ${days} 日</span>` : ''}</div>
        ${reachedLimit ? '<p class="hint plan-done">今日の分は終わりました。続きは好きなだけ学習できます。</p>' : ''}`;
      more = reachedLimit ? moreWords() : null;
      launch.hidden = false;
      el.querySelector('#vStartLabel').textContent = more ? more.label : completed ? '今日の学習を続ける' : '今日の学習を始める';
    }
    function syncButtons() {
      const value = input.validity.valid ? input.valueAsNumber : limit;
      buttons.forEach(b => { b.disabled = Number(b.dataset.step) > 0 ? value >= 100 : value <= 1; });
    }
    function saveSetting(key, value) {
      setSettings({ [key]: value });
      if (getSettings()[key] === value) return true;
      alert('設定を保存できませんでした。');
      return false;
    }
    function applyLimit(value) {
      if (value !== limit && saveSetting('newPerDay', value)) {
        limit = value;
        refreshPlan();
      }
      input.value = limit;
      syncButtons();
    }
    input.oninput = () => {
      hint.textContent = input.validity.valid ? '' : '1〜100の整数を入力してください。';
      syncButtons();
    };
    // 入力確定時もボタンを作り直さず、続くタップを受け取る。
    input.onblur = input.onchange = () => {
      if (!input.validity.valid) hint.textContent = `1〜100の整数で指定してください。${limit}語に戻しました。`;
      applyLimit(input.validity.valid ? input.valueAsNumber : limit);
    };
    input.onkeydown = e => { if (e.key === 'Enter') input.blur(); };
    buttons.forEach(button => {
      button.onclick = () => {
        hint.textContent = '';
        const value = input.validity.valid ? input.valueAsNumber : limit;
        const next = value + Number(button.dataset.step) * 5;
        applyLimit(Math.max(1, Math.min(100, next)));
      };
    });
    syncButtons();
    refreshPlan();
    renderHomePlan(el.querySelector('#examPlan'), () => start(expanded));
    for (const [id, key] of [['vPriority', 'vocabPriority'], ['vRange', 'vocabStart']]) {
      el.querySelector('#' + id).onchange = event => {
        saveSetting(key, Number(event.target.value));
        start(true);
        refocusSelect(el.querySelector('#' + id));
      };
    }
    el.querySelector('#vUnsure').onclick = () => renderVocabList(el, words, start, 'unsure');
    el.querySelector('#vList').onclick = () => renderVocabList(el, words, start, 'all', range, priority);
    el.querySelector('#vKnown').onclick = () => renderVocabList(el, words, start, 'known');
    el.querySelector('#vListenSeq')?.addEventListener('click', () => {
      const open = !!el.querySelector('.study-settings')?.open;
      renderVocabListen(el, words, () => start(open), 'seq');
    });
    el.querySelector('#vListenRandom')?.addEventListener('click', () => {
      const open = !!el.querySelector('.study-settings')?.open;
      renderVocabListen(el, words, () => start(open), 'shuffle');
    });
    launch.addEventListener('click', () => begin(more ? more.list : q, !!more));
  }

  // 学習中の画面。Q Loop Words と同じ並び：進み具合 → カード → 振り分けるボタン → 音声。
  // 画面は1回だけ作り、カードだけを差し替える。from は、戻したカードが返ってくる元のボタン。
  function showCard(from = null) {
    if (!queue.length) return finish();
    document.body.classList.add('inquiz');
    window.scrollTo(0, 0);
    el.innerHTML = `
      <div class="vstudy">
        <div class="vtop">
          <button class="vexit" id="vExit" type="button" aria-label="終了">×</button>
          <div class="vbar"><i></i></div>
          <span class="cnt" id="vCount"></span>
        </div>
        <div class="vways" aria-hidden="true"${getSettings().flick === false ? ' style="visibility:hidden"' : ''}><span>← チェック</span><span>覚えた →</span></div>
        <div class="vdeckwrap"><div class="vdeck" id="vDeck"></div>${speechSupported ? '<button class="vear" id="vSpeak" type="button" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4zM17 8a6 6 0 0 1 0 8"/></svg></button>' : ''}</div>
        <div class="vtrays">
          <button class="vtray ng" type="button" data-r="unsure"><b>0</b><i class="vedges"></i><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 21V4h12l-3 4 3 4H6"/></svg><span>チェック</span></button>
          <button class="vundo" id="vUndo" type="button">${undoIcon}1つ戻す</button>
          <button class="vtray ok" type="button" data-r="know"><b>0</b><i class="vedges"></i><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 13l5 5L20 6"/></svg><span>覚えた</span></button>
        </div>
        ${speechSupported ? `<div class="vsounds">
          <button class="btn" id="vSpeakEx" type="button" aria-pressed="false" hidden></button>
        </div>` : ''}
        <p class="hint play-status" id="vAudioStatus" role="status"></p>
        <div class="feedback-inline" id="vCardFeedback" hidden></div>
        <p class="sr-only" id="vNote" role="status"></p>
      </div>`;
    const $ = q => el.querySelector(q);
    const deck = $('#vDeck');
    const undoBtn = $('#vUndo');
    const tray = r => $(`.vtray[data-r="${r}"]`);
    $('#vCardFeedback').append(formLink('feedback'));

    let w = null, card = null, flipped = false, finished = false, dealtAt = 0;
    // 別の画面に移ったあとは、残りの動きを続けない。
    const later = (t, fn) => setTimeout(() => { if (deck.isConnected) fn(); }, still() ? 0 : t);
    const say = text => { $('#vNote').textContent = text; };

    /* ---------- 音声 ---------- */
    const audioStatus = $('#vAudioStatus');
    const speakBtn = $('#vSpeak');
    const speakExBtn = $('#vSpeakEx');
    const labels = new Map([[speakBtn, getSettings().autoSpeak ? 'もう一度聞く' : '発音を聞く'], [speakExBtn, '例文を聞く']]);
    let audioGen = 0;
    let activeBtn = null;
    function idle(btn, html = `${ICON.spk}${labels.get(btn)}`) {
      if (!btn) return;
      // カード内の丸ボタンは絵だけなので、名前は読み上げ用に持たせる
      if (btn === speakBtn) btn.setAttribute('aria-label', labels.get(btn));
      else btn.innerHTML = html;
      btn.setAttribute('aria-pressed', 'false');
    }
    function quiet() {
      audioGen++;
      stopSpeech();
      activeBtn = null;
      idle(speakBtn);
      idle(speakExBtn);
      audioStatus.textContent = '';
      audioStatus.classList.remove('audio-error');
    }
    const segment = (text, clip) => (clip ? { text, gap: 0, audio: clip } : { text, gap: 0 });
    async function playVocab(text, btn, clip = null) {
      if (!text) return;
      const again = activeBtn === btn;
      quiet();
      if (again) return;
      const gen = audioGen;
      activeBtn = btn;
      if (btn === speakBtn) btn.setAttribute('aria-label', '停止');
      else btn.innerHTML = `${ICON.stop}停止`;
      btn.setAttribute('aria-pressed', 'true');
      unlockAudio();
      const ok = await playSegments([segment(text, clip)], { alive: () => gen === audioGen && el.isConnected }).catch(() => false);
      if (gen !== audioGen || !btn.isConnected) return;
      activeBtn = null;
      if (ok === false) {
        audioStatus.textContent = '音声を再生できませんでした。端末の音声設定を確認して再試行してください。';
        audioStatus.classList.add('audio-error');
        idle(btn, '再試行');
      } else idle(btn);
    }

    /* ---------- 画面の数字 ---------- */
    function sync(hit = null) {
      for (const [r, label] of [['unsure', 'チェック'], ['know', '覚えた']]) {
        const box = tray(r), count = box.querySelector('b');
        count.textContent = tally[r];
        box.querySelector('.vedges').innerHTML = '<i></i>'.repeat(Math.min(tally[r], 8));
        box.setAttribute('aria-label', `${label}に入れる（今${tally[r]}語）`);
        if (r === hit && !still()) count.animate?.([{ transform: 'scale(1)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }], { duration: 220, easing: 'ease-out' });
      }
      undoBtn.disabled = finished || !answered.length;
    }
    function progress(animate = true) {
      (animate ? move : put)($('.vbar i'), { width: `${done / total * 100}%` }, 260);
      $('#vCount').textContent = `${Math.min(done + 1, total)} / ${total}`;
    }

    /* ---------- カード ---------- */
    // 長い語が途中で切れないよう、幅に収まる大きさまで下げる。
    function fitWord() {
      const word = card.querySelector('.vword');
      const ratio = word.clientWidth / word.scrollWidth;
      if (ratio < 1) word.style.fontSize = `${Math.floor(parseFloat(getComputedStyle(word).fontSize) * ratio)}px`;
      word.style.overflowWrap = 'anywhere';
    }
    function deal() {
      w = queue[0];
      flipped = false;
      dealtAt = Date.now();
      card = document.createElement('div');
      card.className = 'vfc';
      // 答えも最初から場所を取って隠しておく。タップしても英単語とボタンが動かないようにするため。
      card.innerHTML = `<div class="vface closed" tabindex="-1">
        <div class="qmeta"><span class="tag">${priorityLabel(w)}</span>${(w.tags ?? []).map(t => `<span class="tag subj">${esc(t)}</span>`).join('')}</div>
        <div class="vword" lang="en">${esc(w.word)}</div>
        <div class="vans">
          <p class="vmean"><span class="tag">${esc(w.pos)}</span>${esc(w.meaning)}</p>
          <div class="vmore">
            <p class="vex" lang="en">${esc(w.example)}</p>
            <p class="vex-ja">${esc(w.example_ja)}</p>
          </div>
          <button class="vtap" type="button">タップで意味を見る</button>
        </div>
      </div>`;
      card.querySelector('.vtap').onclick = flip;
      $('#vCardFeedback').hidden = true;
      // 例文のボタンは場所を変えないよう最初から並べ、意味を出すまでは押せない。
      if (speakExBtn) { speakExBtn.hidden = !w.example; speakExBtn.disabled = true; }
      quiet();
    }
    // カードが画面に入ってから行う
    function dealt() {
      fitWord();
      if (!speechSupported || !getSettings().autoSpeak) return;
      const gen = audioGen;
      playSegments([segment(w.word, vocabAudio[w.id]?.en)], { alive: () => gen === audioGen && el.isConnected }).catch(() => {});
    }
    function flip() {
      if (flipped || finished) return;
      flipped = true;
      const front = card.firstElementChild;
      const focused = front.contains(document.activeElement);
      front.querySelector('.vtap').remove();
      front.classList.remove('closed');
      if (focused) front.focus({ preventScroll: true });
      $('#vCardFeedback').hidden = false;
      if (speakExBtn) speakExBtn.disabled = false;
    }
    // カードから見た、入れ先のボタンの位置
    function toTray(node, r) {
      const a = deck.getBoundingClientRect(), b = tray(r).getBoundingClientRect();
      return `translate(${b.left + b.width / 2 - a.left - a.width / 2}px,${b.top + b.height / 2 - a.top - node.offsetHeight / 2}px) scale(.2)`;
    }
    function lift(node) {
      node.style.height = `${node.offsetHeight}px`;
      node.classList.add('fly');
      node.inert = true;
    }

    /* ---------- 振り分ける・戻す ---------- */
    function rest(node) {
      node.classList.remove('tok', 'tng');
      move(node, { transform: 'none' }, 240);
    }
    function rate(r) {
      if (finished) return;
      if (Date.now() - dealtAt < DOUBLE_TAP_MS) return rest(card);
      const revert = applyCard(w.id, dateStr(), r);
      if (!revert) {
        rest(card);
        return alert('保存できませんでした。もう一度お試しください。');
      }
      const out = card, label = `${w.word} を${r === 'know' ? '覚えた' : 'チェック'}に入れました。`;
      answered.push({ queue: queue.slice(), done, tally, revert, r });
      tally = { ...tally, [r]: tally[r] + 1 };
      queue.shift();
      done++;
      finished = !queue.length;
      out.classList.remove('tok', 'tng');
      out.classList.add(r === 'know' ? 'tok' : 'tng');
      const height = out.offsetHeight;
      lift(out);
      if (finished) {
        quiet();
        deck.style.minHeight = `${height}px`;
      } else {
        deal();
        deck.prepend(card);
        dealt();
        put(card, { opacity: 0, transform: 'scale(.94)' });
        move(card, { opacity: 1, transform: 'none' }, 200);
      }
      progress();
      undoBtn.disabled = true;
      say(finished ? label : `${label}次は ${w.word}`);
      move(out, { transform: toTray(out, r) }, 300);
      later(220, () => { move(out, { opacity: 0 }, 80); sync(r); });
      later(310, () => { out.remove(); if (finished) finish(); });
    }
    function takeBack() {
      if (finished) return;
      const r = undo();
      if (!r) return;
      deck.querySelectorAll('.fly').forEach(node => node.remove());
      const old = card;
      deal();
      deck.append(card);
      dealt();
      lift(old);
      flyBack(r);
      later(300, () => old.remove());
      progress();
      const focused = document.activeElement === undoBtn;
      sync();
      if (focused && undoBtn.disabled) card.firstElementChild.focus({ preventScroll: true });
      say(`戻しました。${w.word} を選び直せます。`);
    }
    function flyBack(r) {
      const node = card;
      put(node, { transform: toTray(node, r) });
      node.classList.add('back');
      move(node, { transform: 'none' }, 300);
      later(300, () => node.classList.remove('back'));
    }

    $('#vExit').onclick = leave;
    undoBtn.onclick = takeBack;
    el.querySelectorAll('.vtray').forEach(b => { b.onclick = () => rate(b.dataset.r); });
    speakBtn?.addEventListener('click', () => playVocab(w.word, speakBtn, vocabAudio[w.id]?.en));
    speakExBtn?.addEventListener('click', () => playVocab(w.example, speakExBtn, vocabAudio[w.id]?.ex));
    swipe(deck, {
      pick: () => (finished ? null : card),
      off: () => getSettings().flick === false,
      drag: (node, dx) => {
        if (node !== card) return;
        put(node, { transform: `translate(${dx}px,${Math.abs(dx) * .15}px) rotate(${dx / 30}deg)`, opacity: 1 });
        node.classList.toggle('tok', dx > 60);
        node.classList.toggle('tng', dx < -60);
      },
      end: (node, dir) => {
        if (node !== card) return;
        if (dir) rate(dir > 0 ? 'know' : 'unsure');
        else rest(node);
      },
      tap: flip,
    });

    deal();
    deck.append(card);
    dealt();
    progress(false);
    sync();
    if (from) {
      flyBack(from);
      say(`戻しました。${w.word} を選び直せます。`);
    }
  }

  // 直前の1語を元に戻し、入っていた側（know / unsure）を返す。戻せないときは null。
  function undo() {
    const last = answered.at(-1);
    if (!last) return null;
    if (!last.revert()) {
      alert('記録が変更されたか、保存できないため、元に戻せません。');
      return null;
    }
    answered.pop();
    ({ queue, done, tally } = last);
    return last.r;
  }

  function finish() {
    const today = dateStr(), vseen = getVocabSeen(), log = load('log', {});
    const more = moreWords();
    const count = words.filter(w => vseen[w.id] === today).length;
    el.innerHTML = finishHtml({
      count,
      extra,
      total,
      tally,
      days: streak(log, today),
      more: more.label,
      canUndo: answered.length > 0,
      undoIcon,
    });
    window.scrollTo(0, 0);
    el.querySelector('#vDoneFeedback').append(formLink('feedback'));
    el.querySelector('#vUndo').onclick = () => { const r = undo(); if (r) showCard(r); };
    el.querySelector('#vDone').onclick = leave;
    el.querySelector('#vMore')?.addEventListener('click', () => begin(moreWords().list, true));
  }

  if (part !== null && el.dataset.resumeList) {
    const args = JSON.parse(el.dataset.resumeList);
    delete el.dataset.resumeList;
    renderVocabList(el, words, start, ...args, true);
  } else start();
}
