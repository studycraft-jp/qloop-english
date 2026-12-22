// 画面の動き（ドロワー・通知バナー・トースト・＋ボタン）と、追加した単語の入力欄。
import { getSettings, setSettings, addMyWord } from './storage.js';

const $ = id => document.getElementById(id);
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
export const smooth = () => (reduced() ? 'auto' : 'smooth');

function make(tag, attrs = {}, html = '') {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  node.innerHTML = html;
  return node;
}

/* ---------- トースト ---------- */
let toastTimer;
export function toast(message, { action, onAction, duration = action ? 6000 : 3000 } = {}) {
  const host = $('toastHost');
  if (!host) return;
  clearTimeout(toastTimer);
  const node = make('div', { class: 'toast' }, '<span></span>');
  node.firstChild.textContent = message;
  if (action) {
    const button = make('button', { type: 'button' });
    button.textContent = action;
    button.onclick = () => { node.remove(); onAction?.(); };
    node.append(button);
  }
  host.replaceChildren(node);
  toastTimer = setTimeout(() => {
    node.classList.add('leaving');
    setTimeout(() => node.remove(), 220);
  }, duration);
}

/* ---------- ダイアログ（ドロワー・単語の追加） ---------- */
function openDialog(dialog) {
  dialog.classList.remove('closing');
  if (!dialog.open) dialog.showModal();
}
function closeDialog(dialog) {
  if (!dialog.open || dialog.classList.contains('closing')) return Promise.resolve();
  dialog.classList.add('closing');
  return new Promise(resolve => setTimeout(() => {
    dialog.close();
    dialog.classList.remove('closing');
    resolve();
  }, reduced() ? 0 : 200));
}
function bindDismiss(dialog) {
  dialog.addEventListener('click', e => { if (e.target === dialog) closeDialog(dialog); });
  dialog.addEventListener('cancel', e => { e.preventDefault(); closeDialog(dialog); });
}

// 画面の切り替えは教材の読み込みを待つので、目的の要素が出てから押す。
function clickWhenReady(selector) {
  const found = () => {
    const node = document.querySelector(selector);
    node?.click();
    return !!node;
  };
  if (found()) return;
  const observer = new MutationObserver(() => { if (found()) stop(); });
  const timer = setTimeout(() => stop(), 15000);
  const stop = () => { observer.disconnect(); clearTimeout(timer); };
  // 読み込みを待つ間に別の画面へ移ったら、後から勝手に開かない。
  document.querySelector('.tabbar').addEventListener('click', stop, { once: true });
  observer.observe($('studyContent'), { childList: true, subtree: true });
}

const tab = view => document.querySelector(`.tab[data-view="${view}"]`).click();
function go(target) {
  if (target === 'vocab') return tab('vocab');
  if (target === 'mock') return tab('mock');
  if (target === 'stats') return tab('stats');
  if (target === 'list') { tab('vocab'); return clickWhenReady('#view-vocab.active #vList'); }
  tab('stats');
  clickWhenReady('#view-stats.active #findQuestions');
}

/* ---------- 文字サイズ ---------- */
const textScale = () => {
  const value = Number(getSettings().textScale);
  return value >= 0.9 && value <= 1.3 ? value : 1;
};
const applyTextScale = () => document.documentElement.style.setProperty('--text-zoom', textScale());

/* ---------- ドロワー ---------- */
function initDrawer() {
  const menu = make('button', { type: 'button', class: 'iconbtn menu-btn', id: 'menuBtn', 'aria-label': 'メニューを開く', 'aria-haspopup': 'dialog' },
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>');
  document.querySelector('.app-brand').prepend(menu);
  const items = [['vocab', '単語'], ['list', '単語一覧'], ['explain', '解説'], ['mock', '模試'], ['stats', '学習記録']];
  const drawer = make('dialog', { class: 'drawer', 'aria-label': 'メニュー' }, `
    <div class="drawer-panel">
      <div class="drawer-head"><b>メニュー</b><button type="button" class="iconbtn" data-close aria-label="メニューを閉じる">×</button></div>
      <nav>${items.map(([key, label]) => `<button type="button" class="drawer-item" data-go="${key}">${label}<i aria-hidden="true">›</i></button>`).join('')}</nav>
      <div class="drawer-settings">
        <h2>設定</h2>
        <label>文字サイズ <b id="dwScaleV"></b><input id="dwScale" type="range" min="0.9" max="1.3" step="0.05"></label>
        <label>読み上げ速度 <b id="dwRateV"></b><input id="dwRate" type="range" min="0.6" max="1.2" step="0.1"></label>
        <label class="chk"><input id="dwAuto" type="checkbox" role="switch"> 単語カードが出たら自動で発音する</label>
        <button type="button" class="btn sm" id="dwTheme"></button>
      </div>
    </div>`);
  document.body.append(drawer);
  bindDismiss(drawer);
  const q = selector => drawer.querySelector(selector);
  const show = () => {
    const s = getSettings();
    q('#dwScale').value = textScale();
    q('#dwScaleV').textContent = `${Math.round(textScale() * 100)}%`;
    q('#dwRate').value = s.rate;
    q('#dwRateV').textContent = `${Number(s.rate).toFixed(1)}倍`;
    q('#dwAuto').checked = s.autoSpeak !== false;
    q('#dwTheme').textContent = $('themeBtn').title;
  };
  menu.onclick = () => { show(); openDialog(drawer); };
  q('[data-close]').onclick = () => closeDialog(drawer);
  drawer.querySelectorAll('[data-go]').forEach(button => {
    button.onclick = async () => { await closeDialog(drawer); go(button.dataset.go); };
  });
  const put = patch => { if (!setSettings(patch)) toast('設定を保存できませんでした。'); };
  q('#dwScale').oninput = e => { put({ textScale: Number(e.target.value) }); applyTextScale(); show(); };
  q('#dwRate').oninput = e => {
    put({ rate: Number(e.target.value) });
    show();
    // 記録タブが開いていれば、そちらの表示もそろえる。
    const other = $('setRate');
    if (other) { other.value = e.target.value; $('rateV').textContent = q('#dwRateV').textContent; }
  };
  q('#dwAuto').onchange = e => {
    put({ autoSpeak: e.target.checked });
    const other = $('setAuto');
    if (other) other.checked = e.target.checked;
  };
  q('#dwTheme').onclick = () => { $('themeBtn').click(); show(); };

  // 左へスワイプして閉じる（スライダー操作は除く）。
  const panel = q('.drawer-panel');
  let start = null, dx = 0;
  panel.addEventListener('touchstart', e => {
    start = e.touches.length === 1 && !e.target.closest('input') ? e.touches[0] : null;
    dx = 0;
  }, { passive: true });
  panel.addEventListener('touchmove', e => {
    if (!start) return;
    const x = e.touches[0].clientX - start.clientX, y = e.touches[0].clientY - start.clientY;
    if (!dx && Math.abs(y) >= Math.abs(x)) return;
    dx = Math.min(0, x);
    panel.style.transform = `translateX(${dx}px)`;
  }, { passive: true });
  const end = () => {
    if (!start) return;
    start = null;
    const close = dx < -60;
    panel.style.transform = '';
    if (close) closeDialog(drawer);
    dx = 0;
  };
  panel.addEventListener('touchend', end);
  panel.addEventListener('touchcancel', end);
}

/* ---------- 通知バナー ---------- */
function initBanners() {
  const offline = make('div', { class: 'offline-banner', id: 'offlineBanner', role: 'status' });
  offline.hidden = true;
  document.body.append(offline);
  const sync = () => {
    const off = !navigator.onLine;
    offline.textContent = off ? 'オフラインです。保存済みの教材で学習できます' : '';
    offline.hidden = !off;
  };
  window.addEventListener('online', sync);
  window.addEventListener('offline', sync);
  sync();
  // バナーの高さの分だけ本文を下げて、見出しやボタンに重ならないようにする。
  const update = $('updateNotice');
  const root = document.documentElement.style;
  const observer = new ResizeObserver(() => {
    root.setProperty('--offline-h', `${offline.offsetHeight}px`);
    root.setProperty('--update-h', `${update.offsetHeight}px`);
  });
  observer.observe(offline);
  observer.observe(update);
}

/* ---------- ＋ボタン ---------- */
function initFab() {
  const fab = make('div', { class: 'fab' }, `
    <div class="fab-menu" id="fabMenu" hidden>
      <button type="button" data-act="add">単語を追加</button>
      <button type="button" data-act="listen">聞き流し</button>
      <button type="button" data-act="list">単語一覧</button>
    </div>
    <button type="button" class="fab-btn" aria-expanded="false" aria-controls="fabMenu" aria-label="単語のメニューを開く"><span aria-hidden="true"></span></button>`);
  document.body.append(fab);
  const button = fab.querySelector('.fab-btn');
  const menu = fab.querySelector('.fab-menu');
  const toggle = open => {
    button.setAttribute('aria-expanded', String(open));
    button.setAttribute('aria-label', open ? '単語のメニューを閉じる' : '単語のメニューを開く');
    menu.hidden = !open;
  };
  button.onclick = () => toggle(menu.hidden);
  document.addEventListener('click', e => { if (!menu.hidden && !fab.contains(e.target)) toggle(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !menu.hidden) toggle(false); });
  window.addEventListener('hashchange', () => toggle(false));
  document.querySelector('.tabbar').addEventListener('click', () => toggle(false));
  const dialog = initAddWord();
  menu.addEventListener('click', e => {
    const act = e.target.dataset.act;
    if (!act) return;
    toggle(false);
    if (act === 'add') { dialog.querySelector('form').reset(); openDialog(dialog); }
    else if (act === 'list') { if (!document.querySelector('#view-vocab .vl-list')) go('list'); }
    else if (!$('view-vocab').querySelector('#vListenSeq')) {
      // 単語一覧からは、いったん単語の最初の画面に戻ってから聞き流しを開く。
      if ($('view-vocab').querySelector('#vStart')) return toast('この端末では音声を使えません。');
      tab('vocab');
      clickWhenReady('#view-vocab.active #vListenSeq');
    } else $('view-vocab').querySelector('#vListenSeq').click();
  });
}

function initAddWord() {
  const dialog = make('dialog', { class: 'sheet', 'aria-label': '単語を追加' }, `
    <form class="sheet-panel" novalidate>
      <b>単語を追加</b>
      <label>単語（英語）<input name="word" maxlength="60" autocomplete="off" autocapitalize="off" required></label>
      <label>意味<input name="meaning" maxlength="120" autocomplete="off" required></label>
      <label>例文（なくてもかまいません）<input name="example" maxlength="200" autocomplete="off" autocapitalize="off"></label>
      <p class="hint">追加した単語は単語一覧に表示されます。</p>
      <p class="hint audio-error" role="alert"></p>
      <div class="sheet-actions"><button type="button" class="btn sm" data-cancel>キャンセル</button><button type="submit" class="btn sm primary">追加する</button></div>
    </form>`);
  document.body.append(dialog);
  bindDismiss(dialog);
  const form = dialog.querySelector('form');
  const error = dialog.querySelector('[role=alert]');
  form.addEventListener('reset', () => { error.textContent = ''; });
  dialog.querySelector('[data-cancel]').onclick = () => closeDialog(dialog);
  form.onsubmit = e => {
    e.preventDefault();
    const value = name => form.elements[name].value.trim();
    if (!value('word') || !value('meaning')) { error.textContent = '単語と意味を入力してください。'; return; }
    if (!addMyWord({ word: value('word'), meaning: value('meaning'), example: value('example') })) {
      error.textContent = '保存できませんでした。';
      return;
    }
    closeDialog(dialog);
    window.dispatchEvent(new Event('mywords-changed'));
    toast(`「${value('word')}」を追加しました`);
  };
  return dialog;
}

export function initMotion() {
  applyTextScale();
  document.body.append(make('div', { id: 'toastHost', 'aria-live': 'polite' }));
  initDrawer();
  initBanners();
  initFab();
}
