// ใบปิดรายวัน (ACC › ใบปิดรายวัน) — แปลงแถวบิล/รายการของวันเดียว สาขาเดียว เป็นก้อนรายงาน
// ที่ lib/dailyCloseReceiptPdf.js วาดเป็นใบเสร็จยาวได้
//
// ใช้กติกาตัดบิลชุดเดียวกับหน้ารายงานยอดการขาย (lib/salesRules.js) ยอดในใบจึงตรงกับหน้ารายงาน:
//   · ยึดวันเปิดบิล (startTime) · หัก voucher1 · ตัดโต๊ะ 600/"ทิ้ง" · ตัดบิลยอดเหมา (ข้าวกล่อง)
// บิลที่ยกเลิกทั้งใบ (HumLai) ขึ้นในใบแบบขีดฆ่า ไม่นับยอด · รายการ void ของ NaraiPos ขีดฆ่าในบิล
//
// ⚠️ ไฟล์นี้ใช้จากหน้าเว็บ ห้าม import โมดูลของ Node — และไม่ยุ่งกับ DOM (ทดสอบด้วย node ได้)
import { dateFromRow } from './salesFetch';
import { applyVoucher1, isExcludedTable, lumpSumBillChecker } from './salesRules';

const num = (v) => parseFloat(v ?? 0) || 0;
const r2 = (n) => Math.round(n * 100) / 100;
const hm = (s) => String(s || '').slice(11, 16);
const billNo = (r) => String(r.checkID ?? r.CheckID ?? '').trim();
const itemBillNo = (r) => String(r.chkCheckID ?? '').trim();
const isVoidItem = (r) => !r.billVoided && Boolean(String(r.void ?? '').trim());

// ชื่อช่องทางชำระบนใบ — POS ส่งมาเป็นรหัส (CASH/QR) ฝั่งเราแปลให้อ่านง่าย ที่ไม่รู้จักใช้ตามเดิม
const PAY_LABEL = { CASH: 'เงินสด', QR: 'QR / โอน', CREDIT: 'บัตรเครดิต', QRCREDIT: 'QR Credit', VOUCHER: 'Voucher' };
export const payLabel = (r) => {
  const pt = String(r.paidType || r.PaidType || '').trim();
  return PAY_LABEL[pt.toUpperCase()] || pt || 'ไม่ระบุ';
};

// ประเภทโต๊ะ — NaraiPos ใช้เลขโต๊ะ (300 ห่อกลับ · 400/401 เดลิเวอรี่) · HumLai ใช้ชื่อโต๊ะ
const DELIVERY_RE = /delivery|grab|line\s*man|lineman|shopee|robinhood|foodpanda|เดลิ/i;
const TAKEHOME_RE = /takehome|take\s*away|กลับบ้าน|ห่อ/i;
export function zoneOf(bill) {
  const t = String(bill.tableID ?? bill.TableID ?? '').trim();
  if (DELIVERY_RE.test(String(bill.paidType || ''))) return 'Delivery';
  if (!t) return 'Other';
  const n = Number(t);
  if (Number.isFinite(n) && /^\d+$/.test(t)) {
    if (n === 300) return 'Takehome';
    if (n === 400 || n === 401) return 'Delivery';
    return 'DineIn';
  }
  if (DELIVERY_RE.test(t)) return 'Delivery';
  if (TAKEHOME_RE.test(t)) return 'Takehome';
  return 'DineIn';
}

// รายการในบิล: รวมบรรทัดชื่อ/ราคาต่อชิ้นเดียวกันเป็นบรรทัดเดียว (บุฟเฟต์ 1 บิลมีได้ 40+ บรรทัด)
// ราคาติดลบ = ส่วนลดของบิล แยกออกไปแสดงเป็นบรรทัดส่วนลด · ของในชุด HumLai (setItem) เป็นตัวเลือกของรายการก่อนหน้า
function billLines(rows) {
  const items = []; const discounts = []; const byKey = new Map(); let last = null;
  for (const r of rows) {
    const name = String(r.nameThai || r.nameEng || r.itemCode || '').trim();
    const price = r2(num(r.grossPrice) + num(r.tax));
    const qty = num(r.quantity) || 1;
    if (r.setItem) {
      const opt = `${name}${qty > 1 ? ` ×${qty}` : ''}`;
      if (last) last.options.push(opt); else items.push({ name: `↳ ${opt}`, qty: 1, price: 0, options: [] });
      continue;
    }
    if (price < 0 && !isVoidItem(r)) {
      const d = discounts.find(x => x.name === name);
      if (d) d.amount = r2(d.amount - price); else discounts.push({ name, amount: r2(-price) });
      last = null;
      continue;
    }
    const v = isVoidItem(r);
    const key = `${name}|${r2(price / qty)}|${v ? 'V' : ''}`;
    const hit = !v && byKey.get(key);
    if (hit && !hit.options.length) { hit.qty += qty; hit.price = r2(hit.price + price); last = hit; continue; }
    last = { name, qty, price, options: [], void: v, category: r.__category };
    items.push(last);
    if (!v) byKey.set(key, last);
  }
  return { items, discounts };
}

/**
 * @param {object} p
 * @param {string} p.date               'YYYY-MM-DD' วันเปิดบิล
 * @param {{code:string,name?:string,outletId:number|string}} p.branch
 * @param {Array} p.sales               แถวจาก /api/sales (ดึงเผื่อท้ายช่วงได้ — กรองวันให้เอง)
 * @param {Array} p.details             แถวจาก /api/detail
 * @param {Array} [p.voidBills]         บิลยกเลิกทั้งใบจาก /api/humlai-voided (bills)
 * @param {Array} [p.voidItems]         รายการของบิลยกเลิก (items)
 * @param {Object} [p.menuGroup]        itemCode → ชื่อหมวด (/api/menugroup)
 * @param {string} [p.printedAt] @param {string} [p.printedBy] @param {string} [p.dateLabel]
 */
export function buildDailyCloseReport(p) {
  const outlet = String(p.branch.outletId);
  const mine = (r) => String(r.outletID ?? r.OutletID ?? '') === outlet;
  const sameDay = (r) => dateFromRow(r) === p.date;
  const menuGroup = p.menuGroup || {};
  const groupOf = (r) => {
    const c = String(r.itemCode ?? '').trim();
    return menuGroup[c] || menuGroup[c.replace(/^0+/, '')] || r.hlCategory || 'อื่นๆ';
  };

  const details = (p.details || []).filter(mine);
  const sales = applyVoucher1((p.sales || []).filter(r => mine(r) && sameDay(r)).map(r => ({ ...r })));
  const isLumpSum = lumpSumBillChecker(details);
  const liveSales = sales.filter(r => !isExcludedTable(r.tableID ?? r.TableID) && !isLumpSum(r));
  const deadSales = (p.voidBills || []).filter(r => mine(r) && sameDay(r));

  const itemsOf = new Map();
  for (const r of [...details, ...(p.voidItems || []).filter(mine)]) {
    const k = itemBillNo(r); if (!k) continue;
    (itemsOf.get(k) || itemsOf.set(k, []).get(k)).push({ ...r, __category: groupOf(r) });
  }

  const toBill = (r, cancelled) => {
    const rows = itemsOf.get(billNo(r)) || [];
    const { items, discounts } = billLines(rows);
    const total = r2(num(r.billTotal ?? r.amount));
    const subtotal = r2(items.filter(i => !i.void).reduce((s, i) => s + i.price, 0));
    return {
      orderNumber: billNo(r),
      time: hm(r.startTime || r.date),
      tableNo: String(r.tableID ?? '').trim(),
      zone: zoneOf(r),
      paymentMethod: payLabel(r),
      items, discounts,
      subtotal: items.length ? subtotal : total,
      total,
      vat: num(r.vat),
      cancelled,
      cancel: cancelled ? { at: hm(r.voidTime) || String(r.voidTime || ''), by: r.voidedBy || '', reason: r.voidReason || '' } : null,
      edits: [],
    };
  };

  const billSeq = (no) => { const m = /(\d+)\s*$/.exec(no); return m ? parseInt(m[1], 10) : Infinity; };
  const bills = [...liveSales.map(r => toBill(r, false)), ...deadSales.map(r => toBill(r, true))]
    .sort((a, b) => billSeq(a.orderNumber) - billSeq(b.orderNumber) || a.orderNumber.localeCompare(b.orderNumber));

  // ยอดขายแยกรายการอาหารตามหมวด — เฉพาะบิลที่นับยอด ไม่รวมรายการ void · ส่วนลดรวมเป็นหมวดท้ายสุด
  // ผลรวมทุกหมวด = ยอดขายรวม (ยกเว้นบิลที่หัก voucher1)
  const cats = new Map(); let discountTotal = 0;
  for (const b of bills) {
    if (b.cancelled) continue;
    for (const it of b.items) {
      if (it.void) continue;
      const cName = it.category || 'อื่นๆ';
      const c = cats.get(cName) || cats.set(cName, new Map()).get(cName);
      const x = c.get(it.name) || c.set(it.name, { name: it.name, qty: 0, revenue: 0 }).get(it.name);
      x.qty += it.qty; x.revenue = r2(x.revenue + it.price);
    }
    discountTotal += b.discounts.reduce((s, d) => s + d.amount, 0);
  }
  const categories = [...cats.entries()]
    .map(([name, m]) => ({ name, items: [...m.values()].sort((a, b) => b.revenue - a.revenue || b.qty - a.qty) }))
    .sort((a, b) => b.items.reduce((s, i) => s + i.revenue, 0) - a.items.reduce((s, i) => s + i.revenue, 0));
  if (discountTotal > 0.005) {
    const m = new Map();
    bills.filter(b => !b.cancelled).forEach(b => b.discounts.forEach(d => {
      const x = m.get(d.name) || m.set(d.name, { name: d.name, qty: 0, revenue: 0 }).get(d.name);
      x.qty += 1; x.revenue = r2(x.revenue - d.amount);
    }));
    categories.push({ name: 'ส่วนลด', items: [...m.values()].sort((a, b) => a.revenue - b.revenue) });
  }

  const live = bills.filter(b => !b.cancelled);
  const total = r2(live.reduce((s, b) => s + b.total, 0));
  const vat = r2(live.reduce((s, b) => s + b.vat, 0));
  return {
    shopName: p.branch.name || p.branch.code,
    branchLabel: p.branch.code,
    taxId: '',
    posId: `Outlet ${outlet}`,
    dateLabel: p.dateLabel || p.date,
    printedAt: p.printedAt || '',
    printedBy: p.printedBy || '',
    vatRate: 7,
    vatable: r2(total - vat),
    vat,
    total,
    bills,
    categories,
    // นับไว้โชว์บนจอ (ใบที่พิมพ์คิดเองจาก bills)
    excludedBills: sales.length - liveSales.length,
  };
}
