import test from 'node:test'; import assert from 'node:assert/strict';
import * as c from '../js/core.js'; import { ZH } from '../js/content.js';
const near = (a, b, t) => assert.ok(Math.abs(a - b) <= t, `${a} vs ${b}`);
const P = [25.06, 121.46];
test('下風正方形：邊長正確且在下風側', () => {
  const s = c.downwindSquare(P, 300, 300);
  for (let i = 0; i < 4; i++) near(c.distance(s[i], s[(i + 1) % 4]), 300, 0.5);
  const mid = [(s[1][0] + s[2][0]) / 2, (s[1][1] + s[2][1]) / 2];
  near(c.bearing(P, mid), 120, 0.5); near(c.distance(P, mid), 300, 0.5);
});
test('風速分級邊界', () => { assert.equal(c.windBand(2.7), 'low'); assert.equal(c.windBand(3), 'mod'); assert.equal(c.windBand(5.6), 'high'); });
test('CAS 檢查碼全部有效', () => { for (const [u, n, cas] of ZH) if (cas) assert.ok(c.casValid(cas), u + n + cas); assert.equal(new Set(ZH.map(z => z[0])).size, ZH.length); });
test('輻射換算', () => { near(c.convert('dose', 1, 'Sv', 'rem'), 100, 1e-9); near(c.convert('activity', 1, 'Ci', 'GBq'), 37, 1e-9); assert.equal(c.inverseSquare(100, 1, 2), 25); near(c.stayMinutes(1, 100), 600, 1e-9); });
const v = m => ({ m });
const D = { guides: { 111: { id: '111', isolateM: 100, fireM: 800 }, 124: { id: '124', isolateM: 100, fireM: 800 } }, substances: [{ un: '9001', name: 'Test gas', guide: '124', tih: true }],
  table1: [{ key: 'a', un: '9001', small: { iso: 10, day: v(20), night: v(30) }, large: 'T3' }], table3: { 9001: [{ container: 'X', iso: 50, day: { low: v(90), mod: v(60), high: v(40) }, night: { low: v(95), mod: v(65), high: v(45) } }] } };
test('隔離距離判讀', () => {
  const substance = D.substances[0], z = o => c.zoneFor(D, { substance, size: 'small', time: 'day', ...o });
  assert.equal(z({}).down, 20); assert.equal(z({ time: 'night' }).down, 30);
  assert.equal(z({ size: 'large' }).down, 90, '風速未知取最大'); assert.equal(z({ size: 'large', windSpeed: 6 }).down, 40);
  assert.deepEqual([z({ fire: true }).iso, z({ fire: true }).down], [800, 20]);
  assert.equal(z({ substance: null }).iso, 100); assert.equal(c.zoneFor({ guides: {}, table1: [] }, {}).iso, null);
});
test('KML 跳脫特殊字元並封閉多邊形', () => { const k = c.buildKml('a<b', [{ name: '&', style: 'zone', ring: [[1, 2], [3, 4], [5, 6]] }]); assert.match(k, /a&lt;b/); assert.match(k, /2\.000000,1\.000000,0 .* 2\.000000,1\.000000,0/); });
test('氣象站過濾無效值', () => { const s = (d, w) => ({ StationName: 'x', GeoInfo: { Coordinates: [{ CoordinateName: 'WGS84', StationLatitude: 25, StationLongitude: 121 }] }, WeatherElement: { WindDirection: d, WindSpeed: w } }); assert.equal(c.parseStations({ cwaopendata: { dataset: { Station: [s('90', '2.5'), s('-99', '2'), s('990', '1'), s('90', '-99')] } } }).length, 1); });

import { readFileSync } from 'node:fs';
const E = JSON.parse(readFileSync(new URL('../data/erg.json', import.meta.url)));
const by = u => E.substances.find(s => s.un === u), q = (u, o) => c.zoneFor(E, { substance: by(u), size: 'small', time: 'day', ...o });
test('ERG 實際資料：氯氣 1017', () => {
  assert.equal(by('1017').guide, '124'); assert.equal(by('1017').tih, 1);
  assert.deepEqual([q('1017').iso, q('1017').mi, q('1017', { time: 'night' }).mi], [60, '0.2', '0.9']);
  const r = q('1017', { size: 'large', container: 'Rail tank car', windSpeed: 2, time: 'night' }); assert.deepEqual([r.iso, r.mi, r.plus], [1000, '7.0+', true]);
  assert.equal(q('1017', { fire: true }).iso, 800);
});
test('ERG 實際資料：未列表 1 者', () => { assert.deepEqual([q('1203', { size: 'large' }).iso, q('1203', { size: 'large' }).down], [50, 300]); assert.equal(c.zoneFor(E, { substance: null, size: 'small', time: 'day' }).iso, 100); });
test('ERG 資料完整性', () => {
  for (const s of E.substances) assert.ok(E.guides[s.guide], s.un); for (const r of E.table1) assert.ok(by(r.un), r.un);
  for (const z of ZH) assert.ok(by(z[0]), '中文表含 ERG 未收錄編號 ' + z.join());
  for (const s of E.substances) for (const size of ['small', 'large']) for (const time of ['day', 'night']) assert.ok(c.zoneFor(E, { substance: s, size, time }).iso > 0, s.un + size);
});

const H = JSON.parse(readFileSync(new URL('../data/hsinchu.json', import.meta.url)));
test('多邊形重疊與距離', () => {
  const box = (y, x, s) => [[y, x], [y, x + s], [y + s, x + s], [y + s, x]];
  assert.ok(c.overlaps(box(0, 0, 2), box(1, 1, 2))); assert.ok(c.overlaps(box(0, 0, 9), box(3, 3, 1))); assert.ok(!c.overlaps(box(0, 0, 1), box(5, 5, 1)));
  assert.ok(c.overlaps([[4, 0], [4, 9], [5, 9], [5, 0]], [[0, 4], [0, 5], [9, 5], [9, 4]]), '十字交叉、頂點皆不在內');
  assert.equal(c.distToRing([0.5, 0.5], box(0, 0, 1)), 0); near(c.distToRing([0.5, 1.01], box(0, 0, 1)), 1112, 2);
});
test('新竹縣圖層', () => {
  assert.equal(H.camps.length, 17); assert.ok(c.pointIn([24.8268, 121.0130], H.county), '竹北縣府'); assert.ok(!c.pointIn([25.04, 121.51], H.county), '臺北');
  for (const k of H.camps) { assert.deepEqual(Object.keys(k), ['name', 'kind', 'ring']); assert.ok(k.ring.some(p => c.pointIn(p, H.county)), k.name); }
});
