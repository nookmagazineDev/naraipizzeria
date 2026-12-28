// วันที่ส่งที่แพลนไปแล้ว — ส่วนคำนวณฝั่งหน้าเว็บ (ที่เก็บ: lib/planDoneSql.mjs)
// ไฟล์นี้ใช้ในเบราว์เซอร์ ห้าม import โมดูลของ Node

export const deliverOf = (r) => r.deliverDate || r.receiveDate || '';

/** 'YYYY-MM-DDHHMMSS' (คีย์เรียงเวลาของหน้าแพลน) -> 'YYYY-MM-DD HH:MM:SS' */
export function stampOf(key) {
  const m = /^(\d{4}-\d{2}-\d{2})(\d{0,6})/.exec(String(key || ''));
  if (!m) return '';
  const t = m[2].padEnd(6, '0');
  return `${m[1]} ${t.slice(0, 2)}:${t.slice(2, 4)}:${t.slice(4, 6)}`;
}

/** เวลาที่คีย์ล่าสุดของแต่ละวันที่ส่ง จากแถวที่โหลดอยู่ — ใช้เป็น asOf ตอนทำเครื่องหมาย */
export function latestStamps(rows, timeKey) {
  const out = {};
  for (const r of rows) {
    const d = deliverOf(r);
    const s = stampOf(timeKey(r));
    if (d && s && s > (out[d] || '')) out[d] = s;
  }
  return out;
}

/**
 * รายการที่คีย์เข้ามาหลังแพลนวันนั้นไปแล้ว — ไม่ได้อยู่ในยอดที่สั่งไป ต้องให้คนตัดสินใจ
 * planned = จำนวนของสาขา+สินค้าเดียวกันที่อยู่ในรอบแพลน (0 = ไม่มี เป็นของใหม่)
 * @param {Array} rows แถวที่นับอยู่ (ตัดใบยกเลิกและใบเก่าที่ถูกแทนออกแล้ว ยกเว้น allRows)
 * @param {Array} allRows แถวทั้งหมดที่ไม่ถูกยกเลิก ไว้หายอดเดิมที่แพลนไป
 */
export function lateLines({ rows, allRows, done, timeKey }) {
  const isLate = (r) => {
    const info = done.get(deliverOf(r));
    return Boolean(info) && stampOf(timeKey(r)) > info.asOf;
  };
  const late = rows.filter((r) => isLate(r) && r.qty > 0);
  if (!late.length) return [];
  // ยอดเดิม = ใบล่าสุดก่อนแพลนของสาขา+วัน+สินค้านั้น
  const before = new Map();
  for (const r of allRows) {
    if (!done.has(deliverOf(r)) || isLate(r) || !(r.qty > 0)) continue;
    const k = `${r.branch}|${deliverOf(r)}|${r.itemCode}`;
    const t = stampOf(timeKey(r));
    const cur = before.get(k);
    if (!cur || t > cur.t) before.set(k, { t, orderNo: r.orderNo, qty: r.qty });
    else if (cur.orderNo === r.orderNo) cur.qty += r.qty;
  }
  return late
    .map((r) => ({
      date: deliverOf(r), branch: r.branch, orderNo: r.orderNo, orderDate: r.orderDate, recordTime: r.recordTime,
      itemCode: r.itemCode, itemName: r.itemName, unit: r.unit, qty: r.qty,
      planned: before.get(`${r.branch}|${deliverOf(r)}|${r.itemCode}`)?.qty || 0,
    }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.branch.localeCompare(b.branch) || Number(a.orderNo) - Number(b.orderNo));
}
