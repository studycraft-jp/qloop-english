// 始める前の画面の上に出す「動くお手本」。Partごとに、何を聞いて（読んで）何を押すのかを絵で見せる。
// 音は出さない（再生の部品を読み込まない）。はじめて開いたPartだけ自動で2回動き、次からは止まった絵にする。
import { load, update } from './storage.js';

const SEEN = 'ui.demoSeen';
const LETTERS = ['A', 'B', 'C', 'D'];
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const wave = n => `<span class="demo-wave">${'<i></i>'.repeat(n)}</span>`;
const answers = list => `<div class="demo-answers">${list.map(t => `<span>${t}</span>`).join('')}</div>`;
const bubble = (side, name, n) => `<div class="demo-bubble is-${side}">${name}${wave(n)}</div>`;

// caption は読み上げソフトにも使う。answer は緑にする答えの位置。
const DEMOS = {
  p1: { caption: '写真を見ながら、4つの文を聞く', answer: 2,
    body: `<img src="img/p1/ph004.jpg" alt="">${wave(9)}${answers(LETTERS)}` },
  ls: { caption: '質問と、3つの返事を聞く', answer: 0,
    body: bubble('left', '質問', 12) + bubble('right', '返事', 8) + answers(LETTERS.slice(0, 3)) },
  talk: { caption: '短い話を聞いて、設問に答える', answer: 1,
    body: bubble('wide', '話', 22) + answers(LETTERS) },
  p3: { caption: '2人の会話を聞いて、設問に答える', answer: 2,
    body: bubble('left', '女性', 12) + bubble('right', '男性', 12) + answers(LETTERS) },
  p4: { caption: '1人の話を聞いて、設問に答える', answer: 2,
    body: bubble('wide', '案内', 22) + answers(LETTERS) },
  p5: { caption: '空いた所に入る語を選ぶ', answer: 1,
    body: `<p class="demo-sentence">The new policy will be <u></u> implemented.</p>${answers(['gradual', 'gradually', 'graduate'])}` },
  p6: { caption: '4つの空所を、順に埋める', answer: 1,
    body: `<div class="demo-page"><i></i><div><i></i><b>1</b><i></i></div><div><b>2</b><i></i><b>3</b></div><div><i></i><i></i><b>4</b></div></div>${answers(LETTERS)}` },
  p7: { caption: '答えの書いてある所を、文書で探す', answer: 1,
    body: `<div class="demo-page"><i style="width:40%"></i><i></i><i style="width:92%"></i><i data-found></i><i style="width:80%"></i><i style="width:60%"></i></div>${answers(LETTERS)}` },
};
const P5_WORD = 'gradually';
const P6_FILL = [1, 3, 2, 1];

export const markDemoSeen = key => { if (load(SEEN, {})[key] !== 1) update(SEEN, {}, seen => ({ ...seen, [key]: 1 })); };

export function addDemo(el, key) {
  const { caption, body, answer } = DEMOS[key];
  // 動きを減らす設定では、押しても変わらないのでボタンにしない。
  const still = reduced();
  const box = document.createElement(still ? 'div' : 'button');
  box.className = 'demo';
  box.dataset.demo = key;
  if (still) box.setAttribute('role', 'img');
  else box.type = 'button';
  box.setAttribute('aria-label', `お手本：${caption}${still ? '' : '。押すと動きます'}`);
  el.prepend(box);

  const $ = selector => box.querySelector(selector);
  const $$ = (selector, root = box) => [...root.querySelectorAll(selector)];
  let timers = [];
  const stop = () => { timers.forEach(clearTimeout); timers = []; };
  // 画面を離れたら、残りの動きは進めない。
  const later = (ms, fn) => timers.push(setTimeout(() => (box.isConnected ? fn() : stop()), ms));
  const animate = (node, frames, duration, options = {}) =>
    node.animate?.(frames, { duration, easing: 'cubic-bezier(.2,.8,.2,1)', ...options });
  const draw = () => { box.innerHTML = `<span class="demo-caption">${caption}</span>${body}`; };
  const fillWord = () => { const gap = $('.demo-sentence u'); gap.textContent = P5_WORD; gap.className = 'is-filled'; return gap; };
  const fillGap = i => { const gap = $$('.demo-page b')[i]; gap.textContent = LETTERS[P6_FILL[i]]; gap.className = 'is-filled'; return gap; };
  const light = k => $$('.demo-answers span').forEach((node, i) => node.classList.toggle('is-lit', i === k));

  function finish() {
    draw();
    if (key === 'p5') fillWord();
    if (key === 'p6') P6_FILL.forEach((_, i) => fillGap(i));
    $('[data-found]')?.classList.add('is-found');
    $$('.demo-answers span')[answer].classList.add('is-right');
    if (!still) box.insertAdjacentHTML('beforeend', '<span class="demo-again"><span>もう一度</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.5-5.8M4 4v5h5"/></svg></span>');
  }

  function play(left) {
    draw();
    box.insertAdjacentHTML('beforeend', '<i class="demo-finger"></i>');
    const finger = $('.demo-finger'), choices = $$('.demo-answers span'), bubbles = $$('.demo-bubble');
    // 文字サイズの設定（zoom）で画面上の大きさが変わっていても、箱の中の位置に直す。
    const scale = () => box.getBoundingClientRect().width / box.offsetWidth || 1;
    const speak = (node, ms, delay = 0) => $$('.demo-wave i', node).forEach((bar, i) =>
      animate(bar, [{ transform: 'scaleY(.25)' }, { transform: 'scaleY(1)' }, { transform: 'scaleY(.35)' }], 320,
        { iterations: Math.round(ms / 320), delay: delay + i * 40, easing: 'ease-in-out' }));
    const press = (node, at, fn) => {
      later(at, () => {
        const a = box.getBoundingClientRect(), b = node.getBoundingClientRect(), z = scale();
        const x = (b.left - a.left + b.width / 2) / z - 16, y = (b.top - a.top + b.height / 2) / z - 12;
        animate(finger, [
          { opacity: 0, transform: `translate(${x + 24}px,${y + 30}px)` },
          { opacity: 1, transform: `translate(${x}px,${y}px)`, offset: .5 },
          { opacity: 1, transform: `translate(${x}px,${y}px) scale(.7)`, offset: .75 },
          { opacity: 0, transform: `translate(${x}px,${y}px)` }], 640);
      });
      later(at + 480, fn);
    };
    const again = () => {
      markDemoSeen(key);
      if (left > 1) play(left - 1); else finish();
    };

    if (key === 'p5') {
      const word = choices[answer];
      press(word, 500, () => {
        word.classList.add('is-right');
        const gap = fillWord(), a = word.getBoundingClientRect(), b = gap.getBoundingClientRect(), z = scale();
        animate(gap, [{ transform: `translate(${(a.left + a.width / 2 - b.left - b.width / 2) / z}px,${(a.top - b.top) / z}px)` }, { transform: 'none' }], 340);
      });
      later(2700, again);
      return;
    }
    if (key === 'p6') {
      P6_FILL.forEach((k, i) => {
        later(300 + i * 620, () => light(k));
        later(560 + i * 620, () => animate(fillGap(i), [{ transform: 'translateY(26px) scale(1.3)', opacity: .2 }, { transform: 'none', opacity: 1 }], 220));
      });
      later(3900, again);
      return;
    }
    let end;
    if (key === 'p1') {
      speak(box, 2400, 200);
      choices.forEach((_, i) => later(200 + i * 600, () => light(i)));
      end = 2700;
    } else if (key === 'ls') {
      bubbles[1].style.opacity = .25;
      speak(bubbles[0], 900, 200);
      later(1200, () => { bubbles[1].style.opacity = 1; speak(bubbles[1], 1500); });
      choices.forEach((_, i) => later(1200 + i * 520, () => light(i)));
      end = 2800;
    } else if (key === 'p3') {
      bubbles[1].style.opacity = .25;
      speak(bubbles[0], 960, 200);
      later(1250, () => { bubbles[0].style.opacity = .4; bubbles[1].style.opacity = 1; speak(bubbles[1], 960); });
      later(2350, () => { bubbles[0].style.opacity = 1; });
      end = 2400;
    } else if (key === 'p7') {
      $$('.demo-page i').forEach((line, i) => animate(line, [{ opacity: .35 }, { opacity: 1 }], 240, { delay: i * 160 }));
      later(1200, () => {
        const found = $('[data-found]');
        found.classList.add('is-found');
        animate(found, [{ transform: 'scaleX(0)', transformOrigin: 'left' }, { transform: 'none', transformOrigin: 'left' }], 380);
      });
      end = 1900;
    } else {
      speak(box, 1900, 200);
      end = 2200;
    }
    later(end - 60, () => light(-1));
    press(choices[answer], end, () => {
      choices[answer].classList.add('is-right');
      animate(choices[answer], [{ transform: 'scale(.85)' }, { transform: 'none' }], 200);
    });
    later(end + 1700, again);
  }

  // 別のタブへ移ったときは、見えない所で動かし続けない。
  box.closest('.view')?.addEventListener('view-leave', stop, { once: true });
  if (!still) box.onclick = () => { stop(); play(2); };
  if (still || load(SEEN, {})[key] === 1) finish(); else play(2);
  return box;
}
