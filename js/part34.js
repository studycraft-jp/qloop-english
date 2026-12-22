import { addSetPractice } from './setquiz.js';
import { esc } from './quiz.js';
import { speechSupported, bindPlayback, playRow, dialogueSegments, addSpeedPicker } from './speech.js';
import { choicesTr, lines } from './trhtml.js';
import { bilingualPart34Html } from './bilingual.js';

const WHO = { female: '女性', male: '男性' };

let audioMap = {};
let audioMapPromise = null;
function loadAudioMap() {
  if (!audioMapPromise) {
    audioMapPromise = fetch('data/part34-audio.json', { cache: 'no-cache' })
      .then(r => (r.ok ? r.json() : {}))
      .then(m => { audioMap = m && typeof m === 'object' ? m : {}; return audioMap; })
      .catch(() => audioMap);
  }
  return audioMapPromise;
}
loadAudioMap();

function makeOptions(part) {
  const kind = `p${part}`;
  const noun = part === 3 ? '会話' : '説明文';
  return {
    kind,
    title: set => `${noun}：${set.topic ?? ''}`,
    stimulus: () => playRow(),
    bind: (root, set, state, opts) => {
      const segments = () => {
        const list = dialogueSegments(set.lines, set.speakers);
        const fixed = audioMap[set.id];
        if (Array.isArray(fixed?.files) && fixed.files.length === list.length) {
          list.forEach((seg, idx) => { seg.audio = { src: fixed.files[idx] }; });
        }
        return list;
      };
      bindPlayback(root, segments, state, opts);
    },
    question: (q, set) => `<div class="qmeta"><span class="tag subj">Part ${part}</span>
      ${set.topic ? `<span class="tag">${esc(set.topic)}</span>` : ''}</div><p class="qtext">${esc(q.question)}</p>`,
    extra: (q, set, n, showFull) => choicesTr(q, { question: q.question_ja }) + (!showFull ? '' : `<details class="script-fold"><summary>スクリプト・訳を開く</summary><div class="point"><div class="pt">スクリプト</div>${
      set.lines.map(l => `<p class="en" style="font-weight:400;margin:4px 0"><b>${esc(set.speakers[l.s]?.name ?? '')}</b>　${esc(l.text)}</p>`).join('')}${
      set.translation_ja ? `<div class="pt" style="margin-top:12px">全文の訳</div>${lines(set.translation_ja)}` : ''}</div></details>`),
    reviewSource: set => `${playRow()}<details class="script-fold"><summary>スクリプト・訳を開く</summary>${bilingualPart34Html(set)}</details>`,
    reviewExtra: q => q.question_ja
      ? `<div class="point"><div class="pt">設問の訳</div><p class="tr qja">${esc(q.question_ja)}</p></div>` : '',
    genre: () => `Part ${part}`,
    summaryText: (set, q) => q.question,
  };
}

export const p3Options = makeOptions(3);
export const p4Options = makeOptions(4);

function makeRender(part, opts) {
  const kind = `p${part}`;
  return function (el, data) {
    const all = (data.part34 ?? []).filter(s => s.part === part);
    let topic = 'すべて';

    function home() {
      document.body.classList.remove('inquiz');
      if (!all.length) {
        el.innerHTML = `<div class="empty">問題データがありません。data/part34.json に追加してください。</div>`;
        return;
      }
      if (!speechSupported) {
        el.innerHTML = `<div class="empty">このブラウザは読み上げに対応していません。</div>`;
        return;
      }
      const qTotal = all.reduce((s, x) => s + x.questions.length, 0);
      const topics = ['すべて', ...new Set(all.map(s => s.topic).filter(Boolean))];
      const pool = () => topic === 'すべて' ? all : all.filter(s => s.topic === topic);
      const typeOptions = topics.map(t => ({
        value: t,
        label: t,
        count: all.reduce((sum, s) => sum + (t === 'すべて' || s.topic === t ? s.questions.length : 0), 0),
      }));
      el.innerHTML = `
        <div class="summary"></div>
        <p class="hint" style="margin-top:12px">${part === 3 ? '2人の会話を聞いて、設問に答えます。男女で声が変わります（端末の声の種類によって聞こえ方は変わります）。' : '1人の話（案内・留守番電話など）を聞いて、設問に答えます。'}</p>
        <button class="cta primary" id="startBtn"><b><span data-size></span>問を始める</b><span data-condition></span><i>→</i></button>`;
      addSetPractice(el, pool(), opts, home, qTotal, {
        options: typeOptions,
        value: topic,
        resetValue: 'すべて',
        onChange: v => { topic = v; home(); },
      });
      addSpeedPicker(el, '#startBtn');
    }
    home();
  };
}

export const renderPart3 = makeRender(3, p3Options);
export const renderPart4 = makeRender(4, p4Options);
