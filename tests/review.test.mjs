// 獨立審核（2026-12）所列問題的回歸測試。
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync, readdirSync } from 'node:fs';
import * as c from '../js/core.js'; import * as h from '../js/handoff.js'; import * as ev from '../js/evac.js'; import { VERSION } from '../js/content.js';
const root = new URL('../', import.meta.url), read = f => readFileSync(new URL(f, root), 'utf8'), E = JSON.parse(read('data/erg.json'));
import { ZH } from '../js/content.js';
{ const m = new Map(ZH.map(z => [z[0], z])); for (const s of E.substances) { const z = m.get(s.un); if (z) { s.zh = z[1]; s.cas = z[2]; } } } // 與 app.js 一樣併入中文名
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
const base = () => ({ id: 'abc123', dev: 'aaa', term: 1, holder: 'aaa', holderRole: 'lead', evacTerm: 0, evacHolder: '', ed: {}, del: {}, haz: 'C', un: null, size: 'small', time: 'day', timeAuto: true, marks: [], zones: [], checks: [], readings: [], orders: [], notes: '', log: [], pts: [], hosp: [], bureau: null, people: [] });
test('接收端得知沒帶過來的項目，且名冊不外流', () => {
  const S = { ...base(), log: Array.from({ length: 20 }, (_, i) => ({ k: 'aaa' + i.toString(36).padStart(3, '0'), ts: 1, t: '', x: 'x' })), people: [{ k: 'p01', ts: 1, n: '王小明', s: '有症狀', t: '' }, { k: 'p02', ts: 1, n: 'B', s: '', t: '' }] }, p = h.pack(S, 'cmd', 12);
  assert.deepEqual(h.unpack(p).miss, [8, 2]); assert.ok(!JSON.stringify(p).includes('王小明')); assert.equal(h.unpack(p).state.timeAuto, true);
});
test('濾除零寬與雙向控制字元', () => { const p = h.pack({ ...base(), marks: [{ k: 'aaa001', ts: 1, kind: 'cmd', name: '指\u200b揮\u202e站\u2066', at: [24, 121] }] }, 'cmd'); assert.equal(h.unpack(p).state.marks[0].name, '指揮站'); });
test('超長回報標示為無法做成 QR', async () => {
  const S = { ...base(), pts: Array.from({ length: 500 }, (_, i) => ({ k: 'aa' + i.toString(36).padStart(4, '0'), ts: 1, id: `P-${i}`, t: 'R', d: false, h: Math.random().toString(36), v: Math.random().toString(36), out: '', in: '' })) }; assert.equal((await h.makeLink(S, 'rep', 'https://x/')).fits, false);
});
test('衛生局尚未聯絡上時不宣稱已通報', () => { const S = { ...base(), bureau: { t: '16:00', who: '', x: '', p: 1 } }; assert.match(ev.evacSummary(S).join(), /尚未完成通報/); assert.equal(h.unpack(h.pack(S, 'rep')).state.bureau.p, 1); });
test('版本一致，離線快取涵蓋所有程式與資料', () => {
  const sw = read('sw.js'); assert.ok(sw.includes(`'windline-${VERSION}'`));
  for (const d of ['js', 'data', 'css']) for (const f of readdirSync(new URL(d + '/', root))) assert.ok(sw.includes(`'${d}/${f}'`), f);
});

// 第二輪自我檢查（隨機操作與損毀輸入）所列問題的回歸測試。
import { ALIAS } from '../js/content.js';
test('搜尋：全形、UN- 前綴、俗名、截斷提示', () => {
  const f = q => c.search(E, q, 40, ALIAS).map(s => s.un);
  for (const q of ['１０１７', 'UN-1017', 'un 1017', 'ＵＮ1017', '氯氣']) assert.ok(f(q).includes('1017'), q);
  for (const [q, u] of Object.entries(ALIAS)) { assert.ok(sub(u), `別名 ${q} 指向不存在的 ${u}`); assert.ok(f(q).includes(u), `${q} 找不到 ${u}`); }
  assert.ok(f('0335').includes('0335'), '前導零'); assert.ok(f('335').includes('0335'), '省略前導零');
  const h = c.search(E, 'TIH', 40, ALIAS); assert.ok(h.total > h.length && h.length === 40);
  for (const q of ['constructor', '__proto__', 'toString', 'valueOf']) assert.equal(c.search(E, q, 40, ALIAS).length, 0, q + ' 不可取到原型鏈屬性');
  assert.equal(c.halfWidth('ＵＮ１０１７　Ａ'), 'UN1017 A');
});
test('醫院可收人數在合理範圍內不被交接改掉', () => {
  const S = { ...base(), hosp: [{ k: 'hosty', ts: 5, id: 'ty', name: '東元', cap: 9999, tel: '03-552-7000' }, { k: 'hosrc', ts: 5, id: 'rc', name: '仁慈', cap: 0, tel: '' }] };
  assert.deepEqual(h.unpack(h.pack(S, 'cmd', 0)).state.hosp, S.hosp);
});
test('ZWJ 表情符號不被濾掉，雙向控制字元仍被濾掉', () => {
  const S = { ...base(), notes: '👨\u200d👩\u200d👧 a\u202eb\u200bc' };
  assert.equal(h.unpack(h.pack(S, 'cmd', 0)).state.notes, '👨\u200d👩\u200d👧 abc');
});
