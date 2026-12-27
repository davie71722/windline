import * as C from './core.js';
import { qrcode } from '../vendor/qrcode/qrcode.mjs';
import * as X from './handoff.js';
import * as E from './evac.js';
import * as Y from './sync.js';
import { VERSION, ALIAS, HAZ, ROLE, HOSPITALS, TRIAGE, BUREAU, ZH, PLACARDS, PPE, CHECKS, LINKS, CITIES, TOWNS, MARKS } from './content.js';
const $ = s => document.querySelector(s), { esc, fmtDist } = C, L = window.L;
const VIEWS = { assess: '研判', plot: '標繪', evac: '後送', check: '檢核', hand: '交接' };
const KEY = 'windline.v1';
const HOME = [24.83, 121.01];
const DEV = (() => { try { const d = localStorage.getItem('windline.dev'); if (typeof d === 'string' && /^[a-z0-9]{3,4}$/.test(d)) return d; const n = Y.newDev(); localStorage.setItem('windline.dev', n); return n; } catch { return Y.newDev(); } })();
const newHosp = () => HOSPITALS.map(h => ({ k: 'hos' + h.id, ts: 0, id: h.id, name: h.name, cap: null, tel: h.tel }));
const blank = () => ({ id: [...crypto.getRandomValues(new Uint8Array(6))].map(x => (x % 36).toString(36)).join(''),
  dev: DEV, term: 1, holder: DEV, holderRole: 'lead', evacTerm: 0, evacHolder: '', ed: {}, del: {},
  role: 'lead', recv: null, handAt: '', lockHow: '', mt: 0, savedAt: 0, windAt: 0,
  haz: 'C', view: 'assess', un: null, rowKey: null, container: null, size: 'small', time: C.isNight(Date.now(), HOME) ? 'night' : 'day', timeAuto: true, fire: false,
  at: null, atSrc: '', wind: null, notes: '', bureau: null, camps: true,
  marks: [], zones: [], readings: [], orders: [], log: [], people: [], pts: [], hosp: newHosp(), checks: [] });

// 1.6 以前的資料改成新結構：標記的種類、檢核表、以及用 lock／evacOut 表示的編輯權。
function migrate(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return o;
  if (Array.isArray(o.marks)) o.marks = o.marks.map(m => m && m.kind === undefined && Object.hasOwn(MARKS, m.k) ? { ...m, kind: m.k, k: undefined } : m);
  if (o.checks && !Array.isArray(o.checks)) o.checks = Object.entries(o.checks).flatMap(([haz, v]) => Object.hasOwn(CHECKS, haz) && v && typeof v === 'object' ? Object.entries(v).map(([i, x]) => ({ k: `${haz}-${i}`, ts: 0, haz, i: +i, t: String(x) })) : []);
  if (o.lock !== undefined || o.evacOut !== undefined) {
    o.term = 1; o.holder = o.lock === 'handed' || o.lock === 'evac' ? '' : DEV;
    if (o.lock === 'evac') { o.evacTerm = 1; o.evacHolder = DEV; }
    else if (o.evacOut) { o.evacTerm = 1; o.evacHolder = ''; }
    delete o.lock; delete o.evacOut;
  }
  return o;
}
// 儲存的資料可能被舊版、手動修改或損毀，型別一律重新確認，壞掉的欄位退回預設值。
function clean(raw) {
  const b = blank(), o = migrate(raw); if (!o || typeof o !== 'object' || Array.isArray(o)) return b;
  const pt = v => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite);
  let n = 0;
  const items = (v, f) => Array.isArray(v) ? v.filter(x => x && typeof x === 'object' && !Array.isArray(x) && f(x))
    .map(x => ({ ...x, k: typeof x.k === 'string' && /^[a-z0-9]{3,12}$|^[CBRN]-\d{1,2}$/.test(x.k) ? x.k : `old${(n++).toString(36).padStart(3, '0')}`, ts: Number.isFinite(x.ts) && x.ts >= 0 ? x.ts : 0 })) : [];
  const s = { ...b, ...o, dev: DEV, id: /^[a-z0-9]{6}$/.test(o.id) ? o.id : b.id };
  s.marks = items(o.marks, m => Object.hasOwn(MARKS, m.kind) && pt(m.at));
  s.zones = items(o.zones, z => Array.isArray(z.ring) && z.ring.length > 2 && z.ring.every(pt));
  s.pts = items(o.pts, p => typeof p.id === 'string' && Object.hasOwn(TRIAGE, p.t));
  s.hosp = items(o.hosp, h => typeof h.id === 'string' && typeof h.name === 'string'); if (!s.hosp.length) s.hosp = newHosp();
  s.log = items(o.log, l => typeof l.x === 'string'); s.people = items(o.people, p => typeof p.n === 'string');
  s.readings = items(o.readings, r => Number.isFinite(r.v)); s.orders = items(o.orders, x => typeof x.x === 'string');
  s.checks = items(o.checks, c => Object.hasOwn(CHECKS, c.haz) && CHECKS[c.haz][c.i]);
  const map = (v, n2) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => Number.isFinite(x) && x >= 0).slice(0, n2)) : {};
  s.del = map(o.del, 3000); s.ed = Object.fromEntries(Object.entries(map(o.ed, 40)).filter(([k]) => Y.FIELDS.includes(k)));
  s.at = pt(o.at) ? o.at : null; s.un = /^\d{4}$/.test(o.un) ? o.un : null;
  s.wind = o.wind && typeof o.wind === 'object' && Number.isFinite(o.wind.from) ? { from: o.wind.from, speed: Number.isFinite(o.wind.speed) ? o.wind.speed : null, src: String(o.wind.src ?? '') } : null;
  s.bureau = o.bureau && typeof o.bureau === 'object' && !Array.isArray(o.bureau) ? o.bureau : null;
  s.recv = o.recv && typeof o.recv === 'object' && !Array.isArray(o.recv) ? o.recv : null;
  for (const [k, set] of [['haz', HAZ], ['view', VIEWS], ['role', ROLE]]) if (!Object.hasOwn(set, o[k])) s[k] = b[k];
  for (const k of ['size', 'time']) if (!['small', 'large', 'day', 'night'].includes(o[k])) s[k] = b[k];
  for (const k of ['notes', 'atSrc', 'rowKey', 'container', 'handAt']) if (typeof o[k] !== 'string') s[k] = typeof b[k] === 'string' ? b[k] : null;
  for (const k of ['mt', 'windAt', 'savedAt']) if (!Number.isFinite(o[k])) s[k] = 0;
  s.term = Number.isFinite(o.term) && o.term > 0 ? Math.floor(o.term) : 1;
  s.evacTerm = Number.isFinite(o.evacTerm) && o.evacTerm > 0 ? Math.floor(o.evacTerm) : 0;
  for (const k of ['holder', 'evacHolder']) if (typeof o[k] !== 'string' || !/^[a-z0-9]{3,4}$/.test(o[k])) s[k] = k === 'holder' ? (o.holder === '' ? '' : DEV) : '';
  if (!Object.hasOwn(ROLE, o.holderRole)) s.holderRole = 'lead';
  return s;
}
let S = blank(); try { S = clean(JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { /* 損毀就重新開始 */ }
let D = { guides: {}, substances: [], table1: [], table3: {} }, G = { county: null, camps: [] }, query = '', places = [], stations = [], mode = null;
let lastKey = null, dataState = 'loading';
// 事件內容有變才更新 mt，供接收 QR 時判斷新舊。
const content = () => { const { t, x, ...k } = X.pack(S, 'cmd', 0); return JSON.stringify([k, S.people]); };
const save = () => { const k = content(); if (lastKey !== null && k !== lastKey) S.mt = Date.now(); lastKey = k; try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { toast('無法儲存，請先匯出紀錄'); } };
const now = () => new Date().toLocaleString('zh-TW', { hour12: false });
// 序號存在裝置上，重新整理後不會和先前的項目撞鍵，否則合併時會互相覆蓋。
const nextSeq = () => { const n = (+localStorage.getItem('windline.seq') || 0) + 1; try { localStorage.setItem('windline.seq', n); } catch { /* 無法儲存就用時間補 */ } return n > 1679615 ? Date.now() % 1679616 : n; };
const mk = o => { const ts = Y.nowTs(); return { k: Y.keyFor(S.dev, nextSeq()), ts, ...(typeof o === 'function' ? o(ts) : o) }; };
const log = x => { S.log.push(mk(ts => ({ t: Y.tstr(ts), x }))); };
let tt; const toast = m => { $('#toast').textContent = m; $('#toast').classList.add('on'); clearTimeout(tt); tt = setTimeout(() => $('#toast').classList.remove('on'), 3500); };
const sub = () => D.substances.find(s => s.un === S.un) || null;
const zone = () => C.zoneFor(D, { ...S, substance: sub(), windSpeed: S.wind?.speed });
const nm = s => s ? (s.zh || s.name) : S.un ? `UN ${S.un}${dataState === 'ok' ? '（不在資料庫）' : '（資料未載入）'}` : '物質不明';
// 風速 0 代表靜風，風向沒有意義，一律以全方向處理。
const calm = () => !!S.wind && S.wind.speed === 0;
const windFrom = () => S.wind && !calm() ? S.wind.from : null;
const windAge = () => S.windAt ? Math.floor((Date.now() - S.windAt) / 60000) : null;
const link = (u, t) => `<a href="${esc(u)}" ${u.startsWith('http') ? 'target="_blank" rel="noopener noreferrer"' : ''}>${esc(t)}</a>`;
const page = u => u ? link(u, '原文') : '';
const RO = new Set('fit base camps help closeHelp kml copy print cancel done reclaim record retry update copyEvac notice closeQr qrRep qrSync copyLink'.split(' '));
const editor = () => Y.isEditor(S), evacEditor = () => Y.isEvacEditor(S);
const locked = area => area === 'evac' ? !evacEditor() : !editor();
const lockState = () => editor() ? (evacEditor() ? '' : 'field') : (evacEditor() ? 'evac' : 'none');
// 唯讀時只放行檢視、匯出與計算機；畫面停用與事件處理共用同一判斷。
function allowed(el) {
  const d = el.dataset; if (d.jump || d.set === 'view' || RO.has(d.act) || el.classList.contains('rc') || ['uk', 'uf', 'uv'].includes(el.id)) return true;
  if (d.act === 'reset') return editor(); // 已交接者可能留有唯一完整紀錄，須先取回操作權
  if (d.set === 'role') return editor();
  return !el.closest('#view, #tools, #dial') || !locked(el.closest('[data-area=evac]') ? 'evac' : 'main');
}
const hm = t => String(t).slice(-8, -3);
const seg = (k, o) => `<div class="seg">${Object.entries(o).map(([v, t]) => `<button data-set="${k}" data-v="${v}" aria-pressed="${String(S[k]) === v}">${t}</button>`).join('')}</div>`;

/* ---------- 地圖 ---------- */
const map = L.map('map', { zoomControl: false });
const home = () => G.county ? map.fitBounds(G.county, { padding: [6, 6], animate: false }) : map.setView([24.72, 121.13], 10); home();
L.control.zoom({ position: 'bottomright' }).addTo(map); L.control.scale({ imperial: false, position: 'bottomright' }).addTo(map);
const nlsc = l => L.tileLayer(`https://wmts.nlsc.gov.tw/wmts/${l}/default/GoogleMapsCompatible/{z}/{y}/{x}`, { maxZoom: 20, maxNativeZoom: 19, attribution: '© 內政部國土測繪中心' });
const bases = [['街道', L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 20, maxNativeZoom: 19, attribution: '© OpenStreetMap contributors' })], ['臺灣電子地圖', nlsc('EMAP')], ['正射影像', nlsc('PHOTO2')]];
let bi = 0; bases[0][1].addTo(map);
bases.forEach(([n, l]) => { let miss = 0, told = false; l.on('loading', () => { miss = 0; }).on('tileerror', () => { if (++miss === 4 && !told) { told = true; toast(`${n}底圖載入失敗，可按「底圖」切換`); } }); });
const local = L.layerGroup().addTo(map);
const layer = L.layerGroup().addTo(map), draft = L.layerGroup().addTo(map);
let extent = null;
function drawLocal() {
  local.clearLayers();
  if (G.county) L.polygon(G.county, { color: '#12332f', weight: 2, dashArray: '2 6', fill: false, interactive: false }).addTo(local);
  if (S.camps) G.camps.forEach(c => L.polygon(c.ring, { color: '#4d5a1e', weight: 2, fillColor: '#6b7a2a', fillOpacity: .22 }).bindTooltip(`${esc(c.name)}（${c.kind}）`, { sticky: true }).addTo(local));
  local.eachLayer(l => l.bringToBack());
  HOSPITALS.forEach(h => L.marker(h.at, { bubblingMouseEvents: true, icon: L.divIcon({ className: '', iconSize: [26, 26], html: '<div class="pin hos">醫</div>' }) }).bindTooltip(`${h.name}（化災責任醫院）`).addTo(local)); $('#campbtn').setAttribute('aria-pressed', S.camps);
}
// 目前隔離／下風範圍；風向未知時以整圓計。
function hazard() {
  if (!S.at || S.haz !== 'C') return {};
  const z = zone();
  return { iso: z.iso && C.circle(S.at, z.iso), down: z.down && (windFrom() != null ? C.downwindSquare(S.at, windFrom(), z.down) : C.circle(S.at, z.down)) };
}
function campHits() {
  if (!S.at) return [];
  const h = hazard();
  return G.camps.map(c => ({ ...c, dist: C.distToRing(S.at, c.ring), hit: C.pointIn(S.at, c.ring) ? '事故點位於範圍內' : h.iso && C.overlaps(h.iso, c.ring) ? '涉及初始隔離區' : h.down && C.overlaps(h.down, c.ring) ? '涉及下風防護區' : '' })).sort((a, b) => !!b.hit - !!a.hit || a.dist - b.dist);
}
const campView = () => { const l = campHits(), h = l.filter(c => c.hit); if (!l.length) return ''; return `<h2>周邊軍事用地</h2>${h.length ? `<div class="warn"><b>影響範圍涉及 ${h.length} 處</b>${h.map(c => `<br>${esc(c.name)}：${c.hit}`).join('')}<br>進入或疏散前，請經指揮官與營區聯繫窗口協調。</div>` : `<p>目前範圍未涉及已收錄的軍事用地。最近：${esc(l[0].name)}，約 ${fmtDist(l[0].dist)}。</p>`}<p class="mute">範圍取自 OpenStreetMap 公開資料，可能不完整或過時，不是官方界線。</p>`; };
function drawMap() {
  layer.clearLayers(); extent = null; const grow = l => { l.addTo(layer); const b = l.getBounds(); extent = extent ? extent.extend(b) : L.latLngBounds(b.getSouthWest(), b.getNorthEast()); };
  const z = zone();
  if (S.at && S.haz === 'C') {
    if (z.down) grow(windFrom() != null ? L.polygon(C.downwindSquare(S.at, windFrom(), z.down), { color: '#c77700', weight: 3, dashArray: '9 6', fillOpacity: .2 }) : L.polygon(C.circle(S.at, z.down), { color: '#c77700', weight: 3, dashArray: '3 7', fillOpacity: .1 }));
    if (z.iso) grow(L.polygon(C.circle(S.at, z.iso), { color: '#b52a1c', weight: 3, fillOpacity: .28 }));
    if (windFrom() != null && z.down) L.polyline([S.at, C.destination(S.at, windFrom() + 180, z.down)], { color: '#16211f', weight: 3 }).addTo(layer);
  }
  if (S.at) L.circleMarker(S.at, { radius: 8, color: '#fff', weight: 3, fillColor: '#b52a1c', fillOpacity: 1 }).bindTooltip('事故點').addTo(layer);
  S.zones.forEach(q => grow(L.polygon(q.ring, { color: '#105a7a', weight: 3, fillOpacity: .13 }).bindTooltip(esc(q.name))));
  S.marks.forEach(m => { const [c, t, col] = MARKS[m.kind]; L.marker(m.at, { bubblingMouseEvents: true, icon: L.divIcon({ className: '', iconSize: [30, 30], html: `<div class="pin" style="background:${col}">${c}</div>` }) }).bindTooltip(esc(m.name || t)).addTo(layer); });
  $('#dial').hidden = windFrom() == null; if (windFrom() != null) { $('#needle').setAttribute('transform', `rotate(${windFrom() + 180} 30 30)`); $('#dial').setAttribute('aria-label', `${C.dirName(windFrom())}風 ${Math.round(windFrom())}°，重畫風向`); }
  $('#legend').innerHTML = !S.at ? '尚未設定事故點' : S.haz === 'C' ? `<b>${esc(nm(sub()))}</b>　隔離 ${fmtDist(z.iso)}${z.down ? `・下風 ${fmtDist(z.down, z.plus)}` : ''}<br>${windFrom() != null ? `${C.dirName(windFrom())}風 ${Math.round(windFrom())}°${windAge() >= 30 ? `（${windAge()} 分鐘前）` : ''}` : calm() ? '靜風：全方向標示' : z.down ? '風向未設定：先以全方向標示' : '風向未設定'}` : `${HAZ[S.haz]}災害・事故點已設定`;
}
const fit = () => { map.invalidateSize(); if (extent) map.fitBounds(extent, { padding: [45, 45], maxZoom: 17, animate: false }); else if (S.at) map.setView(S.at, 16, { animate: false }); };
function setMode(m) { mode = m; draft.clearLayers(); $('#hint').hidden = !m; if (m) { $('#hint').innerHTML = `${esc(m.hint)} <button data-act="cancel">取消</button>${m.done ? ' <button class="main" data-act="done">完成</button>' : ''}`; } map.getContainer().style.cursor = m ? 'crosshair' : ''; }
function setAt(at, src) { S.at = at; S.atSrc = src; Y.stamp(S, 'at', 'atSrc'); stations = []; log(`事故點：${at.map(x => x.toFixed(5)).join(', ')}（${src}）`); setMode(null); render(); fit(); toast('事故點已設定'); }
function setWind(from, speed, src) { from = ((from % 360) + 360) % 360; S.wind = { from, speed: Number.isFinite(speed) ? speed : null, src }; S.windAt = Date.now(); Y.stamp(S, 'wind', 'windAt'); log(`風向：${C.dirName(from)}風 ${Math.round(from)}°，${S.wind.speed ?? '風速未知'}${S.wind.speed == null ? '' : ' m/s'}（${src}）`); render(); fit(); }
map.on('click', e => { if (!mode) return; const p = [e.latlng.lat, e.latlng.lng], m = mode; m.click(p); });
const poly = () => { const pts = []; setMode({ hint: '依序點選管制區邊界，至少三點。', click: p => { pts.push(p); draft.clearLayers(); L.polygon(pts, { color: '#105a7a' }).addTo(draft); pts.forEach(q => L.circleMarker(q, { radius: 5 }).addTo(draft)); }, done: () => { if (pts.length < 3) return toast('至少需要三個點'); S.zones.push(mk({ name: $('#zname')?.value.trim().slice(0, 60) || `管制區 ${S.zones.length + 1}`, ring: pts })); log(`新增管制區：${S.zones.at(-1).name}`); setMode(null); render(); } }); };

/* ---------- 畫面 ---------- */
function chem() {
  const s = sub(), z = zone(), rows = s ? D.table1.filter(r => r.un === s.un) : [], t3 = s && D.table3[s.un];
  const hits = C.search(D, query, 40, ALIAS);
  return `<h2>物質</h2>${dataState === 'ok' ? '' : dataState === 'loading' ? '<p class="warn"><b>ERG 資料載入中…</b> 完成前無法判讀距離。</p>' : '<p class="warn"><b>ERG 資料載入失敗，無法判讀距離。</b>請直接查閱 ERG 原文。<br><button data-act="retry">重新載入</button></p>'}
  <label>UN 編號、中英文品名、CAS、指引號、P 或 TIH<input id="q" type="search" value="${esc(query)}" autocomplete="off"></label><div id="hits">${hitList(hits)}</div>
  <div class="jump"><button data-act="unknown" aria-pressed="${!s}">物質不明 111</button><button data-jump="placard">看標示牌</button><button data-jump="ppe">防護裝備</button></div>
  <div class="row" style="margin:10px 0">${s ? `<span class="un mono">${s.un}</span>` : ''}<div class="grow"><b>${esc(nm(s))}</b><div class="mute">${s ? esc(s.name) + (s.cas ? `・CAS ${s.cas}` : '') : '使用指引 111，直到辨識出物質'}</div></div></div>${!s && S.un ? `<p class="warn">${dataState === 'ok' ? `UN ${esc(S.un)} 不在本資料庫，無法判讀距離。請查 ERG 原文，或改以指引 111 處置。` : '資料未載入，暫時無法判讀這個編號的距離。'}</p>` : ''}
  <div class="row">${s?.tih ? '<span class="tag bad">TIH 吸入毒性</span>' : ''}${s?.p ? '<span class="tag bad">P 可能劇烈聚合</span>' : ''}<span class="tag">指引 ${s?.guide || '111'}${s?.p ? 'P' : ''}</span>${page(D.guides[s?.guide || '111']?.url)}</div>
  ${s ? `<p>安全資料：${link('https://ghs.osha.gov.tw/', 'GHS 資料庫')}・${link('https://cameochemicals.noaa.gov/unna/' + +s.un, 'CAMEO')}・${link('https://pubchem.ncbi.nlm.nih.gov/#query=' + encodeURIComponent(s.cas || s.name), 'PubChem')}<span class="mute">　現場請優先採用該產品的 SDS。</span></p>` : ''}
  <details id="placard"><summary>依危害標示找指引</summary><p class="mute">只看到標示牌、沒有編號時使用。取得 UN 編號後請改用編號查詢。</p><ul class="list">${PLACARDS.map(p => `<li class="item"><span class="sw" style="background:${p[2]}"></span><span class="grow"><b>${p[0]}</b> ${p[1]}</span><span>指引 ${p[3]}</span>${page(D.guides[p[3]]?.url)}</li>`).join('')}</ul></details>
  <h2>洩漏情境</h2>${seg('size', { small: '小洩漏 ≤ 208 L', large: '大洩漏 > 208 L' })}${seg('time', { day: '白天', night: '夜間' })}${timeNote()}${seg('fire', { false: '未涉火', true: '容器涉火' })}
  ${rows.length > 1 ? `<label>適用品名／情況<select data-sel="rowKey"><option value="">尚未確認（採最大距離）</option>${rows.map(r => `<option value="${esc(r.key)}" ${r.key === S.rowKey ? 'selected' : ''}>${esc(r.name)}${r.water ? '（洩漏入水）' : ''}</option>`).join('')}</select></label>` : ''}
  ${t3 && S.size === 'large' ? `<label>容器種類<select data-sel="container"><option value="">尚未確認（採最大距離）</option>${t3.map(c => `<option value="${esc(c.container)}" ${c.container === S.container ? 'selected' : ''}>${esc(C.CONTAINER[c.container] || c.container)}</option>`).join('')}</select></label>` : ''}
  <div class="dist" aria-live="polite"><div>初始隔離（半徑）<b>${fmtDist(z.iso)}</b></div><div>下風防護${z.down ? `<b>${fmtDist(z.down, z.plus)}</b>` : '<b class="none">未列</b><small>不代表不需防護，請依偵測向下風擴大</small>'}</div></div>
  <p class="mute">${esc(z.basis)} ${page(z.url)}${z.mi ? `<br>下風原始值 ${esc(z.mi)} 英里，換算後進位至 0.1 km；與 ERG 公制版通常差約 0.1 km，遠距離時可能到 0.3 km。` : ''}</p>${z.notes.map(n => `<p class="warn">${esc(n)}</p>`).join('')}
  ${place()}
  ${campView()}
  <h2>風向風速</h2><p>${S.wind ? `<b>${C.dirName(S.wind.from)}風 ${Math.round(S.wind.from)}°</b>，吹向${C.dirName(S.wind.from + 180)}，${S.wind.speed == null ? '風速未知' : S.wind.speed + ' m/s'} <span class="mute">${esc(S.wind.src)}${windAge() != null ? `・${windAge() < 1 ? '剛才' : windAge() + ' 分鐘前'}設定` : ''}</span>` : '尚未設定。下風距離會先以全方向圓圈標示。'}</p>${calm() ? '<p class="warn">風速 0 m/s（靜風）：風向不可靠，下風範圍以全方向標示。請實測確認。</p>' : ''}${windAge() >= 30 ? `<p class="warn">風向是 ${windAge()} 分鐘前設定的，請重新確認。</p>` : ''}
  <div class="two"><label>風從幾度來<input id="wd" type="number" min="0" max="360" inputmode="numeric" value="${S.wind ? Math.round(S.wind.from) : ''}"></label><label>風速 m/s<input id="ws" type="number" min="0" step="0.1" inputmode="decimal" value="${S.wind?.speed ?? ''}"></label></div>
  <div class="row"><button class="main" data-act="wind">套用風向</button><button data-act="cwa">查氣象署測站</button></div>
  ${stations.length ? `<ul class="list" id="stations">${stations.map((x, i) => `<li><button data-act="station" data-i="${i}"><span><b>${esc(x.name)}</b> ${x.speed === 0 ? '靜風' : `${C.dirName(x.dir)}風 ${x.dir}°`}・${x.speed} m/s<small>${x.speed === 0 ? '靜風・' : ''}距事故點 ${fmtDist(x.dist)}・${esc(x.time.slice(5, 16).replace('T', ' '))} 觀測${C.minutesOld(x.time) > 90 ? '（資料已逾 90 分鐘）' : ''}</small></span></button></li>`).join('')}</ul>` : ''}
  <p class="mute">測站風況可能與現場不同，請以現場實測為準。</p>
  <h2 id="ppe">防護裝備</h2><p>成分或濃度未確認前，以最高等級防護為起點，再依偵測結果調整。</p>${Object.entries(PPE).map(([k, v]) => `<details><summary>${k} 級：${v[0]}</summary><p><b>${v[1]}</b></p><p>${v[2]}</p></details>`).join('')}<p class="mute">防護衣須依廠商滲透資料確認相容；化學防護衣一般不具防火能力。</p>`;
}
function timeNote() {
  return `<div id="timeNote">${timeBody()}</div>`;
}
function timeBody() {
  const night = C.isNight(Date.now(), S.at || HOME), off = (S.time === 'night') !== night;
  if (off) return `<p class="warn" data-off>依日出日落，現在是<b>${night ? '夜間' : '白天'}</b>，目前使用${S.time === 'night' ? '夜間' : '白天'}距離。${editor() ? ' <button data-act="autoTime">改為依日出日落自動判定</button>' : ''}</p>`;
  return `<p class="mute">${S.timeAuto ? '依日出日落自動判定。' : '手動選擇。'}現在為${night ? '夜間' : '白天'}。</p>`;
}
// 跨過日出或日落時自動切換。正在輸入或開著對話框時延後，避免打斷操作。
function followSun() {
  const night = C.isNight(Date.now(), S.at || HOME), want = night ? 'night' : 'day', el = document.activeElement;
  const busy = document.querySelector('dialog[open]') || el?.matches?.('#view input, #view textarea, #view select');
  if (S.time !== want && S.timeAuto && (editor() || evacEditor()) && !busy) { S.time = want; Y.stamp(S, 'time'); log(`日夜自動改為${night ? '夜間' : '白天'}`); render(); return toast(`已${night ? '日落，改用夜間' : '日出，改用白天'}距離`); }
  if ($('#timeNote')) $('#timeNote').innerHTML = timeBody(); // 輸入中不整頁重畫，只更新提示
  if (S.time !== want && S.view === 'evac') $('#sunwarn')?.removeAttribute('hidden');
}
let checkTab = null;
const hitList = h => h.length ? `<ul class="list">${h.map(s => `<li><button data-un="${s.un}"><b class="mono">${s.un}</b><span>${esc(s.zh || s.name)}<small>${esc(s.zh ? s.name : '')} 指引 ${s.guide}${s.p ? 'P' : ''}${s.tih ? '・TIH' : ''}</small></span></button></li>`).join('')}</ul>${h.total > h.length ? `<p class="mute">符合 ${h.total} 筆，只列前 ${h.length} 筆。請輸入更完整的編號或品名。</p>` : ''}` : query ? '<p class="mute">查無資料。請核對編號，或以指引 111 處置。</p>' : '';
const place = () => S.at ? `<p class="row place"><span class="mono grow">${S.at.map(x => x.toFixed(5)).join(', ')}</span>${link(`https://www.google.com/maps/search/?api=1&query=${S.at.join(',')}`, 'Google 地圖')}</p>` : '<p class="warn">尚未設定事故點。請按地圖上的「定位」或「選點」，或到「標繪」搜尋地址。</p>';
const people = t => `<h2>${t}</h2><div class="two"><label>代號（勿填姓名）<input id="pn" maxlength="40" placeholder="例：A-01"></label><label>狀態<select id="ps"><option>待評估</option><option>無症狀</option><option>有症狀</option><option>已除污</option><option>已後送</option><option>失聯</option></select></label></div><button class="main" data-act="person">加入名冊</button>
  <p>共 <b>${S.people.length}</b> 人${[...new Set(S.people.map(p => p.s))].map(s => `・${s} ${S.people.filter(p => p.s === s).length}`).join('')}</p><ul class="list">${S.people.map((p, i) => `<li class="item"><span class="grow">${esc(p.n)}<small>${esc(p.t)}</small></span><span>${esc(p.s)}</span><button data-del="people" data-i="${i}">刪除</button></li>`).join('')}</ul>`;
const links = () => `<h2>官方管道</h2><ul class="list">${LINKS[S.haz].map(l => `<li class="item">${link(l[1], l[0])}</li>`).join('')}</ul>`;
const bio = () => `${campView()}<h2>可疑物質先做這些</h2><ol><li>停止碰觸，不開啟、不搖晃、不嗅聞。</li><li>關閉空調，人員離開並關上門。</li><li>洗手，更換可能沾染的衣物並封袋。</li><li>接觸者留在指定區域，登記名冊。</li><li>通報 119 與衛生單位，由權責單位採檢。</li></ol>${people('疑似暴露人員')}${links()}`;
function radio() {
  return `${campView()}<h2>偵測紀錄</h2><div class="two"><label>劑量率 µSv/h<input id="rv" type="number" min="0" step="any" inputmode="decimal"></label><label>位置說明<input id="rn" maxlength="60"></label></div><button class="main" data-act="reading">記錄讀值</button>
  <ul class="list">${S.readings.map((r, i) => `<li class="item"><span class="grow"><b>${r.v} µSv/h</b> ${esc(r.n)}<small>${esc(r.t)}</small></span>${r.v >= 100 ? '<span class="tag bad">≥ 100</span>' : ''}<button data-del="readings" data-i="${i}">刪除</button></li>`).join('')}</ul>
  <p class="mute">100 µSv/h 為 IAEA 緊急應變第一線人員手冊（EPR-First Responders）所列內部警戒區的周界劑量率。國內管制值請依核安會指示。</p>
  <h2>單位換算</h2><label>量別<select id="uk">${Object.entries(C.units).map(([k, u]) => `<option value="${k}">${u.label}</option>`).join('')}</select></label><div class="two"><label>數值<input id="uv" type="number" step="any" value="1"></label><label>單位<select id="uf"></select></label></div><div id="uo" class="mono" aria-live="polite"></div>
  <h2>距離與停留時間</h2><div class="two"><label>已知劑量率 µSv/h<input class="rc" id="r1" type="number" min="0" step="any"></label><label>量測距離 m<input class="rc" id="d1" type="number" min="0" step="any"></label><label>目標距離 m<input class="rc" id="d2" type="number" min="0" step="any"></label><label>本次劑量上限 mSv<input class="rc" id="lm" type="number" min="0" step="any"></label></div><p id="ro" aria-live="polite" class="mute">填入數值後計算。</p><p class="mute">平方反比僅適用於點射源且無屏蔽；不適用於大面積污染或落塵。</p>
  <h2>防護原則</h2><p><b>時間</b>：縮短停留、輪替作業。<b>距離</b>：使用長柄工具，不徒手接觸射源。<b>屏蔽</b>：利用牆體、車體與適當材料。</p>${links()}`;
}
const nuke = () => `${campView()}<h2>警報與官方指示</h2><label>發布單位<input id="os" maxlength="60" placeholder="例：核安會"></label><label>指示內容（照原文）<textarea id="ox" rows="3" maxlength="1000"></textarea></label><button class="main" data-act="order">記錄指示</button><ul class="list">${S.orders.map((o, i) => `<li class="item"><span class="grow"><b>${esc(o.s)}</b> ${esc(o.x)}<small>${esc(o.t)}</small></span><button data-del="orders" data-i="${i}">刪除</button></li>`).join('')}</ul>
  <h2>掩蔽或疏散</h2><p><b>掩蔽</b>：進入堅固建物內側或地下，關閉門窗與外氣，持續收聽官方訊息。</p><p><b>疏散</b>：只依官方公布的時間、路線與集結點行動。</p>${people('人員清點')}${links()}`;
const VIEW = {
  assess: () => `${seg('haz', HAZ)}${{ C: chem, B: bio, R: radio, N: nuke }[S.haz]()}`,
  plot: () => `<h2>事故點</h2><p>${S.at ? `<span class="mono">${S.at.map(x => x.toFixed(5)).join(', ')}</span> <span class="mute">${esc(S.atSrc)}</span><br>${link(`https://www.google.com/maps/search/?api=1&query=${S.at.join(',')}`, '在 Google 地圖開啟')}` : '尚未設定。可搜尋地址、用裝置定位，或在地圖上選點。'}</p>
   <label>縣市<select id="city"><option value="">全臺</option>${CITIES.map(c => `<option ${c === '新竹縣' ? 'selected' : ''}>${c}</option>`).join('')}</select></label><label id="townbox">鄉鎮市<select id="town"><option value="">全縣</option>${TOWNS.map(c => `<option>${c}</option>`).join('')}</select></label><label>地址或地標（可只選鄉鎮市）<input id="addr" type="search"></label><button class="main" data-act="addr">搜尋地址</button>
   <ul class="list">${places.map((p, i) => `<li><button data-act="place" data-i="${i}">${esc(p.display_name)}</button></li>`).join('')}</ul>
   ${E.siteWarn(S, hazard())}<h2>新增標記</h2><label>名稱（可不填）<input id="mname" maxlength="60"></label><div class="row">${Object.entries(MARKS).map(([k, m]) => `<button data-mark="${k}"><span style="color:${m[2]};font-weight:700">${m[0]}</span>　${m[1]}</button>`).join('')}</div>
   <ul class="list">${S.marks.map((m, i) => `<li class="item"><span class="grow">${esc(m.name || MARKS[m.kind][1])}<small>${MARKS[m.kind][1]}・${m.at.map(x => x.toFixed(5)).join(', ')}${S.at ? `・距事故點 ${fmtDist(C.distance(S.at, m.at))}` : ''}</small></span><button data-del="marks" data-i="${i}">刪除</button></li>`).join('')}</ul>
   <h2>自訂管制區</h2><label>名稱<input id="zname" maxlength="60"></label><label>圓形半徑 m（以事故點為中心）<input id="zr" type="number" min="1" inputmode="numeric"></label><div class="row"><button data-act="zcircle">畫圓形</button><button data-act="zpoly">畫多邊形</button></div>
   <ul class="list">${S.zones.map((q, i) => `<li class="item"><span class="grow">${esc(q.name)}</span><button data-del="zones" data-i="${i}">刪除</button></li>`).join('')}</ul><h2>匯出地圖</h2><button class="main" data-act="kml">下載 KML</button>`,
  evac: () => `<p class="warn" id="sunwarn" ${C.isNight(Date.now(), S.at || HOME) === (S.time === 'night') ? 'hidden' : ''}>日夜設定與現在時間不符（目前以${S.time === 'night' ? '夜間' : '白天'}距離判斷危害範圍）。請與指揮官確認。</p>` + E.evacView(S, hazard(), !evacEditor() ? `<div class="ro"><b>後送由後送官的手機操作</b><br>以下是最後一次同步的內容。掃描後送官的回報 QR code 可更新。${editor() ? '<br><button data-act="evacBack">取回後送操作</button>' : ''}</div>` : S.role === 'evac' ? '<button class="main wide" data-act="qrRep">回報指揮官（QR code）</button>' : ''),
  check: () => { const h = checkTab || S.haz, l = CHECKS[h], d = Y.checkMap(S, h); return `<div class="seg">${Object.entries(HAZ).map(([v, t]) => `<button data-tab="${v}" aria-pressed="${h === v}">${t}</button>`).join('')}</div>${h !== S.haz ? `<p class="warn">正在查看${HAZ[h]}災害的檢核表；本次事件仍為${HAZ[S.haz]}災害。勾選會記在${HAZ[h]}災害項下。</p>` : ''}<h2>${HAZ[h]}災害檢核 ${l.filter((_, i) => d[i]).length} / ${l.length}</h2>${l.map((x, i) => `<label class="check"><input type="checkbox" data-check="${i}" ${d[i] ? 'checked' : ''}><span>${x}${d[i] ? `<br><small class="mute">${esc(d[i])}</small>` : ''}</span></label>`).join('')}`; },
  hand: () => `${S.role === 'evac' ? '<button class="main wide" data-act="qrRep">回報指揮官（QR code）</button><button class="wide" data-act="qrEvac">交班給下一位後送官</button>' : `<h2 class="noprint">用 QR code 交接</h2><div class="hand noprint"><button class="main" data-act="qrCmd">${S.role === 'cmd' ? '交接給下一任指揮官' : '交接給大隊指揮官'}</button><button data-act="qrEvac">${!evacEditor() ? '更新後送官的現場資料' : '交給後送官'}</button></div>`}
   <button class="wide noprint" data-act="qrSync">同步給另一支手機（不交接，兩邊紀錄合併）</button>${snapView()}
   ${S.recv?.miss ? `<p class="warn">${esc(S.recv.miss)}</p>` : ''}${S.recv ? `<details><summary>接收時的原始紀錄（唯讀，${esc(hm(S.recv.t))}）</summary><pre>${esc(S.recv.text)}</pre></details>` : ''}<h2>交接摘要</h2><pre id="sum">${esc(summary())}</pre><div class="row noprint"><button class="main" data-act="copy">複製摘要</button><button data-act="print">列印</button><button data-act="kml">下載 KML</button></div>
   <label class="noprint">交接備註（上限 2000 字）<textarea id="notes" rows="3" maxlength="2000">${esc(S.notes)}</textarea></label><h2 class="noprint">新增紀事</h2><div class="row noprint"><input class="grow" id="lx" aria-label="紀事內容" maxlength="300" style="width:auto"><button data-act="log">加入</button></div>
   <h2>時間軸</h2><ul class="list">${S.log.slice().reverse().map(l => `<li class="item"><span>${esc(l.x)}<small>${esc(l.t)}</small></span></li>`).join('')}</ul><p class="warn">紀錄只存在這臺裝置，沒有備份。交班或收隊前請下載。</p><button class="main" data-act="record">下載完整紀錄</button><button data-act="reset">清除本次事件</button>`,
};
function summary() {
  const s = sub(), z = zone(), l = CHECKS[S.haz], d = Y.checkMap(S, S.haz), o = [`【${HAZ[S.haz]}災害交接】${now()}`, `事故點：${S.at ? S.at.map(x => x.toFixed(5)).join(', ') + `（${S.atSrc}）` : '未設定'}`];
  if (S.haz === 'C') o.push(`物質：${s ? `UN ${s.un} ${nm(s)}` : '不明'}，ERG 指引 ${s?.guide || '111'}`, `情境：${S.size === 'small' ? '小' : '大'}洩漏、${S.time === 'day' ? '白天' : '夜間'}、${S.fire ? '涉火' : '未涉火'}`, `初始隔離：${fmtDist(z.iso)}；下風防護：${z.down ? fmtDist(z.down, z.plus) : '指引未列，請依偵測擴大'}（${z.basis}）`, ...z.notes.map(n => `注意：${n}`), `風：${S.wind ? `${C.dirName(S.wind.from)}風 ${Math.round(S.wind.from)}°，${S.wind.speed == null ? '風速未知' : S.wind.speed + ' m/s'}（${S.wind.src}）` : '未設定'}`);
  const hit = campHits().filter(c => c.hit); if (hit.length) o.push(`軍事用地（OSM 公開資料，僅供參考）：${hit.map(c => `${c.name} ${c.hit}`).join('；')}`);
  if (S.people.length) o.push(`人員 ${S.people.length}：${[...new Set(S.people.map(p => p.s))].map(s => `${s} ${S.people.filter(p => p.s === s).length}`).join('、')}（名冊見本機完整紀錄）`);
  if (S.readings.length) o.push(`輻射讀值：${S.readings.map(r => `${r.n || '未註明'} ${r.v} µSv/h`).join('；')}`);
  o.push(...E.evacSummary(S));
  S.orders.forEach(x => o.push(`官方指示 ${x.t} ${x.s}：${x.x}`));
  if (S.marks.length) o.push(`標記：${S.marks.map(m => `${m.name || MARKS[m.kind][1]} ${m.at.map(x => x.toFixed(5)).join(',')}`).join('；')}`);
  if (S.zones.length) o.push(`管制區：${S.zones.map(q => q.name).join('、')}`);
  o.push(`檢核：${l.filter((_, i) => d[i]).length}/${l.length}；未完成：${l.filter((_, i) => !d[i]).join('、') || '無'}`); if (S.notes) o.push(`備註：${S.notes}`);
  return o.join('\n');
}
function banner() {
  const ed = editor(), ee = evacEditor();
  if (!ed && !ee) return `<div class="ro"><b>唯讀：已完成交接</b><br>${esc(S.handAt)} 起由另一支手機操作（交接序號 ${S.term}）。${S.lockHow === 'none' ? '<br><b class="red">這次沒有確認碼，請當面確認對方已接手。</b>' : ''}<br><button class="main" data-act="record">下載完整紀錄</button> <button data-act="reclaim">取回操作權</button></div>`;
  return `<div class="roles">${seg('role', ROLE)}</div>`
    + (!ed ? `<div class="ro"><b>現場資料唯讀</b>（${esc(hm(S.recv?.t || ''))} 取得）。情況改變時，請指揮官重新出示 QR code；後送頁可正常操作。</div>` : '')
    + backupNote();
}
// 備份提醒：紀錄只在這臺裝置，交接給另一支手機也等於一份副本。
const backupNote = () => hasContent() && S.mt > (S.savedAt || 0) && Date.now() - (S.savedAt || S.mt) > 9e5
  ? `<div class="ro"><b>尚未備份</b>：紀錄只存在這臺裝置。請下載完整紀錄，或用 QR code 交接讓另一支手機也有一份。<br><button class="main" data-act="record">下載完整紀錄</button></div>` : '';

/* ---------- 本機快照：誤清除或誤接收時可還原 ---------- */
const SNAP = 'windline.snap';
const snaps = () => { try { const l = JSON.parse(localStorage.getItem(SNAP) || '[]'); return Array.isArray(l) ? l.filter(x => x && typeof x.s === 'string') : []; } catch { return []; } };
let snapAt = 0;
function snapshot(why) {
  try { const l = snaps(); l.push({ t: now(), why, s: JSON.stringify(S) }); while (l.length > 6) l.shift(); localStorage.setItem(SNAP, JSON.stringify(l)); snapAt = Date.now(); } catch { /* 空間不足就略過 */ }
}
const snapView = () => { const l = snaps(); return l.length ? `<details class="noprint"><summary>還原先前的紀錄（${l.length} 份）</summary><p class="mute">誤清除或誤接收時使用。還原前會先存下目前的內容。</p><ul class="list">${l.map((x, i) => `<li class="item"><span class="grow">${esc(x.why)}<small>${esc(x.t)}</small></span><button data-act="restore" data-i="${i}">還原</button></li>`).reverse().join('')}</ul></details>` : ''; };
// 畫面重畫時，保留使用者還沒送出的輸入、展開的區塊與焦點；
// 只有當畫面本身要顯示新值時（例如套用了測站風向）才覆蓋輸入欄。
const DRAFT = ['wd', 'ws', 'mname', 'zname', 'zr', 'pn', 'ps', 'rv', 'rn', 'os', 'ox', 'lx', 'hn', 'bw', 'bx', 'addr', 'city', 'town', 'q', 'uk', 'uf', 'uv', 'r1', 'd1', 'd2', 'lm'];
let drafted = {}, rendered = {};
const pathOf = e => !e || e === document.body ? null : e.id ? '#' + e.id : e.dataset?.act ? `[data-act="${e.dataset.act}"]${e.dataset.id ? `[data-id="${e.dataset.id}"]` : ''}` : e.dataset?.set ? `[data-set="${e.dataset.set}"][data-v="${e.dataset.v}"]` : e.dataset?.tab ? `[data-tab="${e.dataset.tab}"]` : null;
function render() {
  const act = document.activeElement, sel = pathOf(act), pos = act && 'selectionStart' in act ? [act.selectionStart, act.selectionEnd] : null;
  const open = [...document.querySelectorAll('#view details')].map(d => d.open);
  for (const k of DRAFT) { const el = $('#' + k); if (el) drafted[k] = el.value; }
  save(); drawMap(); document.body.dataset.lock = lockState(); $('#views').innerHTML = Object.entries(VIEWS).map(([k, v]) => `<button data-set="view" data-v="${k}" aria-current="${S.view === k}">${v}</button>`).join('');
  $('#view').innerHTML = banner() + VIEW[S.view]();
  document.querySelectorAll('#view details').forEach((d, i) => { if (open[i] !== undefined) d.open = open[i]; });
  if ($('#uk')) unitList();
  for (const k of DRAFT) {
    const el = $('#' + k); if (!el) continue;
    if (drafted[k] !== undefined && el.value === (rendered[k] ?? el.value)) el.value = drafted[k]; // 畫面值沒變才還原草稿
    rendered[k] = el.value; delete drafted[k];
  }
  document.querySelectorAll('#view button, #view input, #view select, #view textarea, #tools button, #dial').forEach(b => { b.disabled = !allowed(b); });
  if (sel) { const el = document.querySelector(sel); if (el && !el.disabled) { el.focus({ preventScroll: true }); if (pos && 'setSelectionRange' in el) try { el.setSelectionRange(...pos); } catch { /* number 欄位不支援 */ } } }
}
function unitList() { const u = Object.keys(C.units[$('#uk').value].u); $('#uf').innerHTML = u.map(x => `<option>${x}</option>`).join(''); unitOut(); }
function unitOut() { const k = $('#uk').value, v = $('#uv').valueAsNumber; $('#uo').innerHTML = Number.isFinite(v) ? Object.keys(C.units[k].u).filter(x => x !== $('#uf').value).map(x => `${+C.convert(k, v, $('#uf').value, x).toPrecision(6)} ${x}`).join('<br>') : ''; }
function radOut() {
  const [r, a, b, l] = ['r1', 'd1', 'd2', 'lm'].map(i => $('#' + i).valueAsNumber), rate = a > 0 && b > 0 ? C.inverseSquare(r, a, b) : r, o = [];
  if (r > 0 && a > 0 && b > 0) o.push(`${b} m 處約 ${+rate.toPrecision(4)} µSv/h`);
  if (rate > 0 && l > 0) { const m = C.stayMinutes(l, rate); o.push(`達 ${l} mSv 約需 ${m >= 120 ? (m / 60).toFixed(1) + ' 小時' : m.toFixed(1) + ' 分鐘'}`); }
  $('#ro').textContent = o.join('；') || '填入數值後計算。';
}
function kml() {
  const f = [], z = zone(), t = now();
  if (S.at) { f.push({ name: '事故點', desc: summary(), point: S.at });
    if (S.haz === 'C') { if (z.iso) f.push({ name: `初始隔離 ${fmtDist(z.iso)}`, desc: z.basis, style: 'iso', ring: C.circle(S.at, z.iso) }); if (z.down) f.push({ name: `下風防護 ${fmtDist(z.down, z.plus)}${S.wind ? '' : '（風向未知，全方向）'}`, desc: z.basis, style: 'down', ring: S.wind ? C.downwindSquare(S.at, S.wind.from, z.down) : C.circle(S.at, z.down) }); } }
  campHits().filter(c => c.hit).forEach(c => f.push({ name: c.name, desc: `${c.hit}。© OpenStreetMap contributors，非官方界線`, style: 'zone', ring: c.ring }));
  S.marks.forEach(m => f.push({ name: m.name || MARKS[m.kind][1], desc: MARKS[m.kind][1], point: m.at })); S.zones.forEach(q => f.push({ name: q.name, desc: '自訂管制區', style: 'zone', ring: q.ring }));
  if (!f.length) return toast('地圖上還沒有可匯出的內容');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([C.buildKml(`風界 ${t}`, f)], { type: 'application/vnd.google-earth.kml+xml' })); a.download = `windline-${new Date().toISOString().slice(0, 16).replace(/\D/g, '')}.kml`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const pat = b => S.pts.find(p => p.id === b.dataset.id);
// 刪除留下註記，合併時對方的舊副本才不會把它帶回來。
const drop = (col, x) => { S.del[x.k] = Y.nowTs(); S[col] = S[col].filter(y => y !== x); };
// 欄位離開焦點時重畫，會讓同一下點按失效（節點被換掉）。改為等這一下點按處理完再重畫。
let pending = false, pointer = false;
addEventListener('pointerdown', () => { pointer = true; }, true);
addEventListener('pointerup', () => { pointer = false; if (pending) { pending = false; setTimeout(render); } }, true);
const laterRender = () => { if (pointer) pending = true; else render(); };
async function clip(t, ok) { try { await navigator.clipboard.writeText(t); toast(ok); } catch { prompt('請複製以下內容', t); } }

/* ---------- QR 交接 ---------- */
let offer = null, offers = {}, incoming = null, geoToken = 0;
const kindName = k => ({ cmd: S.role === 'cmd' ? '交接給下一任指揮官' : '交接給大隊指揮官', evac: '交給後送官', rep: '回報指揮官', sync: '同步給另一支手機（不交接）' })[k];
async function openQr(kind) {
  setMode(null); const key = content();
  if (!offers[kind] || offers[kind].key !== key) offers[kind] = { kind, key, ...await X.makeLink(S, kind, location.origin + location.pathname) };
  offer = offers[kind];
  let svg = '<p class="warn">內容太多，無法做成 QR code。請改用「複製連結」傳給對方。</p>';
  if (offer.fits) { const q = qrcode(0, 'L'); q.addData(offer.url, 'Byte'); q.make(); svg = q.createSvgTag({ cellSize: 4, margin: 16, scalable: true }).replace('<svg ', '<svg shape-rendering="crispEdges" '); }
  const update = kind === 'evac' && !evacEditor(), plain = kind === 'rep' || kind === 'sync' || update;
  $('#qr').innerHTML = `<h2>${update ? '更新後送官的現場資料' : kindName(kind)}</h2><div class="qrbox">${svg}</div><p>請對方用手機相機掃描，開啟後按「接收」。</p>${plain ? '' : `<label>輸入對方畫面上的四位數確認碼<input id="hc" inputmode="numeric" maxlength="4" autocomplete="off"></label><button class="main wide" data-act="lockCode">完成交接，${kind === 'cmd' ? '本機轉為唯讀' : '後送頁轉為唯讀'}</button>`}
   ${offer.dense ? '<p class="warn">內容較多，圖樣偏密。掃不到時請靠近一點、調高螢幕亮度，或改用「複製連結」傳送。</p>' : ''}
   <div class="row"><button data-act="copyLink">複製連結</button>${plain ? '' : '<button data-act="lockForce">對方無法提供確認碼</button>'}<button data-act="closeQr">關閉</button></div>
   <p class="mute">${kind !== 'rep' && kind !== 'sync' && offer.logs < S.log.length ? `時間軸只帶最近 ${offer.logs} 筆，完整紀錄留在本機。` : ''}${S.people.length && kind !== 'rep' && kind !== 'sync' ? '人員名冊可能含姓名，不會放進 QR code，請另行交付。' : ''}看到這個 QR code 的人都能讀取內容，請勿轉傳給無關人員。</p>`;
  if (!$('#qr').open) $('#qr').showModal();
}
function handOff(how) {
  const title = kindName(offer.kind);
  S.handAt = now();
  if (offer.kind === 'cmd') { S.term = (S.term || 1) + 1; S.holder = ''; S.holderRole = 'cmd'; S.lockHow = how.startsWith('確認碼') ? 'code' : 'none'; }
  else { S.evacTerm = (S.evacTerm || 0) + 1; S.evacHolder = ''; }
  log(`${title}完成（${how}）`); offer = null; offers = {}; $('#qr').close(); render(); toast('交接完成，已轉為唯讀');
}
async function readHash() {
  const m = /^#h=(.+)$/.exec(location.hash); if (!m) return; history.replaceState(null, '', location.pathname + location.search);
  try { incoming = { ...X.unpack(await X.decode(m[1])), code: X.confirmCode(m[1]) }; } catch { return toast('交接資料損毀或格式不符，請重新掃描'); }
  const { kind, state, at, miss, id } = incoming, old = (Date.now() - at) / 60000, same = id === S.id;
  if ((kind === 'rep' || kind === 'sync') && !same) { incoming = null; return toast(kind === 'sync' ? '這份同步資料不屬於目前事件' : '這份回報不屬於目前事件'); }
  // 先試算合併結果給使用者看；S 本身不動。
  const keep = S, merged = same ? Y.mergeState(S, state) : { state: { ...blank(), ...state, id, dev: DEV, camps: S.camps, people: [] }, conflicts: [], notes: [] };
  incoming.same = same; incoming.merged = merged;
  S = merged.state; incoming.text = kind === 'rep' ? (E.evacSummary(S).join('\n') || '尚無傷患') : summary(); S = keep;
  const [ml, mp] = miss;
  incoming.missText = ml || mp ? `沒有帶過來的內容：${[ml ? `較早的時間軸 ${ml} 筆` : '', mp ? `人員名冊 ${mp} 人` : ''].filter(Boolean).join('、')}。請向交出資料的人索取「完整紀錄」檔案。` : '';
  const grant = kind === 'cmd' ? '接收後，由這支手機負責現場指揮。' : kind === 'evac' ? '接收後，由這支手機負責後送。' : kind === 'rep' ? '只更新後送內容，指揮權不變。' : '只合併兩邊的紀錄，誰負責指揮不會改變。';
  const self = kind === 'evac' && same && editor() && evacEditor();
  const note = x => `<p class="warn">${x}</p>`;
  const alert = (self ? note('<b>這是你剛才給後送官的 QR code。</b>在這支手機接收，本機會變成後送官，現場資料轉為唯讀。要交給後送官，請改由對方的手機掃描。') : '')
    + (!same && hasContent() ? note('本機已有另一個事件的紀錄。接收會換成對方的事件，本機這一份請先下載完整紀錄。') : '')
    + (same && at < S.mt ? `<p class="mute">這個 QR code 比本機最後一次更動早（${esc(new Date(S.mt).toLocaleTimeString('zh-TW', { hour12: false }))}）。合併時同一欄位以較新的為準。</p>` : '')
    + (same ? `<p class="mute">同一個事件：兩邊的紀錄會合併，不會覆蓋。${merged.conflicts.length ? `有 ${merged.conflicts.length} 項兩邊都改過，採用較新的一次。` : ''}</p>` : '')
    + merged.conflicts.map(c => note(`${FIELD_NAME[c.f] || c.f}：本機「${esc(showVal(c.f, c.mine))}」，對方「${esc(showVal(c.f, c.theirs))}」，採用${c.took === 'theirs' ? '對方' : '本機'}的。`)).join('')
    + merged.notes.map(n => note(esc(n))).join('') + (incoming.missText ? note(esc(incoming.missText)) : '');
  $('#recv').innerHTML = `<h2>${{ cmd: '接收現場指揮交接', evac: '接收現場資料（後送官）', rep: '接收後送官回報', sync: '同步另一支手機的紀錄' }[kind]}</h2>
   <p class="${old > 30 ? 'warn' : 'mute'}">產生時間 ${esc(new Date(at).toLocaleString('zh-TW', { hour12: false }))}${old > 30 ? `，已過 ${Math.round(old)} 分鐘，請確認是否為最新` : ''}</p>
   <p>${grant}</p>${alert}<pre>${esc(incoming.text || '尚無傷患')}</pre>
   <button class="main wide" data-act="accept">接收</button><button class="wide" data-act="decline">取消</button>`;
  $('#recv').showModal();
}
const FIELD_NAME = { haz: '災害類別', un: '物質', rowKey: '適用品名', container: '容器', size: '洩漏規模', time: '日夜', timeAuto: '日夜判定方式', fire: '是否涉火', at: '事故點', atSrc: '事故點來源', wind: '風向', windAt: '風向時間', notes: '備註', bureau: '衛生局通報' };
const showVal = (f, v) => v == null || v === '' ? '未設定' : f === 'wind' ? `${C.dirName(v.from)}風 ${Math.round(v.from)}°` : f === 'at' ? v.map(x => x.toFixed(4)).join(', ')
  : f === 'size' ? (v === 'large' ? '大洩漏' : '小洩漏') : f === 'time' ? (v === 'night' ? '夜間' : '白天') : f === 'fire' ? (v ? '涉火' : '未涉火') : f === 'haz' ? HAZ[v] : f === 'bureau' ? (v.p ? '聯絡中' : `已通報 ${v.who}`) : String(v).slice(0, 40);
const hasContent = () => !!(S.at || S.un || S.pts.length || S.people.length || S.marks.length || S.zones.length || S.orders.length || S.readings.length || S.notes || S.checks.length || S.log.length > 1);

function accept() {
  const { kind, state, id, code, at, merged, grantTerm, grantEvac, same } = incoming, view0 = S.view;
  if (!same && hasContent() && !confirm('這支手機有另一個事件的紀錄，接收後會換成對方的事件。\n目前內容會存成一份快照，可在「交接」頁還原。\n確定接收？')) return;
  snapshot('接收交接前');
  S = { ...S, ...merged.state, dev: DEV, recv: { t: now(), text: incoming.text, miss: incoming.missText, conflicts: merged.conflicts.length, notes: merged.notes } };
  if (!same) { S.id = id; S.people = []; S.savedAt = 0; }
  if (kind === 'cmd') { S.term = Math.min(grantTerm || 0, Math.max(S.term, state.term) + 1) || S.term + 1; S.holder = DEV; S.holderRole = 'cmd'; S.role = 'cmd'; S.view = 'assess'; }
  if (kind === 'evac') { S.evacTerm = Math.min(grantEvac || 0, Math.max(S.evacTerm, state.evacTerm) + 1) || S.evacTerm + 1; S.evacHolder = DEV; S.role = 'evac'; S.view = 'evac'; }
  if (kind === 'rep') S.view = 'evac';
  if (kind === 'sync') S.view = view0;
  if (!S.hosp.length) S.hosp = newHosp();
  geoToken++; offers = {}; checkTab = null; lastKey = content();
  log(`${ROLE[S.role]}接收資料，確認碼 ${code}${merged.conflicts.length ? `，${merged.conflicts.length} 項兩邊都改過` : ''}`);
  query = ''; places = []; stations = []; incoming = null; setMode(null); render(); drawLocal(); if (S.at) fit();
  const extra = merged.notes.map(n => `<p class="warn">${esc(n)}</p>`).join('');
  $('#recv').innerHTML = `<h2>已接收</h2>${kind === 'rep' ? '' : '<p>請把確認碼告訴交出資料的人：</p><p class="code mono">' + code + '</p>'}
   <p>${kind === 'cmd' ? '現在由這支手機操作。對方輸入確認碼後會轉為唯讀。' : kind === 'evac' ? '你可以開始操作後送頁；現場資料為唯讀。' : kind === 'rep' ? '後送內容已合併。' : '兩邊的紀錄已合併，指揮權不變。'}</p>${extra}
   <button class="main wide" data-act="decline">開始使用</button>`;
  $('#recv').showModal();
}
const get = async u => { const r = await fetch(u, { signal: AbortSignal.timeout(15000) }); if (!r.ok) throw Error(r.status); return r.json(); };
const val = (i, n = 0) => { const v = $('#' + i).value.trim(); return n ? v.slice(0, n) : v; };
const ACT = {
  locate() { if (!navigator.geolocation) return toast('此裝置不支援定位'); toast('定位中…'); const t = ++geoToken; navigator.geolocation.getCurrentPosition(p => { if (t !== geoToken || locked('main')) return toast('定位結果已過期，未套用'); setAt([p.coords.latitude, p.coords.longitude], `GPS，誤差約 ${Math.round(p.coords.accuracy)} m`); }, () => { if (t === geoToken) toast('無法定位，請檢查權限或改用選點'); }, { enableHighAccuracy: true, timeout: 15000 }); },
  pick() { setMode({ hint: '在地圖上點選事故點。', click: p => setAt(p, '手動選點') }); },
  drawWind() { if (!S.at) return toast('請先設定事故點'); setMode({ hint: '點選風吹往的方向（下風側任一點）。', click: p => { setMode(null); setWind(C.bearing(S.at, p) + 180, S.wind?.speed ?? NaN, '手繪'); } }); },
  fit, base() { bases[bi][1].remove(); bi = (bi + 1) % bases.length; bases[bi][1].addTo(map); toast(`底圖：${bases[bi][0]}`); },
  cancel: () => setMode(null), done: () => mode?.done(),
  unknown() { S.un = S.rowKey = S.container = null; Y.stamp(S, 'un', 'rowKey', 'container'); log('物質改為不明，採指引 111'); render(); },
  wind() { const d = $('#wd').valueAsNumber, v = $('#ws').valueAsNumber; if (!(d >= 0 && d <= 360) || v < 0) return toast('風向請填 0 到 360 度，風速不可為負'); setWind(d, v, '人工輸入'); },
  async cwa() {
    if (!S.at) return toast('請先設定事故點'); toast('查詢測站中…');
    const r = await Promise.allSettled(['O-A0001-001', 'O-A0003-001'].map(i => get(`https://cwaopendata.s3.ap-northeast-1.amazonaws.com/Observation/${i}.json`)));
    stations = C.nearest(r.flatMap(x => x.status === 'fulfilled' ? C.parseStations(x.value) : []), S.at); if (!stations.length) toast('無法取得測站資料，請改用現場實測'); render(); $('#stations')?.scrollIntoView({ block: 'nearest' });
  },
  station(b) { const s = stations[b.dataset.i]; setWind(s.dir, s.speed, `${s.name}測站，距 ${fmtDist(s.dist)}，${s.time}`); },
  async addr() { const c = val('city') + (val('city') === '新竹縣' ? val('town') : ''), q = val('addr'); if (!q && !val('town')) return toast('請輸入地址或地標'); try {
      const find = x => get(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&countrycodes=tw&accept-language=zh-TW&q=${encodeURIComponent(c + x)}`);
      places = await find(q); const road = q.replace(/[\d０-９一二三四五六七八九十]+(?:之\d+)?號.*$/, '');
      if (!places.length && road && road !== q) { await new Promise(r => setTimeout(r, 1100)); places = await find(road); if (places.length) toast('查無此門牌，以下只定位到道路，請再用選點修正'); }
      if (!places.length) toast('查無地點，請改用路名、地標或選點');
    } catch { toast('地址服務無法連線，請改用選點'); } render(); },
  place(b) { const p = places[b.dataset.i]; places = []; setAt([+p.lat, +p.lon], '地址搜尋'); },
  zcircle() { const r = $('#zr').valueAsNumber; if (!S.at) return toast('請先設定事故點'); if (!(r > 0)) return toast('請輸入半徑'); S.zones.push(mk({ name: val('zname', 60) || `管制圈 ${r} m`, c: S.at, r, ring: C.circle(S.at, r) })); log(`新增管制區：${S.zones.at(-1).name}`); render(); fit(); },
  camps() { S.camps = !S.camps; save(); drawLocal(); },
  pt(b) { const id = E.nextId(S); S.pts.push(mk({ id, t: b.dataset.v, d: false, h: '', v: '', out: '', in: '' })); log(`新增傷患 ${id}（${TRIAGE[b.dataset.v][0]}）`); render(); toast(`已新增 ${id}`); },
  delPt(b) { const p = pat(b); if (!confirm(`刪除傷患 ${p.id}？${p.out ? '（已登記出發）' : ''}`)) return; drop('pts', p); log(`刪除傷患 ${p.id}`); render(); },
  decon(b) { const p = pat(b); p.d = !p.d; p.ts = Y.nowTs(); log(`${p.id} ${p.d ? '完成除污' : '改為未除污'}`); render(); },
  depart(b) {
    const p = pat(b), h = S.hosp.find(x => x.id === p.h); if (!h) return toast('請先選擇醫院');
    if (!p.d && !confirm(`${p.id} 尚未除污。\n確定因危急需要先送，並已告知救護人員與醫院？`)) return;
    p.out = now(); p.ts = Y.nowTs(); log(`${p.id}（${TRIAGE[p.t][0]}${p.d ? '' : '，未除污'}）送往${h.name}${p.v ? `，車 ${p.v}` : ''}`); render();
  },
  arrive(b) { const p = pat(b); p.in = now(); p.ts = Y.nowTs(); log(`${p.id} 抵達醫院`); render(); },
  undo(b) { const p = pat(b); if (p.in) p.in = ''; else p.out = ''; p.ts = Y.nowTs(); log(`更正 ${p.id} 後送狀態`); render(); },
  bureauTry() { S.bureau = { t: now(), who: '', x: '', p: 1 }; Y.stamp(S, 'bureau'); log(`聯絡${BUREAU.name}中，尚未完成通報`); render(); },
  bureau() { if (!val('bw')) return toast('請填受話人；聯絡不上請按「先標為聯絡中」'); S.bureau = { t: now(), who: val('bw', 40), x: val('bx', 300), p: 0 }; Y.stamp(S, 'bureau'); log(`通報${BUREAU.name}，受話 ${S.bureau.who}：${S.bureau.x || '未註明指示'}`); render(); },
  bureauUndo() { S.bureau = null; Y.stamp(S, 'bureau'); render(); },
  addHosp() { const n = val('hn', 40); if (!n) return toast('請輸入醫院名稱'); if (S.hosp.some(h => h.name === n)) return toast('已在名單中'); const k = Y.keyFor(S.dev, nextSeq()); S.hosp.push({ k, ts: Y.nowTs(), id: k, name: n, cap: null, tel: '' }); log(S.bureau?.p ? `衛生局尚未確認，先加入 ${n}` : `依衛生局指示加入 ${n}`); render(); },
  notice(b) { const h = S.hosp[b.dataset.i], s = sub(); clip(E.hospitalNotice(S, h, s ? `UN ${s.un} ${nm(s)}` : S.haz === 'C' ? '不明' : `${HAZ[S.haz]}災害`, now()), '醫院預報已複製'); },
  copyEvac() { clip(`【後送摘要】${now()}\n${E.evacSummary(S).join('\n') || '尚無傷患'}`, '後送摘要已複製'); },
  evacBack() { if (!confirm('只有在後送官沒有接手時才取回。\n之後互相掃描 QR code 可以把兩邊的後送紀錄合併起來。\n確定取回？')) return; S.evacTerm++; S.evacHolder = S.dev; log(`取回後送操作（序號 ${S.evacTerm}）`); render(); },
  reclaim() { if (!confirm('只有在對方沒有接手時才取回。\n兩支手機都在編輯時，之後互相掃描 QR code 可以把兩邊的紀錄合併起來。\n確定取回？')) return; S.term++; S.holder = S.dev; S.holderRole = S.role; S.lockHow = ''; log(`取回操作權（交接序號 ${S.term}）`); render(); },
  qrCmd: () => openQr('cmd'), qrEvac: () => openQr('evac'), qrRep: () => openQr('rep'), qrSync: () => openQr('sync'), closeQr: () => $('#qr').close(),
  copyLink() { clip(offer.url, '交接連結已複製'); },
  lockCode() { const c = C.halfWidth(val('hc')).replace(/\D/g, ''); if (c !== offer.code) return toast(c.length === 4 ? '確認碼不符。若出示後又改過內容，請關閉再重新出示 QR code' : '請輸入對方畫面上的四位數字'); handOff(`確認碼 ${c}`); },
  lockForce() { if (confirm('沒有確認碼，就無法確定對方已收到。仍要完成交接？')) handOff('未取得確認碼'); },
  accept: () => accept(), decline() { incoming = null; $('#recv').close(); },
  autoTime() { S.timeAuto = true; S.time = C.isNight(Date.now(), S.at || HOME) ? 'night' : 'day'; Y.stamp(S, 'time', 'timeAuto'); log('日夜改為自動判定'); render(); fit(); },
  record() {
    const t = [summary(), '', '【時間軸】', ...S.log.map(l => `${l.t} ${l.x}`), '', '【人員名冊】', ...S.people.map(p => `${p.t} ${p.n} ${p.s}`), '', '【傷患】', ...S.pts.map(p => `${p.id} ${TRIAGE[p.t][0]} ${p.d ? '已除污' : '未除污'} ${S.hosp.find(h => h.id === p.h)?.name || '未指派'} ${p.v} ${p.out} ${p.in}`), ...(S.recv ? ['', `【接收時的原始紀錄 ${S.recv.t}】`, S.recv.text] : [])].join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + t], { type: 'text/plain;charset=utf-8' })); a.download = `windline-record-${S.id}-${new Date().toISOString().slice(0, 16).replace(/\D/g, '')}.txt`; a.click(); S.savedAt = Date.now(); render(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  },
  restore(b) { const x = snaps()[+b.dataset.i]; if (!x || !confirm(`還原「${x.why}」（${x.t}）的內容？\n目前的內容會先存成一份快照。`)) return;
    snapshot('還原前'); S = clean(JSON.parse(x.s)); geoToken++; offers = {}; checkTab = null; lastKey = content();
    log(`還原到 ${x.t} 的紀錄`); setMode(null); render(); drawLocal(); if (S.at) fit(); toast('已還原');
  },
  retry: () => loadData(), update: () => location.reload(),
  zpoly: poly, kml, help: () => $('#help').showModal(), closeHelp: () => $('#help').close(), print: () => window.print(),
  person() { if (!val('pn')) return toast('請輸入姓名或代號'); S.people.push(mk(ts => ({ n: val('pn', 40), s: val('ps'), t: Y.tstr(ts) }))); render(); $('#pn').focus(); },
  reading() { const v = $('#rv').valueAsNumber; if (!(v >= 0)) return toast('請輸入劑量率'); S.readings.push(mk(ts => ({ v, n: val('rn', 60), t: Y.tstr(ts) }))); log(`輻射讀值 ${v} µSv/h ${val('rn')}`); render(); },
  order() { if (!val('ox')) return toast('請輸入指示內容'); S.orders.push(mk(ts => ({ s: val('os', 60) || '未註明', x: val('ox', 1000), t: Y.tstr(ts) }))); render(); },
  log() { if (!val('lx')) return; log(val('lx', 300)); render(); },
  async copy() { try { await navigator.clipboard.writeText(summary()); toast('摘要已複製'); } catch { getSelection().selectAllChildren($('#sum')); toast('請長按選取文字後複製'); } },
  reset() { if (confirm('清除本次事件的全部紀錄？\n會先存一份快照，可在「交接」頁還原。')) { snapshot('清除前'); geoToken++; offers = {}; checkTab = null; S = blank(); places = []; stations = []; query = ''; render(); drawLocal(); home(); } },
};
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || b.disabled) return; if (!allowed(b)) return toast('目前為唯讀'); const d = b.dataset;
  if (d.act) ACT[d.act](b);
  else if (d.tab) { checkTab = d.v || d.tab; render(); }
  else if (d.jump) { const t = $('#' + d.jump); if (t.tagName === 'DETAILS') t.open = true; t.scrollIntoView({ block: 'start' }); }
  else if (d.set) { const was = S[d.set]; S[d.set] = d.set === 'fire' ? d.v === 'true' : d.v; if (d.set === 'time') { S.timeAuto = false; Y.stamp(S, 'timeAuto'); }
    if (Y.FIELDS.includes(d.set)) Y.stamp(S, d.set);
    if (String(was) !== String(S[d.set]) && ['size', 'time', 'fire', 'haz'].includes(d.set)) log(`情境：${{ size: { small: '小洩漏', large: '大洩漏' }, time: { day: '白天', night: '夜間' }, fire: { true: '容器涉火', false: '未涉火' }, haz: HAZ }[d.set][S[d.set]]}`);
    render(); if (d.set === 'role') { log(`角色切換為${ROLE[d.v]}`); S.view = d.v === 'evac' ? 'evac' : 'assess'; render(); } if (d.set === 'view' || d.set === 'role') $('#panel').scrollTop = 0; else if (S.haz === 'C') fit(); }
  else if (d.un) { S.un = d.un; S.rowKey = S.container = null; Y.stamp(S, 'un', 'rowKey', 'container'); query = ''; log(`物質：UN ${d.un} ${nm(sub())}`); render(); fit(); }
  else if (d.mark) { const name = val('mname', 60); setMode({ hint: `在地圖上點選「${MARKS[d.mark][1]}」位置。`, click: p => { S.marks.push(mk({ kind: d.mark, name, at: p })); log(`標記：${name || MARKS[d.mark][1]}`); setMode(null); render(); } }); }
  else if (d.delHosp) { const h = S.hosp[+d.delHosp]; if (S.pts.some(p => p.h === h.id)) return toast('已有傷患指派到這家醫院，請先改派'); drop('hosp', h); log(`移除醫院 ${h.name}`); render(); }
  else if (d.del) { const x = S[d.del][+d.i]; drop(d.del, x); log(`刪除紀錄：${x.name || x.n || x.x || (x.kind && MARKS[x.kind][1]) || x.v}`); render(); }
});
document.addEventListener('input', e => { const t = e.target; if (!allowed(t)) return; if (t.id === 'q') { query = t.value; $('#hits').innerHTML = hitList(C.search(D, query, 40, ALIAS)); } else if (t.id === 'notes') { S.notes = t.value; Y.stamp(S, 'notes'); save(); $('#sum').textContent = summary(); } else if (t.id === 'uv') unitOut(); else if (t.classList.contains('rc')) radOut(); });
document.addEventListener('change', e => { const t = e.target, d = t.dataset; if (!allowed(t)) return;
  if (d.pt) { const p = pat(t); p[d.pt] = t.value.trim().slice(0, d.pt === 'v' ? 20 : 40); p.ts = Y.nowTs(); if (d.pt === 't') log(`${p.id} 檢傷改為${TRIAGE[p.t][0]}`); if (d.pt === 'h') { const h = S.hosp.find(x => x.id === p.h); if (h && h.cap != null && E.assigned(S, h.id) > h.cap) toast(`${h.name}已超過可收人數，請通報衛生局`); } if (d.pt === 'v') save(); else render(); return; }
  if (d.hosp) { const h = S.hosp[d.i]; h.ts = Y.nowTs(); if (d.hosp === 'cap') h.cap = t.value === '' || !(t.valueAsNumber >= 0) ? null : Math.min(9999, Math.floor(t.valueAsNumber)); else h.tel = t.value.replace(/[^\d+#\- ]/g, ''); laterRender(); return; }
  if (t.id === 'city') { $('#townbox').hidden = t.value !== '新竹縣'; if (t.value !== '新竹縣') $('#town').value = ''; } else if (t.dataset.sel) { S[t.dataset.sel] = t.value || null; Y.stamp(S, t.dataset.sel); render(); fit(); } else if (t.id === 'uk') unitList(); else if (t.id === 'uf') unitOut(); else if (t.dataset.check) { const h = checkTab || S.haz, i = +t.dataset.check, k = `${h}-${i}`; S.checks = S.checks.filter(c => c.k !== k);
    if (t.checked) { const ts = Y.nowTs(); S.checks.push({ k, ts, haz: h, i, t: Y.tstr(ts) }); delete S.del[k]; log(`完成檢核（${HAZ[h]}）：${CHECKS[h][i]}`); } else { S.del[k] = Y.nowTs(); log(`取消檢核（${HAZ[h]}）：${CHECKS[h][i]}`); } render(); } });
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'addr') ACT.addr(); if (e.key === 'Escape') setMode(null); });
const tick = () => { $('#clock').textContent = new Date().toLocaleTimeString('zh-TW', { hour12: false, hour: '2-digit', minute: '2-digit' }); followSun();
  if (hasContent() && S.mt > snapAt && Date.now() - snapAt > 6e5) snapshot('自動備份'); };
const load = async u => { const r = await fetch(u, { signal: AbortSignal.timeout(20000) }); if (!r.ok) throw Error(r.status); return r.json(); };
async function loadData() {
  dataState = 'loading'; render();
  const [erg, local] = await Promise.allSettled([load('data/erg.json'), load('data/hsinchu.json')]);
  if (erg.status === 'fulfilled') { D = erg.value; const m = new Map(ZH.map(z => [z[0], z])); D.substances.forEach(s => { const z = m.get(s.un); if (z) { s.zh = z[1]; s.cas = z[2]; } }); dataState = 'ok'; } else dataState = 'error';
  if (local.status === 'fulfilled') G = local.value; else toast('新竹縣圖層載入失敗');
  drawLocal(); render(); if (S.at) fit(); else home();
}
// 同一瀏覽器開兩個分頁時同步，避免唯讀被另一個分頁繞過。
addEventListener('storage', e => { if (e.key === KEY && e.newValue) { S = clean(JSON.parse(e.newValue)); lastKey = content(); setMode(null); render(); } });
$('#ver').textContent = `版本 ${VERSION}`;
await loadData(); tick(); setInterval(tick, 5000);
await readHash(); addEventListener('hashchange', readHash);
if ('serviceWorker' in navigator && isSecureContext) {
  const had = !!navigator.serviceWorker.controller; navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) $('#upd').hidden = false; });
}
