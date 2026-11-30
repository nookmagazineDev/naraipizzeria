// รายงาน "การเตรียมกับทิ้ง" (เมนู QC/RD) — ข้อมูลของ "สาขาเดียว" ต่อหนึ่งคำขอ (หน้าเว็บยิงทีละสาขาเป็นชุด)
//
//   GET /api/prep-waste-report?branch&outletId&startDate&endDate
//     -> { status, data: { lines: [{ date, time, kind, table, code, name, qty, value, waiter, order }] } }
//
// ที่มา = รายการขายระดับไอเทมของ POS (ctranbetweendate ตัวเดียวกับ /api/detail และ /api/scrap-report)
// คัดเฉพาะโต๊ะใน lib/prepWasteReport.js (500 เตรียม · 600 ทิ้ง) ไม่นับแถว void
// คืนเป็นรายบรรทัด (จำนวนไม่มาก — ไม่ใช่ยอดขาย) ให้หน้าเว็บรวมยอด/กดดูรายละเอียดได้เอง
import { branchOutletMap } from '../../lib/branchRegistry';
import { explainHostError } from '../../lib/directRoute';
import { tableInfo, normCode } from '../../lib/prepWasteReport';

export const config = { maxDuration: 60 };

const STORE_API = process.env.STORE_API_BASE || 'https://api.khanoykorshabu.com';
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const r3 = n => Number((Number(n) || 0).toFixed(3));

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ status: 'error', message: 'Method not allowed' });

  const { branch, startDate, endDate, outletId } = req.query;
  if (!branch || !YMD.test(startDate || '') || !YMD.test(endDate || '')) {
    return res.status(400).json({ status: 'error', message: 'ระบุสาขาและช่วงวันที่ (YYYY-MM-DD) ไม่ครบถ้วน' });
  }
  if (startDate > endDate) {
    return res.status(400).json({ status: 'error', message: 'วันที่เริ่มต้นต้องไม่เกินวันที่สิ้นสุด' });
  }
  const branchKey = String(branch).toLowerCase().trim();
  if (!/^[a-z0-9]+$/.test(branchKey)) {
    return res.status(400).json({ status: 'error', message: 'รหัสสาขาไม่ถูกต้อง' });
  }
  const oid = outletId || (await branchOutletMap())[branchKey];
  if (!oid) return res.status(400).json({ status: 'error', message: `ไม่รู้จักสาขา ${branch}` });

  const url = `${STORE_API}/ctranbetweendate?start=${startDate}&end=${endDate}&outlet=${encodeURIComponent(oid)}`;
  try {
    let r;
    try {
      r = await fetch(url, {
        cache: 'no-store',
        signal: AbortSignal.timeout(50000),
        headers: { 'ngrok-skip-browser-warning': 'true' },
      });
    } catch (err) {
      throw explainHostError(err, { base: STORE_API, timeoutMs: 50000 });
    }
    if (!r.ok) throw new Error(`host API HTTP ${r.status}`);
    const json = await r.json();
    const rows = Array.isArray(json) ? json : json.data || [];

    const lines = [];
    rows.forEach(row => {
      if (!row || row.void) return;
      const t = tableInfo(row.tableID ?? row.TableID);
      if (!t) return;
      const qty = parseFloat(row.quantity ?? row.Quantity) || 0;
      if (!qty) return;
      // วันที่ใช้ PostTime เป็นหลัก ให้ตรงกับที่ host กรองช่วงวัน (เหมือน usageDateKey ใน lib/usageRules.js)
      const stamp = String(row.postTime || row.prtOrdTime || row.startTime || '');
      const date = stamp.slice(0, 10);
      if (!YMD.test(date)) return;
      const unit = parseFloat(row.unitPrice ?? row.UnitPrice) || 0;
      lines.push({
        date,
        time: stamp.slice(11, 16),
        kind: t.kind,
        table: t.table,
        code: normCode(row.itemCode ?? row.ItemCode),
        name: String(row.nameThai ?? row.NameThai ?? row.nameEng ?? '').trim(),
        qty: r3(qty),
        // มูลค่าตามราคาขายใน POS (ของโต๊ะเตรียม/ทิ้งมักตั้งราคา 0 — ช่องนี้จึงอาจว่าง)
        value: r3(unit * qty),
        waiter: String(row.waiterName ?? '').trim(),
        order: String(row.chkCheckID ?? row.orderID ?? '').trim(),
      });
    });
    lines.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));

    return res.status(200).json({ status: 'success', data: { lines } });
  } catch (error) {
    console.error('prep-waste-report error:', error);
    return res.status(502).json({ status: 'error', message: error.message });
  }
}
