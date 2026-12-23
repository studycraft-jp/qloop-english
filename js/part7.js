import { addSetPractice } from './setquiz.js';
import { esc } from './quiz.js';
import { bilingualPart7Html } from './bilingual.js';

const FORMAT = { single: '1文書', double: '2文書', triple: '3文書' };

// From / To / Date のような「項目: 値」が続く行は、段落ごとの間をあけずにまとめる。
const FIELD = /^[A-Z][^:]{0,24}: \S.{0,60}$/;
const linesHtml = text => {
  const lines = text.split('\n');
  const field = lines.map(t => FIELD.test(t));
  return lines.map((t, i) => {
    const joined = field[i] && (field[i - 1] || field[i + 1]);
    return `<p${joined ? ` class="field${field[i + 1] ? '' : ' is-last'}"` : ''}>${esc(t)}</p>`;
  }).join('');
};

const docHtml = (p, label) => `<div class="doc">
  <p class="dh">${label ? `<b>${esc(label)}</b>　` : ''}${esc(p.docType)}${p.title ? `：${esc(p.title)}` : ''}</p>
  ${linesHtml(p.text)}</div>`;

export const p7Options = {
  kind: 'p7',
  title: set => `${set.passages.map(p => p.docType).join('＋')}：${set.passages[0].title ?? ''}`,
  stimulus: set => set.passages.map((p, i) => docHtml(p, set.passages.length > 1 ? `文書${i + 1}` : '')).join('<hr class="docsep">'),
  documents: set => set.passages.length > 1 ? set.passages.map(p => p.docType) : [],
  question: (q, set) => `<div class="qmeta"><span class="tag subj">${FORMAT[set.format] ?? '読解'}</span></div>
    <p class="qtext">${esc(q.question)}</p>`,
  extra: (q, set, n, showFull) => showFull && set.passages.some(p => p.translation_ja)
    ? `<details class="full-tr"><summary>全文の訳を見る</summary><div class="point">${set.passages.map((p, i) => p.translation_ja
        ? `${set.passages.length > 1 ? `<p class="dh"><b>文書${i + 1}</b>　${esc(p.docType)}</p>` : ''}<p class="tr">${esc(p.translation_ja)}</p>` : '').join('<hr class="docsep">')}</div></details>` : '',
  reviewSource: (set, { q }) => bilingualPart7Html(set, q?.evidence),
  reviewExtra: () => '',
  genre: (q, set) => `P7 ${FORMAT[set.format] ?? '読解'}`,
  summaryText: (set, q) => q.question,
};

export function renderPart7(el, data) {
  const all = data.part7 ?? [];
  let fmt = 'すべて';

  function home() {
    document.body.classList.remove('inquiz');
    if (!all.length) {
      el.innerHTML = `<div class="empty">問題データがありません。data/part7.json に追加してください。</div>`;
      return;
    }
    const qTotal = all.reduce((s, x) => s + x.questions.length, 0);
    const fmts = ['すべて', ...Object.keys(FORMAT).filter(f => all.some(s => s.format === f))];
    const label = f => f === 'すべて' ? f : FORMAT[f];
    const pool = () => fmt === 'すべて' ? all : all.filter(s => s.format === fmt);
    const typeOptions = fmts.map(f => ({
      value: f,
      label: label(f),
      count: all.reduce((sum, s) => sum + (f === 'すべて' || s.format === f ? s.questions.length : 0), 0),
    }));
    el.innerHTML = `
      <div class="summary"></div>
      <p class="hint" style="margin-top:12px">文書を読んで設問に答えます。「選択肢を開く」を押すと、A〜Dの文が出ます。</p>
      <button class="cta primary" id="p7Start"><b><span data-size></span>問を始める</b><span data-condition></span><i>→</i></button>`;
    addSetPractice(el, pool(), p7Options, home, qTotal, {
      options: typeOptions,
      value: fmt,
      resetValue: 'すべて',
      onChange: v => { fmt = v; home(); },
    });
  }

  home();
}
