import test from 'node:test'; import assert from 'node:assert/strict';
import * as h from '../js/handoff.js';
const t = '2026/12/25 16:20:11';
export const full = () => ({ id: 'abc123', haz: 'C', un: '1017', rowKey: '120', size: 'large', time: 'night', fire: false, container: 'Rail tank car', at: [24.895001, 121.045001], atSrc: 'GPS，誤差約 8 m', wind: { from: 45, speed: 2.1, src: '湖口測站' },
  marks: [{ k: 'cmd', name: '指揮站', at: [24.9, 121.05] }, { k: 'aid', name: '', at: [24.91, 121.06] }], zones: [{ name: '封鎖', c: [24.895, 121.045], r: 500, ring: [] }, { name: '多邊', ring: [[24.8, 121], [24.9, 121], [24.9, 121.1]] }],
  checks: { C: { 0: t, 3: t } }, readings: [], orders: [], notes: '北側有學校', log: Array.from({ length: 30 }, (_, i) => ({ t, x: `第 ${i} 筆紀事：確認現場狀況` })), evacOut: false,
  pts: Array.from({ length: 12 }, (_, i) => ({ id: `P-${i + 1}`, t: 'RYGB'[i % 4], d: i % 2 === 0, h: 'ty', v: '91', out: '', in: '' })), hosp: [{ id: 'ty', name: '東元綜合醫院', cap: 5, tel: '03-552-7000' }], bureau: null });
test('交接內容來回一致', async () => {
  const S = full(), { state: r, kind, id } = h.unpack(await h.decode(await h.encode(h.pack(S, 'cmd'))));
  assert.deepEqual([kind, id, r.un, r.size, r.time, r.container, r.notes, r.wind], ['cmd', 'abc123', '1017', 'large', 'night', 'Rail tank car', '北側有學校', S.wind]);
  assert.deepEqual(r.pts, S.pts); assert.deepEqual(r.checks, S.checks); assert.equal(r.zones[0].r, 500); assert.equal(r.zones[1].ring.length, 3); assert.equal(r.log.at(-1).x, S.log.at(-1).x);
});
test('連結長度可做成 QR，姓名名冊不外帶', async () => {
  const S = { ...full(), people: [{ n: '王小明', s: '有症狀' }] }, l = await h.makeLink(S, 'cmd', 'https://davie71722.github.io/windline/');
  assert.ok(l.url.length <= 1500, `${l.url.length}`); assert.match(l.code, /^\d{4}$/); assert.ok(!JSON.stringify(h.pack(S, 'cmd')).includes('王小明'));
});
test('惡意或損毀內容', async () => {
  for (const s of ['', 'zAAAA', 'x' + 'A'.repeat(20), 'z' + '!'.repeat(20)]) await assert.rejects(h.decode(s));
  for (const o of [null, {}, { v: 1, k: 'root', i: 'abc123' }, { v: 1, k: 'cmd', i: '<b>' }]) assert.throws(() => h.unpack(o));
  const r = h.unpack({ v: 1, k: 'cmd', i: 'abc123', z: 'X', u: '1017<', a: ['24', 121], w: [999, 1, 'x'], M: [['__proto__', 'x', 1, 1], ['cmd', 'x', NaN, 1]], C: [['constructor', [[0, 'x']]]], q: [['P-1', 'constructor', 1]], H: [['x', '院', -5, 'javascript:1']], Z: [['z', [1, 2], 9e9]] }).state;
  assert.deepEqual([r.haz, r.un, r.at, r.wind, r.marks, r.checks, r.zones], ['C', null, null, null, [], {}, []]); assert.equal(r.pts[0].t, 'Y'); assert.deepEqual([r.hosp[0].cap, r.hosp[0].tel], [null, '1']);
  const bomb = await h.encode({ x: 'a'.repeat(900000) }); await assert.rejects(h.decode(bomb), /過大/);
});
