// ตรรกะฝั่ง SQL ของ "ใบเบิกที่สาขากดยกเลิก" (ฐาน InventoryNarai — ตาราง dbo.store_cancelled_doc)
//
// ใครเขียน: แอปสาขา (Narai-branch) ปุ่ม ✕ ในหน้า "ใบเบิกที่ยังไม่ได้รับของ" → office-server
//   action cancelPendingOrder (office-server/storework.js) — เดิมจดลงชีท "ยกเลิกใบเบิก" ผ่าน Apps Script
// ใครอ่าน: หน้า จัดซื้อ › แพลนสินค้า (pages/api/plan-cancelled.js) และแอปโกดัง narai-storefct
//
// doc_no เป็น "รหัสสาขาตัวใหญ่-เลขที่ใบ" เช่น IPR-2258 (รูปเดียวกับที่ storefct ใช้)
//
// แนวเดียวกับ lib/uniformSql.mjs — ไฟล์นี้ไม่รู้ว่า "ต่อฐานยังไง" รับตัวยิง query (q) เข้ามา
//   lib/sheetsSource.js      ฝั่งเว็บที่ต่อ SQL ตรง (pool ใน lib/qcrdPool.js)
//   host-server/sheets-db.js ฝั่งเครื่องออฟฟิศ ที่เปิดเป็น /sheets/plan-cancelled ให้เรียกผ่าน tunnel
// ห้าม import ไฟล์ .js ของโปรเจกต์นี้ (node ใน host-server มองเป็น CommonJS แล้ว import ไม่ได้)

export const CANCELLED_TABLE = 'dbo.store_cancelled_doc';

const str = (v) => (v === null || v === undefined ? '' : String(v).trim());

export function createPlanCancelled({ q }) {
  /** ทุกใบที่ยกเลิก — ตารางเล็ก (แถวละใบ) ดึงทั้งก้อนได้ */
  async function readCancelledDocs() {
    const rows = await q(
      `SELECT doc_no, branch,
              CONVERT(NVARCHAR(10), order_date, 23) AS order_date,
              CONVERT(NVARCHAR(10), del_date, 23) AS del_date,
              item_count, recorder,
              CONVERT(NVARCHAR(19), cancelled_at, 120) AS cancelled_at,
              source
         FROM ${CANCELLED_TABLE}`
    );
    return rows.map((r) => ({
      docNo: str(r.doc_no),
      branch: str(r.branch),
      orderDate: r.order_date || '',
      delDate: r.del_date || '',
      itemCount: Number(r.item_count) || 0,
      recorder: str(r.recorder),
      cancelledAt: r.cancelled_at || '',
      source: str(r.source),
    }));
  }

  return { readCancelledDocs };
}
