// 交接資料的打包、壓縮與驗證。資料放在網址 # 之後，瀏覽器不會把它送往伺服器。
// 掃描到的內容一律視為不可信，unpack 只放行符合格式的欄位。
// 內容是完整的一份紀錄：接收端以 js/sync.js 合併，不是整份覆蓋。
import { circle } from './core.js';
import { MARKS, CHECKS, TRIAGE, HAZ } from './content.js';
import { FIELDS, tstr } from './sync.js';

const b64 = u => { let s = ''; for (const b of u) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
async function pipe(bytes, stream, max = 300000) {
  const r = new Blob([bytes]).stream().pipeThrough(stream).getReader(), out = []; let n = 0;
  for (;;) { const { done, value } = await r.read(); if (done) break; n += value.length; if (n > max) { r.cancel(); throw Error('資料過大'); } out.push(value); }
  const all = new Uint8Array(n); let i = 0; for (const c of out) { all.set(c, i); i += c.length; } return all;
}
export async function encode(obj) {
  const raw = new TextEncoder().encode(JSON.stringify(obj));
  return typeof CompressionStream === 'function' ? 'z' + b64(await pipe(raw, new CompressionStream('deflate-raw'))) : 'j' + b64(raw);
}
export async function decode(s) {
  if (!/^[zj][\w-]{4,60000}$/.test(s)) throw Error('格式不符');
  const u = unb64(s.slice(1));
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(s[0] === 'z' ? await pipe(u, new DecompressionStream('deflate-raw')) : u));
}
// 四位數確認碼：由交接內容算出，接收方看得到，代表對方確實收到同一份內容。
export function confirmCode(s) { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return String((h >>> 0) % 10000).padStart(4, '0'); }

const r5 = p => p.map(x => +x.toFixed(5));

// 每個集合的欄位順序；前兩欄固定是唯一鍵與時間戳。人員名冊可能含姓名，不放進 QR code。
const COLS = {
  marks: [m => [m.kind, m.name, ...r5(m.at)], a => ({ kind: a[0], name: str(a[1], 60), at: pt([a[2], a[3]]) })],
  zones: [z => z.r ? [z.name, r5(z.c), z.r] : [z.name, z.ring.map(r5)], a => { const name = str(a[0], 60) || '管制區', c = pt(a[1]), r = num(a[2], 1, 200000); if (c && r) return { name, c, r, ring: circle(c, r) }; const ring = list(a[1], 300).map(pt).filter(Boolean); return ring.length > 2 ? { name, ring } : null; }],
  readings: [r => [r.v, r.n], (a, ts) => num(a[0], 0, 1e12) == null ? null : ({ v: a[0], n: str(a[1], 60), t: tstr(ts) })],
  orders: [o => [o.s, o.x], (a, ts) => ({ s: str(a[0], 60), x: str(a[1], 1000), t: tstr(ts) })],
  log: [l => [l.x], (a, ts) => ({ t: tstr(ts), x: str(a[0], 300) })],
  pts: [p => [p.id, p.t, p.d ? 1 : 0, p.h, p.v, p.out, p.in], a => str(a[0], 12) ? ({ id: str(a[0], 12), t: Object.hasOwn(TRIAGE, a[1]) ? a[1] : 'Y', d: a[2] === 1, h: str(a[3], 40), v: str(a[4], 20), out: str(a[5], 24), in: str(a[6], 24) }) : null],
  hosp: [h => [h.id, h.name, h.cap, h.tel], a => str(a[0], 40) && str(a[1], 40) ? ({ id: str(a[0], 40), name: str(a[1], 40), cap: num(a[2], 0, 9999), tel: str(a[3], 24).replace(/[^\d+#\- ]/g, '') }) : null],
  checks: [c => [c.haz, c.i], (a, ts) => Object.hasOwn(CHECKS, a[0]) && CHECKS[a[0]][a[1]] ? ({ haz: a[0], i: a[1], t: tstr(ts) }) : null],
};
const KEY = /^[a-z0-9]{3}[a-z0-9]{1,8}$|^[CBRN]-\d{1,2}$/;

// 時間戳有九位數，改存相對於 b 的差值可讓 QR 明顯變小。0 代表「未曾修改」，原樣保留。
const relOut = (ts, b) => ts ? ts - b + 1 : 0;
const relIn = (v, b) => v ? v - 1 + b : 0;
export function pack(S, kind, logs = 12) {
  const cut = { log: logs };
  const take = c => { const l = S[c] || []; return cut[c] !== undefined ? (cut[c] ? l.slice(-cut[c]) : []) : l; };
  const all = Object.keys(COLS).flatMap(c => take(c).map(x => x.ts).filter(Boolean));
  const b = all.length ? Math.min(...all) : 0;
  const cols = Object.fromEntries(Object.entries(COLS).map(([c, [enc]]) => [c, take(c).map(x => [x.k, relOut(x.ts, b), ...enc(x)])]));
  return { v: 2, k: kind, i: S.id, t: Date.now(), b, d: S.dev, T: S.term, H: S.holder, R: S.holderRole, eT: S.evacTerm, eH: S.evacHolder,
    g: kind === 'cmd' || kind === 'evac' ? 1 : 0, gT: kind === 'cmd' ? (S.term || 1) + 1 : 0, gE: kind === 'evac' ? (S.evacTerm || 0) + 1 : 0, E: S.ed, X: S.del, x: [Math.max(0, S.log.length - logs), (S.people || []).length],
    F: Object.fromEntries(FIELDS.map(f => [f, S[f] ?? null])), ...cols };
}

const str = (x, n = 120) => typeof x === 'string' ? x.replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200c\u200e-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, '').slice(0, n) : '';
const num = (x, a, b) => typeof x === 'number' && Number.isFinite(x) && x >= a && x <= b ? x : null;
const list = (x, n) => Array.isArray(x) ? x.filter(Array.isArray).slice(0, n) : [];
const pt = x => Array.isArray(x) && num(x[0], -85, 85) != null && num(x[1], -180, 180) != null ? [x[0], x[1]] : null;
const ts = x => num(x, 0, 4e9) ?? 0;
const dev = x => typeof x === 'string' && /^[a-z0-9]{3,4}$/.test(x) ? x : '';
const map = (o, ok, n) => o && typeof o === 'object' && !Array.isArray(o) ? Object.fromEntries(Object.entries(o).filter(([k, v]) => ok(k) && ts(v)).slice(0, n)) : {};

export function unpack(o) {
  if (!o || o.v !== 2 || !['cmd', 'evac', 'rep', 'sync'].includes(o.k) || !/^[a-z0-9]{6}$/.test(o.i)) throw Error('不是風界的交接資料');
  const F = o.F && typeof o.F === 'object' && !Array.isArray(o.F) ? o.F : {};
  const w = Array.isArray(F.wind) ? F.wind : F.wind && typeof F.wind === 'object' ? [F.wind.from, F.wind.speed, F.wind.src] : null;
  const state = {
    id: o.i, dev: dev(o.d), term: num(o.T, 1, 1e6) || 1, holder: dev(o.H), holderRole: ['lead', 'cmd', 'evac'].includes(o.R) ? o.R : 'cmd',
    evacTerm: num(o.eT, 0, 1e6) || 0, evacHolder: dev(o.eH), ed: map(o.E, k => FIELDS.includes(k), 40), del: map(o.X, k => KEY.test(k), 3000),
    haz: Object.hasOwn(HAZ, F.haz) ? F.haz : 'C', un: /^\d{4}$/.test(F.un) ? F.un : null, rowKey: str(F.rowKey, 12) || null, container: str(F.container, 80) || null,
    size: F.size === 'large' ? 'large' : 'small', time: F.time === 'night' ? 'night' : 'day', timeAuto: F.timeAuto !== false, fire: !!F.fire,
    at: pt(F.at), atSrc: str(F.atSrc), windAt: num(F.windAt, 0, 4e12) || 0, notes: str(F.notes, 2000),
    wind: w && num(w[0], 0, 360) != null ? { from: w[0], speed: num(w[1], 0, 120), src: str(w[2]) } : null,
    bureau: F.bureau && typeof F.bureau === 'object' && !Array.isArray(F.bureau) ? { t: str(F.bureau.t, 24), who: str(F.bureau.who, 40), x: str(F.bureau.x, 300), p: F.bureau.p === 1 ? 1 : 0 } : null,
    people: [],
  };
  const base = num(o.b, 0, 4e9) || 0;
  for (const [c, [, dec]] of Object.entries(COLS)) {
    const seen = new Set();
    state[c] = list(o[c], 600).map(a => {
      const tv = num(a[1], 0, 4e9); if (!KEY.test(a[0]) || tv === null || seen.has(a[0])) return null; seen.add(a[0]);
      const ts = relIn(tv, base);
      const v = dec(a.slice(2), ts); if (!v || (c === 'marks' && !(Object.hasOwn(MARKS, v.kind) && v.at))) return null;
      return { k: a[0], ts, ...v };
    }).filter(Boolean);
  }
  const miss = Array.isArray(o.x) ? [num(o.x[0], 0, 1e6) || 0, num(o.x[1], 0, 1e6) || 0] : [0, 0];
  return { kind: o.k, id: o.i, at: num(o.t, 1.6e12, 4e12) || 0, grant: o.g === 1, grantTerm: num(o.gT, 0, 1e6) || 0, grantEvac: num(o.gE, 0, 1e6) || 0, miss, state };
}
// 依 QR 可掃描的長度逐步減少時間軸筆數；其餘內容不刪。
// QR 愈密愈難掃，尤其在強光下。超過上限時先減少時間軸筆數，其餘內容不刪。
export async function makeLink(S, kind, base, max = 880) {
  let url, data;
  for (const n of [12, 6, 3, 0]) {
    data = await encode(pack(S, kind, n)); url = `${base}#h=${data}`;
    if (url.length <= max || !n) break;
  }
  return { url, code: confirmCode(data), logs: Math.min(12, S.log.length), fits: url.length <= 2900, dense: url.length > max };
}
