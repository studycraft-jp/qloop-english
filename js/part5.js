import { esc, addSinglePractice } from './quiz.js';

const blankText = s => String(s).replace(/-{3,}/g, '____');

export const p5Options = {
  kind: 'p5',
  // data-sizer は空所の幅を先に取るためのもの（いちばん長い選択肢の幅。css の .blank[data-sizer]）。
  question: q => `<div class="qmeta"><span class="tag subj">${esc(q.genre)}</span></div>
    <p class="qtext">${esc(q.sentence).replace(/-{3,}/g, `<span class="blank" data-sizer="${esc(q.choices.join('\n'))}">&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</span>`)}</p>`,
  extra: q => q.translation_ja
    ? `<div class="point"><div class="pt">全訳</div><p class="en">${esc(q.sentence.replace(/-{3,}/, q.choices[q.answer]))}</p><p class="tr">${esc(q.translation_ja)}</p></div>` : '',
  summaryText: q => blankText(q.sentence),
  summaryTag: q => q.genre,
};

export function renderPart5(el, data) {
  const all = data.part5;
  let genre = 'すべて';

  function home() {
    document.body.classList.remove('inquiz');
    if (!all.length) {
      el.innerHTML = `<div class="empty">問題データがありません。data/part5.json に追加してください。</div>`;
      return;
    }
    const genres = ['すべて', ...new Set(all.map(q => q.genre))];
    const pool = () => genre === 'すべて' ? all : all.filter(q => q.genre === genre);
    const typeOptions = genres.map(g => ({
      value: g,
      label: g,
      count: g === 'すべて' ? all.length : all.filter(q => q.genre === g).length,
    }));
    el.innerHTML = `
      <button class="cta primary" id="p5Start"><b><span data-size></span>問を始める</b><span data-condition></span><i>→</i></button>`;
    addSinglePractice(el, pool(), p5Options, home, all.length, undefined, {
      options: typeOptions,
      value: genre,
      resetValue: 'すべて',
      onChange: v => { genre = v; home(); },
    });
  }

  home();
}
