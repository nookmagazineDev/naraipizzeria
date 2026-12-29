// ใบสั่งซื้อ (PO) · บริษัทผู้ขาย · ราคาซื้อของแต่ละรหัส — หน้า จัดซื้อ › ใบสั่งซื้อ (PO)
//
// ตาราง (ฐาน InventoryNarai · ระบบสร้างให้ตอนบันทึกครั้งแรก · สคริปต์สำหรับ sa: docs/schema-purchase.sql)
//   dbo.po_vendor       บริษัทผู้ขาย
//   dbo.po_item_source  รหัสวัตถุดิบไหนซื้อจากบริษัทไหน หน่วยซื้อ/ราคาเท่าไร (item_key = ทะเบียน dbo.stock_item)
//   dbo.po_order        หัวใบ — เก็บสำเนาข้อมูลบริษัท ณ วันที่ออกใบ แก้บริษัททีหลังใบเก่าไม่เปลี่ยนตาม
//   dbo.po_order_line   รายการในใบ — qty = ยอดที่ออฟฟิศสั่ง · store_qty = ยอดที่สโตร์แก้
//   dbo.po_receipt · po_receipt_line  ใบรับของ — ดู lib/receiptSql.mjs
//   dbo.po_place  สถานที่จัดส่ง — ดู lib/placeSql.mjs
//   dbo.po_stock_count  ยอดนับสต๊อกคลังกลาง — ดู lib/warehouseSql.mjs
//   dbo.po_log          ใครทำอะไรเมื่อไร (ใบ / บริษัท / ราคา) ลบไม่ได้จากหน้าเว็บ
//   dbo.po_setting      ชื่อ-ที่อยู่ของเราที่ขึ้นหัวใบ
//
// ไฟล์นี้ไม่รู้จักวิธีต่อฐาน รับตัวยิงคำสั่งเข้ามา ใช้ร่วมกันทั้งเว็บ (ต่อตรง) และ host-server
//   q(text, params, tx) → rows · withTx(fn) → รัน fn(tx) ใน transaction เดียว
//
// ⚠️ ไฟล์นี้ไม่เช็กสิทธิ์ผู้ใช้ — เช็กที่ pages/api/purchase.js
//
// คอลัมน์ที่ตกค้างจากตอนที่ยังมีขั้นอนุมัติ (ไม่แก้โครงตาราง เพราะฐานที่ใช้งานอยู่อาจมีแล้ว)
//   status 'wait' = อ่านเป็นร่าง · approved_by/approved_at = คนและเวลาที่เปิดใบ · ask_qty = อ่านเป็นยอดที่สโตร์แก้ ไม่เขียนเพิ่มแล้ว
import {
  DEFAULT_PLACES, ORDERED, OPEN, VAT_TYPES, toNum, round2, itemKey, lineAmount, calcPo, needQty, placeLine, poStatusText, sourcesSig, stockByName,
} from './purchaseCalc.mjs';
import { PLACE_COLUMNS, PLACE_DDL, createPlaces } from './placeSql.mjs';
import { RECEIPT_DDL, createReceipts } from './receiptSql.mjs';
import { STOCK_DDL, createWarehouse } from './warehouseSql.mjs';

const MAX_LINES = 100;        // ต่อใบ — 13 พารามิเตอร์ต่อบรรทัด ต้องไม่ชนเพดาน 2,100 ของ SQL Server
const MAX_ORDERS = 1500;      // ต่อการโหลดรายการหนึ่งครั้ง

const str = (v) => (v === null || v === undefined ? '' : String(v).trim());
const bad = (message) => Object.assign(new Error(message), { badRequest: true });
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))
  && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const cut = (v, n) => str(v).slice(0, n);
const numOrNull = (v) => (v === null || v === undefined ? null : Number(v));
const money = (n) => toNum(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qtyText = (n) => toNum(n).toLocaleString('en-US', { maximumFractionDigits: 3 });

/** จำนวนที่ต้องไม่ติดลบและไม่ใหญ่เกินช่องในฐาน */
function amount(v, label, max = 1e10) {
  const n = toNum(v);
  if (n < 0 || n > max) throw bad(`${label}ไม่ถูกต้อง`);
  return Math.round(n * 1e4) / 1e4;
}

const DDL = [
  ['po_vendor', `CREATE TABLE dbo.po_vendor (
    vendor_id   INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_po_vendor PRIMARY KEY,
    code        VARCHAR(10)   NOT NULL CONSTRAINT UQ_po_vendor_code UNIQUE,
    name        NVARCHAR(200) NOT NULL,
    tax_id      VARCHAR(20)   NULL,
    branch      NVARCHAR(100) NULL,
    address     NVARCHAR(500) NULL,
    contact     NVARCHAR(100) NULL,
    phone       NVARCHAR(100) NULL,
    email       NVARCHAR(200) NULL,
    credit_days INT           NOT NULL DEFAULT (0),
    lead_days   INT           NOT NULL DEFAULT (0),
    vat         VARCHAR(4)    NOT NULL DEFAULT ('ex'),
    bank        NVARCHAR(300) NULL,
    note        NVARCHAR(500) NULL,
    active      BIT           NOT NULL DEFAULT (1),
    ver         INT           NOT NULL DEFAULT (1)
  )`],
  ['po_item_source', `CREATE TABLE dbo.po_item_source (
    item_key   NVARCHAR(50)  NOT NULL,
    vendor_id  INT           NOT NULL,
    item_code  NVARCHAR(50)  NOT NULL,
    unit       NVARCHAR(50)  NOT NULL,
    conv       DECIMAL(18,4) NOT NULL DEFAULT (1),
    price      DECIMAL(18,4) NOT NULL DEFAULT (0),
    moq        DECIMAL(18,4) NOT NULL DEFAULT (1),
    vcode      NVARCHAR(50)  NULL,
    is_main    BIT           NOT NULL DEFAULT (0),
    updated_at DATETIME2(0)  NOT NULL DEFAULT (SYSDATETIME()),
    CONSTRAINT PK_po_item_source PRIMARY KEY (item_key, vendor_id)
  )`],
  ['po_order', `CREATE TABLE dbo.po_order (
    po_id          INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_po_order PRIMARY KEY,
    po_no          VARCHAR(20)   NOT NULL CONSTRAINT UQ_po_order_no UNIQUE,
    req_id         VARCHAR(40)   NOT NULL CONSTRAINT UQ_po_order_req UNIQUE,
    rev            INT           NOT NULL DEFAULT (0),
    po_date        DATE          NOT NULL,
    due_date       DATE          NOT NULL,
    vendor_id      INT           NOT NULL,
    vendor_name    NVARCHAR(200) NOT NULL,
    vendor_tax_id  VARCHAR(20)   NULL,
    vendor_branch  NVARCHAR(100) NULL,
    vendor_address NVARCHAR(500) NULL,
    vendor_contact NVARCHAR(100) NULL,
    vendor_phone   NVARCHAR(100) NULL,
    ship_to        NVARCHAR(100) NOT NULL,
    credit_days    INT           NOT NULL DEFAULT (0),
    vat            VARCHAR(4)    NOT NULL DEFAULT ('ex'),
    disc           DECIMAL(18,4) NOT NULL DEFAULT (0),
    note           NVARCHAR(500) NULL,
    status         VARCHAR(12)   NOT NULL DEFAULT ('draft'),
    closed         BIT           NOT NULL DEFAULT (0),
    sub_total      DECIMAL(18,2) NOT NULL DEFAULT (0),
    vat_amount     DECIMAL(18,2) NOT NULL DEFAULT (0),
    net_total      DECIMAL(18,2) NOT NULL DEFAULT (0),
    ver            INT           NOT NULL DEFAULT (1),
    created_by     NVARCHAR(100) NULL,
    approved_by    NVARCHAR(100) NULL,
    approved_at    DATETIME2(0)  NULL,
    INDEX IX_po_order_date (po_date),
    INDEX IX_po_order_vendor (vendor_id, po_date)
  )`],
  ['po_order_line', `CREATE TABLE dbo.po_order_line (
    po_id      INT           NOT NULL,
    seq        INT           NOT NULL,
    item_key   NVARCHAR(50)  NOT NULL,
    item_code  NVARCHAR(50)  NOT NULL,
    item_name  NVARCHAR(300) NOT NULL,
    stock_unit NVARCHAR(50)  NULL,
    unit       NVARCHAR(50)  NOT NULL,
    conv       DECIMAL(18,4) NOT NULL DEFAULT (1),
    vcode      NVARCHAR(50)  NULL,
    qty        DECIMAL(18,4) NOT NULL DEFAULT (0),
    price      DECIMAL(18,4) NOT NULL DEFAULT (0),
    disc       DECIMAL(18,4) NOT NULL DEFAULT (0),
    store_qty  DECIMAL(18,4) NULL,
    ask_qty    DECIMAL(18,4) NULL,
    CONSTRAINT PK_po_order_line PRIMARY KEY (po_id, seq),
    INDEX IX_po_order_line_item (item_key)
  )`],
  ['po_log', `CREATE TABLE dbo.po_log (
    log_id BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_po_log PRIMARY KEY,
    kind   VARCHAR(10)    NOT NULL,
    ref    NVARCHAR(50)   NOT NULL,
    at     DATETIME2(0)   NOT NULL DEFAULT (SYSDATETIME()),
    by_who NVARCHAR(100)  NULL,
    act    NVARCHAR(100)  NOT NULL,
    detail NVARCHAR(MAX)  NULL,
    INDEX IX_po_log_ref (kind, ref)
  )`],
  ['po_setting', `CREATE TABLE dbo.po_setting (
    k VARCHAR(30)   NOT NULL CONSTRAINT PK_po_setting PRIMARY KEY,
    v NVARCHAR(500) NULL
  )`],
  ...RECEIPT_DDL,
  ...STOCK_DDL,
  ...PLACE_DDL,
];
/** สคริปต์สร้างตารางทั้งชุด — ต้องตรงกับ docs/schema-purchase.sql */
export const PURCHASE_DDL = DDL.flatMap(([name, sql]) => [
  ...(name === 'po_place' ? PLACE_COLUMNS : []), `IF OBJECT_ID(N'dbo.${name}', N'U') IS NULL\n${sql}`,
]);

export const SETTING_FIELDS = ['name', 'address', 'taxId', 'phone', 'terms'];
// ตามหัวใบสั่งซื้อเดิมของโปรแกรมบัญชี — ช่องที่บันทึกไว้ในฐานใช้แทนค่าพวกนี้
const DEFAULT_SETTING = {
  name: 'บริษัท นารายณ์ พิซเซอเรีย จำกัด', address: '100 ชั้น 11 อาคาร เจ.เพรส ทาวเวอร์1 ถนนนางลิ้นจี่ แขวงช่องนนทรี เขตยานนาวา กรุงเทพมหานคร 10120',
  taxId: '0105530001547', phone: '02-457-7176-78', terms: '',
};

/** [ช่องในข้อมูล, คอลัมน์, ชื่อที่ขึ้นในประวัติ, ความยาว] */
const VENDOR_FIELDS = [
  ['name', 'name', 'ชื่อบริษัท', 200], ['taxId', 'tax_id', 'เลขผู้เสียภาษี', 20], ['branch', 'branch', 'สำนักงานใหญ่/สาขา', 100],
  ['address', 'address', 'ที่อยู่', 500], ['contact', 'contact', 'ผู้ติดต่อ', 100], ['phone', 'phone', 'เบอร์โทร', 100],
  ['email', 'email', 'อีเมล', 200], ['creditDays', 'credit_days', 'เครดิต (วัน)', 0], ['leadDays', 'lead_days', 'ใช้เวลาส่ง (วัน)', 0],
  ['vat', 'vat', 'ภาษี', 4], ['bank', 'bank', 'บัญชีรับเงิน', 300], ['note', 'note', 'หมายเหตุ', 500],
];

const vendorOut = (r) => ({
  id: r.vendor_id, code: str(r.code), name: str(r.name), taxId: str(r.tax_id), branch: str(r.branch), address: str(r.address),
  contact: str(r.contact), phone: str(r.phone), email: str(r.email), creditDays: r.credit_days, leadDays: r.lead_days,
  vat: str(r.vat), bank: str(r.bank), note: str(r.note), active: Boolean(r.active), ver: r.ver,
});
const sourceOut = (r) => ({
  key: str(r.item_key), code: str(r.item_code), vendorId: r.vendor_id, unit: str(r.unit), conv: Number(r.conv),
  price: Number(r.price), moq: Number(r.moq), vcode: str(r.vcode), main: Boolean(r.is_main),
});
const lineOut = (r) => ({
  seq: r.seq, key: str(r.item_key), code: str(r.item_code), name: str(r.item_name), stockUnit: str(r.stock_unit),
  unit: str(r.unit), conv: Number(r.conv), vcode: str(r.vcode), qty: Number(r.qty), price: Number(r.price), disc: Number(r.disc),
  storeQty: numOrNull(r.ask_qty ?? r.store_qty), got: Number(r.got || 0),
});
const orderOut = (r, lines) => ({
  id: r.po_id, no: str(r.po_no), rev: r.rev, date: str(r.po_date), due: str(r.due_date), vendorId: r.vendor_id,
  vendor: {
    code: str(r.vendor_code), name: str(r.vendor_name), taxId: str(r.vendor_tax_id), branch: str(r.vendor_branch),
    address: str(r.vendor_address), contact: str(r.vendor_contact), phone: str(r.vendor_phone),
  },
  shipTo: str(r.ship_to), shipAddress: str(r.ship_address), shipStock: str(r.ship_stock) || stockByName(str(r.ship_to)), creditDays: r.credit_days, vat: str(r.vat), disc: Number(r.disc), note: str(r.note),
  status: str(r.status) === 'wait' ? 'draft' : str(r.status), closed: Boolean(r.closed), total: Number(r.net_total), ver: r.ver,
  createdBy: str(r.created_by), openedBy: str(r.approved_by), openedAt: str(r.approved_at), receivedAt: str(r.received_at), lines,
});
const ORDER_COLS = `(SELECT v.code FROM dbo.po_vendor v WHERE v.vendor_id = o.vendor_id) AS vendor_code, o.po_id, o.po_no, o.rev, CONVERT(CHAR(10), o.po_date, 23) AS po_date, CONVERT(CHAR(10), o.due_date, 23) AS due_date,
  o.vendor_id, o.vendor_name, o.vendor_tax_id, o.vendor_branch, o.vendor_address, o.vendor_contact, o.vendor_phone,
  o.ship_to, o.ship_address, o.ship_stock, o.credit_days, o.vat, o.disc, o.note, o.status, o.closed, o.net_total, o.ver, o.created_by, o.approved_by,
  CONVERT(VARCHAR(16), o.approved_at, 120) AS approved_at,
  (SELECT CONVERT(CHAR(10), MAX(r.gr_date), 23) FROM dbo.po_receipt r WHERE r.po_id = o.po_id AND r.status <> 'void') AS received_at`;
const LINE_COLS = `l.po_id, l.seq, l.item_key, l.item_code, l.item_name, l.stock_unit, l.unit, l.conv, l.vcode, l.qty, l.price, l.disc, l.store_qty, l.ask_qty, ISNULL(g.qty, 0) AS got`;
// ยอดที่รับแล้วต่อบรรทัด — ในใบหนึ่งรหัสไม่ซ้ำกัน จึงจับคู่ด้วย item_key ได้
const GOT_JOIN = `OUTER APPLY (SELECT SUM(x.qty) AS qty FROM dbo.po_receipt r JOIN dbo.po_receipt_line x ON x.gr_id = r.gr_id
  WHERE r.po_id = l.po_id AND r.status <> 'void' AND x.item_key = l.item_key) g`;
const ORDERED_SQL = ORDERED.map((s) => `'${s}'`).join(', ');

/** @param db.q ยิง query · @param db.withTx รันใน transaction เดียว */
export function createPurchase({ q, withTx }) {
  /* ─────────────── โครงตาราง ─────────────── */
  let hasTables = false;
  const ready = async () => {
    if (hasTables) return true;
    const [r] = await q(`SELECT ${DDL.map(([n]) => `CASE WHEN OBJECT_ID(N'dbo.${n}', N'U') IS NULL THEN 0 ELSE 1 END`).join(' + ')} AS n`);
    // มีแล้วบางตาราง = ใช้งานอยู่แต่โค้ดรุ่นใหม่เพิ่มตารางมา — สร้างที่ขาดเลย ไม่งั้นใบเดิมจะหายไปจากหน้าจอ
    if (r.n > 0 && r.n < DDL.length) await createAll();
    else if (r.n === DDL.length) await finish();
    return hasTables;
  };
  const createAll = async () => {
    for (const sql of PURCHASE_DDL) await q(sql);
    await finish();
  };
  const finish = async () => { await places.seed(); hasTables = true; };
  const ensure = async () => { if (!(await ready())) await createAll(); };

  /* ─────────────── อ่าน ─────────────── */
  const readLog = async (kind, ref) => (await q(
    `SELECT TOP 300 CONVERT(VARCHAR(16), at, 120) AS at, by_who, act, detail FROM dbo.po_log
      WHERE kind = @kind AND ref = @ref ORDER BY log_id DESC`, { kind, ref: String(ref) }))
    .map((r) => ({ at: str(r.at), by: str(r.by_who), act: str(r.act), text: str(r.detail) }));

  /** ใบ + รายการ ตามเงื่อนไข (where อ้าง o.*) */
  async function loadOrders(where, params, top = MAX_ORDERS) {
    const [heads, lines] = await Promise.all([
      q(`SELECT TOP (${top}) ${ORDER_COLS} FROM dbo.po_order o WHERE ${where} ORDER BY o.po_date DESC, o.po_id DESC`, params),
      q(`SELECT ${LINE_COLS} FROM dbo.po_order_line l ${GOT_JOIN}
           JOIN (SELECT TOP (${top}) o.po_id FROM dbo.po_order o WHERE ${where} ORDER BY o.po_date DESC, o.po_id DESC) x ON x.po_id = l.po_id
          ORDER BY l.po_id, l.seq`, params),
    ]);
    const of = new Map();
    for (const l of lines) { if (!of.has(l.po_id)) of.set(l.po_id, []); of.get(l.po_id).push(lineOut(l)); }
    return heads.map((h) => orderOut(h, of.get(h.po_id) || []));
  }

  /** บริษัท + ราคาที่ผูกไว้ + หัวใบ — โหลดครั้งเดียวตอนเปิดหน้า */
  async function readBase() {
    if (!(await ready())) return { vendors: [], sources: [], setting: DEFAULT_SETTING, places: DEFAULT_PLACES };
    const [vendors, stats, direct, sources, setting, placeList] = await Promise.all([
      q('SELECT * FROM dbo.po_vendor ORDER BY code'),
      q(`SELECT vendor_id, COUNT(*) AS n,
                SUM(CASE WHEN status IN ('approved', 'partial') THEN 1 ELSE 0 END) AS open_n,
                SUM(CASE WHEN YEAR(po_date) = YEAR(SYSDATETIME()) THEN net_total ELSE 0 END) AS year_total,
                CONVERT(CHAR(10), MAX(po_date), 23) AS last_date
           FROM dbo.po_order WHERE status IN (${ORDERED_SQL}) GROUP BY vendor_id`),
      // ซื้อโดยไม่มีใบ PO ก็เป็นยอดซื้อของบริษัทนั้นด้วย
      q(`SELECT vendor_id, SUM(net_total) AS total FROM dbo.po_receipt
          WHERE kind = 'direct' AND status <> 'void' AND vendor_id IS NOT NULL AND YEAR(gr_date) = YEAR(SYSDATETIME()) GROUP BY vendor_id`),
      q('SELECT * FROM dbo.po_item_source ORDER BY item_key, is_main DESC, vendor_id'),
      q('SELECT k, v FROM dbo.po_setting'),
      places.readPlaces(),
    ]);
    const st = new Map(stats.map((s) => [s.vendor_id, s]));
    const dt = new Map(direct.map((s) => [s.vendor_id, Number(s.total)]));
    return {
      vendors: vendors.map((r) => {
        const s = st.get(r.vendor_id);
        return { ...vendorOut(r), orders: s?.n || 0, open: s?.open_n || 0, yearTotal: round2(Number(s?.year_total || 0) + (dt.get(r.vendor_id) || 0)), lastDate: str(s?.last_date) };
      }),
      sources: sources.map(sourceOut),
      setting: { ...DEFAULT_SETTING, ...Object.fromEntries(setting.filter((r) => str(r.v)).map((r) => [str(r.k), str(r.v)])) },
      places: placeList,
    };
  }

  /** ใบในช่วงวันที่ + ใบที่ยังไม่จบทุกใบไม่ว่าจะเก่าแค่ไหน (จะได้ไม่มีใบค้างที่มองไม่เห็น) */
  async function readOrders({ from, to }) {
    if (!isDate(str(from)) || !isDate(str(to))) throw bad('ช่วงวันที่ไม่ถูกต้อง');
    if (!(await ready())) return { orders: [], capped: false };
    const orders = await loadOrders(
      "(o.po_date BETWEEN CONVERT(DATE, @from, 23) AND CONVERT(DATE, @to, 23) OR o.status IN ('draft', 'wait', 'approved', 'partial'))",
      { from: str(from), to: str(to) });
    return { orders, capped: orders.length >= MAX_ORDERS };
  }

  async function readOrder(id) {
    if (!(await ready())) throw bad('ไม่พบใบสั่งซื้อนี้');
    const [po] = await loadOrders('o.po_id = @id', { id: Number(id) || 0 }, 1);
    if (!po) throw bad('ไม่พบใบสั่งซื้อนี้');
    const [log, list] = await Promise.all([readLog('po', po.id), receipts.loadReceipts('r.po_id = @id', { id: po.id })]);
    return { po, log, receipts: list };
  }

  async function readVendor(id) {
    if (!(await ready())) throw bad('ไม่พบบริษัทนี้');
    const vid = Number(id) || 0;
    const [orders, log, received, items] = await Promise.all([
      loadOrders('o.vendor_id = @id', { id: vid }, 500),
      readLog('vendor', vid),
      receipts.loadReceipts('r.vendor_id = @id', { id: vid }, { top: 500 }),
      // ซื้ออะไรไปแล้วเท่าไร + ราคาครั้งแรก (ไว้เทียบกับราคาปัจจุบัน)
      q(`SELECT x.item_key, x.qty, f.price AS first_price, f.conv AS first_conv, CONVERT(CHAR(10), f.po_date, 23) AS first_date
           FROM (SELECT l.item_key, SUM(COALESCE(l.ask_qty, l.store_qty, l.qty) * l.conv) AS qty
                   FROM dbo.po_order_line l JOIN dbo.po_order o ON o.po_id = l.po_id
                  WHERE o.vendor_id = @id AND o.status IN (${ORDERED_SQL}) GROUP BY l.item_key) x
          CROSS APPLY (SELECT TOP 1 l.price, l.conv, o.po_date
                         FROM dbo.po_order_line l JOIN dbo.po_order o ON o.po_id = l.po_id
                        WHERE o.vendor_id = @id AND o.status IN (${ORDERED_SQL}) AND l.item_key = x.item_key
                        ORDER BY o.po_date, o.po_id) f`, { id: vid }),
    ]);
    return {
      orders, log, receipts: received,
      bought: items.map((r) => ({
        key: str(r.item_key), qty: Number(r.qty), firstPrice: Number(r.first_price), firstConv: Number(r.first_conv), firstDate: str(r.first_date),
      })),
    };
  }

  async function readItem(code) {
    const key = itemKey(code);
    if (!key) throw bad('ไม่ได้ระบุรหัสสินค้า');
    if (!(await ready())) return { history: [], received: [], log: [] };
    const [rows, got, log] = await Promise.all([
      q(`SELECT TOP 50 o.po_id, o.po_no, CONVERT(CHAR(10), o.po_date, 23) AS po_date, o.vendor_id, o.vendor_name,
                COALESCE(l.ask_qty, l.store_qty, l.qty) AS qty, l.unit, l.conv, l.price
           FROM dbo.po_order_line l JOIN dbo.po_order o ON o.po_id = l.po_id
          WHERE l.item_key = @key AND o.status IN (${ORDERED_SQL}) ORDER BY o.po_date DESC, o.po_id DESC`, { key }),
      q(`SELECT TOP 50 r.gr_id, r.gr_no, CONVERT(CHAR(10), r.gr_date, 23) AS gr_date, r.vendor_name, r.kind, l.qty, l.unit, l.conv, l.price
           FROM dbo.po_receipt_line l JOIN dbo.po_receipt r ON r.gr_id = l.gr_id
          WHERE l.item_key = @key AND r.status <> 'void' ORDER BY r.gr_date DESC, r.gr_id DESC`, { key }),
      readLog('item', key),
    ]);
    return {
      history: rows.map((r) => ({
        poId: r.po_id, no: str(r.po_no), date: str(r.po_date), vendorId: r.vendor_id, vendor: str(r.vendor_name),
        qty: Number(r.qty), unit: str(r.unit), conv: Number(r.conv), price: Number(r.price),
      })),
      received: got.map((r) => ({
        id: r.gr_id, no: str(r.gr_no), date: str(r.gr_date), vendor: str(r.vendor_name), kind: str(r.kind),
        qty: Number(r.qty), unit: str(r.unit), conv: Number(r.conv), price: Number(r.price),
      })),
      log,
    };
  }

  /** ทางเข้าของฝั่งออฟฟิศ — view = base | orders | po | vendor | item | receipts | receipt */
  async function readPurchase(query = {}) {
    switch (str(query.view)) {
      case 'base': return readBase();
      case 'orders': return readOrders(query);
      case 'po': return readOrder(query.id);
      case 'vendor': return readVendor(query.id);
      case 'item': return readItem(query.code);
      case 'receipts': return receipts.readReceipts(query);
      case 'receipt': return receipts.readReceipt(query.id);
      case 'stock': return warehouse.readStock();
      case 'stockItem': return warehouse.readStockItem(query.code);
      default: throw bad('ไม่รู้จัก view นี้');
    }
  }

  /** ทะเบียนวัตถุดิบที่ใช้งานอยู่ ไม่มีราคา */
  const readRegistry = async () => (await q(`SELECT item_key, item_code, item_name, unit, store_cat FROM dbo.stock_item
      WHERE ISNULL(status, N'') <> N'ปิดการใช้งาน' ORDER BY item_code`))
    .map((r) => ({ key: str(r.item_key), code: str(r.item_code), name: str(r.item_name), unit: str(r.unit) || 'หน่วย', group: str(r.store_cat) }));

  /**
   * ทางเข้าของฝั่งสโตร์ (host-server /sheets/store-po) — view = base | open | po | receipts | receipt | stock | stockItem
   * เห็นเฉพาะใบที่เปิดแล้ว และไม่มีบัญชีธนาคาร/ที่อยู่ของผู้ขายไปด้วย
   */
  async function readStorePo(query = {}) {
    const forStore = (po) => ({ ...po, vendor: { name: po.vendor.name, contact: po.vendor.contact, phone: po.vendor.phone } });
    switch (str(query.view)) {
      case 'base': {
        const [{ vendors, sources, setting, places: list }, items] = await Promise.all([readBase(), readRegistry()]);
        return {
          vendors: vendors.map(({ id, name, vat, active }) => ({ id, name, vat, active })), sources,
          setting: { name: setting.name, address: setting.address },
          items, places: list.map((p) => ({ name: p.name, stock: p.stock, isDefault: p.isDefault, address: placeLine(p) })),
        };
      }
      case 'open':
        if (!(await ready())) return { orders: [] };
        return { orders: (await loadOrders("o.status IN ('approved', 'partial')", {})).map(forStore) };
      case 'po': {
        const d = await readOrder(query.id);
        if (!ORDERED.includes(d.po.status)) throw bad(`ใบ ${d.po.no} ยังไม่เปิด หรือถูกยกเลิกแล้ว`);
        return { ...d, po: forStore(d.po) };
      }
      case 'receipts': return receipts.readReceipts(query);
      case 'receipt': return receipts.readReceipt(query.id);
      // registry = ทะเบียนไว้เลือกของที่ยังไม่เคยนับ
      case 'stock': { const [d, registry] = await Promise.all([warehouse.readStock(), readRegistry()]); return { ...d, registry }; }
      case 'stockItem': return warehouse.readStockItem(query.code);
      default: throw bad('ไม่รู้จัก view นี้');
    }
  }

  /* ─────────────── เขียน ─────────────── */
  const who = (body) => cut(body?.by, 100) || null;
  const log = (tx, kind, ref, by, act, detail = '') => q(
    'INSERT INTO dbo.po_log (kind, ref, by_who, act, detail) VALUES (@kind, @ref, @by, @act, @detail)',
    { kind, ref: String(ref), by, act, detail: str(detail) || null }, tx);

  /**
   * ทุกการบันทึกเข้าคิวทีละรายการ (ล็อกหลุดเองเมื่อจบ transaction)
   * ล็อกรายแถว (UPDLOCK/HOLDLOCK) ไม่พอ — ออกใบพร้อมกันหลายคนตอนจองเลขที่จะล็อกไขว้กันจนฐานตัดทิ้ง (deadlock)
   */
  const write = (fn) => withTx(async (tx) => {
    const [r] = await q(`DECLARE @r INT;
      EXEC @r = sp_getapplock @Resource = N'po_write', @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 15000;
      SELECT @r AS r`, {}, tx);
    if (!(r?.r >= 0)) throw new Error('มีคนบันทึกใบสั่งซื้ออยู่พร้อมกัน รอสักครู่แล้วลองใหม่');
    return fn(tx);
  });

  async function loadPo(tx, poId) {
    const id = Number(poId) || 0;
    const [head] = await q(`SELECT ${ORDER_COLS} FROM dbo.po_order o WHERE o.po_id = @id`, { id }, tx);
    if (!head) throw bad('ไม่พบใบสั่งซื้อนี้');
    const lines = await q(`SELECT ${LINE_COLS} FROM dbo.po_order_line l ${GOT_JOIN} WHERE l.po_id = @id ORDER BY l.seq`, { id }, tx);
    return orderOut(head, lines.map(lineOut));
  }

  /** โหลดใบใน transaction แล้วเช็กว่าไม่มีใครแก้ตัดหน้า */
  async function loadForWrite(tx, body) {
    const po = await loadPo(tx, body?.id);
    if (po.ver !== Number(body.ver)) throw bad(`ใบ ${po.no} มีคนแก้ไปแล้วระหว่างที่เปิดหน้านี้อยู่ โหลดใบใหม่แล้วลองอีกครั้ง`);
    return po;
  }

  function checkLines(list) {
    if (!Array.isArray(list) || !list.length) throw bad('ใส่สินค้าอย่างน้อย 1 รายการ');
    if (list.length > MAX_LINES) throw bad(`หนึ่งใบใส่ได้ไม่เกิน ${MAX_LINES} รายการ`);
    const seen = new Set();
    return list.map((l, i) => {
      const code = cut(l?.code, 50); const key = itemKey(code); const name = cut(l?.name, 300) || code;
      if (!key) throw bad(`รายการที่ ${i + 1} ไม่มีรหัสสินค้า`);
      if (seen.has(key)) throw bad(`${name} อยู่ในใบซ้ำกัน`);
      seen.add(key);
      const unit = cut(l.unit, 50);
      if (!unit) throw bad(`ใส่หน่วยซื้อของ ${name}`);
      const conv = amount(l.conv, `ตัวแปลงหน่วยของ ${name} `);
      if (!conv) throw bad(`ใส่ตัวแปลงหน่วยของ ${name}`);
      const line = {
        seq: i + 1, key, code, name, stockUnit: cut(l.stockUnit, 50), unit, conv, vcode: cut(l.vcode, 50),
        qty: amount(l.qty, `จำนวนของ ${name} `), price: amount(l.price, `ราคาของ ${name} `), disc: amount(l.disc, `ส่วนลดของ ${name} `),
      };
      if (lineAmount(line) < 0) throw bad(`ส่วนลดของ ${name} มากกว่ายอดของบรรทัด`);
      return line;
    });
  }

  /** ใบที่จะเปิดต้องครบ — ร่างยังไม่ครบได้ */
  function checkComplete(po) {
    const miss = po.lines.find((l) => !(l.qty > 0) || !(l.price > 0));
    if (miss) throw bad(`ใส่จำนวนและราคาของ ${miss.name}`);
    if (po.disc > calcPo(po).sub) throw bad('ส่วนลดท้ายใบมากกว่ายอดรวม');
  }

  function diffPo(old, po) {
    const t = [];
    const was = new Map(old.lines.map((l) => [l.key, l]));
    for (const l of po.lines) {
      const o = was.get(l.key);
      if (!o) { t.push(`เพิ่ม ${l.name} ${qtyText(l.qty)} ${l.unit}`); continue; }
      if (o.qty !== l.qty) t.push(`${l.name} จำนวน ${qtyText(o.qty)} → ${qtyText(l.qty)}`);
      if (o.price !== l.price) t.push(`${l.name} ราคา ${money(o.price)} → ${money(l.price)}`);
      if (o.disc !== l.disc) t.push(`${l.name} ส่วนลด ${money(o.disc)} → ${money(l.disc)}`);
      if (o.unit !== l.unit || o.conv !== l.conv) t.push(`${l.name} หน่วย ${o.unit} (${qtyText(o.conv)}) → ${l.unit} (${qtyText(l.conv)})`);
    }
    for (const o of old.lines) if (!po.lines.some((l) => l.key === o.key)) t.push(`ลบ ${o.name}`);
    const field = (label, a, b) => { if (a !== b) t.push(`${label} ${a || 'ว่าง'} → ${b || 'ว่าง'}`); };
    field('บริษัท', old.vendor.name, po.vendor.name);
    field('วันที่', old.date, po.date);
    field('กำหนดส่ง', old.due, po.due);
    field('ส่งที่', old.shipTo, po.shipTo);
    if (old.shipTo === po.shipTo) field('ที่อยู่จัดส่ง', old.shipAddress, po.shipAddress);
    field('เครดิต', String(old.creditDays), String(po.creditDays));
    field('ภาษี', VAT_TYPES[old.vat], VAT_TYPES[po.vat]);
    field('ส่วนลดท้ายใบ', money(old.disc), money(po.disc));
    field('หมายเหตุ', old.note, po.note);
    return t.join(' / ');
  }

  /**
   * สร้าง/แก้ใบ · open = เปิด PO เลย (ไม่ส่ง = เก็บเป็นร่าง) · ใบที่เปิดแล้วแก้ได้จนกว่าจะเริ่มรับของ นับเป็นการแก้ครั้งใหม่
   * { id?, ver?, reqId, open, vendorId, date, due, shipTo, shipRefresh?, creditDays, vat, disc, note, lines, by }
   * reqId = เลขสุ่มจากหน้าเว็บ กันกดซ้ำหรือเน็ตหลุดกลางทางแล้วได้สองใบ
   */
  async function savePo(body) {
    const date = str(body?.date); const due = str(body?.due);
    if (!isDate(date) || !isDate(due)) throw bad('วันที่ไม่ถูกต้อง');
    if (due < date) throw bad('กำหนดส่งต้องไม่ก่อนวันที่ออกใบ');
    const vat = str(body.vat);
    if (!VAT_TYPES[vat]) throw bad('ประเภทภาษีไม่ถูกต้อง');
    const shipTo = cut(body.shipTo, 100);
    if (!shipTo) throw bad('ระบุที่ส่งของ');
    const next = {
      date, due, vat, shipTo, creditDays: Math.round(amount(body.creditDays, 'เครดิต ', 3650)),
      disc: amount(body.disc, 'ส่วนลดท้ายใบ '), note: cut(body.note, 500), lines: checkLines(body.lines),
    };
    const reqId = cut(body.reqId, 40);
    if (!body.id && !/^[\w-]{8,}$/.test(reqId)) throw bad('คำขอไม่ครบ โหลดหน้าเว็บใหม่แล้วลองอีกครั้ง');
    const by = who(body);
    const sum = calcPo(next);
    await ensure();

    return write(async (tx) => {
      let old = null;
      if (body.id) {
        old = await loadForWrite(tx, body);
        if (!['draft', 'approved'].includes(old.status)) throw bad(`ใบ ${old.no} อยู่สถานะ "${poStatusText(old)}" แก้ไม่ได้`);
      } else {
        const [dup] = await q('SELECT po_id, po_no FROM dbo.po_order WHERE req_id = @reqId', { reqId }, tx);
        if (dup) return { id: dup.po_id, no: str(dup.po_no) };
      }
      const wasOpen = old?.status === 'approved';
      const open = Boolean(body.open) || wasOpen;      // เปิดไปแล้วถอยกลับเป็นร่างไม่ได้ — สโตร์อาจกำลังรอของตามใบนี้
      if (open) checkComplete(next);
      const [v] = await q('SELECT * FROM dbo.po_vendor WHERE vendor_id = @id', { id: Number(body.vendorId) || 0 }, tx);
      if (!v) throw bad('เลือกบริษัทผู้ขายก่อน');
      if (!v.active && old?.vendorId !== v.vendor_id) throw bad(`${str(v.name)} เลิกใช้แล้ว`);
      next.vendor = vendorOut(v);
      Object.assign(next, await places.shipOf(tx, shipTo, old, Boolean(body.shipRefresh)));
      const params = {
        date, due, vid: v.vendor_id, vname: v.name, vtax: v.tax_id, vbranch: v.branch, vaddr: v.address, vcontact: v.contact, vphone: v.phone,
        shipTo, shipAddr: next.shipAddress || null, shipStock: next.shipStock, credit: next.creditDays, vat, disc: next.disc, note: next.note || null, status: open ? 'approved' : 'draft',
        sub: sum.sub, vatAmt: sum.vat, net: sum.total,
      };
      let id; let no;
      if (old) {
        ({ id, no } = old);
        await q(`UPDATE dbo.po_order SET po_date = CONVERT(DATE, @date, 23), due_date = CONVERT(DATE, @due, 23), vendor_id = @vid,
            vendor_name = @vname, vendor_tax_id = @vtax, vendor_branch = @vbranch, vendor_address = @vaddr, vendor_contact = @vcontact,
            vendor_phone = @vphone, ship_to = @shipTo, ship_address = @shipAddr, ship_stock = @shipStock, credit_days = @credit, vat = @vat, disc = @disc, note = @note, status = @status,
            sub_total = @sub, vat_amount = @vatAmt, net_total = @net, ver = ver + 1 WHERE po_id = @id`, { ...params, id }, tx);
        await q('DELETE FROM dbo.po_order_line WHERE po_id = @id', { id }, tx);
        const diff = diffPo(old, next);
        if (diff) await log(tx, 'po', id, by, 'แก้ไขใบ', diff);
        if (diff && wasOpen) await q('UPDATE dbo.po_order SET rev = rev + 1 WHERE po_id = @id', { id }, tx);
        // ยอดที่สโตร์แก้ไว้คงอยู่ เว้นแต่ออฟฟิศเปลี่ยนจำนวนหรือหน่วยของรายการนั้นเอง
        for (const l of next.lines) {
          const o = old.lines.find((x) => x.key === l.key);
          if (o && o.qty === l.qty && o.unit === l.unit && o.conv === l.conv) l.storeQty = o.storeQty;
        }
      } else {
        // เลขที่ PO{ปี พ.ศ.}{เดือน}-#### เริ่มนับใหม่ทุกเดือน
        const pre = `PO${(Number(date.slice(0, 4)) + 543) % 100}${date.slice(5, 7)}-`;
        const [m] = await q(`SELECT MAX(CAST(SUBSTRING(po_no, ${pre.length + 1}, 10) AS INT)) AS n
          FROM dbo.po_order WHERE po_no LIKE @pre`, { pre: `${pre}%` }, tx);
        no = pre + String((m?.n || 0) + 1).padStart(4, '0');
        const [r] = await q(`INSERT INTO dbo.po_order (po_no, req_id, po_date, due_date, vendor_id, vendor_name, vendor_tax_id, vendor_branch,
            vendor_address, vendor_contact, vendor_phone, ship_to, ship_address, ship_stock, credit_days, vat, disc, note, status, sub_total, vat_amount, net_total, created_by)
          OUTPUT INSERTED.po_id
          VALUES (@no, @reqId, CONVERT(DATE, @date, 23), CONVERT(DATE, @due, 23), @vid, @vname, @vtax, @vbranch, @vaddr, @vcontact, @vphone,
            @shipTo, @shipAddr, @shipStock, @credit, @vat, @disc, @note, @status, @sub, @vatAmt, @net, @by)`, { ...params, no, reqId, by }, tx);
        id = r.po_id;
        if (!open) await log(tx, 'po', id, by, 'สร้างร่าง');
      }
      const lp = { id };
      const values = next.lines.map((l, i) => {
        Object.assign(lp, {
          [`k${i}`]: l.key, [`c${i}`]: l.code, [`n${i}`]: l.name, [`s${i}`]: l.stockUnit || null, [`u${i}`]: l.unit, [`v${i}`]: l.conv,
          [`vc${i}`]: l.vcode || null, [`q${i}`]: l.qty, [`p${i}`]: l.price, [`d${i}`]: l.disc, [`sq${i}`]: l.storeQty ?? null,
        });
        return `(@id, ${l.seq}, @k${i}, @c${i}, @n${i}, @s${i}, @u${i}, @v${i}, @vc${i}, @q${i}, @p${i}, @d${i}, @sq${i})`;
      });
      await q(`INSERT INTO dbo.po_order_line (po_id, seq, item_key, item_code, item_name, stock_unit, unit, conv, vcode, qty, price, disc, store_qty)
        VALUES ${values.join(', ')}`, lp, tx);
      if (open) {
        if (!wasOpen) await markOpen(tx, id, by);
        await learnPrices(tx, { no, vendorId: v.vendor_id, vendor: next.vendor, lines: next.lines }, by);
      }
      return { id, no };
    });
  }

  /** ลงว่าใครเปิดใบ — ตั้งแต่นี้สโตร์เห็นใบ */
  async function markOpen(tx, id, by) {
    await q('UPDATE dbo.po_order SET approved_by = @by, approved_at = SYSDATETIME() WHERE po_id = @id', { id, by }, tx);
    await log(tx, 'po', id, by, 'เปิด PO');
  }

  /** ใบที่เปิด/ใบรับที่ตรวจแล้ว → ผูกรหัสกับบริษัทให้เองถ้ายังไม่ผูก · ผูกอยู่แล้วก็ปรับราคาตามใบ */
  async function learnPrices(tx, po, by) {
    for (const l of po.lines.filter((x) => x.price > 0)) {
      const cur = (await q('SELECT * FROM dbo.po_item_source WHERE item_key = @key', { key: l.key }, tx)).map(sourceOut);
      const s = cur.find((x) => x.vendorId === po.vendorId);
      const p = { key: l.key, vid: po.vendorId, price: l.price };
      if (!s) {
        await q(`INSERT INTO dbo.po_item_source (item_key, vendor_id, item_code, unit, conv, price, vcode, is_main)
          VALUES (@key, @vid, @code, @unit, @conv, @price, @vcode, @main)`,
        { ...p, code: l.code, unit: l.unit, conv: l.conv, vcode: l.vcode || null, main: !cur.length }, tx);
        await log(tx, 'item', l.key, by, `ผูกกับ ${po.vendor.name}`.slice(0, 100), `จาก ${po.no} ราคา ${money(l.price)}/${l.unit}`);
      } else if (s.unit === l.unit && s.conv === l.conv && s.price !== l.price) {
        await q('UPDATE dbo.po_item_source SET price = @price, updated_at = SYSDATETIME() WHERE item_key = @key AND vendor_id = @vid', p, tx);
        await log(tx, 'item', l.key, by, `ราคาเปลี่ยนตาม ${po.no}`, `${po.vendor.name} ${money(s.price)} → ${money(l.price)}`);
      }
    }
  }

  // ขั้นที่คนกดเอง (ที่เหลือเลื่อนเองตามใบรับของ): ทำได้จากสถานะไหน · ไปสถานะไหน · ต้องมีเหตุผลไหม
  const STEPS = {
    open: { from: ['draft'], to: 'approved' },
    cancel: { from: ['draft', 'approved'], to: 'cancelled', act: 'ยกเลิกใบ', reason: true },
    close: { from: ['partial'], to: 'done', act: 'ปิดใบ ไม่รอของที่เหลือ', reason: true },
  };

  /** { id, ver, step, note, by } */
  async function stepPo(body) {
    const s = Object.prototype.hasOwnProperty.call(STEPS, str(body?.step)) ? STEPS[body.step] : null;
    if (!s) throw bad('ไม่รู้จักขั้นตอนนี้');
    const note = cut(body.note, 1000);
    if (s.reason && !note) throw bad('ใส่เหตุผลก่อน');
    if (!(await ready())) throw bad('ไม่พบใบสั่งซื้อนี้');
    const by = who(body);
    return write(async (tx) => {
      const po = await loadForWrite(tx, body);
      if (!s.from.includes(po.status)) throw bad(`ใบ ${po.no} อยู่สถานะ "${poStatusText(po)}" ทำรายการนี้ไม่ได้`);
      if (body.step === 'open') checkComplete(po);
      await q('UPDATE dbo.po_order SET status = @status, closed = @closed, ver = ver + 1 WHERE po_id = @id',
        { id: po.id, status: s.to, closed: body.step === 'close' }, tx);
      if (body.step === 'open') {
        const ship = await places.shipOf(tx, po.shipTo, po);      // ร่างทิ้งไว้นาน ที่อยู่อาจแก้ไปแล้ว
        await q('UPDATE dbo.po_order SET ship_address = @a, ship_stock = @s WHERE po_id = @id', { id: po.id, a: ship.shipAddress || null, s: ship.shipStock }, tx);
        await markOpen(tx, po.id, by);
        await learnPrices(tx, po, by);
      } else await log(tx, 'po', po.id, by, s.act, note);
      return { id: po.id, no: po.no };
    });
  }

  /**
   * สโตร์แก้ยอดในใบที่เปิดแล้ว { id, ver, lines: [{ seq, qty }], note, by } — เรียกจากหน้ารับของฝั่งสโตร์
   * มีผลทันทีทั้งเพิ่มและลด เก็บคนละช่องกับยอดที่ออฟฟิศสั่ง และลงประวัติไว้ในใบ
   */
  async function setPoStoreQty(body) {
    if (!Array.isArray(body?.lines) || !body.lines.length) throw bad('ไม่มียอดให้แก้');
    if (!(await ready())) throw bad('ไม่พบใบสั่งซื้อนี้');
    const by = who(body); const note = cut(body.note, 1000);
    if (!note) throw bad('ใส่เหตุผลที่แก้ยอด');
    return write(async (tx) => {
      const po = await loadForWrite(tx, body);
      if (!OPEN.includes(po.status)) throw bad(`ใบ ${po.no} อยู่สถานะ "${poStatusText(po)}" แก้ยอดไม่ได้`);
      const changes = [];
      for (const x of body.lines) {
        const l = po.lines.find((y) => y.seq === Number(x?.seq));
        if (!l) throw bad('รายการที่แก้ไม่อยู่ในใบ โหลดใบใหม่แล้วลองอีกครั้ง');
        if (str(x.qty) === '' || !Number.isFinite(Number(x.qty))) throw bad(`ใส่ยอดของ ${l.name}`);
        const qty = amount(x.qty, `ยอดของ ${l.name} `);
        if (qty === needQty(l)) continue;
        if (qty < l.got) throw bad(`${l.name} รับไปแล้ว ${qtyText(l.got)} แก้ให้ต่ำกว่านี้ไม่ได้`);
        changes.push(`${l.name} ${qtyText(needQty(l))} → ${qtyText(qty)} ${l.unit}`);
        l.storeQty = qty === l.qty ? null : qty;
        await q('UPDATE dbo.po_order_line SET store_qty = @s, ask_qty = NULL WHERE po_id = @id AND seq = @seq', { id: po.id, seq: l.seq, s: l.storeQty }, tx);
      }
      if (!changes.length) return { id: po.id, no: po.no };
      if (!po.lines.some((l) => needQty(l) > 0)) throw bad('เหลือ 0 ทั้งใบ ให้ออฟฟิศยกเลิกใบแทน');
      await log(tx, 'po', po.id, by, 'สโตร์แก้ยอด', `${changes.join(' / ')} · ${note}`);
      await receipts.settle(tx, po.id, by, 'ตามยอดที่สโตร์แก้');
      return { id: po.id, no: po.no };
    });
  }

  /** ตรวจและจัดรูปข้อมูลบริษัทหนึ่งราย */
  function cleanVendor(body) {
    const v = {};
    for (const [k, , label, max] of VENDOR_FIELDS) v[k] = max ? cut(body?.[k], max) : Math.round(amount(body?.[k], `${label} `, 3650));
    v.active = body?.active !== false;
    if (!v.name) throw bad('ใส่ชื่อบริษัท');
    v.taxId = v.taxId.replace(/\D/g, '');
    if (str(body.taxId) && v.taxId.length !== 13) throw bad('เลขผู้เสียภาษีต้องมี 13 หลัก');
    if (!VAT_TYPES[v.vat]) throw bad('ประเภทภาษีไม่ถูกต้อง');
    return v;
  }
  const VENDOR_COLS = VENDOR_FIELDS.map(([k, col]) => [k, col]);
  /** บริษัทที่ซ้ำกับรายที่มีอยู่ (ชื่อเดียวกัน หรือเลขผู้เสียภาษี+สาขาเดียวกัน) */
  const findDup = (all, v, selfId) => all.find((x) => x.id !== selfId && (x.name === v.name || (v.taxId && x.taxId === v.taxId && x.branch === v.branch)));
  const nextVendorCode = (all) => `V${String(Math.max(0, ...all.map((x) => Number(/^V(\d+)$/.exec(x.code)?.[1] || 0))) + 1).padStart(3, '0')}`;
  async function insertVendor(tx, v, code, by, act) {
    const [r] = await q(`INSERT INTO dbo.po_vendor (code, ${VENDOR_COLS.map(([, c]) => c).join(', ')}, active) OUTPUT INSERTED.vendor_id
      VALUES (@code, ${VENDOR_COLS.map(([k]) => `@${k}`).join(', ')}, @active)`, { ...v, code }, tx);
    await log(tx, 'vendor', r.vendor_id, by, act);
    return { ...v, id: r.vendor_id, code };
  }

  /** เพิ่ม/แก้บริษัท { id?, ver?, name, taxId, ..., active, by } */
  async function savePoVendor(body) {
    const v = cleanVendor(body);
    const by = who(body);
    await ensure();
    return write(async (tx) => {
      const all = (await q('SELECT * FROM dbo.po_vendor', {}, tx)).map(vendorOut);
      const old = body.id ? all.find((x) => x.id === Number(body.id)) : null;
      if (body.id && !old) throw bad('ไม่พบบริษัทนี้');
      if (old && old.ver !== Number(body.ver)) throw bad('บริษัทนี้มีคนแก้ไปแล้วระหว่างที่เปิดหน้านี้อยู่ โหลดใหม่แล้วลองอีกครั้ง');
      const dup = findDup(all, v, old?.id);
      if (dup) throw bad(`มีบริษัทนี้อยู่แล้ว: ${dup.code} ${dup.name}`);
      if (old) {
        const text = (k, x) => (k === 'vat' ? VAT_TYPES[x] : String(x)) || 'ว่าง';
        const diff = VENDOR_FIELDS.filter(([k]) => old[k] !== v[k]).map(([k, , label]) => `${label}: ${text(k, old[k])} → ${text(k, v[k])}`);
        await q(`UPDATE dbo.po_vendor SET ${VENDOR_COLS.map(([k, c]) => `${c} = @${k}`).join(', ')}, active = @active, ver = ver + 1 WHERE vendor_id = @id`,
          { ...v, id: old.id }, tx);
        if (diff.length) await log(tx, 'vendor', old.id, by, 'แก้ไขข้อมูล', diff.join(' / '));
        if (old.active !== v.active) await log(tx, 'vendor', old.id, by, v.active ? 'กลับมาใช้' : 'เลิกใช้บริษัทนี้');
        return { id: old.id };
      }
      const { id } = await insertVendor(tx, v, nextVendorCode(all), by, 'เพิ่มบริษัท');
      return { id };
    });
  }

  /**
   * นำเข้าหลายรายจากไฟล์ { vendors: [{ code?, name, ... }], by } — ใช้รหัสเดิมจากระบบบัญชีเป็นรหัสบริษัท
   * เพิ่มอย่างเดียว ไม่แก้ของที่มีอยู่ รายที่รหัสหรือชื่อซ้ำจะข้าม จึงนำเข้าไฟล์เดิมซ้ำได้ไม่เกิดรายซ้ำ
   */
  async function importPoVendors(body) {
    if (!Array.isArray(body?.vendors) || !body.vendors.length) throw bad('ไม่มีบริษัทให้นำเข้า');
    if (body.vendors.length > 300) throw bad('นำเข้าได้ครั้งละไม่เกิน 300 ราย');
    const list = body.vendors.map((x) => {
      const code = str(x?.code).toUpperCase();
      if (code.length > 10 || /[^\x21-\x7e]/.test(code)) throw bad(`รหัส ${code.slice(0, 20)} ใช้ไม่ได้ (ไม่เกิน 10 ตัว ภาษาอังกฤษหรือตัวเลข)`);
      try { return { ...cleanVendor({ ...x, active: true }), code }; } catch (err) { throw bad(`${code || str(x?.name)}: ${err.message}`); }
    });
    const by = who(body);
    await ensure();
    return write(async (tx) => {
      const all = (await q('SELECT * FROM dbo.po_vendor', {}, tx)).map(vendorOut);
      const skipped = [];
      let saved = 0;
      for (const { code, ...v } of list) {
        const same = code && all.find((x) => x.code.toUpperCase() === code);
        const dup = same || findDup(all, v);
        if (dup) { skipped.push({ code, name: v.name, why: same ? 'มีรหัสนี้แล้ว' : `ซ้ำกับ ${dup.code} ${dup.name}` }); continue; }
        all.push(await insertVendor(tx, v, code || nextVendorCode(all), by, 'นำเข้าจากไฟล์'));
        saved += 1;
      }
      return { saved, skipped };
    });
  }

  /** ตั้งว่ารหัสนี้ซื้อจากบริษัทไหน ราคาเท่าไร { code, sources: [...], seen, by } — seen = sourcesSig ของชุดที่เห็นตอนเปิด */
  async function savePoItemSources(body) {
    const code = cut(body?.code, 50); const key = itemKey(code);
    if (!key) throw bad('ไม่ได้ระบุรหัสสินค้า');
    if (!Array.isArray(body.sources) || body.sources.length > 50) throw bad('ข้อมูลบริษัทไม่ถูกต้อง');
    const by = who(body);
    await ensure();
    return write(async (tx) => {
      const names = new Map((await q('SELECT vendor_id, name FROM dbo.po_vendor', {}, tx)).map((r) => [r.vendor_id, str(r.name)]));
      const old = (await q('SELECT * FROM dbo.po_item_source WHERE item_key = @key', { key }, tx)).map(sourceOut);
      if (sourcesSig(old) !== str(body.seen)) throw bad('ราคาของรหัสนี้มีคนแก้ไปแล้วระหว่างที่เปิดหน้านี้อยู่ ปิดแล้วเปิดใหม่อีกครั้ง');
      const next = body.sources.map((s) => {
        const vendorId = Number(s?.vendorId); const name = names.get(vendorId);
        if (!name) throw bad('ไม่พบบริษัทที่เลือก');
        const row = {
          vendorId, name, unit: cut(s.unit, 50), conv: amount(s.conv, 'ตัวแปลง'), price: amount(s.price, 'ราคา'),
          moq: amount(s.moq, 'ขั้นต่ำ') || 1, vcode: cut(s.vcode, 50), main: Boolean(s.main),
        };
        if (!row.unit || !row.conv || !row.price) throw bad(`ใส่หน่วยซื้อ ตัวแปลง และราคาของ ${name} ให้ครบ`);
        return row;
      });
      if (new Set(next.map((s) => s.vendorId)).size !== next.length) throw bad('มีบริษัทซ้ำกัน');
      const main = next.find((s) => s.main) || next[0];
      next.forEach((s) => { s.main = s === main; });

      const t = [];
      for (const s of next) {
        const o = old.find((x) => x.vendorId === s.vendorId);
        if (!o) { t.push(`ผูกกับ ${s.name} ราคา ${money(s.price)}/${s.unit}`); continue; }
        if (o.price !== s.price) t.push(`${s.name} ราคา ${money(o.price)} → ${money(s.price)}`);
        if (o.unit !== s.unit || o.conv !== s.conv) t.push(`${s.name} หน่วย ${o.unit} (${qtyText(o.conv)}) → ${s.unit} (${qtyText(s.conv)})`);
        if (o.moq !== s.moq) t.push(`${s.name} ขั้นต่ำ ${qtyText(o.moq)} → ${qtyText(s.moq)}`);
        if (o.vcode !== s.vcode) t.push(`${s.name} รหัสผู้ขาย ${o.vcode || 'ว่าง'} → ${s.vcode || 'ว่าง'}`);
        if (!o.main && s.main) t.push(`บริษัทหลักเป็น ${s.name}`);
      }
      for (const o of old) if (!next.some((s) => s.vendorId === o.vendorId)) t.push(`เลิกผูก ${names.get(o.vendorId) || o.vendorId}`);
      if (!t.length) return { saved: 0 };

      await q('DELETE FROM dbo.po_item_source WHERE item_key = @key', { key }, tx);
      for (const s of next) {
        await q(`INSERT INTO dbo.po_item_source (item_key, vendor_id, item_code, unit, conv, price, moq, vcode, is_main)
          VALUES (@key, @vid, @code, @unit, @conv, @price, @moq, @vcode, @main)`,
        { key, vid: s.vendorId, code, unit: s.unit, conv: s.conv, price: s.price, moq: s.moq, vcode: s.vcode || null, main: s.main }, tx);
      }
      await log(tx, 'item', key, by, 'แก้ไขข้อมูลซื้อ', t.join(' / '));
      return { saved: next.length };
    });
  }

  /** ชื่อ ที่อยู่ เลขผู้เสียภาษีของเราที่ขึ้นหัวใบ */
  async function savePoSetting(body) {
    if (!cut(body?.name, 500)) throw bad('ใส่ชื่อบริษัทของเรา');
    const by = who(body);
    await ensure();
    return write(async (tx) => {
      for (const k of SETTING_FIELDS) {
        await q(`MERGE dbo.po_setting AS t USING (SELECT @k AS k) AS s ON t.k = s.k
          WHEN MATCHED THEN UPDATE SET v = @v WHEN NOT MATCHED THEN INSERT (k, v) VALUES (@k, @v);`, { k, v: cut(body[k], 500) || null }, tx);
      }
      await log(tx, 'setting', 'head', by, 'แก้ไขหัวใบ', SETTING_FIELDS.map((k) => cut(body[k], 500)).filter(Boolean).join(' / '));
      return { saved: true };
    });
  }

  const loadVendor = async (tx, id) => {
    const [r] = await q('SELECT * FROM dbo.po_vendor WHERE vendor_id = @id', { id: Number(id) || 0 }, tx);
    return r ? vendorOut(r) : null;
  };
  const places = createPlaces({ q, core: { bad, cut, who, ensure, write, log } });
  const core = {
    bad, cut, amount, isDate, who, ready, ensure, write, log, readLog, loadPo, loadForWrite, learnPrices, loadVendor, qtyText, money, readPlaces: places.readPlaces,
  };
  const receipts = createReceipts({ q, core });
  const warehouse = createWarehouse({ q, core });
  const { saveReceipt, voidReceipt, checkReceipt } = receipts.actions;

  return {
    readPurchase, readStorePo,
    actions: { savePo, stepPo, savePoVendor, importPoVendors, savePoItemSources, savePoSetting, checkReceipt, ...places.actions },
    /** คำสั่งของฝั่งสโตร์ — แยกไว้คนละชุด กุญแจของสโตร์เรียกได้แค่ชุดนี้ */
    storeActions: { setPoStoreQty, saveReceipt, voidReceipt, saveStockCount: warehouse.actions.saveStockCount },
  };
}
