// ════════════════════════════════════════════════════════════
//  ยอดขายสาขาที่ใช้ HumLaiPOS (ข้าวมันไก่หำไหล เช่น UHC) — ฐาน HumLaiPOS บน SQL Server เครื่องเดียวกัน
//
//  ส่งข้อมูลหน้าตาเดียวกับ /cpaidbetweendate และ /ctranbetweendate ของ NaraiPos
//  (outletID = hr_branch.outlet_id ของสาขานั้น) แดชบอร์ดจึงรวมยอดและแยกสาขาได้ตามปกติ
//  ตรรกะทั้งหมดอยู่ที่ lib/humlaiSql.mjs · นิยามยอดขาย/การผูกเมนู ดู docs/humlai-sales.md
//
//  endpoint (อ่านอย่างเดียว ไม่ต้องมีกุญแจ — ไม่เขียนอะไรลงฐานเลย)
//    GET /humlai/ping                                      ต่อได้ไหม · สาขาที่ผูกแล้ว · มีตารางจับคู่เมนูหรือยัง
//    GET /humlai/cpaidbetweendate?start=…&end=…[&outlet=]  บิล (แบบ Cpaid)
//    GET /humlai/ctranbetweendate?start=…&end=…[&outlet=]  รายการในบิล (แบบ Ctrans)
//    GET /humlai/menu-map                                  เมนู HumLai + ผูกกับเมนูเดิมตัวไหนอยู่
//    GET /humlai/prepwastebetweendate?start=…&end=…[&outlet=]  บันทึกการเตรียม/การทิ้งจากหลังบ้าน (แบบ Ctrans)
//    GET /humlai/slipsbetweendate?start=…&end=…[&outlet=]   สลิปโอนเงินที่ลูกค้าแนบ (ต้องมี header x-api-key)
//    GET /humlai/slip-bill?id=…                             บิลของสลิปหนึ่งใบ (ต้องมี x-api-key)
//    GET /humlai/slip-image?id=…                            รูปสลิป (ต้องมี x-api-key)
//  สลิปมีชื่อผู้โอน/รูปสลิป → ต้องมีกุญแจ AUTH_API_KEY (ไม่ตั้ง = ใช้ QCRD_WRITE_KEY) ชุดเดียวกับ /auth/*
//
//  ตั้งค่าเชื่อมต่อ (ไม่ตั้ง = ใช้ค่าเดียวกับ QC/RD แต่เปลี่ยนฐานเป็น HumLaiPOS):
//    HUMLAI_DB_SERVER · HUMLAI_DB_NAME (ค่าเริ่มต้น HumLaiPOS) · HUMLAI_DB_USER/PASSWORD
//    HUMLAI_VAT_RATE (ค่าเริ่มต้น 7 — ราคาขายรวม VAT แล้ว)
//  login ต้องอ่านได้ทั้ง HumLaiPOS และ InventoryNarai (hr_branch, humlai_menu_map, qcrd_menu)
// ════════════════════════════════════════════════════════════
const sql = require('mssql');

const RAW_SERVER = process.env.HUMLAI_DB_SERVER || process.env.QCRD_DB_SERVER ||
  process.env.DB_SERVER || 'localhost\\SQLEXPRESS';
const [hHost, hInstance] = RAW_SERVER.split('\\');
const humlaiConfig = {
  server: hHost,
  database: process.env.HUMLAI_DB_NAME || 'HumLaiPOS',
  user: process.env.HUMLAI_DB_USER || process.env.QCRD_DB_USER || process.env.DB_USER || 'SA',
  password: process.env.HUMLAI_DB_PASSWORD || process.env.QCRD_DB_PASSWORD || process.env.DB_PASSWORD || '',
  requestTimeout: 30000,
  options: {
    encrypt: false,
    trustServerCertificate: true,
    enableArithAbort: true,
    useUTC: true,
    ...(hInstance ? { instanceName: hInstance } : {}),
  },
  pool: { max: 4, min: 0, idleTimeoutMillis: 30000 },
};
if (!hInstance) humlaiConfig.port = Number(process.env.HUMLAI_DB_PORT || process.env.QCRD_DB_PORT || process.env.DB_PORT) || 1433;

// ต่อแบบ lazy — ฐาน HumLaiPOS ล่มหรือไม่มีสิทธิ์ ก็ไม่กระทบ endpoint อื่นของ host-server
let poolPromise = null;
function getPool() {
  if (!poolPromise) {
    poolPromise = new sql.ConnectionPool(humlaiConfig).connect()
      .then(pool => { console.log(`✅ ต่อ HumLaiPOS DB สำเร็จ (${RAW_SERVER}/${humlaiConfig.database})`); return pool; })
      .catch(err => {
        poolPromise = null;
        console.error('❌ ต่อ HumLaiPOS DB ไม่ได้:', err.message);
        throw new Error(`ต่อฐานข้อมูล HumLaiPOS (${RAW_SERVER}/${humlaiConfig.database}) ไม่ได้: ${err.message}`);
      });
  }
  return poolPromise;
}

async function q(text, params = {}) {
  const req = (await getPool()).request();
  for (const [k, v] of Object.entries(params)) req.input(k, v === undefined ? null : v);
  const r = await req.query(text);
  return r.recordset || [];
}

let corePromise = null;
function getCore() {
  if (!corePromise) {
    corePromise = import('../lib/humlaiSql.mjs')
      .then(m => m.createHumlai({ q }))
      .catch(err => { corePromise = null; throw err; });
  }
  return corePromise;
}

// ยอดนับสต๊อกของสาขา HumLai (lib/humlaiStockSql.mjs) — ใช้ตรวจตอนหน้าสต๊อกไม่ขึ้นยอดของ UHC
let stockPromise = null;
function getStock() {
  if (!stockPromise) {
    stockPromise = import('../lib/humlaiStockSql.mjs')
      .then(m => m.createHumlaiStock({ hq: q }))
      .catch(err => { stockPromise = null; throw err; });
  }
  return stockPromise;
}

const str = v => (v === null || v === undefined ? '' : String(v).trim());

function mountHumlai(app) {
  // GET /humlai/stock-ping — อ่านยอดนับของสาขา HumLai ได้ไหม (ไม่มีตัวเลขสต๊อก จึงไม่ต้องมีกุญแจ เหมือน /humlai/ping)
  app.get('/humlai/stock-ping', (req, res) => {
    getStock().then(s => s.ping())
      .then(data => res.json({ status: 'success', ...data }))
      .catch(err => res.status(500).json({ status: 'error', message: err.message }));
  });

  const range = req => ({ start: str(req.query.start), end: str(req.query.end), outlet: str(req.query.outlet) });

  // สองเส้นยอดขายตอบ { data: [...] } / { error } แบบเดียวกับ /cpaidbetweendate ของ NaraiPos
  const sendPos = (res, promise, label) =>
    promise
      .then(data => res.json({ data }))
      .catch(err => {
        console.error(`humlai ${label} error:`, err.message);
        res.status(/start และ end/.test(err.message) ? 400 : 500).json({ error: err.message });
      });

  const send = (res, promise, label) =>
    promise
      .then(data => res.json({ status: 'success', data }))
      .catch(err => {
        console.error(`humlai ${label} error:`, err.message);
        res.status(500).json({ status: 'error', message: err.message });
      });

  app.get('/humlai/ping', (req, res) => send(res, getCore().then(c => c.ping()), 'ping'));

  app.get('/humlai/cpaidbetweendate', (req, res) =>
    sendPos(res, getCore().then(c => c.readBills(range(req))), 'cpaid'));

  app.get('/humlai/ctranbetweendate', (req, res) =>
    sendPos(res, getCore().then(c => c.readItems(range(req))), 'ctran'));

  // บิลที่ยกเลิกแล้ว (BillVoids) + รายการของบิลนั้น — แยกเส้นจากยอดขาย เพื่อไม่ให้ไปปนยอดของหน้าอื่น
  // หน้า ACC › รายงานยอดการขาย / รายละเอียดรายการ ต่อท้ายตารางแบบขีดฆ่า ไม่นับยอด
  // คืน { data: [...บิล, ...รายการ] } แยกด้วย rowType 'bill' / 'item'
  app.get('/humlai/voidbetweendate', (req, res) =>
    sendPos(res, getCore().then(async c => {
      const r = range(req);
      const [bills, items] = await Promise.all([c.readBills(r, { voided: true }), c.readItems(r, { voided: true })]);
      return bills.map(b => ({ ...b, rowType: 'bill' })).concat(items.map(i => ({ ...i, rowType: 'item' })));
    }), 'void'));

  // บันทึกการเตรียม/การทิ้งจากหลังบ้าน HumLai (ไม่ใช่บิล) — หน้า ACC › รายละเอียดรายการ ต่อท้ายตาราง
  app.get('/humlai/prepwastebetweendate', (req, res) =>
    sendPos(res, getCore().then(c => c.readPrepWaste(range(req))), 'prepwaste'));

  app.get('/humlai/menu-map', (req, res) => send(res, getCore().then(c => c.readMenuMap()), 'menu-map'));

  // ── สลิปโอนเงิน (ACC › ตรวจรายการโอนเงิน) — ข้อมูลส่วนบุคคล ต้องมีกุญแจ ไม่ตั้งกุญแจ = ปิด ──
  const SLIP_KEY = process.env.AUTH_API_KEY || process.env.QCRD_WRITE_KEY || '';
  const requireKey = (req, res) => {
    if (!SLIP_KEY) {
      res.status(503).json({ status: 'error', message: 'ยังไม่ได้ตั้ง env AUTH_API_KEY (หรือ QCRD_WRITE_KEY) บนเครื่องโฮสต์ — ข้อมูลสลิปถูกปิดไว้' });
      return false;
    }
    if (str(req.get('x-api-key')) !== SLIP_KEY) {
      res.status(401).json({ status: 'error', message: 'x-api-key ไม่ถูกต้อง' });
      return false;
    }
    return true;
  };
  const slipErr = (res, label) => (err) => {
    console.error(`humlai ${label} error:`, err.message);
    res.status(err.badRequest || /start และ end|ไม่เกิน/.test(err.message) ? 400 : err.notFound ? 404 : 500).json({ status: 'error', message: err.message });
  };

  app.get('/humlai/slipsbetweendate', (req, res) => {
    if (!requireKey(req, res)) return;
    getCore().then(c => c.readSlips(range(req)))
      .then(data => res.json({ status: 'success', ...data }))
      .catch(slipErr(res, 'slips'));
  });

  app.get('/humlai/slip-bill', (req, res) => {
    if (!requireKey(req, res)) return;
    getCore().then(c => c.readSlipBill(str(req.query.id)))
      .then(data => res.json({ status: 'success', ...data }))
      .catch(slipErr(res, 'slip-bill'));
  });

  app.get('/humlai/slip-image', (req, res) => {
    if (!requireKey(req, res)) return;
    getCore().then(c => c.readSlipImage(str(req.query.id)))
      .then(img => { res.set('Content-Type', img.type); res.set('Cache-Control', 'no-store'); res.send(Buffer.from(img.bytes)); })
      .catch(slipErr(res, 'slip-image'));
  });
}

// หน้าสต๊อก/ต้นทุนใบเบิก (host-server/sheets-db.js) ใช้คอนเนกชันนี้อ่านยอดนับของสาขา HumLai
// login ของ InventoryNarai อาจไม่มีสิทธิ์ในฐาน HumLaiPOS ส่วนตัวนี้อ่านได้ทั้งสองฐานอยู่แล้ว (หน้ายอดขาย UHC ใช้)
module.exports = { mountHumlai, humlaiQuery: q };
