// 獨立審核（2026-12）所列問題的回歸測試。
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync, readdirSync } from 'node:fs';
import * as c from '../js/core.js'; import * as h from '../js/handoff.js'; import * as ev from '../js/evac.js'; import { VERSION } from '../js/content.js';
const root = new URL('../', import.meta.url), read = f => readFileSync(new URL(f, root), 'utf8'), E = JSON.parse(read('data/erg.json'));
const sub = u => E.substances.find(s => s.un === u), z = (u, o) => c.zoneFor(E, { substance: sub(u), size: 'large', time: 'night', ...o });
const multi = Object.entries(Object.groupBy(E.table1, r => r.un)).filter(x => x[1].length > 1);
test('28 個多列編號：未確認時一律不小於任何一列', () => {
  assert.equal(multi.length, 28);
  for (const [un, rows] of multi) for (const size of ['small', 'large']) for (const time of ['day', 'night']) for (const windSpeed of [undefined, 1, 4, 9]) {
    const d = z(un, { size, time, windSpeed });
    for (const r of rows) { const x = z(un, { size, time, windSpeed, rowKey: r.key }); assert.ok(d.down >= x.down && d.iso >= x.iso, `${un} ${size} ${time}`); if (x.down < d.down) assert.ok(x.notes.some(n => /遇水注意|若實際為/.test(n)), `${un} 選較小列須提醒`); }
  }
});
test('遇水反應 UN 1836：預設採入水，選陸上仍提醒', () => {
  assert.equal(z('1836').mi, '7.0+'); assert.match(z('1836').notes[0], /洩漏入水/);
  const land = E.table1.find(r => r.un === '1836' && !r.water); const x = z('1836', { rowKey: land.key }); assert.equal(x.mi, '0.4'); assert.match(x.notes[0], /遇水注意.*600 m.*11\.3 km\+/);
  assert.match(z('1836', { rowKey: land.key, fire: true }).notes.join(), /遇水注意/, '涉火時也要提醒');
});
test('ERG 抽驗值鎖定（英里原值）', () => {
  const T = 'Rail tank car', rows = [['1017', 'small', 'day', '0.2', 60], ['1017', 'small', 'night', '0.9', 60], ['1005', 'small', 'day', '0.1', 30], ['1079', 'small', 'day', '0.4', 100], ['1079', 'small', 'night', '1.6', 100], ['1052', 'small', 'day', '0.1', 30], ['1052', 'small', 'night', '0.3', 30], ['1831', 'small', 'day', '0.2', 60], ['1831', 'large', 'day', '1.8', 300], ['1831', 'large', 'night', '4.0', 300]];
  for (const [u, size, time, mi, iso] of rows) { const x = z(u, { size, time }); assert.deepEqual([x.mi, x.iso], [mi, iso], u + size + time); }
  for (const [u, v] of Object.entries({ 1017: ['6.0', '3.9', '3.2'], 1005: ['1.0', '0.8', '0.6'], 1079: ['7.0+', '7.0+', '4.3'], 1052: ['2.1', '1.3', '1.1'] })) assert.deepEqual([1, 4, 9].map(w => z(u, { time: 'day', container: T, windSpeed: w }).mi), v, u);
  for (const [u, m] of [['1017', 800], ['1005', 1600], ['1203', 800]]) assert.equal(E.guides[sub(u).guide].fireM, m);
});
test('日夜依日出日落', () => {
  const at = [24.83, 121.01], n = s => c.isNight(Date.parse(s + '+08:00'), at);
  // 新竹：冬至約 06:37 / 17:11，夏至約 05:06 / 18:47
  assert.deepEqual(['2026-12-21T06:25', '2026-12-21T06:50', '2026-12-21T17:00', '2026-12-21T17:25', '2026-06-21T04:55', '2026-06-21T05:20', '2026-06-21T18:35', '2026-06-21T19:00'].map(n), [true, false, false, true, true, false, false, true]);
});
const base = () => ({ id: 'abc123', haz: 'C', un: null, size: 'small', time: 'day', timeAuto: true, marks: [], zones: [], checks: {}, readings: [], orders: [], notes: '', log: [], pts: [], hosp: [], bureau: null, people: [] });
test('接收端得知沒帶過來的項目，且名冊不外流', () => {
  const S = { ...base(), log: Array.from({ length: 20 }, () => ({ t: '', x: 'x' })), people: [{ n: '王小明', s: '有症狀', t: '' }, { n: 'B', s: '', t: '' }] }, p = h.pack(S, 'cmd', 12);
  assert.deepEqual(h.unpack(p).miss, [8, 2]); assert.ok(!JSON.stringify(p).includes('王小明')); assert.equal(h.unpack(p).state.timeAuto, true);
});
test('濾除零寬與雙向控制字元', () => { const p = h.pack({ ...base(), marks: [{ k: 'cmd', name: '指\u200b揮\u202e站\u2066', at: [24, 121] }] }, 'cmd'); assert.equal(h.unpack(p).state.marks[0].name, '指揮站'); });
test('超長回報標示為無法做成 QR', async () => {
  const S = { ...base(), pts: Array.from({ length: 500 }, (_, i) => ({ id: `P-${i}`, t: 'R', d: false, h: Math.random().toString(36), v: Math.random().toString(36), out: '', in: '' })) }; assert.equal((await h.makeLink(S, 'rep', 'https://x/')).fits, false);
});
test('衛生局尚未聯絡上時不宣稱已通報', () => { const S = { ...base(), bureau: { t: '16:00', who: '', x: '', p: 1 } }; assert.match(ev.evacSummary(S).join(), /尚未完成通報/); assert.equal(h.unpack(h.pack(S, 'rep')).state.bureau.p, 1); });
test('版本一致，離線快取涵蓋所有程式與資料', () => {
  const sw = read('sw.js'); assert.ok(sw.includes(`'windline-${VERSION}'`));
  for (const d of ['js', 'data', 'css']) for (const f of readdirSync(new URL(d + '/', root))) assert.ok(sw.includes(`'${d}/${f}'`), f);
});
