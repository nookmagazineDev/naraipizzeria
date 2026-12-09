# ยอดขายสาขาที่ใช้ HumLaiPOS (ข้าวมันไก่หำไหล — UHC)

สาขา UHC ไม่ได้ขายผ่าน NaraiPos แต่ใช้ HumLaiPOS (ฐาน `HumLaiPOS` บน SQL Server เครื่องเดียวกัน)
host-server อ่านฐานนั้นแบบอ่านอย่างเดียว แล้วส่งข้อมูลหน้าตาเดียวกับ `dbo.Cpaid` / `dbo.Ctrans`
แดชบอร์ดจึงรวมยอดและแยกตามสาขาได้ด้วยกลไกเดิม (`outletID` → `hr_branch`)

| ไฟล์ | หน้าที่ |
|---|---|
| `lib/humlaiSql.mjs` | ตรรกะทั้งหมด (นิยามยอดขาย · ผูกสาขา · ผูกเมนู) |
| `host-server/humlai-db.js` | ต่อฐาน + เส้น `/humlai/*` |
| `docs/schema-humlai-menu-map.sql` | ตารางจับคู่เมนู + ผูกอัตโนมัติตัวที่ชื่อตรงกัน |

## แดชบอร์ด

`/api/sales` และ `/api/detail` ยิง `/humlai/*` คู่ขนานกับ NaraiPos แล้วต่อแถวท้ายกัน (`lib/humlaiMerge.js`)
ทุกหน้าที่ใช้สองเส้นนี้จึงเห็นยอด UHC เป็นอีกสาขาหนึ่ง (outlet 601) และกรองตามสาขาได้ตามปกติ

* ดึง HumLai ไม่ได้ (host-server รุ่นเก่า · ฐานล่ม · เกิน 20 วิ) → ยอด NaraiPos ยังขึ้นครบ
  เหตุผลอยู่ในช่อง `humlai` ของคำตอบ เช่น `{"ok":false,"error":"host-server ยังไม่มีเส้น /humlai …"}`
* ปิดการรวมได้ด้วย env `HUMLAI_SALES=0` ของ NaraiOfficeWeb
* เส้นที่ยิง host ตรงรายสาขา (`usage-bom`, `scrap-report`, `usagebytable`, `prep-waste-report`, `ai-chat`)
  ยังไม่รวม UHC

## ขึ้นใช้งานจริง

หลัง merge รันที่เครื่องออฟฟิศตามลำดับ (คลิกขวา → Run as administrator):
1. `update-api.bat` — host-server ได้เส้น `/humlai/*`
2. `update-office.bat` — หน้าเว็บเริ่มรวมยอด UHC

## ACC › ตรวจรายการโอนเงิน (สลิปที่ลูกค้าแนบ)

สลิปที่ลูกค้าแนบผ่านหน้าสั่งอาหารของ HumLai ถูกตรวจกับธนาคารแล้วเก็บไว้ที่ `HumLaiPOS.dbo.SlipChecks`
เมนูนี้อ่านตารางนั้นมาแสดง พร้อมเลขอ้างอิงธนาคาร ผลตรวจ สลิปซ้ำ บิลที่จ่าย และรูปสลิป · ส่งออก Excel ได้

| ชั้น | ที่ |
|---|---|
| ตรรกะ | `lib/humlaiSql.mjs` → `readSlips` · `readSlipBill` · `readSlipImage` |
| host-server | `GET /humlai/slipsbetweendate` · `/humlai/slip-bill?id=` · `/humlai/slip-image?id=` |
| หน้าเว็บ | `/api/humlai-slips` → `components/TransferCheck.jsx` |

* ชื่อผู้โอนกับรูปสลิปเป็นข้อมูลส่วนบุคคล → host-server ขอ header `x-api-key` (กุญแจเดียวกับ `/auth/*`:
  `AUTH_API_KEY` ไม่ตั้ง = `QCRD_WRITE_KEY`) และ `/api/humlai-slips` ให้เฉพาะคนที่มีสิทธิ์เมนู `transferCheck`
* เลือกช่วงได้ไม่เกิน 93 วัน · ไม่เกิน 20,000 ใบต่อครั้ง · ใช้วันที่ที่ลูกค้าแนบตามเวลาไทย
* ขึ้นใช้งาน: `update-api.bat` ที่เครื่องออฟฟิศ (host-server ได้เส้นใหม่) แล้วให้สิทธิ์เมนูในหน้าจัดการผู้ใช้

## ตั้งค่าครั้งแรก (รันด้วย sa ที่เครื่องออฟฟิศ)

1. ลงทะเบียนสาขา — `outlet_id` 601 · `pos_db_key = 'humlai:UHC'` · `opened_at = 2026-12-01`
   (เพิ่มจากหน้าสาขาของเว็บ หรือรัน `MERGE` ที่ให้ไว้ในแชต)
2. รัน `docs/schema-humlai-menu-map.sql` — สร้าง `humlai_menu_map` และผูก 29 เมนูที่ชื่อตรงกับ HM เดิมพอดี
3. ให้ login ของ host-server อ่าน `HumLaiPOS` ได้ (คำสั่งท้ายไฟล์ข้างบน) แล้วรีสตาร์ต host-server
4. เปิด `http://localhost:14365/humlai/ping` → ต้องเห็นสาขา UHC outlet 601 และ `menuMapTable: true`

## นิยามยอดขาย

| เรื่อง | ใช้อะไร | เหตุผล |
|---|---|---|
| บิล | แถวใน `PaymentSummary` ที่ไม่อยู่ใน `BillVoids` | `Orders.Status` (Pending/Completed) เป็นสถานะครัว ไม่ใช่การจ่ายเงิน · ยกเลิกบิลแล้วแถวจ่ายเงินยังอยู่ |
| วันที่ | เวลาชำระ `PaymentSummary.timestamp` (เวลาไทย) | |
| รายการ | `Orders.Price` (= ราคา × จำนวน) ไม่เอาบรรทัด `↳` และ `cancelled` | `TotalAmount` คือยอดทั้งบิลซ้ำทุกบรรทัด ห้ามบวก · `↳` คือตัวเลือก/หมายเหตุ ราคา 0 |
| ส่วนลด | `grandTotal − ผลรวมรายการ` → รายการติดลบ `HL:DISCOUNT` | แบบเดียวกับ NaraiPos · มีบิลที่ให้ของฟรีโดยไม่บันทึกส่วนลด · ผลรวมรายการ = ยอดบิลเสมอ |
| VAT | ราคารวม VAT 7% แล้ว → `grossPrice` = ก่อน VAT · `tax` = VAT | ใบกำกับของ HumLai ถอด 7% จากยอดรวม · เปลี่ยนได้ด้วย `HUMLAI_VAT_RATE` |
| แก้บิล | ไม่ต้องทำอะไร | HumLai เขียนทับ `Orders`/`PaymentSummary` ตรง ๆ และเราอ่านสดทุกครั้ง |
| ช่องทางจ่าย | เงินสด → `cash` · เงินโอน/QR → `qr` · บัตร → `credit` · Voucher → `voucher` · แยกจ่ายอ่านจาก `splitDetail` | |

## สาขา

* ผูกด้วย `hr_branch.pos_db_key = 'humlai:<BranchId ของ HumLai>'` → ใช้ `outlet_id` ของแถวนั้น
* `Settings.branch_aliases` ของ HumLai (`{"admin":"UHC"}`) ถูกนับให้สาขาปลายทางด้วย
* บิลก่อน `hr_branch.opened_at` ไม่นับ — ตัดบิล `admin` ช่วง ส.ค.–พ.ย. ที่เป็นช่วงทดลองระบบ
  (อยากนับย้อนหลัง แค่เลื่อน `opened_at` ให้เก่าลง)
* สาขาที่ไม่ได้ลงทะเบียน (เช่น `TEST`) ไม่ถูกนับ · `/humlai/ping` บอกไว้ในช่อง `unregistered`
* เพิ่มสาขา HumLai สาขาใหม่ = เพิ่มแถวใน `hr_branch` อย่างเดียว ไม่ต้องแก้โค้ด

## เมนู — ใช้เมนูเดิม ไม่สร้างใหม่

`Orders` เก็บแค่ชื่อ → หา `Menu.id` จากชื่อ → `humlai_menu_map` → `menu_code` เดิมใน `qcrd_menu`

* ผูกแล้ว: `itemCode` = รหัส HM เดิม → ต้นทุน/สูตรของ QC/RD ใช้ได้
* ยังไม่ผูก: `itemCode` = `HL:<id>` → ยอดยังนับเข้าสาขาครบ แค่ไม่มีต้นทุน
* ยังไม่มี HM ให้ผูก (ณ 3 ธ.ค. 2026 ประมาณ 62% ของยอด UHC): SET อิ่มคุ้ม A/B · ชุดข้าวมันไก่สิงคโปร์ ·
  ข้าวมันไก่สองใจ · สามเซียน · โปรเปิดร้าน · เส้นหมี่น้ำลูกชิ้นไก่ (ทานที่ร้าน) · ชามะลิ(แก้ว) · น้ำแข็ง ·
  น้ำจิ้มน้ำมันขิงต้นหอม
* ต้องเลือกเอง: "ข้าวมันไก่หำไหล" (HL00014) ↔ "ชุดข้าวมันไก่หำไหล" มีสองตัว `HM000001` / `HM000009`

ดูสถานะการผูกทั้งหมด: `GET /humlai/menu-map`

## ผลทดสอบกับข้อมูลจริง (3 ธ.ค. 2026)

UHC 1–2 ธ.ค.: 37 บิล ฿6,876 (1 ธ.ค. ฿1,183 · 2 ธ.ค. ฿5,693) · ผลรวมรายการตรงยอดบิลทุกบิล ·
บิลยกเลิก UHC-#070 (฿60) ไม่ถูกนับ
