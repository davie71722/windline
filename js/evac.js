// 後送頁面：檢傷、除污、送醫分流、衛生局通報。只使用編號，不收個人資料。
import { esc, fmtDist, distance, pointIn } from './core.js';
import { TRIAGE, HOSPITALS, OTHER_HOSPITALS, BUREAU, MARKS } from './content.js';
const ORDER = 'RYGB', opt = (v, t, on) => `<option value="${esc(v)}" ${on ? 'selected' : ''}>${esc(t)}</option>`;
const tel = t => `<a href="tel:${esc(t.replace(/[^\d+#]/g, ''))}">${esc(t)}</a>`;
export const info = h => HOSPITALS.find(x => x.id === h.id);
export const assigned = (S, id) => S.pts.filter(p => p.h === id).length;
export const isFull = (S, h) => h.cap != null && assigned(S, h.id) >= h.cap;
export const nextId = S => 'P-' + String(Math.max(0, ...S.pts.map(p => +p.id.slice(2) || 0)) + 1).padStart(3, '0');
export const inHazard = (at, hz) => !at ? '' : hz.iso && pointIn(at, hz.iso) ? '初始隔離區' : hz.down && pointIn(at, hz.down) ? '下風防護區' : '';
export function siteWarn(S, hz) {
  const bad = S.marks.filter(m => m.kind !== 'detect').map(m => [m.name || MARKS[m.kind][1], inHazard(m.at, hz)]).concat(HOSPITALS.map(h => [h.name, inHazard(h.at, hz)])).filter(x => x[1] && x[0]);
  return bad.length ? `<div class="warn"><b>位置在危害範圍內</b>${bad.map(x => `<br>${esc(x[0])}：${x[1]}`).join('')}<br>救護站、集結區請移往上風冷區；醫院請先確認能否收治。</div>` : '';
}
const tally = l => [...ORDER].map(k => [k, l.filter(p => p.t === k).length]).filter(x => x[1]).map(([k, n]) => `${TRIAGE[k][0]} ${n}`).join('、') || '無';
export function evacSummary(S) {
  if (!S.pts.length && !S.bureau) return [];
  const o = [`傷患 ${S.pts.length}：${tally(S.pts)}；未除污 ${S.pts.filter(p => !p.d).length}；待送 ${S.pts.filter(p => !p.out).length}、途中 ${S.pts.filter(p => p.out && !p.in).length}、已抵達 ${S.pts.filter(p => p.in).length}`];
  S.hosp.forEach(h => { const l = S.pts.filter(p => p.h === h.id); if (l.length) o.push(`${h.name}：${tally(l)}（${l.map(p => p.id).join('、')}）`); });
  if (S.bureau) o.push(S.bureau.p ? `衛生局：${S.bureau.t} 起聯絡中，尚未完成通報` : `衛生局通報 ${S.bureau.t}，受話 ${S.bureau.who}：${S.bureau.x || '未註明指示'}`);
  return o;
}
export function hospitalNotice(S, h, substance, time) {
  const l = S.pts.filter(p => p.h === h.id && !p.in);
  return [`【化災傷患預報】${time}`, `收治醫院：${h.name}`, `危害物質：${substance}`, `預計送達 ${l.length} 人：${tally(l)}`, `已除污 ${l.filter(p => p.d).length}、未除污 ${l.filter(p => !p.d).length}`, `編號：${l.map(p => `${p.id} ${TRIAGE[p.t][0]}${p.out ? `（${p.out.slice(-8, -3)} 出發）` : ''}`).join('、') || '尚未指派'}`].join('\n');
}
function patient(S, p) {
  const T = TRIAGE[p.t], h = S.hosp.find(x => x.id === p.h);
  return `<li class="pt" style="border-left-color:${T[2]}"><div class="row"><b class="mono">${esc(p.id)}</b><select aria-label="${esc(p.id)} 檢傷" data-pt="t" data-id="${esc(p.id)}">${[...ORDER].map(k => opt(k, `${TRIAGE[k][0]} ${TRIAGE[k][1]}`, k === p.t)).join('')}</select><button data-act="decon" data-id="${esc(p.id)}" aria-pressed="${p.d}">${p.d ? '已除污' : '未除污'}</button><button data-act="delPt" data-id="${esc(p.id)}" aria-label="刪除 ${esc(p.id)}">刪</button></div>` +
    (p.out ? `<p>${esc(h?.name || '未指定')}${p.v ? `・車 ${esc(p.v)}` : ''}<br><span class="mute">${esc(p.out.slice(-8, -3))} 出發${p.in ? `・${esc(p.in.slice(-8, -3))} 抵達` : ''}</span></p><div class="row">${p.in ? '' : `<button class="main" data-act="arrive" data-id="${esc(p.id)}">已抵達</button>`}<button data-act="undo" data-id="${esc(p.id)}">更正</button></div>`
      : `<div class="row"><select class="grow" aria-label="${esc(p.id)} 醫院" data-pt="h" data-id="${esc(p.id)}">${opt('', '選擇醫院', !p.h)}${S.hosp.map(x => opt(x.id, x.name + (isFull(S, x) ? '（已達可收人數）' : ''), x.id === p.h)).join('')}</select><input class="car" aria-label="${esc(p.id)} 車號" placeholder="車號" maxlength="20" data-pt="v" data-id="${esc(p.id)}" value="${esc(p.v)}"><button class="main" data-act="depart" data-id="${esc(p.id)}">出發</button></div>`) + '</li>';
}
function hospital(S, h, i, hz) {
  const f = info(h), n = assigned(S, h.id), w = f && inHazard(f.at, hz);
  return `<li class="hosp"><div class="row"><b class="grow">${esc(h.name)}</b><span class="tag">${f ? '化災責任醫院' : S.bureau && !S.bureau.p ? '衛生局指定' : '待衛生局確認'}</span></div>
   <p class="mute">${f ? `${f.level}急救責任醫院・${S.at ? `直線 ${fmtDist(distance(f.at, S.at))}` : '未設事故點'}・` : ''}<a target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(f ? f.at.join(',') : h.name)}">導航</a>${h.tel ? `・${tel(h.tel)}` : ''}</p>
   ${w ? `<p class="warn">位於${w}，送醫前先確認能否收治。</p>` : ''}${isFull(S, h) ? '<p class="warn">已達可收人數，請通報衛生局。</p>' : ''}
   <div class="two"><label>已指派 ${n} 人／可收<input type="number" min="0" inputmode="numeric" data-hosp="cap" data-i="${i}" max="9999" value="${h.cap ?? ''}" placeholder="向醫院確認"></label><label>聯絡電話<input type="tel" maxlength="24" data-hosp="tel" data-i="${i}" value="${esc(h.tel)}"></label></div>
   <div class="row"><button data-act="notice" data-i="${i}">複製醫院預報</button>${f ? '' : `<button data-del-hosp="${i}">移除</button>`}</div></li>`;
}
export function evacView(S, hz, note) {
  const act = S.pts.slice().sort((a, b) => !!a.in - !!b.in || !!a.out - !!b.out || ORDER.indexOf(a.t) - ORDER.indexOf(b.t)), over = S.hosp.filter(h => info(h) && isFull(S, h)), all = over.length === HOSPITALS.length;
  const n = f => S.pts.filter(f).length;
  return `<div data-area="evac">${note}<h2>傷患 ${S.pts.length} 人</h2><div class="tri">${[...ORDER].map(k => `<button data-act="pt" data-v="${k}" style="background:${TRIAGE[k][2]};color:${TRIAGE[k][3]}"><b>${n(p => p.t === k)}</b>＋${TRIAGE[k][0]} ${TRIAGE[k][1]}</button>`).join('')}</div>
  <p>待送 <b>${n(p => !p.out)}</b>・途中 <b>${n(p => p.out && !p.in)}</b>・已抵達 <b>${n(p => p.in)}</b>・未除污 <b>${n(p => !p.d)}</b></p><p class="mute">按顏色即新增一名，編號自動產生。請勿輸入姓名或身分證字號。</p>
  ${siteWarn(S, hz)}${all && !S.bureau ? '<p class="warn"><b>兩家責任醫院都已達可收人數。</b>請立即通報衛生局。</p>' : ''}
  <ul class="cards">${act.map(p => patient(S, p)).join('')}</ul>
  <h2>收治醫院</h2><p>優先送化災責任醫院。可收人數請先電話確認後填入。</p><ul class="cards">${S.hosp.map((h, i) => hospital(S, h, i, hz)).join('')}</ul>
  <h2>責任醫院收不下時</h2>${S.bureau ? `${S.bureau.p ? `<p class="warn"><b>通報尚未完成</b>（${esc(S.bureau.t)} 起聯絡中）。請持續聯絡 ${tel(BUREAU.tel)}，接通後按「重新登記通報」。</p>` : `<p><b>已通報衛生局</b>（${esc(S.bureau.t)}）<br>受話：${esc(S.bureau.who)}<br>指示：${esc(S.bureau.x || '未註明')}</p>`}<label>加入其他醫院<input id="hn" list="hlist" maxlength="40"></label><datalist id="hlist">${OTHER_HOSPITALS.map(x => `<option value="${x}">`).join('')}</datalist><button class="main" data-act="addHosp">加入醫院</button> <button data-act="bureauUndo">重新登記通報</button>`
    : `<p>先通報 ${BUREAU.name} ${tel(BUREAU.tel)}，再依指示送往非責任醫院。登記後才能加入其他醫院。</p><label>受話人（職稱或代號，必填）<input id="bw" maxlength="40"></label><label>衛生局指示<textarea id="bx" rows="2" maxlength="300"></textarea></label><button class="main" data-act="bureau">登記已通報</button> <button data-act="bureauTry">聯絡不上，先標為聯絡中</button>`}
  <details><summary>送醫前確認</summary><ul><li>先除污再上車；因危急須先送時，先告知救護人員與醫院。</li><li>告知醫院物質名稱、人數與除污情形。</li><li>救護站與候車點設在上風冷區。</li><li>電話與位置取自公開資料，平時請先核對。</li></ul></details>
  <div class="row"><button data-act="copyEvac">複製後送摘要</button></div></div>`;
}
