import { getSolved, getSettings } from './storage.js';
import { stopSpeech } from './speech.js';
import { choiceBadgeHtml, choiceJaHtml, answerReason, answerTime, questionTools, readingHtml, readingLayout, shortChoices, bindQuizExit, createPracticeTimer, esc, shuffle, showResults, partialNotice, singlePartialNotice, addQuestionFlag, addPracticeGroups, saveAnswer, warnUnsaved, afterPause } from './quiz.js';
import { setSplitMode, scrollSourceToEvidence } from './bilingual.js';

const LETTERS = 'ABCD';

export function setQuestions(sets) {
  return sets.flatMap(set => set.questions.map((q, k) => ({
    set, q, n: k + 1, id: `${set.id}-${k + 1}`,
  })));
}

export function addSetPractice(el, sets, options, onExit, total, typeFilter) {
  addPracticeGroups(el, setQuestions(sets), options.kind, total, (questions, count) => {
    const grouped = new Map();
    for (const item of questions) {
      if (!grouped.has(item.set)) grouped.set(item.set, []);
      grouped.get(item.set).push(item.id);
    }
    // 指定数に届く組み合わせを先に探す。各資料は一度だけ選ぶ。
    const target = Math.min(count, questions.length);
    const solved = getSolved();
    // 「新規」で前回の続きがあるときは、途中まで解いた資料から再開する。
    const unfinished = set => grouped.get(set).length < set.questions.length &&
      grouped.get(set).every(id => !solved[id]);
    const candidates = shuffle(grouped.keys()).sort((a, b) => Number(unfinished(b)) - Number(unfinished(a)));
    const plans = new Map([[0, []]]);
    for (const set of candidates) {
      const size = grouped.get(set).length;
      for (let n = target; n >= size; n--) {
        if (!plans.has(n) && plans.has(n - size)) plans.set(n, [...plans.get(n - size), set]);
      }
      if (plans.has(target)) break;
    }
    const selected = plans.get(Math.max(...plans.keys()));
    const onlyIds = new Set(selected.flatMap(set => grouped.get(set)));
    if (onlyIds.size < target) {
      const rest = candidates.filter(set => !selected.includes(set));
      // 端数は未解答の設問を優先し、空所を先頭から順に進める。
      const set = rest.find(s => grouped.get(s).some(id => !solved[id])) ?? rest[0];
      const ids = grouped.get(set);
      const next = [...ids.filter(id => !solved[id]), ...ids.filter(id => solved[id])];
      next.slice(0, target - onlyIds.size).forEach(id => onlyIds.add(id));
      selected.push(set);
    }
    runSetQuiz(el, { ...options, practice: true, sets: selected, onlyIds, onExit });
  }, undefined, typeFilter);
}

// 作り直した画面に、前の設問の再生欄（再生中の状態ごと）を戻す。
function keepPlayer(el, player) {
  el.querySelector('.playrow').replaceWith(player);
  // 戻すと棒の動きが最初からになるので、経過した分だけ進める
  const cell = player.querySelector('.play-track .is-now');
  if (cell) cell.firstElementChild.style.animationDelay = `${(Number(cell.dataset.at) - performance.now()) / 1000}s`;
}

// セット問題（1つの文書／音声に複数の設問）の共通部品。Part 3・4・6・7 で使う。
// 途中では選択肢を選ぶだけにし、全設問に答えたあとまとめて採点・対訳つき上下（大画面では左右）分割解説を表示する。
export function runSetQuiz(el, opts) {
  const { sets, kind, onlyIds, title, stimulus, bind, question, hideChoices, extra, reviewSource, reviewExtra, genre, review = false, onExit } = opts;
  const items = setQuestions(sets)
    .filter(it => !onlyIds || onlyIds.has(it.id));

  const groups = [];
  for (const it of items) {
    if (!groups.length || groups[groups.length - 1].set !== it.set) {
      groups.push({ set: it.set, items: [it] });
    } else {
      groups[groups.length - 1].items.push(it);
    }
  }

  let groupIdx = 0, skipped = 0, stimOpen = true;
  const reading = kind === 'p6' || kind === 'p7';
  // Part 6・7 の選択肢は開いて始める。閉じたら、次の設問や文書へ進んでも、この演習の間はそのままにする。
  let choicesOpen = true;
  // 今回出さない既習の空所だけ事前に補う。再出題する設問の答えは伏せる。
  const solved = getSolved();
  const filled = {};
  for (const set of sets) {
    const answers = filled[set.id] = {};
    set.questions.forEach((q, k) => {
      const id = `${set.id}-${k + 1}`;
      if (onlyIds && !onlyIds.has(id) && solved[id]) answers[k + 1] = q.choices[q.answer];
    });
  }
  const results = [];
  const timer = createPracticeTimer(kind, opts.practice);
  const once = opts.practice && bind && getSettings().listeningExamMode === true;
  document.body.classList.add('inquiz');
  setSplitMode(false);
  window.scrollTo(0, 0);

  const leave = () => {
    timer?.stop();
    stopSpeech();
    setSplitMode(false);
    document.body.classList.remove('inquiz');
    onExit();
    window.scrollTo(0, 0);
  };
  const ctxOf = (it, answered) => ({ n: it.n, filled: filled[it.set.id] ?? {}, answered });

  function showGroup() {
    setSplitMode(false);
    if (groupIdx >= groups.length) return showResults(el, results, opts, leave, timer, skipped);
    const { set, items: group } = groups[groupIdx];
    const drafts = Array(group.length).fill(null);
    const durations = Array(group.length).fill(0);
    const answeredBeforeSet = results.length + skipped; // スキップした分も番号に数える
    let qIdx = 0;
    let passageScroll = 0;
    const playback = once ? {} : null;
    // 練習では、同じ音声の設問を移っても再生欄を作り直さず、再生を続ける
    let playerReady = false;
    window.scrollTo(0, 0);

    function saveScroll() {
      const sb = el.querySelector('.stimbody');
      if (sb) passageScroll = sb.scrollTop;
    }

    function showQuestion(idx) {
      qIdx = idx;
      const it = group[qIdx], { q, n } = it;
      const hidden = hideChoices?.(q, set);
      const globalIdx = answeredBeforeSet + qIdx;
      const rem = items.length - globalIdx - 1;
      const answeredCount = drafts.filter(d => d !== null).length;
      const unitLabel = bind ? 'この音声の設問' : 'この文書の設問';
      const qLabelPrefix = kind === 'p6' ? '空所' : '設問';
      const isLast = qIdx === group.length - 1;
      const allDrafted = drafts.every(d => d !== null);
      const pillLabel = (num, done) => `${qLabelPrefix}${num}、${done ? '解答済み' : '未解答'}`;
      const waiting = isLast && !allDrafted;
      // Part 6・7 は本文を広くとるため、案内は「ほかに未解答があって採点できない」ときだけ出す。
      const hintHidden = reading && !(isLast && drafts.some((d, k) => d === null && k !== qIdx));
      const stimHtml = stimulus(set, ctxOf(it, false));
      // この組で作ったものだけを残す（直前の組の解説画面の再生欄は使わない）
      const keptPlayer = playerReady && !playback ? el.querySelector('.playrow') : null;

      const pillsHtml = group.length > 1 ? `
        <div class="set-progress-pills${group.length > 4 ? ' is-many' : ''}" role="navigation" aria-label="このセットの設問">
          ${group.map((gItem, k) => {
            const done = drafts[k] !== null;
            return `<button type="button" class="set-pill${done ? ' is-answered' : ''}" data-qidx="${k}" aria-label="${pillLabel(gItem.n, done)}" ${k === qIdx ? 'aria-current="step"' : ''}><span class="pill-word">${qLabelPrefix}</span>${gItem.n}</button>`;
          }).join('')}
        </div>` : '';

      const actionInner = group.length > 1
        ? `<div class="in two">
            <button type="button" class="btn" id="qPrev" ${qIdx === 0 ? 'disabled' : ''}>前の設問</button>
            <button type="button" class="btn primary" id="qNext" ${isLast ? (allDrafted ? '' : 'disabled') : (drafts[qIdx] === null ? 'disabled' : '')}>${isLast ? '採点する' : '次の設問へ'}</button>
          </div>`
        : `<div class="in">
            <button type="button" class="btn primary wide" id="qNext" ${drafts[0] === null ? 'disabled' : ''}>採点する</button>
          </div>`;

      el.innerHTML = `
        <div class="qbar">
          <button class="btn sm exit-button" id="qExit">終了</button>
          <span class="cnt">全体 ${globalIdx + 1}/${items.length}（残り${rem}問）</span>
          <div class="prog"><span style="width:${(answeredBeforeSet + answeredCount) / items.length * 100}%"></span></div>
        </div>
        ${reading ? `<div class="read-fit${pillsHtml ? ' has-pills' : ''}">${readingHtml(stimHtml, pillsHtml)}` : `<details class="stim" ${stimOpen ? 'open' : ''}>
          <summary><span>${esc(title(set))}</span><small>${unitLabel} ${qIdx + 1}/${group.length}</small></summary>
          <div class="stimbody">${stimHtml}</div>
        </details>${pillsHtml}`}
        <div class="qcard">${question(q, set, n)}</div>
        <ul class="choices${reading && shortChoices(q.choices) ? ' is-short' : ''}"${reading ? ' id="readChoices"' : ''}>${q.choices.map((c, k) => `<li><button class="choice" data-k="${k}" aria-pressed="${drafts[qIdx] === k}">
          <span class="key">${LETTERS[k]}</span><span class="ctext">${hidden ? '—' : esc(c)}</span></button></li>`).join('')}</ul>
        <p class="hint set-nav-hint" id="setNavHint" ${hintHidden ? 'hidden' : ''}>${group.length > 1
          ? (waiting ? 'すべての設問に答えると採点できます。上の番号や「前の設問」から戻れます。' : '灰色の番号は答えた設問です。正解かどうかは採点のあとに出ます。')
          : '選択肢を選んで「採点する」を押してください。'}</p>${reading ? '</div>' : ''}
        <div class="actionbar">${actionInner}</div>`;

      if (reading) readingLayout(el, {
        kind, documents: opts.documents?.(set) ?? [], count: group.length,
        open: choicesOpen, scroll: passageScroll, onToggle: on => { choicesOpen = on; },
      });
      else {
        el.querySelector('.stim').addEventListener('toggle', e => { stimOpen = e.target.open; });
        const stimBody = el.querySelector('.stimbody');
        if (passageScroll > 0) {
          stimBody.scrollTop = passageScroll;
          requestAnimationFrame(() => { stimBody.scrollTop = passageScroll; });
        }
      }
      // 大きい文字などで「設問1」が丸からはみ出すときは、番号だけにする。
      const pills = el.querySelector('.set-progress-pills');
      if (pills && [...pills.children].some(b => b.scrollWidth > b.clientWidth)) pills.classList.add('is-many');
      if (!reading) questionTools(el, kind, it.id, q.question || set.passage, group.length);
      timer.start(el);
      const onSkip = () => {
        timer.stop();
        skipped += group.length;
        groupIdx++;
        showGroup();
      };
      if (keptPlayer) keepPlayer(el, keptPlayer);
      else bind?.(el, set, playback, { onSkip, solving: true });
      playerReady = !!bind;
      bindQuizExit(el, results, timer, leave, () => drafts.some(d => d !== null));

      const nextBtn = el.querySelector('#qNext');
      const hintEl = el.querySelector('#setNavHint');
      const progBar = el.querySelector('.prog span');

      function syncNav() {
        const doneCount = drafts.filter(d => d !== null).length;
        progBar.style.width = ((answeredBeforeSet + doneCount) / items.length * 100) + '%';
        const pill = el.querySelector(`.set-pill[data-qidx="${qIdx}"]`);
        if (pill && drafts[qIdx] !== null) {
          pill.classList.add('is-answered');
          pill.setAttribute('aria-label', pillLabel(n, true));
        }
        if (isLast) {
          const ready = drafts.every(d => d !== null);
          nextBtn.disabled = !ready;
          if (hintEl) hintEl.textContent = ready
            ? '「採点する」を押すと、このセットの結果と解説を表示します。'
            : '未解答の設問があります。上の番号や「前の設問」から戻って選んでください。';
        } else {
          nextBtn.disabled = drafts[qIdx] === null;
        }
      }

      el.querySelectorAll('.choice').forEach(b => b.onclick = () => {
        drafts[qIdx] = +b.dataset.k;
        el.querySelectorAll('.choice').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
        syncNav();
      });

      el.querySelector('#qPrev')?.addEventListener('click', () => {
        if (qIdx <= 0) return;
        durations[qIdx] += timer.stop();
        saveScroll();
        showQuestion(qIdx - 1);
      });

      el.querySelectorAll('.set-pill').forEach(btn => {
        btn.onclick = () => {
          const targetIdx = Number(btn.dataset.qidx);
          if (targetIdx === qIdx) return;
          durations[qIdx] += timer.stop();
          saveScroll();
          showQuestion(targetIdx);
        };
      });

      nextBtn.onclick = () => {
        if (isLast) {
          if (!drafts.every(d => d !== null)) return;
          durations[qIdx] += timer.stop();
          gradeSet();
        } else {
          if (drafts[qIdx] === null) return;
          durations[qIdx] += timer.stop();
          saveScroll();
          showQuestion(qIdx + 1);
        }
      };
    }

    function gradeSet() {
      stopSpeech();
      const answers = filled[set.id];
      const setResults = group.map((it, idx) => {
        const chosen = drafts[idx];
        const ok = chosen === it.q.answer;
        answers[it.n] = it.q.choices[it.q.answer];
        const saved = saveAnswer(kind, it.id, chosen, ok, review, genre?.(it.q, set));
        if (!saved) warnUnsaved(results);
        const rec = { ...it, ok, duration: durations[idx], chosen, filled: answers, saved };
        results.push(rec);
        return rec;
      });
      const allAnswered = Object.keys(answers).length === set.questions.length;
      const showFull = true;
      for (const rec of setResults) {
        rec.showFull = showFull;
        rec.allAnswered = allAnswered;
      }
      showSetReview(setResults, allAnswered);
    }

    function showSetReview(setResults, allAnswered) {
      setSplitMode(true);
      const okCount = setResults.filter(r => r.ok).length;
      const firstWrong = setResults.findIndex(r => !r.ok);
      let activeIdx = firstWrong >= 0 ? firstWrong : 0;
      const qLabelPrefix = kind === 'p6' ? '空所' : '設問';
      const hasNextGroup = groupIdx + 1 < groups.length;
      const nextLabel = !hasNextGroup ? '結果を見る'
        : groups[groupIdx + 1].items.length > 1 ? '次のセットへ' : '次の問題へ';
      const sourceRenderer = reviewSource ?? ((s, c) => stimulus(s, c));
      const extraRenderer = reviewExtra ?? ((q, s, n, sf) => extra?.(q, s, n, sf) ?? '');
      const hasAudio = !!bind;

      el.innerHTML = `
        <div class="qbar">
          <button class="btn sm exit-button" id="qExit">終了</button>
          <span class="cnt">全体 ${results.length + skipped}/${items.length}</span>
          <div class="prog"><span style="width:${(results.length + skipped) / items.length * 100}%"></span></div>
        </div>
        <div class="split-review">
          <section class="split-source" aria-label="本文と訳"></section>
          <section class="split-explain" aria-label="解説">
            <div class="set-score-bar ${okCount === setResults.length ? 'is-perfect' : ''}">
              <span>このセットの結果</span>
              <b>${okCount} / ${setResults.length} 問正解</b>
            </div>
            ${setResults.length > 1 ? `<div class="set-q-tabs is-graded" role="tablist" aria-label="設問を切り替え">
              ${setResults.map((rec, k) => `<button type="button" class="set-q-tab ${rec.ok ? 'is-ok' : 'is-ng'}" role="tab" data-ridx="${k}" aria-selected="${k === activeIdx}" style="--i:${k}">
                ${qLabelPrefix}${rec.n} <span class="tab-mark">${rec.ok ? '○' : '×'}</span>
              </button>`).join('')}
            </div>` : ''}
            <div id="setExplainBody"></div>
          </section>
        </div>
        <div class="actionbar split-actionbar"><div class="in">
          <button type="button" class="btn primary wide" id="qNext">${nextLabel}</button>
        </div></div>`;

      bindQuizExit(el, results, timer, leave);
      const sourceEl = el.querySelector('.split-source');
      const explainPane = el.querySelector('.split-explain');
      const explainBody = el.querySelector('#setExplainBody');

      function renderSource(rec, instant = false) {
        sourceEl.innerHTML = sourceRenderer(set, { n: rec.n, q: rec.q, filled: filled[set.id], answered: true, showFull: true });
        if (hasAudio) bind(el, set, null);
        requestAnimationFrame(() => scrollSourceToEvidence(el, instant));
      }

      function renderExplain(rec) {
        const { q, n, id, chosen, ok, duration } = rec;
        const notice = allAnswered ? '' : (opts.practice ? partialNotice : singlePartialNotice);
        explainBody.innerHTML = `
          <div class="qcard">${question(q, set, n)}</div>
          <ul class="choices">${q.choices.map((choice, k) => `
            <li class="choice ${k === q.answer ? 'is-correct' : k === chosen ? 'is-wrong' : 'is-dim'}">
              <span class="key">${LETTERS[k]}</span><span class="ctext">${esc(choice)}${choiceJaHtml(q, k)}</span>${choiceBadgeHtml(k, q.answer, chosen)}
            </li>`).join('')}</ul>
          <div id="qFb"><div class="fb">
            <div class="verdict ${ok ? 'ok' : 'ng'}"><span class="mark">${ok ? '○' : '×'}</span>
              <div><b>${ok ? '正解' : '不正解'}</b><span>自分の答え ${LETTERS[chosen]} ／ 正解 ${LETTERS[q.answer]}</span></div></div>
            ${answerReason(q.explanation_ja)}
            <div class="expl">${answerReason(q.explanation_ja, true)}${extraRenderer(q, set, n, true)}${notice}</div>
          </div></div>`;
        explainBody.querySelector('#qFb .expl').after(answerTime(duration));
        addQuestionFlag(explainBody, id);
        questionTools(explainBody, kind, id, q.question || set.passage);
      }

      renderSource(setResults[activeIdx], true);
      renderExplain(setResults[activeIdx]);

      el.querySelectorAll('.set-q-tab').forEach(tab => {
        tab.onclick = () => {
          const nextIdx = Number(tab.dataset.ridx);
          if (nextIdx === activeIdx) return;
          activeIdx = nextIdx;
          el.querySelectorAll('.set-q-tab').forEach(t => t.setAttribute('aria-selected', String(Number(t.dataset.ridx) === activeIdx)));
          renderExplain(setResults[activeIdx]);
          explainPane.scrollTop = 0;
          if (!hasAudio) renderSource(setResults[activeIdx], false);
        };
      });

      el.querySelector('#qNext').onclick = afterPause(() => {
        stopSpeech();
        setSplitMode(false);
        groupIdx++;
        showGroup();
      });
    }

    showQuestion(0);
  }

  showGroup();
}
