// QC/RD › แพลนเตรียมข้าวมันไก่ — ตัวคิดเลขล้วน ๆ (ไม่มี React / ไม่ยิง API) ใช้กับ components/QcRdChickenPlan.jsx
//
// แนวคิด (แทนไฟล์ Excel "รายการออกรายวัน" + "ปริมาณหุงข้าวรอบสุดท้าย" ที่สาขาทำมือ)
//   1) เฉลี่ยยอดขายของ "วันเดียวกันในสัปดาห์" จากวันที่ไม่ได้ตัดออก → จำนวนชุดที่คาดว่าขาย + สัดส่วนแต่ละเมนู
//   2) ชุด × กรัมต่อเสิร์ฟ (น้ำหนักสุก) ÷ yield → วัตถุดิบดิบที่ต้องเตรียม
//      ⚠️ ต้อง "หาร" ด้วย yield — ไฟล์เดิมเขียน (กก.)+30% ซึ่ง Excel อ่านเป็น +0.30 กก. ไม่ใช่เพิ่ม 30%
//   3) แบ่งตามช่วงเวลาขาย → แต่ละรอบต้องต้ม/หุงเพิ่มเท่าไหร่
//
// จับเมนูด้วย "ชื่อ" ไม่ใช่รหัส — รหัสเปลี่ยนได้ทุกครั้งที่ผูกเมนู HumLai กับ QC/RD (HL:… → HM…)
import { detailKind } from './prepWasteReport';

/** วัตถุดิบหลัก · perBatch = ขนาด 1 สูตร/หม้อ ในหน่วย unit · step = ปัดขึ้นทีละเท่าไหร่ (หน่วยสูตร/หม้อ/กก.) */
export const INGREDIENTS = [
  { key: 'boiled', label: 'ไก่ติดน่องต้ม', unit: 'กก.', batchUnit: 'สูตร', step: 0.5 },
  { key: 'fried', label: 'ไก่หมักทอด', unit: 'กก.', batchUnit: 'กก.', step: 0.5 },
  { key: 'liver', label: 'ตับไก่', unit: 'กก.', batchUnit: 'กก.', step: 0.5 },
  { key: 'rice', label: 'ข้าวมัน', unit: 'กก.', batchUnit: 'หม้อ', step: 0.5 },
  { key: 'soup', label: 'ซุปฟัก', unit: 'ลิตร', batchUnit: 'หม้อ', step: 0.5 },
];

/**
 * น้ำจิ้มและเครื่องเคียง · unit = หน่วยที่สาขาคีย์ใน HumLai
 * จับด้วยคำขึ้นต้นของชื่อ — ชื่อใน HumLai มีขนาดสูตรต่อท้าย (เช่น "…1สูตร(0.6กก)") ซึ่งแก้ได้เรื่อย ๆ
 */
export const SAUCES = [
  { key: 'hainanSauce', prefix: 'น้ำจิ้มข้าวมันไก่ไหหลำ', label: 'น้ำจิ้มไหหลำ', unit: 'กก.', step: 0.5 },
  { key: 'gingerOil', prefix: 'น้ำมันขิงต้นหอม', label: 'น้ำมันขิงต้นหอม', unit: 'สูตร', step: 0.5 },
  { key: 'sgSauce', prefix: 'น้ำราดสิงคโปร์', label: 'น้ำราดสิงคโปร์', unit: 'สูตร', step: 0.5 },
  { key: 'garlicOil', prefix: 'น้ำมันกระเทียมเจียว', label: 'น้ำมันกระเทียมเจียว', unit: 'ชุด', step: 0.5 },
  { key: 'sgChili', prefix: 'น้ำจิ้มพริกส้มสิงคโปร์', label: 'น้ำจิ้มพริกส้ม', unit: 'กก.', step: 0.5 },
  { key: 'blood', prefix: 'เลือดไก่', label: 'เลือดไก่', unit: 'ก้อน', step: 0.5 },
  { key: 'cucumber', prefix: 'แตงกวา', label: 'แตงกวา', unit: 'กก.', step: 0.5 },
];

/** ค่าตั้งต้นจากไฟล์ของสาขา — แก้ได้ในหน้าเว็บ (กรัมต่อเสิร์ฟเป็นน้ำหนักสุก · ซุปเป็นจำนวนถ้วย)
 * น้ำจิ้ม/เครื่องเคียง = กรัมต่อเสิร์ฟ ใส่เฉพาะเมนูที่ใช้ */
export const DEFAULT_SETTINGS = {
  menus: [
    { key: 'hainan', label: 'ชุดข้าวมันไก่หำไหล', set: true, boiled: 100, fried: 0, liver: 0, rice: 180, soup: 1,
      hainanSauce: 35, blood: 20, cucumber: 20 },
    { key: 'singapore', label: 'ชุดข้าวมันไก่สิงคโปร์', set: true, boiled: 100, fried: 0, liver: 0, rice: 180, soup: 1,
      gingerOil: 15, sgSauce: 20, garlicOil: 4, sgChili: 15, blood: 20, cucumber: 20 },
    { key: 'songjai', label: 'ชุดข้าวมันไก่สองใจ', set: true, boiled: 60, fried: 60, liver: 0, rice: 180, soup: 1,
      hainanSauce: 35, blood: 20, cucumber: 20 },
    { key: 'samsian', label: 'ชุดข้าวมันไก่สามเซียน', set: true, boiled: 100, fried: 0, liver: 25, rice: 180, soup: 1,
      hainanSauce: 35, blood: 20, cucumber: 20 },
    { key: 'friedSet', label: 'ชุดข้าวมันไก่ทอด', set: true, boiled: 0, fried: 100, liver: 0, rice: 180, soup: 1,
      hainanSauce: 35, blood: 20, cucumber: 20 },
    { key: 'liverDish', label: 'ตับนุ่ม', set: false, boiled: 0, fried: 0, liver: 100, rice: 0, soup: 0,
      garlicOil: 4 },
    { key: 'sgChop', label: 'ไก่ต้มสิงคโปร์สับ', set: false, boiled: 200, fried: 0, liver: 0, rice: 0, soup: 0,
      gingerOil: 15, sgSauce: 40, garlicOil: 4, sgChili: 15 },
    { key: 'boiledChop', label: 'ไก่ต้มสับ', set: false, boiled: 200, fried: 0, liver: 0, rice: 0, soup: 0,
      hainanSauce: 35 },
    { key: 'friedChop', label: 'ไก่ทอดสับ', set: false, boiled: 0, fried: 200, liver: 0, rice: 0, soup: 0,
      hainanSauce: 35 },
    { key: 'extraRice', label: 'ข้าวมัน (สั่งเพิ่ม)', set: false, boiled: 0, fried: 0, liver: 0, rice: 180, soup: 0 },
    { key: 'soupDish', label: 'ซุปฟักตุ๋น (สั่งเพิ่ม)', set: false, boiled: 0, fried: 0, liver: 0, rice: 0, soup: 1 },
    { key: 'addHainan', label: 'น้ำจิ้มหำไหล (สั่งเพิ่ม)', set: false, boiled: 0, fried: 0, liver: 0, rice: 0, soup: 0, hainanSauce: 35 },
    { key: 'addGinger', label: 'น้ำจิ้มน้ำมันขิงต้นหอม (สั่งเพิ่ม)', set: false, boiled: 0, fried: 0, liver: 0, rice: 0, soup: 0, gingerOil: 15 },
    { key: 'addChili', label: 'น้ำจิ้มสิงคโปร์ (สั่งเพิ่ม)', set: false, boiled: 0, fried: 0, liver: 0, rice: 0, soup: 0, sgChili: 15 },
  ],
  // % น้ำหนักที่เหลือหลังทำสุก
  yields: { boiled: 70, fried: 87, liver: 70 },
  boiledBatchKg: 8,     // ไก่ติดน่องต้ม 1 สูตร = ไก่ดิบ 8 กก.
  riceDryKg: 5,         // ข้าว 1 หม้อ = ข้าวสาร 5 กก.
  riceCookedKg: 10.7,   // ตักเสิร์ฟได้จริงต่อหม้อ (หุงได้ 11.5 กก. หักข้าวติดก้นหม้อ)
  soupBrothMl: 100,     // ซุปฟัก 1 ถ้วย = น้ำซุป 100 มล. + ตัวฟัก 50 กรัม
  soupMelonG: 50,
  soupPotL: 14,         // ซุปฟัก 1 หม้อ ตักเสิร์ฟได้ 14 ลิตร (น้ำรวมเนื้อฟัก)
  // น้ำหนัก (กรัม) ของน้ำจิ้ม/เครื่องเคียง 1 หน่วยที่คีย์
  sauceG: { hainanSauce: 1000, gingerOil: 600, sgSauce: 1500, garlicOil: 500, sgChili: 1000, blood: 650, cucumber: 1000 },
  buffer: 10,           // % เผื่อขาด
};

/** รอบเตรียมของแต่ละวัน — ชั่วโมงขายที่รอบนั้นต้องรองรับ (to ไม่รวม) */
/**
 * ค่าตั้งแบบแบน { 'yields.boiled': 70, 'menus.hainan.rice': 180, … } — ชื่อช่องที่เก็บในฐาน
 * (ดู lib/chickenPlanSql.mjs) เปลี่ยน key ของเมนู/วัตถุดิบ = ค่าที่เคยแก้ไว้ของช่องนั้นหลุด
 */
export function flattenSettings(s) {
  const out = {};
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
    if (k === 'menus') {
      for (const m of v) {
        const own = s?.menus?.find(x => x.key === m.key);
        for (const c of [...INGREDIENTS, ...SAUCES]) out[`menus.${m.key}.${c.key}`] = Number(own?.[c.key] ?? m[c.key] ?? 0);
      }
    } else if (typeof v === 'object') {
      for (const k2 of Object.keys(v)) out[`${k}.${k2}`] = Number(s?.[k]?.[k2] ?? v[k2]);
    } else out[k] = Number(s?.[k] ?? v);
  }
  return out;
}
export const DEFAULT_FLAT = flattenSettings(null);

/** ค่าตั้งต้น + ช่องที่แก้ไว้ (ช่องที่ไม่รู้จักข้ามไป) */
export function settingsFrom(overrides = {}) {
  const out = { ...DEFAULT_SETTINGS, yields: { ...DEFAULT_SETTINGS.yields }, sauceG: { ...DEFAULT_SETTINGS.sauceG }, menus: DEFAULT_SETTINGS.menus.map(m => ({ ...m })) };
  for (const [item, value] of Object.entries(overrides)) {
    if (!(item in DEFAULT_FLAT)) continue;
    const [a, b, c] = item.split('.');
    if (c) out.menus.find(m => m.key === b)[c] = value;
    else if (b) out[a][b] = value;
    else out[a] = value;
  }
  return out;
}

export const ROUNDS = [
  { key: 'open', label: 'รอบเปิดร้าน', ready: 'พร้อมก่อน 11:00', cover: 'ขายถึง 14:00', from: 6, to: 14 },
  { key: 'noon', label: 'รอบบ่าย', ready: 'พร้อมก่อน 14:00', cover: 'ขาย 14:00–17:00', from: 14, to: 17 },
  { key: 'last', label: 'รอบสุดท้าย', ready: 'พร้อมก่อน 17:00', cover: 'ขาย 17:00–ปิดร้าน', from: 17, to: 30 },
];

export const WEEKDAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const sum = a => a.reduce((s, x) => s + x, 0);

/** 'YYYY-MM-DD' → 0 (อา.) … 6 (ส.) — คิดแบบ UTC ล้วน ไม่ขึ้นกับโซนเวลาเครื่อง */
export const weekdayOf = ymd => new Date(`${ymd}T00:00:00Z`).getUTCDay();
export const addDays = (ymd, n) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** ปัดขึ้นทีละ step — กันเศษทศนิยม 2.0000000004 ถูกปัดเป็น 2.5 */
export const ceilStep = (v, step) => (v > 1e-6 ? Math.ceil(v / step - 1e-6) * step : 0);

// ── ชื่อเมนูใน POS → key ──
const SET_WORDS = [['สิงคโปร์', 'singapore'], ['สองใจ', 'songjai'], ['สามเซียน', 'samsian'], ['หำไหล', 'hainan'], ['ทอด', 'friedSet']];
const SINGLE = { ตับนุ่ม: 'liverDish', ไก่ต้มสิงคโปร์สับ: 'sgChop', ไก่ต้มสับ: 'boiledChop', ไก่ทอดสับ: 'friedChop', ข้าวมัน: 'extraRice', ซุปฟักตุ๋น: 'soupDish',
  น้ำจิ้มหำไหล: 'addHainan', น้ำจิ้มน้ำมันขิงต้นหอม: 'addGinger', น้ำจิ้มสิงคโปร์: 'addChili' };

export function menuKeyOf(name) {
  const n = String(name ?? '').replace(/\(.*?\)/g, '').replace(/\s+/g, '');
  if (SINGLE[n]) return SINGLE[n];
  const m = /^(?:ชุด)?ข้าวมันไก่(.+)$/.exec(n);
  return (m && SET_WORDS.find(([w]) => m[1] === w)?.[1]) || null;
}

/**
 * บันทึกเตรียมของ → { key, qty } · qty เป็นหน่วยเดียวกับแพลน (ไก่ต้ม/ไก่ทอด/ตับ = กก.ดิบ · ข้าว/ซุป = หม้อ)
 * สาขาคีย์หน่วยปนกัน (ไก่ต้มเป็น "สูตร" บ้าง "กิโลกรัม" บ้าง · ตับเป็น "ชุด" แต่ชื่อเป็น กก.) จึงแปลงให้ตรงกันที่นี่
 * ไม่ใช่วัตถุดิบหลัก (น้ำจิ้ม เครื่องดื่ม …) = { key: 'x:<ชื่อ>', label, unit, qty }
 */
export function prepOf(name, qty, settings = DEFAULT_SETTINGS) {
  const raw = String(name ?? '').trim();
  const unit = /\(([^()]*)\)\s*$/.exec(raw)?.[1]?.trim() || '';
  const base = raw.replace(/\s*\([^()]*\)\s*$/, '').trim();
  const q = num(qty);
  if (/^ไก่ติดน่องต้ม/.test(base)) return { key: 'boiled', qty: /กิโล|^กก/.test(unit) ? q : q * settings.boiledBatchKg };
  if (/^ไก่หมักทอด/.test(base)) return { key: 'fried', qty: q };
  if (/^ตับไก่ต้ม/.test(base)) return { key: 'liver', qty: q / (settings.yields.liver / 100) };
  if (/^ตับไก่/.test(base)) return { key: 'liver', qty: q };
  if (/^ข้าวมันไก่(1สูตร|\s*\(หุง)/.test(base)) return { key: 'rice', qty: q };
  if (/^ซุปฟัก/.test(base)) return { key: 'soup', qty: q };
  if (/^ชุดข้าวมันไก่/.test(base)) return null;   // คีย์เป็นชุดขาย ไม่ใช่การเตรียมวัตถุดิบ
  const label = base.replace(/\(สูตร\)|\(กก\.?\)/g, '').trim() || raw;
  return { key: `x:${label}`, label, unit: /\(กก\.?\)/.test(base) ? 'กก.' : unit, qty: q };
}

const blankDay = date => ({ date, sets: 0, revenue: 0, menu: {}, hours: {}, prep: {}, extra: {} });

/**
 * แถวขาย (/api/detail) + แถวเตรียม (/api/humlai-prep-waste) → สรุปรายวัน { 'YYYY-MM-DD': day }
 * day.menu[key] = จำนวนที่ขาย · day.hours[h][key] = จำนวนรายชั่วโมง · day.prep[วัตถุดิบ] = เตรียมจริง
 */
export function summarizeDays(sales, preps, settings = DEFAULT_SETTINGS) {
  const days = {};
  const at = r => String(r.postTime || r.startTime || '');
  const dayOf = r => {
    const d = at(r).slice(0, 10);
    return YMD.test(d) ? (days[d] = days[d] || blankDay(d)) : null;
  };
  const isSet = Object.fromEntries(settings.menus.map(m => [m.key, m.set]));
  for (const r of sales || []) {
    if (!r || r.void || detailKind(r) !== 'sale') continue;
    const day = dayOf(r);
    if (!day) continue;
    day.revenue += num(r.grossPrice) + num(r.tax);
    const key = menuKeyOf(r.nameThai);
    if (!key) continue;
    const q = num(r.quantity);
    const h = Number(at(r).slice(11, 13)) || 0;
    const hour = h < 6 ? h + 24 : h;   // บิลหลังเที่ยงคืนนับเป็นท้ายวัน ไม่ใช่รอบเปิดร้าน
    day.menu[key] = (day.menu[key] || 0) + q;
    (day.hours[hour] = day.hours[hour] || {})[key] = (day.hours[hour][key] || 0) + q;
    if (isSet[key]) day.sets += q;
  }
  for (const r of preps || []) {
    if (!r || detailKind(r) !== 'prep') continue;
    const p = prepOf(r.nameThai, r.quantity, settings);
    const day = p && dayOf(r);
    if (!day) continue;
    if (p.key.startsWith('x:')) {
      const e = day.extra[p.key] = day.extra[p.key] || { label: p.label, unit: p.unit, qty: 0 };
      e.qty += p.qty;
    } else day.prep[p.key] = (day.prep[p.key] || 0) + p.qty;
  }
  return days;
}

/** ปริมาณซุปต่อถ้วย (น้ำ + เนื้อฟัก) — คิดเนื้อฟัก 1 กรัม ≈ 1 มล. */
export const soupCupMl = settings => num(settings.soupBrothMl) + num(settings.soupMelonG);

/** จำนวนขายรายเมนู → ของที่ต้องใช้ { boiled, fried, liver (กก.ดิบ), rice, soup (หม้อ), น้ำจิ้ม/เครื่องเคียง (หน่วยที่คีย์) } และน้ำหนักที่เสิร์ฟ (กก.) */
export function needOf(menuQty, settings) {
  const cooked = { boiled: 0, fried: 0, liver: 0, rice: 0, soup: 0, ...Object.fromEntries(SAUCES.map(c => [c.key, 0])) };
  for (const m of settings.menus) {
    const q = num(menuQty[m.key]);
    for (const k of Object.keys(cooked)) cooked[k] += (q * num(m[k])) / 1000;
  }
  cooked.soup *= soupCupMl(settings);   // ซุปตั้งเป็นถ้วย → ลิตร
  const per = (v, d) => (num(d) > 0 ? v / d : 0);
  return {
    cooked,
    raw: {
      boiled: per(cooked.boiled, settings.yields.boiled / 100),
      fried: per(cooked.fried, settings.yields.fried / 100),
      liver: per(cooked.liver, settings.yields.liver / 100),
      rice: per(cooked.rice, settings.riceCookedKg),
      soup: per(cooked.soup, settings.soupPotL),
      ...Object.fromEntries(SAUCES.map(c => [c.key, per(cooked[c.key] * 1000, settings.sauceG[c.key])])),
    },
  };
}

/** ยอดเตรียมจริงของ SAUCES หนึ่งรายการในวันนั้น (ไม่มีบันทึก = 0) */
export const sauceQty = (day, col) =>
  sum(Object.values(day.extra).filter(e => e.label.startsWith(col.prefix)).map(e => e.qty));

/** วันที่เอามาเฉลี่ย: วันเดียวกันในสัปดาห์ก่อน → ไม่มีเลยค่อยถอยไปกลุ่มวันธรรมดา/วันหยุด → ทุกวัน */
export function pickBaseDays(days, planDate, excluded) {
  const skip = new Set(excluded);
  const pool = Object.values(days).filter(d => d.sets > 0 && d.date < planDate && !skip.has(d.date));
  const wd = weekdayOf(planDate);
  const weekend = w => w === 0 || w === 6;
  const same = pool.filter(d => weekdayOf(d.date) === wd);
  if (same.length) return { list: same, basis: 'same' };
  const kind = pool.filter(d => weekend(weekdayOf(d.date)) === weekend(wd));
  if (kind.length) return { list: kind, basis: weekend(wd) ? 'weekend' : 'weekday' };
  return { list: pool, basis: pool.length ? 'all' : 'none' };
}

/**
 * @param {object} p
 * @param {'auto'|'baht'|'sets'} p.mode  ที่มาของจำนวนชุด: เฉลี่ยย้อนหลัง / เป้ายอดขาย(บาท) / ใส่จำนวนชุดเอง
 * @param {object} p.carry  ของเหลือยกมา หน่วยเดียวกับ raw (กก.ดิบ · ข้าวกับซุปเป็นหม้อ)
 * @returns null เมื่อไม่มีวันให้เฉลี่ย
 */
export function buildPlan({ days, planDate, excluded = [], settings, mode = 'auto', target = 0, carry = {} }) {
  const base = pickBaseDays(days, planDate, excluded);
  const n = base.list.length;
  if (!n) return null;
  const avgSets = sum(base.list.map(d => d.sets)) / n;
  const avgRevenue = sum(base.list.map(d => d.revenue)) / n;
  const perSet = avgSets > 0 ? avgRevenue / avgSets : 0;
  let sets = avgSets;
  if (mode === 'baht' && num(target) > 0 && perSet > 0) sets = num(target) / perSet;
  if (mode === 'sets' && num(target) > 0) sets = num(target);
  const scale = sets / avgSets;

  const menu = {};
  const hours = {};
  for (const d of base.list) {
    for (const [k, q] of Object.entries(d.menu)) menu[k] = (menu[k] || 0) + (q / n) * scale;
    for (const [h, by] of Object.entries(d.hours)) {
      hours[h] = hours[h] || {};
      for (const [k, q] of Object.entries(by)) hours[h][k] = (hours[h][k] || 0) + (q / n) * scale;
    }
  }

  const up = 1 + num(settings.buffer) / 100;
  const total = needOf(menu, settings);
  const batchKg = { boiled: num(settings.boiledBatchKg) || 1 };   // ตัวอื่น raw เป็นหน่วยสูตร/หม้อ/กก. อยู่แล้ว
  const itemOf = (ing, prepOn) => {
    const kg = batchKg[ing.key] || 1;
    const need = total.raw[ing.key] * up;
    const left = Math.max(0, num(carry[ing.key]));
    const batches = ceilStep(Math.max(0, need - left) / kg, ing.step);
    const prepped = base.list.map(prepOn).filter(v => v > 0);
    return {
      ...ing, cooked: total.cooked[ing.key], raw: total.raw[ing.key], need, carry: left,
      batches, amount: batches * kg,
      pastPrep: prepped.length ? sum(prepped) / prepped.length : null,
    };
  };
  const items = INGREDIENTS.map(ing => itemOf(ing, d => d.prep[ing.key]));
  const sauces = SAUCES.map(c => itemOf(c, d => sauceQty(d, c)));

  // รอบเตรียม: ปัดขึ้นจาก "ยอดสะสม" แล้วหักที่ทำไปแล้ว — ปัดทีละรอบจะได้ของเกินทุกรอบ
  const made = {};
  const cum = {};
  const setKeys = settings.menus.filter(m => m.set).map(m => m.key);
  const setsIn = by => sum(setKeys.map(k => by[k] || 0));
  const rounds = ROUNDS.map(r => {
    const by = {};
    for (const [h, m] of Object.entries(hours)) {
      if (Number(h) < r.from || Number(h) >= r.to) continue;
      for (const [k, q] of Object.entries(m)) by[k] = (by[k] || 0) + q;
    }
    const raw = needOf(by, settings).raw;
    const cook = {};
    for (const it of [...items, ...sauces]) {
      cum[it.key] = (cum[it.key] || 0) + raw[it.key] * up;
      const upto = ceilStep(Math.max(0, cum[it.key] - it.carry) / (batchKg[it.key] || 1), it.step);
      cook[it.key] = Math.max(0, upto - (made[it.key] || 0));
      made[it.key] = Math.max(made[it.key] || 0, upto);
    }
    return { ...r, sets: setsIn(by), cook };
  });

  const hourly = Object.keys(hours).map(Number).sort((a, b) => a - b)
    .map(h => ({ hour: h, sets: setsIn(hours[h]) })).filter(h => h.sets > 0);

  return { base, avgSets, avgRevenue, perSet, sets, revenue: sets * perSet, menu, items, sauces, rounds, hourly };
}

/**
 * ของที่ไม่มีสูตรต่อชุด (เครื่องดื่ม …) — ประมาณจากอัตราที่สาขาเตรียมจริงต่อชุดที่ขาย
 * ตัวหารเริ่มนับจากวันแรกที่เริ่มคีย์รายการนั้น (บางตัวเพิ่งเริ่มคีย์) · คีย์มาไม่ถึง 3 วัน = ยังไม่พอให้ประมาณ
 */
export function extraPlan(days, planDate, excluded, sets) {
  const skip = new Set(excluded);
  const list = Object.values(days).filter(d => d.sets > 0 && d.date < planDate && !skip.has(d.date))
    .sort((a, b) => a.date.localeCompare(b.date));
  const items = {};
  list.forEach((d, i) => Object.entries(d.extra).forEach(([k, e]) => {
    if (!(e.qty > 0) || SAUCES.some(c => e.label.startsWith(c.prefix))) return;
    const it = items[k] = items[k] || { key: k, label: e.label, unit: e.unit, qty: 0, count: 0, first: i };
    it.qty += e.qty;
    it.count += 1;
  }));
  return Object.values(items).filter(it => it.count >= 3).map(it => {
    const sold = sum(list.slice(it.first).map(d => d.sets));
    const est = (it.qty / sold) * sets;
    return { ...it, est, batches: ceilStep(est, 0.5) };
  }).sort((a, b) => b.est - a.est);
}
