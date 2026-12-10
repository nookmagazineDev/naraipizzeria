// ใบเบิกที่สาขากดยกเลิก — GET /api/plan-cancelled
//
// อ่านจาก SQL Server dbo.store_cancelled_doc (ฐาน InventoryNarai) ที่เดียว — ปุ่มยกเลิกของแอปสาขาเขียนลงที่นี่
//   ผ่าน lib/sheetsSource.js (ต่อ SQL ตรง ไม่ติดค่อยถอยไป host API /sheets/plan-cancelled)
//
// เดิมอ่านชีท "ยกเลิกใบเบิก" ผ่าน Apps Script ของแอปสาขามารวมด้วย (ของที่ยกเลิกก่อนย้ายมา SQL)
// เลิกแล้ว — ประวัติในชีทย้ายเข้าตารางด้วย narai-storefct: node scripts/import-store-sql.mjs ยกเลิกใบเบิก
//
// ที่มาทั้งหมดดู lib/planCancelled.js
import { readPlanCancelled } from '../../lib/sheetsSource';
import { cancelKey, normOrderNo, splitCancelKey } from '../../lib/planCancelled';

const str = v => (v === null || v === undefined ? '' : String(v).trim());

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  let rows;
  try {
    rows = await readPlanCancelled();
  } catch (err) {
    console.error('plan-cancelled: อ่าน SQL ไม่ได้:', err?.message);
    return res.status(502).json({
      status: 'error',
      message: `อ่านรายการใบที่ยกเลิกไม่ได้ (${err?.message}) — ใบที่สาขายกเลิกอาจยังถูกนับอยู่`,
    });
  }

  const byKey = new Map();
  for (const r of rows) {
    const k = splitCancelKey(r.docNo);
    // แถวทดสอบ (เช่น "CRM-99999-test" ที่ติดมาจากชีทเก่า) ไม่ใช่ใบจริง — เอาเฉพาะเลขที่เป็นตัวเลข
    if (!k || !/^\d+$/.test(normOrderNo(k.orderNo))) continue;
    const key = cancelKey(k.branch, k.orderNo);
    if (byKey.has(key)) continue;
    byKey.set(key, {
      key,
      branch: str(k.branch).toUpperCase(),
      orderNo: normOrderNo(k.orderNo),
      orderDate: str(r.orderDate), deldate: str(r.delDate), itemCount: str(r.itemCount),
      recorder: str(r.recorder), cancelledAt: str(r.cancelledAt), from: 'sql',
    });
  }

  return res.status(200).json({
    status: 'success',
    source: 'sql',
    data: [...byKey.values()],
    warning: '',
  });
}
