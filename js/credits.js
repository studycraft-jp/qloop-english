import { esc, safeHttpsUrl } from './quiz.js';
import { cleanPhotoTitle, licenseLabel, licenseLinkHtml, modificationText, isShareAlike } from './credit.js';

const summaryEl = document.getElementById('photoSummary');
const filtersEl = document.getElementById('photoFilters');
const listEl = document.getElementById('photoList');

async function fetchJson(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function licenseCategory(lic) {
  if (isShareAlike(lic)) return 'by-sa';
  if (/^CC BY\b/.test(String(lic ?? ''))) return 'by';
  return 'cc0-pd';
}

function renderItem(item) {
  const { id, scope, note, credit } = item;
  const title = cleanPhotoTitle(credit?.title);
  const artist = credit?.artist || '不明';
  const licHtml = licenseLinkHtml(credit?.license);
  const mod = modificationText(credit?.license);
  const url = safeHttpsUrl(credit?.url);
  const srcHtml = url
    ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">Wikimedia Commons 原典</a>`
    : '出典リンクなし';
  return `<div class="credit-item">
    <div class="credit-item-head">
      <span class="credit-id">${esc(id)}</span>
      <span class="credit-scope">${esc(scope)}</span>
      ${note ? `<span class="credit-note">${esc(note)}</span>` : ''}
    </div>
    <div class="credit-item-title">${esc(title || credit?.title || '')}</div>
    <div class="credit-item-meta">作者: ${esc(artist)} ／ ライセンス: ${licHtml}${esc(mod)} ／ ${srcHtml}</div>
  </div>`;
}

async function init() {
  try {
    const [part1, mockIndex] = await Promise.all([
      fetchJson('data/part1.json'),
      fetchJson('data/mock-index.json'),
    ]);
    const mockEntries = Array.isArray(mockIndex) ? mockIndex : [];
    const mocks = await Promise.all(mockEntries.map(async (entry, idx) => {
      const m = String(entry?.id ?? '').match(/(\d+)$/);
      const num = m ? Number(m[1]) : idx + 1;
      const file = entry?.file ?? `${entry?.id ?? `mock${String(num).padStart(2, '0')}`}.json`;
      return { num, mock: await fetchJson(`data/${file}`) };
    }));

    const mockRefByImage = new Map();
    const mockDedicated = [];
    for (const { num, mock } of mocks) {
      for (const g of mock.groups ?? []) {
        if (!g.image) continue;
        const qid = g.questions?.[0]?.id ?? `m${String(num).padStart(2, '0')}`;
        const label = `第${num}回模試 ${qid}`;
        if (g.image.startsWith('img/p1/')) {
          const prev = mockRefByImage.get(g.image) ?? [];
          prev.push(label);
          mockRefByImage.set(g.image, prev);
        } else {
          mockDedicated.push({
            id: qid,
            scope: `第${num}回模試（専用）`,
            group: 'mock',
            note: num <= 3 ? '高さ約640px・幅960pxに縮小' : '幅640pxに縮小',
            credit: g.credit,
          });
        }
      }
    }

    const p1Items = (part1 ?? []).map(q => {
      const dup = mockRefByImage.get(q.image);
      return {
        id: q.id,
        scope: 'Part 1 通常',
        group: 'p1',
        note: dup ? `${dup.join('・')}でも使用` : '',
        credit: q.credit,
      };
    });

    const allItems = [...p1Items, ...mockDedicated];

    // ライセンス別の集計（版ごと）
    const counts = new Map();
    for (const it of allItems) {
      const lic = String(it.credit?.license ?? '不明').trim();
      counts.set(lic, (counts.get(lic) ?? 0) + 1);
    }
    const ordered = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    summaryEl.innerHTML = `<p>全 <strong>${allItems.length}点</strong>（Part 1 通常 ${p1Items.length}点 ＋ 模試専用 ${mockDedicated.length}点／第1回模試の3問は Part 1 と重複）</p>
      <ul class="credits-lic-summary">${ordered.map(([lic, n]) =>
        `<li>${licenseLinkHtml(lic)}：<strong>${n}点</strong></li>`).join('')}</ul>`;

    const filters = [
      ['all', `すべて（${allItems.length}）`],
      ['by-sa', `CC BY-SA（${allItems.filter(i => licenseCategory(i.credit?.license) === 'by-sa').length}）`],
      ['by', `CC BY（${allItems.filter(i => licenseCategory(i.credit?.license) === 'by').length}）`],
      ['cc0-pd', `CC0・PD（${allItems.filter(i => licenseCategory(i.credit?.license) === 'cc0-pd').length}）`],
      ['mock', `模試専用（${mockDedicated.length}）`],
    ];

    let current = 'all';
    function draw() {
      const shown = allItems.filter(it => {
        if (current === 'all') return true;
        if (current === 'mock') return it.group === 'mock';
        return licenseCategory(it.credit?.license) === current;
      });
      filtersEl.innerHTML = filters.map(([key, label]) =>
        `<button type="button" class="chip" data-filter="${key}" aria-pressed="${key === current}">${esc(label)}</button>`).join('');
      filtersEl.hidden = false;
      filtersEl.querySelectorAll('.chip').forEach(btn => {
        btn.onclick = () => { current = btn.dataset.filter; draw(); };
      });
      listEl.innerHTML = shown.map(renderItem).join('');
    }
    draw();
  } catch {
    summaryEl.textContent = '写真クレジット一覧を読み込めませんでした。通信状況を確認して再読み込みしてください。';
  }
}

init();
