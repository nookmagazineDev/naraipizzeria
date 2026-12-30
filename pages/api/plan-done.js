// วันที่ส่งที่แพลนไปแล้ว ของหน้า จัดซื้อ › แพลนสินค้า — ใช้ร่วมกันทุกเครื่อง (InventoryNarai.dbo.plan_done_date)
//
//   GET  /api/plan-done  → { data: [{ date, asOf, by, at }] }
//   POST /api/plan-done  { action: 'mark', dates: [{ date, asOf }] } | { action: 'unmark', dates: ['YYYY-MM-DD'] }
//
// ทางไปถึงฐาน: ต่อ SQL ตรงก่อน ไม่ติดถอยไป host API /sheets/* (lib/sheetsSource.js)
import { readPlanDone, writePlanDone, sqlRoute } from '../../lib/sheetsSource';
import { sessionFromRequest } from '../../lib/authToken';
import { hasPerm } from '../../lib/permissions';

export const config = { maxDuration: 30 };

function hintOf(message) {
  if (/unknown action|ตอบไม่ใช่ JSON/i.test(message)) return 'ที่เครื่องออฟฟิศรัน update-api.bat ก่อน แล้วลองใหม่';
  if (/CREATE TABLE permission/i.test(message)) return 'login ของฐานสร้างตารางไม่ได้ — รัน docs/schema-plan-done.sql ด้วย sa ครั้งเดียว';
  if (/x-api-key|WRITE_KEY/i.test(message)) return 'กุญแจเขียน SHEETS_WRITE_KEY (หรือ QCRD_WRITE_KEY) ของเว็บกับ host-server ไม่ตรงกัน';
  return undefined;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.method === 'GET') return res.status(200).json({ status: 'success', data: await readPlanDone() });
    if (req.method === 'POST') {
      // มีผลกับยอดของทุกเครื่อง จึงเช็กสิทธิ์เมนูซ้ำที่นี่ (ไม่มี session = ปิดด่านล็อกอินไว้ด้วย AUTH_DISABLED)
      const me = await sessionFromRequest(req);
      if (me && !hasPerm(me, 'planList')) {
        return res.status(403).json({ status: 'error', message: 'บัญชีนี้ไม่มีสิทธิ์แก้หน้าแพลนสินค้า' });
      }
      const { action, dates } = req.body || {};
      const command = { mark: 'savePlanDone', unmark: 'removePlanDone' }[action];
      if (!command) return res.status(400).json({ status: 'error', message: 'action ต้องเป็น mark หรือ unmark' });
      await writePlanDone(command, { dates, by: me?.displayName || me?.username || '' });
      return res.status(200).json({ status: 'success', data: await readPlanDone() });
    }
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ status: 'error', message: 'GET หรือ POST เท่านั้น' });
  } catch (err) {
    const message = err?.message || 'ทำรายการไม่สำเร็จ';
    console.error('plan-done error:', message);
    return res.status(err?.badRequest ? 400 : 500).json({ status: 'error', message, hint: hintOf(message), route: sqlRoute() });
  }
}
