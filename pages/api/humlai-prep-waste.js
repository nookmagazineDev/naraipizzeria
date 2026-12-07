// บันทึกการเตรียม / การทิ้ง จากหลังบ้าน HumLaiPOS (เช่น UHC) — ใช้ในหน้า ACC › รายละเอียดรายการ
//   GET /api/humlai-prep-waste?start=YYYY-MM-DD&end=YYYY-MM-DD[&outlet=]
//   → { data: [แถวแบบ Ctrans · tableID 'เตรียม'/'ทิ้ง'], humlai: { ok, count, error? } }
// ต้นทางคือ host-server /humlai/prepwastebetweendate (lib/humlaiSql.mjs readPrepWaste)
// ดึงไม่ได้ (host-server รุ่นเก่า / ฐานล่ม) = คืนแถวว่าง + สถานะ — หน้ารายละเอียดยังแสดงยอดขายตามปกติ
export const config = { maxDuration: 30 };

import { fetchHumlai } from '../../lib/humlaiMerge';

const STORE_API_BASE = process.env.STORE_API_BASE || 'https://api.khanoykorshabu.com';

export default async function handler(req, res) {
  const { start, end, outlet } = req.query;
  if (!start || !end) return res.status(400).json({ error: 'start and end required' });
  const { rows, status } = await fetchHumlai(STORE_API_BASE, 'prepwaste', { start, end, outlet });
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({ data: rows, humlai: status });
}
