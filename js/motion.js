// 画面の動き（ドロワー・通知バナー・トースト）と、追加した単語の入力欄。
import { getSettings, setSettings, addMyWord } from './storage.js';
import { speechSupported } from './speech.js';

const $ = id => document.getElementById(id);
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
export const smooth = () => (reduced() ? 'auto' : 'smooth');

// 画面を作り直したあと、キーボードで続けて選べるように選択欄へ戻す。
// iPhone・iPad では選択欄に戻すと一覧がもう一度開くので、指で操作する端末では戻さない。
export function refocusSelect(select) {
  if (!window.matchMedia('(pointer: coarse)').matches) select.focus({ preventScroll: true });
}

/* ---------- カードの動き（Q Loop Words と同じ動き方） ---------- */
export const still = reduced;
// すぐその状態にする
export function put(node, css) { node.style.transition = 'none'; Object.assign(node.style, css); void node.offsetWidth; }
// t ミリ秒かけてその状態にする。「視差効果を減らす」がオンなら、結果だけ見せる。
export function move(node, css, t) {
  void node.offsetWidth;
  node.style.transition = reduced() ? 'none' : `all ${t}ms cubic-bezier(.2,.8,.2,1)`;
  Object.assign(node.style, css);
}
// 横に払う操作。縦スクロールは touch-action: pan-y でブラウザに任せ、画面の左端20pxから始めた指はiPhoneの「戻る」に譲る。
// pick(event) が返した要素を動かす。払ったあとの click は1回だけ止める。
export function swipe(root, { pick, drag, end, tap, off }) {
  let s = null, draggedAt = 0;
  const cancel = () => { const k = s; s = null; if (k?.on) end(k.el, 0); };
  root.addEventListener('pointerdown', e => {
    if (e.isPrimary === false || e.button > 0 || (e.pointerType === 'touch' && e.clientX < 20)) return;
    const el = pick(e);
    if (el) s = { el, id: e.pointerId, x: e.clientX, y: e.clientY, lx: e.clientX, t: e.timeStamp, v: 0, on: false };
  });
  root.addEventListener('pointermove', e => {
    if (!s || e.pointerId !== s.id) return;
    if (e.pointerType === 'mouse' && !e.buttons) return cancel();
    const dx = e.clientX - s.x, dy = e.clientY - s.y;
    if (!s.on) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { s = null; return; }
      if (Math.abs(dx) < 8) return;
      // 設定で払う操作を切っているときは、横になぞっても何もしない（タップとも数えない）
      if (off?.()) { s = null; return; }
      s.on = true;
      try { s.el.setPointerCapture(e.pointerId); } catch {}
    }
    const dt = e.timeStamp - s.t;
    if (dt > 0) { s.v = .6 * (e.clientX - s.lx) / dt + .4 * s.v; s.lx = e.clientX; s.t = e.timeStamp; }
    drag(s.el, dx);
  });
  root.addEventListener('pointerup', e => {
    if (!s || e.pointerId !== s.id) return;
    const k = s; s = null;
    if (!k.on) { tap?.(k.el, e); return; }
    draggedAt = Date.now();
    const dx = e.clientX - k.x, v = e.timeStamp - k.t > 90 ? 0 : k.v;
    const go = Math.abs(dx) > 80 || (Math.abs(dx) > 24 && Math.abs(v) > .45 && Math.sign(v) === Math.sign(dx));
    end(k.el, go ? Math.sign(dx) : 0);
  });
  root.addEventListener('pointercancel', cancel);
  root.addEventListener('click', e => { if (Date.now() - draggedAt < 350) { draggedAt = 0; e.stopPropagation(); e.preventDefault(); } }, true);
}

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

/* ---------- ダイアログ（単語の追加） ---------- */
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
function bindDismiss(dialog, close = () => closeDialog(dialog)) {
  dialog.addEventListener('click', e => { if (e.target === dialog) close(); });
  dialog.addEventListener('cancel', e => { e.preventDefault(); close(); });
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
  if (target === 'mock' || target === 'stats') return tab(target);
  if (target === 'listen' && !speechSupported) return toast('この端末では音声を使えません。');
  tab('vocab');
  clickWhenReady(`#view-vocab.active ${target === 'list' ? '#vList' : '#vListenSeq'}`);
}

/* ---------- 文字サイズ ---------- */
const textScale = () => {
  const value = Number(getSettings().textScale);
  return value >= 0.9 && value <= 1.3 ? value : 1;
};
const applyTextScale = () => document.documentElement.style.setProperty('--text-zoom', textScale());

/* ---------- ドロワー ---------- */
const DRAWER_CLOSE_MS = 320;
function initDrawer() {
  const menu = make('button', { type: 'button', class: 'iconbtn menu-btn', id: 'menuBtn', 'aria-label': 'メニューを開く', 'aria-haspopup': 'dialog' },
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>');
  document.querySelector('.app-brand').prepend(menu);
  const items = [['list', '単語一覧', 'navy', 'M5 4h14v16H5zM8 9h8M8 13h5'], ['add', '単語の追加', 'green', 'M12 5v14M5 12h14'],
    ['listen', '聞き流し', 'green', 'M4 17v-5a8 8 0 0 1 16 0v5M4 14h3v6H4zM17 14h3v6h-3z'], ['mock', '模試', 'yellow', 'M12 8v5l3 2M12 4a9 9 0 1 0 .1 0'],
    ['stats', '学習記録', 'red', 'M5 20v-9M12 20V4M19 20v-6']];
  const addWord = initAddWord();
  const drawer = make('dialog', { class: 'drawer', 'aria-label': 'メニュー' }, `
    <div class="drawer-shade" aria-hidden="true"></div>
    <div class="drawer-panel">
      <div class="drawer-head"><b>メニュー</b><button type="button" class="iconbtn" data-close aria-label="メニューを閉じる">×</button></div>
      <nav>${items.map(([key, label, tone, path]) => `<button type="button" class="drawer-item" data-go="${key}"><span class="row-icon-box tone-${tone}" aria-hidden="true"><svg class="word-icon" viewBox="0 0 24 24"><path d="${path}"/></svg></span><b>${label}</b><i aria-hidden="true">›</i></button>`).join('')}</nav>
      <div class="drawer-settings">
        <h2>設定</h2>
        <label>文字サイズ <b id="dwScaleV"></b><input id="dwScale" type="range" min="0.9" max="1.3" step="0.05"></label>
        <label>読み上げ速度 <b id="dwRateV"></b><input id="dwRate" type="range" min="0.6" max="1.2" step="0.1"></label>
        <label class="chk"><input id="dwAuto" type="checkbox" role="switch"> 単語カードが出たら自動で発音する</label>
        <label class="chk"><input id="dwFlick" type="checkbox" role="switch"> 単語カードを左右のフリックで仕分ける</label>
        <button type="button" class="btn sm" id="dwTheme"></button>
      </div>
    </div>`);
  document.body.append(drawer);
  const q = selector => drawer.querySelector(selector);
  const panel = q('.drawer-panel'), shade = q('.drawer-shade');

  // 開閉は今ある位置から動かす。途中で閉じても、指を離しても、位置が飛ばない。
  let closing = null, finish = null;
  const rest = () => {
    drawer.classList.remove('is-open', 'dragging');
    drawer.style.removeProperty('--drawer-ms');
    panel.style.transform = shade.style.opacity = '';
  };
  const openDrawer = () => {
    if (drawer.open) return;
    show();
    drawer.showModal();
    panel.getBoundingClientRect(); // 画面の外にある状態を確定させてから動かす。
    drawer.classList.add('is-open');
  };
  const closeDrawer = (ms = DRAWER_CLOSE_MS) => {
    if (!drawer.open) return Promise.resolve();
    return closing ??= new Promise(resolve => {
      const ended = e => { if (e.target === panel && e.propertyName === 'transform') finish(); };
      // 動きが終わった知らせが来ないときの控え。
      const timer = setTimeout(() => finish(), reduced() ? 0 : ms + 150);
      finish = () => {
        clearTimeout(timer);
        panel.removeEventListener('transitionend', ended);
        closing = finish = null;
        if (drawer.open) drawer.close();
        rest();
        resolve();
      };
      panel.addEventListener('transitionend', ended);
      drawer.style.setProperty('--drawer-ms', `${ms}ms`);
      drawer.classList.remove('is-open', 'dragging');
      panel.style.transform = shade.style.opacity = '';
    });
  };
  bindDismiss(drawer, () => closeDrawer());
  // Escを続けて押すと、ブラウザがすぐに閉じることがある。
  drawer.addEventListener('close', () => {
    if (drawer.open) return;
    if (finish) finish();
    else rest();
  });

  const show = () => {
    const s = getSettings();
    q('#dwScale').value = textScale();
    q('#dwScaleV').textContent = `${Math.round(textScale() * 100)}%`;
    q('#dwRate').value = s.rate;
    q('#dwRateV').textContent = `${Number(s.rate).toFixed(1)}倍`;
    q('#dwAuto').checked = s.autoSpeak !== false;
    q('#dwFlick').checked = s.flick !== false;
    q('#dwTheme').textContent = $('themeBtn').title;
  };
  menu.onclick = openDrawer;
  q('[data-close]').onclick = () => closeDrawer();
  drawer.querySelectorAll('[data-go]').forEach(button => {
    button.onclick = async () => {
      if (closing) return;
      await closeDrawer();
      if (button.dataset.go !== 'add') return go(button.dataset.go);
      addWord.querySelector('form').reset();
      openDialog(addWord);
    };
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
  q('#dwFlick').onchange = e => {
    put({ flick: e.target.checked });
    const other = $('setFlick');
    if (other) other.checked = e.target.checked;
  };
  q('#dwTheme').onclick = () => { $('themeBtn').click(); show(); };

  // 左へスワイプして閉じる（スライダー操作は除く）。
  let start = null, dx = 0, speed = 0, last = null;
  const end = () => {
    if (!start) return;
    start = null;
    drawer.classList.remove('dragging');
    if (dx < -60) {
      // 残りの距離を、指の速さに近い時間で動かす。
      const left = panel.offsetWidth + dx;
      closeDrawer(Math.round(Math.min(DRAWER_CLOSE_MS, Math.max(160, speed < 0 ? 1.8 * left / -speed : DRAWER_CLOSE_MS))));
    } else {
      panel.style.transform = shade.style.opacity = '';
    }
    dx = 0;
  };
  panel.addEventListener('touchstart', e => {
    end();
    if (closing || e.touches.length !== 1 || e.target.closest('input')) return;
    start = last = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: e.timeStamp };
    speed = 0;
  }, { passive: true });
  panel.addEventListener('touchmove', e => {
    if (!start) return;
    // 項目をなぞって選んでいる間は、閉じる操作にしない。
    if (panel.classList.contains('picking')) { start = null; dx = 0; drawer.classList.remove('dragging'); panel.style.transform = shade.style.opacity = ''; return; }
    const { clientX, clientY } = e.touches[0];
    const x = clientX - start.x, y = clientY - start.y;
    if (!dx && Math.abs(y) >= Math.abs(x)) return;
    dx = Math.max(-panel.offsetWidth, Math.min(0, x));
    if (e.timeStamp > last.t) speed = (clientX - last.x) / (e.timeStamp - last.t);
    last = { x: clientX, t: e.timeStamp };
    drawer.classList.add('dragging');
    panel.style.transform = `translateX(${dx}px)`;
    shade.style.opacity = 1 + dx / panel.offsetWidth;
  }, { passive: true });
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
    if (dialog.classList.contains('closing')) return; // 閉じる途中の二度押しで、同じ単語を2つ入れない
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
}
