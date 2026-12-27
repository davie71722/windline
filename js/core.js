// 純函式：不碰 DOM，可用 node --test 測試。
const R = 6371008.8, rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;

export function destination([lat, lng], bearing, m) {
  const d = m / R, b = rad(bearing), p = rad(lat);
  const q = Math.asin(Math.sin(p) * Math.cos(d) + Math.cos(p) * Math.sin(d) * Math.cos(b));
  const l = rad(lng) + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p), Math.cos(d) - Math.sin(p) * Math.sin(q));
  return [deg(q), ((deg(l) + 540) % 360) - 180];
}
export function distance(a, b) {
  const p = rad(b[0] - a[0]), l = rad(b[1] - a[1]);
  const h = Math.sin(p / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(l / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
export function bearing(a, b) {
  const l = rad(b[1] - a[1]), p = rad(a[0]), q = rad(b[0]);
  return (deg(Math.atan2(Math.sin(l) * Math.cos(q), Math.cos(p) * Math.sin(q) - Math.sin(p) * Math.cos(q) * Math.cos(l))) + 360) % 360;
}
// ERG：防護區是邊長等於下風距離的正方形，外洩點位於上風邊中點。
export function downwindSquare(src, windFrom, m) {
  const to = (windFrom + 180) % 360;
  const a = destination(src, to - 90, m / 2), b = destination(src, to + 90, m / 2);
  return [a, destination(a, to, m), destination(b, to, m), b];
}
export const circle = (c, m, n = 72) => Array.from({ length: n + 1 }, (_, i) => destination(c, (i % n) * 360 / n, m));

export function pointIn([y, x], ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = ring[i], [d, e] = ring[j];
    if ((a > y) !== (d > y) && x < (e - b) * (y - a) / (d - a) + b) c = !c;
  }
  return c;
}
const turn = (a, b, c) => Math.sign((b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]));
export function overlaps(p, q) {
  if (pointIn(p[0], q) || pointIn(q[0], p)) return true;
  for (let i = 0; i < p.length; i++) for (let j = 0; j < q.length; j++) {
    const a = p[i], b = p[(i + 1) % p.length], c = q[j], d = q[(j + 1) % q.length];
    if (turn(a, b, c) !== turn(a, b, d) && turn(c, d, a) !== turn(c, d, b)) return true;
  }
  return false;
}
// 點到多邊形邊界的最短距離（公尺）；點在內部則為 0。
export function distToRing(at, ring) {
  if (pointIn(at, ring)) return 0;
  const k = Math.cos(rad(at[0])), f = p => [rad(p[1] - at[1]) * k * R, rad(p[0] - at[0]) * R], v = ring.map(f);
  return Math.min(...v.map((a, i) => { const b = v[(i + 1) % v.length], dx = b[0] - a[0], dy = b[1] - a[1], n = dx * dx + dy * dy, t = n ? Math.max(0, Math.min(1, -(a[0] * dx + a[1] * dy) / n)) : 0; return Math.hypot(a[0] + t * dx, a[1] + t * dy); }));
}

const DIRS = ['北', '北北東', '東北', '東北東', '東', '東南東', '東南', '南南東', '南', '南南西', '西南', '西南西', '西', '西北西', '西北', '北北西'];
export const dirName = d => DIRS[Math.round((((d % 360) + 360) % 360) / 22.5) % 16];
export const windBand = ms => ms * 3.6 < 10 ? 'low' : ms * 3.6 <= 20 ? 'mod' : 'high';
export const fmtDist = (m, plus) => (m == null ? '—' : m >= 1000 ? `${+(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`) + (plus ? '+' : '');

export function casValid(s) {
  const m = /^(\d{2,7})-(\d{2})-(\d)$/.exec(s);
  if (!m) return false;
  const sum = [...(m[1] + m[2])].reverse().reduce((t, c, i) => t + c * (i + 1), 0);
  return sum % 10 === +m[3];
}

// 全形轉半形，供搜尋與確認碼使用。
export const halfWidth = s => String(s).replace(/[\uff01-\uff5e]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/\u3000/g, ' ');
export function search(data, query, limit = 40, alias = {}) {
  const q = halfWidth(query).trim().toLowerCase();
  if (!q) return [];
  const own = k => Object.hasOwn(alias, k) && typeof alias[k] === 'string' ? alias[k] : '';
  const un = (own(query.trim()) || own(q.toUpperCase()) || q).replace(/^(un|na|id)[\s.\-:]*/, '');
  const g = /^(?:指引|guide|g)\s*(\d{3})(p?)$/.exec(q) || /^(1[1-7]\d)(p?)$/.exec(q);
  const score = s => {
    const zh = (s.zh || '').toLowerCase(), en = s.name.toLowerCase();
    if (/^\d{4}$/.test(un)) return s.un === un ? 100 : 0;
    if (/^\d{1,3}$/.test(un) && s.un === un.padStart(4, '0')) return 100;
    if (g) return s.guide === g[1] && (!g[2] || s.p) ? 60 : 0;
    if (q === 'tih' || q === '吸入毒性') return s.tih ? 50 : 0;
    if (q === 'p' || q === '聚合') return s.p ? 50 : 0;
    if (/^\d+-\d*-?\d?$/.test(q)) return (s.cas || '').startsWith(q) ? 90 : 0;
    if (/^\d{1,3}$/.test(un)) return s.un.startsWith(un) ? 40 : 0;
    if (zh === q || en === q) return 95;
    if (zh.startsWith(q) || en.startsWith(q)) return 80;
    return zh.includes(q) || en.includes(q) ? 60 : 0;
  };
  const all = data.substances.map(s => [score(s), s]).filter(x => x[0])
    .sort((a, b) => b[0] - a[0] || !!b[1].zh - !!a[1].zh || a[1].un.localeCompare(b[1].un));
  const out = all.slice(0, limit).map(x => x[1]); out.total = all.length; return out;
}

// 回傳 { iso, down, plus, basis, page, notes[] }；查不到就是 null，絕不以猜測值代替。
export function zoneFor(data, o) {
  const z = spillZone(data, o), g = data.guides[o.substance?.guide || '111'];
  if (!o.fire || !g) return z;
  // ERG：涉火時以橘頁火災距離作為隔離距離，殘留物質的下風防護仍依表 1／表 3。
  if (!g.fireM) return { ...z, notes: ['本指引未列火災距離，請閱讀原文並由指揮官判定。', ...z.notes] };
  return { ...z, iso: Math.max(g.fireM, z.iso || 0), url: g.url, basis: `ERG 指引 ${g.id}「火災」` + (z.down ? `＋${z.basis}` : ''), notes: ['隔離距離採本指引火災項目所列最大值，適用槽車或大量容器捲入火災。', ...z.notes] };
}
function spillZone(data, o) {
  const s = o.substance, g = data.guides[s?.guide || '111'], out = { iso: null, down: null, plus: false, basis: '', url: null, notes: [] };
  if (!g) return { ...out, basis: '尚無 ERG 資料', notes: ['請直接查閱 ERG 原文。'] };
  const rows = s ? data.table1.filter(r => r.un === s.un) : [];
  if (!rows.length) {
    const big = o.size === 'large', notes = ['此物質未列於表 1。以上為指引的初期建議，請依現場偵測與原文擴大範圍。'];
    if (g.solidM) notes.push(`隔離距離以液體計；固體為 ${g.solidM} m。`);
    if (big && !g.largeDownM && !g.largeAllM) notes.push('指引未列大洩漏的固定下風距離，須視需要向下風側加大。');
    return { ...out, iso: Math.max(g.isolateM || 0, big && g.largeAllM || 0) || null, down: big && g.largeDownM || null, basis: `ERG 指引 ${g.id}「${big ? '大洩漏' : '立即隔離'}」`, url: g.url, notes };
  }
  // 同一編號有多列（不同品名、洩漏入水等）時，未確認前採距離最大者；選了較小者則持續提醒。
  const all = rows.map(r => ({ r, z: rowZone(data, o, r, out) })), far = all.reduce((a, b) => (b.z.down || 0) > (a.z.down || 0) ? b : a);
  const pick = all.find(x => x.r.key === o.rowKey), z = { ...(pick || far).z }, label = r => r.water ? '洩漏入水' : r.name;
  if (rows.length > 1) {
    if (!pick) { z.iso = Math.max(...all.map(x => x.z.iso || 0)) || null; if (all.some(x => x.z.down !== far.z.down || x.z.iso !== far.z.iso)) z.notes = [`此編號有 ${rows.length} 種情況，尚未確認，先採距離最大的「${label(far.r)}」。確認後請在上方選擇。`, ...z.notes]; }
    else if ((far.z.down || 0) > (z.down || 0)) z.notes = [`${far.r.water ? '遇水注意：若降雨、射水或流入水體，改採「洩漏入水」' : `若實際為「${label(far.r)}」`}，隔離 ${fmtDist(far.z.iso)}、下風 ${fmtDist(far.z.down, far.z.plus)}。`, ...z.notes];
  }
  return z;
}
function rowZone(data, o, row, out) {
  const v = row[o.size], url = `https://cameochemicals.noaa.gov/unna/${+row.un}`;
  if (v === 'T3') {
    const list = data.table3[row.un] || [], c = list.find(x => x.container === o.container) || list[0];
    if (!c) return { ...out, basis: 'ERG 表 3', notes: ['缺少表 3 資料，請查原文。'] };
    const t = c[o.time], bands = ['low', 'mod', 'high'], known = Number.isFinite(o.windSpeed), notes = [];
    const b = known ? windBand(o.windSpeed) : bands.reduce((a, x) => t[x].m > t[a].m ? x : a);
    if (!o.container && list.length > 1) notes.push(`容器尚未確認，先採距離最大的「${CONTAINER[c.container] || c.container}」。`);
    if (!known) notes.push('風速未知，採三種風速級距中最大的距離。');
    return { ...out, iso: c.iso, down: t[b].m, mi: t[b].mi, plus: !!t[b].plus, basis: `ERG 表 3 · ${CONTAINER[c.container] || c.container}`, url, notes };
  }
  if (!v) return { ...out, basis: 'ERG 表 1', url, notes: ['表 1 無此條件數值，請查原文。'] };
  return { ...out, iso: v.iso, down: v[o.time].m, mi: v[o.time].mi, plus: !!v[o.time].plus, basis: `ERG 表 1 · ${o.size === 'small' ? '小洩漏 ≤ 208 L' : '大洩漏 > 208 L'}`, url,
    notes: row.water ? ['此列適用於洩漏入水的情況。'] : [] };
}
export const CONTAINER = { 'Rail tank car': '鐵路槽車', 'Highway tank truck or trailer': '公路槽車', 'Agricultural nurse tank': '農用槽車', 'Multiple small cylinders': '多個小鋼瓶', 'Multiple ton cylinders': '多個噸級鋼瓶', 'Multiple small cylinders or single ton cylinder': '多個小鋼瓶或單一噸級鋼瓶' };

// ERG 的白天指日出到日落。以太陽高度角判定（日出日落定義 -0.833 度）。
export function sunAltitude(ms, [lat, lng]) {
  const d = ms / 864e5 - 10957.5, g = rad((357.529 + 0.98560028 * d) % 360), q = 280.459 + 0.98564736 * d;
  const l = rad((q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) % 360), e = rad(23.439 - 0.00000036 * d);
  const ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)), dec = Math.asin(Math.sin(e) * Math.sin(l));
  const h = rad((280.46061837 + 360.98564736629 * d + lng) % 360) - ra;
  return deg(Math.asin(Math.sin(rad(lat)) * Math.sin(dec) + Math.cos(rad(lat)) * Math.cos(dec) * Math.cos(h)));
}
export const isNight = (ms, at) => sunAltitude(ms, at) < -0.833;

const UNITS = {
  dose: { label: '等效劑量', u: { 'Sv': 1, 'mSv': 1e-3, 'µSv': 1e-6, 'nSv': 1e-9, 'rem': 1e-2, 'mrem': 1e-5 } },
  absorbed: { label: '吸收劑量', u: { 'Gy': 1, 'mGy': 1e-3, 'µGy': 1e-6, 'rad': 1e-2, 'mrad': 1e-5 } },
  activity: { label: '活度', u: { 'Bq': 1, 'kBq': 1e3, 'MBq': 1e6, 'GBq': 1e9, 'TBq': 1e12, 'Ci': 3.7e10, 'mCi': 3.7e7, 'µCi': 3.7e4 } },
};
export const units = UNITS;
export const convert = (kind, v, from, to) => v * UNITS[kind].u[from] / UNITS[kind].u[to];
export const inverseSquare = (rate, d1, d2) => rate * (d1 / d2) ** 2;
export const stayMinutes = (limit_mSv, rate_uSvh) => rate_uSvh > 0 ? limit_mSv * 1000 / rate_uSvh * 60 : Infinity;

export function parseStations(json) {
  return (json?.cwaopendata?.dataset?.Station || []).map(s => {
    const c = (s.GeoInfo?.Coordinates || []).find(x => x.CoordinateName === 'WGS84') || {};
    return { name: s.StationName, at: [+c.StationLatitude, +c.StationLongitude], dir: +s.WeatherElement?.WindDirection, speed: +s.WeatherElement?.WindSpeed, time: s.ObsTime?.DateTime };
  }).filter(s => s.at.every(Number.isFinite) && s.at[0] && s.dir >= 0 && s.dir <= 360 && s.speed >= 0);
}
export const minutesOld = (t, now = Date.now()) => Math.round((now - Date.parse(t)) / 60000);
export const nearest = (list, at, n = 3) => list.map(s => ({ ...s, dist: distance(at, s.at) })).sort((a, b) => a.dist - b.dist).slice(0, n);

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export function buildKml(title, features) {
  const xy = p => p.map(([a, b]) => `${b.toFixed(6)},${a.toFixed(6)},0`).join(' ');
  const style = (id, line, fill) => `<Style id="${id}"><LineStyle><color>${line}</color><width>3</width></LineStyle><PolyStyle><color>${fill}</color></PolyStyle></Style>`;
  const close = r => r[0][0] === r.at(-1)[0] && r[0][1] === r.at(-1)[1] ? r : [...r, r[0]];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${esc(title)}</name>${style('iso', 'ff2a2ad0', '552a2ad0')}${style('down', 'ff0a86d8', '440a86d8')}${style('zone', 'ff7a5a10', '447a5a10')}` +
    features.map(f => `<Placemark><name>${esc(f.name)}</name><description>${esc(f.desc)}</description>` + (f.point
      ? `<Point><coordinates>${xy([f.point])}</coordinates></Point>`
      : `<styleUrl>#${f.style}</styleUrl><Polygon><outerBoundaryIs><LinearRing><coordinates>${xy(close(f.ring))}</coordinates></LinearRing></outerBoundaryIs></Polygon>`) + '</Placemark>').join('') + '</Document></kml>\n';
}
