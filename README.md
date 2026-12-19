# HK Foodie Hub｜香港人氣搵食＆Book位控制台

🌐 **即時網站（GitHub Pages）**：https://ccsingwork-crypto.github.io/hk-foodie-hub/

一個專為香港人打造、**每星期五香港時間 09:00 自動更新**（亦支援隨時手動觸發）嘅人氣餐廳篩選、訂座準備、搶位倒數同港鐵覓食路線控制台。

---

## 核心功能

1. **🔥 人氣搵食榜（多維度即時篩選）**
   - 覆蓋全港（港島、九龍、新界）最新話題新店、日本／泰國過江龍、米芝蓮／亞洲 50 最佳餐廳、地道排隊名店同烘焙打卡點。
   - 支援按地區、菜式分類、人均預算、訂位方式（inline / SevenRooms / OpenRice / Eatigo / Tock / WhatsApp / Walk-in）同「只睇免訂金」即時篩選。
   - 內置 **「幫我隨機抽一間」** 選擇困難救星，同 **「今晚 00:00 HKT 午夜搶位倒數雷達」**。

2. **📅 Book 位控制台＆訂座訊息產生器**
   - 一鍵將餐廳載入訂座助手，自動顯示訂座平台、訂金／取消扣款警告與電話地址。
   - 自動生成地道 **香港廣東話 / English** 訂位訊息，支援一鍵複製、直開 WhatsApp（如適用）並記低至本機「我的訂位清單」。
   - 支援一鍵下載 `.ics` 行事曆檔案（用餐提醒及每晚 23:55 HKT 搶位鬧鐘）。

3. **🗺️ 港鐵半日／一日覓食路線策劃**
   - 內置 3 條精選香港覓食路線 Preset（中上環話題新店、銅鑼灣日本過江龍、尖沙咀維港約會＋宵夜），亦可由搵食榜自組站點、排序、估算人均總預算，一鍵複製行程傳畀朋友。

4. **📰 每星期自動更新・香港飲食速報**
   - 透過 GitHub Actions（[`.github/workflows/daily-update-deploy.yml`](.github/workflows/daily-update-deploy.yml)）**每逢星期五 09:00 HKT（`0 1 * * 5` UTC）**自動更新，週末前為你準備最新全港搵食情報，亦隨時可手動執行 `workflow_dispatch`。
   - 觸發時會執行零依賴 Node.js 腳本 [`scripts/update_daily_feed.mjs`](scripts/update_daily_feed.mjs)，自動抓取 6 大香港及國際飲食情報源（Google News HK 新餐廳／過江龍／人氣訂位、Sassy HK、Foodie HK、Time Out／Tatler／SCMP Dining），去重、標註香港地區與主題，並更新 [`data/daily_feed.json`](data/daily_feed.json) 及重新部署 GitHub Pages。

---

## 專案結構

```text
hk-foodie-hub/
├── .github/workflows/daily-update-deploy.yml  # 每星期五 09:00 HKT 自動更新＋GitHub Pages 部署
├── data/
│   ├── restaurants.json                       # 精選香港人氣餐廳資料庫（可自由新增）
│   └── daily_feed.json                        # 最新飲食速報與熱度指數（每星期更新）
├── scripts/
│   └── update_daily_feed.mjs                  # 零依賴 Node.js 22 RSS 抓取與計算腳本
├── index.html                                 # 主介面（支援深淺色主題）
├── styles.css                                 # 香港飲食雜誌風格設計系統
└── app.js                                     # 篩選、Book位助手、路線策劃與倒數邏輯
```

## 本地運行與自訂餐廳

```bash
# 手動更新一次最新香港飲食情報
npm run update

# 啟動本地預覽伺服器
npm run serve
```

系統已排程每星期五 09:00 HKT 自動抓取最新情報並部署上線；如有需要亦可隨時在 GitHub Actions 頁面按 **Run workflow** 即時刷新。
