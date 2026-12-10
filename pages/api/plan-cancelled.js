// ใบเบิกที่สาขากดยกเลิก — GET /api/plan-cancelled
//
// อ่านผ่าน Apps Script ของแอปสาขา (ตัวที่เขียนชีท ยกเลิกใบเบิก อยู่แล้ว) ดูที่มาใน lib/planCancelled.js
//
// ทางหลัก: action getCancelledOrders — ได้ทุกช่อง (ผู้ยกเลิก, เวลาที่ยกเลิก, วันที่ ฯลฯ)
//   ต้องอัปเดตโค้ด Apps Script ของแอปสาขาก่อน (apps-script.js ใน nookmagazineDev/Narai-branch)
// ทางถอย: action getPendingOrderStatus ที่มีอยู่แล้ว — ได้แค่คีย์ "สาขา-เลขที่" ไม่มีชื่อ/เวลา
//   ตัดยอดได้ถูกเหมือนกัน แค่ตารางใบที่ยกเลิกจะไม่มีผู้ยกเลิก/เวลา
import { callGas } from '../../lib/sheetsSheet.mjs';
import { cancelKey, normOrderNo, splitCancelKey } from '../../lib/planCancelled';

// ตัวเดียวกับ SCRIPT_URL ใน src/services/api.js ของแอปสาขา
const BRANCH_GAS_URL =
  process.env.BRANCH_GAS_URL ||
  'https://script.google.com/macros/s/AKfycbwsGv4sz5ljPtdq347Y8zKaDP9FCLKAKKUNCPY5tarhAiAYz8RZdrC_nltVTeT0WWIXjA/exec';

const str = v => (v === null || v === undefined ? '' : String(v).trim());

async function readDetail() {
  const data = await callGas(BRANCH_GAS_URL, { action: 'getCancelledOrders' }, { timeoutMs: 30000 });
  if (!Array.isArray(data)) throw new Error('รูปแบบข้อมูลไม่ถูกต้อง');
  return data
    .map(r => ({
      key: cancelKey(r.branch, r.orderNo),
      branch: str(r.branch).toUpperCase(),
      orderNo: normOrderNo(r.orderNo),
      orderDate: str(r.orderDate),
      deldate: str(r.deldate),
      itemCount: str(r.itemCount),
      recorder: str(r.recorder),
      cancelledAt: str(r.cancelledAt),
    }))
    .filter(r => r.branch && r.orderNo);
}

async function readKeysOnly() {
  const data = await callGas(BRANCH_GAS_URL, { action: 'getPendingOrderStatus' }, { timeoutMs: 30000 });
  return [...new Set(data?.cancelled || [])]
    .map(splitCancelKey)
    .filter(Boolean)
    .map(k => ({
      key: cancelKey(k.branch, k.orderNo), branch: k.branch, orderNo: k.orderNo,
      orderDate: '', deldate: '', itemCount: '', recorder: '', cancelledAt: '',
    }));
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const data = await readDetail();
    return res.status(200).json({ status: 'success', source: 'detail', data });
  } catch (detailErr) {
    // Apps Script ยังเป็นเวอร์ชันเก่า (ตอบ Invalid action) หรือ action ใหม่พัง — ถอยไปอ่านแค่คีย์
    try {
      const data = await readKeysOnly();
      return res.status(200).json({
        status: 'success', source: 'keys', data,
        warning: /Invalid action/i.test(detailErr.message) ? '' : detailErr.message,
      });
    } catch (err) {
      console.error('plan-cancelled:', detailErr.message, '/', err.message);
      return res.status(502).json({ status: 'error', message: `อ่านรายการใบที่ยกเลิกไม่ได้: ${err.message}` });
    }
  }
}
