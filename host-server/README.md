# Narai API (host server)

API ตัวกลางที่รันบน **เครื่อง Windows Server เครื่องเดียวกับ SQL Server** (`NaraiPos`)
แล้วเปิดออกเน็ตผ่าน **ngrok** ให้ Dashboard (Vercel) เรียกใช้

Dashboard เรียกผ่าน proxy ฝั่ง Next.js:
- `pages/api/sales.js`  → `/cpaidbetweendate`
- `pages/api/detail.js` → `/ctranbetweendate`
- `pages/api/attendance.js` (หน้า "ดูสแกนหน้า") → `/zk/transactions`, `/zk/employees`
- `pages/api/ai-chat.js` (AI NARAI) → `/zk/transactions`, `/zk/employees`
- `pages/api/franchise.js` (เมนู "เฟรนไชส์") → `/aoringo/sales`, `/aoringo/detail`, `/aoringo/expense` (ฐาน Aoringo — ดู `docs/franchise-aoringo.md`)
- `pages/api/auth.js` (หน้าล็อกอิน) และ `pages/api/users.js` (เมนู "จัดการผู้ใช้") → `/auth/verify`, `/auth/users`, `/auth/save` (ดู `docs/login-permissions.md`)
  ต้องตั้ง env `AUTH_API_KEY` บนเครื่องนี้ให้ตรงกับบน Vercel — ไม่ตั้ง จะถอยไปใช้ `QCRD_WRITE_KEY`
  ไม่มีสักตัว = ปิด `/auth/*` ทั้งชุด แล้วหน้าเว็บจะเข้าได้เฉพาะบัญชีสำรอง

> หมายเหตุ: `/usagemenu`, `/usagebytable` (port 8787) ยังใช้เซิร์ฟเวอร์เดิม `storenarai.dyndns.tv` ไม่เกี่ยวกับไฟล์นี้

## ติดตั้ง

dependency ของ host-server แยกจากของหน้าเว็บ (`package.json` ที่รากรีโปไม่มี express/cors/compression)
ต้อง `npm install` ในโฟลเดอร์นี้ด้วย ไม่งั้นรันแล้วขึ้น `Cannot find module 'express'`

```bash
cd host-server
npm install
node server.js
```

พอร์ตเริ่มต้นคือ **14365** ถ้าเครื่องนั้นมี API ตัวอื่นถือพอร์ตนี้อยู่แล้ว (เช่น `office-server`
ของโปรเจค Narai-branch) ให้ย้ายพอร์ตด้วย env `PORT` แล้วชี้ tunnel มาที่พอร์ตใหม่:

```powershell
$env:PORT = '14366'
node server.js
```

หรือถ้าอยากลงรวมไว้ที่รากรีโป (ทำงานเหมือนกัน node ไล่หา node_modules ขึ้นไปให้เอง):

```bash
npm install express cors compression
node host-server/server.js
```

### ⚠️ ตั้งรหัสผ่าน SQL ผ่าน env (ห้ามฝังในไฟล์ — repo เป็น public)

ก่อนรัน ตั้ง environment variable บนเครื่องโฮสต์:

```cmd
set DB_SERVER=localhost
set DB_NAME=NaraiPos
set DB_USER=SA
set DB_PASSWORD=ใส่รหัสจริงตรงนี้
node server.js
```

> 🔐 รหัสผ่านที่หลุดไป git แล้วต้อง **เปลี่ยนรหัส SQL login ใหม่ทันที** (ดูหัวข้อด้านล่าง)

### รีสตาร์ทหลัง git pull

`node` ที่รันอยู่ถือโค้ดเวอร์ชันตอนที่มันเริ่ม — `git pull` เฉย ๆ ไม่ทำให้ endpoint ใหม่โผล่
(อาการ: `/qcrd/*` หรือ `/sheets/*` ขึ้น **HTTP 404** ทั้งที่ pull แล้ว) ต้องปิดตัวเก่าก่อนเสมอ:

```powershell
powershell -ExecutionPolicy Bypass -File .\start-narai.ps1 -Restart
```

**เครื่องที่มี tunnel ถาวรอยู่แล้ว** (cloudflared named tunnel `tunnel run --token-file` หรือ ngrok
ที่ตั้ง domain ไว้ = URL คงที่) สคริปต์จะตรวจเจอเองแล้วรีสตาร์ทแค่ API ไม่เปิด quick tunnel ซ้อน
สั่งตรง ๆ ก็ได้ด้วย `-NoTunnel`:

```powershell
powershell -ExecutionPolicy Bypass -File .\start-narai.ps1 -Restart -NoTunnel
```

เช็กว่าโค้ดใหม่ถูกโหลดแล้ว:

```powershell
curl.exe http://localhost:14365/qcrd/ping     # ต้องได้ writeEnabled:true + จำนวนเมนู
curl.exe http://localhost:14365/sheets/ping   # ตาราง 5 ตารางพร้อมไหม
curl.exe http://localhost:14365/aoringo/ping   # ฐานเฟรนไชส์ Aoringo ต่อได้ไหม + จับคู่ตารางได้อะไร
curl.exe http://localhost:14365/humlai/ping    # ฐาน HumLaiPOS ต่อได้ไหม + สาขา UHC ผูก outlet แล้วหรือยัง
```

เปิด ngrok ชี้ที่ port 14365:

```bash
ngrok http 14365
```

URL ที่ได้ ให้ตั้งเป็น env บน Vercel:

```
STORE_API_BASE = https://<ชื่อ>.ngrok-free.dev
```

(ถ้าไม่ตั้ง จะ default เป็น URL ngrok ปัจจุบันที่ฝังไว้ในโค้ด)

## ⚠️ ก่อนใช้งานจริง: หาตารางบิลให้ถูก

`/cpaidbetweendate` ตอนนี้ตั้งค่าเดาไว้ที่:

```js
const PAID_TABLE = 'dbo.Cpaids';
const PAID_DATE_COL = 'PostTime';
```

ใช้ endpoint ช่วย debug หาชื่อจริง:

| เรียก | ได้อะไร |
|---|---|
| `/tables` | รายชื่อตารางทั้งหมด → หาตารางบิล |
| `/columns?table=Cpaids` | คอลัมน์ของตารางบิล |
| `/sample?table=Cpaids` | ตัวอย่าง 1 แถว (ดูว่ามี checkID, billTotal, paidType, cash, credit, qr...) |

แล้วแก้ `PAID_TABLE` / `PAID_DATE_COL` ให้ตรง

## ZKBio Time 9 (เครื่องสแกนหน้า/นิ้ว)

server.js ต่อฐานข้อมูลของ ZKBio Time ได้อีกตัว (แยกจาก `NaraiPos`) เพื่อให้
AI NARAI ตอบคำถามเวลาสแกนเข้า-ออกงานได้

ค่า default ตรงกับเครื่องที่ร้านแล้ว (instance `localhost\SQLEXPRESS`, database `ZKBio9`)
**ปกติจึงไม่ต้องตั้ง env อะไรเพิ่ม** — ตั้งใน `db.env.ps1` เฉพาะเมื่อค่าต่างจากนี้:

```powershell
$env:ZK_DB_SERVER   = 'localhost\SQLEXPRESS'   # instance ที่ ZKBio ใช้
$env:ZK_DB_NAME     = 'ZKBio9'                 # ชื่อ DB ของ ZKBio Time
#$env:ZK_DB_USER     = 'administrator'         # ไม่ตั้ง = ใช้ DB_USER/DB_PASSWORD เดิม
#$env:ZK_DB_PASSWORD = '...'
```

ข้อควรรู้:

- **named instance (`localhost\SQLEXPRESS`) ต้องเปิด service "SQL Server Browser"**
  บนเครื่อง ไม่งั้น node หา instance ไม่เจอ (เปิดใน SQL Server Configuration Manager)
- การต่อ ZKBio เป็นแบบ lazy — ถ้ายังไม่ตั้งค่าหรือต่อไม่ได้ endpoint `/zk/*` จะคืน error
  แต่ API ยอดขายหลักทำงานปกติ
- เช็กว่าต่อได้: เปิด `http://localhost:14365/zk/ping`
- **หน้า "ดูสแกนหน้า" บน Dashboard ดึงผ่าน `/zk/transactions` ของเครื่องนี้**
  ถ้าหน้าเว็บขึ้น "ต่อ host API ... ไม่ได้" แปลว่าเครื่องนี้ปิด / `node server.js` ไม่ได้รัน /
  tunnel หลุด — ไม่ต้องไปเปิดพอร์ต SQL ออกอินเทอร์เน็ต (ไม่ปลอดภัย และไม่ใช่ทางที่โค้ดใช้)
- ถ้าชื่อตารางไม่ตรงกับ default (`iclock_transaction`, `personnel_employee`,
  `personnel_department`) ให้ดูชื่อจริงจาก `/zk/tables` แล้วตั้ง env
  `ZK_TRANS_TABLE` / `ZK_EMP_TABLE` / `ZK_DEPT_TABLE`

## QC/RD (เมนู · สูตร BOM · วัตถุดิบ) — ฐาน InventoryNarai

`server.js` ต่อฐานข้อมูลตัวที่สาม (`InventoryNarai` บน `localhost\SQLEXPRESS` — ฐานเดียวกับหน้านับสต๊อก)
เพื่อให้หน้า QC/RD บน Dashboard เลิกอ่าน/เขียน Google Sheets

ตารางและขั้นตอนย้ายข้อมูลอยู่ใน [`docs/qcrd-sql-migration.md`](../docs/qcrd-sql-migration.md)
ตรรกะทั้งหมดอยู่ใน `host-server/qcrd-db.js` (ตัวที่มาแทน `qcrd-apps-script.gs`)

```powershell
$env:QCRD_DB_SERVER   = 'localhost\SQLEXPRESS'   # ไม่ตั้ง = ใช้ DB_SERVER
$env:QCRD_DB_NAME     = 'InventoryNarai'
$env:QCRD_DB_USER     = '<user>'                 # ไม่ตั้ง = ใช้ DB_USER/DB_PASSWORD เดิม
$env:QCRD_DB_PASSWORD = '<รหัสผ่าน>'
$env:QCRD_WRITE_KEY   = '<สุ่มข้อความยาว ๆ>'      # ไม่ตั้ง = ปิดการเขียน (อ่านได้อย่างเดียว)
```

- **ไม่ใช้ endpoint พวกนี้ก็ได้** — Vercel ต่อ SQL Server ตัวนี้ตรงได้เลย (เครื่องเดียวกับที่
  ตารางงาน/หน้าสแกนหน้าต่ออยู่แล้ว) ตั้ง `QCRD_SOURCE=sql` + รหัสฐานข้อมูลบน Vercel พอ
  ดู "ทางที่ 1" ใน `docs/qcrd-sql-migration.md` — ส่วนนี้มีไว้สำหรับตอนที่ไม่อยากให้ Vercel ต่อ SQL ตรง
- ต่อฐานแบบ lazy เหมือน ZKBio — ยังไม่ได้ย้ายข้อมูลก็ไม่กระทบ endpoint ยอดขาย
- เช็กว่าพร้อมไหม: `http://localhost:14365/qcrd/ping`
- **`QCRD_WRITE_KEY` ต้องตั้งให้ตรงกับ env ชื่อเดียวกันบน Vercel** ไม่งั้นหน้าเว็บบันทึกไม่ได้
  (API ตัวนี้เปิดออกเน็ตและไม่มีระบบล็อกอิน กุญแจนี้คือด่านเดียวที่กันคนอื่นเขียนทับข้อมูล)

## แพลนสั่งของ · ปิดรอบสิ้นเดือน · ค่าใช้จ่ายอื่นๆ · พนักงาน — ฐาน InventoryNarai

รอบที่สองของการเลิกใช้ Google Sheets ใช้ฐานและ pool เดียวกับ `/qcrd/*` (ไม่ต้องตั้ง env ชุดใหม่)
ตารางและขั้นตอนย้ายข้อมูลอยู่ใน [`docs/sheets-sql-migration.md`](../docs/sheets-sql-migration.md)
ตรรกะอยู่ใน `lib/sheetsSql.mjs` (ใช้ร่วมกับฝั่ง Vercel) ส่วน `host-server/sheets-db.js` แค่เปิดเป็น endpoint

```powershell
$env:SHEETS_WRITE_KEY = '<สุ่มข้อความยาว ๆ>'   # ไม่ตั้ง = ใช้ QCRD_WRITE_KEY เดิม
```

- **ที่ร้านต้องใช้ endpoint พวกนี้** — ต่างจาก `/qcrd/*` ที่ยังมีทางเลือกให้ Vercel ต่อ SQL ตรง
  เพราะ probe แล้วพบว่า SQL Server ไม่ได้เปิดพอร์ตออกเน็ตเลยสักพอร์ต (ขาด port forward ที่ router)
  ดูรายละเอียดในข้อ 1 ของ `docs/sheets-sql-migration.md`
- เช็กว่าพร้อมไหม: `http://localhost:14365/sheets/ping` — คืนจำนวนแถวของทั้ง 5 ตาราง
  ถ้าขึ้น `Invalid object name` แปลว่ายังไม่ได้สร้างตาราง ให้รัน `scripts\migrate-sheets.ps1` ก่อน
- `/sheets/month-end-summary` · `/sheets/month-end` · `/sheets/month-end-months` อ่านตาราง `dbo.stock_month_end` ที่มีอยู่แล้วในฐาน
  (หน้า STOCK → "ดูข้อมูลปิดรอบเดือน" — ดูอย่างเดียว ไม่เกี่ยวกับการย้ายชีท ดู `docs/stock-month-end.md`)
- ฝั่ง Vercel ตั้ง `SHEETS_API_BASE=<URL ของ host API>` · `SHEETS_WRITE_KEY=<ค่าเดียวกัน>`
  (`SHEETS_SOURCE=sql` คุมแพลน/ปิดรอบ/ค่าใช้จ่าย ส่วน**พนักงานยึด SQL เสมอ ไม่ต้องตั้งอะไร**)

### หน้าเว็บขึ้น `host API ตอบไม่ใช่ JSON (HTTP 404)`

แปลว่า tunnel ถึงเครื่องนี้แล้ว แต่ `node server.js` ที่รันอยู่เป็น**เวอร์ชันเก่าที่ยังไม่มี `/sheets/*`**
(Express ตอบ `Cannot GET /sheets/employee` เป็น HTML) — โค้ดที่ node ถือไว้คือเวอร์ชันตอนที่มันเริ่มรัน
`git pull` เฉย ๆ ไม่ทำให้ endpoint ใหม่โผล่ **ต้องปิดตัวเก่าแล้วเปิดใหม่**

```powershell
cd <โฟลเดอร์รีโป>
git pull
cd host-server
npm install                       # เผื่อมี dependency ใหม่
powershell -ExecutionPolicy Bypass -File .\start-narai.ps1 -Restart
```

`-Restart` คือตัวที่ปิด node เก่าซึ่งถือ port 14365 อยู่ให้ (ถ้าไม่ใส่ สคริปต์จะเห็นว่าพอร์ตไม่ว่าง
แล้วข้ามขั้นตอนเปิด API ไปเลย — ตัวเก่าก็ยังรันอยู่เหมือนเดิม)

เช็กให้ชัวร์ก่อนกลับไปดูหน้าเว็บ: เปิด `http://localhost:14365/sheets/ping` ต้องได้ JSON
ที่มีจำนวนแถวของ 5 ตารางและ `writeEnabled: true`

## 🔍 ยอดขายหาย แต่ฐานมีข้อมูล — ไล่ด้วย `/pos/latest`

อาการที่หลอกที่สุดของหน้ายอดขาย: SSMS บอกว่ามีบิลถึงเมื่อคืน แต่หน้าเว็บขึ้นว่า
"ไม่พบข้อมูลของช่วงนี้" และดึงทั้งเดือนมาไม่ครบทุกวัน โดย `/cpaidbetweendate` คืน
`{"data":[]}` พร้อมสถานะ 200 — ไม่ใช่ error หน้าเว็บจึงไม่มีอะไรให้แสดงนอกจากแถบเตือน

`{"data":[]}` ตอบได้แค่ว่า "ฐานที่เส้นนี้อ่านอยู่ไม่มีบิลในช่วงนั้น" ซึ่งไม่ได้แปลว่า
ฐานที่เปิด SSMS ดูอยู่ไม่มี เปิด `/pos/latest` **สองทาง** แล้วเทียบกัน:

| เปิดจาก | URL |
|---|---|
| เครื่องออฟฟิศ (ตรงเข้า host-server) | `http://localhost:14365/pos/latest` |
| ทางที่ Vercel ใช้จริง (ผ่านโดเมน/tunnel) | `https://<โดเมนของแดชบอร์ด>/api/pos-latest` |

อ่านผลแบบนี้:

| ต่างกันตรงไหน | แปลว่า | แก้ที่ |
|---|---|---|
| `base` ไม่ใช่โดเมนที่คิดไว้ | env `STORE_API_BASE` บน Vercel ชี้ผิดที่ | Vercel → Settings → Environment Variables (ต้อง redeploy) |
| `host` (ชื่อเครื่อง) คนละตัว | โดเมน/tunnel ไม่ได้วิ่งมาที่เครื่องนี้ | ngrok/โดเมนที่ชี้ไปเครื่องเก่า |
| `serverName`/`dbName`/`totalBills` ไม่ตรงกับ SSMS | host-server ต่อคนละ instance หรือคนละฐาน (เช่น ฐานสำเนาเก่าชื่อเดียวกัน) | `DB_SERVER`/`DB_NAME` ใน `db.env.ps1` แล้วรีสตาร์ต |
| ตรงกันหมด แต่ `recentDays` หยุดที่วันหนึ่ง | ฐานนี้แหละถูกแล้ว แต่ไม่ได้รับบิลใหม่ตั้งแต่วันนั้น | ตัวส่งบิลจากเครื่อง POS สาขา → ฐานกลาง |
| ตรงกันหมด และ `recentDays` มีถึงเมื่อวาน | ฐานปกติ ปัญหาอยู่ที่ตัวกรองช่วงวันของคำขอ | ดู `PAID_DATE_COL` / ชนิดข้อมูลของคอลัมน์วันที่ |

> เพิ่งเพิ่มเส้นนี้ → ที่เครื่องออฟฟิศต้อง `git pull` **แล้วรีสตาร์ต** `node server.js`
> ไม่งั้นจะได้ 404 (ดูหัวข้อ "รีสตาร์ทหลัง git pull")

## endpoint ทั้งหมด

| Method | Path | คำอธิบาย |
|---|---|---|
| GET | `/ctranbetweendate?start=YYYY-MM-DD&end=YYYY-MM-DD` | รายการสินค้า (dbo.Ctrans) |
| GET | `/cpaidbetweendate?start=YYYY-MM-DD&end=YYYY-MM-DD` | รายบิล/การชำระ |
| GET | `/tables` | รายชื่อตาราง |
| GET | `/columns?table=ชื่อ` | คอลัมน์ของตาราง (default Ctrans) |
| GET | `/sample?table=ชื่อ` | ตัวอย่าง 1 แถว |
| GET | `/pos/latest?days=14` | ฐาน/เครื่องที่เส้นนี้ต่ออยู่จริง + บิลล่าสุด + จำนวนบิลต่อวัน |
| GET | `/ping` | health check |
| GET | `/zk/transactions?start=…&end=…&emp=…` | log สแกนนิ้ว (ZKBio: iclock_transaction) |
| GET | `/zk/employees` | พนักงานในเครื่องสแกน + แผนก |
| GET | `/zk/ping` | เช็กการเชื่อมต่อฐาน ZKBio |
| GET | `/zk/tables` `/zk/columns?table=…` `/zk/sample?table=…` | debug schema ฝั่ง ZKBio |
| GET | `/qcrd/menu` `/qcrd/bom` `/qcrd/item` `/qcrd/menugroup` | ข้อมูล QC/RD จากฐาน InventoryNarai |
| POST | `/qcrd/save` | เพิ่ม/แก้/ลบ ของ QC/RD (ต้องมี header `x-api-key`) |
| GET | `/qcrd/ping` | เช็กการเชื่อมต่อฐาน QC/RD + เขียนได้ไหม |
| GET | `/qcrd/menu-source-schema` | ตาราง/คอลัมน์ที่จับคู่ได้ของ Aoringo · HumlaiPOS · NaraiPos |
| GET | `/qcrd/menu-source?src=aoringo&q=…` | ทะเบียนเมนูของฐานนั้น (ดู `docs/qcrd-menu-source.md`) |
| GET | `/humlai/ping` | ฐาน HumLaiPOS ต่อได้ไหม · สาขาที่ผูกกับ `hr_branch` แล้ว · ผูกเมนูไปกี่ตัว |
| GET | `/humlai/cpaidbetweendate?start=…&end=…` `/humlai/ctranbetweendate?…` | บิล/รายการของสาขาที่ใช้ HumLaiPOS (เช่น UHC) หน้าตาเดียวกับ Cpaid/Ctrans (ดู `docs/humlai-sales.md`) |
| GET | `/humlai/menu-map` | เมนู HumLai + ผูกกับเมนูเดิมตัวไหนอยู่ |
| GET | `/qcrd/item-source-schema` | ต้นทางวัตถุดิบ (สูตรเมนู · แพลนสั่งของ · ปิดรอบ) เหลือให้เพิ่มกี่ตัว |
| GET | `/qcrd/item-source?src=bom&q=…` | วัตถุดิบที่มีในข้อมูลจริงแต่ยังไม่มีในทะเบียน (ดู `docs/qcrd-item-source.md`) |
| GET | `/sheets/plan` | แพลนสั่งของทุกสาขา (dbo.stock_plan) |
| GET | `/sheets/closing?branch=crm` | ยอดยกมาล่าสุดของสาขานั้น (dbo.stock_closing) |
| GET | `/sheets/expense-ref` `/sheets/expense` | รหัสค่าใช้จ่าย · ค่าใช้จ่ายที่บันทึกแล้ว |
| GET | `/sheets/employee` | รายชื่อพนักงาน (dbo.hr_employee) |
| POST | `/sheets/save` | บันทึกค่าใช้จ่าย/แก้ข้อมูลพนักงาน (ต้องมี header `x-api-key`) |
| GET | `/sheets/ping` | เช็กว่าตาราง 5 ตารางพร้อมไหม + เขียนได้ไหม |

ทุก endpoint คืน `{ data: [...] }` (ยกเว้น debug) โดยชื่อคอลัมน์แปลงเป็นตัวพิมพ์เล็กตัวแรก
ให้ตรงกับที่ frontend ใช้
