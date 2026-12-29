// ใบสั่งซื้อ (PO) — กติกาที่หน้าเว็บกับฝั่งฐานข้อมูลต้องคิดตรงกัน
// (ยอดเงิน · สถานะ · ยอดที่สโตร์แก้) ใช้ทั้ง components/purchase/* และ lib/purchaseSql.mjs

// ไม่มีขั้นอนุมัติ: เปิด PO แล้วสโตร์เห็นทันที จากนั้นสถานะเลื่อนเองตามใบรับของ (settle ใน lib/receiptSql.mjs)
//   approved = เปิดใบแล้ว ยังไม่ได้รับอะไร (ชื่อในฐานตกค้างจากตอนที่ยังมีขั้นอนุมัติ)
export const PO_STATUS = {
  draft: 'ร่าง', approved: 'รอจัดส่ง', partial: 'ยังไม่ครบ', done: 'ครบแล้ว', cancelled: 'ยกเลิก',
};
export const poStatusText = (po) => (po.closed ? 'ปิดใบ ไม่ครบ' : PO_STATUS[po.status] || po.status);

/** สถานะที่นับเป็น "สั่งซื้อแล้ว" — ใช้คิดยอดซื้อและประวัติราคา */
export const ORDERED = ['approved', 'partial', 'done'];
/** สั่งแล้วแต่ของยังมาไม่ครบ */
export const OPEN = ['approved', 'partial'];

// ── สถานที่จัดส่ง (dbo.po_place — lib/placeSql.mjs) ──
/** ของที่รับที่สถานที่นั้นเข้าสต๊อกไหน */
export const PLACE_STOCK = { wh: 'คลังกลาง', kt: 'ครัวกลาง', no: 'ไม่บวกสต๊อก' };
/** ใบที่บันทึกก่อนมีหน้าสถานที่จัดส่ง ไม่ได้เก็บไว้ว่าเข้าสต๊อกไหน — ดูจากชื่อ */
export const stockByName = (name) => ({ คลังกลาง: 'wh', ครัวกลาง: 'kt' }[name] || 'no');
/** ข้อความที่พิมพ์ในใบ */
export const placeLine = (p) => [p.address, p.contact && `(ผู้รับ ${p.contact})`].filter(Boolean).join(' ');
/** ที่ใส่ไว้ให้ตอนเริ่มใช้ */
export const DEFAULT_PLACES = [
  { id: 0, name: 'คลังกลาง', address: 'สโตร์ 203 ถนนเพชรเกษม ขว.ปากคลองภาษีเจริญ', contact: '', stock: 'wh', isDefault: true, ver: 1 },
  { id: 0, name: 'ครัวกลาง', address: '', contact: '', stock: 'kt', isDefault: false, ver: 1 },
];

/** ใบรับใบนี้เข้าสต๊อกแล้วหรือยัง — กติกาจริงอยู่ที่ lib/warehouseSql.mjs และ syncKitchen ใน lib/receiptSql.mjs */
export function stockNote(g) {
  if (g.status === 'void') return 'ยกเลิกแล้ว ไม่นับในสต๊อก';
  if (g.stock === 'no') return `${g.dest} ตั้งไว้ว่าไม่บวกสต๊อก`;
  const to = PLACE_STOCK[g.stock];
  return g.status === 'ok' ? `เข้าสต๊อก${to}แล้ว` : `ยังไม่เข้าสต๊อก${to} จนกว่าจะยืนยันหรือแก้ไข`;
}

export const RECEIPT_STATUS = { check: 'รอตรวจ', ok: 'เรียบร้อย', void: 'ยกเลิก' };

export const VAT_TYPES = { ex: 'ราคายังไม่รวม VAT 7%', in: 'ราคารวม VAT 7% แล้ว', none: 'ไม่มี VAT' };

export const toNum = (v) => { const n = parseFloat(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };
export const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

/** รหัสวัตถุดิบ → คีย์ของทะเบียน (dbo.stock_item.item_key) — กติกาเดียวกับ normCode ใน lib/qcrdSql.mjs */
export const itemKey = (v) => String(v ?? '').trim().replace(/\.0+$/, '').replace(/^0+/, '').toLowerCase();

/** ยอดเงินของหนึ่งบรรทัด (หลังหักส่วนลดของบรรทัด) */
export const lineAmount = (l) => round2(toNum(l.qty) * toNum(l.price) - toNum(l.disc));

/** ยอดท้ายใบ { sub, base, vat, total } จาก { lines, disc, vat } */
export function calcPo(po) {
  const sub = round2((po.lines || []).reduce((s, l) => s + lineAmount(l), 0));
  const after = Math.max(0, round2(sub - toNum(po.disc)));
  if (po.vat === 'ex') { const vat = round2(after * 0.07); return { sub, base: after, vat, total: round2(after + vat) }; }
  if (po.vat === 'in') { const base = round2(after / 1.07); return { sub, base, vat: round2(after - base), total: after }; }
  return { sub, base: after, vat: 0, total: after };
}

// ── ยอดที่สโตร์แก้ เก็บแยกช่องจากยอดที่ออฟฟิศสั่งเสมอ ──
//   qty      ยอดที่ออฟฟิศสั่ง — สโตร์เขียนทับไม่ได้
//   storeQty ยอดที่สโตร์แก้ มีผลทันที (null = ไม่ได้แก้)
const has = (v) => v !== null && v !== undefined;
export const needQty = (l) => (has(l.storeQty) ? toNum(l.storeQty) : toNum(l.qty));
export const isAdjusted = (l) => has(l.storeQty) && toNum(l.storeQty) !== toNum(l.qty);
/** ยอดที่ยังต้องรับ — got = รับไปแล้ว (คิดจากใบรับที่ยังไม่ถูกยกเลิก) */
export const leftQty = (l) => Math.max(0, Math.round((needQty(l) - toNum(l.got)) * 1e4) / 1e4);
/** รับของไปแล้วกี่ % ของมูลค่าในใบ */
export function receivedPct(po) {
  const want = po.lines.reduce((s, l) => s + needQty(l) * toNum(l.price), 0);
  const got = po.lines.reduce((s, l) => s + Math.min(needQty(l), toNum(l.got)) * toNum(l.price), 0);
  return want ? Math.round((got / want) * 100) : 0;
}
export const hasAdjusted = (po) => po.lines.some(isAdjusted);
/** ยอดเงินถ้าใช้ยอดที่สโตร์แก้ */
export const calcStore = (po) => calcPo({ ...po, lines: po.lines.map((l) => ({ ...l, qty: needQty(l) })) });

/** เลยกำหนดส่งแล้วของยังไม่ครบ (today = 'YYYY-MM-DD') */
export const isLate = (po, today) => OPEN.includes(po.status) && Boolean(po.due) && po.due < today;

/** ลายเซ็นของราคาที่ผูกไว้ — ส่งกลับมาตอนบันทึกเพื่อจับว่ามีคนอื่นแก้ไประหว่างที่เปิดหน้าไว้ */
export const sourcesSig = (list) => (list || [])
  .map((s) => [Number(s.vendorId), String(s.unit || '').trim(), toNum(s.conv), toNum(s.price), toNum(s.moq), String(s.vcode || '').trim(), s.main ? 1 : 0].join('|'))
  .sort().join('~');

/** จำนวนเงินเป็นตัวหนังสือ: 1250.5 → "หนึ่งพันสองร้อยห้าสิบบาทห้าสิบสตางค์" */
export function bahtText(value) {
  const D = ['', 'หนึ่ง', 'สอง', 'สาม', 'สี่', 'ห้า', 'หก', 'เจ็ด', 'แปด', 'เก้า'];
  const U = ['', 'สิบ', 'ร้อย', 'พัน', 'หมื่น', 'แสน'];
  // more = มีหลักล้านนำหน้าอยู่ (1,000,001 ต้องลงท้าย "เอ็ด" ไม่ใช่ "หนึ่ง")
  const six = (s, more) => [...s].map((c, i) => {
    const d = Number(c); const u = s.length - 1 - i;
    if (!d) return '';
    if (u === 1) return `${d === 1 ? '' : d === 2 ? 'ยี่' : D[d]}สิบ`;
    if (u === 0) return d === 1 && (more || Number(s) > 1) ? 'เอ็ด' : D[d];
    return D[d] + U[u];
  }).join('');
  const read = (raw) => {
    const s = String(Number(raw));
    if (s.length <= 6) return six(s, false);
    const low = s.slice(-6);
    return `${read(s.slice(0, -6))}ล้าน${Number(low) ? six(low, true) : ''}`;
  };
  const [baht, satang] = toNum(value).toFixed(2).split('.');
  const head = Number(baht) ? `${read(baht)}บาท` : Number(satang) ? '' : 'ศูนย์บาท';
  return head + (Number(satang) ? `${read(satang)}สตางค์` : 'ถ้วน');
}
