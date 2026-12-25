"""由 NOAA CAMEO Chemicals 所載 ERG 2024 產生 data/erg.json。
用法：python3 -I tools/build_erg.py <來源資料夾> data/erg.json
來源資料夾：u/<UN>.html（/unna/<UN>）、g/<指引>.pdf（/erg_guides/en/Guide_<指引>.pdf）、w.js（/static/js/erg_widget.js）
只擷取編號、名稱、距離等事實資料；指引內文請連至原文。"""
import html, json, math, pathlib, re, subprocess, sys
src, out = pathlib.Path(sys.argv[1]), sys.argv[2]
BASE = 'https://cameochemicals.noaa.gov'
FT = {100: 30, 200: 60, 300: 100, 500: 150, 600: 200, 1000: 300, 1250: 400, 1500: 500, 2000: 600, 2500: 800, 3000: 1000}
def feet(s):
    f = int(s); return FT.get(f) or math.ceil(f * .3048 / 10) * 10
def miles(s):  # 一律進位到 0.1 km，並保留原始英里值
    p = s.endswith('+'); mi = float(s.rstrip('+'))
    v = {'m': math.ceil(round(mi * 16.09344, 6)) * 100, 'mi': s}
    if p: v['plus'] = 1
    return v
def text(h):
    h = re.sub(r'(?s)<(script|style).*?</\1>', ' ', h)
    return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', h))).strip()

js = (src / 'w.js').read_text(errors='replace')
t1, t3 = [], {}
for m in re.finditer(r'\{id:(\d+),unna_id:(\d+),name:"([^"]*)",sif:"([^"]*)",sm_p_d:"([^"]*)",sm_p_n:"([^"]*)",lif:"([^"]*)",lg_p_d:"([^"]*)",lg_p_n:"([^"]*)"', js):
    i, un, name, a, b, c, d, e, f = m.groups()
    t1.append({'key': i, 'un': un.zfill(4), 'name': name, **({'water': 1} if 'spilled in water' in name else {}),
      'small': {'iso': feet(a), 'day': miles(b), 'night': miles(c)} if a else None,
      'large': {'iso': feet(d), 'day': miles(e), 'night': miles(f)} if d else 'T3'})
for m in re.finditer(r'\{id:\d+,unna_id:(\d+),title:"[^"]*",container:"([^"]*)",i_f:"(\d+)",d_low:"([^"]*)",d_mod:"([^"]*)",d_high:"([^"]*)",n_low:"([^"]*)",n_mod:"([^"]*)",n_high:"([^"]*)"', js):
    un, c, i, *v = m.groups(); v = [miles(x) for x in v]; b = ('low', 'mod', 'high')
    t3.setdefault(un.zfill(4), []).append({'container': c, 'iso': feet(i), 'day': dict(zip(b, v[:3])), 'night': dict(zip(b, v[3:]))})

guides = {}
for p in sorted((src / 'g').glob('*.pdf')):
    if p.read_bytes()[:4] != b'%PDF': continue
    t = subprocess.run(['pdftotext', '-layout', p, '-'], capture_output=True, text=True).stdout
    flat = re.sub(r'\s+', ' ', t); ev = flat[flat.find('EVACUATION'):]; ev = ev[:ev.find('EMERGENCY RESPONSE')]
    iso = [int(x.replace(',', '')) for x in re.findall(r'Isolate spill or leak area(?: in all directions| immediately)? for at least ([\d,]+) meters', ev)]
    solid = re.search(r'at least ([\d,]+) meters \([^)]*\) for solids', ev)
    lg = re.search(r'Large Spill • Consider initial (downwind )?evacuation for (?:at least )?([\d,]+) meters', ev)
    if 'Intentionally left blank' in flat: continue
    fire = ev[ev.rfind(' Fire '):] if ' Fire ' in ev else ''
    fm = [int(x.replace(',', '')) for x in re.findall(r'([\d,]+) meters', fire)]
    guides[p.stem] = {'id': p.stem, 'isolateM': max(iso) if iso else None, 'fireM': max(fm) if fm else None, **({'solidM': int(solid[1])} if solid else {}), **({'largeDownM' if lg[1] else 'largeAllM': int(lg[2].replace(',', ''))} if lg else {}), 'url': f'{BASE}/erg_guides/en/Guide_{p.stem}.pdf', '_ev': ev}
subs, bad, mism = [], [], []
for p in sorted((src / 'u').glob('*.html'), key=lambda p: int(p.stem)):
    h = p.read_text(errors='replace'); un = p.stem.zfill(4)
    sec = h[max(0, h.find('Material Names')):]; end = sec.find('Hazmat Table (49'); sec = sec[:end] if end > 0 else sec
    g = re.search(r'Response Guide (\d{3})(P?)', sec); names = [text(x) for x in re.findall(r'(?s)<li>(.*?)</li>', sec.split('</ul>')[0])] if 'Material Names' in h else []
    if g and not names:
        hz = h[h.find('id="section3"'):]
        names = list(dict.fromkeys(filter(None, (text(x) for x in re.findall(r'(?s)<tr[^>]*>\s*<td[^>]*>\s*(?:UN|NA)\s*</td>\s*<td[^>]*>(.*?)</td>', hz)))))
        if not names:
            d = re.search(r'Guide_\d{3}\.pdf" class="en">([^<]*)<', h); names = [text(d[1])] if d else []
    if not g or not names: bad.append(un); continue
    rows = [r for r in t1 if r['un'] == un]
    if bool(rows) != ('ERG Table 1' in sec): mism.append(un)
    body = text(sec)
    for r in rows:
        if r['small'] and r['small']['day']['mi'] + ' mi' not in body: mism.append(un + ' value')
    subs.append({'un': un, 'name': ' / '.join(dict.fromkeys(names)), 'guide': g[1], **({'p': 1} if g[2] or 'Polymerizable warning' in h else {}), **({'tih': 1} if any('water' not in r for r in rows) else {})})
known = {s['un'] for s in subs}
print(len(subs), '物質', len(t1), '表1', sum(map(len, t3.values())), '表3', len(guides), '指引')
print('無指引頁面', len(bad), bad[:15], '不一致', mism, '表1無物質', [r['un'] for r in t1 if r['un'] not in known], 'P', sum('p' in s for s in subs))
print('T3 缺表', [r['un'] for r in t1 if r['large'] == 'T3' and r['un'] not in t3], '缺指引', sorted({s['guide'] for s in subs} - set(guides)))
for g in guides.values():
    ev = g.pop('_ev')
    if '-v' in sys.argv: print(g['id'], g['isolateM'], g['fireM'], g.get('solidM'), g.get('largeDownM'), g.get('largeAllM'))
json.dump({'source': 'ERG 2024（NOAA CAMEO Chemicals）', 'guides': guides, 'substances': subs, 'table1': t1, 'table3': t3}, open(out, 'w'), ensure_ascii=False, separators=(',', ':'))
