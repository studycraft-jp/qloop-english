import { load, applyCard, getSettings, setSettings, getKnownWords, getVocabSeen } from './storage.js';
import { dateStr } from './srs.js';
import { stopSpeech, speechSupported, playSegments, unlockAudio } from './speech.js';
import { streak } from './stats.js';
import { renderHomePlan } from './plan.js';
import { renderVocabList, rangeOptions, inRange, priorityLabel, rangeLabel, BLOCK, priorityOptions } from './vocablist.js';
import { renderVocabListen } from './vocabaudio.js';
import { formLink } from './forms.js';
import { staggerOnce } from './intro.js';
import { refocusSelect } from './motion.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let vocabAudio = {};
fetch('data/vocab-audio.json', { cache: 'no-cache' })
  .then(r => (r.ok ? r.json() : {}))
  .then(m => { if (m && typeof m === 'object') vocabAudio = m; })
  .catch(() => {});

const icon = path => `<svg class="word-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
const check = icon('M5 12l4 4L19 6');
const chevron = icon('M9 5l7 7-7 7');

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

export function renderVocab(el, data, part) {
  const words = data.vocab;
  let previous;
  let queue = [], done = 0, total = 0;
  let tally = { unsure: 0, know: 0 };
  let lastNote = '';

  function leave() { stopSpeech(); document.body.classList.remove('inquiz'); start(); }

  function start(expanded = false) {
    previous = null;
    document.body.classList.remove('inquiz');
    if (!words.length) {
      el.innerHTML = `<div class="empty">単語データがありません。data/vocab.json に追加してください。</div>`;
      return;
    }
    const known = getKnownWords();
    const vseen = getVocabSeen();
    const knownCount = words.filter(w => known[w.id]).length;
    const unsureCount = words.length - knownCount;
    const knownPct = words.length ? (knownCount / words.length) * 100 : 0;
    const today = dateStr();
    const { newPerDay, vocabStart, vocabPriority } = getSettings();
    let limit = Number.isInteger(newPerDay) && newPerDay >= 1 && newPerDay <= 100 ? newPerDay : 10;
    const range = Number.isInteger(vocabStart) && words[vocabStart] && vocabStart % BLOCK === 0 ? vocabStart : -1;
    const priority = [1, 2, 3].includes(vocabPriority) ? vocabPriority : 0;
    const selected = words.filter((w, i) => inRange(i, range) && (!priority || (w.priority ?? 2) === priority));
    const unsureSelected = selected.filter(w => !known[w.id]);
    const completed = words.filter(w => vseen[w.id] === today).length;
    const days = streak(load('log', {}), today);
    let q = [];

    function buildTodayQueue(limitVal) {
      const room = Math.max(0, limitVal - completed);
      if (!room) return [];
      const candidates = unsureSelected.filter(w => vseen[w.id] !== today);
      candidates.sort((a, b) => {
        const sa = vseen[a.id] ?? '';
        const sb = vseen[b.id] ?? '';
        if (!sa && !sb) return 0;
        if (!sa) return -1;
        if (!sb) return 1;
        return sa.localeCompare(sb);
      });
      return candidates.slice(0, room);
    }

    el.innerHTML = `
      <section aria-label="今日の学習"><h2 class="sec">今日の学習</h2>
      <div id="vPlan" aria-live="polite"></div>
      <button class="btn primary daily-start" id="vStart">
        ${completed ? '今日の学習を続ける' : '今日の学習を始める'}${icon('M4 12h16m-7-7 7 7-7 7')}</button>
      </section>
      <div id="examPlan"></div>
      <div class="word-heading"><h2>単語帳</h2><span>覚えた ${knownCount.toLocaleString('ja-JP')} / ${words.length.toLocaleString('ja-JP')} 語</span></div>
      <div class="vocab-progress" role="progressbar" aria-label="覚えた単語の進捗" aria-valuemin="0" aria-valuemax="${words.length}" aria-valuenow="${knownCount}">
        <span style="width:${knownPct}%"></span>
      </div>
      <p class="hint">覚えた単語は出題から外れます。チェックした単語はまた出てきます。</p>
      <div class="list-card">
        ${wordRow('vList', '単語一覧', `${selected.length.toLocaleString('ja-JP')} 語`, icon('M4 5h16v14H4zM8 9h8M8 13h5'), 'navy')}
        ${wordRow('vKnown', '覚えた', `${knownCount.toLocaleString('ja-JP')} 語`, check, 'red')}
        ${wordRow('vUnsure', 'チェック', `${unsureCount.toLocaleString('ja-JP')} 語`, icon('M6 21V4h11v9H6'), 'yellow')}
        ${speechSupported ? `${wordRow('vListenSeq', '順番に聞き流す', '英語 → 日本語', icon('M4 15v-3a8 8 0 0 1 16 0v3M4 15h3v5H4zM17 15h3v5h-3z'), 'green')}
        ${wordRow('vListenRandom', 'ランダムに聞き流す', '英語 → 日本語', icon('M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5'), 'green')}` : ''}
      </div>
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
      const allDone = unsureCount === 0;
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
        <div class="daily-breakdown">チェック ${unsureSelected.length.toLocaleString('ja-JP')} 語${days ? `　·　<span>連続 ${days} 日</span>` : ''}</div>
        ${reachedLimit ? '<p class="hint">今日の目標数に達しました。1日の単語数は下の学習設定から増やせます。</p>' : ''}`;
      launch.hidden = !q.length;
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
    launch.addEventListener('click', () => { queue = q.slice(); done = 0; total = q.length; tally = { unsure: 0, know: 0 }; lastNote = ''; showCard(); });
  }

  function showCard() {
    if (!queue.length) return finish();
    const w = queue[0];
    document.body.classList.add('inquiz');
    window.scrollTo(0, 0);
    el.innerHTML = `
      <div class="qbar">
        <button class="btn sm exit-button" id="vExit">終了</button>
        <span class="cnt">完了 ${done}/${total}</span>
        ${undoButton()}
        <div class="prog"><span style="width:${done / total * 100}%"></span></div>
      </div>
      <div class="qcard vcard is-front" id="vCard">
        <span class="swipe-label know" aria-hidden="true">覚えた →</span>
        <span class="swipe-label unsure" aria-hidden="true">← チェック</span>
        <div class="qmeta"><span class="tag">${priorityLabel(w)}</span>${(w.tags ?? []).map(t => `<span class="tag subj">${esc(t)}</span>`).join('')}</div>
        <div class="vword">${esc(w.word)}</div>
        ${speechSupported ? '<button class="btn sm" id="vSpeak" type="button" aria-pressed="false">▶ 発音</button>' : ''}
        <p class="hint vflip-hint" id="vFlipHint">カードをタップして答えを見る</p>
        <div class="vback" id="vBack" hidden>
          <p class="vmean"><span class="tag">${esc(w.pos)}</span>${esc(w.meaning)}</p>
          <p class="vex">${esc(w.example)}</p>
          <p class="vex-ja">${esc(w.example_ja)}</p>
          ${speechSupported && w.example ? '<button class="btn sm" id="vSpeakEx" type="button" aria-pressed="false">▶ 例文</button>' : ''}
          <div class="feedback-inline" id="vCardFeedback"></div>
        </div>
        <p class="hint play-status" id="vAudioStatus" role="status"></p>
      </div>
      <div class="actionbar vbar">
        <p class="in vnote" id="vNote" role="status">${lastNote || '左はチェック、右は覚えた'}</p>
        <div class="in two vtally">
          <span data-tally="unsure">チェック <b>${tally.unsure}</b></span>
          <span data-tally="know">覚えた <b>${tally.know}</b></span>
        </div>
        <div class="in" id="vShowRow"><button class="btn primary wide" id="vShow">答えを見る</button></div>
        <div class="in two" id="vRate" hidden>
          <button class="btn r-unsure" data-r="unsure">チェック</button>
          <button class="btn r-know" data-r="know">覚えた</button>
        </div>
      </div>`;
    el.querySelector('#vCardFeedback').append(formLink('feedback'));
    el.querySelector('#vExit').onclick = leave;
    el.querySelector('#vUndo').onclick = undo;
    const audioStatus = el.querySelector('#vAudioStatus');
    let audioGen = 0;
    let activeBtn = null;
    let activeLabel = '';
    function resetAudioBtn() {
      if (!activeBtn) return;
      activeBtn.textContent = `▶ ${activeLabel}`;
      activeBtn.setAttribute('aria-pressed', 'false');
      activeBtn = null;
      activeLabel = '';
    }
    async function playVocab(text, btn, baseLabel, audioSrc = null) {
      if (!text) return;
      if (activeBtn === btn) {
        audioGen++;
        stopSpeech();
        resetAudioBtn();
        return;
      }
      const gen = ++audioGen;
      stopSpeech();
      resetAudioBtn();
      if (audioStatus) { audioStatus.textContent = ''; audioStatus.classList.remove('audio-error'); }
      if (btn) {
        activeBtn = btn;
        activeLabel = baseLabel;
        btn.textContent = '■ 停止';
        btn.setAttribute('aria-pressed', 'true');
      }
      unlockAudio();
      const seg = { text, gap: 0 };
      if (audioSrc) seg.audio = { src: audioSrc };
      const ok = await playSegments([seg], { alive: () => gen === audioGen && el.isConnected }).catch(() => false);
      if (gen !== audioGen || !el.isConnected) return;
      if (activeBtn === btn) { activeBtn = null; activeLabel = ''; }
      if (ok === false) {
        if (audioStatus) {
          audioStatus.textContent = '音声を再生できませんでした。端末の音声設定を確認して再試行してください。';
          audioStatus.classList.add('audio-error');
        }
        if (btn) {
          btn.textContent = `再試行（${baseLabel}）`;
          btn.setAttribute('aria-pressed', 'false');
        }
      } else if (btn) {
        btn.textContent = `▶ ${baseLabel}`;
        btn.setAttribute('aria-pressed', 'false');
      }
    }
    const speakBtn = el.querySelector('#vSpeak');
    const speakExBtn = el.querySelector('#vSpeakEx');
    const wordAudio = vocabAudio[w.id]?.en ?? null;
    const exAudio = vocabAudio[w.id]?.ex ?? null;
    speakBtn?.addEventListener('click', () => playVocab(w.word, speakBtn, '発音', wordAudio));
    if (speechSupported && getSettings().autoSpeak) {
      const seg = { text: w.word, gap: 0 };
      if (wordAudio) seg.audio = { src: wordAudio };
      playSegments([seg], { alive: () => el.isConnected }).catch(() => {});
    }
    speakExBtn?.addEventListener('click', () => playVocab(w.example, speakExBtn, '例文', exAudio));
    const reveal = () => {
      const back = el.querySelector('#vBack');
      if (!back.hidden) return;
      back.hidden = false;
      el.querySelector('#vCard').classList.remove('is-front');
      el.querySelector('#vFlipHint').hidden = true;
      el.querySelector('#vShowRow').hidden = true;
      el.querySelector('#vRate').hidden = false;
    };
    el.querySelector('#vShow').onclick = reveal;
    el.querySelector('#vCard').onclick = e => {
      if (e.target.closest('button, a')) return;
      reveal();
    };
    el.querySelectorAll('[data-r]').forEach(b => b.onclick = () => answer(b.dataset.r));
    const card = el.querySelector('#vCard');
    let start = null, dx = 0, dragged = false, leaving = false;
    const paint = () => {
      card.dataset.swipe = dx > 40 ? 'know' : dx < -40 ? 'unsure' : '';
      card.style.transform = dx ? `translateX(${dx}px) rotate(${dx / 24}deg)` : '';
    };
    card.addEventListener('pointerdown', e => {
      dragged = false;
      if (leaving || !e.isPrimary || e.target.closest('button, a')) return;
      start = { x: e.clientX, y: e.clientY };
    });
    card.addEventListener('pointermove', e => {
      if (!start) return;
      const x = e.clientX - start.x, y = e.clientY - start.y;
      if (!dragged) {
        if (Math.abs(x) < 10 || Math.abs(x) <= Math.abs(y)) return;
        dragged = true;
        card.style.transition = 'none';
        card.setPointerCapture?.(e.pointerId);
      }
      dx = x;
      paint();
    });
    const endDrag = e => {
      if (!start) return;
      start = null;
      if (!dragged) return;
      card.style.transition = '';
      // 縦スクロールなどで中断されたときは、振り分けずに戻す。
      const rating = e.type === 'pointerup' && Math.abs(dx) > 90 ? (dx > 0 ? 'know' : 'unsure') : null;
      if (!rating) { dx = 0; paint(); return; }
      leaving = true;
      const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (!still) {
        card.style.transform = `translateX(${dx > 0 ? 120 : -120}%) rotate(${dx > 0 ? 12 : -12}deg)`;
        card.style.opacity = '0';
      }
      setTimeout(() => { if (card.isConnected) answer(rating); }, still ? 0 : 180);
    };
    card.addEventListener('pointerup', endDrag);
    card.addEventListener('pointercancel', endDrag);
    // ドラッグの終わりに起きる click では、意味を開かない。
    card.addEventListener('click', e => { if (dragged) e.stopImmediatePropagation(); }, true);
  }

  function undoButton() {
    return `<button class="btn sm" id="vUndo" ${previous ? '' : 'disabled'}>1つ戻す</button>`;
  }

  function undo() {
    if (!previous) return;
    if (!previous.revert()) {
      alert('記録が変更されたか、保存できないため、元に戻せません。');
      return;
    }
    stopSpeech();
    queue = previous.queue;
    done = previous.done;
    tally = previous.tally;
    previous = null;
    lastNote = '戻しました。選び直せます。';
    showCard();
  }

  function answer(r) {
    stopSpeech();
    const w = queue[0];
    const date = dateStr();
    const revert = applyCard(w.id, date, r);
    if (!revert) return alert('保存できませんでした。もう一度お試しください。');
    previous = { queue: queue.slice(), done, revert, tally };
    tally = { ...tally, [r]: tally[r] + 1 };
    lastNote = `<b>${esc(w.word)}</b> → ${r === 'know' ? '覚えた' : 'チェック'}に入れました`;
    // カードを払ったときはカード自体が動くので、語だけを飛ばすのはボタンで選んだときに限る。
    const word = el.querySelector('#vCard')?.dataset.swipe ? null : el.querySelector('.vword');
    const from = word?.getBoundingClientRect();
    queue.shift();
    done++;
    showCard();
    dropInto(r, w.word, from);
  }

  // 選んだ語が、下の「チェック」か「覚えた」へ入っていくのを見せる。次のカードはもう操作できる。
  function dropInto(r, text, from) {
    const box = el.querySelector(`[data-tally="${r}"]`);
    if (!box) return;
    box.classList.add('is-bump');
    if (!from?.width || window.matchMedia('(prefers-reduced-motion: reduce)').matches || !document.body.animate) return;
    const to = box.getBoundingClientRect();
    const ghost = document.createElement('span');
    ghost.className = `vghost ${r}`;
    ghost.setAttribute('aria-hidden', 'true');
    ghost.textContent = text;
    ghost.style.left = `${from.left + from.width / 2}px`;
    ghost.style.top = `${from.top + from.height / 2}px`;
    document.body.append(ghost);
    const dx = to.left + to.width / 2 - from.left - from.width / 2;
    const dy = to.top + to.height / 2 - from.top - from.height / 2;
    const flight = ghost.animate([
      { transform: 'translate(-50%,-50%)', opacity: 1 },
      { transform: `translate(calc(-50% + ${dx}px),calc(-50% + ${dy}px)) scale(.5)`, opacity: .2 },
    ], { duration: 320, easing: 'cubic-bezier(.3,0,.6,1)' });
    flight.onfinish = flight.oncancel = () => ghost.remove();
  }

  function finish() {
    const days = streak(load('log', {}), dateStr());
    el.innerHTML = `
      ${undoButton()}
      <div class="done-panel" role="status" aria-label="今日の分終わり！ ${total}語完了${days ? `、連続${days}日` : ''}">
        <div class="done-ring" aria-hidden="true">
          <svg viewBox="0 0 120 120">
            <circle class="done-ring-circle" cx="60" cy="60" r="52"/>
            <path class="done-ring-check" d="M38 62l15 15 30-32"/>
          </svg>
        </div>
        <h2 class="done-title">今日の分終わり！</h2>
        ${days ? `<div class="streak-stamp">連続 ${days} 日</div>` : ''}
      </div>
      <div class="feedback-inline" id="vDoneFeedback"></div>
      <div class="actionbar"><div class="in"><button class="btn primary wide" id="vDone">戻る</button></div></div>`;
    el.querySelector('#vDoneFeedback').append(formLink('feedback'));
    el.querySelector('#vUndo').onclick = undo;
    el.querySelector('#vDone').onclick = leave;
  }

  if (part !== null && el.dataset.resumeList) {
    const args = JSON.parse(el.dataset.resumeList);
    delete el.dataset.resumeList;
    renderVocabList(el, words, start, ...args);
  } else start();
}
