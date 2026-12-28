import { stopSpeech, speechSupported, playSegments, unlockAudio } from './speech.js';
import { getKnownWords, checkedTest, setKnownWord, getMyWords, removeMyWord, removeMyWords, restoreMyWord } from './storage.js';
import { toast } from './motion.js';
import { ask, nil } from './sheet.js';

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

// 検索では、全角と半角、〜と～、’と' の違いを区別しない。
const searchText = s => String(s ?? '').normalize('NFKC').replace(/[〜∼]/g, '~').replace(/[‘’]/g, "'").toLowerCase();

const listSessions = new Map();

export function renderVocabList(el, words, onBack, initialStatus = 'all', range = -1, priority = 0, resume = false) {
  let known = getKnownWords();
  const initialRange = range, initialPriority = priority;
  const normalizedInitial = STATUS.some(([k]) => k === initialStatus) ? initialStatus : 'all';
  const key = [normalizedInitial, range, priority].join('/');
  const saved = listSessions.get(key);
  let q = saved?.q ?? '', tag = saved?.tag ?? '';
  // 前に見ていた区分に戻すのは、タブを移って帰ってきたときだけ。タイルから開くときは、押したタイルの区分にする。
  let status = resume && STATUS.some(([k]) => k === saved?.status) ? saved.status : normalizedInitial;
  let hide = saved?.hide ?? false;
  range = saved?.range ?? range;
  priority = saved?.priority ?? priority;
  let filtered = [], shown = 0;
  // 追加した単語は収録単語の前に並べる。範囲や優先度で絞り込んだときは出さない。
  let mine = getMyWords();
  const myRows = () => (range === -1 && !priority ? mine : []);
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
      <button type="button" class="vl-delmine" id="vlDelMine" ${mine.length ? '' : 'hidden'}>追加した単語を削除</button>
      <details class="vl-filter" ${saved?.open ? 'open' : ''}>
      <summary>詳細な絞り込み <span id="vlSummary"></span></summary>
      <div class="chips vl-chips" id="vlTags"><button class="chip" data-t="" aria-pressed="${!tag}">全分野</button>${tags.map(([t, n]) => `<button class="chip" data-t="${esc(t)}" aria-pressed="${tag === t}">${esc(t)}<span class="cn">${n}</span></button>`).join('')}</div>
      <label class="word-range">表示範囲<select id="vlRange"></select></label>
      <label class="word-range">優先度<select id="vlPriority">${priorityOptions(priority)}</select></label>
      <label class="vl-hide"><input type="checkbox" role="switch" id="vlHide" ${hide ? 'checked' : ''}> 意味を隠す（タップで表示）</label>
      <p class="hint vl-known-note">覚えた単語は出題から外れます。チェックした単語はまた出てきます。</p>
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
    const isChecked = checkedTest(known);
    for (const [i, word] of words.entries()) {
      if (!inSelection(word, i)) continue;
      if (known[word.id]) knownN++;
      else if (isChecked(word.id)) unsureN++;
      for (const t of word.tags ?? []) counts.set(t, (counts.get(t) ?? 0) + 1);
    }
    for (const word of myRows()) {
      if (known[word.id]) knownN++;
      else if (isChecked(word.id)) unsureN++;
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
    return checkedTest(known)(w.id);
  }

  function matches() {
    const k = searchText(q).trim();
    const hit = w => (!tag || (w.tags ?? []).includes(tag)) &&
      matchesStatus(w) &&
      (!k || searchText(w.word).includes(k) || searchText(w.meaning).includes(k));
    return [...myRows().filter(hit), ...words.filter((w, i) => inSelection(w, i) && hit(w))];
  }

  const isMine = w => mine.includes(w);
  const stateLabel = id => (known[id] ? '覚えた' : checkedTest(known)(id) ? 'チェック' : '未学習');
  function row(w) {
    const isKnown = !!known[w.id];
    const own = isMine(w);
    const label = stateLabel(w.id);
    const pos = own ? '追加した単語' : w.pos;
    return `<li class="vl-row${own ? ' vl-own' : ''}" data-id="${esc(w.id)}">
      ${own ? `<button type="button" class="vl-del" aria-label="${esc(w.word)}を削除">削除</button>` : ''}
      <div class="vl-slide"><div class="vl-main"><div class="vl-entry">
        <b class="vl-w">${esc(w.word)}</b>
        <div class="vl-m${hide ? ' masked' : ''}">${esc(w.meaning)}</div>
        <small class="hint vl-status-hint">${esc(pos)} · ${label}</small></div>
        <div class="vl-marks">
          <button type="button" class="tog k" data-mark="k" aria-pressed="${isKnown}" aria-label="${esc(w.word)}を覚えた">✓</button>
          <button type="button" class="tog c" data-mark="c" aria-pressed="${label === 'チェック'}" aria-label="${esc(w.word)}をチェック">⚑</button>
        </div>
      </div>
      </div>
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

  function showEmpty() {
    const search = q.trim() || tag || range !== -1 || priority;
    const [title, text, button] = !search && status === 'unsure' ? ['チェックした単語はゼロ', '分からない単語はここに集まるよ', '単語を学習する']
      : !search && status === 'known' ? ['覚えた単語はまだゼロ', '覚えた単語はここに集まるよ', '単語を学習する']
        : ['条件に合う単語がありません', '条件を変えてみてね', '条件を解除'];
    list.innerHTML = `<li class="empty">${nil(title, text, `<button type="button" class="btn" data-empty>${button}</button>`)}</li>`;
    list.querySelector('[data-empty]').onclick = e => {
      e.stopPropagation();
      el.querySelector(button === '条件を解除' ? '#vlClear' : '#vlBack').click();
    };
  }
  function reset(restore = false) {
    observer.disconnect();
    observer.takeRecords();
    updateSummary();
    filtered = matches();
    shown = 0;
    list.replaceChildren();
    el.querySelector('#vlCount').textContent = `${filtered.length.toLocaleString('ja-JP')} 語`;
    el.querySelector('.vl-title').textContent = status === 'known' ? '覚えた' : status === 'unsure' ? 'チェック' : '単語一覧';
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
      showEmpty();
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
  // 追加・削除のあとは、表示位置を保って並べ直す。
  function refresh() {
    const y = window.scrollY, count = shown;
    mine = getMyWords();
    el.querySelector('#vlDelMine').hidden = !mine.length;
    updateCounts();
    observer.disconnect();
    filtered = matches();
    shown = 0;
    list.replaceChildren();
    el.querySelector('#vlCount').textContent = `${filtered.length.toLocaleString('ja-JP')} 語`;
    el.querySelector('#vlClear').hidden = !!filtered.length;
    if (!filtered.length) { showEmpty(); return; }
    do appendPage(); while (shown < Math.min(filtered.length, count));
    if (shown < filtered.length) observer.observe(sentinel);
    window.scrollTo(0, y);
  }
  window.addEventListener('mywords-changed', refresh);

  // 追加した単語の行だけ、左スワイプで削除ボタンを出す（スワイプだけでは消さない）。
  let swipe = null, opened = null, swiped = false;
  const close = () => { opened?.classList.remove('open'); opened = null; };
  list.addEventListener('pointerdown', e => {
    swiped = false;
    const r = e.target.closest('.vl-own');
    if (!r || e.target.closest('.vl-del')) return;
    swipe = { r, x: e.clientX, y: e.clientY, base: r === opened ? -88 : 0, dx: 0, on: false };
  });
  list.addEventListener('pointermove', e => {
    if (!swipe) return;
    const x = e.clientX - swipe.x, y = e.clientY - swipe.y;
    if (!swipe.on) {
      if (Math.abs(x) < 10 || Math.abs(x) <= Math.abs(y)) return;
      swipe.on = true;
      if (opened !== swipe.r) close();
      swipe.r.classList.add('dragging');
      swipe.r.setPointerCapture?.(e.pointerId);
    }
    swipe.dx = Math.max(-88, Math.min(0, swipe.base + x));
    swipe.r.querySelector('.vl-slide').style.transform = `translateX(${swipe.dx}px)`;
  });
  const endSwipe = () => {
    if (!swipe) return;
    const { r, on, dx } = swipe;
    swipe = null;
    if (!on) return;
    swiped = true;
    r.classList.remove('dragging');
    r.querySelector('.vl-slide').style.transform = '';
    r.classList.toggle('open', dx < -44);
    opened = dx < -44 ? r : null;
  };
  list.addEventListener('pointerup', endSwipe);
  list.addEventListener('pointercancel', endSwipe);
  function remove(id) {
    const removed = removeMyWord(id);
    if (!removed) { alert('削除できませんでした。'); return; }
    opened = null;
    refresh();
    toast(`「${removed.word.word}」を削除しました`, {
      action: '元に戻す',
      onAction: () => {
        if (!restoreMyWord(removed)) return alert('元に戻せませんでした。');
        window.dispatchEvent(new Event('mywords-changed'));
      },
    });
  }

  // 追加した単語を選んでまとめて削除する。「削除」を押したあと、もう一度たしかめる。
  let picker = null;
  function openPicker() {
    const words = getMyWords(), picked = new Set();
    const dialog = picker = document.createElement('dialog');
    dialog.className = 'sheet';
    dialog.setAttribute('aria-label', '追加した単語を削除');
    dialog.innerHTML = `<div class="sheet-panel">
      <div class="vd-head"><b>追加した単語を削除</b><button type="button" class="vd-all" data-x="all"></button></div>
      <ul class="vd-list">${words.map(w => `<li><label><input type="checkbox" value="${esc(w.id)}"><span><b>${esc(w.word)}</b><small>${esc(w.meaning)}</small></span></label></li>`).join('')}</ul>
      <div class="sheet-actions"><button type="button" class="btn sm" data-x="cancel">キャンセル</button><button type="button" class="btn sm primary" data-x="del"></button></div>
    </div>`;
    const del = dialog.querySelector('[data-x="del"]');
    const sync = () => {
      dialog.querySelector('.vd-all').textContent = picked.size === words.length ? '選択をやめる' : 'すべて選ぶ';
      del.disabled = !picked.size;
      del.textContent = picked.size ? `${picked.size}語を削除` : '削除';
    };
    dialog.onchange = e => { picked[e.target.checked ? 'add' : 'delete'](e.target.value); sync(); };
    dialog.onclose = () => dialog.remove();
    dialog.onclick = async e => {
      const x = e.target.closest('button')?.dataset.x;
      if (e.target === dialog || x === 'cancel') return dialog.close();
      if (x === 'all') {
        const on = picked.size !== words.length;
        dialog.querySelectorAll('input').forEach(i => { i.checked = on; picked[on ? 'add' : 'delete'](i.value); });
        return sync();
      }
      if (x !== 'del') return;
      if (!(await ask({ title: `${picked.size}語を削除しますか？` }))) return;
      const n = picked.size, undo = removeMyWords([...picked]);
      dialog.close();
      if (!undo) return alert('削除できませんでした。');
      opened = null;
      refresh();
      toast(`${n}語を削除しました`, {
        action: '元に戻す',
        onAction: () => {
          if (!undo()) return alert('元に戻せませんでした。');
          window.dispatchEvent(new Event('mywords-changed'));
        },
      });
    };
    sync();
    document.body.append(dialog);
    dialog.showModal();
  }
  el.querySelector('#vlDelMine').onclick = openPicker;

  function onLeave() {
    remember();
    el.dataset.resumeList = JSON.stringify([normalizedInitial, initialRange, initialPriority]);
    dispose();
  }
  el.addEventListener('view-leave', onLeave);
  let timer;
  function dispose() {
    el.removeEventListener('view-leave', onLeave);
    window.removeEventListener('mywords-changed', refresh);
    clearTimeout(timer);
    picker?.close();
    detail?.close();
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
    if (swiped) { swiped = false; return; }
    if (e.target.closest('.vl-del')) return remove(r.dataset.id);
    if (opened) return close();
    const w = mine.find(x => x.id === r.dataset.id) ?? words.find(x => x.id === r.dataset.id); if (!w) return;
    const button = e.target.closest('[data-mark]');
    if (button) return mark(w, r, button.dataset.mark === 'k' ? button.getAttribute('aria-pressed') !== 'true' : false);
    const meaning = r.querySelector('.vl-m');
    if (hide && meaning.classList.contains('masked')) { meaning.classList.remove('masked'); say(w); return; }
    openWord(w, r);
    say(w);
  };
  // 覚えた／チェックを保存して、行の表示と件数だけ直す（絞り込み結果はそのまま）。
  function mark(w, r, nextKnown) {
    if (!setKnownWord(w.id, nextKnown)) alert('状態を保存できませんでした。');
    known = getKnownWords();
    const label = stateLabel(w.id);
    r.querySelector('[data-mark="k"]').setAttribute('aria-pressed', String(!!known[w.id]));
    r.querySelector('[data-mark="c"]').setAttribute('aria-pressed', String(label === 'チェック'));
    r.querySelector('.vl-status-hint').textContent = `${isMine(w) ? '追加した単語' : w.pos} · ${label}`;
    updateCounts();
  }
  function say(w) {
    if (!speechSupported) return;
    const enSrc = vocabAudio[w.id]?.en;
    if (enSrc) unlockAudio();
    // 収録音声のない単語も同じ順番で流し、前の単語の読み込み中でも重ならないようにする。
    playSegments([{ text: w.word, ...(enSrc && { audio: { src: enSrc } }), gap: 0 }]);
  }
  // 単語の詳細（下から出る）
  let detail = null;
  function openWord(w, r) {
    const d = detail = document.createElement('dialog');
    d.className = 'sheet bsheet';
    d.setAttribute('aria-label', `${w.word}の詳細`);
    const hit = new RegExp('\\b(' + esc(w.word).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\w*)', 'i');
    const label = stateLabel(w.id);
    const seg = (v, t) => `<button type="button" data-to="${v}" aria-pressed="${label === t}">${t}</button>`;
    d.innerHTML = `<div class="sheet-panel wd"><i class="grab" aria-hidden="true"></i>
      <h2 class="wd-word">${esc(w.word)}</h2>
      <p class="hint">${esc(isMine(w) ? '追加した単語' : `${w.pos} · ${priorityLabel(w)}`)}</p>
      ${speechSupported ? '<button type="button" class="btn wd-say" data-say>♪ 聞く</button>' : ''}
      <div class="wd-box"><div class="lab">意味</div><div class="wd-mean">${esc(w.meaning)}</div></div>
      ${w.example ? `<div class="wd-box"><div class="lab">例文</div><div>${esc(w.example).replace(hit, '<mark>$1</mark>')}</div><div class="hint">${esc(w.example_ja ?? '')}</div></div>` : ''}
      <div class="seg wd-seg" role="group" aria-label="状態">${seg('k', '覚えた')}${seg('c', 'チェック')}</div>
      <button type="button" class="btn primary wide" data-close>閉じる</button></div>`;
    d.onclick = e => {
      if (e.target === d || e.target.closest('[data-close]')) return d.close();
      if (e.target.closest('[data-say]')) return say(w);
      const to = e.target.closest('[data-to]');
      if (!to) return;
      mark(w, r, to.dataset.to === 'k');
      d.querySelectorAll('[data-to]').forEach(b => b.setAttribute('aria-pressed', String(b === to)));
    };
    d.onclose = () => d.remove();
    document.body.append(d);
    d.showModal();
  }
  updateCounts();
  reset(saved?.status === status);
}
