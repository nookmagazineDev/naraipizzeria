// ผูกเมนู HumLaiPOS (HL…) เข้ากับเมนูเดิมของ QC/RD — หน้า QC/RD › เมนู ปุ่ม "ผูกเมนู HumLai"
//
//   GET  /api/humlai-menu-map                       เมนู HumLai ทั้งหมด + ผูกกับอะไรอยู่ + ยอดขาย 30 วัน
//   POST /api/humlai-menu-map { items: [{ hlMenuId, hlMenuName, menuCode }] }
//        menuCode ว่าง = เลิกผูก · เขียนลง InventoryNarai.dbo.humlai_menu_map
//
// อ่าน: host API /humlai/menu-map (ต่อ HumLaiPOS ด้วย login ของ HumLai — ดู host-server/humlai-db.js)
// เขียน: action saveHumlaiMenuMap ของ lib/qcrdSql.mjs ผ่าน saveQcrdSql (ต่อ SQL ตรงก่อน ไม่ได้ถอยไป host API
//        ด้วย QCRD_WRITE_KEY) — ทำงานได้ทั้งโหมดชีทและโหมด SQL เพราะตารางนี้มีบน SQL ที่เดียว
// ผูกแล้วยอดขาย UHC ในหน้า ACC จะใช้รหัสเมนูเดิม (ได้ต้นทุน/หมวดของ QC/RD) ตั้งแต่เปิดรายงานครั้งถัดไป
export const config = { maxDuration: 60 };

import { saveQcrdSql } from '../../lib/qcrdSource';
import { explainHostError } from '../../lib/directRoute';

const STORE_API_BASE = (process.env.STORE_API_BASE || 'https://api.khanoykorshabu.com').replace(/\/+$/, '');

async function readMap() {
  const url = `${STORE_API_BASE}/humlai/menu-map`;
  const res = await fetch(url, {
    cache: 'no-store',
    signal: AbortSignal.timeout(25000),
    headers: { 'ngrok-skip-browser-warning': 'true' },
  }).catch((err) => { throw explainHostError(err, { base: STORE_API_BASE, timeoutMs: 25000 }); });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); }
  catch {
    throw new Error(res.status === 404
      ? 'host-server ยังไม่มีเส้น /humlai/menu-map — ที่เครื่องออฟฟิศรัน update-api.bat'
      : `host API ตอบไม่ใช่ JSON (HTTP ${res.status}) — ตรวจว่า host-server รันอยู่ไหม`);
  }
  if (!res.ok || json.status !== 'success') throw new Error(json.message || `host API HTTP ${res.status}`);
  return json.data;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.method === 'GET') {
      return res.status(200).json({ status: 'success', data: await readMap() });
    }
    if (req.method === 'POST') {
      const body = typeof req.body === 'string'
        ? (() => { try { return JSON.parse(req.body || '{}'); } catch { return {}; } })()
        : (req.body || {});
      const items = Array.isArray(body.items) ? body.items : [];
      if (!items.length) return res.status(400).json({ status: 'error', message: 'ไม่มีรายการให้บันทึก' });
      const out = await saveQcrdSql({ action: 'saveHumlaiMenuMap', items });
      return res.status(200).json({ status: 'success', data: out?.data ?? out });
    }
    return res.status(405).json({ status: 'error', message: 'GET หรือ POST เท่านั้น' });
  } catch (err) {
    console.error('humlai-menu-map error:', err?.message);
    return res.status(200).json({ status: 'error', message: String(err?.message || err) });
  }
}
