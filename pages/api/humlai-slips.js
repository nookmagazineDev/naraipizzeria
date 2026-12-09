// ACC › ตรวจรายการโอนเงิน — สลิปโอนเงินที่ลูกค้าแนบผ่านหน้าสั่งอาหารของหำไหล (HumLai POS)
//
//   GET /api/humlai-slips?start=YYYY-MM-DD&end=YYYY-MM-DD[&outlet=]
//        → { status:'success', slips:[...], truncated, ready }
//   GET /api/humlai-slips?bill=<slipId>   → { status:'success', bill:{...}, slips:[...] }  บิลที่สลิปนั้นจ่าย
//   GET /api/humlai-slips?image=<slipId>  → รูปสลิป (image/*)
//   GET /api/humlai-slips?bills=1&start=&end=[&outlet=]  → { bills:[...] } บิลทุกใบในช่วงนั้น (ไว้กระทบยอดกับไฟล์ธนาคาร)
//        ใช้เส้นเดิม /humlai/cpaidbetweendate (ชุดเดียวกับหน้ายอดขาย) — ยอดเงินโอนของบิล = ช่อง qr
//
// ข้อมูลอยู่ที่ฐาน HumLaiPOS บนเครื่องออฟฟิศ อ่านผ่าน host-server (/humlai/slipsbetweendate, slip-bill, slip-image)
//   เบราว์เซอร์ -> /api/humlai-slips -> host API (x-api-key) -> SQL Server
// ชื่อผู้โอน + รูปสลิปเป็นข้อมูลส่วนบุคคล → ต้องมีสิทธิ์เมนู "ตรวจรายการโอนเงิน" และ host ฝั่งโน้นก็ขอกุญแจอีกชั้น
// (กุญแจชุดเดียวกับระบบเข้าสู่ระบบ AUTH_API_KEY → ไม่ตั้ง = QCRD_WRITE_KEY ไม่ต้องตั้ง env เพิ่ม)
import { sessionFromRequest } from '../../lib/authToken';
import { hasPerm } from '../../lib/permissions';
import { AUTH_API_BASE } from '../../lib/authUsers';
import { explainHostError } from '../../lib/directRoute';

export const config = { maxDuration: 60 };

const apiKey = () => process.env.AUTH_API_KEY || process.env.QCRD_WRITE_KEY || '';
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^\d{1,12}$/;

async function hostGet(pathname, timeoutMs) {
  const key = apiKey();
  if (!key) {
    throw Object.assign(new Error('ยังไม่ได้ตั้ง AUTH_API_KEY (หรือ QCRD_WRITE_KEY) บน Vercel — ดึงข้อมูลสลิปจากเครื่องออฟฟิศไม่ได้'), { status: 503 });
  }
  return fetch(`${AUTH_API_BASE}${pathname}`, {
    cache: 'no-store',
    signal: AbortSignal.timeout(timeoutMs),
    headers: { 'x-api-key': key, 'ngrok-skip-browser-warning': 'true' },
  }).catch((err) => { throw explainHostError(err, { base: AUTH_API_BASE, timeoutMs }); });
}

async function hostJson(pathname, timeoutMs = 55000) {
  const r = await hostGet(pathname, timeoutMs);
  const text = await r.text();
  let j = null;
  try { j = JSON.parse(text); } catch { /* ไม่ใช่ JSON */ }
  if (r.status === 404 && !(j && j.message)) {
    throw Object.assign(new Error('host API ยังไม่มี /humlai/slip* (HTTP 404) — เครื่องออฟฟิศรันโค้ดเก่าอยู่ ที่เครื่องนั้นสั่ง git pull แล้วรัน start-narai.ps1 -Restart'), { status: 502 });
  }
  if (!j) throw Object.assign(new Error(`host API ตอบกลับไม่ใช่ JSON (HTTP ${r.status})`), { status: 502 });
  if (!r.ok || j.status === 'error') throw Object.assign(new Error(j.message || `HTTP ${r.status}`), { status: r.status < 500 ? r.status : 502 });
  return j;
}

const STORE_API_BASE = (process.env.STORE_API_BASE || 'https://api.khanoykorshabu.com').replace(/\/+$/, '');

/** บิลของ HumLai (หน้าตาแบบ Cpaid) → เฉพาะช่องที่ใช้กระทบยอด */
async function readBills(qs) {
  const timeoutMs = 55000;
  const r = await fetch(`${STORE_API_BASE}/humlai/cpaidbetweendate?${qs}`, {
    cache: 'no-store',
    signal: AbortSignal.timeout(timeoutMs),
    headers: { 'ngrok-skip-browser-warning': 'true' },
  }).catch((err) => { throw explainHostError(err, { base: STORE_API_BASE, timeoutMs }); });
  const body = await r.json().catch(() => null);
  if (!r.ok) throw Object.assign(new Error(body?.error || body?.message || `ดึงบิลไม่ได้ (HTTP ${r.status})`), { status: 502 });
  return (Array.isArray(body?.data) ? body.data : []).map(b => ({
    outletID: b.outletID, branchCode: b.branchCode, orderNumber: b.checkID, at: b.date,
    total: Number(b.billTotal) || 0, transfer: Number(b.qr) || 0, cash: Number(b.cash) || 0,
    method: b.paidNote || '', staff: b.cashierName || '', tableNo: b.tableID || '',
  }));
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ status: 'error', message: 'รองรับเฉพาะ GET' });
  }
  const me = await sessionFromRequest(req);
  if (!me) return res.status(401).json({ status: 'error', message: 'ยังไม่ได้เข้าสู่ระบบ' });
  if (!hasPerm(me, 'transferCheck')) {
    return res.status(403).json({ status: 'error', message: 'ไม่มีสิทธิ์ดูรายการโอนเงิน (ต้องมีสิทธิ์เมนู "ตรวจรายการโอนเงิน")' });
  }

  const q = req.query || {};
  const one = (v) => String(Array.isArray(v) ? v[0] : v ?? '').trim();
  try {
    if (q.image !== undefined) {
      const id = one(q.image);
      if (!ID.test(id)) return res.status(400).json({ status: 'error', message: 'ไม่ได้ระบุสลิป' });
      const r = await hostGet(`/humlai/slip-image?id=${id}`, 30000);
      const type = r.headers.get('content-type') || '';
      if (!r.ok || !/^image\//i.test(type)) {
        let message = `ดึงรูปสลิปไม่ได้ (HTTP ${r.status})`;
        try { message = (await r.json()).message || message; } catch { /* ไม่ใช่ JSON */ }
        return res.status(r.status === 404 ? 404 : 502).json({ status: 'error', message });
      }
      res.setHeader('Content-Type', type);
      return res.status(200).send(Buffer.from(await r.arrayBuffer()));
    }
    if (q.bill !== undefined) {
      const id = one(q.bill);
      if (!ID.test(id)) return res.status(400).json({ status: 'error', message: 'ไม่ได้ระบุสลิป' });
      const j = await hostJson(`/humlai/slip-bill?id=${id}`, 30000);
      return res.status(200).json({ status: 'success', bill: j.bill, slips: j.slips || [] });
    }
    const start = one(q.start);
    const end = one(q.end);
    if (!YMD.test(start) || !YMD.test(end)) {
      return res.status(400).json({ status: 'error', message: 'ต้องมี start และ end รูปแบบ YYYY-MM-DD' });
    }
    const qs = new URLSearchParams({ start, end });
    const outlet = one(q.outlet);
    if (outlet) qs.set('outlet', outlet);
    if (q.bills !== undefined) {
      return res.status(200).json({ status: 'success', bills: await readBills(qs) });
    }
    const j = await hostJson(`/humlai/slipsbetweendate?${qs}`);
    return res.status(200).json({ status: 'success', slips: j.slips || [], truncated: !!j.truncated, ready: j.ready !== false });
  } catch (err) {
    console.error('humlai-slips API error:', err.message);
    return res.status(err.status || 502).json({ status: 'error', message: err.message });
  }
}
