"""由 OpenStreetMap（經 Nominatim 匯出之 GeoJSON）產生 data/hsinchu.json。
用法：python3 -I tools/build_hsinchu.py county.json camps.json data/hsinchu.json
只保留名稱、類型與邊界；不收錄單位、管理者等附帶欄位。"""
import json, sys
county, camps = (json.load(open(p))['features'] for p in sys.argv[1:3])
C = county[0]['geometry']['coordinates'][0]
KIND = {'base': '營區', 'barracks': '營區', 'training_area': '訓練場', 'range': '靶場'}
SKIP = {6439539, 498813484}  # 主體位於苗栗縣，或無名稱且非用地範圍
def inside(x, y):
    c = False
    for (a, b), (d, e) in zip(C, C[1:] + C[:1]):
        if (b > y) != (e > y) and x < (d - a) * (y - b) / (e - b) + a: c = not c
    return c
ring = lambda r: [[round(y, 5), round(x, 5)] for x, y in r]
out = []
for f in camps:
    p, g = f['properties'], f['geometry']
    if p['osm_id'] in SKIP or g['type'] != 'Polygon' or not any(inside(*q) for q in g['coordinates'][0]): continue
    kind = KIND.get((p.get('extratags') or {}).get('military') or p['type'], '軍事用地')
    out.append({'name': p['name'] or f'未命名{kind}', 'kind': kind, 'ring': ring(g['coordinates'][0])})
out.sort(key=lambda x: x['name'])
json.dump({'source': '© OpenStreetMap contributors（ODbL 1.0）', 'date': sys.argv[4], 'county': ring(C), 'camps': out}, open(sys.argv[3], 'w'), ensure_ascii=False, separators=(',', ':'))
print(len(out), [(x['name'], x['kind']) for x in out])
