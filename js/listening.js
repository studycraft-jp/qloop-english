import { choicesTr } from './trhtml.js';
import { esc, addSinglePractice } from './quiz.js';
import { speechSupported, bindPlayback, playRow, splitSentences, speak, scaledRate, englishVoices, playSegments, stopSpeech, unlockAudio, ICON } from './speech.js';
import { getSettings, setSettings } from './storage.js';
import { bilingualPart2Html } from './bilingual.js';

const TALK_LABEL = '短い会話・アナウンス練習';
const TYPES = { '応答': 'response', [TALK_LABEL]: 'talk' };
const TYPE_NAME = { response: '応答問題', talk: TALK_LABEL };
const LETTERS = 'ABCD';

const GAPS = [500, 800, 1200];
const choiceGap = () => {
  const gap = getSettings().part2Gap;
  return GAPS.includes(gap) ? gap : 500;
};
const selectedVoice = () => englishVoices().find(v => v.voiceURI === getSettings().part2Voice);

let audioMap = {};
let audioMapPromise = null;
function loadAudioMap() {
  if (!audioMapPromise) {
    audioMapPromise = fetch('data/part2-audio.json', { cache: 'no-cache' })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))))
      .then(m => { audioMap = m && typeof m === 'object' ? m : {}; return audioMap; })
      .catch(() => { audioMapPromise = null; return audioMap; }); // 失敗したら、次に使うときに読み直す
  }
  return audioMapPromise;
}
loadAudioMap();

// Part 2 の開始画面を離れたら試聴と音声一覧の監視を終了する。
class Part2SoundCheck extends HTMLElement {
  connectedCallback() {
    this.innerHTML = `<details class="practice-settings"><summary>音声テスト</summary>
      <div class="chips" style="margin-top:8px">
        <button type="button" class="btn sm" data-fixed>固定音声の例を聞く</button>
        <button type="button" class="btn sm" data-sample>端末の読み上げを試す（1.0倍）</button>
      </div>
      <p class="hint">本番の練習は収録済みの固定音声を優先します（オフライン時など取得できない場合は端末の読み上げを使います）。</p>
      <label class="word-range">端末の英語の声<select data-voice></select></label>
      <p class="hint" data-voice-note></p>
      <label class="word-range">A・B・Cの間隔<select data-gap></select></label>
      <div class="chips" style="margin-top:8px">
        <button type="button" class="btn sm" data-choices>選択肢の間隔を試す</button>
        <button type="button" class="btn sm" data-stop>停止</button>
      </div>
      <p class="hint" role="status"></p></details>`;
    const voice = this.querySelector('[data-voice]');
    const voiceNote = this.querySelector('[data-voice-note]');
    const gap = this.querySelector('[data-gap]');
    const status = this.querySelector('[role="status"]');
    const updateVoiceNote = () => {
      const list = englishVoices();
      const chosen = selectedVoice();
      const hasLocal = list.some(v => v.localService);
      if (chosen && !chosen.localService) {
        voiceNote.textContent = 'オンライン音声が選ばれています。読み上げ対象の英文がブラウザ／OSの音声提供元へ送信されることがあります。';
      } else if (!chosen && list.length && !hasLocal) {
        voiceNote.textContent = '端末内の英語音声が見つからないため、オンライン音声が使われることがあります（読み上げ対象の英文が音声提供元へ送信される可能性があります）。';
      } else {
        voiceNote.textContent = '端末内の音声を優先して読み上げます。オンライン音声を選ぶと、読み上げ対象の英文がブラウザ／OSの音声提供元へ送信されることがあります。';
      }
    };
    const refresh = () => {
      voice.replaceChildren(new Option('端末内音声を優先（自動選択）', ''));
      for (const v of englishVoices()) {
        const kind = v.localService ? '端末内' : 'オンライン';
        voice.add(new Option(`${v.name}（${v.lang}・${kind}）`, v.voiceURI));
      }
      voice.value = selectedVoice()?.voiceURI ?? '';
      updateVoiceNote();
    };
    this.events = new AbortController();
    const options = { signal: this.events.signal };
    window.speechSynthesis.addEventListener?.('voiceschanged', refresh, options);
    window.addEventListener('online', refresh, options);
    window.addEventListener('offline', refresh, options);
    refresh();
    for (const ms of GAPS) gap.add(new Option(`${ms / 1000}秒`, String(ms)));
    gap.value = String(choiceGap());
    const stop = () => {
      stopSpeech();
      status.textContent = '';
    };
    voice.onchange = () => { stop(); setSettings({ part2Voice: voice.value }); updateVoiceNote(); };
    gap.onchange = () => { stop(); setSettings({ part2Gap: Number(gap.value) }); };
    const preview = async texts => {
      stop();
      status.textContent = '再生中';
      const segments = texts.map((text, i) => ({
        text, voice: selectedVoice(), gap: i < texts.length - 1 ? choiceGap() : 0,
      }));
      const ok = await playSegments(segments, { rate: 1 });
      if (ok !== null) status.textContent = ok ? '再生しました。' : '再生できませんでした。端末の音声設定を確認してください。';
    };
    this.querySelector('[data-fixed]').onclick = async () => {
      stop();
      unlockAudio();
      status.textContent = '固定音声を確認しています…';
      const map = await loadAudioMap();
      const first = Object.values(map).find(v => Array.isArray(v?.files) && v.files[0]);
      if (!first) {
        status.textContent = navigator.onLine
          ? '固定音声を読み込めませんでした。端末の読み上げをお試しください。'
          : 'オフライン環境では固定音声を再生できません。保存済み教材は端末の読み上げで練習できます。';
        return;
      }
      status.textContent = '固定音声を再生中';
      const ok = await playSegments([{ text: 'The meeting starts at nine.', audio: { src: first.files[0] }, gap: 0 }], { rate: 1 });
      if (ok !== null) {
        status.textContent = ok
          ? '固定音声を再生しました。'
          : (navigator.onLine ? '固定音声を再生できませんでした。端末の読み上げをお試しください。' : 'オフライン環境では固定音声を再生できません。端末の読み上げをお試しください。');
      }
    };
    this.querySelector('[data-sample]').onclick = () => preview(['The meeting starts at nine.']);
    this.querySelector('[data-choices]').onclick = () => preview(['A. This morning.', 'B. In the office.', 'C. With my team.']);
    this.querySelector('[data-stop]').onclick = stop;
    this.querySelector('details').ontoggle = e => { if (!e.target.open) stop(); };
  }

  disconnectedCallback() {
    this.events.abort();
    stopSpeech();
  }
}
customElements.define('part2-sound-check', Part2SoundCheck);

export const lsOptions = {
  kind: 'ls',
  hideChoices: q => q.readChoices,
  question: q => `<div class="qmeta"><span class="tag subj">${TYPE_NAME[q.type]}</span></div>
    ${playRow()}
    <p class="qtext">${esc(q.question)}</p>`,
  bind: (root, q, state, opts) => {
    const segments = () => {
      loadAudioMap();
      // 会話・アナウンスは文ごとに区切って、区間リピートで選べるようにする。
      const parts = q.type === 'talk' ? splitSentences(q.script) : [q.script];
      const list = parts.map((text, k) => ({
        text, voice: selectedVoice(), gap: k === parts.length - 1 ? 500 : 250,
        label: q.type === 'talk' ? `${k + 1}文目` : '問いかけ',
      }));
      if (q.readChoices) q.choices.forEach((c, k) => list.push({ text: `${LETTERS[k]}. ${c}`, label: `(${LETTERS[k]})`, voice: selectedVoice(), gap: k < q.choices.length - 1 ? choiceGap() : 0 }));
      const fixed = audioMap[q.id];
      if (Array.isArray(fixed?.files) && fixed.files.length === list.length) {
        list.forEach((seg, idx) => { seg.audio = { src: fixed.files[idx] }; });
      } else if (fixed?.file && Array.isArray(fixed.segments) && fixed.segments.length === list.length) {
        list.forEach((seg, idx) => { seg.audio = { src: fixed.file, ...fixed.segments[idx] }; });
      }
      return list;
    };
    bindPlayback(root, segments, state, opts);
  },
  extra: q => {
    const lines = q.type === 'talk' ? splitSentences(q.script) : [q.script];
    const quick = speechSupported ? `<div class="script-actions">
      <button type="button" class="btn sm" data-p2play="prompt">${ICON.play}問いだけ</button>
      ${q.readChoices ? '<button type="button" class="btn sm" data-p2play="answer">${ICON.play}正解の応答だけ</button>' : ''}
      <button type="button" class="btn sm" data-p2toggle="en" aria-pressed="false">英文を隠す</button>
      ${q.script_ja ? '<button type="button" class="btn sm" data-p2toggle="ja" aria-pressed="false">和訳を隠す</button>' : ''}
    </div>` : '';
    const lineHtml = lines.map((line, idx) => speechSupported
      ? `<button type="button" class="script-line" data-line="${idx}" title="タップしてこの文を再生">${esc(line)}</button>`
      : `<p class="en">${esc(line)}</p>`).join('');
    return `<details class="script-fold"><summary>スクリプト・訳を開く</summary><div class="point p2-script"><div class="pt">スクリプト${speechSupported ? '（文をタップして再生）' : ''}</div>${quick}<div class="script-en">${lineHtml}</div>${q.script_ja ? `<p class="tr script-ja">${esc(q.script_ja)}</p>` : ''}<span class="hint p2-audio-err" role="status"></span></div></details>${choicesTr(q, { question: q.type === 'talk' ? q.question_ja : '' })}`;
  },
  reviewSource: q => `${playRow()}<details class="script-fold"><summary>スクリプト・訳を開く</summary>${bilingualPart2Html(q, speechSupported)}</details>`,
  reviewQuestion: q => `<div class="qmeta"><span class="tag subj">${TYPE_NAME[q.type]}</span></div>
    <p class="qtext">${esc(q.question)}</p>`,
  reviewExtra: q => q.type === 'talk' && q.question_ja
    ? `<div class="point"><div class="pt">設問の訳</div><p class="tr qja">${esc(q.question_ja)}</p></div>` : '',
  afterAnswer: (root, q) => {
    const box = root.querySelector('.p2-script');
    if (!box) return;
    const err = box.querySelector('.p2-audio-err');
    const lines = q.type === 'talk' ? splitSentences(q.script) : [q.script];
    // from 番目から texts を順に読む。from は収録音声の番号で、文のあとに選択肢が続く。
    async function say(texts, from) {
      if (err) { err.textContent = ''; err.classList.remove('audio-error'); }
      const fixed = audioMap[q.id];
      const segs = texts.map((text, k) => {
        const seg = { text, voice: selectedVoice(), gap: k < texts.length - 1 ? 250 : 0 };
        if (Array.isArray(fixed?.files) && fixed.files[from + k]) {
          seg.audio = { src: fixed.files[from + k] };
        } else if (fixed?.file && fixed.segments?.[from + k]) {
          seg.audio = { src: fixed.file, ...fixed.segments[from + k] };
        }
        return seg;
      });
      const ok = await playSegments(segs, { rate: scaledRate(getSettings().listeningSpeed) });
      if (ok === false && err) {
        err.textContent = '音声を再生できませんでした。端末の音声設定を確認して再度お試しください。';
        err.classList.add('audio-error');
      }
    }
    box.querySelector('[data-p2play="prompt"]')?.addEventListener('click', () => say(lines, 0));
    box.querySelector('[data-p2play="answer"]')?.addEventListener('click', () => say([q.choices[q.answer]], lines.length + q.answer));
    // 訳と並べた行は、収録音声の区切り（1文ずつ）と合わないことがあるので、文字の位置で対応する文を探す。
    const size = text => text.replace(/\s+/g, '').length;
    let at = 0;
    box.querySelectorAll('.script-line').forEach(btn => {
      const start = at, end = at += size(btn.textContent);
      let pos = 0;
      const hit = lines.map((_, k) => k).filter(k => {
        const from = pos;
        pos += size(lines[k]);
        return from < end && pos > start;
      });
      btn.onclick = () => say(hit.map(k => lines[k]), hit[0]);
    });
    box.querySelectorAll('[data-p2toggle]').forEach(btn => {
      btn.onclick = () => {
        const isEn = btn.dataset.p2toggle === 'en';
        const hidden = btn.getAttribute('aria-pressed') !== 'true';
        btn.setAttribute('aria-pressed', String(hidden));
        const biBody = box.querySelector('.bi-script-body');
        if (biBody) {
          biBody.classList.toggle(isEn ? 'is-hide-en' : 'is-hide-ja', hidden);
        } else {
          const target = isEn ? box.querySelector('.script-en') : box.querySelector('.script-ja');
          target?.classList.toggle('is-hidden-text', hidden);
        }
        btn.textContent = isEn
          ? (hidden ? '英文を表示' : '英文を隠す')
          : (hidden ? '和訳を表示' : '和訳を隠す');
      };
    });
  },
  summaryText: q => q.script,
  summaryTag: q => TYPE_NAME[q.type],
};

export function renderListening(el, data) {
  const all = data.listening;
  let typeLabel = '応答';

  function home() {
    document.body.classList.remove('inquiz');
    if (!all.length) {
      el.innerHTML = `<div class="empty">問題データがありません。data/listening.json に追加してください。</div>`;
      return;
    }
    if (!speechSupported) {
      el.innerHTML = `<div class="empty">このブラウザは読み上げに対応していません。</div>`;
      return;
    }
    const pool = () => TYPES[typeLabel] ? all.filter(q => q.type === TYPES[typeLabel]) : all;
    const typeOptions = Object.entries(TYPES).map(([t, v]) => ({
      value: t,
      label: t,
      count: v ? all.filter(q => q.type === v).length : all.length,
    }));
    el.innerHTML = `
      <part2-sound-check></part2-sound-check>
      <button class="cta primary" id="lsStart"><b><span data-size></span>問を始める</b><span data-condition></span><i>→</i></button>`;
    addSinglePractice(
      el,
      pool(),
      lsOptions,
      home,
      all.length,
      () => { if (typeLabel !== '応答') { typeLabel = '応答'; home(); } },
      {
        options: typeOptions,
        value: typeLabel,
        resetValue: '応答',
        demo: typeLabel === TALK_LABEL ? 'talk' : 'ls',
        onChange: v => { typeLabel = v; home(); },
      }
    );
  }

  home();
}
