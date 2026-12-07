// ยอดขายจาก HumLaiPOS (ข้าวมันไก่หำไหล) — แปลงให้หน้าตาเหมือน NaraiPos dbo.Cpaid / dbo.Ctrans
// เพื่อให้แดชบอร์ดเดิมรวมยอดและแยกตามสาขาได้โดยไม่ต้องรู้ว่ามาจากคนละ POS
//
// ใช้ร่วมกันทั้ง host-server (host-server/humlai-db.js) และฝั่ง Vercel ในอนาคต — ส่ง q() เข้ามาเอง
// อ่านอย่างเดียว ไม่เขียนอะไรลงฐานไหนเลย
//
// ── นิยามยอดขาย (ดูเหตุผลใน docs/humlai-sales.md) ──
//   บิล      = แถวใน HumLaiPOS.dbo.PaymentSummary (มีแถว = จ่ายเงินแล้ว) ที่ไม่อยู่ใน dbo.BillVoids
//   รายการ   = dbo.Orders ของบิลนั้น ไม่เอาบรรทัด "↳ …" (ตัวเลือก/หมายเหตุ ราคา 0) และไม่เอา cancelled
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
  const out = { cash: 0, qr: 0, credit: 0, voucher: 0, other1: 0, otherType1: '' };
  const m = str(method);
  let split = null;
  if (splitDetail) { try { split = JSON.parse(splitDetail); } catch { split = null; } }
  if (split && typeof split === 'object' && Object.keys(split).length) {
    for (const [k, v] of Object.entries(split)) {
      const amt = num(v);
      if (!amt) continue;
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

  /** WHERE ร่วมของบิล: ช่วงวันที่ (เวลาชำระ ตามเวลาไทย) + สาขาที่ลงทะเบียน + ไม่ถูกยกเลิก */
  function billFilter(range, branches) {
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
      AND NOT EXISTS (SELECT 1 FROM [${HDB}].dbo.BillVoids v WHERE v.OrderNumber = p.orderNumber)`;
    return { where, params };
  }

  /** ตัดบิลก่อนวันเปิดสาขา (ช่วงทดลองระบบ) */
  const afterOpening = (branches, rawBranchId, day) => {
    const b = branches[str(rawBranchId).toLowerCase()];
    return b && (!b.openedAt || day >= b.openedAt) ? b : null;
  };

  /** บิล — หน้าตาแบบ /cpaidbetweendate */
  async function readBills(range) {
    const branches = await readBranches();
    const f = billFilter(range, branches);
    if (!f) return [];
    const rows = await q(`
      SELECT p.orderNumber, p.tableNo, p.paymentMethod, p.grandTotal, p.staff, p.splitDetail, p.BranchId,
             p.DiscountName, p.DiscountAmount,
             CONVERT(varchar(19), TRY_CONVERT(datetime2(0), LEFT(p.[timestamp], 19), 126), 120) AS paidAt,
             (SELECT CONVERT(varchar(19), MIN(o.TsLocal), 120) FROM [${HDB}].dbo.Orders o WHERE o.OrderNumber = p.orderNumber) AS startAt
      FROM [${HDB}].dbo.PaymentSummary p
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
        oc: 0, voucher1: 0,
        cover: 0, coverAd: 0, coverAll: 0,
        cashierName: str(r.staff),
        tableID: str(r.tableNo),
        date: str(r.paidAt),
        startTime: str(r.startAt) || str(r.paidAt),
        discountName: str(r.DiscountName),
        discountAmount: num(r.DiscountAmount),
        source: 'humlai',
      });
    }
    return out;
  }

  /** รายการในบิล — หน้าตาแบบ /ctranbetweendate (itemCode = menu_code เดิมของ QC/RD ถ้าผูกแล้ว) */
  async function readItems(range) {
    const branches = await readBranches();
    const f = billFilter(range, branches);
    if (!f) return [];
    const mapped = await hasMenuMap();
    const mapJoin = mapped
      ? `LEFT JOIN [${IDB}].dbo.humlai_menu_map mm ON mm.hl_menu_id = mi.id COLLATE DATABASE_DEFAULT`
      : '';
    const mapCol = mapped ? 'mm.menu_code' : 'CAST(NULL AS nvarchar(50))';
    const rows = await q(`
      WITH bills AS (
        SELECT p.orderNumber, p.BranchId, p.tableNo, p.staff, p.DiscountName, p.grandTotal,
               CONVERT(varchar(19), TRY_CONVERT(datetime2(0), LEFT(p.[timestamp], 19), 126), 120) AS paidAt
        FROM [${HDB}].dbo.PaymentSummary p
        WHERE ${f.where}
      )
      SELECT b.orderNumber, b.BranchId, b.tableNo, b.staff, b.paidAt, b.DiscountName, b.grandTotal,
             o.RowId, o.ItemDetail, o.DiningOption, o.Price, o.Quantity, o.RecordedBy,
             CONVERT(varchar(19), o.TsLocal, 120) AS postAt,
             mi.id AS menuId, mi.nameEn, ${mapCol} AS menuCode
      FROM bills b
      JOIN [${HDB}].dbo.Orders o ON o.OrderNumber = b.orderNumber
      OUTER APPLY (SELECT TOP (1) m.id, m.nameEn FROM [${HDB}].dbo.Menu m
                   WHERE LTRIM(RTRIM(m.name)) = LTRIM(RTRIM(o.ItemDetail))
                   ORDER BY m.isActive DESC, m.Seq) mi
      ${mapJoin}
      WHERE ISNULL(o.[Status], '') <> 'cancelled'
        AND LEFT(LTRIM(ISNULL(o.ItemDetail, N'')), 1) <> N'↳'
      ORDER BY b.paidAt, b.orderNumber, o.RowId`, f.params);

    const out = [];
    const bills = new Map();   // chkCheckID → { base, billTotal, lineSum, name }
    for (const r of rows) {
      const b = afterOpening(branches, r.BranchId, str(r.paidAt).slice(0, 10));
      if (!b) continue;
      const qty = num(r.Quantity) || 1;
      const line = num(r.Price);
      const { gross, tax } = splitVat(line, VAT);
      const code = str(r.menuCode) || (r.menuId ? UNMAPPED_PREFIX + str(r.menuId) : UNMAPPED_PREFIX + '?');
      const base = {
        outletID: b.outletId, branchCode: b.code,
        chkCheckID: str(r.orderNumber), orderID: str(r.orderNumber), tableID: str(r.tableNo),
        waiterName: str(r.RecordedBy) || str(r.staff),
        postTime: str(r.postAt) || str(r.paidAt), startTime: str(r.postAt) || str(r.paidAt), prtOrdTime: null,
        void: null, voidTime: null, voidType: null, source: 'humlai',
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
        mapped: !!str(r.menuCode),
      });
      const bill = bills.get(base.chkCheckID) || { base, billTotal: num(r.grandTotal), lineSum: 0, name: str(r.DiscountName) };
      bill.lineSum += line;
      bills.set(base.chkCheckID, bill);
    }
    // ส่วนต่างระหว่างผลรวมรายการกับยอดที่จ่ายจริง → รายการติดลบ 1 บรรทัดต่อบิล (แบบเดียวกับ NaraiPos)
    // ครอบทั้งส่วนลดที่บันทึกใน DiscountAmount (grandTotal เป็นยอดหลังหักแล้ว) และบิลที่ให้ของฟรีโดยไม่บันทึกส่วนลด
    // ผลคือ ผลรวมรายการของทุกบิล = billTotal เสมอ
    for (const { base, billTotal, lineSum, name } of bills.values()) {
      const diff = round2(billTotal - lineSum);
      if (Math.abs(diff) < 0.01) continue;
      const { gross, tax } = splitVat(diff, VAT);
      out.push({
        ...base, quantity: 1, itemCode: DISCOUNT_CODE,
        nameThai: diff < 0 ? `ส่วนลด${name ? ' ' + name : ''}` : 'ปรับยอดให้ตรงบิล', nameEng: diff < 0 ? 'Discount' : 'Adjustment',
        unitPrice: diff, grossPrice: gross, tax, diningOption: '', humlaiMenuId: null, mapped: false,
      });
    }
    return out;
  }

  /** เมนู HumLai ทั้งหมด + ผูกกับ menu_code ไหนอยู่ + ตัวที่ชื่อตรงกันใน qcrd_menu (ไว้ช่วยผูก) */
  async function readMenuMap() {
    const mapped = await hasMenuMap();
    const rows = await q(`
      SELECT m.id, m.name, m.category, m.price, m.isActive,
             ${mapped ? 'mm.menu_code' : 'CAST(NULL AS nvarchar(50))'} AS menu_code,
             q.menu_name AS mapped_name,
             (SELECT STRING_AGG(c.menu_code, ',') FROM [${IDB}].dbo.qcrd_menu c
               WHERE LTRIM(RTRIM(c.menu_name)) = LTRIM(RTRIM(m.name)) COLLATE DATABASE_DEFAULT) AS same_name
      FROM [${HDB}].dbo.Menu m
      ${mapped ? `LEFT JOIN [${IDB}].dbo.humlai_menu_map mm ON mm.hl_menu_id = m.id COLLATE DATABASE_DEFAULT` : ''}
      LEFT JOIN [${IDB}].dbo.qcrd_menu q ON q.menu_code = ${mapped ? 'mm.menu_code' : 'NULL'}
      ORDER BY m.Seq`);
    return {
      mapTable: mapped,
      menus: rows.map(r => ({
        hlMenuId: str(r.id), name: str(r.name), category: str(r.category), price: num(r.price), active: !!r.isActive,
        menuCode: str(r.menu_code) || null, mappedName: str(r.mapped_name) || null,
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

  return { ping, readBranches, readBills, readItems, readMenuMap, readPrepWaste };
}
