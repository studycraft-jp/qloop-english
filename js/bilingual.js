import { esc } from './quiz.js';
import { ICON } from './speech.js';

const ABBR_RE = /\b(Mr|Mrs|Ms|Dr|Prof|Jr|Sr|St|No|vs|etc|Inc|Ltd|Co|Corp|Dept|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec|a\.m|p\.m|U\.S|U\.K|e\.g|i\.e)\./gi;
const DOT_TOKEN = '\uE000';
const B_START = '\uE001';
const B_MID = '\uE002';
const B_END = '\uE003';

export function splitEnSentences(text) {
  const raw = String(text ?? '').trim();
  if (!raw) return [];
  let s = raw
    .replace(ABBR_RE, m => m.replace(/\./g, DOT_TOKEN))
    .replace(/(\d)\.(\d)/g, `$1${DOT_TOKEN}$2`)
    .replace(/([A-Za-z0-9_-])\.([A-Za-z0-9_-]+@|[A-Za-z0-9_-]+\.(?:com|org|net|edu|gov|example|jp|co|uk))/gi,
      m => m.replace(/\./g, DOT_TOKEN));
  const parts = s.split(/(?<=[.!?]["”’')\]]*\uE003?)\s+(?=[A-Z"'“‘(\[\d\uE001])/);
  return parts.map(p => p.replaceAll(DOT_TOKEN, '.').trim()).filter(Boolean);
}

export function splitJaSentences(text) {
  const raw = String(text ?? '').trim();
  if (!raw) return [];
  return raw.split(/(?<=[。！？?][」』）\)]*)\s*/).map(p => p.trim()).filter(Boolean);
}

export function alignBilingual(enText, jaText) {
  const en = String(enText ?? '').trim();
  const ja = String(jaText ?? '').trim();
  if (!en) return [];
  if (!ja) {
    return en.split('\n').map(l => l.trim()).filter(Boolean).flatMap(p =>
      splitEnSentences(p).map(sent => ({ en: sent, ja: '' }))
    );
  }
  const enParas = en.split('\n').map(l => l.trim()).filter(Boolean);
  const jaParas = ja.split('\n').map(l => l.trim()).filter(Boolean);

  if (enParas.length === jaParas.length && enParas.length > 0) {
    const pairs = [];
    for (let i = 0; i < enParas.length; i++) {
      const es = splitEnSentences(enParas[i]);
      const js = splitJaSentences(jaParas[i]);
      if (es.length === js.length && es.length > 0) {
        for (let k = 0; k < es.length; k++) pairs.push({ en: es[k], ja: js[k] });
      } else {
        pairs.push({ en: enParas[i], ja: jaParas[i] });
      }
    }
    return pairs;
  }

  const allEn = enParas.flatMap(splitEnSentences);
  const allJa = jaParas.flatMap(splitJaSentences);
  if (allEn.length === allJa.length && allEn.length > 0) {
    return allEn.map((sent, k) => ({ en: sent, ja: allJa[k] }));
  }

  return [{ en: enParas.join('\n'), ja: jaParas.join('\n') }];
}

function renderEnWithBlanksAndEvidence(enText, activeBlank, evidence) {
  const hasBlanks = enText.includes(B_START);
  let html = esc(enText);
  if (hasBlanks) {
    const re = new RegExp(`${B_START}(\\d+)${B_MID}([\\s\\S]*?)${B_END}`, 'g');
    html = html.replace(re, (_, num, body) => {
      const active = Number(num) === activeBlank;
      return `<mark class="fill${active ? ' is-active-blank' : ''}" data-blank="${num}">${body}</mark>`;
    });
  } else if (evidence) {
    const escapedEv = esc(evidence);
    const idx = html.indexOf(escapedEv);
    if (idx >= 0) {
      html = html.slice(0, idx) + `<mark class="evidence-mark">${escapedEv}</mark>` + html.slice(idx + escapedEv.length);
    }
  }
  return html.replace(/\n/g, '<br>');
}

function pairMatchesEvidence(enText, activeBlank, evidenceClauses) {
  if (activeBlank && enText.includes(`${B_START}${activeBlank}${B_MID}`)) return true;
  if (!evidenceClauses.length) return false;
  const plain = enText.replace(new RegExp(`${B_START}\\d+${B_MID}|${B_END}`, 'g'), '');
  const norm = s => s.toLowerCase().replace(/\s+/g, ' ').trim();
  const normPlain = norm(plain);
  return evidenceClauses.some(c => plain.includes(c) || normPlain.includes(norm(c)));
}

export function bilingualPassageHtml(enText, jaText, opts = {}) {
  const { blanks = null, activeBlank = null, evidence = '', headerHtml = '' } = opts;
  let source = String(enText ?? '');
  if (blanks) {
    source = source.replace(/\[(\d+)\]/g, (m, d) => {
      const n = Number(d);
      return blanks[n] != null ? `${B_START}${n}${B_MID}${blanks[n]}${B_END}` : m;
    });
  }
  const ev = typeof evidence === 'string' ? evidence.trim() : '';
  const pairs = alignBilingual(source, jaText);
  let evClauses = ev ? [ev] : [];
  if (ev && !pairs.some(({ en }) => pairMatchesEvidence(en, null, evClauses))) {
    const splitEv = ev.split(/\s*(?:\.{3}|…|\/|;)\s*|(?<=[.!?])\s+/)
      .map(s => s.trim())
      .filter(s => s.length >= 10);
    if (splitEv.length) evClauses = splitEv;
  }
  const body = pairs.map(({ en, ja }) => {
    const hit = pairMatchesEvidence(en, activeBlank, evClauses);
    const markTarget = evClauses.find(c => en.includes(c)) || ev;
    const enHtml = renderEnWithBlanksAndEvidence(en, activeBlank, hit ? markTarget : '');
    const jaHtml = ja ? `<p class="bi-ja">${esc(ja).replace(/\n/g, '<br>')}</p>` : '';
    return `<div class="bi-pair${hit ? ' evidence-hit' : ''}"><p class="bi-en">${enHtml}</p>${jaHtml}</div>`;
  }).join('');
  return `<div class="bi-doc">${headerHtml}${body}</div>`;
}

export function bilingualPart6Html(set, filled, activeBlank = null) {
  const header = `<p class="dh">${esc(set.docType)}${set.title ? `：${esc(set.title)}` : ''}</p>`;
  return bilingualPassageHtml(set.passage, set.translation_ja, {
    blanks: filled,
    activeBlank,
    headerHtml: header,
  });
}

export function bilingualPart7Html(set, evidence = '') {
  return set.passages.map((p, i) => {
    const label = set.passages.length > 1 ? `<b>文書${i + 1}</b>　` : '';
    const header = `<p class="dh">${label}${esc(p.docType)}${p.title ? `：${esc(p.title)}` : ''}</p>`;
    return bilingualPassageHtml(p.text, p.translation_ja, { evidence, headerHtml: header });
  }).join('<hr class="docsep">');
}

export function bilingualPart34Html(set) {
  const isDialogue = set.part === 3;
  if (isDialogue && Array.isArray(set.lines)) {
    const jaTurns = String(set.translation_ja ?? '').split('／').map(s => s.trim()).filter(Boolean);
    if (jaTurns.length === set.lines.length) {
      const blocks = set.lines.map((line, idx) => {
        const speaker = set.speakers?.[line.s]?.name ?? '';
        const jaClean = jaTurns[idx].replace(/^[^：:]{1,12}[：:]\s*/, '');
        const pairs = alignBilingual(line.text, jaClean);
        const inner = pairs.map(({ en, ja }) =>
          `<div class="bi-pair"><p class="bi-en">${esc(en)}</p>${ja ? `<p class="bi-ja">${esc(ja)}</p>` : ''}</div>`
        ).join('');
        return `<div class="bi-turn">${speaker ? `<div class="bi-speaker">${esc(speaker)}</div>` : ''}${inner}</div>`;
      }).join('');
      return `<div class="bi-doc bi-dialogue">${blocks}</div>`;
    }
  }
  const enFull = Array.isArray(set.lines) ? set.lines.map(l => l.text).join('\n') : '';
  return bilingualPassageHtml(enFull, set.translation_ja);
}

export function bilingualPart2Html(q, speechSupported) {
  const pairs = alignBilingual(q.script, q.script_ja);
  let lineIdx = 0;
  const rows = pairs.map(({ en, ja }) => {
    const idx = lineIdx++;
    const enHtml = speechSupported
      ? `<button type="button" class="script-line bi-en" data-line="${idx}" title="タップしてこの文を再生">${esc(en)}</button>`
      : `<p class="bi-en">${esc(en)}</p>`;
    const jaHtml = ja ? `<p class="bi-ja script-ja-line">${esc(ja)}</p>` : '';
    return `<div class="bi-pair">${enHtml}${jaHtml}</div>`;
  }).join('');
  const quick = speechSupported ? `<div class="script-actions">
    <button type="button" class="btn sm" data-p2play="prompt">${ICON.play}問いだけ</button>
    ${q.readChoices ? '<button type="button" class="btn sm" data-p2play="answer">${ICON.play}正解の応答だけ</button>' : ''}
    <button type="button" class="btn sm" data-p2toggle="en" aria-pressed="false">英文を隠す</button>
    ${q.script_ja ? '<button type="button" class="btn sm" data-p2toggle="ja" aria-pressed="false">和訳を隠す</button>' : ''}
  </div>` : '';
  return `<div class="p2-script bi-doc">${quick}<div class="bi-script-body">${rows}</div><span class="hint p2-audio-err" role="status"></span></div>`;
}

export function bilingualMockSourceHtml(group, part, activeBlank = null) {
  if (part === 3) {
    const enTurns = String(group.source ?? '').split(' / ').map(s => s.trim()).filter(Boolean);
    const jaTurns = String(group.translation ?? '').split(/／|\n/).map(s => s.trim()).filter(Boolean);
    if (enTurns.length === jaTurns.length && enTurns.length > 0) {
      const speakers = ['話者 A', '話者 B'];
      const blocks = enTurns.map((enTurn, idx) => {
        const pairs = alignBilingual(enTurn, jaTurns[idx]);
        const inner = pairs.map(({ en, ja }) =>
          `<div class="bi-pair"><p class="bi-en">${esc(en)}</p>${ja ? `<p class="bi-ja">${esc(ja)}</p>` : ''}</div>`
        ).join('');
        return `<div class="bi-turn"><div class="bi-speaker">${speakers[idx % 2]}</div>${inner}</div>`;
      }).join('');
      return `<div class="bi-doc bi-dialogue">${blocks}</div>`;
    }
    return bilingualPassageHtml(enTurns.join('\n'), jaTurns.join('\n'));
  }
  if (part === 6) {
    const blanks = {};
    (group.questions ?? []).forEach((q, k) => { blanks[k + 1] = q.choices[q.answer].en; });
    return bilingualPassageHtml(group.source, group.translation, { blanks, activeBlank });
  }
  return bilingualPassageHtml(group.source, group.translation);
}

export function setSplitMode(active) {
  document.body.classList.toggle('in-split-review', !!active);
  if (active) window.scrollTo(0, 0);
}

export function scrollSourceToEvidence(root, instant = false) {
  const source = root.querySelector('.split-source');
  const hit = source?.querySelector('.evidence-hit');
  if (!source || !hit) return;
  const sourceRect = source.getBoundingClientRect();
  const hitRect = hit.getBoundingClientRect();
  // 文字サイズを変えていると、画面上の長さと scrollTop の長さがそろわないので、比で直す。
  const scale = sourceRect.height / source.offsetHeight || 1;
  const targetTop = source.scrollTop + (hitRect.top - sourceRect.top) / scale - Math.max(0, source.clientHeight - hitRect.height / scale) / 2;
  source.scrollTo({ top: Math.max(0, targetTop), behavior: instant ? 'auto' : 'smooth' });
}
