import * as C from './core.js';
import { ZH, PLACARDS, PPE, CHECKS, LINKS, CITIES, TOWNS, MARKS } from './content.js';
const $ = s => document.querySelector(s), { esc, fmtDist } = C, L = window.L;
const HAZ = { C: '化學', B: '生物', R: '放射', N: '核子' }, VIEWS = { assess: '研判', plot: '標繪', check: '檢核', hand: '交接' };
const KEY = 'windline.v1';
const blank = () => ({ haz: 'C', view: 'assess', un: null, rowKey: null, size: 'small', time: isNight() ? 'night' : 'day', fire: false, container: null, at: null, atSrc: '', wind: null, marks: [], zones: [], checks: {}, log: [], people: [], readings: [], orders: [], notes: '', camps: true });
function isNight() { const h = new Date().getHours(); return h < 6 || h >= 18; }
let S = blank(); try { S = { ...S, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { /* 損毀就重新開始 */ }
let D = { guides: {}, substances: [], table1: [], table3: {} }, G = { county: null, camps: [] }, query = '', places = [], stations = [], mode = null;
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { toast('無法儲存，請先匯出紀錄'); } };
const now = () => new Date().toLocaleString('zh-TW', { hour12: false });
const log = t => { S.log.push({ t: now(), x: t }); };
let tt; const toast = m => { $('#toast').textContent = m; $('#toast').classList.add('on'); clearTimeout(tt); tt = setTimeout(() => $('#toast').classList.remove('on'), 3500); };
const sub = () => D.substances.find(s => s.un === S.un) || null;
const zone = () => C.zoneFor(D, { ...S, substance: sub(), windSpeed: S.wind?.speed });
const nm = s => s ? (s.zh || s.name) : '物質不明';
const link = (u, t) => `<a href="${esc(u)}" ${u.startsWith('http') ? 'target="_blank" rel="noopener noreferrer"' : ''}>${esc(t)}</a>`;
const page = u => u ? link(u, '原文') : '';
const seg = (k, o) => `<div class="seg">${Object.entries(o).map(([v, t]) => `<button data-set="${k}" data-v="${v}" aria-pressed="${String(S[k]) === v}">${t}</button>`).join('')}</div>`;

/* ---------- 地圖 ---------- */
const map = L.map('map', { zoomControl: false });
const home = () => G.county ? map.fitBounds(G.county, { padding: [6, 6], animate: false }) : map.setView([24.72, 121.13], 10); home();
L.control.zoom({ position: 'bottomright' }).addTo(map); L.control.scale({ imperial: false, position: 'bottomright' }).addTo(map);
const nlsc = l => L.tileLayer(`https://wmts.nlsc.gov.tw/wmts/${l}/default/GoogleMapsCompatible/{z}/{y}/{x}`, { maxZoom: 20, maxNativeZoom: 19, attribution: '© 內政部國土測繪中心' });
const bases = [['街道', L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 20, maxNativeZoom: 19, attribution: '© OpenStreetMap contributors' })], ['臺灣電子地圖', nlsc('EMAP')], ['正射影像', nlsc('PHOTO2')]];
let bi = 0; bases[0][1].addTo(map);
bases.forEach(([n, l]) => { let miss = 0; l.on('loading', () => { miss = 0; }).on('tileerror', () => { if (++miss === 4) toast(`${n}底圖載入失敗，可按「底圖」切換`); }); });
const local = L.layerGroup().addTo(map);
const layer = L.layerGroup().addTo(map), draft = L.layerGroup().addTo(map);
let extent = null;
function drawLocal() {
  local.clearLayers();
  if (G.county) L.polygon(G.county, { color: '#12332f', weight: 2, dashArray: '2 6', fill: false, interactive: false }).addTo(local);
  if (S.camps) G.camps.forEach(c => L.polygon(c.ring, { color: '#4d5a1e', weight: 2, fillColor: '#6b7a2a', fillOpacity: .22 }).bindTooltip(`${esc(c.name)}（${c.kind}）`, { sticky: true }).addTo(local));
  local.eachLayer(l => l.bringToBack()); $('#campbtn').setAttribute('aria-pressed', S.camps);
}
// 目前隔離／下風範圍；風向未知時以整圓計。
function hazard() {
  if (!S.at || S.haz !== 'C') return {};
  const z = zone();
  return { iso: z.iso && C.circle(S.at, z.iso), down: z.down && (S.wind ? C.downwindSquare(S.at, S.wind.from, z.down) : C.circle(S.at, z.down)) };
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
    if (z.down) grow(S.wind ? L.polygon(C.downwindSquare(S.at, S.wind.from, z.down), { color: '#c77700', weight: 3, dashArray: '9 6', fillOpacity: .2 }) : L.polygon(C.circle(S.at, z.down), { color: '#c77700', weight: 3, dashArray: '3 7', fillOpacity: .1 }));
    if (z.iso) grow(L.polygon(C.circle(S.at, z.iso), { color: '#b52a1c', weight: 3, fillOpacity: .28 }));
    if (S.wind && z.down) L.polyline([S.at, C.destination(S.at, S.wind.from + 180, z.down)], { color: '#16211f', weight: 3 }).addTo(layer);
  }
  if (S.at) L.circleMarker(S.at, { radius: 8, color: '#fff', weight: 3, fillColor: '#b52a1c', fillOpacity: 1 }).bindTooltip('事故點').addTo(layer);
  S.zones.forEach(q => grow(L.polygon(q.ring, { color: '#105a7a', weight: 3, fillOpacity: .13 }).bindTooltip(esc(q.name))));
  S.marks.forEach(m => { const [c, t, col] = MARKS[m.k]; L.marker(m.at, { bubblingMouseEvents: true, icon: L.divIcon({ className: '', iconSize: [30, 30], html: `<div class="pin" style="background:${col}">${c}</div>` }) }).bindTooltip(esc(m.name || t)).addTo(layer); });
  $('#dial').hidden = !S.wind; if (S.wind) { $('#needle').setAttribute('transform', `rotate(${S.wind.from + 180} 30 30)`); $('#dial').setAttribute('aria-label', `${C.dirName(S.wind.from)}風 ${Math.round(S.wind.from)}°，重畫風向`); }
  $('#legend').innerHTML = !S.at ? '尚未設定事故點' : S.haz === 'C' ? `<b>${esc(nm(sub()))}</b>　隔離 ${fmtDist(z.iso)}${z.down ? `・下風 ${fmtDist(z.down, z.plus)}` : ''}<br>${S.wind ? `${C.dirName(S.wind.from)}風 ${Math.round(S.wind.from)}°` : z.down ? '風向未設定：先以全方向標示' : '風向未設定'}` : `${HAZ[S.haz]}災害・事故點已設定`;
}
const fit = () => { map.invalidateSize(); if (extent) map.fitBounds(extent, { padding: [45, 45], maxZoom: 17, animate: false }); else if (S.at) map.setView(S.at, 16, { animate: false }); };
function setMode(m) { mode = m; draft.clearLayers(); $('#hint').hidden = !m; if (m) { $('#hint').innerHTML = `${esc(m.hint)} <button data-act="cancel">取消</button>${m.done ? ' <button class="main" data-act="done">完成</button>' : ''}`; } map.getContainer().style.cursor = m ? 'crosshair' : ''; }
function setAt(at, src) { S.at = at; S.atSrc = src; stations = []; log(`事故點：${at.map(x => x.toFixed(5)).join(', ')}（${src}）`); setMode(null); render(); fit(); toast('事故點已設定'); }
function setWind(from, speed, src) { from = ((from % 360) + 360) % 360; S.wind = { from, speed: Number.isFinite(speed) ? speed : null, src }; log(`風向：${C.dirName(from)}風 ${Math.round(from)}°，${S.wind.speed ?? '風速未知'}${S.wind.speed == null ? '' : ' m/s'}（${src}）`); render(); fit(); }
map.on('click', e => { if (!mode) return; const p = [e.latlng.lat, e.latlng.lng], m = mode; m.click(p); });
const poly = () => { const pts = []; setMode({ hint: '依序點選管制區邊界，至少三點。', click: p => { pts.push(p); draft.clearLayers(); L.polygon(pts, { color: '#105a7a' }).addTo(draft); pts.forEach(q => L.circleMarker(q, { radius: 5 }).addTo(draft)); }, done: () => { if (pts.length < 3) return toast('至少需要三個點'); S.zones.push({ name: $('#zname')?.value.trim() || `管制區 ${S.zones.length + 1}`, ring: pts }); log(`新增管制區：${S.zones.at(-1).name}`); setMode(null); render(); } }); };

/* ---------- 畫面 ---------- */
function chem() {
  const s = sub(), z = zone(), rows = s ? D.table1.filter(r => r.un === s.un) : [], t3 = s && D.table3[s.un];
  const hits = C.search(D, query);
  return `<h2>物質</h2>${D.substances.length ? '' : '<p class="warn">ERG 資料未載入，無法判讀距離。請直接查閱原文。</p>'}
  <label>UN 編號、中英文品名、CAS、指引號、P 或 TIH<input id="q" type="search" value="${esc(query)}" autocomplete="off"></label><div id="hits">${hitList(hits)}</div>
  <div class="jump"><button data-act="unknown" aria-pressed="${!s}">物質不明 111</button><button data-jump="placard">看標示牌</button><button data-jump="ppe">防護裝備</button></div>
  <div class="row" style="margin:10px 0">${s ? `<span class="un mono">${s.un}</span>` : ''}<div class="grow"><b>${esc(nm(s))}</b><div class="mute">${s ? esc(s.name) + (s.cas ? `・CAS ${s.cas}` : '') : '使用指引 111，直到辨識出物質'}</div></div></div>
  <div class="row">${s?.tih ? '<span class="tag bad">TIH 吸入毒性</span>' : ''}${s?.p ? '<span class="tag bad">P 可能劇烈聚合</span>' : ''}<span class="tag">指引 ${s?.guide || '111'}${s?.p ? 'P' : ''}</span>${page(D.guides[s?.guide || '111']?.url)}</div>
  ${s ? `<p>安全資料：${link('https://ghs.osha.gov.tw/', 'GHS 資料庫')}・${link('https://cameochemicals.noaa.gov/unna/' + +s.un, 'CAMEO')}・${link('https://pubchem.ncbi.nlm.nih.gov/#query=' + encodeURIComponent(s.cas || s.name), 'PubChem')}<span class="mute">　現場請優先採用該產品的 SDS。</span></p>` : ''}
  <details id="placard"><summary>依危害標示找指引</summary><p class="mute">只看到標示牌、沒有編號時使用。取得 UN 編號後請改用編號查詢。</p><ul class="list">${PLACARDS.map(p => `<li class="item"><span class="sw" style="background:${p[2]}"></span><span class="grow"><b>${p[0]}</b> ${p[1]}</span><span>指引 ${p[3]}</span>${page(D.guides[p[3]]?.url)}</li>`).join('')}</ul></details>
  <h2>洩漏情境</h2>${seg('size', { small: '小洩漏 ≤ 208 L', large: '大洩漏 > 208 L' })}${seg('time', { day: '白天', night: '夜間' })}${seg('fire', { false: '未涉火', true: '容器涉火' })}
  ${rows.length > 1 && !S.fire ? `<label>適用品名／情況<select data-sel="rowKey">${rows.map(r => `<option value="${esc(r.key)}" ${r.key === S.rowKey ? 'selected' : ''}>${esc(r.name)}${r.water ? '（洩漏入水）' : ''}</option>`).join('')}</select></label>` : ''}
  ${t3 && S.size === 'large' && !S.fire ? `<label>容器種類<select data-sel="container">${t3.map(c => `<option ${c.container === S.container ? 'selected' : ''}>${esc(c.container)}</option>`).join('')}</select></label>` : ''}
  <div class="dist" aria-live="polite"><div>初始隔離（半徑）<b>${fmtDist(z.iso)}</b></div><div>下風防護<b>${fmtDist(z.down, z.plus)}</b></div></div>
  <p class="mute">${esc(z.basis)} ${page(z.url)}${z.mi ? `<br>下風原始值 ${esc(z.mi)} 英里，換算後進位至 0.1 km；與 ERG 公制版可能相差約 0.1 km。` : ''}</p>${z.notes.map(n => `<p class="warn">${esc(n)}</p>`).join('')}
  ${place()}
  ${campView()}
  <h2>風向風速</h2><p>${S.wind ? `<b>${C.dirName(S.wind.from)}風 ${Math.round(S.wind.from)}°</b>，吹向${C.dirName(S.wind.from + 180)}，${S.wind.speed == null ? '風速未知' : S.wind.speed + ' m/s'} <span class="mute">${esc(S.wind.src)}</span>` : '尚未設定。下風距離會先以全方向圓圈標示。'}</p>
  <div class="two"><label>風從幾度來<input id="wd" type="number" min="0" max="360" inputmode="numeric" value="${S.wind ? Math.round(S.wind.from) : ''}"></label><label>風速 m/s<input id="ws" type="number" min="0" step="0.1" inputmode="decimal" value="${S.wind?.speed ?? ''}"></label></div>
  <div class="row"><button class="main" data-act="wind">套用風向</button><button data-act="cwa">查氣象署測站</button></div>
  ${stations.length ? `<ul class="list" id="stations">${stations.map((x, i) => `<li><button data-act="station" data-i="${i}"><span><b>${esc(x.name)}</b> ${C.dirName(x.dir)}風 ${x.dir}°・${x.speed} m/s<small>距事故點 ${fmtDist(x.dist)}・${esc(x.time.slice(5, 16).replace('T', ' '))} 觀測${C.minutesOld(x.time) > 90 ? '（資料已逾 90 分鐘）' : ''}</small></span></button></li>`).join('')}</ul>` : ''}
  <p class="mute">測站風況可能與現場不同，請以現場實測為準。</p>
  <h2 id="ppe">防護裝備</h2><p>成分或濃度未確認前，以最高等級防護為起點，再依偵測結果調整。</p>${Object.entries(PPE).map(([k, v]) => `<details><summary>${k} 級：${v[0]}</summary><p><b>${v[1]}</b></p><p>${v[2]}</p></details>`).join('')}<p class="mute">防護衣須依廠商滲透資料確認相容；化學防護衣一般不具防火能力。</p>`;
}
const hitList = h => h.length ? `<ul class="list">${h.map(s => `<li><button data-un="${s.un}"><b class="mono">${s.un}</b><span>${esc(nm(s))}<small>${esc(s.zh ? s.name : '')} 指引 ${s.guide}${s.p ? 'P' : ''}${s.tih ? '・TIH' : ''}</small></span></button></li>`).join('')}</ul>` : query ? '<p class="mute">查無資料。請核對編號，或以指引 111 處置。</p>' : '';
const place = () => S.at ? `<p class="row place"><span class="mono grow">${S.at.map(x => x.toFixed(5)).join(', ')}</span>${link(`https://www.google.com/maps/search/?api=1&query=${S.at.join(',')}`, 'Google 地圖')}</p>` : '<p class="warn">尚未設定事故點。請按地圖上的「定位」或「選點」，或到「標繪」搜尋地址。</p>';
const people = t => `<h2>${t}</h2><div class="two"><label>姓名或代號<input id="pn"></label><label>狀態<select id="ps"><option>待評估</option><option>無症狀</option><option>有症狀</option><option>已除污</option><option>已後送</option><option>失聯</option></select></label></div><button class="main" data-act="person">加入名冊</button>
  <p>共 <b>${S.people.length}</b> 人${[...new Set(S.people.map(p => p.s))].map(s => `・${s} ${S.people.filter(p => p.s === s).length}`).join('')}</p><ul class="list">${S.people.map((p, i) => `<li class="item"><span class="grow">${esc(p.n)}<small>${esc(p.t)}</small></span><span>${esc(p.s)}</span><button data-del="people" data-i="${i}">刪除</button></li>`).join('')}</ul>`;
const links = () => `<h2>官方管道</h2><ul class="list">${LINKS[S.haz].map(l => `<li class="item">${link(l[1], l[0])}</li>`).join('')}</ul>`;
const bio = () => `${campView()}<h2>可疑物質先做這些</h2><ol><li>停止碰觸，不開啟、不搖晃、不嗅聞。</li><li>關閉空調，人員離開並關上門。</li><li>洗手，更換可能沾染的衣物並封袋。</li><li>接觸者留在指定區域，登記名冊。</li><li>通報 119 與衛生單位，由權責單位採檢。</li></ol>${people('疑似暴露人員')}${links()}`;
function radio() {
  return `${campView()}<h2>偵測紀錄</h2><div class="two"><label>劑量率 µSv/h<input id="rv" type="number" min="0" step="any" inputmode="decimal"></label><label>位置說明<input id="rn"></label></div><button class="main" data-act="reading">記錄讀值</button>
  <ul class="list">${S.readings.map((r, i) => `<li class="item"><span class="grow"><b>${r.v} µSv/h</b> ${esc(r.n)}<small>${esc(r.t)}</small></span>${r.v >= 100 ? '<span class="tag bad">≥ 100</span>' : ''}<button data-del="readings" data-i="${i}">刪除</button></li>`).join('')}</ul>
  <p class="mute">100 µSv/h 為 IAEA 緊急應變第一線人員手冊（EPR-First Responders）所列內部警戒區的周界劑量率。國內管制值請依核安會指示。</p>
  <h2>單位換算</h2><label>量別<select id="uk">${Object.entries(C.units).map(([k, u]) => `<option value="${k}">${u.label}</option>`).join('')}</select></label><div class="two"><label>數值<input id="uv" type="number" step="any" value="1"></label><label>單位<select id="uf"></select></label></div><div id="uo" class="mono" aria-live="polite"></div>
  <h2>距離與停留時間</h2><div class="two"><label>已知劑量率 µSv/h<input class="rc" id="r1" type="number" min="0" step="any"></label><label>量測距離 m<input class="rc" id="d1" type="number" min="0" step="any"></label><label>目標距離 m<input class="rc" id="d2" type="number" min="0" step="any"></label><label>本次劑量上限 mSv<input class="rc" id="lm" type="number" min="0" step="any"></label></div><p id="ro" aria-live="polite" class="mute">填入數值後計算。</p><p class="mute">平方反比僅適用於點射源且無屏蔽；不適用於大面積污染或落塵。</p>
  <h2>防護原則</h2><p><b>時間</b>：縮短停留、輪替作業。<b>距離</b>：使用長柄工具，不徒手接觸射源。<b>屏蔽</b>：利用牆體、車體與適當材料。</p>${links()}`;
}
const nuke = () => `${campView()}<h2>警報與官方指示</h2><label>發布單位<input id="os" placeholder="例：核安會"></label><label>指示內容（照原文）<textarea id="ox" rows="3"></textarea></label><button class="main" data-act="order">記錄指示</button><ul class="list">${S.orders.map((o, i) => `<li class="item"><span class="grow"><b>${esc(o.s)}</b> ${esc(o.x)}<small>${esc(o.t)}</small></span><button data-del="orders" data-i="${i}">刪除</button></li>`).join('')}</ul>
  <h2>掩蔽或疏散</h2><p><b>掩蔽</b>：進入堅固建物內側或地下，關閉門窗與外氣，持續收聽官方訊息。</p><p><b>疏散</b>：只依官方公布的時間、路線與集結點行動。</p>${people('人員清點')}${links()}`;
const VIEW = {
  assess: () => `${seg('haz', HAZ)}${{ C: chem, B: bio, R: radio, N: nuke }[S.haz]()}`,
  plot: () => `<h2>事故點</h2><p>${S.at ? `<span class="mono">${S.at.map(x => x.toFixed(5)).join(', ')}</span> <span class="mute">${esc(S.atSrc)}</span><br>${link(`https://www.google.com/maps/search/?api=1&query=${S.at.join(',')}`, '在 Google 地圖開啟')}` : '尚未設定。可搜尋地址、用裝置定位，或在地圖上選點。'}</p>
   <label>縣市<select id="city"><option value="">全臺</option>${CITIES.map(c => `<option ${c === '新竹縣' ? 'selected' : ''}>${c}</option>`).join('')}</select></label><label id="townbox">鄉鎮市<select id="town"><option value="">全縣</option>${TOWNS.map(c => `<option>${c}</option>`).join('')}</select></label><label>地址或地標（可只選鄉鎮市）<input id="addr" type="search"></label><button class="main" data-act="addr">搜尋地址</button>
   <ul class="list">${places.map((p, i) => `<li><button data-act="place" data-i="${i}">${esc(p.display_name)}</button></li>`).join('')}</ul>
   <h2>新增標記</h2><label>名稱（可不填）<input id="mname"></label><div class="row">${Object.entries(MARKS).map(([k, m]) => `<button data-mark="${k}"><span style="color:${m[2]};font-weight:700">${m[0]}</span>　${m[1]}</button>`).join('')}</div>
   <ul class="list">${S.marks.map((m, i) => `<li class="item"><span class="grow">${esc(m.name || MARKS[m.k][1])}<small>${MARKS[m.k][1]}・${m.at.map(x => x.toFixed(5)).join(', ')}${S.at ? `・距事故點 ${fmtDist(C.distance(S.at, m.at))}` : ''}</small></span><button data-del="marks" data-i="${i}">刪除</button></li>`).join('')}</ul>
   <h2>自訂管制區</h2><label>名稱<input id="zname"></label><label>圓形半徑 m（以事故點為中心）<input id="zr" type="number" min="1" inputmode="numeric"></label><div class="row"><button data-act="zcircle">畫圓形</button><button data-act="zpoly">畫多邊形</button></div>
   <ul class="list">${S.zones.map((q, i) => `<li class="item"><span class="grow">${esc(q.name)}</span><button data-del="zones" data-i="${i}">刪除</button></li>`).join('')}</ul><h2>匯出地圖</h2><button class="main" data-act="kml">下載 KML</button>`,
  check: () => { const l = CHECKS[S.haz], d = S.checks[S.haz] || {}; return `${seg('haz', HAZ)}<h2>${HAZ[S.haz]}災害檢核 ${l.filter((_, i) => d[i]).length} / ${l.length}</h2>${l.map((x, i) => `<label class="check"><input type="checkbox" data-check="${i}" ${d[i] ? 'checked' : ''}><span>${x}${d[i] ? `<br><small class="mute">${esc(d[i])}</small>` : ''}</span></label>`).join('')}`; },
  hand: () => `<h2>交接摘要</h2><pre id="sum">${esc(summary())}</pre><div class="row noprint"><button class="main" data-act="copy">複製摘要</button><button data-act="print">列印</button><button data-act="kml">下載 KML</button></div>
   <label class="noprint">交接備註<textarea id="notes" rows="3">${esc(S.notes)}</textarea></label><h2 class="noprint">新增紀事</h2><div class="row noprint"><input class="grow" id="lx" aria-label="紀事內容" style="width:auto"><button data-act="log">加入</button></div>
   <h2>時間軸</h2><ul class="list">${S.log.slice().reverse().map(l => `<li class="item"><span>${esc(l.x)}<small>${esc(l.t)}</small></span></li>`).join('')}</ul><p class="mute">紀錄只存在這臺裝置的瀏覽器，不會上傳。</p><button data-act="reset">清除本次事件</button>`,
};
function summary() {
  const s = sub(), z = zone(), l = CHECKS[S.haz], d = S.checks[S.haz] || {}, o = [`【${HAZ[S.haz]}災害交接】${now()}`, `事故點：${S.at ? S.at.map(x => x.toFixed(5)).join(', ') + `（${S.atSrc}）` : '未設定'}`];
  if (S.haz === 'C') o.push(`物質：${s ? `UN ${s.un} ${nm(s)}` : '不明'}，ERG 指引 ${s?.guide || '111'}`, `情境：${S.size === 'small' ? '小' : '大'}洩漏、${S.time === 'day' ? '白天' : '夜間'}、${S.fire ? '涉火' : '未涉火'}`, `初始隔離：${fmtDist(z.iso)}；下風防護：${fmtDist(z.down, z.plus)}（${z.basis}）`, ...z.notes.map(n => `注意：${n}`), `風：${S.wind ? `${C.dirName(S.wind.from)}風 ${Math.round(S.wind.from)}°，${S.wind.speed == null ? '風速未知' : S.wind.speed + ' m/s'}（${S.wind.src}）` : '未設定'}`);
  const hit = campHits().filter(c => c.hit); if (hit.length) o.push(`軍事用地（OSM 公開資料，僅供參考）：${hit.map(c => `${c.name} ${c.hit}`).join('；')}`);
  if (S.people.length) o.push(`人員 ${S.people.length}：${S.people.map(p => `${p.n}（${p.s}）`).join('、')}`);
  if (S.readings.length) o.push(`輻射讀值：${S.readings.map(r => `${r.n || '未註明'} ${r.v} µSv/h`).join('；')}`);
  S.orders.forEach(x => o.push(`官方指示 ${x.t} ${x.s}：${x.x}`));
  if (S.marks.length) o.push(`標記：${S.marks.map(m => `${m.name || MARKS[m.k][1]} ${m.at.map(x => x.toFixed(5)).join(',')}`).join('；')}`);
  if (S.zones.length) o.push(`管制區：${S.zones.map(q => q.name).join('、')}`);
  o.push(`檢核：${l.filter((_, i) => d[i]).length}/${l.length}；未完成：${l.filter((_, i) => !d[i]).join('、') || '無'}`); if (S.notes) o.push(`備註：${S.notes}`);
  return o.join('\n');
}
function render() {
  save(); drawMap(); $('#views').innerHTML = Object.entries(VIEWS).map(([k, v]) => `<button data-set="view" data-v="${k}" aria-current="${S.view === k}">${v}</button>`).join('');
  $('#view').innerHTML = VIEW[S.view](); if ($('#uk')) unitList();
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
  S.marks.forEach(m => f.push({ name: m.name || MARKS[m.k][1], desc: MARKS[m.k][1], point: m.at })); S.zones.forEach(q => f.push({ name: q.name, desc: '自訂管制區', style: 'zone', ring: q.ring }));
  if (!f.length) return toast('地圖上還沒有可匯出的內容');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([C.buildKml(`風界 ${t}`, f)], { type: 'application/vnd.google-earth.kml+xml' })); a.download = `windline-${new Date().toISOString().slice(0, 16).replace(/\D/g, '')}.kml`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const get = async u => { const r = await fetch(u, { signal: AbortSignal.timeout(15000) }); if (!r.ok) throw Error(r.status); return r.json(); };
const val = i => $('#' + i).value.trim();
const ACT = {
  locate() { if (!navigator.geolocation) return toast('此裝置不支援定位'); toast('定位中…'); navigator.geolocation.getCurrentPosition(p => setAt([p.coords.latitude, p.coords.longitude], `GPS，誤差約 ${Math.round(p.coords.accuracy)} m`), () => toast('無法定位，請檢查權限或改用選點'), { enableHighAccuracy: true, timeout: 15000 }); },
  pick() { setMode({ hint: '在地圖上點選事故點。', click: p => setAt(p, '手動選點') }); },
  drawWind() { if (!S.at) return toast('請先設定事故點'); setMode({ hint: '點選風吹往的方向（下風側任一點）。', click: p => { setMode(null); setWind(C.bearing(S.at, p) + 180, S.wind?.speed ?? NaN, '手繪'); } }); },
  fit, base() { bases[bi][1].remove(); bi = (bi + 1) % bases.length; bases[bi][1].addTo(map); toast(`底圖：${bases[bi][0]}`); },
  cancel: () => setMode(null), done: () => mode?.done(),
  unknown() { S.un = S.rowKey = S.container = null; log('物質改為不明，採指引 111'); render(); },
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
  zcircle() { const r = $('#zr').valueAsNumber; if (!S.at) return toast('請先設定事故點'); if (!(r > 0)) return toast('請輸入半徑'); S.zones.push({ name: val('zname') || `管制圈 ${r} m`, ring: C.circle(S.at, r) }); log(`新增管制區：${S.zones.at(-1).name}`); render(); fit(); },
  camps() { S.camps = !S.camps; save(); drawLocal(); },
  zpoly: poly, kml, help: () => $('#help').showModal(), closeHelp: () => $('#help').close(), print: () => window.print(),
  person() { if (!val('pn')) return toast('請輸入姓名或代號'); S.people.push({ n: val('pn'), s: val('ps'), t: now() }); render(); $('#pn').focus(); },
  reading() { const v = $('#rv').valueAsNumber; if (!(v >= 0)) return toast('請輸入劑量率'); S.readings.push({ v, n: val('rn'), t: now() }); log(`輻射讀值 ${v} µSv/h ${val('rn')}`); render(); },
  order() { if (!val('ox')) return toast('請輸入指示內容'); S.orders.push({ s: val('os') || '未註明', x: val('ox'), t: now() }); render(); },
  log() { if (!val('lx')) return; log(val('lx')); render(); },
  async copy() { try { await navigator.clipboard.writeText(summary()); toast('摘要已複製'); } catch { getSelection().selectAllChildren($('#sum')); toast('請長按選取文字後複製'); } },
  reset() { if (confirm('清除本次事件的全部紀錄？此動作無法復原。')) { S = blank(); places = []; stations = []; query = ''; render(); drawLocal(); home(); } },
};
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if (d.act) ACT[d.act](b);
  else if (d.jump) { const t = $('#' + d.jump); if (t.tagName === 'DETAILS') t.open = true; t.scrollIntoView({ block: 'start' }); }
  else if (d.set) { S[d.set] = d.set === 'fire' ? d.v === 'true' : d.v; render(); if (d.set === 'view') $('#panel').scrollTop = 0; else if (S.haz === 'C') fit(); }
  else if (d.un) { S.un = d.un; S.rowKey = S.container = null; query = ''; log(`物質：UN ${d.un} ${nm(sub())}`); render(); fit(); }
  else if (d.mark) { const name = val('mname'); setMode({ hint: `在地圖上點選「${MARKS[d.mark][1]}」位置。`, click: p => { S.marks.push({ k: d.mark, name, at: p }); log(`標記：${name || MARKS[d.mark][1]}`); setMode(null); render(); } }); }
  else if (d.del) { const [x] = S[d.del].splice(+d.i, 1); log(`刪除紀錄：${x.name || x.n || x.x || (x.k && MARKS[x.k][1]) || x.v}`); render(); }
});
document.addEventListener('input', e => { const t = e.target; if (t.id === 'q') { query = t.value; $('#hits').innerHTML = hitList(C.search(D, query)); } else if (t.id === 'notes') { S.notes = t.value; save(); $('#sum').textContent = summary(); } else if (t.id === 'uv') unitOut(); else if (t.classList.contains('rc')) radOut(); });
document.addEventListener('change', e => { const t = e.target; if (t.id === 'city') { $('#townbox').hidden = t.value !== '新竹縣'; if (t.value !== '新竹縣') $('#town').value = ''; } else if (t.dataset.sel) { S[t.dataset.sel] = t.value; render(); fit(); } else if (t.id === 'uk') unitList(); else if (t.id === 'uf') unitOut(); else if (t.dataset.check) { const c = S.checks[S.haz] ||= {}; if (t.checked) { c[t.dataset.check] = now(); log(`完成檢核：${CHECKS[S.haz][t.dataset.check]}`); } else { delete c[t.dataset.check]; log(`取消檢核：${CHECKS[S.haz][t.dataset.check]}`); } render(); } });
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'addr') ACT.addr(); if (e.key === 'Escape') setMode(null); });
const tick = () => { $('#clock').textContent = new Date().toLocaleTimeString('zh-TW', { hour12: false, hour: '2-digit', minute: '2-digit' }); }; tick(); setInterval(tick, 5000);
try { D = await (await fetch('data/erg.json')).json(); const m = new Map(ZH.map(z => [z[0], z])); D.substances.forEach(s => { const z = m.get(s.un); if (z) { s.zh = z[1]; s.cas = z[2]; } }); } catch { toast('ERG 資料載入失敗'); }
try { G = await (await fetch('data/hsinchu.json')).json(); } catch { toast('新竹縣圖層載入失敗'); }
drawLocal(); render(); if (S.at) fit(); else home();
if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js');
