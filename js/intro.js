// 開いたときの演出：ロード画面を閉じる、ヘッダー文字の動き、ホームの行を順に出す、読み込み中の骨組み。
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- 骨組み（スケルトン） ---------- */
const bar = (cls = '') => `<i class="sk ${cls}"></i>`;
const rows = n => `<i class="sk-row">${bar('sk-icon')}${bar('sk-line')}${bar('sk-num')}</i>`.repeat(n);
const SHAPES = {
  vocab: () => bar('sk-title') + bar('sk-ring') + bar('sk-button') + bar('sk-title') + rows(5),
  mock: () => bar('sk-title') + bar('sk-card') + bar('sk-button'),
  stats: () => `<i class="sk-cols">${bar('sk-stat').repeat(3)}</i>` + bar('sk-title') + bar('sk-card') + rows(3),
  list: () => bar('sk-button') + bar('sk-title') + rows(4),
};

export function skeleton(view, label) {
  return `<span class="sr-only">${label}</span><span class="skeleton" aria-hidden="true">${(SHAPES[view] ?? SHAPES.list)()}</span>`;
}

/* ---------- ホームの単語帳リスト ---------- */
let listShown = false;
export function staggerOnce(node) {
  if (!node || listShown) return;
  listShown = true;
  node.classList.add('stagger');
}

/* ---------- ヘッダーの文字 ---------- */
function animateBrand() {
  const brand = document.querySelector('.app-brand > span');
  if (!brand || reduced()) return;
  const text = brand.textContent;
  brand.setAttribute('aria-label', text);
  brand.replaceChildren(...[...text].map((char, i) => {
    const letter = document.createElement('i');
    letter.className = 'brand-letter';
    letter.setAttribute('aria-hidden', 'true');
    letter.style.animationDelay = `${i * 10}ms`;
    letter.textContent = char;
    return letter;
  }));
  // 出そろったら元の文字に戻す（字間を普段の表示と揃える）。
  setTimeout(() => {
    brand.textContent = text;
    brand.removeAttribute('aria-label');
  }, 400);
}

/* ---------- ロード画面 ---------- */
const MIN_SPLASH = 350; // 一瞬だけ光って消えないようにする最短時間
let closing = false;
export function hideSplash() {
  if (closing) return;
  closing = true;
  setTimeout(() => {
    const splash = document.getElementById('splash');
    document.body.classList.remove('splashing');
    animateBrand();
    if (!splash) return;
    splash.classList.add('leaving');
    setTimeout(() => splash.remove(), reduced() ? 0 : 200);
  }, Math.max(0, MIN_SPLASH - performance.now()));
}
