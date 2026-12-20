import { esc, safeHttpsUrl, addSinglePractice } from './quiz.js';
import { speechSupported, bindPlayback, playRow, sequenceSegments } from './speech.js';
import { choicesTr } from './trhtml.js';

const KINDS = { すべて: null, 人物: 'people', '物・場所': 'scene' };
const KIND_NAME = { people: '人物', scene: '物・場所' };
const LETTERS = 'ABCD';

let audioMap = {};
let audioMapPromise = null;
function loadAudioMap() {
  if (!audioMapPromise) {
    audioMapPromise = fetch('data/part1-audio.json', { cache: 'no-cache' })
      .then(r => (r.ok ? r.json() : {}))
      .then(m => { audioMap = m && typeof m === 'object' ? m : {}; return audioMap; })
      .catch(() => audioMap);
  }
  return audioMapPromise;
}
loadAudioMap();

// 写真の出典表示（CC BY / CC BY-SA は表示が条件）
function creditHtml(c) {
  if (!c) return '';
  const who = c.artist ? `${esc(c.artist)} / ` : '';
  const url = safeHttpsUrl(c.url);
  return `<p class="credit">写真: ${who}${esc(c.license)}${c.license?.startsWith('CC BY-SA ') ? '（縮小して表示しています）' : ''}${url ? ` ・ <a href="${esc(url)}" target="_blank" rel="noopener noreferrer">出典</a>` : ''}</p>`;
}

export const p1Options = {
  kind: 'p1',
  hideChoices: () => true,
  question: q => `<div class="qmeta"><span class="tag subj">写真描写</span><span class="tag">${KIND_NAME[q.kind] ?? ''}</span>${audioMap[q.id] ? '<span class="tag">固定音声</span>' : ''}</div>
    <figure class="photo"><button type="button" class="photo-zoom" aria-label="写真を拡大表示"><img src="${esc(q.image)}" alt="" decoding="async"><span class="photo-hint">タップで拡大</span></button></figure>
    ${playRow()}
    <p class="qtext">写真を見て、最も適切な文を選びましょう。</p>`,
  bind: (root, q, state, opts) => {
    const segments = () => {
      const list = sequenceSegments(q.choices.map((c, k) => `${LETTERS[k]}. ${c}`), [...LETTERS].map(l => `(${l})`));
      const fixed = audioMap[q.id];
      if (Array.isArray(fixed?.files) && fixed.files.length === list.length) {
        list.forEach((seg, idx) => { seg.audio = { src: fixed.files[idx] }; });
      }
      return list;
    };
    bindPlayback(root, segments, state, opts);
    const zoom = root.querySelector('.photo-zoom');
    if (zoom && !zoom.dataset.bound) {
      zoom.dataset.bound = '1';
      zoom.onclick = () => {
        const dialog = document.createElement('dialog');
        dialog.className = 'photo-dialog';
        dialog.setAttribute('aria-label', '拡大写真');
        dialog.innerHTML = `<img src="${esc(q.image)}" alt=""><form method="dialog"><button class="btn primary wide">閉じる</button></form>`;
        root.append(dialog);
        dialog.onclick = e => { if (e.target === dialog) dialog.close(); };
        dialog.onclose = () => dialog.remove();
        dialog.showModal();
      };
    }
  },
  extra: q => {
    const words = (q.words ?? []).map(w => `<li><b>${esc(w.en)}</b> ${esc(w.ja)}</li>`).join('');
    return `${choicesTr(q)}${words ? `<div class="point"><div class="pt">語彙</div><ul class="vlist">${words}</ul></div>` : ''}${creditHtml(q.credit)}`;
  },
  reviewSource: q => `<div class="split-p1-media">
    <figure class="photo"><button type="button" class="photo-zoom" aria-label="写真を拡大表示"><img src="${esc(q.image)}" alt="" decoding="async"><span class="photo-hint">タップで拡大</span></button></figure>
    ${playRow()}
    ${creditHtml(q.credit)}
  </div>`,
  reviewQuestion: q => `<div class="qmeta"><span class="tag subj">写真描写</span><span class="tag">${KIND_NAME[q.kind] ?? ''}</span>${audioMap[q.id] ? '<span class="tag">固定音声</span>' : ''}</div>
    <p class="qtext">写真を見て、最も適切な文を選びましょう。</p>`,
  reviewExtra: q => {
    const words = (q.words ?? []).map(w => `<li><b>${esc(w.en)}</b> ${esc(w.ja)}</li>`).join('');
    return words ? `<div class="point"><div class="pt">語彙</div><ul class="vlist">${words}</ul></div>` : '';
  },
  genre: 'Part 1',
  summaryText: q => q.choices[q.answer],
  summaryTag: q => KIND_NAME[q.kind] ?? '',
};
// runQuiz は項目ごとの genre を q.genre から読む
const withGenre = list => list.map(q => ({ ...q, genre: 'Part 1' }));

export function renderPart1(el, data) {
  const all = withGenre(data.part1 ?? []);
  let kindLabel = 'すべて';

  function home() {
    document.body.classList.remove('inquiz');
    if (!all.length) { el.innerHTML = `<div class="empty">Part 1 の問題データがありません。</div>`; return; }
    if (!speechSupported) { el.innerHTML = `<div class="empty">このブラウザは読み上げに対応していません。</div>`; return; }
    const pool = () => KINDS[kindLabel] ? all.filter(q => q.kind === KINDS[kindLabel]) : all;
    const typeOptions = Object.entries(KINDS).map(([t, v]) => ({
      value: t,
      label: t,
      count: v ? all.filter(q => q.kind === v).length : all.length,
    }));
    el.innerHTML = `
      <div class="summary"></div>
      <p class="hint" style="margin-top:12px">写真を見て、読み上げられる4つの文から正しいものを選びます。文は解答後に表示されます。</p>
      <button class="cta primary" id="p1Start"><b><span data-size></span>問を始める</b><span data-condition></span><i>→</i></button>`;
    addSinglePractice(el, pool(), p1Options, home, all.length, undefined, {
      options: typeOptions,
      value: kindLabel,
      resetValue: 'すべて',
      onChange: v => { kindLabel = v; home(); },
    });
  }
  home();
}
