const PREFIX = 'toeic.';
const SCHEMA = 3;
const LEARNING_KEYS = ['srs', 'flag', 'log', 'wrong', 'genre', 'solved', 'qflag', 'known', 'vseen', 'history', 'mock.history', 'mock.progress', 'plan', 'ui.lastChoice'];
const HISTORY_MAX = 1000;
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);

// 細工や破損のあるバックアップから読み込んだ値で画面がくずれないように、形の合わない項目だけを捨てる。
const isCount = value => Number.isFinite(value) && value >= 0;
const isPair = value => Array.isArray(value) && value.length === 2 && value.every(isCount);
const pick = (object, ok) => Object.fromEntries(Object.entries(object).filter(([key, value]) => ok(value, key)));
const NUMBER_SETTINGS = ['rate', 'newPerDay', 'textScale', 'listeningSpeed', 'part2Gap'];
const CLEAN = {
  settings: value => pick(value, (v, k) => !NUMBER_SETTINGS.includes(k) || Number.isFinite(v)),
  log: value => Object.fromEntries(Object.entries(value).filter(([, day]) => isRecord(day))
    .map(([date, day]) => [date, pick(day, v => isCount(v) || isPair(v))])),
  genre: value => pick(value, isPair),
};

export function load(key, fallback) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (raw === null) return fallback;
    const value = JSON.parse(raw);
    if (Array.isArray(fallback)) return Array.isArray(value) ? value : fallback;
    if (isRecord(fallback)) return isRecord(value) ? CLEAN[key]?.(value) ?? value : fallback;
    if (value === null || Array.isArray(value)) return fallback;
    return fallback == null || typeof value === typeof fallback ? value : fallback;
  } catch { return fallback; }
}

export function save(key, value) {
  try {
    const json = JSON.stringify(value);
    if (json === undefined) return false;
    localStorage.setItem(PREFIX + key, json);
    return true;
  } catch { return false; }
}

// fn は新しい値を返す。読み込みから保存までは同期的に行う。
export function update(key, fallback, fn) {
  return save(key, fn(load(key, fallback)));
}

const onlyMarks = value => Object.fromEntries(Object.entries(value).filter(([, mark]) => mark === 1));
const readMarks = key => onlyMarks(load(key, {}));

function setMark(key, id, marked) {
  return update(key, {}, current => {
    const marks = onlyMarks(current);
    if (marked) return { ...marks, [id]: 1 };
    delete marks[id];
    return marks;
  });
}

export const getSolved = () => readMarks('solved');
export const markSolved = id => setMark('solved', id, true);
export const getQuestionFlags = () => readMarks('qflag');
export const setQuestionFlag = (id, marked) => setMark('qflag', id, marked);
export const getKnownWords = () => readMarks('known');
export function setKnownWord(id, marked) {
  // 一度でも印を切り替えた単語は「チェック／覚えた」の対象にする。日付は入れない（今日の分に数えない）。
  if (!(id in getVocabSeen()) && !update('vseen', {}, seen => ({ ...seen, [id]: '' }))) return false;
  return setMark('known', id, marked);
}
export const getVocabSeen = () => load('vseen', {});
// 「チェック」は、見たことがあって、まだ覚えていない単語。
export function checkedTest(known = getKnownWords()) {
  const seen = getVocabSeen();
  const legacy = load('flag', {});
  return id => !known[id] && (id in seen || id in legacy);
}

export function setWordMark(id, key, marked) {
  if (key === 'known') return setKnownWord(id, marked);
  return setKnownWord(id, !marked);
}

// 自分で追加した単語。学習記録とは別のキーに保存し、id は収録単語（v〜）と重ならない u〜 を使う。
export const getMyWords = () => load('mywords', []).filter(w =>
  isRecord(w) && typeof w.id === 'string' && typeof w.word === 'string' && typeof w.meaning === 'string');
export function addMyWord({ word, meaning, example = '' }) {
  const id = 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  return save('mywords', [{ id, word, meaning, example }, ...getMyWords()]);
}
// 削除した単語と位置を返す（元に戻すときに使う）。
export function removeMyWord(id) {
  const list = getMyWords();
  const index = list.findIndex(w => w.id === id);
  if (index < 0) return null;
  const [word] = list.splice(index, 1);
  return save('mywords', list) ? { word, index } : null;
}
export function restoreMyWord({ word, index }) {
  const list = getMyWords();
  if (list.some(w => w.id === word.id)) return true;
  list.splice(index, 0, word);
  return save('mywords', list);
}

// まとめて削除。戻り値は元に戻す関数（保存できなければ null）。
export function removeMyWords(ids) {
  const gone = new Set(ids), before = getMyWords();
  if (!save('mywords', before.filter(w => !gone.has(w.id)))) return null;
  return () => {
    const now = getMyWords(), had = new Set(before.map(w => w.id));
    return save('mywords', now.filter(w => !had.has(w.id))
      .concat(before.filter(w => gone.has(w.id) || now.some(x => x.id === w.id))));
  };
}

export const getInstallGuide = () => ({ dismissed: load('ui.installGuide', {}).dismissed === true });
export const setInstallGuideDismissed = dismissed => save('ui.installGuide', { dismissed: dismissed === true });
export const getLastChoices = () => load('ui.lastChoice', {});
export const saveLastChoice = (id, chosen) => update('ui.lastChoice', {}, cur => ({ ...cur, [id]: chosen }));
export function getHistory() {
  return load('history', []).filter(entry =>
    isRecord(entry) &&
    typeof entry.id === 'string' &&
    typeof entry.k === 'string' &&
    Number.isInteger(entry.c) &&
    (entry.ok === 0 || entry.ok === 1) &&
    Number.isFinite(entry.t)
  );
}
export function recordHistory(kind, id, chosen, ok) {
  const entry = { id, k: kind, c: chosen, ok: ok ? 1 : 0, t: Math.floor(Date.now() / 1000) };
  return update('history', [], current => {
    const next = Array.isArray(current) ? [...current, entry] : [entry];
    return next.length > HISTORY_MAX ? next.slice(-HISTORY_MAX) : next;
  });
}
export const getSchema = () => load('schema', 1);

function migrate() {
  const schema = getSchema();
  if (schema >= SCHEMA) return true;
  if (schema < 2) {
    const wrongIds = Object.keys(load('wrong', {}));
    if (wrongIds.length) {
      const inherited = Object.fromEntries(wrongIds.map(id => [id, 1]));
      if (!save('solved', { ...getSolved(), ...inherited })) return false;
    }
    if (!save('schema', 2)) return false;
  }
  if (schema < 3) {
    const prevKnown = getKnownWords();
    const flags = load('flag', {});
    const srs = load('srs', {});
    const nextKnown = { ...prevKnown };
    let addedFromMastered = 0;
    let conflictFlagMastered = 0;
    for (const [id, entry] of Object.entries(srs)) {
      if (entry && entry.box >= 4) {
        if (prevKnown[id]) continue;
        if (flags[id]) {
          conflictFlagMastered++;
          continue;
        }
        nextKnown[id] = 1;
        addedFromMastered++;
      }
    }
    if (addedFromMastered > 0 && !save('known', nextKnown)) return false;
    // 旧データ（srs / flag）はロールバック耐性のため消さず、参照だけ終了する。
    save('ui.vocabMigration', {
      prevKnown: Object.keys(prevKnown).length,
      nextKnown: Object.keys(nextKnown).length,
      addedFromMastered,
      conflictFlagMastered,
    });
    if (!save('schema', 3)) return false;
  }
  return true;
}

function snapshot() {
  const dump = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key?.startsWith(PREFIX)) continue;
    const value = localStorage.getItem(key);
    if (value !== null) dump[key] = value;
  }
  return dump;
}

export function exportBackup(date) {
  if (!migrate()) throw new Error('Unable to save storage schema');
  const dump = snapshot();
  // 広告なしの印はバックアップで他の端末へ移せないようにする。
  delete dump[PREFIX + 'adfree'];
  if (date) dump[PREFIX + 'settings'] = JSON.stringify({ ...getSettings(), lastBackupDate: date });
  return dump;
}

export function parseBackup(json) {
  const dump = JSON.parse(json);
  if (!isRecord(dump) || Object.entries(dump).some(
    ([key, value]) => !key.startsWith(PREFIX) || typeof value !== 'string'
  )) throw new Error('Invalid backup');
  // 学習記録が1つもないファイルは、読み込むと今の記録が消えるだけなので受け付けない。
  if (![...LEARNING_KEYS, 'mywords'].some(key => Object.hasOwn(dump, PREFIX + key))) throw new Error('Empty backup');
  return dump;
}

function replaceBackup(previous, next) {
  for (const key of Object.keys(previous)) localStorage.removeItem(key);
  for (const [key, value] of Object.entries(next)) localStorage.setItem(key, value);
}

export function restoreBackup(json) {
  const next = parseBackup(json);
  const previous = snapshot();
  // バックアップ内の印では広告なしにせず、この端末の印だけを残す。
  delete next[PREFIX + 'adfree'];
  if (previous[PREFIX + 'adfree']) next[PREFIX + 'adfree'] = previous[PREFIX + 'adfree'];
  try {
    replaceBackup(previous, next);
    if (!migrate()) throw new Error('Unable to migrate backup');
  } catch (error) {
    // 容量不足などで書き込みが途中で失敗した場合は、元の記録に戻す。
    replaceBackup(snapshot(), previous);
    throw error;
  }
}

export function resetLearning() {
  try {
    for (const key of LEARNING_KEYS) localStorage.removeItem(PREFIX + key);
    return true;
  } catch { return false; }
}

migrate();

export const defaultSettings = { theme: 'auto', rate: 0.9, newPerDay: 10, autoSpeak: true };

export function getSettings() {
  return { ...defaultSettings, ...load('settings', {}) };
}

export function setSettings(patch) {
  return update('settings', {}, current => ({ ...defaultSettings, ...current, ...patch }));
}

// 直前のカードに関係する項目だけを更新。他の設問や別タブの更新を巻き戻さない。
export function applyCard(id, date, rating) {
  const changes = [];
  function change(key, field, value) {
    const data = load(key, {});
    const old = data[field];
    if (old !== value) changes.push({ key, field, old, value });
  }
  if (rating === 'know') {
    change('known', id, 1);
  } else {
    change('known', id, undefined);
  }
  change('vseen', id, date);
  const day = load('log', {})[date] ?? {};
  change('log', date, { ...day, vocab: (day.vocab ?? 0) + 1 });

  function write({ key, field }, value) {
    return update(key, {}, data => {
      if (value === undefined) delete data[field];
      else data[field] = value;
      return data;
    });
  }
  function commit(from, to) {
    if (changes.some(c => JSON.stringify(load(c.key, {})[c.field]) !== JSON.stringify(c[from]))) return false;
    const written = [];
    for (const c of changes) {
      if (!write(c, c[to])) {
        for (const prev of written.reverse()) write(prev, prev[from]);
        return false;
      }
      written.push(c);
    }
    return true;
  }
  return commit('old', 'value') ? () => commit('value', 'old') : null;
}

// 学習ログ: { 'YYYY-MM-DD': { vocab: 件数, p5: [正解,解答], ls: [正解,解答] } }
export function logVocab(date) {
  const log = load('log', {});
  const day = log[date] ?? (log[date] = {});
  day.vocab = (day.vocab ?? 0) + 1;
  save('log', log);
}

// kind: 'p5' | 'ls'。日ごとの [正解数, 解答数] と、間違い回数を更新する。保存できなければ false
export function recordResult(date, kind, id, ok, review = false, genre = null) {
  let saved = markSolved(id);
  const log = load('log', {});
  const day = log[date] ?? (log[date] = {});
  const [c, n] = day[kind] ?? [0, 0];
  day[kind] = [c + (ok ? 1 : 0), n + 1];
  if (review) day.review = (day.review ?? 0) + 1;
  saved = save('log', log) && saved;
  const wrong = load('wrong', {});
  if (!ok) wrong[id] = (wrong[id] ?? 0) + 1;
  else if (review) delete wrong[id];
  saved = save('wrong', wrong) && saved;
  if (genre) {
    const g = load('genre', {});
    const [gc, gn] = g[genre] ?? [0, 0];
    g[genre] = [gc + (ok ? 1 : 0), gn + 1];
    saved = save('genre', g) && saved;
  }
  return saved;
}
