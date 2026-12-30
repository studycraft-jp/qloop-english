import { getSettings, setSettings } from './storage.js';

const fi = d => `<svg class="fi" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
export const ICON = {
  play: fi('<path d="M7 4.5v15L19.5 12z"/>'),
  stop: fi('<rect x="6" y="6" width="12" height="12" rx="1.5"/>'),
  spk: fi('<path d="M3 9v6h4l6 5.5v-17L7 9z"/><path class="w" d="M16 9a4 4 0 0 1 0 6M18.5 6a8 8 0 0 1 0 12"/>'),
};

const synth = window.speechSynthesis;
let voices = [];
let jaVoices = [];

function loadVoices() {
  if (!synth) return;
  const all = synth.getVoices();
  voices = all.filter(v => v.lang.toLowerCase().startsWith('en'));
  jaVoices = all.filter(v => v.lang.toLowerCase().startsWith('ja'));
}
if (synth) {
  loadVoices();
  synth.addEventListener?.('voiceschanged', loadVoices);
}

const sortLocalFirst = list => [...list].sort((a, b) => Number(!!b.localService) - Number(!!a.localService));

export function englishVoices() {
  loadVoices();
  const list = navigator.onLine ? voices : voices.filter(v => v.localService);
  return sortLocalFirst(list);
}

export function japaneseVoices() {
  loadVoices();
  const list = navigator.onLine ? jaVoices : jaVoices.filter(v => v.localService);
  return sortLocalFirst(list);
}

function preferLocalPool(available) {
  const local = available.filter(v => v.localService);
  return local.length ? local : available;
}

function pickVoice(lang) {
  // 端末内の音声（localService）を優先し、利用できない場合のみオンライン音声にフォールバックする。
  if (lang.startsWith('ja')) {
    const available = japaneseVoices();
    const savedJa = getSettings().jaVoice;
    if (savedJa) {
      const preferred = available.find(v => v.voiceURI === savedJa);
      if (preferred) return preferred;
    }
    const pool = preferLocalPool(available);
    return pool.find(v => /nanami/i.test(v.name))
      || pool.find(v => v.lang.replace('_', '-') === lang)
      || pool[0]
      || null;
  }
  const available = englishVoices();
  const savedUri = getSettings().part2Voice;
  if (savedUri) {
    const preferred = available.find(v => v.voiceURI === savedUri);
    if (preferred) return preferred;
  }
  const pool = preferLocalPool(available);
  return pool.find(v => v.lang.replace('_', '-') === lang) || pool[0] || null;
}

export const speechSupported = !!synth;
let cancelPending = null;
const AudioCtx = window.AudioContext || window.webkitAudioContext;
let audioCtx = null;
const audioBufferCache = new Map();
const LOAD_TIMEOUT = 10000;
const CACHE_MAX = 24; // 展開した音声は大きいので、最近使った分だけ残す
const VOCAB_CACHE_MAX = 9; // 単語のまとめファイルは長いので、さらに少なく

// iOSは、タップの中で一度読み上げておかないと、あとから（タップなしで）声を出せないことがある。
// 収録音声のあとに端末の読み上げを使う画面は、再生ボタンのタップから呼ぶ。
let speechPrimed = false;
export function unlockSpeech() {
  if (!synth || speechPrimed) return;
  try {
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    synth.speak(u);
    speechPrimed = true;
  } catch { /* 使えない端末はそのまま */ }
}

// ボタンのタップの中で呼ぶ。マナーモードでも収録音声が聞こえるように、再生用の扱いにする（iOS 16.4以降）。
export function unlockAudio() {
  if (!AudioCtx) return;
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* 未対応の端末はそのまま */ }
  if (!audioCtx) audioCtx = new AudioCtx();
  if (audioCtx.state !== 'running') audioCtx.resume().catch(() => {});
}

// 音を出せる状態にする。iOSは画面を離れた後などに再開の返事が来ないことがあるので、
// 待ちすぎず作り直す（次の再生から新しいものを使う）。
async function ensureRunning() {
  if (!AudioCtx) return false;
  const fresh = !audioCtx || audioCtx.state !== 'running';
  if (!audioCtx) audioCtx = new AudioCtx();
  const ctx = audioCtx;
  if (ctx.state !== 'running') await Promise.race([ctx.resume().catch(() => {}), wait(1500)]);
  if (ctx.state !== 'running') {
    if (audioCtx === ctx) { audioCtx = null; ctx.close?.().catch(() => {}); }
    return false;
  }
  if (fresh) await wait(120);
  return true;
}

// 読み込みと展開は、音を出せる状態でなくてもできる。ここで再開を待つと読み込みが止まる。
async function getDecodedAudio(fullUrl) {
  if (!AudioCtx) return null;
  if (!audioCtx) audioCtx = new AudioCtx();
  if (!audioBufferCache.has(fullUrl)) {
    // 電波が弱いと応答が返らないことがあるので、期限を過ぎたら失敗にする。
    const abort = new AbortController();
    let timer;
    const limit = new Promise((_, reject) => {
      timer = setTimeout(() => { abort.abort(); reject(new Error('timeout')); }, LOAD_TIMEOUT);
    });
    const load = fetch(fullUrl, { cache: 'no-cache', signal: abort.signal })
      .then(res => (res.ok ? res.arrayBuffer() : Promise.reject(new Error('fetch failed'))))
      .then(buf => audioCtx.decodeAudioData(buf));
    const promise = Promise.race([load, limit])
      .finally(() => clearTimeout(timer))
      .catch(err => { audioBufferCache.delete(fullUrl); throw err; });
    audioBufferCache.set(fullUrl, promise);
  }
  const buffer = audioBufferCache.get(fullUrl);
  audioBufferCache.delete(fullUrl);
  audioBufferCache.set(fullUrl, buffer);
  const vocab = [...audioBufferCache.keys()].filter(k => k.includes('/audio/vocab/'));
  if (vocab.length > VOCAB_CACHE_MAX) audioBufferCache.delete(vocab[0]);
  if (audioBufferCache.size > CACHE_MAX) audioBufferCache.delete(audioBufferCache.keys().next().value);
  return buffer;
}

// 収録音声の長さ（秒）。先に読み込んでもおくので、続けて流すときの途切れも減る。
// clip は { src, start?, end? }。1ファイルに何語も入っているときは、その区間の長さ。
export async function clipSeconds(clip) {
  if (!clip?.src) return null;
  try {
    const buffer = await getDecodedAudio(new URL(clip.src, location.href).href);
    return buffer ? (clip.end ?? buffer.duration) - (clip.start ?? 0) : null;
  } catch { return null; }
}

function playAudioClip(src, start, end, { rate } = {}) {
  return new Promise(resolve => {
    if (!AudioCtx || !src) return resolve(false);
    cancelPending?.();
    const fullUrl = new URL(src, location.href).href;
    let source = null;
    let done = false;
    function finish(ok) {
      if (done) return;
      done = true;
      if (source) {
        source.onended = null;
        try { source.stop(); } catch { /* already stopped */ }
        source.disconnect();
        source = null;
      }
      if (cancelPending === cancel) cancelPending = null;
      resolve(ok);
    }
    function cancel() { finish(false); }
    cancelPending = cancel;

    getDecodedAudio(fullUrl).then(async buffer => {
      if (done || !buffer || !await ensureRunning() || done) return finish(false);
      const speed = Math.min(2, Math.max(0.5, rate ?? getSettings().rate));
      source = audioCtx.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = speed;
      source.connect(audioCtx.destination);
      source.onended = () => finish(true);
      if (start == null && end == null) {
        source.start(0);
      } else {
        const offset = Math.max(0, Math.min(start ?? 0, buffer.duration));
        const duration = Math.max(0.05, Math.min(end ?? buffer.duration, buffer.duration) - offset);
        source.start(0, offset, duration);
      }
    }).catch(() => finish(false));
  });
}

// ボタンのタップから呼ぶこと（iOSの制限）。終了時に resolve する Promise を返す。
export function speak(text, { rate, lang = 'en-US', voice, pitch } = {}) {
  return new Promise(resolve => {
    if (!synth) return resolve(false);
    cancelPending?.();
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang;
    u.rate = rate ?? getSettings().rate;
    const v = voice && (navigator.onLine || voice.localService) ? voice : pickVoice(lang);
    if (v) u.voice = v;
    if (pitch) u.pitch = pitch;
    // 一部の端末では読み上げ開始に失敗してもイベントが届かない。
    let timeout;
    function finish(ok) {
      if (cancelPending !== cancel) return;
      clearTimeout(timeout);
      u.onstart = u.onend = u.onerror = null;
      cancelPending = null;
      resolve(ok);
    }
    function cancel() {
      finish(false);
    }
    cancelPending = cancel;
    function arm(ms) {
      clearTimeout(timeout);
      timeout = setTimeout(() => {
        if (cancelPending !== cancel) return;
        finish(false);
        synth.cancel();
      }, ms);
    }
    arm(8000);
    u.onstart = () => arm(Math.max(15000, text.length * 350 / u.rate));
    u.onend = () => finish(true);
    u.onerror = () => finish(false);
    try { synth.speak(u); } catch { finish(false); }
  });
}

// 中断時は発話間の待ち時間にある読み上げも打ち切る。
let sequence = 0;
let playing = 0;
let onPlayingChange = null;
const wait = ms => new Promise(r => setTimeout(r, ms));
export const isPlaying = () => playing !== 0 && playing === sequence;

export function stopSpeech() {
  sequence++;
  cancelPending?.();
  synth?.cancel();
  onPlayingChange?.();
}

// ---- 速度 ----
// 段階切替は「設定の読み上げ速度」を1.0倍として掛ける。0.75倍は従来の遅め（0.65）とほぼ同じ速さ。
export const SPEEDS = [0.75, 1, 1.25];
export const speedLabel = f => `${f === 1 ? '1.0' : f}倍`;
export const normalizeSpeed = f => (SPEEDS.includes(f) ? f : 1);
export function scaledRate(factor) {
  const r = getSettings().rate * normalizeSpeed(factor);
  return Math.min(2, Math.max(0.5, Math.round(r * 100) / 100));
}

// segments: [{ text, lang?, voice?, pitch?, gap?, optional? }]  optional の文は読めなくても先へ進む
// rate は数値か関数（関数なら文ごとに読み直すので、再生中の速度変更が次の文から効く）。
// from〜to を読み、loop なら止めるまで繰り返す。
// 戻り値: true=最後まで再生、false=再生できなかった、null=途中で止めた
export async function playSegments(segments, { rate, from = 0, to = segments.length - 1, loop = false, onStart, alive } = {}) {
  const token = ++sequence;
  if (!segments.length || from > to) return false;
  playing = token;
  onPlayingChange?.();
  try {
    const audioUrls = [...new Set(segments.slice(from, to + 1).map(s => s.audio?.src).filter(Boolean))];
    if (audioUrls.length && AudioCtx) {
      unlockAudio();
      await Promise.allSettled(audioUrls.map(src => getDecodedAudio(new URL(src, location.href).href)));
      if (token !== sequence) return null;
    }
    do {
      for (let k = from; k <= to; k++) {
        if (token !== sequence) return null;
        if (alive && !alive()) { if (token === sequence) stopSpeech(); return null; }
        const s = segments[k];
        onStart?.(k);
        const r = typeof rate === 'function' ? rate() : rate;
        let ok = false;
        if (s.audio) {
          ok = await playAudioClip(s.audio.src, s.audio.start, s.audio.end, { rate: r });
          if (token !== sequence) return null;
        }
        if (!ok) {
          ok = await speak(s.text, { rate: r, lang: s.lang, voice: s.voice, pitch: s.pitch });
          if (token !== sequence) return null;
        }
        if (!ok && !s.optional) return false;
        await wait(s.gap ?? 500);
      }
      if (loop) await wait(700);
    } while (loop && token === sequence);
    return token === sequence ? true : null;
  } finally {
    if (playing === token) playing = 0;
    onPlayingChange?.();
  }
}

export const sequenceSegments = (texts, labels = []) =>
  texts.map((text, k) => ({ text, label: labels[k] ?? `${k + 1}`, gap: 500 }));

// 選択肢などを順に読む（間に少し間を置く）
export function speakSequence(texts, opts = {}) {
  return playSegments(sequenceSegments(texts), opts);
}

// ---- 会話の読み上げ（話者ごとに声を変える） ----
const FEMALE = /samantha|karen|victoria|susan|zira|moira|fiona|tessa|allison|ava\b|jenny|aria|serena|kate|catherine|hazel|libby|sonia|natasha|female/i;
const MALE = /alex|daniel|david|mark|fred|aaron|guy\b|george|james|tom\b|oliver|ryan|rishi|arthur|eddy|\bmale/i;

// speakers: [{ name, gender:'female'|'male' }] → 各話者の { voice, pitch }
// 端末に合う声があればそれを使い、なければ声の高さを変えて区別する
export function assignVoices(speakers) {
  const available = englishVoices();
  if (speakers.length === 1) {
    const savedUri = getSettings().part2Voice;
    const preferred = savedUri && available.find(v => v.voiceURI === savedUri);
    if (preferred) return [{ voice: preferred, pitch: 1 }];
  }
  const base = preferLocalPool(available);
  const used = new Set();
  return speakers.map((sp, i) => {
    const re = sp.gender === 'female' ? FEMALE : MALE;
    const pool = base.filter(v => re.test(v.name));
    const fresh = pool.find(v => !used.has(v)) || pool[0];
    let voice = fresh;
    if (!voice) voice = base.find(v => !used.has(v) && !(sp.gender === 'female' ? MALE : FEMALE).test(v.name)) || base[i % Math.max(1, base.length)] || null;
    if (voice) used.add(voice);
    return { voice, pitch: sp.gender === 'female' ? 1.15 : 0.85 };
  });
}

// lines: [{ s: 話者の番号, text }]
const WHO = { female: '女性', male: '男性' };
export function dialogueSegments(lines, speakers) {
  const vs = assignVoices(speakers);
  const several = speakers.length > 1;
  return lines.map((ln, k) => {
    const who = several ? WHO[speakers[ln.s]?.gender] : '';
    return { text: ln.text, ...(vs[ln.s] ?? vs[0]), gap: 350, label: `${k + 1}文目${who ? `（${who}）` : ''}` };
  });
}

export function speakDialogue(lines, speakers, { rate } = {}) {
  return playSegments(dialogueSegments(lines, speakers), { rate });
}

// 英文を文ごとに分ける（区間リピート用）。敬称や略語の直後では分けない。
const ABBR = /\b(?:Mr|Mrs|Ms|Dr|St|Prof|a\.m|p\.m)\.$/i;
export const splitSentences = text => {
  const s = String(text ?? '');
  return s.replace(/([.?!]["')]?)\s+(?=[A-Z0-9"'(])/g, (match, punct, offset) =>
    ABBR.test(s.slice(0, offset + punct.length)) ? match : `${punct}\n`
  ).split('\n').map(x => x.trim()).filter(Boolean);
};

const speedButtons = selected => SPEEDS.map(f =>
  `<button type="button" class="speed-btn" data-speed="${f}" aria-pressed="${f === selected}">${speedLabel(f)}</button>`).join('');

// 速度の段階切替（0.75／1.0／1.25倍）。onChange(倍率) で保存先を決める。
export function speedControl(selected, label = '速度', showNote = false) {
  return `<div class="speed-wrap"><div class="speed" role="group" aria-label="${label}"><span>${label}</span>${speedButtons(normalizeSpeed(selected))}</div>${showNote ? '<span class="hint speed-note">選んだ速度は次の問題にも引き継がれます</span>' : ''}</div>`;
}
export function bindSpeedControl(root, onChange) {
  root.querySelectorAll('.speed-btn').forEach(b => b.onclick = () => {
    const f = Number(b.dataset.speed);
    root.querySelectorAll('.speed-btn').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    onChange(f);
  });
}

// リスニング問題の再生欄。中身は bindPlayback が作る。
export const playRow = () => '<div class="playrow"></div>';

const listeningSpeed = () => normalizeSpeed(getSettings().listeningSpeed);

// 再生位置の棒。会話の1人の発言などを1区切りにし、その長さに合わせて幅を変える。
// 選択肢を読む音声（(A)(B)…）は、長さが手がかりにならないよう同じ幅にする。
const isChoiceLabel = label => /^\([A-D]\)$/.test(label ?? '');
const trackHtml = segments => {
  const even = segments.some(s => isChoiceLabel(s.label));
  return `<div class="play-track" aria-hidden="true">${segments.map(s =>
    `<span style="flex-grow:${even ? 1 : Math.max(12, s.text.length)}"><i></i></span>`).join('')}</div>`;
};
// 1区切りのおおよその秒数。次に移るまでの目安に使うだけなので、少し長めに見積もる。
const roughSeconds = (segment, rate) => Math.max(1.2, segment.text.length / 13 / (rate || 1));

// getSegments() は [{ text, label, voice?, pitch?, gap? }] を返す。
// state は問題または会話ごとに共有する（本番モードの1回再生）。復習・見返しでは渡さない。
export function bindPlayback(root, getSegments, state, { onSkip, solving = false } = {}) {
  const row = root.querySelector('.playrow');
  const segments = getSegments();
  const choices = segments.some(s => isChoiceLabel(s.label));
  const options = segments.map((s, k) => `<option value="${k}">${s.label ?? k + 1}</option>`).join('');
  row.innerHTML = `
    <div class="play-main">
      <button type="button" class="btn primary play-btn" data-act="play"><span class="eq" aria-hidden="true"><i></i><i></i><i></i></span><span class="play-label">${ICON.play}再生</span></button>
      <button type="button" class="btn" data-act="skip" hidden>採点せずスキップ</button>
      ${solving ? '' : '<button type="button" class="btn" data-act="repeat" aria-expanded="false">区間リピート</button>'}
    </div>
    ${solving ? '' : `${speedControl(listeningSpeed(), '速度')}
    <div class="repeat-panel" hidden>
      <label>開始<select data-from>${options}</select></label>
      <label>終了<select data-to>${options}</select></label>
      <button type="button" class="btn sm" data-act="loop">くり返し再生</button>
      <p class="hint">選んだ区間を、止めるまでくり返します。</p>
    </div>`}
    ${trackHtml(segments)}
    <div class="play-pos"><span data-pos aria-hidden="true"></span>
      <button type="button" class="btn sm" data-act="back" hidden>1つもどる</button></div>
    <span class="hint play-status" role="status"></span>`;
  const backBtn = row.querySelector('[data-act="back"]');
  const posText = row.querySelector('[data-pos]');
  const cells = [...row.querySelectorAll('.play-track span')];
  const playBtn = row.querySelector('[data-act="play"]');
  const skipBtn = row.querySelector('[data-act="skip"]');
  const repeatBtn = row.querySelector('[data-act="repeat"]');
  const loopBtn = row.querySelector('[data-act="loop"]');
  const panel = row.querySelector('.repeat-panel');
  const from = row.querySelector('[data-from]');
  const to = row.querySelector('[data-to]');
  const status = row.querySelector('.play-status');
  if (to) to.value = String(segments.length - 1);
  const progress = state ?? {};
  let mode = '';
  let generation = 0;
  const rate = () => scaledRate(listeningSpeed());
  const view = root.closest?.('.view') ?? root;
  const viewActive = () => view.isConnected && (!view.classList.contains('view') || view.classList.contains('active'));

  function render() {
    if (!row.isConnected) return;
    if (!isPlaying()) mode = '';
    const active = mode || (state?.used && isPlaying() ? 'play' : '');
    playBtn.classList.toggle('is-playing', !!active && isPlaying());
    playBtn.querySelector('.play-label').innerHTML = active === 'play' ? (state ? '再生中…' : `${ICON.stop}停止`)
      : progress.failed ? `${ICON.play}再試行` : state?.used ? '再生済み' : progress.finished ? `${ICON.play}もう一度` : `${ICON.play}再生`;
    if (loopBtn) loopBtn.innerHTML = active === 'loop' ? `${ICON.stop}停止` : 'くり返し再生';
    playBtn.disabled = !!state?.used || active === 'loop';
    skipBtn.hidden = !progress.failed || !onSkip;
    if (repeatBtn) repeatBtn.hidden = !!state;
    if (state && panel) panel.hidden = true;
    status.classList.toggle('audio-error', !!progress.failed);
    if (progress.failed) status.textContent = '音声を再生できませんでした。端末の音声設定を確認して再試行するか、採点せずスキップできます。';
    else if (active) status.textContent = active === 'loop' ? '区間リピート中' : '';
    else status.textContent = state ? (state.used ? '本番モードの再生は1回です。' : '本番モードでは1回だけ再生できます。') : '';
    paintTrack(active);
  }
  // いまどこかを、棒と文字の両方で示す。止めたときは、止めた所に印を残す。
  function paintTrack(active) {
    const k = progress.index ?? -1;
    const done = progress.finished && !active;
    cells.forEach((cell, i) => {
      const now = !!active && i === k;
      cell.classList.toggle('is-done', done || (k >= 0 && i < k));
      cell.classList.toggle('is-here', !done && !active && i === k);
      if (cell.classList.contains('is-now') === now && (!now || cell.dataset.at === String(progress.at))) return;
      cell.classList.remove('is-now');
      if (!now) return;
      cell.dataset.at = String(progress.at);
      const fill = cell.firstElementChild;
      fill.style.animationDuration = `${roughSeconds(segments[i], rate())}s`;
      fill.style.animationDelay = `${(progress.at - performance.now()) / 1000}s`;
      void fill.offsetWidth;
      cell.classList.add('is-now');
    });
    const label = segments[k]?.label ?? '';
    posText.textContent = done ? '最後まで再生しました'
      : k < 0 ? (choices ? '' : `全${segments.length}区切り`)
      : isChoiceLabel(label) ? `${label[1]} の文${active ? 'を再生中' : 'で停止'}`
      : choices ? `${label}${active ? 'を再生中' : 'で停止'}`
      : `${k + 1} / ${segments.length} ${active ? 'を再生中' : 'で停止'}`;
    backBtn.hidden = !!state;
    backBtn.disabled = k < 0 || active === 'loop' || (k === 0 && !active && !done);
  }
  onPlayingChange = render;

  async function run(nextMode, opts) {
    const current = ++generation;
    // 問題を開いたあとに音声の一覧が届いていれば、ここで収録音声に切り替える。
    getSegments().forEach((s, k) => { if (s.audio) segments[k].audio = s.audio; });
    mode = nextMode;
    progress.failed = false;
    progress.finished = false;
    progress.index = opts.from ?? 0;
    progress.at = performance.now();
    if (state) state.used = true;
    const result = await playSegments(segments, {
      rate, alive: () => viewActive() && (!!state || row.isConnected), ...opts,
      onStart(k) { progress.index = k; progress.at = performance.now(); (state?.render ?? render)(); }
    }).catch(() => false);
    if (current !== generation) return;
    progress.failed = result === false;
    if (result) progress.finished = true;
    if (state && progress.failed) state.used = false;
    (state?.render ?? render)();
  }
  function start() {
    if (state?.used) return;
    if (mode === 'play') return stopSpeech();
    return run('play', {});
  }
  // 聞き取れなかったら1つ前から聞き直す。最後まで聞いたあとは、最後の区切りをもう一度。
  function back() {
    if (state) return;
    const k = progress.index ?? 0;
    const from = progress.finished && !isPlaying() ? segments.length - 1 : Math.max(0, k - 1);
    return run('play', { from });
  }
  function loop() {
    if (mode === 'loop') return stopSpeech();
    let a = Number(from.value), b = Number(to.value);
    if (a > b) { [a, b] = [b, a]; from.value = String(a); to.value = String(b); }
    run('loop', { from: a, to: b, loop: true });
  }
  if (state) state.render = render;
  playBtn.onclick = start;
  backBtn.onclick = back;
  skipBtn.onclick = () => { stopSpeech(); onSkip?.(); };
  if (loopBtn) loopBtn.onclick = loop;
  if (repeatBtn) repeatBtn.onclick = () => {
    panel.hidden = !panel.hidden;
    repeatBtn.setAttribute('aria-expanded', String(!panel.hidden));
    if (panel.hidden && mode === 'loop') stopSpeech();
  };
  bindSpeedControl(row, f => setSettings({ listeningSpeed: f }));
  render();
}
