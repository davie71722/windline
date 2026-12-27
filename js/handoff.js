// 交接資料的打包、壓縮與驗證。資料放在網址 # 之後，瀏覽器不會把它送往伺服器。
// 掃描到的內容一律視為不可信，unpack 只放行符合格式的欄位。
import { circle } from './core.js';
import { MARKS, CHECKS, TRIAGE } from './content.js';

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

const r5 = p => p.map(x => +x.toFixed(5)), HAZ = 'CBRN', ROLES = ['cmd', 'evac', 'rep'];
const evacPart = S => ({ q: S.pts.map(p => [p.id, p.t, p.d ? 1 : 0, p.h, p.v, p.out, p.in]), H: S.hosp.map(h => [h.id, h.name, h.cap, h.tel]), b: S.bureau });
export function pack(S, kind, logs = 12) {
  if (kind === 'rep') return { v: 1, k: kind, i: S.id, t: Date.now(), ...evacPart(S) };
  return { v: 1, k: kind, i: S.id, t: Date.now(), z: S.haz, u: S.un, y: S.rowKey, s: S.size === 'small' ? 0 : 1, m: S.time === 'day' ? 0 : 1, g: S.timeAuto ? 1 : 0, x: [Math.max(0, S.log.length - logs), (S.people || []).length], f: S.fire ? 1 : 0, c: S.container,
    a: S.at && r5(S.at), A: S.atSrc, w: S.wind && [Math.round(S.wind.from), S.wind.speed, S.wind.src],
    M: S.marks.map(m => [m.k, m.name, ...r5(m.at)]), Z: S.zones.map(z => z.r ? [z.name, r5(z.c), z.r] : [z.name, z.ring.map(r5)]),
    C: Object.entries(S.checks).map(([k, v]) => [k, Object.entries(v)]).filter(x => x[1].length),
    r: S.readings.map(r => [r.v, r.n, r.t]), o: S.orders.map(o => [o.s, o.x, o.t]), n: S.notes, l: logs ? S.log.slice(-logs).map(l => [l.t, l.x]) : [], e: S.evacOut ? 1 : 0, ...evacPart(S) };
}

const str = (x, n = 120) => typeof x === 'string' ? x.replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200c\u200e-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, '').slice(0, n) : '';
const num = (x, a, b) => typeof x === 'number' && Number.isFinite(x) && x >= a && x <= b ? x : null;
const list = (x, n) => Array.isArray(x) ? x.filter(Array.isArray).slice(0, n) : [];
const pt = x => Array.isArray(x) && num(x[0], -85, 85) != null && num(x[1], -180, 180) != null ? [x[0], x[1]] : null;
const evacIn = o => ({
  pts: list(o.q, 500).map(q => ({ id: str(q[0], 12), t: Object.hasOwn(TRIAGE, q[1]) ? q[1] : 'Y', d: q[2] === 1, h: str(q[3], 40), v: str(q[4], 20), out: str(q[5], 24), in: str(q[6], 24) })).filter(p => p.id),
  hosp: list(o.H, 30).map(h => ({ id: str(h[0], 40), name: str(h[1], 40), cap: num(h[2], 0, 99999), tel: str(h[3], 24).replace(/[^\d+#\- ]/g, '') })).filter(h => h.id && h.name),
  bureau: o.b && typeof o.b === 'object' ? { t: str(o.b.t, 24), who: str(o.b.who, 40), x: str(o.b.x, 300), p: o.b.p === 1 ? 1 : 0 } : null,
});
export function unpack(o) {
  if (!o || o.v !== 1 || !ROLES.includes(o.k) || !/^[a-z0-9]{6}$/.test(o.i)) throw Error('不是風界的交接資料');
  const head = { kind: o.k, id: o.i, at: num(o.t, 1.6e12, 4e12) || 0 };
  if (o.k === 'rep') return { ...head, state: evacIn(o) };
  const w = Array.isArray(o.w) ? o.w : null;
  const miss = Array.isArray(o.x) ? [num(o.x[0], 0, 1e6) || 0, num(o.x[1], 0, 1e6) || 0] : [0, 0];
  return { ...head, miss, state: {
    id: o.i, haz: HAZ.includes(o.z) && o.z ? o.z[0] : 'C', un: /^\d{4}$/.test(o.u) ? o.u : null, rowKey: str(o.y, 12) || null, size: o.s ? 'large' : 'small', time: o.m ? 'night' : 'day', timeAuto: o.g === 1, fire: !!o.f, container: str(o.c, 80) || null,
    at: pt(o.a), atSrc: str(o.A), wind: w && num(w[0], 0, 360) != null ? { from: w[0], speed: num(w[1], 0, 120), src: str(w[2]) } : null,
    marks: list(o.M, 200).filter(m => Object.hasOwn(MARKS, m[0]) && pt([m[2], m[3]])).map(m => ({ k: m[0], name: str(m[1], 60), at: [m[2], m[3]] })),
    zones: list(o.Z, 50).map(z => { const name = str(z[0], 60) || '管制區', c = pt(z[1]), r = num(z[2], 1, 200000); if (c && r) return { name, c, r, ring: circle(c, r) }; const ring = list(z[1], 300).map(pt).filter(Boolean); return ring.length > 2 ? { name, ring } : null; }).filter(Boolean),
    checks: Object.fromEntries(list(o.C, 4).filter(c => Object.hasOwn(CHECKS, c[0])).map(([k, v]) => [k, Object.fromEntries(list(v, 40).filter(x => /^\d+$/.test(x[0]) && CHECKS[k][x[0]]).map(x => [x[0], str(x[1], 24)]))])),
    readings: list(o.r, 300).filter(r => num(r[0], 0, 1e12) != null).map(r => ({ v: r[0], n: str(r[1], 60), t: str(r[2], 24) })),
    orders: list(o.o, 100).map(x => ({ s: str(x[0], 60), x: str(x[1], 1000), t: str(x[2], 24) })), notes: str(o.n, 2000),
    log: list(o.l, 500).map(l => ({ t: str(l[0], 24), x: str(l[1], 300) })), evacOut: o.e === 1, ...evacIn(o) } };
}
// 依 QR 可掃描的長度逐步減少時間軸筆數；其餘內容不刪。
export async function makeLink(S, kind, base, max = 1500) {
  let url; for (const n of [12, 6, 3, 0]) { const data = await encode(pack(S, kind, n)); url = `${base}#h=${data}`; if (url.length <= max || !n || kind === 'rep') return { url, code: confirmCode(data), logs: Math.min(n, S.log.length), fits: url.length <= 2900 }; }
}
