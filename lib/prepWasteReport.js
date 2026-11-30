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
