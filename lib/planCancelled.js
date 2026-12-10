// ใบเบิกที่สาขากดยกเลิก — ใช้ตัดออกจากหน้า จัดซื้อ › แพลนสินค้า
//
// ที่มา: แอปสาขา (nookmagazineDev/Narai-branch) หน้านับสต๊อก → "ใบเบิกที่ยังไม่ได้รับของ" → ปุ่ม ✕
//   ปุ่มนั้นเรียก Apps Script action cancelPendingOrder ซึ่ง "แค่จด" ลงชีท ยกเลิกใบเบิก
//   (สเปรดชีต 1bxohT8wK4ySAJgqGHEg9JHp0KJJKG7SVUEhJksBgBSI แท็บ gid=1431574396)
//   ใบสั่งจริงใน POS (myfbdata.orderd) ไม่ได้ถูกลบ หน้าแพลนที่อ่าน POS ตรงจึงยังเห็นใบนั้นอยู่
//   หน้าแพลนจึงต้องรู้รายชื่อใบที่ยกเลิกแล้วตัดออกเอง
//
// ไฟล์นี้ใช้ทั้งฝั่งเบราว์เซอร์และฝั่งเซิร์ฟเวอร์ — ห้าม import โมดูลของ Node
// ตัวอ่านจาก Apps Script อยู่ที่ pages/api/plan-cancelled.js

const str = v => (v === null || v === undefined ? '' : String(v).trim());

/** เลขที่ใบเบิกให้อยู่รูปเดียวกัน: ชีทอาจเก็บเป็นตัวเลข (2258 / "2258.0") ส่วน POS ส่งมาเป็นข้อความ */
export const normOrderNo = v => str(v).replace(/^'/, '').replace(/\.0+$/, '').replace(/^0+(?=\d)/, '');

/**
 * คีย์ "สาขา-เลขที่ใบ" (ตัวพิมพ์เล็ก) — รูปเดียวกับที่แอปสาขาใช้เช็คสถานะ "ยกเลิกแล้ว"
 * สาขาในชีทคือรหัสสาขาที่ผู้ใช้สาขาล็อกอิน (เช่น IPR) ตรงกับ branch ของแถวใบสั่งในหน้าแพลน
 */
export const cancelKey = (branch, orderNo) => `${str(branch).toLowerCase()}-${normOrderNo(orderNo)}`;

/** แยกคีย์ "ipr-2258" กลับเป็นสาขา/เลขที่ — ตัดที่ขีดตัวสุดท้าย เผื่อชื่อสาขามีขีด */
export function splitCancelKey(key) {
  const s = str(key);
  const i = s.lastIndexOf('-');
  if (i <= 0) return null;
  return { branch: s.slice(0, i).toUpperCase(), orderNo: normOrderNo(s.slice(i + 1)) };
}
