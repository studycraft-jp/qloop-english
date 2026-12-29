// 単語の収録音声の場所。10語が1つの mp3 に入っているので、{ src, start, end } にして返す。
let promise = null;

export function vocabClips() {
  promise ??= fetch('data/vocab-audio-v2.json', { cache: 'no-cache' })
    .then(r => (r.ok ? r.json() : Promise.reject(new Error('fetch failed'))))
    .then(map => Object.fromEntries(Object.entries(map).map(([id, langs]) => [id,
      Object.fromEntries(Object.entries(langs).map(([k, [src, start, end]]) => [k, { src, start, end }]))])))
    .catch(() => { promise = null; return {}; });
  return promise;
}
