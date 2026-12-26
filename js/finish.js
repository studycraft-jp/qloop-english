// 今日の単語が終わったあとの画面。数字は js/vocab.js の finish() が渡す。
const n = x => Number(x).toLocaleString('ja-JP');

const title = d => (d.extra ? `あと${n(d.total)}語も終わり！` : '今日の分終わり！');
const top = d => `<div class="vd-top"><button class="vd-undo" id="vUndo" type="button" ${d.canUndo ? '' : 'disabled'}>${d.undoIcon}1つ戻す</button></div>`;
const buttons = d => `${d.more ? `<button class="btn primary" id="vMore" type="button">${d.more}</button>` : ''}<button class="btn" id="vDone" type="button">戻る</button>`;
const feedback = '<div class="feedback-inline" id="vDoneFeedback"></div>';

// 語数を大きく見せて、すぐ下のボタンで続ける
export function finishHtml(d) {
  const all = d.tally.know + d.tally.unsure || 1, know = d.tally.know / all * 100;
  const arc = (from, len, cls) => (len > 0 ? `<circle class="${cls}" cx="70" cy="70" r="62" pathLength="100" stroke-dasharray="${len} ${100 - len}" stroke-dashoffset="${-from}" transform="rotate(-90 70 70)"/>` : '');
  return `<div class="vdone">${top(d)}
    <div class="vd-mid"><div class="vd-ring" role="img" aria-label="この回は${d.total}語。覚えた${d.tally.know}語、チェック${d.tally.unsure}語">
        <svg viewBox="0 0 140 140" aria-hidden="true">${arc(0, know, 'ok')}${arc(know, 100 - know, 'ng')}</svg><p><b>${n(d.total)}</b>語</p></div>
      <div role="status"><h2>${title(d)}</h2>${d.days ? `<p class="vd-sub">連続 ${n(d.days)}日・今日 ${n(d.count)}語</p>` : ''}</div>
      <p class="vd-counts"><span class="ok">覚えた <b>${d.tally.know}</b></span><span class="ng">チェック <b>${d.tally.unsure}</b></span></p>
      <div class="vd-buttons">${buttons(d)}</div>
      ${feedback}</div></div>`;
}
