// 間隔反復。entry = { box: 0〜5, due: 'YYYY-MM-DD', first: 'YYYY-MM-DD' }
export const INTERVALS = [0, 1, 3, 7, 14, 30];
export const MAX_BOX = INTERVALS.length - 1;

export function dateStr(d = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function addDays(str, n) {
  const [y, m, d] = str.split('-').map(Number);
  return dateStr(new Date(y, m - 1, d + n));
}

// rating: 'know'(覚えた) | 'unsure'(チェック) | 'unknown'(わからない)
export function rate(entry, rating, today = dateStr()) {
  const prev = entry ?? { box: 0, first: today };
  const first = prev.first ?? today;
  if (rating === 'know') {
    const box = Math.min(prev.box + 1, MAX_BOX);
    return { box, due: addDays(today, INTERVALS[box]), first };
  }
  if (rating === 'unsure') {
    const box = Math.max(prev.box - 1, 1);
    return { box, due: addDays(today, 1), first };
  }
  return { box: 0, due: today, first };
}

// 今日出す単語の並びを作る：復習期限が来たもの → 新規（1日の上限まで）
export function buildQueue(words, srsMap, newLimit, today = dateStr()) {
  const due = words
    .filter(w => srsMap[w.id] && srsMap[w.id].due <= today)
    .sort((a, b) => srsMap[a.id].box - srsMap[b.id].box || srsMap[a.id].due.localeCompare(srsMap[b.id].due));
  const introducedToday = Object.values(srsMap).filter(e => e.first === today).length;
  const room = Math.max(0, newLimit - introducedToday);
  const fresh = words.filter(w => !srsMap[w.id]).slice(0, room);
  return [...due, ...fresh];
}

// 「わからない」のとき、同じ回の中で数枚後にもう一度出す位置
export function requeueIndex(queueLength, gap = 3) {
  return Math.min(gap, queueLength);
}
