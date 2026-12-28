import { initUpdates } from './pwa.js';
import './install-button.js';
import { initMotion } from './motion.js';
import { initAdFree } from './adfree.js';
import { skeleton, hideSplash } from './intro.js';
import { initInAppNotice, inAppName } from './inapp.js';
import { dateStr } from './srs.js';
import { getSettings, setSettings, getInstallGuide, setInstallGuideDismissed } from './storage.js';
import { renderVocab } from './vocab.js';
import { renderReading } from './reading.js';
import { renderListeningTab } from './listeningtab.js';
import { renderMock } from './mock.js';
import { renderStats } from './stats.js';

const TITLES = { vocab: '単語', part5: 'リーディング', listening: 'リスニング', mock: '模試', stats: '記録' };
const READING_HASH = { part5: 'p5', part6: 'p6', part7: 'p7' };
const LISTENING_HASH = { part1: 'p1', part2: 'p2', part3: 'p3', part4: 'p4' };

export const data = { vocab: [], part5: [], part6: [], part7: [], part34: [], part1: [], listening: [] };

const reading = ['part5', 'part6', 'part7'];
const listening = ['part1', 'listening', 'part34'];
const sources = { vocab: ['vocab'], part5: reading, listening, stats: [...listening, ...reading], mock: [] };
const pending = new Map();

async function loadData(name) {
  if (data[name].length) return;
  if (pending.has(name)) return pending.get(name);
  const request = (async () => {
    const url = `data/${name}.json`;
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
    const items = await res.json();
    if (!Array.isArray(items) || !items.length) throw new Error(`${name}: データがありません`);
    data[name] = items;
  })();
  pending.set(name, request);
  try { await request; } finally { pending.delete(name); }
}

function applyTheme() {
  const t = getSettings().theme;
  if (t === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.dataset.theme = t;
  const button = document.getElementById('themeBtn');
  const labels = { auto: '端末に合わせる', light: 'ライト', dark: 'ダーク' };
  const shortLabels = { auto: '外観：自動', light: '外観：明', dark: '外観：暗' };
  document.getElementById('themeLabel').textContent = shortLabels[t] ?? shortLabels.auto;
  button.title = `テーマ切替（現在：${labels[t] ?? labels.auto}）`;
  button.setAttribute('aria-label', button.title);
  button.querySelectorAll('[data-theme-icon]').forEach(icon => {
    icon.style.display = icon.dataset.themeIcon === t ? '' : 'none';
  });
  document.querySelectorAll('meta[name="theme-color"]').forEach(meta => {
    const dark = t === 'auto' ? meta.media.includes('dark') : t === 'dark';
    meta.content = dark ? '#0E1622' : '#FAF7F0';
  });
}

function cycleTheme() {
  const order = ['auto', 'light', 'dark'];
  const next = order[(order.indexOf(getSettings().theme) + 1) % 3];
  setSettings({ theme: next });
  applyTheme();
}

let navigation = 0;
async function showView(name, part) {
  const hashName = name;
  if (Object.hasOwn(READING_HASH, name)) {
    if (part === undefined) part = READING_HASH[name];
    name = 'part5';
  } else if (Object.hasOwn(LISTENING_HASH, name)) {
    if (part === undefined) part = LISTENING_HASH[name];
    name = 'listening';
  }
  document.querySelector('.view.active')?.dispatchEvent(new Event('view-leave'));
  const current = ++navigation;
  const status = document.getElementById('loadStatus');
  const reload = document.getElementById('reloadApp');
  const el = document.getElementById(`view-${name}`);
  document.body.classList.remove('inquiz');
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === `view-${name}`));
  document.querySelectorAll('.tab').forEach(b =>
    b.dataset.view === name ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  document.getElementById('title').textContent = TITLES[name];
  history.replaceState(null, '', `#${hashName}`);
  window.scrollTo(0, 0);
  el.replaceChildren();
  status.hidden = reload.hidden = true;
  if (sources[name].some(key => !data[key].length)) {
    status.hidden = false;
    status.innerHTML = skeleton(name, '練習に使う教材を読み込んでいます…');
    hideSplash();
    try {
      await Promise.all(sources[name].map(loadData));
    } catch (error) {
      if (current !== navigation) return;
      console.warn('failed to load study data', error);
      status.textContent = '学習データを読み込めませんでした。通信状況を確認して、再読み込みしてください。';
      if (!navigator.onLine) status.textContent = 'この教材はまだ端末に保存されていません。オンラインに戻ってから再読み込みしてください。';
      reload.hidden = false;
      hideSplash();
      return;
    }
    if (current !== navigation) return;
    status.hidden = true;
  }
  renderers[name](el, data, part);
  hideSplash();
}

const renderers = { vocab: renderVocab, part5: renderReading, listening: renderListeningTab, mock: renderMock, stats: renderStats };

function initInstallGuide() {
  const ua = navigator.userAgent;
  // デスクトップ表示の iPad は Macintosh を名乗る。
  const apple = /iPhone|iPad/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
  const androidChrome = /Android/i.test(ua) && /Chrome\//i.test(ua)
    && !/EdgA\/|OPR\/|SamsungBrowser\/|\bwv\b/i.test(ua);
  // アプリ内ブラウザからはホーム画面に追加できないので、先に「Safariで開く」を案内する
  if ((!apple && !androidChrome) || inAppName(ua)) return;

  const guide = document.getElementById('installGuide');
  const title = document.getElementById('installGuideTitle');
  const standalone = window.matchMedia('(display-mode: standalone)');
  const canShow = () => !standalone.matches && navigator.standalone !== true;
  title.textContent = 'ホーム画面への追加方法';
  document.getElementById(apple ? 'installGuideApple' : 'installGuideAndroid').hidden = false;

  function renderGuide() {
    const { dismissed } = getInstallGuide();
    guide.hidden = !canShow() || dismissed;
    guide.parentElement.toggleAttribute('data-install-guide-dismissed', canShow() && dismissed);
  }

  document.getElementById('dismissInstallGuide').onclick = event => {
    event.preventDefault();
    if (!setInstallGuideDismissed(true)) {
      alert('案内の設定を保存できませんでした。');
      return;
    }
    renderGuide();
    document.getElementById('studyContent').focus({ preventScroll: true });
  };
  document.getElementById('view-stats').addEventListener('click', event => {
    if (!event.target.closest('#restoreInstallGuide') || !canShow()) return;
    if (!setInstallGuideDismissed(false)) {
      alert('案内の設定を保存できませんでした。');
      return;
    }
    renderGuide();
    guide.open = true;
    title.focus();
    title.scrollIntoView({ block: 'center' });
  });
  standalone.addEventListener('change', renderGuide);
  renderGuide();
}

function init() {
  initInAppNotice();
  initAdFree();
  applyTheme();
  initMotion();
  initInstallGuide();
  const main = document.querySelector('main');
  let observedBar, observedHeader;
  const tabbar = document.querySelector('.tabbar');
  // offsetHeight は文字サイズの拡大を含まないので、拡大される場所（.segbody の中）では画面上の高さに直す。
  const height = target => target.offsetHeight *
    (target.closest('.segbody') ? Number(document.documentElement.style.getPropertyValue('--text-zoom')) || 1 : 1);
  const resize = new ResizeObserver(entries => {
    for (const { target } of entries) {
      if (target === observedHeader) {
        document.documentElement.style.setProperty('--quiz-header-height', height(target) + 'px');
        continue;
      }
      const property = target === tabbar ? '--tab-clearance' : '--bar-clearance';
      if (target.offsetHeight) document.documentElement.style.setProperty(property, (height(target) + 20) + 'px');
    }
  });
  resize.observe(tabbar);
  new MutationObserver(() => {
    const header = main.querySelector('.active .qbar');
    if (header !== observedHeader) {
      if (observedHeader) resize.unobserve(observedHeader);
      observedHeader = header;
      if (header) resize.observe(header);
    }
    const bar = main.querySelector('.active .actionbar');
    if (bar === observedBar) return;
    if (observedBar) resize.unobserve(observedBar);
    observedBar = bar;
    if (bar) resize.observe(bar);
  }).observe(main, { childList: true, subtree: true });
  document.addEventListener('touchstart', () => {}, { passive: true });
  document.getElementById('themeBtn').addEventListener('click', cycleTheme);
  const resolveHash = () => {
    const view = location.hash.slice(1);
    return (Object.hasOwn(TITLES, view) || Object.hasOwn(READING_HASH, view) || Object.hasOwn(LISTENING_HASH, view)) ? view : 'vocab';
  };
  document.getElementById('reloadApp').onclick = () => showView(resolveHash());
  document.querySelector('.tabbar').removeAttribute('inert');
  document.querySelectorAll('.tab').forEach(b =>
    b.addEventListener('click', () => showView(b.dataset.view, null)));
  window.addEventListener('hashchange', () => {
    const view = location.hash.slice(1);
    if (Object.hasOwn(TITLES, view) || Object.hasOwn(READING_HASH, view) || Object.hasOwn(LISTENING_HASH, view)) showView(view);
  });
  // 開いたまま日付が変わったら、戻ってきたときに「今日」の表示を作り直す（単語と記録の最初の画面だけ）。
  document.addEventListener('visibilitychange', () => {
    const day = document.querySelector('.view.active [data-day]')?.dataset.day;
    if (!document.hidden && day && day !== dateStr()) showView(resolveHash(), null);
  });
  showView(resolveHash());
}

if ('serviceWorker' in navigator) initUpdates();
else document.getElementById('offlineStatus').textContent = 'このブラウザではオフライン教材を保存できません。';

init();
