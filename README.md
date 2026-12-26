# 風界 WindLine：新竹縣危災現場作業板

化學、生物、放射、核子災害的現場研判、地圖標繪、檢核與交接輔助工具。純靜態網頁，免登入；事件紀錄只存在使用者的瀏覽器。

> 應變輔助工具，未經機關實務驗證。處置以現場偵測、ERG 與 SDS 原文、作業程序及指揮官決策為準。

## 執行
- `npm start` 後開啟 http://localhost:8080
- `npm test` 執行計算與資料測試
- GitHub Pages：Settings → Pages → Deploy from a branch，選 `main` 與 `/ (root)`
- 定位與離線功能需要 HTTPS

## 角色與交接
1. **分隊帶隊官**先到場操作（預設角色）。
2. **大隊指揮官**掃描「交接」頁的 QR code 並按「接收」，畫面出現四位數確認碼。帶隊官輸入確認碼後，本機轉為唯讀。
3. **後送官**以同樣方式接手「後送」頁，現場資料為唯讀；需要時出示回報 QR code 給指揮官更新。

交接內容放在網址 `#` 之後，不會送往伺服器，但看到 QR code 的人都能讀取。人員名冊不放進 QR code。各手機之間不會自動同步。唯讀是防止誤操作，不是資安防護。

同一事件的較舊 QR code 會被擋下並要求確認。已交接的手機不能清除事件，可下載完整紀錄。

## 判讀原則
- 同一 UN 編號有多種情況（不同品名、洩漏入水）或容器未確認時，先採最大距離；選了較小者仍持續提醒。
- 日夜依當地日出日落自動判定，可手動改；與實際不符時持續警示。

## 發布
修改任何檔案後，同步更新 `js/content.js` 的 `VERSION` 與 `sw.js` 的 `CACHE`，否則已開過的手機不會更新。

## 後送
化災責任醫院（東元、仁慈）由使用單位指定；急救責任等級、電話與位置取自公開資料，使用前請核對。登記通報衛生局後，才能加入其他醫院。

## 資料
- `data/erg.json` 由 `tools/build_erg.py` 從 [NOAA CAMEO Chemicals](https://cameochemicals.noaa.gov/) 所載 ERG 2024 擷取編號、品名與距離。
- 來源的下風距離為英里。程式換算後一律進位到 0.1 km，並同時顯示英里原值，與 ERG 公制版可能相差約 0.1 km。
- `data/hsinchu.json`：新竹縣界與 17 處軍事用地範圍，取自 OpenStreetMap（© OpenStreetMap contributors，採 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 授權），由 `tools/build_hsinchu.py` 產生。非官方界線，可能不完整或過時。
- `js/content.js` 的中文品名、CAS、檢核表、防護裝備說明與標示牌對應指引為自行整理，使用前應由專業人員審閱。
- 有 10 個編號在來源頁沒有指引，因此未收錄：0190、1014、1015、1366、1370、2005、2662、3051、3053、3076。

## 外部服務
地圖：OpenStreetMap、國土測繪中心。地址：Nominatim。測站風況：中央氣象署開放資料（官方公開檔案，免授權碼）。查詢時座標或地址會送往對應服務。正式大量使用前，請改用自有的圖磚與地址服務。

Leaflet 採 BSD-2-Clause 授權，見 `vendor/leaflet/LICENSE`。qrcode-generator 採 MIT 授權，見 `vendor/qrcode/LICENSE`。
