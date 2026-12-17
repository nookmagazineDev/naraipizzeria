// บิล HumLai ที่ถูกยกเลิก (BillVoids) — หน้า ACC › รายงานยอดการขาย / รายละเอียดรายการ ต่อท้ายตารางแบบขีดฆ่า
//   GET /api/humlai-voided?start=YYYY-MM-DD&end=YYYY-MM-DD[&outlet=]
//   → { bills: [แถวแบบ Cpaid + billVoided/voidReason/voidedBy/voidTime], items: [แถวแบบ Ctrans · void 'V'], humlai: { ok, count, error? } }
// ต้นทางคือ host-server /humlai/voidbetweendate (lib/humlaiSql.mjs readBills/readItems โหมด voided)
// แยกจาก /api/sales · /api/detail โดยตั้งใจ — ยอดขายทุกหน้ายังไม่เห็นบิลที่ยกเลิกเหมือนเดิม
// ดึงไม่ได้ (host-server รุ่นเก่า / ฐานล่ม) = คืนว่าง + สถานะ — หน้ารายงานยังแสดงยอดขายตามปกติ
export const config = { maxDuration: 30 };

import { fetchHumlai } from '../../lib/humlaiMerge';

const STORE_API_BASE = process.env.STORE_API_BASE || 'https://api.khanoykorshabu.com';

export default async function handler(req, res) {
  const { start, end, outlet } = req.query;
  if (!start || !end) return res.status(400).json({ error: 'start and end required' });
  const { rows, status } = await fetchHumlai(STORE_API_BASE, 'void', { start, end, outlet });
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({
    bills: rows.filter(r => r.rowType === 'bill'),
    items: rows.filter(r => r.rowType === 'item'),
    humlai: status,
  });
}
