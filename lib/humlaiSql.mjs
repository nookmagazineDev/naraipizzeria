// ยอดขายจาก HumLaiPOS (ข้าวมันไก่หำไหล) — แปลงให้หน้าตาเหมือน NaraiPos dbo.Cpaid / dbo.Ctrans
// เพื่อให้แดชบอร์ดเดิมรวมยอดและแยกตามสาขาได้โดยไม่ต้องรู้ว่ามาจากคนละ POS
//
// ใช้ร่วมกันทั้ง host-server (host-server/humlai-db.js) และฝั่ง Vercel ในอนาคต — ส่ง q() เข้ามาเอง
// อ่านอย่างเดียว ไม่เขียนอะไรลงฐานไหนเลย
//
// ── นิยามยอดขาย (ดูเหตุผลใน docs/humlai-sales.md) ──
//   บิล      = แถวใน HumLaiPOS.dbo.PaymentSummary (มีแถว = จ่ายเงินแล้ว) ที่ไม่อยู่ใน dbo.BillVoids
//   รายการ   = dbo.Orders ของบิลนั้น ไม่เอา cancelled · บรรทัด "↳ …" (ตัวเลือก ราคา 0) นับเฉพาะส่วนที่เป็นชื่อเมนู
//              เป็นของแถมในชุด ราคา 0 (setItemsOf) — หมายเหตุอย่าง "ไม่ใส่ผักชี" ไม่นับ
//              Orders.Price = ราคา × จำนวน (ยอดทั้งบรรทัด) · Orders.TotalAmount = ยอดทั้งบิลซ้ำทุกบรรทัด ห้ามบวก
//   ส่วนลด   = grandTotal − ผลรวมรายการ → ใส่เป็นรายการติดลบ 'HL:DISCOUNT' แบบเดียวกับที่ NaraiPos ทำ
//              (ไม่พึ่ง DiscountAmount อย่างเดียว เพราะมีบิลที่ให้ของฟรีโดยไม่บันทึกส่วนลด)
//   VAT      = ราคาขายรวม VAT แล้ว (ใบกำกับของ HumLai ถอด 7% จากยอดรวม) → grossPrice = ก่อน VAT
//
// ── สาขา ──
//   ผูกด้วย InventoryNarai.dbo.hr_branch.pos_db_key = 'humlai:<BranchId>' → ได้ outlet_id ที่แดชบอร์ดใช้
//   BranchId เดิมที่ Settings 'branch_aliases' ของ HumLai ชี้ไปสาขาจริง (เช่น admin → UHC) ก็นับให้สาขานั้น
//   บิลก่อน hr_branch.opened_at ไม่นับ (ช่วงทดลองระบบก่อนเปิดร้าน) · สาขาที่ไม่ได้ลงทะเบียน (เช่น TEST) ไม่นับ
//
// ── เมนู ──
//   Orders เก็บแค่ชื่อ → หา Menu.id จากชื่อ → InventoryNarai.dbo.humlai_menu_map ได้ menu_code เดิมของ QC/RD
//   ยังไม่ผูก = itemCode 'HL:<id>' (ยอดยังนับเข้าสาขาครบ แค่ไม่มีต้นทุน) · ไม่สร้างเมนูใหม่ใน qcrd_menu

const env = (k, d) => (typeof process !== 'undefined' && process.env && process.env[k]) || d;
const ident = s => String(s).replace(/[^A-Za-z0-9_]/g, '');

export const POS_KEY_PREFIX = 'humlai:';
export const UNMAPPED_PREFIX = 'HL:';
export const DISCOUNT_CODE = 'HL:DISCOUNT';
/** ค่าธรรมเนียมบัตรเครดิต — รหัสเดียวกับไอเทมค่าธรรมเนียมของ NaraiPos (FEE_ITEM_CODE ใน pages/index.js) */
export const CARD_FEE_CODE = '101119';

const isSubLine = v => String(v ?? '').trim().startsWith('↳');

/**
 * แยกบรรทัด "↳ เป๊บซี่, เฉาก๊วย ×2" เป็นเมนูทีละตัว — กติกาเดียวกับรายงาน "ยอดขายตามเมนู" ของ HumLai
 * (src/components/admin/Reports.jsx): ตัดด้วยจุลภาค · "ชื่อ ×2" / "ชื่อ x2" / "ชื่อ (2)" = จำนวน
 * ต่างจาก HumLai ตรงที่นับเฉพาะส่วนที่ตรงชื่อเมนูจริง (หมายเหตุอย่าง "ไม่เอาแตงกวา" ไม่นับ)
 */
export function setItemsOf(detail, menuByName) {
  if (!menuByName) return [];
  const text = String(detail ?? '').trim().replace(/^↳\s*/, '');
  const whole = menuByName.get(text);
  const parts = whole ? [text] : text.split(',');
  const out = [];
  for (const raw of parts) {
    const t = raw.trim();
    if (!t || t.includes('📝')) continue;
    let name = t, qty = 1;
    const m = t.match(/(.*?)\s*[([]\s*x?\s*(\d+)\s*[)\]]$/i) || t.match(/(.*?)\s*[xX*×]\s*(\d+)$/);
    if (m && menuByName.has(m[1].trim())) { name = m[1].trim(); qty = parseInt(m[2], 10) || 1; }
    const menu = menuByName.get(name);
    if (menu) out.push({ menu, qty });
  }
  return out;
}

const str = v => (v === null || v === undefined ? '' : String(v).trim());
const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const round2 = n => Math.round(n * 100) / 100;
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s);

/** แยก VAT ออกจากราคาที่รวม VAT แล้ว */
function splitVat(total, rate) {
  const gross = round2(total * 100 / (100 + rate));
  return { gross, tax: round2(total - gross) };
}

/** ช่องทางชำระ → ช่องตัวเลขแบบ Cpaid (_Cash/_QR/_Credit/_Voucher) + PaidType */
export function paymentChannels(method, splitDetail, total) {
  const out = { cash: 0, qr: 0, credit: 0, voucher: 0, other1: 0, otherType1: '', cardFee: 0, cardFeeRate: 0 };
  const m = str(method);
  let split = null;
  if (splitDetail) { try { split = JSON.parse(splitDetail); } catch { split = null; } }
  if (split && typeof split === 'object' && Object.keys(split).length) {
    for (const [k, v] of Object.entries(split)) {
      const amt = num(v);
      if (!amt) continue;
      // จ่ายบัตร HumLai เก็บ { card, cardFee, cardFeeRate } — card = ยอดที่รูดจริง (รวมค่าธรรมเนียมแล้ว)
      // cardFee/cardFeeRate เป็นแค่ข้อมูลประกอบ ไม่ใช่ช่องทางจ่ายเพิ่ม (เดิมไปบวกเข้า other1 = 6.93 + 2.5 = 9.43)
      if (k === 'cardFee') { out.cardFee = amt; continue; }
      if (k === 'cardFeeRate') { out.cardFeeRate = amt; continue; }
      if (k === 'cash') out.cash += amt;
      else if (k === 'transfer' || k === 'qr') out.qr += amt;
      else if (k === 'card' || k === 'credit') out.credit += amt;
      else if (k === 'voucher') out.voucher += amt;
      else { out.other1 += amt; out.otherType1 = k; }
    }
    const used = ['cash', 'qr', 'credit', 'voucher', 'other1'].filter(k => out[k]);
    out.paidType = used.length > 1 ? 'SPLIT' : ({ cash: 'CASH', qr: 'QR', credit: 'CREDIT', voucher: 'VOUCHER' }[used[0]] || 'OTHER');
    return out;
  }
  if (m.startsWith('เงินสด')) { out.cash = total; out.paidType = 'CASH'; }
  else if (m.startsWith('เงินโอน') || /QR/i.test(m)) { out.qr = total; out.paidType = 'QR'; }
  else if (m.startsWith('บัตร')) { out.credit = total; out.paidType = 'CREDIT'; }
  else if (/voucher/i.test(m)) { out.voucher = total; out.paidType = 'VOUCHER'; }
  else { out.other1 = total; out.otherType1 = m; out.paidType = 'OTHER'; }
  return out;
}

export function createHumlai({ q }) {
  const HDB = ident(env('HUMLAI_DB_NAME', 'HumLaiPOS'));
  const IDB = ident(env('QCRD_DB_NAME', 'InventoryNarai'));
  const VAT = num(env('HUMLAI_VAT_RATE', '7'));

  /** สาขาที่ลงทะเบียนไว้ใน hr_branch + alias ของ HumLai → { rawId(lower): {code, outletId, openedAt, branchId} } */
  async function readBranches() {
    const regs = await q(`
      SELECT branch_code, outlet_id, pos_db_key, CONVERT(varchar(10), opened_at, 120) AS opened_at, status
      FROM [${IDB}].dbo.hr_branch
      WHERE pos_db_key LIKE @p`, { p: POS_KEY_PREFIX + '%' });
    const byBranch = {};
    for (const r of regs) {
      const branchId = str(r.pos_db_key).slice(POS_KEY_PREFIX.length);
      if (!branchId || r.outlet_id === null || r.outlet_id === undefined) continue;
      byBranch[branchId.toLowerCase()] = {
        code: str(r.branch_code), outletId: Number(r.outlet_id), openedAt: str(r.opened_at) || null,
        branchId, status: str(r.status),
      };
    }
    let aliases = {};
    try {
      const rows = await q(`SELECT [value] FROM [${HDB}].dbo.Settings WHERE [key] = 'branch_aliases'`);
      aliases = rows.length ? JSON.parse(rows[0].value || '{}') || {} : {};
    } catch { aliases = {}; }
    const map = { ...byBranch };
    for (const [from, to] of Object.entries(aliases)) {
      const target = byBranch[str(to).toLowerCase()];
      if (target && str(from)) map[str(from).toLowerCase()] = { ...target, aliasOf: str(from) };
    }
    return map;
  }

  async function hasMenuMap() {
    const r = await q(`SELECT CASE WHEN OBJECT_ID(N'[${IDB}].dbo.humlai_menu_map', N'U') IS NULL THEN 0 ELSE 1 END AS ok`);
    return !!(r[0] && r[0].ok);
  }

  /**
   * WHERE ร่วมของบิล: ช่วงวันที่ (เวลาชำระ ตามเวลาไทย) + สาขาที่ลงทะเบียน + ไม่ถูกยกเลิก
   * voided = true → กลับด้าน: เอาเฉพาะบิลที่ยกเลิกแล้ว (มีแถวใน BillVoids) — ไว้แสดงเฉย ๆ ไม่นับยอด
   */
  function billFilter(range, branches, voided = false) {
    const { start, end, outlet } = range;
    if (!isDate(start) || !isDate(end)) throw new Error('ต้องมี start และ end รูปแบบ YYYY-MM-DD');
    let keys = Object.keys(branches);
    if (outlet !== undefined && outlet !== null && String(outlet).trim() !== '') {
      keys = keys.filter(k => String(branches[k].outletId) === String(outlet).trim());
    }
    const params = { start: `${start} 00:00:00`, end: `${end} 23:59:59` };
    if (!keys.length) return null;   // ไม่มีสาขาที่ต้องอ่าน → คืนว่างโดยไม่ต้องยิง SQL
    const inList = keys.map((k, i) => { params[`b${i}`] = k; return `@b${i}`; }).join(', ');
    // timestamp เก็บเป็นสตริง ISO มีโซน +07:00 → 19 ตัวแรกคือเวลาไทยอยู่แล้ว
    const where = `
      p.BranchId IN (${inList})
      AND TRY_CONVERT(datetime2(0), LEFT(p.[timestamp], 19), 126) BETWEEN @start AND @end
      AND ${voided ? '' : 'NOT '}EXISTS (SELECT 1 FROM [${HDB}].dbo.BillVoids v WHERE v.OrderNumber = p.orderNumber)`;
    return { where, params };
  }

  /** ตัดบิลก่อนวันเปิดสาขา (ช่วงทดลองระบบ) */
  const afterOpening = (branches, rawBranchId, day) => {
    const b = branches[str(rawBranchId).toLowerCase()];
    return b && (!b.openedAt || day >= b.openedAt) ? b : null;
  };

  /**
   * เหตุผล/ผู้ยกเลิก/เวลายกเลิกของบิล (BillVoids ตัวล่าสุด) — ใช้เฉพาะโหมดบิลที่ยกเลิก
   * VoidedAt เก็บเป็นสตริง ISO เวลาไทย → 19 ตัวแรกคือเวลาไทยอยู่แล้ว
   */
  const voidApply = (alias) => `
      OUTER APPLY (SELECT TOP (1) v.Reason, v.VoidedBy,
                          CONVERT(varchar(19), TRY_CONVERT(datetime2(0), LEFT(v.VoidedAt, 19), 126), 120) AS VoidedAt
                   FROM [${HDB}].dbo.BillVoids v WHERE v.OrderNumber = ${alias}.orderNumber
                   ORDER BY v.VoidedAt DESC) vd`;
  const voidCols = (voided) => voided
    ? 'vd.Reason AS voidReason, vd.VoidedBy AS voidedBy, vd.VoidedAt AS voidedAt'
    : 'CAST(NULL AS nvarchar(1)) AS voidReason, CAST(NULL AS nvarchar(1)) AS voidedBy, CAST(NULL AS varchar(19)) AS voidedAt';

  /**
   * บิล — หน้าตาแบบ /cpaidbetweendate
   * { voided: true } → บิลที่ยกเลิกแล้ว + billVoided/voidReason/voidedBy/voidTime (หน้ารายงานยอดการขายแสดงขีดฆ่า ไม่นับยอด)
   */
  async function readBills(range, { voided = false } = {}) {
    const branches = await readBranches();
    const f = billFilter(range, branches, voided);
    if (!f) return [];
    const rows = await q(`
      SELECT p.orderNumber, p.tableNo, p.paymentMethod, p.grandTotal, p.staff, p.splitDetail, p.BranchId,
             p.DiscountName, p.DiscountAmount, ${voidCols(voided)},
             CONVERT(varchar(19), TRY_CONVERT(datetime2(0), LEFT(p.[timestamp], 19), 126), 120) AS paidAt,
             (SELECT CONVERT(varchar(19), MIN(o.TsLocal), 120) FROM [${HDB}].dbo.Orders o WHERE o.OrderNumber = p.orderNumber) AS startAt
      FROM [${HDB}].dbo.PaymentSummary p${voided ? voidApply('p') : ''}
      WHERE ${f.where}
      ORDER BY paidAt`, f.params);
    const out = [];
    for (const r of rows) {
      const b = afterOpening(branches, r.BranchId, str(r.paidAt).slice(0, 10));
      if (!b) continue;
      const total = num(r.grandTotal);
      const ch = paymentChannels(r.paymentMethod, r.splitDetail, total);
      const { tax } = splitVat(total, VAT);
      out.push({
        outletID: b.outletId,
        branchCode: b.code,
        checkID: str(r.orderNumber),
        orderID: str(r.orderNumber),
        amount: total,
        billTotal: total,
        vat: tax,
        nonvat: null,
        paidType: ch.paidType,
        paidNote: str(r.paymentMethod),
        cash: ch.cash, qr: ch.qr, credit: ch.credit, voucher: ch.voucher,
        qrCredit: 0, alipay: 0, weChat: 0,
        other1: ch.other1, otherType1: ch.otherType1, other2: 0, otherType2: '',
        cardFee: ch.cardFee, cardFeeRate: ch.cardFeeRate,
        oc: 0, voucher1: 0,
        cover: 0, coverAd: 0, coverAll: 0,
        cashierName: str(r.staff),
        tableID: str(r.tableNo),
        date: str(r.paidAt),
        startTime: str(r.startAt) || str(r.paidAt),
        discountName: str(r.DiscountName),
        discountAmount: num(r.DiscountAmount),
        source: 'humlai',
        ...(voided ? { billVoided: true, voidReason: str(r.voidReason), voidedBy: str(r.voidedBy), voidTime: str(r.voidedAt) } : {}),
      });
    }
    return out;
  }

  /** ชื่อเมนู HumLai (ตัดช่องว่าง) → { id, name, nameEn, category, menuCode } · ชื่อซ้ำเอาตัวที่เปิดใช้งาน/ลำดับแรก */
  async function readMenuNames(mapped) {
    const rows = await q(`
      SELECT m.id, LTRIM(RTRIM(m.name)) AS name, m.nameEn,
             COALESCE(NULLIF(LTRIM(RTRIM(c.name)), N''), m.category) AS category,
             ${mapped ? 'mm.menu_code' : 'CAST(NULL AS nvarchar(50))'} AS menu_code
      FROM [${HDB}].dbo.Menu m
      LEFT JOIN [${HDB}].dbo.Categories c ON c.slug = m.category
      ${mapped ? `LEFT JOIN [${IDB}].dbo.humlai_menu_map mm ON mm.hl_menu_id = m.id COLLATE DATABASE_DEFAULT` : ''}
      ORDER BY m.isActive DESC, m.Seq`);
    const map = new Map();
    for (const r of rows) {
      const name = str(r.name);
      if (name && !map.has(name)) {
        map.set(name, { id: str(r.id), name, nameEn: str(r.nameEn), category: str(r.category), menuCode: str(r.menu_code) || null });
      }
    }
    return map;
  }

  /**
   * รายการในบิล — หน้าตาแบบ /ctranbetweendate (itemCode = menu_code เดิมของ QC/RD ถ้าผูกแล้ว)
   * { voided: true } → รายการของบิลที่ยกเลิกแล้ว ทุกแถว void = 'V' (ยกเลิกบิลตั้ง Orders เป็น cancelled ทั้งบิล
   *   จึงไม่กรอง cancelled) · voidTime = เวลายกเลิก · voidType = เหตุผล — ทุกหน้าที่ข้ามแถว void จึงไม่นับเอง
   */
  async function readItems(range, { voided = false } = {}) {
    const branches = await readBranches();
    const f = billFilter(range, branches, voided);
    if (!f) return [];
    const mapped = await hasMenuMap();
    const mapJoin = mapped
      ? `LEFT JOIN [${IDB}].dbo.humlai_menu_map mm ON mm.hl_menu_id = mi.id COLLATE DATABASE_DEFAULT`
      : '';
    const mapCol = mapped ? 'mm.menu_code' : 'CAST(NULL AS nvarchar(50))';
    const rows = await q(`
      WITH bills AS (
        SELECT p.orderNumber, p.BranchId, p.tableNo, p.staff, p.DiscountName, p.grandTotal, p.splitDetail, ${voidCols(voided)},
               CONVERT(varchar(19), TRY_CONVERT(datetime2(0), LEFT(p.[timestamp], 19), 126), 120) AS paidAt
        FROM [${HDB}].dbo.PaymentSummary p${voided ? voidApply('p') : ''}
        WHERE ${f.where}
      )
      SELECT b.orderNumber, b.BranchId, b.tableNo, b.staff, b.paidAt, b.DiscountName, b.grandTotal, b.splitDetail,
             b.voidReason, b.voidedBy, b.voidedAt,
             o.RowId, o.ItemDetail, o.DiningOption, o.Price, o.Quantity, o.RecordedBy,
             CONVERT(varchar(19), o.TsLocal, 120) AS postAt,
             mi.id AS menuId, mi.nameEn, mi.category AS menuCategory, ${mapCol} AS menuCode
      FROM bills b
      JOIN [${HDB}].dbo.Orders o ON o.OrderNumber = b.orderNumber
      OUTER APPLY (SELECT TOP (1) m.id, m.nameEn,
                          COALESCE(NULLIF(LTRIM(RTRIM(c.name)), N''), m.category) AS category
                   FROM [${HDB}].dbo.Menu m
                   LEFT JOIN [${HDB}].dbo.Categories c ON c.slug = m.category
                   WHERE LTRIM(RTRIM(m.name)) = LTRIM(RTRIM(o.ItemDetail))
                   ORDER BY m.isActive DESC, m.Seq) mi
      ${mapJoin}
      ${voided ? '' : "WHERE ISNULL(o.[Status], '') <> 'cancelled'"}
      ORDER BY b.paidAt, b.orderNumber, o.RowId`, f.params);
    // ช่องยกเลิกของแถว: บิลปกติ = ว่าง · บิลที่ยกเลิก = V + เวลา + เหตุผล (ผู้ยกเลิก)
    const voidOf = (r) => (voided
      ? { void: 'V', voidTime: str(r.voidedAt) || null, voidType: [str(r.voidReason), str(r.voidedBy) && `โดย ${str(r.voidedBy)}`].filter(Boolean).join(' · ') || 'ยกเลิกบิล', billVoided: true }
      : { void: null, voidTime: null, voidType: null });

    // บรรทัด "↳ …" = ตัวเลือก/ของในชุด (ราคา 0) — ส่วนที่เป็นชื่อเมนูจริงนับเป็นจำนวนชิ้นของเมนูนั้น (ดู setItemsOf)
    const menuByName = rows.some(r => isSubLine(r.ItemDetail)) ? await readMenuNames(mapped) : null;

    const out = [];
    const bills = new Map();   // chkCheckID → { base, billTotal, lineSum, name }
    let lastOrder = null, lastMainQty = 1;
    for (const r of rows) {
      const b = afterOpening(branches, r.BranchId, str(r.paidAt).slice(0, 10));
      if (!b) continue;
      if (str(r.orderNumber) !== lastOrder) { lastOrder = str(r.orderNumber); lastMainQty = 1; }
      if (isSubLine(r.ItemDetail)) {
        // ของแถมในชุด (เช่น เฉาก๊วย/น้ำใน SET อิ่มคุ้ม) — จำนวน = จำนวนรายการหลัก × จำนวนในตัวเลือก ราคา 0
        // ยอดเงินไม่เปลี่ยน (ราคาของบรรทัด ↳ ถ้ามี ยังไปอยู่ในบรรทัดปรับยอดของบิลเหมือนเดิม)
        // หมายเหตุอย่าง "ไม่ใส่ผักชี" ไม่ใช่ชื่อเมนู → ไม่นับ
        for (const it of setItemsOf(r.ItemDetail, menuByName)) {
          const m = it.menu;
          out.push({
            outletID: b.outletId, branchCode: b.code,
            chkCheckID: str(r.orderNumber), orderID: str(r.orderNumber), tableID: str(r.tableNo),
            waiterName: str(r.RecordedBy) || str(r.staff),
            postTime: str(r.postAt) || str(r.paidAt), startTime: str(r.postAt) || str(r.paidAt), prtOrdTime: null,
            ...voidOf(r), source: 'humlai',
            quantity: lastMainQty * it.qty,
            itemCode: m.menuCode || UNMAPPED_PREFIX + m.id,
            nameThai: m.name, nameEng: m.nameEn,
            unitPrice: 0, grossPrice: 0, tax: 0,
            diningOption: str(r.DiningOption),
            humlaiMenuId: m.id, hlCategory: m.category, mapped: !!m.menuCode,
            setItem: true,
          });
        }
        continue;
      }
      const qty = num(r.Quantity) || 1;
      lastMainQty = qty;
      const line = num(r.Price);
      const { gross, tax } = splitVat(line, VAT);
      const code = str(r.menuCode) || (r.menuId ? UNMAPPED_PREFIX + str(r.menuId) : UNMAPPED_PREFIX + '?');
      const base = {
        outletID: b.outletId, branchCode: b.code,
        chkCheckID: str(r.orderNumber), orderID: str(r.orderNumber), tableID: str(r.tableNo),
        waiterName: str(r.RecordedBy) || str(r.staff),
        postTime: str(r.postAt) || str(r.paidAt), startTime: str(r.postAt) || str(r.paidAt), prtOrdTime: null,
        ...voidOf(r), source: 'humlai',
      };
      out.push({
        ...base,
        quantity: qty,
        itemCode: code,
        nameThai: str(r.ItemDetail),
        nameEng: str(r.nameEn),
        unitPrice: round2(line / qty),
        grossPrice: gross,
        tax,
        diningOption: str(r.DiningOption),
        humlaiMenuId: str(r.menuId) || null,
        // หมวดของเมนูใน HumLai (ชื่อจาก Categories ของ slug ใน Menu.category) — หน้า ACC ใช้แทนเมื่อรหัสนี้ไม่มีหมวดฝั่ง QC/RD (เช่น HL:…)
        hlCategory: str(r.menuCategory),
        mapped: !!str(r.menuCode),
      });
      const bill = bills.get(base.chkCheckID) || {
        base, billTotal: num(r.grandTotal), lineSum: 0, name: str(r.DiscountName),
        card: paymentChannels('', r.splitDetail, num(r.grandTotal)),
      };
      bill.lineSum += line;
      bills.set(base.chkCheckID, bill);
    }
    // ส่วนต่างระหว่างผลรวมรายการกับยอดที่จ่ายจริง → รายการติดลบ 1 บรรทัดต่อบิล (แบบเดียวกับ NaraiPos)
    // ครอบทั้งส่วนลดที่บันทึกใน DiscountAmount (grandTotal เป็นยอดหลังหักแล้ว) และบิลที่ให้ของฟรีโดยไม่บันทึกส่วนลด
    // ผลคือ ผลรวมรายการของทุกบิล = billTotal เสมอ
    for (const { base, billTotal, lineSum, name, card } of bills.values()) {
      // ค่าธรรมเนียมบัตร (ยอดบิลรวมไว้แล้ว แต่ไม่มีใน Orders) → บรรทัดรหัส 101119 แบบเดียวกับ NaraiPos
      // หน้ายอดรายวันจึงแยกไปคอลัมน์ "ค่าธรรมเนียม 2.5%" ให้เอง ไม่ปนเป็น "ปรับยอดให้ตรงบิล"
      const fee = card && card.cardFee > 0 ? round2(card.cardFee) : 0;
      if (fee) {
        const fv = splitVat(fee, VAT);
        out.push({
          ...base, quantity: 1, itemCode: CARD_FEE_CODE,
          nameThai: `ค่าธรรมเนียมบัตรเครดิต${card.cardFeeRate ? ` ${+card.cardFeeRate}%` : ''}`, nameEng: 'Card fee',
          unitPrice: fee, grossPrice: fv.gross, tax: fv.tax, diningOption: '', humlaiMenuId: null, hlCategory: '', mapped: true,
        });
      }
      const diff = round2(billTotal - lineSum - fee);
      if (Math.abs(diff) < 0.01) continue;
      const { gross, tax } = splitVat(diff, VAT);
      out.push({
        ...base, quantity: 1, itemCode: DISCOUNT_CODE,
        nameThai: diff < 0 ? `ส่วนลด${name ? ' ' + name : ''}` : 'ปรับยอดให้ตรงบิล', nameEng: diff < 0 ? 'Discount' : 'Adjustment',
        unitPrice: diff, grossPrice: gross, tax, diningOption: '', humlaiMenuId: null, hlCategory: '', mapped: false,
      });
    }
    return out;
  }

  /**
   * เมนู HumLai ทั้งหมด + ผูกกับ menu_code ไหนอยู่ + ตัวที่ชื่อตรงกันใน qcrd_menu (ไว้ช่วยผูก)
   * + ยอดขาย 30 วันล่าสุดของแต่ละเมนู (จับด้วยชื่อแบบเดียวกับ readItems) ไว้เรียงว่าตัวไหนควรผูกก่อน
   *   ยอดนี้นับคร่าว ๆ จาก Orders ที่ไม่ cancelled ไม่ได้ตัดบิลที่ void — ใช้จัดลำดับเท่านั้น
   */
  async function readMenuMap() {
    const mapped = await hasMenuMap();
    const rows = await q(`
      WITH sold AS (
        SELECT LTRIM(RTRIM(o.ItemDetail)) AS nm, SUM(ISNULL(o.Quantity, 1)) AS qty, SUM(ISNULL(o.Price, 0)) AS amt
        FROM [${HDB}].dbo.Orders o
        WHERE o.TsLocal >= DATEADD(day, -30, SYSDATETIME())
          AND ISNULL(o.[Status], '') <> 'cancelled'
          AND LEFT(LTRIM(ISNULL(o.ItemDetail, N'')), 1) <> N'↳'
        GROUP BY LTRIM(RTRIM(o.ItemDetail))
      )
      SELECT m.id, m.name, m.nameEn, COALESCE(NULLIF(LTRIM(RTRIM(cat.name)), N''), m.category) AS category, m.price, m.isActive,
             ${mapped ? 'mm.menu_code, mm.match_type' : 'CAST(NULL AS nvarchar(50)) AS menu_code, CAST(NULL AS nvarchar(20)) AS match_type'},
             q.menu_name AS mapped_name,
             s.qty AS sold_qty, s.amt AS sold_amt,
             (SELECT STRING_AGG(c.menu_code, ',') FROM [${IDB}].dbo.qcrd_menu c
               WHERE LTRIM(RTRIM(c.menu_name)) = LTRIM(RTRIM(m.name)) COLLATE DATABASE_DEFAULT) AS same_name
      FROM [${HDB}].dbo.Menu m
      LEFT JOIN [${HDB}].dbo.Categories cat ON cat.slug = m.category
      ${mapped ? `LEFT JOIN [${IDB}].dbo.humlai_menu_map mm ON mm.hl_menu_id = m.id COLLATE DATABASE_DEFAULT` : ''}
      LEFT JOIN [${IDB}].dbo.qcrd_menu q ON q.menu_code = ${mapped ? 'mm.menu_code' : 'NULL'}
      LEFT JOIN sold s ON s.nm = LTRIM(RTRIM(m.name))
      ORDER BY m.Seq`);
    return {
      mapTable: mapped,
      menus: rows.map(r => ({
        hlMenuId: str(r.id), name: str(r.name), nameEn: str(r.nameEn), category: str(r.category),
        price: num(r.price), active: !!r.isActive,
        menuCode: str(r.menu_code) || null, mappedName: str(r.mapped_name) || null, matchType: str(r.match_type) || null,
        soldQty: num(r.sold_qty), soldAmt: round2(num(r.sold_amt)),
        sameName: str(r.same_name) ? str(r.same_name).split(',') : [],
      })),
    };
  }

  /** ต่อได้ไม่ได้ + สาขาที่ผูกแล้ว + มีตารางจับคู่เมนูหรือยัง */
  async function ping() {
    const branches = await readBranches();
    const mapTable = await hasMenuMap();
    let mapCount = null;
    if (mapTable) mapCount = num((await q(`SELECT COUNT(*) AS n FROM [${IDB}].dbo.humlai_menu_map WHERE menu_code IS NOT NULL`))[0]?.n);
    const posBranches = await q(`SELECT id, billPrefix, isActive FROM [${HDB}].dbo.Branches ORDER BY Seq`);
    return {
      ok: true,
      db: HDB,
      vatRate: VAT,
      branches: Object.entries(branches).map(([raw, b]) => ({ rawBranchId: raw, ...b })),
      unregistered: posBranches.map(b => str(b.id)).filter(id => !branches[id.toLowerCase()]),
      menuMapTable: mapTable,
      mappedMenus: mapCount,
    };
  }

  /**
   * บันทึกการเตรียม / การทิ้ง จากหลังบ้าน HumLai (dbo.Waste kind = prep / waste — ไม่ใช่บิล)
   * หน้าตาแบบแถว Ctrans ให้หน้า ACC › รายละเอียดรายการต่อท้ายได้ (ใช้หน้านั้นหน้าเดียว ไม่ไปปนยอดขาย/ต้นทุนหน้าอื่น)
   *   tableID = 'เตรียม' / 'ทิ้ง' → lib/prepWasteReport.js detailKind แยกประเภทให้เอง
   *   itemCode = SourceCode (รหัสเมนู QC/RD ของรายการเตรียม) → หน้าเว็บคิดต้นทุนจากตารางต้นทุนเดียวกับยอดขาย
   *   logValue = Waste.Value (มูลค่าที่ HumLai คิดไว้ตอนบันทึกการทิ้ง) — มีค่า = ใช้ค่านี้เป็นต้นทุน
   * ช่วงวันดูจาก TsLocal (เวลาไทยที่บันทึก) · สาขาจาก Waste.branch (= BranchId ของ HumLai) ผ่าน hr_branch เหมือนบิล
   */
  async function readPrepWaste(range) {
    const branches = await readBranches();
    const { start, end, outlet } = range;
    if (!isDate(start) || !isDate(end)) throw new Error('ต้องมี start และ end รูปแบบ YYYY-MM-DD');
    let keys = Object.keys(branches);
    if (outlet !== undefined && outlet !== null && String(outlet).trim() !== '') {
      keys = keys.filter(k => String(branches[k].outletId) === String(outlet).trim());
    }
    if (!keys.length) return [];
    const params = { start: `${start} 00:00:00`, end: `${end} 23:59:59` };
    const inList = keys.map((k, i) => { params[`b${i}`] = k; return `@b${i}`; }).join(', ');
    // SourceCode / Value เพิ่มทีหลัง (sql:init ของ HumLai) — ฐานที่ยังไม่มีคอลัมน์ก็ยังอ่านได้
    const has = (await q(`SELECT COL_LENGTH(N'[${HDB}].dbo.Waste', N'SourceCode') AS sc, COL_LENGTH(N'[${HDB}].dbo.Waste', N'Value') AS v`))[0] || {};
    const rows = await q(`
      SELECT w.RowId, COALESCE(bx.id, LTRIM(RTRIM(w.branch))) AS branch, w.itemName, w.category, w.qty, w.unit, w.note, w.staff, w.kind, w.itemType,
             CONVERT(varchar(19), w.TsLocal, 120) AS at,
             ${has.sc ? 'w.SourceCode' : 'CAST(NULL AS nvarchar(60))'} AS sourceCode,
             ${has.v ? 'w.[Value]' : 'CAST(NULL AS decimal(18,2))'} AS logValue
      FROM [${HDB}].dbo.Waste w
      -- ช่องสาขาของหน้าบันทึกพิมพ์เองได้ ส่วนใหญ่เป็นรหัส (UHC) บางเครื่องเป็นชื่อสาขา → แปลงชื่อกลับเป็นรหัสก่อนเทียบ
      OUTER APPLY (SELECT TOP (1) b.id FROM [${HDB}].dbo.Branches b
                   WHERE b.id = LTRIM(RTRIM(w.branch)) OR LTRIM(RTRIM(b.name)) = LTRIM(RTRIM(w.branch))
                   ORDER BY CASE WHEN b.id = LTRIM(RTRIM(w.branch)) THEN 0 ELSE 1 END) bx
      WHERE w.kind IN (N'prep', N'waste')
        AND COALESCE(bx.id, LTRIM(RTRIM(w.branch))) IN (${inList})
        AND w.TsLocal BETWEEN @start AND @end
      ORDER BY w.TsLocal, w.RowId`, params);
    const out = [];
    for (const r of rows) {
      const b = afterOpening(branches, r.branch, str(r.at).slice(0, 10));
      if (!b) continue;
      const kind = str(r.kind) === 'prep' ? 'prep' : 'waste';
      const qty = num(r.qty);
      const unit = str(r.unit);
      out.push({
        outletID: b.outletId, branchCode: b.code,
        chkCheckID: '', orderID: `HL-LOG-${r.RowId}`,
        tableID: kind === 'prep' ? 'เตรียม' : 'ทิ้ง',
        waiterName: str(r.staff),
        postTime: str(r.at), startTime: str(r.at), prtOrdTime: str(r.at),
        void: null, voidTime: null, voidType: null,
        quantity: qty,
        itemCode: str(r.sourceCode) || UNMAPPED_PREFIX + 'LOG',
        nameThai: unit ? `${str(r.itemName)} (${unit})` : str(r.itemName),
        nameEng: '',
        unitPrice: 0, grossPrice: 0, tax: 0,
        diningOption: '', humlaiMenuId: null, mapped: !!str(r.sourceCode),
        logValue: r.logValue === null || r.logValue === undefined ? null : num(r.logValue),
        logNote: str(r.note), logCategory: str(r.category), logItemType: str(r.itemType),
        source: 'humlai', kitchenLog: kind,
      });
    }
    return out;
  }

  /* ──────────────── สลิปโอนเงิน (ACC › ตรวจรายการโอนเงิน) ────────────────
   * ลูกค้าแนบสลิปที่หน้าสั่งอาหารของ HumLai → ระบบตรวจกับธนาคาร (EasySlip) เก็บผลไว้ที่ dbo.SlipChecks
   *   1 แถว = การแนบ 1 ครั้ง · TransRef = เลขอ้างอิงรายการจากธนาคาร · บิลจาก OrderNumber หรือ KioskPayments (พนักงานรับเงินเอง)
   * หน้าตาข้อมูลชุดเดียวกับหน้า หลังบ้าน › รายงานสลิปโอนเงิน ของ HumLai (api/_lib/slipVerify.js getSlipReport / getSlipBill)
   */
  const SLIP_MAX_DAYS = 93;
  const SLIP_MAX_ROWS = 20000;
  const AUTO_BY = 'ตรวจสลิปอัตโนมัติ';
  const thaiIso = (v) => {
    if (!v) return '';
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? '' : new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 19);
  };
  const slipKind = (r) => {
    if (['passed', 'failed', 'error'].includes(r.Result)) return r.Result;
    return r.Result === 'waiting' && r.PayStatus === 'pending' ? 'waiting' : 'error';
  };
  const slipBill = (r) => {
    if (r.OrderNumber) return { no: str(r.OrderNumber), by: r.respondedBy && r.respondedBy !== AUTO_BY ? str(r.respondedBy) : 'auto' };
    if (r.PayStatus === 'approved' && r.PayOrder) return { no: str(r.PayOrder), by: r.respondedBy === AUTO_BY ? 'auto' : str(r.respondedBy) };
    return { no: '', by: '' };
  };
  const slipTablesReady = async () => {
    const r = await q(`SELECT CASE WHEN OBJECT_ID(N'[${HDB}].dbo.SlipChecks', N'U') IS NULL THEN 0 ELSE 1 END AS ok`);
    return !!(r[0] && r[0].ok);
  };

  /** สลิปทุกใบในช่วงวันที่ (วันที่ลูกค้าแนบ ตามเวลาไทย) ของสาขาที่ลงทะเบียน */
  async function readSlips(range) {
    const { start, end, outlet } = range;
    if (!isDate(start) || !isDate(end)) throw new Error('ต้องมี start และ end รูปแบบ YYYY-MM-DD');
    const [from, to] = start <= end ? [start, end] : [end, start];
    if ((Date.parse(to) - Date.parse(from)) / 864e5 + 1 > SLIP_MAX_DAYS) throw new Error(`เลือกช่วงวันที่ได้ไม่เกิน ${SLIP_MAX_DAYS} วัน`);
    if (!(await slipTablesReady())) return { slips: [], truncated: false, ready: false };
    const branches = await readBranches();
    let keys = Object.keys(branches);
    if (outlet !== undefined && outlet !== null && String(outlet).trim() !== '') {
      keys = keys.filter(k => String(branches[k].outletId) === String(outlet).trim());
    }
    if (!keys.length) return { slips: [], truncated: false, ready: true };
    // CreatedAt (UTC มี index) ตัดช่วงคร่าว ๆ ก่อน แล้วกรองด้วยวันที่ไทยของแถว (CreatedTh)
    const utc = (ms) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
    const params = {
      from, to,
      fromUtc: utc(Date.parse(`${from}T00:00:00+07:00`) - 3600e3),
      toUtc: utc(Date.parse(`${to}T00:00:00+07:00`) + 25 * 3600e3),
    };
    const inList = keys.map((k, i) => { params[`b${i}`] = k; return `@b${i}`; }).join(', ');
    let rows = await q(`
      SELECT TOP (${SLIP_MAX_ROWS + 1}) c.Id, c.BranchId, c.TableNo, c.Expected, c.Amount, c.TransRef, c.SlipDate, c.SenderName, c.SenderBank, c.Receiver,
             c.Result, c.Reason, c.OrderNumber, c.CreatedTh, CASE WHEN c.ImageBytes IS NULL THEN 0 ELSE 1 END AS HasImage,
             p.[status] AS PayStatus, p.orderNumber AS PayOrder, p.respondedBy, p.dining
      FROM [${HDB}].dbo.SlipChecks c LEFT JOIN [${HDB}].dbo.KioskPayments p ON p.id = c.PaymentId
      WHERE c.CreatedAt >= @fromUtc AND c.CreatedAt < @toUtc AND LEFT(c.CreatedTh, 10) BETWEEN @from AND @to
        AND c.BranchId IN (${inList})
      ORDER BY c.Id DESC`, params);
    const truncated = rows.length > SLIP_MAX_ROWS;
    if (truncated) rows = rows.slice(0, SLIP_MAX_ROWS);
    const slips = [];
    for (const r of rows) {
      const at = str(r.CreatedTh).slice(0, 19);
      const b = afterOpening(branches, r.BranchId, at.slice(0, 10));
      if (!b) continue;
      const kind = slipKind(r);
      const bill = slipBill(r);
      slips.push({
        id: r.Id, outletID: b.outletId, branchCode: b.code, humlaiBranch: str(r.BranchId),
        tableNo: str(r.TableNo), dining: str(r.dining), at, slipAt: thaiIso(r.SlipDate),
        expected: r.Expected === null || r.Expected === undefined ? null : num(r.Expected),
        amount: r.Amount === null || r.Amount === undefined ? null : num(r.Amount),
        transRef: str(r.TransRef), senderName: str(r.SenderName), senderBank: str(r.SenderBank), receiver: str(r.Receiver),
        kind, duplicate: kind === 'failed' && /ถูกใช้ชำระไปแล้ว/.test(str(r.Reason)),
        reason: kind === 'error' && r.Result === 'waiting' ? 'ธนาคารยังไม่ยืนยันรายการ (หยุดตรวจซ้ำแล้ว)' : str(r.Reason),
        orderNumber: bill.no, billBy: bill.by, hasImage: !!r.HasImage,
      });
    }
    return { slips, truncated, ready: true };
  }

  /** บิลของสลิปหนึ่งใบ: รายการอาหาร + การชำระ + สลิปทุกใบของการชำระนั้น */
  async function readSlipBill(id) {
    const sid = Number(id);
    if (!Number.isInteger(sid) || sid <= 0) throw Object.assign(new Error('ไม่ได้ระบุสลิป'), { badRequest: true });
    const c = (await q(`
      SELECT c.Id, c.PaymentId, c.BranchId, c.TableNo, c.OrderNumber, c.Result, p.[status] AS PayStatus, p.orderNumber AS PayOrder, p.respondedBy, p.dining
      FROM [${HDB}].dbo.SlipChecks c LEFT JOIN [${HDB}].dbo.KioskPayments p ON p.id = c.PaymentId WHERE c.Id = @id`, { id: sid }))[0];
    if (!c) throw Object.assign(new Error('ไม่พบสลิปนี้'), { notFound: true });
    const branches = await readBranches();
    const br = branches[str(c.BranchId).toLowerCase()];
    if (!br) throw Object.assign(new Error('ไม่พบสลิปนี้'), { notFound: true });
    const bill = slipBill(c);
    if (!bill.no) throw Object.assign(new Error('สลิปนี้ยังไม่มีบิล (ตรวจไม่ผ่าน และพนักงานยังไม่ได้รับเงิน)'), { notFound: true });
    const lines = await q(`SELECT ItemDetail, Price, Quantity, TotalAmount, [Status], DiningOption, CustomerName, [Timestamp]
      FROM [${HDB}].dbo.Orders WHERE OrderNumber = @n ORDER BY RowId ASC`, { n: bill.no });
    const items = [];
    for (const row of lines) {
      const detail = str(row.ItemDetail);
      if (!detail) continue;
      if (detail.startsWith('↳')) {
        const last = items[items.length - 1];
        const opt = detail.replace(/^↳\s*/, '');
        if (last && opt) last.options.push(opt);
        continue;
      }
      items.push({ name: detail, options: [], qty: num(row.Quantity) || 1, amount: num(row.Price) });
    }
    const payCols = 'TOP (1) [timestamp], tableNo, paymentMethod, grandTotal, staff';
    let pay;
    try { pay = (await q(`SELECT ${payCols}, DiscountName, DiscountAmount FROM [${HDB}].dbo.PaymentSummary WHERE orderNumber = @n ORDER BY RowId DESC`, { n: bill.no }))[0]; }
    catch { pay = (await q(`SELECT ${payCols} FROM [${HDB}].dbo.PaymentSummary WHERE orderNumber = @n ORDER BY RowId DESC`, { n: bill.no }))[0]; }
    pay = pay || {};
    const first = lines[0] || {};
    const slips = (await q(`
      SELECT Id, Amount, TransRef, SlipDate, SenderName, SenderBank, Result, Reason, CreatedTh, CASE WHEN ImageBytes IS NULL THEN 0 ELSE 1 END AS HasImage
      FROM [${HDB}].dbo.SlipChecks WHERE PaymentId = @p ORDER BY Id ASC`, { p: c.PaymentId })).map(s => ({
      id: s.Id, amount: s.Amount === null || s.Amount === undefined ? null : num(s.Amount), transRef: str(s.TransRef), slipAt: thaiIso(s.SlipDate),
      senderName: str(s.SenderName), senderBank: str(s.SenderBank),
      kind: ['passed', 'failed', 'error', 'waiting'].includes(s.Result) ? s.Result : 'error',
      reason: str(s.Reason), at: str(s.CreatedTh).slice(0, 19), hasImage: !!s.HasImage,
    }));
    return {
      bill: {
        orderNumber: bill.no, outletID: br.outletId, branchCode: br.code, humlaiBranch: str(c.BranchId),
        tableNo: str(pay.tableNo) || str(c.TableNo) || str(first.CustomerName), dining: str(c.dining) || str(first.DiningOption),
        at: str(pay.timestamp || first.Timestamp), paymentMethod: str(pay.paymentMethod), staff: str(pay.staff), by: bill.by,
        total: pay.grandTotal !== null && pay.grandTotal !== undefined ? num(pay.grandTotal) : (first.TotalAmount !== null && first.TotalAmount !== undefined ? num(first.TotalAmount) : null),
        discountName: str(pay.DiscountName), discountAmount: num(pay.DiscountAmount),
        cancelled: (lines.length > 0 && lines.every(l => str(l.Status).toLowerCase() === 'cancelled')),
        found: lines.length > 0, items,
      },
      slips,
    };
  }

  /** รูปสลิป (HumLai เก็บรูปไว้ตามจำนวนวันที่ตั้ง แล้วลบเหลือแต่ข้อมูล) */
  async function readSlipImage(id) {
    const sid = Number(id);
    if (!Number.isInteger(sid) || sid <= 0) throw Object.assign(new Error('ไม่ได้ระบุสลิป'), { badRequest: true });
    const r = (await q(`SELECT BranchId, ImageType, ImageBytes FROM [${HDB}].dbo.SlipChecks WHERE Id = @id`, { id: sid }))[0];
    const branches = r ? await readBranches() : {};
    if (!r || !r.ImageBytes || !branches[str(r.BranchId).toLowerCase()]) {
      throw Object.assign(new Error('ไม่พบรูปสลิป (รูปเก่าถูกลบตามที่ตั้งไว้ในระบบตรวจสลิป)'), { notFound: true });
    }
    return { type: /^image\/[a-z0-9.+-]+$/i.test(str(r.ImageType)) ? str(r.ImageType) : 'image/jpeg', bytes: r.ImageBytes };
  }

  return { ping, readBranches, readBills, readItems, readMenuMap, readPrepWaste, readSlips, readSlipBill, readSlipImage };
}
