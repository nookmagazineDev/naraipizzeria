// ค่าตั้งของ QC/RD › แพลนเตรียมข้าวมันไก่ — ใช้ร่วมกันทุกเครื่อง (InventoryNarai.dbo.chicken_plan_setting)
//
//   GET  /api/chicken-plan-settings?outlet=601
//        → { data: { settings: { 'menus.hainan.boiled': 110, … }, excluded: ['2026-12-03', …], lastEdit } }
//        settings มีเฉพาะช่องที่ต่างจากค่าตั้งต้นใน lib/chickenPlan.js
//   POST /api/chicken-plan-settings { scope: 'settings' | 'excluded:<outlet>', items: { ช่อง: ตัวเลข | null }, reset? }
//
// ทางไปถึงฐาน: ต่อ SQL ตรงก่อน ไม่ติดถอยไป host API /sheets/* (lib/sheetsSource.js)
import { readChickenPlanSettings, saveChickenPlanSettings, sqlRoute } from '../../lib/sheetsSource';
import { sessionFromRequest } from '../../lib/authToken';
import { hasPerm } from '../../lib/permissions';

export const config = { maxDuration: 30 };

function hintOf(message) {
  if (/unknown action|ตอบไม่ใช่ JSON/i.test(message)) return 'ที่เครื่องออฟฟิศรัน update-api.bat ก่อน แล้วลองใหม่';
  if (/CREATE TABLE permission/i.test(message)) return 'login ของฐานสร้างตารางไม่ได้ — รัน docs/schema-chicken-plan.sql ด้วย sa ครั้งเดียว';
  if (/x-api-key|WRITE_KEY/i.test(message)) return 'กุญแจเขียน SHEETS_WRITE_KEY (หรือ QCRD_WRITE_KEY) ของเว็บกับ host-server ไม่ตรงกัน';
  return undefined;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.method === 'GET') {
      const data = await readChickenPlanSettings({ outlet: String(req.query.outlet || '') });
      return res.status(200).json({ status: 'success', data });
    }
    if (req.method === 'POST') {
      // ค่านี้มีผลกับทุกเครื่อง จึงเช็กสิทธิ์เมนูซ้ำที่นี่ (ไม่มี session = ปิดด่านล็อกอินไว้ด้วย AUTH_DISABLED)
      const me = await sessionFromRequest(req);
      if (me && !hasPerm(me, 'qcrdChickenPlan')) {
        return res.status(403).json({ status: 'error', message: 'บัญชีนี้ไม่มีสิทธิ์แก้ค่าตั้งของเมนูนี้' });
      }
      const { scope, items, reset } = req.body || {};
      const data = await saveChickenPlanSettings({
        scope, items: items || {}, reset: reset === true, updatedBy: me?.displayName || me?.username || '',
      });
      return res.status(200).json({ status: 'success', data });
    }
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ status: 'error', message: 'GET หรือ POST เท่านั้น' });
  } catch (err) {
    const message = err?.message || 'ทำรายการไม่สำเร็จ';
    console.error('chicken-plan-settings error:', message);
    return res.status(err?.badRequest ? 400 : 502).json({ status: 'error', message, hint: hintOf(message), route: sqlRoute() });
  }
}
