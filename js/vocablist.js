import { speak, stopSpeech, speechSupported, playSegments, unlockAudio } from './speech.js';
import { getKnownWords, setKnownWord } from './storage.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let vocabAudio = {};
fetch('data/vocab-audio.json', { cache: 'no-cache' })
  .then(r => (r.ok ? r.json() : {}))
  .then(m => { if (m && typeof m === 'object') vocabAudio = m; })
  .catch(() => {});

const PAGE = 48;
const STATUS = [['all', 'すべて'], ['unsure', 'チェック'], ['known', '覚えた']];

export const BLOCK = 1000;
const PRIORITY = ['すべて', '最優先', '標準', '発展'];
export const priorityLabel = w => PRIORITY[w.priority] || '標準';
export const priorityOptions = selected => PRIORITY.map((label, i) =>
  `<option value="${i}" ${selected === i ? 'selected' : ''}>${label}</option>`).join('');

export function rangeLabel(count, start) {
  const fmt = n => n.toLocaleString('ja-JP');
  return start === -1 ? '全範囲' : `${fmt(start + 1)}〜${fmt(Math.min(start + BLOCK, count))}語`;
}

export function rangeOptions(words, selected) {
  let options = '<option value="-1">すべて</option>';
  for (let i = 0; i < words.length; i += BLOCK) {
    options += `<option value="${i}" ${selected === i ? 'selected' : ''}>${rangeLabel(words.length, i)}</option>`;
  }
  return options;
}

export function inRange(index, start) {
  return start === -1 || (index >= start && index < start + BLOCK);
}

const listSessions = new Map();

export function renderVocabList(el, words, onBack, initialStatus = 'all', range = -1, priority = 0) {
  let known = getKnownWords();
  const initialRange = range, initialPriority = priority;
  const normalizedInitial = STATUS.some(([k]) => k === initialStatus) ? initialStatus : 'all';
  const key = [normalizedInitial, range, priority].join('/');
  const saved = listSessions.get(key);
  let q = saved?.q ?? '', tag = saved?.tag ?? '';
  let status = STATUS.some(([k]) => k === saved?.status) ? saved.status : normalizedInitial;
  let hide = saved?.hide ?? false;
  range = saved?.range ?? range;
  priority = saved?.priority ?? priority;
  let filtered = [], shown = 0;
  const tagCount = new Map();
  for (const w of words) for (const t of w.tags ?? []) tagCount.set(t, (tagCount.get(t) ?? 0) + 1);
  const tags = [...tagCount.entries()].sort((a, b) => b[1] - a[1]);

  el.innerHTML = `
    <div class="vl-top">
      <button class="iconbtn" id="vlBack" aria-label="戻る">←</button>
      <h2 class="vl-title">単語一覧</h2>
      <span class="cnt" id="vlCount"></span>
    </div>
    <div class="vl-tools">
      <input class="vl-search" id="vlQ" value="${esc(q)}" type="search" placeholder="単語・意味で検索" autocomplete="off" autocapitalize="off" enterkeyhint="search">
      <button type="button" class="btn sm" id="vlClear" hidden>条件を解除</button>
      <div class="chips vl-chips" id="vlStatus">${STATUS.map(([k, l]) => `<button class="chip" data-s="${k}" aria-pressed="${k === status}">${l}${k !== 'all' ? `<span class="cn"></span>` : ''}</button>`).join('')}</div>
      <details class="vl-filter" ${saved?.open ? 'open' : ''}>
      <summary>詳細な絞り込み <span id="vlSummary"></span></summary>
      <div class="chips vl-chips" id="vlTags"><button class="chip" data-t="" aria-pressed="${!tag}">全分野</button>${tags.map(([t, n]) => `<button class="chip" data-t="${esc(t)}" aria-pressed="${tag === t}">${esc(t)}<span class="cn">${n}</span></button>`).join('')}</div>
      <label class="word-range">表示範囲<select id="vlRange"></select></label>
      <label class="word-range">優先度<select id="vlPriority">${priorityOptions(priority)}</select></label>
      <label class="vl-hide"><input type="checkbox" role="switch" id="vlHide" ${hide ? 'checked' : ''}> 意味を隠す（タップで表示）</label>
      <p class="hint vl-known-note">覚えた単語は出題から外れます。チェック単語はまた出てきます。</p>
      </details>
    </div>
    <ul class="vl-list" id="vlList"></ul>
    <div class="vl-sentinel" aria-hidden="true"></div>`;

  const list = el.querySelector('#vlList');
  const sentinel = el.querySelector('.vl-sentinel');

  function inSelection(w, i) {
    return inRange(i, range) && (!priority || (w.priority ?? 2) === priority);
  }

  el.querySelector('#vlPriority').onchange = e => {
    priority = Number(e.target.value);
    updateCounts();
    reset();
  };

  function updateCounts() {
    el.querySelector('#vlRange').innerHTML = rangeOptions(words, range, known, priority);

    const counts = new Map();
    let knownN = 0, unsureN = 0;
    for (const [i, word] of words.entries()) {
      if (!inSelection(word, i)) continue;
      if (known[word.id]) knownN++;
      else unsureN++;
      for (const t of word.tags ?? []) counts.set(t, (counts.get(t) ?? 0) + 1);
    }
    el.querySelectorAll('#vlTags [data-t] .cn').forEach(node => {
      node.textContent = counts.get(node.parentElement.dataset.t) ?? 0;
    });
    el.querySelector('[data-s="unsure"] .cn').textContent = unsureN.toLocaleString('ja-JP');
    el.querySelector('[data-s="known"] .cn').textContent = knownN.toLocaleString('ja-JP');
  }

  el.querySelector('#vlRange').onchange = e => {
    range = Number(e.target.value);
    updateCounts();
    reset();
  };

  function matchesStatus(w) {
    if (status === 'all') return true;
    if (status === 'known') return !!known[w.id];
    return !known[w.id];
  }

  function matches() {
    const k = q.normalize('NFKC').trim().toLowerCase();
    return words.filter((w, i) => inSelection(w, i) &&
      (!tag || (w.tags ?? []).includes(tag)) &&
      matchesStatus(w) &&
      (!k || w.word.toLowerCase().includes(k) || (w.meaning ?? '').toLowerCase().includes(k)));
  }

  function row(w) {
    const isKnown = !!known[w.id];
    return `<li class="vl-row" data-id="${esc(w.id)}">
      <div class="vl-main"><div class="vl-entry">
        <b class="vl-w">${esc(w.word)}</b>
        <div class="vl-m${hide ? ' masked' : ''}">${esc(w.meaning)}</div>
        <small class="hint vl-status-hint">${esc(w.pos)} · ${isKnown ? '覚えた' : 'チェック'}</small></div>
        <div class="vl-marks">
          <button type="button" class="vl-known vl-state" aria-pressed="${isKnown}" aria-label="${esc(w.word)}の状態を切り替え（現在：${isKnown ? '覚えた' : 'チェック'}）">${isKnown ? '覚えた' : 'チェック'}</button>
          <span class="vl-chev" aria-hidden="true">›</span>
        </div>
      </div>
      <div class="vl-ex" hidden><span class="tag">${priorityLabel(w)}</span><p>${esc(w.example)}</p><p class="hint">${esc(w.example_ja)}</p></div>
    </li>`;
  }

  function appendPage() {
    const page = filtered.slice(shown, shown + PAGE);
    list.insertAdjacentHTML('beforeend', page.map(row).join(''));
    shown += page.length;
    if (shown >= filtered.length) observer.disconnect();
  }

  const observer = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) appendPage();
  });

  function updateSummary() {
    el.querySelector('#vlSummary').textContent = [rangeLabel(words.length, range), PRIORITY[priority], tag, hide ? '意味を隠す' : ''].filter(Boolean).join(' · ');
  }

  function reset(restore = false) {
    observer.disconnect();
    observer.takeRecords();
    updateSummary();
    filtered = matches();
    shown = 0;
    list.replaceChildren();
    el.querySelector('#vlCount').textContent = `${filtered.length.toLocaleString('ja-JP')} 語`;
    el.querySelector('.vl-title').textContent = status === 'known' ? '覚えた単語' : status === 'unsure' ? 'チェック単語' : '単語一覧';
    el.querySelector('#vlClear').hidden = !!filtered.length;
    if (filtered.length) {
      appendPage();
      while (restore && shown < Math.min(filtered.length, saved.shown)) appendPage();
      if (restore && saved.scroll > 0) {
        while (shown < filtered.length && document.documentElement.scrollHeight < saved.scroll + window.innerHeight) {
          appendPage();
        }
      }
      if (shown < filtered.length) observer.observe(sentinel);
    } else {
      list.innerHTML = '<li class="empty">条件に合う単語がありません。</li>';
    }
    const targetScroll = restore ? saved.scroll : 0;
    window.scrollTo(0, targetScroll);
    if (restore && targetScroll > 0) {
      requestAnimationFrame(() => window.scrollTo(0, targetScroll));
    }
  }
  el.querySelector('#vlClear').onclick = () => {
    clearTimeout(timer);
    q = tag = '';
    status = 'all';
    range = -1;
    priority = 0;
    el.querySelector('#vlQ').value = '';
    el.querySelector('#vlPriority').value = '0';
    el.querySelectorAll('[data-s]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.s === status)));
    el.querySelectorAll('[data-t]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.t === tag)));
    updateCounts();
    reset();
    el.querySelector('#vlQ').focus();
  };
  function remember() {
    listSessions.set(key, { q: el.querySelector('#vlQ').value, tag, status, hide, range, priority, shown,
      scroll: window.scrollY, open: el.querySelector('.vl-filter').open });
  }
  function onLeave() {
    remember();
    el.dataset.resumeList = JSON.stringify([normalizedInitial, initialRange, initialPriority]);
    dispose();
  }
  el.addEventListener('view-leave', onLeave);
  let timer;
  function dispose() {
    el.removeEventListener('view-leave', onLeave);
    clearTimeout(timer);
    observer.disconnect();
    observer.takeRecords();
    viewObserver.disconnect();
    stopSpeech();
  }

  // タブ切替では一覧が非表示になり、同じタブを押すと中身が差し替わる。
  const viewObserver = new MutationObserver(() => {
    if (!el.classList.contains('active') || !el.contains(list)) dispose();
  });
  viewObserver.observe(el, { attributes: true, attributeFilter: ['class'], childList: true });

  el.querySelector('#vlQ').oninput = e => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (q === e.target.value) return;
      q = e.target.value;
      reset();
    }, 120);
  };
  el.querySelector('.vl-tools').onclick = e => {
    const chip = e.target.closest('.chip');
    if (!chip || chip.getAttribute('aria-pressed') === 'true') return;
    if (chip.dataset.s !== undefined) status = chip.dataset.s;
    else tag = chip.dataset.t;
    chip.parentElement.querySelector('[aria-pressed="true"]').setAttribute('aria-pressed', 'false');
    chip.setAttribute('aria-pressed', 'true');
    reset();
  };
  el.querySelector('#vlHide').onchange = e => {
    hide = e.target.checked;
    updateSummary();
    list.querySelectorAll('.vl-m').forEach(n => n.classList.toggle('masked', hide));
  };
  el.querySelector('#vlBack').onclick = () => {
    remember();
    dispose();
    onBack();
    window.scrollTo(0, 0);
  };

  // 行をタップ: 意味を表示・例文を開閉・単語を読み上げ
  list.onclick = e => {
    const r = e.target.closest('.vl-row'); if (!r) return;
    const w = words.find(x => x.id === r.dataset.id); if (!w) return;
    const button = e.target.closest('.vl-state');
    if (button) {
      const nextKnown = button.getAttribute('aria-pressed') !== 'true';
      if (!setKnownWord(w.id, nextKnown)) alert('状態を保存できませんでした。');
      // 絞り込み結果を維持し、押した行の状態と件数だけ即時更新する。
      known = getKnownWords();
      const isKnown = !!known[w.id];
      button.setAttribute('aria-pressed', String(isKnown));
      button.textContent = isKnown ? '覚えた' : 'チェック';
      button.setAttribute('aria-label', `${w.word}の状態を切り替え（現在：${isKnown ? '覚えた' : 'チェック'}）`);
      r.querySelector('.vl-status-hint').textContent = `${w.pos} · ${isKnown ? '覚えた' : 'チェック'}`;
      updateCounts();
      return;
    }
    const meaning = r.querySelector('.vl-m');
    if (hide && meaning.classList.contains('masked')) { meaning.classList.remove('masked'); }
    else r.querySelector('.vl-ex').hidden = !r.querySelector('.vl-ex').hidden;
    if (speechSupported) {
      const enSrc = vocabAudio[w.id]?.en;
      if (enSrc) {
        unlockAudio();
        playSegments([{ text: w.word, audio: { src: enSrc }, gap: 0 }]);
      } else speak(w.word);
    }
  };
  updateCounts();
  reset(!!saved);
}
