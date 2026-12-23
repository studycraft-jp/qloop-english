import { addSetPractice } from './setquiz.js';
import { esc, linesHtml } from './quiz.js';
import { bilingualPart6Html } from './bilingual.js';


// 本文の [1]〜[4] を、現在の空所（強調）・他の空所（番号だけ）・解答済み（正解の文）に置き換える
const passageHtml = (set, ctx) => linesHtml(set.passage, line => esc(line).replace(/\[(\d)\]/g, (_, d) => {
  const n = +d;
  if (ctx.filled[n]) return `<mark class="fill">${esc(ctx.filled[n])}</mark>`;
  return `<span class="gap ${n === ctx.n ? 'cur' : ''}">${n}</span>`;
}));

export const p6Options = {
  kind: 'p6',
  title: set => `${set.docType}：${set.title}`,
  // 解答中は見出しの段を置かないので、題名を本文の先頭に入れる。
  stimulus: (set, ctx) => `<div class="doc">${ctx.answered ? '' : `<p class="dh">${esc(set.docType)}：${esc(set.title)}</p>`}${passageHtml(set, ctx)}</div>`,
  question: (q, set, n) => `<div class="qmeta"><span class="tag subj">${esc(q.kind)}</span></div>
    <p class="qtext">空所 <b>${n}</b> に入る最も適切なものを選びましょう。</p>`,
  extra: (q, set, n, showFull) => showFull && set.translation_ja
    ? `<div class="point"><div class="pt">全文の訳</div><p class="tr">${esc(set.translation_ja)}</p></div>` : '',
  reviewSource: (set, { filled, n }) => bilingualPart6Html(set, filled, n),
  reviewExtra: () => '',
  genre: q => `P6 ${q.kind}`,
  summaryText: (set, q, n) => `空所 ${n}（${q.kind}）`,
};

export function renderPart6(el, data) {
  const all = data.part6 ?? [];
  let docType = 'すべて';

  function home() {
    document.body.classList.remove('inquiz');
    if (!all.length) {
      el.innerHTML = `<div class="empty">問題データがありません。data/part6.json に追加してください。</div>`;
      return;
    }
    const qTotal = all.reduce((s, x) => s + x.questions.length, 0);
    const types = ['すべて', ...new Set(all.map(s => s.docType))];
    const pool = () => docType === 'すべて' ? all : all.filter(s => s.docType === docType);
    const typeOptions = types.map(t => ({
      value: t,
      label: t,
      count: all.reduce((sum, s) => sum + (t === 'すべて' || s.docType === t ? s.questions.length : 0), 0),
    }));
    el.innerHTML = `
      <div class="summary"></div>
      <p class="hint" style="margin-top:12px">文書の空所に入る語句・文を選びます。1文書に空所が4つあります。「選択肢を開く」を押すと、A〜Dの語句や文が出ます。</p>
      <button class="cta primary" id="p6Start"><b><span data-size></span>問を始める</b><span data-condition></span><i>→</i></button>`;
    addSetPractice(el, pool(), p6Options, home, qTotal, {
      options: typeOptions,
      value: docType,
      resetValue: 'すべて',
      onChange: v => { docType = v; home(); },
    });
  }

  home();
}
