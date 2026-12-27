// 兩支手機在同一事件上交錯操作的競態測試。
import test from 'node:test'; import assert from 'node:assert/strict';
import * as Y from '../js/sync.js';

const rng = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const fresh = (dev, holder = dev) => ({ dev, id: 'evt001', term: 1, holder, holderRole: 'lead', evacTerm: 0, evacHolder: '', ed: {}, del: {},
  haz: 'C', un: null, rowKey: null, container: null, size: 'small', time: 'day', timeAuto: true, fire: false, at: null, atSrc: '', wind: null, windAt: 0, notes: '', bureau: null,
  ...Object.fromEntries(Y.LISTS.map(c => [c, []])) });
const copy = s => JSON.parse(JSON.stringify(s));

// 模擬一支手機的一次操作。clock 讓兩邊的時間戳可控地交錯。
function act(S, r, clock) {
  const ts = clock(), k = Y.newKey(S.dev), add = (col, o) => S.push ? 0 : S[col].push({ k, ts, ...o });
  const pick = a => a[Math.floor(r() * a.length)];
  switch (pick(['mark', 'pt', 'reading', 'order', 'log', 'check', 'scalar', 'scalar', 'editPt', 'del', 'del'])) {
    case 'mark': add('marks', { kind: 'cmd', name: '標記' + k, at: [24.8 + r(), 121 + r()] }); break;
    case 'pt': add('pts', { id: 'P-' + String(S.pts.length + 1).padStart(3, '0'), t: pick('RYGB'), d: false, h: '', v: '', out: '', in: '' }); break;
    case 'reading': add('readings', { v: Math.round(r() * 500), n: '點' + k, t: '' }); break;
    case 'order': add('orders', { s: '核安會', x: '指示' + k, t: '' }); break;
    case 'log': add('log', { t: '', x: '紀事' + k }); break;
    case 'check': { const haz = pick('CBRN'), i = Math.floor(r() * 8), key = `${haz}-${i}`;
      if (S.checks.some(c => c.k === key) && r() < .5) S.del[key] = ts; else { S.checks = S.checks.filter(c => c.k !== key); S.checks.push({ k: key, ts, haz, i, t: '時間' }); delete S.del[key]; }
      break; }
    case 'scalar': { const f = pick(['un', 'size', 'time', 'fire', 'notes', 'wind', 'at']);
      S[f] = f === 'un' ? pick(['1017', '1005', '1079', null]) : f === 'size' ? pick(['small', 'large']) : f === 'time' ? pick(['day', 'night']) : f === 'fire' ? r() < .5 : f === 'notes' ? '備註' + k : f === 'wind' ? { from: Math.round(r() * 360), speed: 3, src: S.dev } : [24.8 + r(), 121 + r()];
      S.ed[f] = ts; break; }
    case 'editPt': { const p = pick(S.pts.filter(x => !(S.del[x.k] >= x.ts))); if (p) { p.d = !p.d; p.ts = ts; } break; }
    case 'del': { const col = pick(['marks', 'pts', 'readings', 'orders']); const x = pick(S[col].filter(y => !(S.del[y.k] >= y.ts))); if (x) S.del[x.k] = ts; break; }
  }
}

function run(seed, rounds) {
  const r = rng(seed); let t = Y.nowTs();
  const clock = () => (t += Math.floor(r() * 3)); // 兩邊可能在同一秒內各自修改
  const A = fresh('aaa'), B = fresh('bbb', 'aaa');
  const born = new Set(); const snaps = [];
  for (let i = 0; i < rounds; i++) {
    for (const S of [A, B]) if (r() < .8) { act(S, r, clock); for (const c of Y.LISTS) for (const x of S[c]) born.add(x.k); }
    if (r() < .12) snaps.push(copy(r() < .5 ? A : B)); // 可能被晚一步掃到的舊 QR
    if (r() < .18) { // 交接：一方出示 QR，另一方接收
      const [from, to] = r() < .5 ? [A, B] : [B, A];
      const offer = { ...copy(from), term: Y.nextTerm(from), holder: to.dev, holderRole: 'cmd' };
      Object.assign(to, Y.mergeState(to, offer).state);
      Object.assign(from, Y.mergeState(from, { ...offer, dev: from.dev }).state);
    }
    if (r() < .08 && snaps.length) { // 掃到較舊的 QR
      const old = snaps[Math.floor(r() * snaps.length)], S = r() < .5 ? A : B;
      Object.assign(S, Y.mergeState(S, old).state);
    }
    if (r() < .05) { const S = r() < .5 ? A : B; S.term++; S.holder = S.dev; } // 強制取回操作權
  }
  // 最後互相掃一次
  const a2 = Y.mergeState(A, copy(B)).state, b2 = Y.mergeState(B, copy(A)).state;
  const a3 = Y.mergeState(a2, copy(b2)).state, b3 = Y.mergeState(b2, copy(a2)).state;
  return { A: a3, B: b3, born, A1: a2, B1: b2 };
}

test('數百回合交錯操作後，兩支手機內容一致', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { A, B } = run(seed, 300);
    assert.equal(Y.digest(A), Y.digest(B), `種子 ${seed} 未收斂`);
    assert.equal(A.holder, B.holder, `種子 ${seed} 編輯者不一致`);
    assert.ok([A.holder, B.holder].every(h => ['aaa', 'bbb'].includes(h)));
  }
});
test('任何一筆紀錄都不會因為競態而消失', () => {
  for (let seed = 50; seed <= 70; seed++) {
    const { A, born } = run(seed, 200);
    const have = new Set(Y.LISTS.flatMap(c => A[c].map(x => x.k)));
    for (const k of born) assert.ok(have.has(k) || A.del[k], `種子 ${seed} 的 ${k} 既沒保留也沒有刪除紀錄`);
    for (const c of Y.LISTS) for (const x of A[c]) assert.ok(!(A.del[x.k] >= x.ts), '已刪除的資料復活');
  }
});
test('合併可交換、可重複，掃舊 QR 不會倒退', () => {
  for (let seed = 80; seed <= 95; seed++) {
    const { A, B, A1, B1 } = run(seed, 120);
    assert.equal(Y.digest(Y.mergeState(A, copy(B)).state), Y.digest(A), '重複合併應不再改變');
    assert.equal(Y.digest(Y.mergeState(A1, copy(B1)).state), Y.digest(Y.mergeState(B1, copy(A1)).state), '交換順序應得到相同結果');
    const old = copy(A); A.notes = '最新'; A.ed.notes = Y.nowTs() + 999;
    assert.equal(Y.mergeState(A, old).state.notes, '最新', '掃到舊 QR 不可覆蓋較新的內容');
  }
});
test('傷患重號會改號而不是覆蓋', () => {
  const A = fresh('aaa'), B = fresh('bbb');
  A.pts.push({ k: 'a001', ts: 100, id: 'P-001', t: 'R', d: false, h: '', v: '', out: '', in: '' });
  B.pts.push({ k: 'b001', ts: 101, id: 'P-001', t: 'G', d: true, h: '', v: '', out: '', in: '' });
  const { state, notes } = Y.mergeState(A, B);
  assert.equal(state.pts.length, 2); assert.deepEqual(state.pts.map(p => p.id).sort(), ['P-001', 'P-002']);
  assert.match(notes[0], /重複/); assert.equal(A.pts[0].id, 'P-001', '不可改到原本的資料');
});
test('單一欄位取較新的一次修改，並列出兩邊不同之處', () => {
  const A = fresh('aaa'), B = fresh('bbb');
  A.un = '1017'; A.ed.un = 100; B.un = '1005'; B.ed.un = 200;
  A.size = 'large'; A.ed.size = 300; B.size = 'small'; B.ed.size = 100;
  const { state, conflicts } = Y.mergeState(A, B);
  assert.deepEqual([state.un, state.size], ['1005', 'large']);
  assert.deepEqual(conflicts.map(c => [c.f, c.took]).sort(), [['size', 'mine'], ['un', 'theirs']]);
});
