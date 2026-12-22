import { esc, safeHttpsUrl } from './quiz.js';

// Creative Commons 版ごとの公式ライセンスURL
export const LICENSE_URLS = {
  'CC BY-SA 4.0': 'https://creativecommons.org/licenses/by-sa/4.0/',
  'CC BY-SA 3.0': 'https://creativecommons.org/licenses/by-sa/3.0/',
  'CC BY-SA 2.0': 'https://creativecommons.org/licenses/by-sa/2.0/',
  'CC BY 4.0': 'https://creativecommons.org/licenses/by/4.0/',
  'CC BY 3.0': 'https://creativecommons.org/licenses/by/3.0/',
  'CC BY 2.0': 'https://creativecommons.org/licenses/by/2.0/',
  'CC0': 'https://creativecommons.org/publicdomain/zero/1.0/',
  'CC0 1.0': 'https://creativecommons.org/publicdomain/zero/1.0/',
};

export function licenseUrl(license) {
  return LICENSE_URLS[String(license ?? '').trim()] ?? '';
}

export function licenseLabel(license) {
  const s = String(license ?? '').trim();
  return s === 'CC0' ? 'CC0 1.0' : s;
}

export function cleanPhotoTitle(title) {
  return String(title ?? '')
    .replace(/^File:/i, '')
    .replace(/\.(?:jpe?g|png|webp|gif)$/i, '')
    .trim();
}

// CC 2.0 / 3.0 は作品タイトル（提供されている場合）の表示が条件に含まれる
export function needsPhotoTitle(license) {
  return /^CC BY(?:-SA)? [23]\.0\b/.test(String(license ?? '').trim());
}

// CC BY / CC BY-SA（4.0 を含む）で縮小などの加工表示を統一する
export function needsModificationNote(license) {
  return /^CC BY(?:-SA)?\b/.test(String(license ?? '').trim());
}

export function isShareAlike(license) {
  return /^CC BY-SA\b/.test(String(license ?? '').trim());
}

export function modificationText(license) {
  if (!needsModificationNote(license)) return '';
  return isShareAlike(license)
    ? '（縮小表示・改変画像は同一条件で共有）'
    : '（縮小して表示）';
}

export function licenseLinkHtml(license) {
  const label = licenseLabel(license);
  if (!label) return '';
  const url = safeHttpsUrl(licenseUrl(license));
  return url
    ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`
    : esc(label);
}

/**
 * 写真のクレジット表示HTMLを生成する。
 * @param {object} c - { title, artist, license, url }
 * @param {object} [opts]
 * @param {boolean} [opts.hideTitle] - 出題前などネタバレ防止のためタイトルを隠す場合 true
 * @param {boolean} [opts.showTitle] - 版に関わらずタイトルを表示する場合 true
 * @param {string} [opts.prefix] - 先頭ラベル（既定: '写真: '）
 */
export function photoCreditHtml(c, opts = {}) {
  if (!c) return '';
  // 解く画面向けの1行表示。タイトルと加工の説明はクレジットページに載せる。
  if (opts.compact) {
    const source = safeHttpsUrl(c.url);
    return `<p class="credit credit-line">${c.artist ? `<span>${esc(c.artist)}</span>&nbsp;/&nbsp;` : ''}<b>${licenseLinkHtml(c.license)}${source
      ? `・<a href="${esc(source)}" target="_blank" rel="noopener noreferrer">出典</a>` : ''}</b></p>`;
  }
  const prefix = opts.prefix ?? '写真: ';
  const includeTitle = !opts.hideTitle && (opts.showTitle || needsPhotoTitle(c.license));
  const title = includeTitle ? cleanPhotoTitle(c.title) : '';
  const titlePart = title ? `「${esc(title)}」` : '';
  const who = c.artist ? `${esc(c.artist)}` : '';
  const lic = licenseLinkHtml(c.license);
  const mod = modificationText(c.license);
  const url = safeHttpsUrl(c.url);
  const parts = [];
  if (titlePart) parts.push(titlePart);
  if (who) parts.push(who);
  const head = parts.length ? `${parts.join(' / ')} / ` : '';
  const srcLink = url
    ? ` ・ <a href="${esc(url)}" target="_blank" rel="noopener noreferrer">出典</a>`
    : '';
  return `<p class="credit">${esc(prefix)}${head}${lic}${esc(mod)}${srcLink}</p>`;
}
