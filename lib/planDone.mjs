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
 * ส่วนที่เพิ่มจากรอบที่แพลนไปแล้ว — ของวันส่งที่ทำเครื่องหมายไว้ แสดง/คำนวณ/export แค่ส่วนนี้
 *
 * นับเฉพาะใบที่คีย์หลัง asOf ของวันนั้น เทียบกับยอดเดิมของสาขา+วันส่ง+สินค้าเดียวกัน (ใบล่าสุดก่อน asOf)
 *   replace = true  (ซ้ำกันใช้ใบล่าสุด) ใบใหม่คือยอดแทนของเดิม → เพิ่ม = ใบใหม่ − ที่แพลนไว้ (ไม่ติดลบ)
 *   replace = false (รวมทุกใบ)          ใบใหม่คือสั่งเพิ่มทั้งใบ → เพิ่ม = เต็มจำนวน
 *   ของเดิมรับแล้ว (received) ใบใหม่จึงเป็นการสั่งเพิ่มทั้งใบ — กติกาเดียวกับ lib/planLatest.mjs
 *
 * @param {Array} rows    แถวที่นับอยู่ (ตัดใบยกเลิกและใบเก่าที่ถูกแทนออกแล้ว)
 * @param {Array} planned แถวที่อาจอยู่ในรอบแพลน (รวมใบที่ถูกแทน และใบที่มายกเลิกหลังแพลน — ของสั่งไปแล้ว)
 * @returns {Array<{ row, date, planned: number, ordered: number, add: number }>} row = แถวต้นทาง
 */
export function planAdditions({ rows, planned, done, timeKey, replace }) {
  const isLate = (r) => {
    const info = done.get(deliverOf(r));
    return Boolean(info) && stampOf(timeKey(r)) > info.asOf;
  };
  const groupOf = (r) => `${r.branch}|${deliverOf(r)}|${r.itemCode}`;
  const late = rows.filter((r) => r.qty > 0 && isLate(r));
  if (!late.length) return [];

  const before = new Map();
  for (const r of planned) {
    if (!done.has(deliverOf(r)) || isLate(r) || !(r.qty > 0)) continue;
    const k = groupOf(r);
    const t = stampOf(timeKey(r));
    const cur = before.get(k);
    if (cur && cur.orderNo === r.orderNo) cur.qty += r.qty;
    else if (!cur || t > cur.t || (t === cur.t && Number(r.orderNo) > Number(cur.orderNo))) {
      before.set(k, { t, orderNo: r.orderNo, qty: r.qty, received: r.received === true });
    }
  }

  const left = new Map();   // ยอดเดิมที่ยังไม่ได้หัก — สินค้าเดียวกันในใบใหม่อาจมีหลายบรรทัด หักรวมครั้งเดียว
  return late.map((row) => {
    const k = groupOf(row);
    const old = before.get(k);
    if (!left.has(k)) left.set(k, replace && old && !old.received ? old.qty : 0);
    const cut = Math.min(left.get(k), row.qty);
    left.set(k, left.get(k) - cut);
    return { row, date: deliverOf(row), planned: old ? old.qty : 0, ordered: row.qty, add: Math.round((row.qty - cut) * 1e6) / 1e6 };
  });
}
