// ใบสั่งซื้อ PO · บริษัทผู้ขาย · ราคาซื้อของแต่ละรหัส (InventoryNarai.dbo.po_*)
//
//   GET  /api/purchase?view=base | orders&from=&to= | po&id= | vendor&id= | item&code= | receipts&from=&to= | receipt&id= | stock | stockItem&code=
//   POST /api/purchase  { action, ... }
//        savePo · stepPo · savePoVendor · importPoVendors · savePoItemSources · savePoSetting · checkReceipt · savePoPlace · stepPoPlace
//
// ทางไปถึงฐาน: ต่อ SQL ตรงก่อน ไม่ติดถอยไป host API /sheets/* (lib/sheetsSource.js)
// สิทธิ์: ทุกอย่างต้องมีเมนู purchaseOrder
import { readPurchase, writePurchase, sqlRoute } from '../../lib/sheetsSource';
import { sessionFromRequest } from '../../lib/authToken';
import { hasPerm } from '../../lib/permissions';

export const config = { maxDuration: 60 };

const ACTIONS = ['savePo', 'stepPo', 'savePoVendor', 'importPoVendors', 'savePoItemSources', 'savePoSetting', 'checkReceipt', 'savePoPlace', 'stepPoPlace'];

function hintOf(message) {
  if (/unknown action|ตอบไม่ใช่ JSON/i.test(message)) return 'ที่เครื่องออฟฟิศรัน update-api.bat ก่อน แล้วลองใหม่';
  if (/CREATE TABLE permission|do not have permissions/i.test(message)) return 'login ของฐานสร้างตารางไม่ได้ — รัน docs/schema-purchase.sql ด้วย sa ครั้งเดียว';
  if (/x-api-key|WRITE_KEY/i.test(message)) return 'กุญแจ SHEETS_WRITE_KEY (หรือ QCRD_WRITE_KEY) ของเว็บกับ host-server ไม่ตรงกัน';
  return undefined;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (!['GET', 'POST'].includes(req.method)) {
      res.setHeader('Allow', 'GET, POST');
      return res.status(405).json({ status: 'error', message: 'GET หรือ POST เท่านั้น' });
    }
    // ไม่มี session = ปิดด่านล็อกอินไว้ด้วย AUTH_DISABLED (middleware กันไว้แล้วในกรณีปกติ)
    const me = await sessionFromRequest(req);
    const deny = (message) => res.status(403).json({ status: 'error', message });
    if (me && !hasPerm(me, 'purchaseOrder')) return deny('บัญชีนี้ไม่มีสิทธิ์เปิดหน้าใบสั่งซื้อ');

    if (req.method === 'GET') {
      const { view, from, to, id, code } = req.query;
      const query = Object.fromEntries(Object.entries({ view, from, to, id, code }).filter(([, v]) => typeof v === 'string'));
      return res.status(200).json({ status: 'success', data: await readPurchase(query) });
    }

    const { action, ...body } = req.body || {};
    if (!ACTIONS.includes(action)) return res.status(400).json({ status: 'error', message: 'ไม่รู้จักคำสั่งนี้' });
    const data = await writePurchase(action, { ...body, by: me?.displayName || me?.username || '' });
    return res.status(200).json({ status: 'success', data });
  } catch (err) {
    const message = err?.message || 'ทำรายการไม่สำเร็จ';
    if (!err?.badRequest) console.error('purchase error:', message);
    return res.status(err?.badRequest ? 400 : 500).json({ status: 'error', message, hint: hintOf(message), route: sqlRoute() });
  }
}
