// คีย์ใบสั่งซ้ำ → ใช้ยอดของใบล่าสุด (หน้า จัดซื้อ › แพลนสินค้า)
//
// กลุ่มเดียวกัน = สาขา + วันที่ส่ง + รหัสสินค้าเดียวกัน · ดูเป็นราย "สินค้า" ไม่ใช่ทั้งใบ
//   ใบเก่ามีสินค้าที่ใบใหม่ไม่มี (สั่งเพิ่มคนละอย่าง) สินค้านั้นยังนับอยู่
// ไม่ตัด:
//   - ใบที่รับของแล้ว (received) ของมาถึงจริง ใบที่คีย์ทีหลังจึงเป็นการสั่งเพิ่ม ไม่ใช่สั่งแทน
//   - แถวที่ใบใหม่ลงจำนวน 0 ไม่ถือเป็นใบล่าสุดของสินค้านั้น — กันยอดหายไปเงียบ ๆ
// ไฟล์นี้ใช้ในเบราว์เซอร์ ห้าม import โมดูลของ Node

/** ตัวตนของแถวใบสั่ง — ไว้กันนับซ้ำตอนรวมข้อมูลสองชุด (ตามวันที่สั่ง + ตามวันที่ส่ง) */
export const lineKey = (r) => `${r.branch}|${r.orderNo}|${r.seq}|${r.itemCode}`;

/**
 * @param {Array} rows     แถวใบสั่งที่นับอยู่ (ตัดใบที่ยกเลิกออกมาก่อนแล้ว)
 * @param {(r) => string} timeKey  คีย์เรียงเวลาที่คีย์ใบ
 * @returns {Map<string, string>} lineKey ของแถวที่ถูกแทนที่ -> เลขที่ใบล่าสุดที่มาแทน
 */
export function supersededLines(rows, timeKey) {
  const groups = new Map();
  for (const r of rows) {
    const date = r.deliverDate || r.receiveDate;
    if (!date || !r.orderNo || !(r.qty > 0)) continue;
    const k = `${r.branch}|${date}|${r.itemCode}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  // เวลาเท่ากัน/อ่านไม่ออก ใช้เลขที่ใบ (สาขาเดียวกันเลขวิ่งขึ้นตามลำดับที่คีย์)
  const newer = (a, b) =>
    timeKey(a).localeCompare(timeKey(b)) || (Number(a.orderNo) || 0) - (Number(b.orderNo) || 0);
  const out = new Map();
  for (const list of groups.values()) {
    const latest = list.reduce((a, b) => (newer(b, a) > 0 ? b : a));
    for (const r of list) {
      if (r.orderNo !== latest.orderNo && r.received !== true) out.set(lineKey(r), String(latest.orderNo));
    }
  }
  return out;
}
