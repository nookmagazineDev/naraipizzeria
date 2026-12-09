// กระทบยอดเงินโอน: รายงาน K SHOP จากธนาคาร ↔ สลิปที่ระบบตรวจ ↔ บิลที่ชำระด้วยเงินโอน
// ใช้ที่หน้า ACC › ตรวจรายการโอนเงิน › กระทบยอดกับธนาคาร (components/BankRecon.jsx) — ไม่มีอะไรฝั่งเซิร์ฟเวอร์
//
// ไฟล์ธนาคาร = DETAIL_KSHOP_REF_<MERID>_<YYYYMMDD>.xls(.csv) จาก K SHOP (ธ.กสิกรไทย)
//   แถว H = หัวไฟล์ (ชื่อร้าน) · D = รายการ · T = ยอดรวมแยกช่องทาง + MERCHANT TOTAL
//   T-DATE = YYMMDD · TIME = HHMMSS (วินาทีเป็น 00 เสมอ → ละเอียดแค่นาที) · T-AMT = จำนวนเงิน
//   SOF = KPLUS → TRANS-ID 15 หลัก (YYYYMMDD + 7 หลัก) เลขเดียวกับที่พิมพ์ใต้ชื่อร้านบนสลิป K PLUS
//   SOF = PROMPT-PAY (โอนจากธนาคารอื่น) → TRANS-ID เป็นรหัสร้านเหมือนกันทุกแถว ไม่มีเลขของรายการ
//
// ลำดับการจับคู่ (หนึ่งรายการใช้ได้ครั้งเดียว · หลายตัวเลือกได้ = เอาเวลาที่ใกล้กันที่สุด)
//   1) เลข K SHOP ตรงกับเลขในสลิปที่ตรวจผ่าน (EasySlip ส่งมาในช่องอ้างอิงของผู้รับ)  → แน่นอน
//   2) สลิปที่ตรวจผ่าน: ยอดเท่ากัน + เวลาในสลิปห่างจากเวลาเงินเข้าไม่เกิน ±SLIP_WINDOW นาที
//   3) บิลที่มีส่วนจ่ายด้วยเงินโอนแต่ไม่มีสลิปที่ตรวจผ่าน (พนักงานรับโอนเอง):
//      ยอดโอนของบิลเท่ากัน + ปิดบิลหลังเงินเข้า BILL_BEFORE..BILL_AFTER นาที

export const SLIP_WINDOW = 2;
export const BILL_BEFORE = 2;    // ปิดบิลก่อนเงินเข้าได้ไม่เกินกี่นาที (นาฬิกาเครื่องคลาดเล็กน้อย)
export const BILL_AFTER = 20;    // ปิดบิลหลังเงินเข้าได้ไม่เกินกี่นาที
export const HINT_WINDOW = 60;   // หาตัวใกล้เคียงไว้บอกเป็นคำใบ้ ห่างไม่เกินกี่นาที

const SOF_LABEL = { KPLUS: 'K PLUS', 'PROMPT-PAY': 'พร้อมเพย์' };
export const sofLabel = (s) => SOF_LABEL[s] || s || '—';

/* ───────────── อ่านไฟล์ ───────────── */

/** แยก CSV หนึ่งบรรทัด (รองรับ "..." ที่มีจุลภาคข้างใน) */
function splitCsv(line) {
  const out = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out;
}

// ไฟล์ใส่ ' นำหน้าเลขไว้กัน Excel ตัดเลข 0 — ตัดทิ้ง
const clean = (v) => String(v ?? '').trim().replace(/^'/, '').trim();

/**
 * อ่านรายงาน K SHOP (ข้อความ CSV) → { merchantId, merchantName, dates, rows, total, fileTotal, skipped }
 * rows: [{ seq, date:'YYYY-MM-DD', time:'HH:MM', at:'YYYY-MM-DDTHH:MM', amount, sof, ref }]
 * อ่านไม่ออก = throw Error ภาษาไทย
 */
export function parseKshop(text) {
  const lines = String(text || '').replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim());
  if (!lines.length) throw new Error('ไฟล์ว่าง');
  const head = splitCsv(lines[0]).map(h => h.trim().toUpperCase());
  const col = (name) => head.indexOf(name);
  const need = ['MERID', 'T-DATE', 'TIME', 'T-AMT', 'TRANS-ID'];
  const missing = need.filter(n => col(n) < 0);
  if (missing.length) {
    throw new Error(`ไม่ใช่รายงาน K SHOP แบบละเอียด (ไม่พบคอลัมน์ ${missing.join(', ')}) — ใช้ไฟล์ DETAIL_KSHOP_REF_… จากธนาคาร`);
  }
  const iT = col('T');
  const iSof = col('SOF');
  const iCard = col('CARD-TY');
  const iName = col('MER-NAME');
  let merchantId = '';
  let merchantName = '';
  let fileTotal = null;
  let skipped = 0;
  const rows = [];
  for (let n = 1; n < lines.length; n++) {
    const c = splitCsv(lines[n]).map(clean);
    const kind = (c[0] || '').toUpperCase();
    if (kind === 'H') {
      merchantId = merchantId || c[col('MERID')];
      if (iName >= 0) merchantName = merchantName || c[iName];
      continue;
    }
    if (kind === 'T') {
      if (c.some(v => /MERCHANT TOTAL/i.test(v))) {
        const sale = col('SALE') >= 0 ? Number(c[col('SALE')]) : NaN;
        const net = col('NET') >= 0 ? Number(c[col('NET')]) : NaN;
        fileTotal = Number.isFinite(sale) ? sale : (Number.isFinite(net) ? net : null);
      }
      continue;
    }
    if (kind !== 'D') continue;
    // T = S (ขาย) — แบบอื่น (คืนเงิน/ยกเลิก) ยังไม่เคยเห็นในไฟล์จริง ข้ามไว้ก่อนแล้วนับบอกผู้ใช้
    if (iT >= 0 && c[iT] && c[iT].toUpperCase() !== 'S') { skipped++; continue; }
    const d = c[col('T-DATE')];
    const t = c[col('TIME')];
    const amount = Number(c[col('T-AMT')]);
    if (!/^\d{6}$/.test(d) || !/^\d{4,6}$/.test(t) || !Number.isFinite(amount)) { skipped++; continue; }
    merchantId = merchantId || c[col('MERID')];
    const date = `20${d.slice(0, 2)}-${d.slice(2, 4)}-${d.slice(4, 6)}`;
    const time = `${t.slice(0, 2)}:${t.slice(2, 4)}`;
    const card = iCard >= 0 ? c[iCard].toUpperCase() : '';
    const sof = (iSof >= 0 && c[iSof]) ? c[iSof].toUpperCase() : (card === 'KP' ? 'KPLUS' : card === 'PP' ? 'PROMPT-PAY' : '');
    const tid = c[col('TRANS-ID')];
    rows.push({ seq: rows.length + 1, date, time, at: `${date}T${time}`, amount, sof, ref: /^\d{15}$/.test(tid) ? tid : '' });
  }
  if (!rows.length) throw new Error('ไม่พบรายการเงินเข้าในไฟล์ (แถว D)');
  rows.sort((a, b) => a.at.localeCompare(b.at) || a.seq - b.seq);
  const total = round2(rows.reduce((s, r) => s + r.amount, 0));
  return { merchantId, merchantName, dates: [...new Set(rows.map(r => r.date))].sort(), rows, total, fileTotal, skipped };
}

/* ───────────── จับคู่ ───────────── */

const round2 = (n) => Math.round(n * 100) / 100;
const sameAmt = (a, b) => Math.abs(Number(a) - Number(b)) < 0.005;
/** 'YYYY-MM-DD HH:MM[:SS]' หรือ 'YYYY-MM-DDTHH:MM…' → นาทีนับจาก epoch (เวลาไทยทั้งคู่ เทียบกันได้ตรง ๆ) */
export const minuteOf = (s) => {
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})/.exec(String(s || ''));
  return m ? Date.parse(`${m[1]}T${m[2]}:${m[3]}:00Z`) / 60000 : null;
};

// เลขรายการ K SHOP ในข้อมูลผู้รับของสลิป (YYYYMMDD + 7 หลัก)
const KSHOP_REF = /(?:^|\D)(20\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{7})(?!\d)/;
export const kshopRefOf = (slip) => {
  const m = KSHOP_REF.exec(String(slip?.receiver || ''));
  return m ? m[1] : '';
};

/** จับคู่แบบโลภ: เรียงคู่ที่เป็นไปได้ตามระยะเวลา แล้วหยิบคู่ที่ทั้งสองฝั่งยังว่าง */
function greedy(pairs, usedA, usedB, take) {
  pairs.sort((x, y) => x.cost - y.cost || x.a - y.a || x.b - y.b);
  for (const p of pairs) {
    if (usedA.has(p.a) || usedB.has(p.b)) continue;
    usedA.add(p.a); usedB.add(p.b);
    take(p);
  }
}

/**
 * @param bank  parseKshop().rows
 * @param slips สลิปทุกใบของวันนั้น/สาขานั้น (หน้าตาจาก /api/humlai-slips)
 * @param bills บิลทุกใบของวันนั้น/สาขานั้น: { orderNumber, at, total, transfer, method, staff, tableNo }
 */
export function reconcile({ bank, slips, bills }) {
  const passed = slips.filter(s => s.kind === 'passed' && s.amount !== null && s.amount !== undefined)
    .map(s => ({ ...s, kshopRef: kshopRefOf(s), min: minuteOf(s.slipAt || s.at) }));
  const slipOrders = new Set(passed.filter(s => s.orderNumber).map(s => s.orderNumber));
  const transferBills = bills.filter(b => b.transfer > 0 && !slipOrders.has(b.orderNumber))
    .map(b => ({ ...b, min: minuteOf(b.at) }));
  const bk = bank.map(r => ({ ...r, min: minuteOf(r.at) }));

  const usedBank = new Set();
  const usedSlip = new Set();
  const usedBill = new Set();
  const matchedSlip = [];
  const matchedBill = [];

  // 1) เลข K SHOP
  const byRef = new Map();
  passed.forEach((s, j) => { if (s.kshopRef && !byRef.has(s.kshopRef)) byRef.set(s.kshopRef, j); });
  bk.forEach((r, i) => {
    if (!r.ref || !byRef.has(r.ref)) return;
    const j = byRef.get(r.ref);
    if (usedSlip.has(j)) return;
    usedBank.add(i); usedSlip.add(j);
    matchedSlip.push({ bank: r, slip: passed[j], how: 'ref', diff: passed[j].min - r.min, amountDiff: !sameAmt(r.amount, passed[j].amount) });
  });

  // 2) สลิป: ยอด + เวลา (ห้ามจับข้ามเลข: ทั้งสองฝั่งมีเลข K SHOP แต่ไม่ตรงกัน / สลิป K PLUS ไปจับแถวพร้อมเพย์)
  const pairs = [];
  bk.forEach((r, i) => {
    if (usedBank.has(i)) return;
    passed.forEach((s, j) => {
      if (usedSlip.has(j) || !sameAmt(r.amount, s.amount) || s.min === null) return;
      if (s.kshopRef && (r.ref ? r.ref !== s.kshopRef : true)) return;
      const d = s.min - r.min;
      if (Math.abs(d) <= SLIP_WINDOW) pairs.push({ a: i, b: j, cost: Math.abs(d), d });
    });
  });
  greedy(pairs, usedBank, usedSlip, p => matchedSlip.push({ bank: bk[p.a], slip: passed[p.b], how: 'time', diff: p.d }));

  // 3) บิลที่รับโอนโดยไม่มีสลิปที่ตรวจผ่าน
  const bp = [];
  bk.forEach((r, i) => {
    if (usedBank.has(i)) return;
    transferBills.forEach((b, j) => {
      if (!sameAmt(r.amount, b.transfer) || b.min === null) return;
      const d = b.min - r.min;
      if (d >= -BILL_BEFORE && d <= BILL_AFTER) bp.push({ a: i, b: j, cost: Math.abs(d), d });
    });
  });
  greedy(bp, usedBank, usedBill, p => matchedBill.push({ bank: bk[p.a], bill: transferBills[p.b], diff: p.d }));

  // ยอดเท่ากันในช่วงเวลาใกล้กัน = จับคู่สลับกันได้ (นับครบแต่บอกไม่ได้ว่าใบไหนคู่ใบไหน)
  const crowded = (r) => bk.some(o => o !== r && sameAmt(o.amount, r.amount) && Math.abs(o.min - r.min) <= SLIP_WINDOW);
  matchedSlip.forEach(m => { m.crowded = m.how === 'time' && crowded(m.bank); });
  matchedBill.forEach(m => { m.crowded = crowded(m.bank); });

  // เงินเข้าแต่หาไม่เจอ + คำใบ้
  const allSlips = slips.map(s => ({ ...s, min: minuteOf(s.slipAt || s.at) }));
  const allBills = bills.map(b => ({ ...b, min: minuteOf(b.at) }));
  const matchOfSlip = new Map(matchedSlip.map(m => [m.slip.id, m]));
  const unmatchedBank = bk.filter((_, i) => !usedBank.has(i)).map(r => ({ bank: r, ...bankHint(r, allSlips, allBills, matchOfSlip) }));

  // ระบบว่าโอน แต่ไม่มีเงินเข้า
  const noBank = [
    ...passed.filter((_, j) => !usedSlip.has(j)).map(s => ({
      source: 'slip', at: s.slipAt || s.at, min: s.min, amount: s.amount, orderNumber: s.orderNumber, tableNo: s.tableNo,
      method: 'สลิปตรวจผ่าน', by: s.billBy === 'auto' ? 'ตรวจสลิปอัตโนมัติ' : s.billBy, slip: s,
    })),
    ...transferBills.filter((_, j) => !usedBill.has(j)).map(b => ({
      source: 'bill', at: b.at, min: b.min, amount: b.transfer, orderNumber: b.orderNumber, tableNo: b.tableNo,
      method: b.method, by: b.staff, bill: b,
    })),
  ].sort((a, b) => String(a.at).localeCompare(String(b.at)));
  // เงินเข้ารายการนั้นไปจับคู่กับอะไรแล้ว — ใช้บอกในคำใบ้ จะได้ไปไล่ต่อถูกตัว
  const takenBy = new Map();
  matchedSlip.forEach(m => takenBy.set(m.bank.seq, { kind: 'slip', ...m }));
  matchedBill.forEach(m => takenBy.set(m.bank.seq, { kind: 'bill', ...m }));
  noBank.forEach(x => Object.assign(x, noBankHint(x, bk, takenBy)));

  const sum = (arr, f) => round2(arr.reduce((s, x) => s + (Number(f(x)) || 0), 0));
  return {
    matchedSlip: matchedSlip.sort((a, b) => a.bank.at.localeCompare(b.bank.at) || a.bank.seq - b.bank.seq),
    matchedBill: matchedBill.sort((a, b) => a.bank.at.localeCompare(b.bank.at) || a.bank.seq - b.bank.seq),
    unmatchedBank,
    noBank,
    stats: {
      bank: { n: bk.length, amt: sum(bk, r => r.amount) },
      slip: { n: matchedSlip.length, amt: sum(matchedSlip, m => m.bank.amount), byRef: matchedSlip.filter(m => m.how === 'ref').length },
      bill: { n: matchedBill.length, amt: sum(matchedBill, m => m.bank.amount) },
      unmatched: { n: unmatchedBank.length, amt: sum(unmatchedBank, u => u.bank.amount) },
      noBank: { n: noBank.length, amt: sum(noBank, x => x.amount) },
      slipsWithRef: passed.filter(s => s.kshopRef).length,
      passedSlips: passed.length,
    },
  };
}

const hhmm = (s) => (/[T ](\d{2}:\d{2})/.exec(String(s || '')) || [])[1] || '';
const gap = (d) => `${d > 0 ? '+' : ''}${d} นาที`;

/**
 * คำใบ้ของเงินเข้าที่หาไม่เจอ → { hint: ข้อความ, near: สิ่งที่คำใบ้พูดถึง }
 *   near = { slip, match? } สลิปยอดเดียวกัน (match = เงินเข้ารายการที่สลิปนั้นจับคู่ไปแล้ว)
 *        | { bill }         บิลยอดเดียวกัน
 */
function bankHint(r, allSlips, allBills, matchOfSlip) {
  // สลิปที่จับคู่ไปแล้วเป็นคำใบ้ที่มีประโยชน์น้อยสุด — ให้สลิปที่ตรวจไม่ผ่าน/ยังว่างขึ้นก่อน
  const taken = (x) => (matchOfSlip.has(x.id) ? 1 : 0);
  const near = (list, val, rank = () => 0) => list
    .filter(x => x.min !== null && sameAmt(val(x), r.amount) && Math.abs(x.min - r.min) <= HINT_WINDOW)
    .sort((a, b) => rank(a) - rank(b) || Math.abs(a.min - r.min) - Math.abs(b.min - r.min))[0];
  const s = near(allSlips, x => x.amount, taken);
  if (s) {
    const d = s.min - r.min;
    if (s.kind !== 'passed') return { hint: `สลิปยอดนี้ ${hhmm(s.slipAt || s.at)} ตรวจไม่ผ่าน${s.reason ? ` (${s.reason})` : ''}`, near: { slip: s } };
    const m = matchOfSlip.get(s.id);
    if (m) {
      return {
        hint: `สลิปยอดนี้ ${hhmm(s.slipAt || s.at)} (${gap(d)}) จับคู่กับเงินเข้ารายการอื่นแล้ว — ${m.bank.time}${m.bank.ref ? ` · ${m.bank.ref}` : ''}`,
        near: { slip: s, match: m },
      };
    }
    return { hint: `สลิปยอดนี้ ${hhmm(s.slipAt || s.at)} ห่าง ${gap(d)} (เกิน ±${SLIP_WINDOW} นาที)`, near: { slip: s } };
  }
  const b = near(allBills, x => (x.transfer > 0 ? x.transfer : x.total));
  if (b) {
    const d = b.min - r.min;
    const how = b.transfer > 0 ? b.method : `${b.method || 'ไม่ใช่เงินโอน'} (ไม่ได้บันทึกว่าโอน)`;
    return { hint: `บิล ${b.orderNumber} ${hhmm(b.at)} (${gap(d)}) · ${how}`, near: { bill: b } };
  }
  return { hint: `ไม่มีสลิปหรือบิลยอด ${r.amount.toLocaleString('th-TH')} ในช่วง ±${HINT_WINDOW} นาที`, near: null };
}

/** คำใบ้ของ "ระบบว่าโอนแต่ไม่มีเงินเข้า" → { hint, near: { bank, match? } } (match = สลิป/บิลที่เงินเข้ารายการนั้นจับคู่ไปแล้ว) */
function noBankHint(x, bk, takenBy) {
  const near = bk.filter(o => sameAmt(o.amount, x.amount) && Math.abs(o.min - x.min) <= HINT_WINDOW)
    .sort((a, b) => Math.abs(a.min - x.min) - Math.abs(b.min - x.min));
  if (!near.length) return { hint: `ไม่มีเงินเข้ายอดนี้ในช่วง ±${HINT_WINDOW} นาที`, near: null };
  const r = near[0];
  const m = takenBy.get(r.seq);
  const more = near.length > 1 ? ` · ยอดนี้มีเงินเข้า ${near.length} รายการในช่วง ±${HINT_WINDOW} นาที` : '';
  const who = !m ? '' : m.kind === 'slip' ? `สลิป${m.slip.orderNumber ? `ของบิล ${m.slip.orderNumber}` : ''}` : `บิล ${m.bill.orderNumber}`;
  return {
    hint: m
      ? `เงินเข้ายอดนี้ ${r.time} (${gap(x.min - r.min)}) จับคู่กับ${who}ไปแล้ว${more}`
      : `มีเงินเข้ายอดนี้ ${r.time} (${gap(x.min - r.min)}) แต่ห่างเกินช่วงที่จับคู่ให้${more}`,
    near: { bank: r, match: m || null },
  };
}
