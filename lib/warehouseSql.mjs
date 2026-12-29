// สต๊อกคลังกลาง — ไม่เก็บตัวเลข "คงเหลือ" ไว้ที่ไหน คำนวณสดทุกครั้ง (กติกาเดียวกับสต๊อกครัวกลางของ Narai-branch)
//
//   คงเหลือ = ยอดนับล่าสุด (dbo.po_stock_count)
//           + รับเข้าหลังวันนับ (dbo.po_receipt ที่ตรวจแล้ว status = 'ok' และเข้าสต๊อกคลังกลาง (stock = 'wh')
//           - จ่ายออกหลังวันนับ (dbo.store_fulfillment — หน้าจัดของของ narai-storefct)
//
// ใบรับที่ยังรอตรวจหรือยกเลิกไม่ถูกนับ · แก้ยอดในใบรับ = คงเหลือเปลี่ยนตามเอง ไม่มีทางบวกซ้ำ
// เส้นแบ่งคือ "หลังวันที่นับ" รายการวันเดียวกับที่นับถือว่ารวมอยู่ในยอดนับแล้ว (นับตอนสิ้นวัน)
// ของที่ไม่เคยนับ เริ่มนับจากใบรับใบแรก — ยอดจึงยังไม่ใช่ของจริงจนกว่าจะนับครั้งแรก
//
// ของที่เข้าสต๊อกครัวกลางไม่อยู่ที่นี่ — lib/receiptSql.mjs เขียนลง dbo.kitchen_material_receipt ให้หน้าครัวนับต่อเอง
import { itemKey } from './purchaseCalc.mjs';

export const STOCK_DDL = [
  ['po_stock_count', `CREATE TABLE dbo.po_stock_count (
    count_id   INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_po_stock_count PRIMARY KEY,
    item_key   NVARCHAR(50)  NOT NULL,
    item_code  NVARCHAR(50)  NOT NULL,
    item_name  NVARCHAR(300) NOT NULL,
    unit       NVARCHAR(50)  NULL,
    count_date DATE          NOT NULL,
    qty        DECIMAL(18,4) NOT NULL,
    note       NVARCHAR(500) NULL,
    by_who     NVARCHAR(100) NULL,
    at         DATETIME2(0)  NOT NULL DEFAULT (SYSDATETIME()),
    INDEX IX_po_stock_count_item (item_key, count_date DESC, count_id DESC)
  )`],
];

const str = (v) => (v === null || v === undefined ? '' : String(v).trim());
const TODAY = 'CAST(DATEADD(HOUR, 7, SYSUTCDATETIME()) AS DATE)';
// ยอดรับเป็นหน่วยสต๊อก (จำนวนหน่วยซื้อ × ตัวแปลง)
const IN_SQL = `SELECT l.item_key, r.gr_date AS d, l.qty * l.conv AS qty, r.gr_id, r.gr_no, r.vendor_name
  FROM dbo.po_receipt r JOIN dbo.po_receipt_line l ON l.gr_id = r.gr_id WHERE r.status = 'ok' AND l.qty > 0
    AND (r.stock = 'wh' OR (r.stock IS NULL AND r.dest = N'คลังกลาง'))`;

/** @param core ตัวช่วยจาก createPurchase: { bad, cut, amount, isDate, who, ready, ensure, write } */
export function createWarehouse({ q, core }) {
  const { bad, cut, amount, isDate, who, ready, ensure, write } = core;

  /** ยอดที่จัดส่งออกจากคลัง — ตารางของระบบสโตร์ อาจยังไม่มี (สโตร์ยังใช้ชีท) */
  async function outSql() {
    const [t] = await q("SELECT OBJECT_ID(N'dbo.store_fulfillment', N'U') AS f, OBJECT_ID(N'dbo.store_cancelled_doc', N'U') AS c");
    if (!t.f) return null;
    return `SELECT s.item_key, COALESCE(s.del_date, CAST(s.recorded_at AS DATE)) AS d, s.del_qty AS qty, s.doc_no, s.branch
      FROM dbo.store_fulfillment s WHERE s.del_qty > 0 AND COALESCE(s.del_date, CAST(s.recorded_at AS DATE)) <= ${TODAY}
      ${t.c ? 'AND NOT EXISTS (SELECT 1 FROM dbo.store_cancelled_doc c WHERE c.doc_no = s.doc_no)' : ''}`;
  }

  /** คงเหลือทุกตัวที่เคยนับหรือเคยรับเข้าคลัง · code = เฉพาะตัวเดียว */
  async function balances(code = null) {
    const out = await outSql();
    const key = code === null ? null : itemKey(code);
    const only = key === null ? '' : 'WHERE item_key = @key';
    const rows = await q(`
      WITH ins AS (${IN_SQL}),
      c AS (SELECT * FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY item_key ORDER BY count_date DESC, count_id DESC) AS rn FROM dbo.po_stock_count ${only}) x WHERE rn = 1),
      f AS (SELECT item_key, MIN(d) AS first_d FROM ins ${only} GROUP BY item_key),
      s AS (SELECT COALESCE(c.item_key, f.item_key) AS item_key, c.count_date, c.qty AS count_qty, c.item_code, c.item_name, c.unit,
                   COALESCE(c.count_date, DATEADD(DAY, -1, f.first_d)) AS since
              FROM c FULL JOIN f ON f.item_key = c.item_key)
      SELECT s.item_key, CONVERT(CHAR(10), s.count_date, 23) AS count_date, s.count_qty, CONVERT(CHAR(10), s.since, 23) AS since,
             COALESCE(i.item_code, s.item_code, l.item_code) AS item_code, COALESCE(i.item_name, s.item_name, l.item_name) AS item_name,
             COALESCE(NULLIF(i.unit, N''), s.unit, l.stock_unit) AS unit, i.store_cat,
             ISNULL(a.qty, 0) AS in_qty, CONVERT(CHAR(10), a.last_d, 23) AS last_in, ${out ? 'ISNULL(o.qty, 0)' : '0'} AS out_qty
        FROM s
        LEFT JOIN dbo.stock_item i ON i.item_key = s.item_key
        OUTER APPLY (SELECT TOP 1 x.item_code, x.item_name, x.stock_unit FROM dbo.po_receipt_line x WHERE x.item_key = s.item_key ORDER BY x.gr_id DESC) l
        LEFT JOIN (SELECT ins.item_key, SUM(ins.qty) AS qty, MAX(ins.d) AS last_d FROM ins JOIN s ON s.item_key = ins.item_key AND ins.d > s.since GROUP BY ins.item_key) a ON a.item_key = s.item_key
        ${out ? `LEFT JOIN (SELECT o.item_key, SUM(o.qty) AS qty FROM (${out}) o JOIN s ON s.item_key = o.item_key AND o.d > s.since GROUP BY o.item_key) o ON o.item_key = s.item_key` : ''}
       ORDER BY item_code`, key === null ? {} : { key });
    return rows.map((r) => {
      const [count, inQty, outQty] = [r.count_qty === null ? null : Number(r.count_qty), Number(r.in_qty), Number(r.out_qty)];
      return {
        key: str(r.item_key), code: str(r.item_code), name: str(r.item_name), unit: str(r.unit) || 'หน่วย', group: str(r.store_cat),
        countDate: str(r.count_date), count, since: str(r.since), in: inQty, lastIn: str(r.last_in), out: outQty,
        balance: Math.round(((count || 0) + inQty - outQty) * 1e4) / 1e4,
      };
    });
  }

  async function readStock() {
    if (!(await ready())) return { items: [], lastOut: '' };
    const out = await outSql();
    const [items, last] = await Promise.all([balances(), out ? q(`SELECT CONVERT(CHAR(10), MAX(d), 23) AS d FROM (${out}) o`) : [{ d: null }]]);
    return { items, lastOut: str(last[0]?.d) };      // lastOut = วันส่งของล่าสุดที่เห็นในฐาน ไว้เตือนถ้ายอดจ่ายออกหยุดเข้า
  }

  /** สต๊อกการ์ด — รายการเข้า/ออกตั้งแต่นับล่าสุด + ประวัติการนับ */
  async function readStockItem(code) {
    const key = itemKey(code);
    if (!key) throw bad('ไม่ได้ระบุรหัสสินค้า');
    if (!(await ready())) return { item: null, moves: [], counts: [] };
    const [item] = await balances(code);
    const out = await outSql();
    const counts = (await q(`SELECT TOP 30 CONVERT(CHAR(10), count_date, 23) AS d, qty, note, by_who, CONVERT(VARCHAR(16), at, 120) AS at
      FROM dbo.po_stock_count WHERE item_key = @key ORDER BY count_date DESC, count_id DESC`, { key }))
      .map((r) => ({ date: str(r.d), qty: Number(r.qty), note: str(r.note), by: str(r.by_who), at: str(r.at) }));
    if (!item) return { item: null, moves: [], counts };
    const moves = (await q(`SELECT TOP 300 CONVERT(CHAR(10), m.d, 23) AS d, m.kind, m.ref, m.who, m.qty FROM (
        SELECT x.d, 'in' AS kind, CAST(x.gr_no AS NVARCHAR(50)) AS ref, CAST(x.vendor_name AS NVARCHAR(200)) AS who, x.qty FROM (${IN_SQL}) x WHERE x.item_key = @key
        ${out ? `UNION ALL SELECT x.d, 'out', CAST(x.doc_no AS NVARCHAR(50)), CAST(x.branch AS NVARCHAR(200)), x.qty FROM (${out}) x WHERE x.item_key = @key` : ''}
      ) m WHERE m.d > CONVERT(DATE, @since, 23) ORDER BY m.d DESC, m.kind, m.ref`, { key, since: item.since }))
      .map((r) => ({ date: str(r.d), kind: str(r.kind), ref: str(r.ref), who: str(r.who), qty: Number(r.qty) }));
    return { item, moves, counts };
  }

  /** ยอดนับ ณ สิ้นวัน { date, note, items: [{ code, name, unit, qty }], by } — ตัวตั้งใหม่ของคงเหลือ */
  async function saveStockCount(body) {
    const date = str(body?.date);
    if (!isDate(date)) throw bad('วันที่นับไม่ถูกต้อง');
    if (!Array.isArray(body.items) || !body.items.length) throw bad('ใส่ยอดที่นับอย่างน้อย 1 รายการ');
    if (body.items.length > 200) throw bad('บันทึกได้ครั้งละไม่เกิน 200 รายการ');
    const seen = new Set();
    const list = body.items.map((x) => {
      const code = cut(x?.code, 50); const key = itemKey(code); const name = cut(x?.name, 300) || code;
      if (!key) throw bad('มีรายการที่ไม่มีรหัสสินค้า');
      if (seen.has(key)) throw bad(`${name} ซ้ำกัน`);
      seen.add(key);
      if (str(x.qty) === '' || !Number.isFinite(Number(x.qty))) throw bad(`ใส่ยอดที่นับของ ${name}`);
      return { key, code, name, unit: cut(x.unit, 50) || null, qty: amount(x.qty, `ยอดของ ${name} `) };
    });
    const note = cut(body.note, 500) || null; const by = who(body);
    await ensure();
    return write(async (tx) => {
      const [{ late }] = await q(`SELECT CASE WHEN CONVERT(DATE, @date, 23) > ${TODAY} THEN 1 ELSE 0 END AS late`, { date }, tx);
      if (late) throw bad('วันที่นับต้องไม่เกินวันนี้');
      for (const x of list) {
        await q(`INSERT INTO dbo.po_stock_count (item_key, item_code, item_name, unit, count_date, qty, note, by_who)
          VALUES (@key, @code, @name, @unit, CONVERT(DATE, @date, 23), @qty, @note, @by)`, { ...x, date, note, by }, tx);
      }
      return { saved: list.length };
    });
  }

  return { readStock, readStockItem, actions: { saveStockCount } };
}
