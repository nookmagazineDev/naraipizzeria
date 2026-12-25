// ทะเบียนไอเทมหมวดแพลน — อ่าน/เขียนตาราง InventoryNarai.dbo.plan_item
//
//   GET  /api/plan-items   -> รายชื่อรหัสสินค้าที่นับเป็นหมวดแพลน
//   POST /api/plan-items   -> { action: 'saveItem' | 'saveItems' | 'deleteItem' | 'createTable', ... }
//
// ตารางนี้เก็บแค่ "รายชื่อรหัส" ไม่ได้เก็บยอดสั่ง — ยอดสั่งอ่านสดจาก POS ทุกครั้ง (lib/planLive.js)
//
// ทางไปถึงฐาน (เลือกใน lib/sheetsSource.js เหมือนทะเบียนสาขา): ต่อ SQL ตรงก่อน ต่อไม่ติดถอยไป
// host API ที่เครื่องออฟฟิศ (/sheets/plan-item, /sheets/save — ฝั่งเขียนต้องมี SHEETS_WRITE_KEY/QCRD_WRITE_KEY)
// เดิมต่อตรงทางเดียว พอพอร์ต SQL ไม่ได้เปิดออกเน็ตจึงขึ้น "Failed to connect ... in 2500ms" แล้วเพิ่มอะไรไม่ได้เลย
//
// ⭐ ฝั่งอ่านห้ามพัง — หน้าแพลนสินค้ากรองหมวดด้วยรายชื่อชุดนี้ ต่อฐานไม่ได้/ยังไม่ได้สร้างตาราง
//    = ถอยไปใช้รายชื่อสำรองใน lib/planItems.js แล้วแนบ warning ไม่ใช่ตอบ error ทิ้งหน้าให้ว่าง
import { hasDirectDb, readPlanItems, writePlanItems, sqlRoute } from '../../lib/sheetsSource';
import { PLAN_ITEMS, STATUS_ACTIVE, normItemCode, validateItemCode } from '../../lib/planItems';

export const config = { maxDuration: 60 };

const str = (v) => (v === null || v === undefined ? '' : String(v).trim());

/** รายชื่อสำรองในรูปแบบเดียวกับที่อ่านจากฐาน — ใช้เป็นรายการตั้งต้นตอนตารางยังว่างด้วย */
const fallbackRows = () =>
  PLAN_ITEMS.map((it, i) => ({
    code: normItemCode(it.code), name: it.name || '',
    status: STATUS_ACTIVE, note: '', sortOrder: i + 1,
  }));

const isMissingTable = (msg) => /Invalid object name .*plan_item/i.test(msg || '');
const sortItems = (list) =>
  [...list].sort((a, b) => (a.sortOrder - b.sortOrder) || a.code.localeCompare(b.code));

const canWrite = () =>
  hasDirectDb() || Boolean(process.env.SHEETS_WRITE_KEY || process.env.QCRD_WRITE_KEY);

/** แปลง error ที่ผู้ใช้แก้เองได้ ให้เป็นข้อความที่บอกวิธีแก้ */
function explain(err) {
  const msg = err?.message || String(err);
  if (/unknown action/i.test(msg)) {
    return 'host-server ที่เครื่องออฟฟิศยังเป็นรุ่นเก่า — รัน update-api.bat ที่เครื่องออฟฟิศแล้วลองใหม่';
  }
  if (/CREATE TABLE permission denied/i.test(msg)) {
    return `สร้างตารางทะเบียนหมวดแพลนไม่ได้ (${msg}) — รัน docs/schema-plan-item.sql ที่เครื่องออฟฟิศครั้งเดียว`;
  }
  return msg;
}

/** action จากหน้าเว็บ -> [action ฝั่ง SQL, ข้อมูล] */
function toCommand(action, body) {
  const seed = fallbackRows();
  if (action === 'createTable') return ['createPlanItemTable', { seed }];
  if (action === 'deleteItem') return ['deletePlanItem', { code: str(body.code), seed }];
  if (action === 'saveItem' || action === 'saveItems') {
    const items = action === 'saveItem' ? [body] : body.items;
    if (!Array.isArray(items) || !items.length) throw new Error('ไม่มีรายการให้บันทึก');
    for (const it of items) {
      const bad = validateItemCode(it?.code);
      if (bad) throw new Error(`${bad}${str(it?.code) ? ` (${str(it.code)})` : ''}`);
    }
    return ['savePlanItems', {
      items: items.map((it) => ({
        code: normItemCode(it.code), name: str(it.name), status: str(it.status),
        note: str(it.note), sortOrder: Number(it.sortOrder) || 0,
      })),
      seed,
    }];
  }
  throw new Error(`ไม่รู้จักคำสั่ง ${action || '(ว่าง)'}`);
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'GET') {
    const fallback = (tableReady, warning) => res.status(200).json({
      status: 'success', source: 'fallback', tableReady, canWrite: canWrite(), data: fallbackRows(), warning,
    });
    try {
      const data = sortItems(await readPlanItems());
      // ตารางว่าง (เพิ่งสร้างแต่ยังไม่ได้หยอด) ให้ถอยไปใช้รายชื่อสำรอง ไม่งั้นหน้าแพลนจะโล่ง
      if (!data.length) {
        return fallback(true, 'ตารางทะเบียนหมวดแพลนยังว่าง — แสดงรายชื่อสำรองไปก่อน เพิ่มรายการได้เลย ระบบจะเก็บรายชื่อชุดนี้ลงฐานให้ด้วย');
      }
      return res.status(200).json({
        status: 'success', source: 'sql', target: sqlRoute(), tableReady: true, canWrite: canWrite(), data,
      });
    } catch (err) {
      console.error('plan-items: อ่านทะเบียนหมวดแพลนไม่ได้:', err.message);
      return fallback(false, isMissingTable(err.message)
        ? 'ยังไม่ได้สร้างตารางทะเบียนหมวดแพลน — แสดงรายชื่อสำรองไปก่อน เพิ่มรายการได้เลย ระบบจะสร้างตารางและเก็บรายชื่อชุดนี้ลงฐานให้'
        : `อ่านทะเบียนหมวดแพลนจากฐานไม่ได้ (${err.message}) — แสดงรายชื่อสำรองที่ฝังไว้ในโค้ดแทน`);
    }
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ status: 'error', message: 'GET หรือ POST เท่านั้น' });
  }

  const body = typeof req.body === 'string'
    ? (() => { try { return JSON.parse(req.body || '{}'); } catch { return {}; } })()
    : (req.body || {});
  const action = str(body.action);

  try {
    const [command, payload] = toCommand(action, body);
    return res.status(200).json({ status: 'success', data: await writePlanItems(command, payload) });
  } catch (err) {
    console.error(`plan-items: ${action} ไม่สำเร็จ:`, err.message);
    // คืน 200 พร้อม status:'error' เหมือน /api/branches — หน้าเว็บอ่านข้อความไปแสดงตรง ๆ
    return res.status(200).json({ status: 'error', message: explain(err) });
  }
}
