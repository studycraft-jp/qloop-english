import { load, save } from './storage.js';

// 友達用・広告なしリンクの許可リスト。
// 合言葉そのものは書かず、SHA-256 ハッシュだけを置く。
// 追加・無効化の手順は docs/ADFREE.md を参照。
const ALLOWED_HASHES = new Set([
  'c11a09a311c2253a10512c7869da0ef2fd913fde7ef12aaf5e32bbb9516fbd31', // friend-01
  'ecb221c5ef517cd57a687354f1fb7ccd24c24b0f122bfb7f1e7e040f692011e0', // friend-02
  'c2237548ab9838e02c7ad5fe0ca77fa73c96b5ea5a740561ae86f985546f9404', // friend-03
  'b1cbac1a94b10c0c2fd46056e368053687cc446012b657d62c18f0387f9e4881', // friend-04
  'e98b6d2a0eec0c388279e6ac79cc7b4b4dcfaf412bca773e476d8f21519f327d', // friend-05
  '96ae97775d0136fc10a929fc22e0950ec8090faf84405f9b54137c3d46a67213', // friend-06
  '86224d498b3c008ac50e76f442ac3a856b89cddb95f4e89d05430d63d43f7257', // friend-07
  '0236d1a2d4c3f800f352aec683de59375689b74ed9959b74ddba80f6c3e838e6', // friend-08
  '851df7bd94843a98f42da96e9152705cda0d16e0ea72630ab4b6a7b5e3ff75a2', // friend-09
  'ea861f4539981772cf71a3e05e68170c809585ec0626cf2baa280cd6d4aa2d12', // friend-10
  '8396c1ad2965908b25825eb89f3bdaa221736f3dfa65c2e0f269d321527afc4f', // friend-11
  '98003c9f082ac97c56b4c8d4ccfa892b29450120759a077ee5f57430028f065f', // friend-12
  'bbb8501bccc914c3e6616f0eca0b38832b2072ffccc05a4f5b45b42b8815981c', // friend-13
  '5f50c0a5539c177c6e3842fcb95d5dbc97e2e383573a5eb47e46d73d2feb27e0', // friend-14
  '4e0bca0ee20611c588a85bcdd51e46d2e2ae0b413dfc9712b5973c9066952499', // friend-15
  '12fac17774c098ed377aa7e6b42a12d4e8136a01ea7c92ec17baea4fe77e2f29', // friend-16
  '2b96ad2dbaf0499eaf2166507bedba7ce05d949a6e2fbb7cd804b266fb1354ed', // friend-17
  '48009fe040c0f57e135e352105fceaa4e8b3a51de19e87bb5412673cd04815ba', // friend-18
  '1b23b7c734e8fdf8c77e714c7c5c6b856914ba91471265d39ef4944126619c4f', // friend-19
  'dc222f977a265546d8948c94df1dc808c715641264642f663b6f0ccf00fa3128', // friend-20
]);

let active = false;
let ready;

function applyState() {
  if (active) document.documentElement.dataset.adfree = '1';
  else delete document.documentElement.dataset.adfree;
}

function storedHash() {
  const value = load('adfree', {});
  return typeof value.hash === 'string' ? value.hash : '';
}

function refreshFromStorage() {
  const hash = storedHash();
  active = ALLOWED_HASHES.has(hash);
  if (hash && !active) save('adfree', {});
  applyState();
  return active;
}

async function sha256Hex(text) {
  if (!globalThis.crypto?.subtle) return '';
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

// 広告を読み込む側は、必ずこれを待ってから isAdFree() を確認すること。
// 合言葉リンクで初めて開いた場合も、照合が終わる前に広告を読み込まないため。
export function initAdFree() {
  if (ready) return ready;
  refreshFromStorage();
  const url = new URL(location.href);
  const token = url.searchParams.get('friend');
  if (token === null) {
    ready = Promise.resolve(active);
    return ready;
  }
  url.searchParams.delete('friend');
  history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  ready = (async () => {
    if (/^[A-Za-z0-9_-]{32,128}$/.test(token)) {
      const hash = await sha256Hex(token).catch(() => '');
      if (ALLOWED_HASHES.has(hash) && save('adfree', { v: 1, hash })) active = true;
    }
    applyState();
    return active;
  })();
  return ready;
}

export function isAdFree() {
  return active;
}

// 入力欄から合言葉を適用する。リンク全体でも合言葉単体でも受け付ける。
// ホーム画面アプリとSafariで保存場所が分かれるため、普段使う側で貼れるようにする。
// 平文の合言葉は保存せず、ハッシュ化して許可リストと照合するだけ。
export async function applyAdFreeInput(input) {
  const text = String(input ?? '').trim();
  if (!text) return false;
  let token = text;
  const match = text.match(/[?&#]friend=([^&\s#]+)/);
  if (match) {
    try { token = decodeURIComponent(match[1]); } catch { token = match[1]; }
  }
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(token)) return false;
  const hash = await sha256Hex(token).catch(() => '');
  if (!ALLOWED_HASHES.has(hash)) return false;
  if (!save('adfree', { v: 1, hash })) return false;
  active = true;
  applyState();
  return true;
}
