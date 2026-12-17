# 🪐 Petit Planet Guides

An unofficial, bilingual (English / ไทย) fan guide for **Petit Planet**, built to be fast to search and easy to read on phones and PCs.

คู่มือ Petit Planet แบบแฟนเมด (ไม่เป็นทางการ) รองรับภาษาไทยและอังกฤษ ค้นหาง่าย ใช้ได้ทั้งมือถือและคอมพิวเตอร์

## Features / ฟีเจอร์

- **Search everything** in English or Thai from one box, with typo tolerance and instant suggestions (press `/`).
  ค้นหาทุกอย่างได้ทั้งภาษาไทยและอังกฤษในช่องเดียว พิมพ์ผิดเล็กน้อยก็ยังเจอ
- **Detailed filters** per section with live counts: rarity, time of day, season, weather, habitat, chef level, appliance, buffs, color, material, set, how to get, and more. Filters are kept in the URL, so any view can be shared.
  ตัวกรองละเอียดพร้อมจำนวนผลลัพธ์ และแชร์ลิงก์ผลการกรองได้
- **Sections:** Neighbors (loved gifts, birthdays), Creatures (317), Plants & Materials, Recipes (155), Furniture (996), Clothing (691), Items & Currency, Starsea Islets, Sets, Guides (49, most with Thai text), Tips & Tricks (70 community tips, searchable and filterable by topic and source), Events & Redeem Codes.
- **Linked details:** gifts ↔ neighbors, ingredients ↔ dishes, crafting materials ↔ furniture, creatures ↔ islets, pieces ↔ sets.
- **Collection tracker:** mark items as collected or favorite (saved on your device), with progress bars and export/import.
- Daily reset and banner countdowns per server, light and dark themes, installable as a web app.

## Run locally / รันในเครื่อง

It is a static site with no build step:

```bash
python -m http.server 8765
# open http://127.0.0.1:8765
```

## Update the data / อัปเดตข้อมูล

```bash
node scripts/build-data.mjs            # downloads the latest public export
node scripts/build-data.mjs export.json # or use a saved copy
```

This rewrites `data/db.json` and `data/guides.json`. Hand-written codes and events live in `assets/js/content.js`; community tips live in `assets/js/tips.js` (mark a tip `ok: 1` only when game data confirms it).

### After editing CSS or JS / หลังแก้ไฟล์ CSS หรือ JS

```bash
node scripts/stamp-version.mjs
```

This adds `?v=<content hash>` to every CSS/JS URL (in `index.html` and the `import` lines), so visitors download a file again as soon as it changes and never mix old and new files. Run `node scripts/stamp-version.mjs --check` before committing; it fails when a stamp is out of date.

สคริปต์นี้ใส่เลขเวอร์ชันต่อท้ายไฟล์ CSS/JS ทุกไฟล์ ผู้ใช้จะได้ไฟล์ใหม่ทันทีที่ไฟล์เปลี่ยน และไม่เกิดการโหลดไฟล์เก่าปนกับไฟล์ใหม่

## Project layout

```
index.html              app shell
assets/css/app.css      styles (responsive, light/dark)
assets/js/app.js        router, search, filters, views
assets/js/i18n.js       EN/TH interface text and filter labels
assets/js/content.js    redeem codes, events, game info
assets/js/tips.js       community tips with sources (Tips & Tricks page)
scripts/stamp-version.mjs  cache-busting ?v= stamps for CSS/JS
assets/js/markdown.js   safe Markdown renderer for guides
data/                   generated game data
scripts/build-data.mjs  data builder
```

## Credits / เครดิต

- Game data, Thai and English names, and guide text: [Miracle Parade](https://miracleparade.com) public API, an unofficial fan project. Icons are loaded from its CDN, as its terms ask.
- Codes and events compiled from [Output Lag](https://outputlag.com/guides/petit-planet-guide/) and [petitplanet.life](https://petitplanet.life).
- Tips & Tricks: rewritten in our own words from player posts on [HoYoLAB](https://www.hoyolab.com/), [GameWith 星布谷地](https://gamewith.ai/petitplanet/zh-hans), [TheGamer](https://www.thegamer.com/petit-planet-beginner-tips-tricks-guide/), [tooltip.gg](https://tooltip.gg/petit-planet/guides/beginner-tips/), [Mobi.gg](https://mobi.gg/en/tips/petit-planet-beginners-guide/) and [Output Lag](https://outputlag.com/), and checked against Miracle Parade's game data. Each tip links to its sources.
- More resources: [Game8](https://game8.co/games/Petit-Planet), [Petit Planet Wiki (Fandom)](https://petit-planet.fandom.com/wiki/Petit_Planet_Wiki).

Petit Planet and all related names and art belong to HoYoverse. This site is not affiliated with or endorsed by HoYoverse.
