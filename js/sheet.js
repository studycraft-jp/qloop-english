// 下から出る確認と、何もない時の画面
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const nil = (title, text = '', button = '') => `<div class="nil"><svg class="nil-art" viewBox="0 0 160 120" width="170" height="128" aria-hidden="true" fill="none" stroke="var(--navy)" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><circle cx="80" cy="60" r="52" fill="var(--navy-soft)" stroke="none"/><circle cx="72" cy="52" r="28" fill="var(--surface)"/><path d="M92 74l24 24" stroke-width="9"/><path d="M60 50h24M60 62h14" stroke-width="3"/></svg><b>${esc(title)}</b>${text ? `<p>${esc(text)}</p>` : ''}${button}</div>`;

// 消す前などの確認。「はい」なら true。背景・Esc・やめる は false。
export function ask({ title, text = '', ok = '削除する' }) {
  return new Promise(resolve => {
    const d = document.createElement('dialog');
    d.className = 'sheet bsheet';
    d.setAttribute('aria-label', title);
    d.innerHTML = `<div class="sheet-panel"><i class="grab" aria-hidden="true"></i><div class="warnic" aria-hidden="true">!</div>
      <p class="ask-t">${esc(title)}</p>${text ? `<p class="ask-x">${esc(text)}</p>` : ''}
      <button type="button" class="btn wide btnd" value="ok">${esc(ok)}</button><button type="button" class="btn wide" value="no" autofocus>やめる</button></div>`;
    d.onclick = e => {
      const b = e.target.closest('button');
      if (b) d.close(b.value); else if (e.target === d) d.close('no');
    };
    d.onclose = () => { d.remove(); resolve(d.returnValue === 'ok'); };
    document.body.append(d);
    d.showModal();
  });
}
