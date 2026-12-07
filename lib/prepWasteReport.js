// รายงาน "การเตรียมกับทิ้ง" (เมนู QC/RD) — ทะเบียนโต๊ะที่ใช้ เก็บไว้ที่เดียว
// ใช้ร่วมกันทั้ง /api/prep-waste-report (คัดแถวจาก POS) และ components/QcRdPrepWaste.jsx (แสดงผล)
//
// สาขาร้านข้าน้อยขอชาบูคีย์ของที่ "ไม่ได้ขาย" ลง POS เป็นโต๊ะพิเศษ
//   โต๊ะ 500 = เตรียมของ (เช่น สไลซ์เนื้อ/หมู เตรียมผัก)
//   โต๊ะ 600 = ทิ้ง (ของเสีย/หมดอายุ/ตกพื้น)
// ทั้งสองโต๊ะไม่ใช่ยอดขายจริง — โต๊ะ 600 ถูกตัดออกจากยอดใช้ที่ lib/usageRules.js อยู่แล้ว
//
// จะเพิ่ม/เปลี่ยนเลขโต๊ะ แก้ที่ PREP_WASTE_TABLES ที่เดียว ทั้ง API และหน้าเว็บตามทันที

export const PREP_WASTE_TABLES = [
  { table: 500, kind: 'prep', label: 'เตรียม' },
  { table: 600, kind: 'waste', label: 'ทิ้ง' },
];

export const KINDS = PREP_WASTE_TABLES.map(t => t.kind);

/** เลขโต๊ะ -> { kind, label } (ไม่ใช่โต๊ะในทะเบียน = undefined) */
export const tableInfo = tableID => {
  const n = parseInt(String(tableID ?? '').trim(), 10);
  return PREP_WASTE_TABLES.find(t => t.table === n);
};

export const kindLabel = kind => PREP_WASTE_TABLES.find(t => t.kind === kind)?.label || kind;
export const kindTable = kind => PREP_WASTE_TABLES.find(t => t.kind === kind)?.table;

/** ตัด .0 ท้าย + 0 นำหน้า ให้รหัสจาก POS จับคู่กันได้ (แบบเดียวกับ lib/usageRules.js) */
export const normCode = id => String(id ?? '').trim().replace(/\.0+$/, '').replace(/^0+/, '');

// ── หน้า ACC › รายละเอียดรายการ: แยกแถวเป็น ขาย / เตรียม / ทิ้ง ──
// NaraiPos = เลขโต๊ะในทะเบียนด้านบน (500 เตรียม · 600 ทิ้ง)
// HumLaiPOS (source: 'humlai') = ชื่อโต๊ะ — สาขาตั้งโต๊ะชื่อ "เตรียม" / "ทิ้ง" ไว้คีย์ของที่ไม่ได้ขาย
export const HUMLAI_TABLE_KINDS = [
  { kind: 'prep', test: /เตรียม/ },
  { kind: 'waste', test: /ทิ้ง/ },
];

/** 'sale' | 'prep' | 'waste' ของแถวรายการ (Ctrans / HumLai ctran) */
export const detailKind = row => {
  const tid = row?.tableID ?? row?.TableID;
  if (row?.source === 'humlai') {
    const name = String(tid ?? '').trim();
    return HUMLAI_TABLE_KINDS.find(k => k.test.test(name))?.kind || 'sale';
  }
  return tableInfo(tid)?.kind || 'sale';
};

export const DETAIL_KIND_LABEL = { sale: 'ขาย', prep: 'เตรียม', waste: 'ทิ้ง' };

/** "HH:MM" ของเวลาในแถว ('2026-12-06 18:42:11' / ISO) — ไม่มีเวลา = '' */
export const hhmmOf = t => {
  const m = /[ T](\d{1,2}):(\d{2})/.exec(String(t || ''));
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : '';
};

/**
 * อยู่ในช่วงเวลาของวันไหม (รวมนาทีปลายทาง) — from > to = ข้ามเที่ยงคืน เช่น 22:00–02:00
 * ไม่ได้ตั้งทั้งสองช่อง = ผ่านทุกแถว · ตั้งช่องเดียว = เปิดปลายอีกด้าน
 */
export const inTimeRange = (hhmm, from, to) => {
  if (!from && !to) return true;
  if (!hhmm) return false;
  const f = from || '00:00';
  const t = to || '23:59';
  return f <= t ? hhmm >= f && hhmm <= t : hhmm >= f || hhmm <= t;
};
