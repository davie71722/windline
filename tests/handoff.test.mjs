import test from 'node:test'; import assert from 'node:assert/strict';
import * as h from '../js/handoff.js';
const TSB = 1577836800000, tstr = ts => new Date(ts * 1000 + TSB).toLocaleString('zh-TW', { hour12: false });
const t = tstr(220000000); // 顯示時間由時間戳還原，不另外放進 QR
let n = 0; const K = () => 'aaa' + (n++).toString(36).padStart(3, '0'), TS = 220000000;
export const full = () => ({ id: 'abc123', dev: 'aaa', term: 3, holder: 'aaa', holderRole: 'lead', evacTerm: 0, evacHolder: '', ed: { un: TS, at: TS }, del: { aaa999: TS },
  haz: 'C', un: '1017', rowKey: '120', size: 'large', time: 'night', timeAuto: false, fire: false, container: 'Rail tank car', at: [24.895001, 121.045001], atSrc: 'GPS，誤差約 8 m', wind: { from: 45, speed: 2.1, src: '湖口測站' },
  marks: [{ k: K(), ts: TS, kind: 'cmd', name: '指揮站', at: [24.9, 121.05] }, { k: K(), ts: TS, kind: 'aid', name: '', at: [24.91, 121.06] }],
  zones: [{ k: K(), ts: TS, name: '封鎖', c: [24.895, 121.045], r: 500, ring: [] }, { k: K(), ts: TS, name: '多邊', ring: [[24.8, 121], [24.9, 121], [24.9, 121.1]] }],
  checks: [{ k: 'C-0', ts: TS, haz: 'C', i: 0, t }, { k: 'C-3', ts: TS, haz: 'C', i: 3, t }], readings: [], orders: [], notes: '北側有學校',
  log: Array.from({ length: 30 }, (_, i) => ({ k: K(), ts: TS + i, t: tstr(TS + i), x: `第 ${i} 筆紀事：確認現場狀況` })),
  pts: Array.from({ length: 12 }, (_, i) => ({ k: K(), ts: TS, id: `P-${i + 1}`, t: 'RYGB'[i % 4], d: i % 2 === 0, h: 'ty', v: '91', out: '', in: '' })),
  hosp: [{ k: 'hosty', ts: TS, id: 'ty', name: '東元綜合醫院', cap: 5, tel: '03-552-7000' }], bureau: null, people: [] });
test('交接內容來回一致', async () => {
  const S = full(), { state: r, kind, id } = h.unpack(await h.decode(await h.encode(h.pack(S, 'cmd'))));
  assert.deepEqual([kind, id, r.un, r.size, r.time, r.container, r.notes, r.wind], ['cmd', 'abc123', '1017', 'large', 'night', 'Rail tank car', '北側有學校', S.wind]);
  assert.deepEqual(r.pts, S.pts); assert.deepEqual(r.checks, S.checks); assert.equal(r.zones[0].r, 500); assert.equal(r.zones[1].ring.length, 3); assert.equal(r.log.at(-1).x, S.log.at(-1).x);
  assert.deepEqual([r.term, r.holder, r.dev, r.ed, r.del, r.timeAuto], [3, 'aaa', 'aaa', S.ed, S.del, false]);
  assert.equal(r.log[0].t, tstr(r.log[0].ts), '顯示時間由時間戳還原');
  assert.deepEqual(r.marks.map(m => m.kind), ['cmd', 'aid']);
});
test('連結長度可做成 QR，姓名名冊不外帶', async () => {
  const S = { ...full(), people: [{ k: 'aaazz1', ts: 1, n: '王小明', s: '有症狀' }] }, l = await h.makeLink(S, 'cmd', 'https://davie71722.github.io/windline/');
  assert.ok(l.url.length <= 1500, `${l.url.length}`); assert.match(l.code, /^\d{4}$/); assert.ok(!JSON.stringify(h.pack(S, 'cmd')).includes('王小明'));
});
test('惡意或損毀內容', async () => {
  for (const s of ['', 'zAAAA', 'x' + 'A'.repeat(20), 'z' + '!'.repeat(20)]) await assert.rejects(h.decode(s));
  for (const o of [null, {}, { v: 2, k: 'root', i: 'abc123' }, { v: 2, k: 'cmd', i: '<b>' }, { v: 1, k: 'cmd', i: 'abc123' }]) assert.throws(() => h.unpack(o));
  const bad = { v: 2, k: 'cmd', i: 'abc123', d: '../', T: -5, H: '__proto__', E: { __proto__: 9, un: 'x', at: 7 }, X: { 'a b': 1, aaa001: 5 },
    F: { haz: 'X', un: '1017<', at: ['24', 121], wind: [999, 1, 'x'], notes: 123 },
    marks: [['aaa001', 5, '__proto__', 'x', 1, 1], ['aaa002', 5, 'cmd', 'x', NaN, 1], ['aaa003', 5, 'cmd', 'ok', 24, 121]],
    checks: [['C-0', 5, 'constructor', 0, 'x'], ['C-9', 5, 'C', 99, 'x']], pts: [['aaa004', 5, 'P-1', 'constructor', 1]],
    hosp: [['aaa005', 5, 'x', '院', -5, 'javascript:1']], zones: [['aaa006', 5, 'z', [1, 2], 9e9]], log: [['dup', 5, 'a', 'b'], ['aaa007', 'x', 'a', 'b'], ['aaa008', -1, 'a', 'b'], ['aaa009', 0, 'a', 'b'], ['aaa009', 9, 'a', 'b']] };
  const r = h.unpack(bad).state;
  assert.deepEqual([r.haz, r.un, r.at, r.wind, r.checks, r.zones, r.notes], ['C', null, null, null, [], [], '']);
  assert.deepEqual([r.term, r.holder, r.dev, r.ed, r.del], [1, '', '', { at: 7 }, { aaa001: 5 }]);
  assert.deepEqual(r.marks.map(m => m.name), ['ok']); assert.equal(r.pts[0].t, 'Y'); assert.deepEqual([r.hosp[0].cap, r.hosp[0].tel], [null, '1']);
  assert.deepEqual(r.log.map(l => [l.k, l.ts]), [['aaa009', 0]], '只留下鍵合法、時間戳有效的那筆，重複鍵取第一筆');
  const bomb = await h.encode({ x: 'a'.repeat(900000) }); await assert.rejects(h.decode(bomb), /過大/);
});
