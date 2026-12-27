// 離線多機同步：決定誰是當前編輯者，以及把兩份紀錄合併成一份。
//
// 沒有伺服器就無法「阻止」兩支手機同時編輯。這裡的目標是讓同時編輯不會造成損失：
//   1. 交接序號（term）遞增，序號最大者是編輯者；誰持有由裝置編號（holder）決定。
//   2. 接收一律採合併，不是整份覆蓋：條列資料依唯一鍵聯集，單一欄位取較新的一次修改。
//   3. 刪除留下註記（tombstone），合併時不會復活，也不會把對方的刪除蓋回去。
// 合併可交換、可重複執行：兩邊互掃一次後內容必然一致。

export const BASE = 1577836800000; // 2020-01-01，時間戳以秒為單位存放，縮短 QR 長度
export const enc = ms => Math.round((ms - BASE) / 1000);
export const dec = s => s * 1000 + BASE;
export const nowTs = () => enc(Date.now());
// 顯示用時間一律由時間戳推導，交接前後才會一致。
export const tstr = ts => ts ? new Date(dec(ts)).toLocaleString('zh-TW', { hour12: false }) : '';

// 條列資料的集合名稱；每筆都有唯一鍵 k 與時間戳 ts。
export const LISTS = ['marks', 'zones', 'readings', 'orders', 'log', 'people', 'pts', 'hosp', 'checks'];
// 單一欄位：以最後修改時間決定，時間相同時比裝置編號，確保兩邊算出同樣結果。
export const FIELDS = ['haz', 'un', 'rowKey', 'container', 'size', 'time', 'timeAuto', 'fire', 'at', 'atSrc', 'wind', 'windAt', 'notes', 'bureau'];

export const keyFor = (dev, n) => `${dev}${n.toString(36).padStart(3, '0')}`;
let seq = 0;
export const newKey = dev => keyFor(dev, (seq = (seq + 1) % 1679616));
export const newDev = () => [...crypto.getRandomValues(new Uint8Array(4))].map(x => (x % 36).toString(36)).join('');

export const isEditor = S => S.holder === S.dev;
export const isEvacEditor = S => (S.evacTerm > 0 ? S.evacHolder : S.holder) === S.dev;
export const checkMap = (S, haz) => Object.fromEntries(S.checks.filter(c => c.haz === haz).map(c => [c.i, c.t]));

// 記錄某個欄位剛被改過，供合併時比較新舊。
export function stamp(S, ...fields) { for (const f of fields) S.ed[f] = nowTs(); return S; }
const live = S => S.pts.filter(p => !(S.del[p.k] >= p.ts));

// 交出資料時提出的下一個序號；接收方取得它之後成為編輯者。
export const nextTerm = S => (S.term || 1) + 1;

function mergeList(mine, theirs, del) {
  const m = new Map();
  for (const x of [...mine, ...theirs]) {
    const cur = m.get(x.k);
    if (!cur || x.ts > cur.ts || (x.ts === cur.ts && JSON.stringify(x) > JSON.stringify(cur))) m.set(x.k, { ...x });
  }
  return [...m.values()].filter(x => !(del[x.k] >= x.ts)).sort((a, b) => a.ts - b.ts || (a.k < b.k ? -1 : 1));
}

/**
 * 合併兩份同一事件的紀錄。mine、theirs 皆為完整狀態。
 * 回傳 { state, conflicts, notes }：conflicts 是兩邊都改過且不同的欄位，notes 是需要告知使用者的事。
 */
export function mergeState(mine, theirs) {
  const out = { ...mine }, conflicts = [], notes = [];
  out.del = { ...mine.del };
  for (const [k, ts] of Object.entries(theirs.del || {})) if (!(out.del[k] >= ts)) out.del[k] = ts;
  for (const col of LISTS) out[col] = mergeList(mine[col] || [], theirs[col] || [], out.del);

  out.ed = { ...mine.ed };
  for (const f of FIELDS) {
    const a = mine.ed?.[f] || 0, b = theirs.ed?.[f] || 0;
    const same = JSON.stringify(mine[f] ?? null) === JSON.stringify(theirs[f] ?? null);
    const takeTheirs = b > a || (b === a && !same && theirs.dev > mine.dev);
    if (takeTheirs) { out[f] = theirs[f]; out.ed[f] = b; }
    if (!same && a > 0 && b > 0) conflicts.push({ f, mine: mine[f], theirs: theirs[f], took: takeTheirs ? 'theirs' : 'mine' });
  }
  // 傷患編號兩邊各自產生，可能撞號；撞號時保留較早建立的那筆，另一筆改號。
  const used = new Map();
  for (const p of live(out).sort((a, b) => a.ts - b.ts)) {
    if (!used.has(p.id)) { used.set(p.id, p); continue; }
    let n = 1; while (used.has('P-' + String(n).padStart(3, '0'))) n++;
    const id = 'P-' + String(n).padStart(3, '0');
    notes.push(`傷患編號 ${p.id} 兩邊重複，較晚建立的那筆改為 ${id}`);
    p.id = id; used.set(id, p);
  }
  // 交接序號較大者為當前編輯者；序號相同卻各自認定不同的人，表示曾經分家，
  // 以裝置編號定出同一個結果（兩邊才會一致），並提醒當面確認。
  const take = (tk, hk, rk, label) => {
    const a = mine[tk] || 0, b = theirs[tk] || 0;
    if (b > a) { out[tk] = b; out[hk] = theirs[hk]; if (rk) out[rk] = theirs[rk]; return; }
    out[tk] = Math.max(a, b);
    const A = mine[hk] || '', B = theirs[hk] || '';
    if (b === a && A !== B) {
      if (!A || !B) { out[hk] = A || B; if (rk && !A) out[rk] = theirs[rk]; return; } // 一邊已交出，另一邊接手
      const win = B > A ? theirs : mine;
      out[hk] = win[hk]; if (rk) out[rk] = win[rk];
      notes.push(`${label}：兩支手機的交接序號相同卻各自操作過，已統一由其中一支接手，請當面確認後再繼續。`);
    }
  };
  take('term', 'holder', 'holderRole', '現場指揮'); take('evacTerm', 'evacHolder', null, '後送');
  return { state: out, conflicts, notes };
}

// 兩邊互相合併後應該完全一致；測試用。
export const digest = S => JSON.stringify([
  S.term, S.holder, S.evacTerm, S.evacHolder,
  FIELDS.map(f => [f, S[f] ?? null]),
  LISTS.map(c => (S[c] || []).map(x => [x.k, x.ts, JSON.stringify(x)])),
  Object.entries(S.del || {}).sort(),
]);
