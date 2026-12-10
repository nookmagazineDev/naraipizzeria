// ใบเบิกที่สาขากดยกเลิก — GET /api/plan-cancelled
//
// ตัวหลัก: SQL Server dbo.store_cancelled_doc (ฐาน InventoryNarai) — ปุ่มยกเลิกของแอปสาขาเขียนลงที่นี่
//   อ่านผ่าน lib/sheetsSource.js (ต่อ SQL ตรง ไม่ติดค่อยถอยไป host API /sheets/plan-cancelled)
//
// ของเก่า: ชีท "ยกเลิกใบเบิก" ที่ Apps Script ของแอปสาขาเคยจดไว้ก่อนย้ายมา SQL
//   อ่านมารวมด้วย (คีย์ซ้ำ = ยึดของ SQL) จนกว่าจะ import ชีทเข้าตารางครบ
//   (narai-storefct: node scripts/import-store-sql.mjs ยกเลิกใบเบิก) แล้วค่อยตัดส่วนนี้ทิ้ง
//   อ่านชีทไม่ได้ไม่ถือว่าพัง — แค่แนบ warning
//
// ที่มาทั้งหมดดู lib/planCancelled.js
import { callGas } from '../../lib/sheetsSheet.mjs';
import { readPlanCancelled } from '../../lib/sheetsSource';
import { cancelKey, normOrderNo, splitCancelKey } from '../../lib/planCancelled';

// ตัวเดียวกับ SCRIPT_URL ใน src/services/api.js ของแอปสาขา
const BRANCH_GAS_URL =
  process.env.BRANCH_GAS_URL ||
  'https://script.google.com/macros/s/AKfycbwsGv4sz5ljPtdq347Y8zKaDP9FCLKAKKUNCPY5tarhAiAYz8RZdrC_nltVTeT0WWIXjA/exec';

const str = v => (v === null || v === undefined ? '' : String(v).trim());

const entry = (branch, orderNo, extra = {}) => ({
  key: cancelKey(branch, orderNo),
  branch: str(branch).toUpperCase(),
  orderNo: normOrderNo(orderNo),
  orderDate: '', deldate: '', itemCount: '', recorder: '', cancelledAt: '',
  ...extra,
});

/** ตาราง SQL — doc_no รูป "IPR-2258" */
async function readSql() {
  const rows = await readPlanCancelled();
  return rows
    .map(r => {
      const k = splitCancelKey(r.docNo);
      if (!k) return null;
      return entry(k.branch, k.orderNo, {
        orderDate: r.orderDate, deldate: r.delDate, itemCount: String(r.itemCount || ''),
        recorder: r.recorder, cancelledAt: r.cancelledAt, from: 'sql',
      });
    })
    .filter(Boolean);
}

/** ชีทเก่าผ่าน Apps Script — action ใหม่ได้ครบทุกช่อง · Apps Script เวอร์ชันเก่าได้แค่คีย์ */
async function readSheet() {
  try {
    const data = await callGas(BRANCH_GAS_URL, { action: 'getCancelledOrders' }, { timeoutMs: 30000 });
    if (!Array.isArray(data)) throw new Error('รูปแบบข้อมูลไม่ถูกต้อง');
    return data
      .filter(r => str(r.branch) && str(r.orderNo))
      .map(r => entry(r.branch, r.orderNo, {
        orderDate: str(r.orderDate), deldate: str(r.deldate), itemCount: str(r.itemCount),
        recorder: str(r.recorder), cancelledAt: str(r.cancelledAt), from: 'sheet',
      }));
  } catch (err) {
    if (!/Invalid action/i.test(err.message)) throw err;
    const data = await callGas(BRANCH_GAS_URL, { action: 'getPendingOrderStatus' }, { timeoutMs: 30000 });
    return [...new Set(data?.cancelled || [])]
      .map(splitCancelKey).filter(Boolean)
      .map(k => entry(k.branch, k.orderNo, { from: 'sheet' }));
  }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const [sqlRes, sheetRes] = await Promise.allSettled([readSql(), readSheet()]);

  if (sqlRes.status === 'rejected' && sheetRes.status === 'rejected') {
    console.error('plan-cancelled:', sqlRes.reason?.message, '/', sheetRes.reason?.message);
    return res.status(502).json({
      status: 'error',
      message: `อ่านรายการใบที่ยกเลิกไม่ได้ — SQL: ${sqlRes.reason?.message} · ชีทเก่า: ${sheetRes.reason?.message}`,
    });
  }

  // SQL ก่อน แล้วเติมของเก่าจากชีทเฉพาะคีย์ที่ SQL ยังไม่มี
  const byKey = new Map();
  (sqlRes.status === 'fulfilled' ? sqlRes.value : []).forEach(r => byKey.set(r.key, r));
  let sheetOnly = 0;
  // แถวทดสอบในชีท (เช่น "CRM-99999-test") ไม่ใช่ใบจริง — เอาเฉพาะเลขที่เป็นตัวเลข
  (sheetRes.status === 'fulfilled' ? sheetRes.value : []).filter(r => /^\d+$/.test(r.orderNo)).forEach(r => {
    if (!byKey.has(r.key)) { byKey.set(r.key, r); sheetOnly++; }
  });

  const warnings = [];
  if (sqlRes.status === 'rejected') {
    console.error('plan-cancelled: อ่าน SQL ไม่ได้:', sqlRes.reason?.message);
    warnings.push(`อ่านตาราง SQL ไม่ได้ (${sqlRes.reason?.message}) — ใบที่ยกเลิกหลังย้ายมา SQL อาจยังถูกนับอยู่`);
  }
  if (sheetRes.status === 'rejected') {
    console.warn('plan-cancelled: อ่านชีทเก่าไม่ได้:', sheetRes.reason?.message);
  }

  return res.status(200).json({
    status: 'success',
    source: sqlRes.status === 'fulfilled' ? 'sql' : 'sheet',
    sheetOnly,
    data: [...byKey.values()],
    warning: warnings.join(' · '),
  });
}
