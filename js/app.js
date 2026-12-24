import { initUpdates } from './pwa.js';
import { initMotion } from './motion.js';
import { initAdFree } from './adfree.js';
import { skeleton, hideSplash } from './intro.js';
import { initInAppNotice } from './inapp.js';
import { load, getSettings, setSettings, getInstallGuide, setInstallGuideDismissed } from './storage.js';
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
  if (!apple && !androidChrome) return;

  const guide = document.getElementById('installGuide');
  const title = document.getElementById('installGuideTitle');
  const standalone = window.matchMedia('(display-mode: standalone)');
  const canShow = () => !standalone.matches && navigator.standalone !== true;
  title.textContent = 'ホーム画面への追加方法';
  document.getElementById(apple ? 'installGuideApple' : 'installGuideAndroid').hidden = false;

  // はじめて来た人には出さず、1回学習してから出す（記録タブのボタンではいつでも開ける）
  let asked = false;
  function renderGuide() {
    const { dismissed } = getInstallGuide();
    const studied = Object.keys(load('log', {})).length > 0;
    guide.hidden = !canShow() || dismissed || !(studied || asked);
    guide.parentElement.toggleAttribute('data-install-guide-dismissed', canShow() && guide.hidden);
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
    asked = true;
    renderGuide();
    guide.open = true;
    title.focus();
    title.scrollIntoView({ block: 'center' });
  });
  standalone.addEventListener('change', renderGuide);
  window.addEventListener('hashchange', renderGuide);
  new MutationObserver(renderGuide).observe(document.body, { attributes: true, attributeFilter: ['class'] });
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
  const resize = new ResizeObserver(entries => {
    for (const { target } of entries) {
      if (target === observedHeader) {
        document.documentElement.style.setProperty('--quiz-header-height', target.offsetHeight + 'px');
        continue;
      }
      const property = target === tabbar ? '--tab-clearance' : '--bar-clearance';
      if (target.offsetHeight) document.documentElement.style.setProperty(property, (target.offsetHeight + 20) + 'px');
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
  showView(resolveHash());
}

if ('serviceWorker' in navigator) initUpdates();
else document.getElementById('offlineStatus').textContent = 'このブラウザではオフライン教材を保存できません。';

init();
