// ใบรับของ (GR) จากผู้ขาย — ส่วนต่อของใบสั่งซื้อ (lib/purchaseSql.mjs เรียกใช้ไฟล์นี้)
//
//   dbo.po_receipt       หัวใบรับ — kind 'po' = รับตามใบ PO · 'direct' = รับโดยไม่มีใบ PO
//   dbo.po_receipt_line  ของที่รับจริง + ยอด/ราคาในใบ PO ณ ตอนรับ (ไว้ให้ออฟฟิศเทียบ)
//
// สโตร์เป็นคนรับและยกเลิกใบรับ (narai-storefct → host-server /sheets/store-po) · ออฟฟิศเป็นคนตรวจ
// ยอดที่รับแล้วของใบ PO คิดสดจากใบรับที่ยังไม่ถูกยกเลิกเสมอ ไม่ได้เก็บซ้ำไว้ในใบ PO
//
// สต๊อก — บวกเฉพาะใบที่ status = 'ok' (รับตรงตามใบ PO หรือออฟฟิศยืนยัน/แก้ไขแล้ว) เป็นหน่วยสต๊อก = qty × conv
//   stock 'wh' คลังกลาง  lib/warehouseSql.mjs คำนวณสดจากใบรับ ไม่ต้องเขียนอะไรเพิ่ม
//   stock 'kt' ครัวกลาง  syncKitchen เขียนลง dbo.kitchen_material_receipt ให้หน้าวัตถุดิบคงเหลือของครัวนับต่อเอง
//   เข้าที่สาขา        ไม่บวก — สต๊อกสาขาใช้ยอดนับอย่างเดียว ไม่มีบัญชีรับเข้า
import { itemKey, lineAmount, needQty, round2, calcPo, VAT_TYPES, OPEN, poStatusText, stockByName } from './purchaseCalc.mjs';

export const RECEIPT_DDL = [
  ['po_receipt', `CREATE TABLE dbo.po_receipt (
    gr_id       INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_po_receipt PRIMARY KEY,
    gr_no       VARCHAR(20)   NOT NULL CONSTRAINT UQ_po_receipt_no UNIQUE,
    req_id      VARCHAR(40)   NOT NULL CONSTRAINT UQ_po_receipt_req UNIQUE,
    kind        VARCHAR(10)   NOT NULL,
    po_id       INT           NULL,
    gr_date     DATE          NOT NULL,
    vendor_id   INT           NULL,
    vendor_name NVARCHAR(200) NOT NULL,
    dest        NVARCHAR(100) NOT NULL,
    inv_no      NVARCHAR(50)  NULL,
    inv_total   DECIMAL(18,2) NULL,
    vat         VARCHAR(4)    NOT NULL DEFAULT ('none'),
    disc        DECIMAL(18,4) NOT NULL DEFAULT (0),
    why         NVARCHAR(200) NULL,
    note        NVARCHAR(500) NULL,
    status      VARCHAR(10)   NOT NULL,
    net_total   DECIMAL(18,2) NOT NULL DEFAULT (0),
    ver         INT           NOT NULL DEFAULT (1),
    created_by  NVARCHAR(100) NULL,
    checked_by  NVARCHAR(100) NULL,
    INDEX IX_po_receipt_date (gr_date),
    INDEX IX_po_receipt_po (po_id),
    INDEX IX_po_receipt_vendor (vendor_id, gr_date)
  )`],
  ['po_receipt_line', `CREATE TABLE dbo.po_receipt_line (
    gr_id      INT           NOT NULL,
    seq        INT           NOT NULL,
    item_key   NVARCHAR(50)  NOT NULL,
    item_code  NVARCHAR(50)  NOT NULL,
    item_name  NVARCHAR(300) NOT NULL,
    stock_unit NVARCHAR(50)  NULL,
    unit       NVARCHAR(50)  NOT NULL,
    conv       DECIMAL(18,4) NOT NULL DEFAULT (1),
    qty        DECIMAL(18,4) NOT NULL,
    price      DECIMAL(18,4) NOT NULL DEFAULT (0),
    disc       DECIMAL(18,4) NOT NULL DEFAULT (0),
    in_po      BIT           NOT NULL DEFAULT (0),
    ord_qty    DECIMAL(18,4) NULL,
    store_qty  DECIMAL(18,4) NULL,
    rem_qty    DECIMAL(18,4) NULL,
    po_price   DECIMAL(18,4) NULL,
    why        NVARCHAR(200) NULL,
    CONSTRAINT PK_po_receipt_line PRIMARY KEY (gr_id, seq),
    INDEX IX_po_receipt_line_item (item_key)
  )`],
];

const str = (v) => (v === null || v === undefined ? '' : String(v).trim());
const numOrNull = (v) => (v === null || v === undefined ? null : Number(v));
const COLS = `r.gr_id, r.gr_no, r.kind, r.po_id, p.po_no, CONVERT(CHAR(10), r.gr_date, 23) AS gr_date, r.vendor_id, r.vendor_name, r.dest, r.stock,
  r.inv_no, r.inv_total, r.vat, r.disc, r.why, r.note, r.status, r.net_total, r.ver, r.created_by, r.checked_by`;

const lineOut = (r) => ({
  seq: r.seq, key: str(r.item_key), code: str(r.item_code), name: str(r.item_name), stockUnit: str(r.stock_unit), unit: str(r.unit),
  conv: Number(r.conv), qty: Number(r.qty), price: Number(r.price), disc: Number(r.disc), inPo: Boolean(r.in_po),
  ordQty: numOrNull(r.ord_qty), storeQty: numOrNull(r.store_qty), remQty: numOrNull(r.rem_qty), poPrice: numOrNull(r.po_price), why: str(r.why),
});
const receiptOut = (r, lines) => ({
  id: r.gr_id, no: str(r.gr_no), kind: str(r.kind), poId: r.po_id, poNo: str(r.po_no), date: str(r.gr_date), vendorId: r.vendor_id,
  vendorName: str(r.vendor_name), dest: str(r.dest), stock: str(r.stock) || stockByName(str(r.dest)), inv: str(r.inv_no), invTotal: numOrNull(r.inv_total), vat: str(r.vat), disc: Number(r.disc),
  why: str(r.why), note: str(r.note), status: str(r.status), total: Number(r.net_total), ver: r.ver,
  createdBy: str(r.created_by), checkedBy: str(r.checked_by), lines,
});

/**
 * @param q     ยิง query
 * @param core  ตัวช่วยจาก createPurchase: { bad, cut, amount, isDate, who, ready, ensure, write, log, readLog, loadPo, loadForWrite, learnPrices, loadVendor, readPlaces, qtyText, money }
 */
export function createReceipts({ q, core }) {
  const { bad, cut, amount, isDate, who, ready, ensure, write, log, readLog, loadPo, loadForWrite, learnPrices, loadVendor, readPlaces, qtyText, money } = core;

  async function loadReceipts(where, params, { top = 1000, tx = null } = {}) {
    const pick = `SELECT TOP (${top}) r.gr_id FROM dbo.po_receipt r WHERE ${where} ORDER BY r.gr_date DESC, r.gr_id DESC`;
    const heads = await q(`SELECT ${COLS} FROM dbo.po_receipt r LEFT JOIN dbo.po_order p ON p.po_id = r.po_id
      WHERE r.gr_id IN (${pick}) ORDER BY r.gr_date DESC, r.gr_id DESC`, params, tx);
    const lines = await q(`SELECT * FROM dbo.po_receipt_line WHERE gr_id IN (${pick}) ORDER BY gr_id, seq`, params, tx);
    const of = new Map();
    for (const l of lines) { if (!of.has(l.gr_id)) of.set(l.gr_id, []); of.get(l.gr_id).push(lineOut(l)); }
    return heads.map((h) => receiptOut(h, of.get(h.gr_id) || []));
  }

  /** ใบรับในช่วงวันที่ + ใบที่รอตรวจทุกใบ */
  async function readReceipts({ from, to }) {
    if (!isDate(str(from)) || !isDate(str(to))) throw bad('ช่วงวันที่ไม่ถูกต้อง');
    if (!(await ready())) return { receipts: [] };
    return {
      receipts: await loadReceipts("(r.gr_date BETWEEN CONVERT(DATE, @from, 23) AND CONVERT(DATE, @to, 23) OR r.status = 'check')",
        { from: str(from), to: str(to) }),
    };
  }

  async function readReceipt(id) {
    if (!(await ready())) throw bad('ไม่พบใบรับของนี้');
    const [receipt] = await loadReceipts('r.gr_id = @id', { id: Number(id) || 0 }, { top: 1 });
    if (!receipt) throw bad('ไม่พบใบรับของนี้');
    return { receipt, log: await readLog('gr', receipt.id) };
  }

  /** สถานะใบ PO หลังยอดรับหรือยอดที่ต้องรับเปลี่ยน — คืนสถานะใหม่ */
  async function settle(tx, poId, by, detail) {
    const [r] = await q(`SELECT o.status,
        SUM(CASE WHEN COALESCE(l.ask_qty, l.store_qty, l.qty) > ISNULL(g.qty, 0) THEN 1 ELSE 0 END) AS left_n,
        SUM(CASE WHEN g.qty > 0 THEN 1 ELSE 0 END) AS got_n
      FROM dbo.po_order o JOIN dbo.po_order_line l ON l.po_id = o.po_id
      LEFT JOIN (SELECT x.item_key, SUM(x.qty) AS qty FROM dbo.po_receipt_line x JOIN dbo.po_receipt r ON r.gr_id = x.gr_id
                  WHERE r.po_id = @id AND r.status <> 'void' GROUP BY x.item_key) g ON g.item_key = l.item_key
      WHERE o.po_id = @id GROUP BY o.status`, { id: poId }, tx);
    const next = !r.left_n ? 'done' : r.got_n ? 'partial' : 'approved';
    await q('UPDATE dbo.po_order SET status = @next, closed = 0, ver = ver + 1 WHERE po_id = @id', { id: poId, next }, tx);
    if (next === 'done' && r.status !== 'done') await log(tx, 'po', poId, by, 'รับของ ครบ', detail);
    return next;
  }

  /**
   * ใบรับที่เข้าครัวกลาง → บัญชีรับเข้าของครัว (ตารางของ office-server ใน Narai-branch เลขใบใช้เลข GR ของเรา)
   * ลบของเดิมของใบนี้แล้วใส่ใหม่ทุกครั้ง เรียกซ้ำกี่รอบก็ไม่บวกซ้ำ · ใบที่ยังไม่ยืนยันหรือยกเลิกแล้ว = ลบอย่างเดียว
   */
  async function syncKitchen(tx, id) {
    const [r] = await loadReceipts('r.gr_id = @id', { id }, { top: 1, tx });
    if (r.stock !== 'kt') return;
    const [t] = await q("SELECT OBJECT_ID(N'dbo.kitchen_material_receipt', N'U') AS t", {}, tx);
    if (!t.t) throw bad('ฐานนี้ยังไม่มีตารางสต๊อกครัวกลาง (dbo.kitchen_material_receipt) เลือกที่เข้าอื่นก่อน');
    await q('DELETE FROM dbo.kitchen_material_receipt WHERE doc_no = @no', { no: r.no }, tx);
    if (r.status !== 'ok') return;
    for (const l of r.lines) {
      const qty = Math.round(l.qty * l.conv * 1000) / 1000;
      if (!(qty > 0)) continue;
      await q(`INSERT INTO dbo.kitchen_material_receipt (doc_no, receive_date, item_key, item_code, item_name, qty, unit, source_name, note, recorder)
        VALUES (@no, CONVERT(DATE, @date, 23), @key, @code, @name, @qty, @unit, @source, @note, @by)`, {
        no: r.no, date: r.date, key: l.key, code: l.code, name: l.name.slice(0, 255), qty, unit: l.stockUnit || null,
        source: r.vendorName, note: r.poNo ? `ใบรับจากผู้ขาย ตาม ${r.poNo}` : 'ใบรับจากผู้ขาย ไม่มีใบ PO', by: r.createdBy || null,
      }, tx);
    }
  }

  /** ส่วนลดของบรรทัดและท้ายใบ เฉลี่ยจากใบ PO ตามจำนวน/มูลค่าที่รับจริง → { disc, total } (เติม l.disc ให้ด้วย) */
  function sumUp(lines, po, vat) {
    for (const l of lines) {
      const p = l.inPo && po?.lines.find((x) => x.key === l.key);
      l.disc = p && p.qty ? round2((p.disc * Math.min(l.qty, p.qty)) / p.qty) : 0;
    }
    const sub = lines.reduce((s, l) => s + lineAmount(l), 0);
    const poSub = po ? calcPo(po).sub : 0;
    const disc = po && po.disc && poSub ? round2(po.disc * Math.min(1, sub / poSub)) : 0;
    return { disc, total: calcPo({ lines, disc, vat }).total };
  }

  /** บรรทัดของที่รับ — รับตามใบ PO ใช้หน่วย/ยอดค้าง/ราคาจากใบในฐาน ไม่เชื่อที่หน้าเว็บส่งมา */
  function checkLines(list, po) {
    if (!Array.isArray(list)) throw bad('ข้อมูลรายการไม่ถูกต้อง');
    const seen = new Set();
    const out = [];
    for (const l of list) {
      const code = cut(l?.code, 50); const key = itemKey(code); const name = cut(l?.name, 300) || code;
      if (!key) throw bad('มีรายการที่ไม่มีรหัสสินค้า');
      if (seen.has(key)) throw bad(`${name} อยู่ในใบซ้ำกัน`);
      seen.add(key);
      const qty = amount(l.qty, `จำนวนของ ${name} `);
      if (!qty) continue;      // ไม่ได้ใส่จำนวน = รอบนี้ยังไม่มา
      const price = amount(l.price, `ราคาของ ${name} `);
      const p = po?.lines.find((x) => x.key === key);
      if (p) {
        const rem = Math.max(0, Math.round((needQty(p) - p.got) * 1e4) / 1e4);
        const why = qty === rem ? '' : cut(l.why, 200);
        if (qty !== rem && !why) throw bad(`เลือกเหตุผลที่ ${p.name} จำนวนไม่ตรงกับที่ค้างรับ`);
        out.push({
          ...p, qty, price,
          inPo: true, ordQty: p.qty, storeQty: p.storeQty, remQty: rem, poPrice: p.price, why,
        });
        continue;
      }
      const unit = cut(l.unit, 50); const conv = amount(l.conv, `ตัวแปลงหน่วยของ ${name} `);
      if (!unit || !conv) throw bad(`ใส่หน่วยและตัวแปลงหน่วยของ ${name}`);
      out.push({ key, code, name, stockUnit: cut(l.stockUnit, 50), unit, conv, qty, price, disc: 0, inPo: false, ordQty: null, storeQty: null, remQty: null, poPrice: null, why: '' });
    }
    if (!out.length) throw bad('ใส่จำนวนที่รับอย่างน้อย 1 รายการ');
    if (out.length > 100) throw bad('หนึ่งใบรับได้ไม่เกิน 100 รายการ');
    return out;
  }

  /**
   * สโตร์บันทึกรับของ
   * { reqId, kind, poId, poVer, vendorId, source, date, dest, inv, invTotal, why, note, lines, dupOk, by }
   * เลขใบส่งของเคยรับแล้ว = คืน { dup } ให้หน้าเว็บถามก่อน แล้วส่งมาใหม่พร้อม dupOk
   */
  async function saveReceipt(body) {
    const reqId = cut(body?.reqId, 40);
    if (!/^[\w-]{8,}$/.test(reqId)) throw bad('คำขอไม่ครบ โหลดหน้าเว็บใหม่แล้วลองอีกครั้ง');
    const isPo = body.kind === 'po';
    if (!isPo && body.kind !== 'direct') throw bad('ประเภทใบรับไม่ถูกต้อง');
    const date = str(body.date); const dest = cut(body.dest, 100); const note = cut(body.note, 500); const inv = cut(body.inv, 50);
    if (!isDate(date)) throw bad('วันที่รับไม่ถูกต้อง');
    if (!dest) throw bad('ระบุที่ของเข้า');
    const why = isPo ? '' : cut(body.why, 200);
    if (!isPo && !why) throw bad('เลือกเหตุผลที่ไม่มีใบ PO');
    const invTotal = round2(amount(body.invTotal, 'ยอดตามใบกำกับ ')) || null;
    const by = who(body);
    await ensure();

    return write(async (tx) => {
      const [again] = await q('SELECT gr_id, gr_no FROM dbo.po_receipt WHERE req_id = @reqId', { reqId }, tx);
      if (again) return { id: again.gr_id, no: str(again.gr_no) };
      // วันนี้ตามเวลาไทย ไม่ขึ้นกับโซนเวลาของเครื่องฐานข้อมูล
      const [{ today }] = await q('SELECT CONVERT(CHAR(10), DATEADD(HOUR, 7, SYSUTCDATETIME()), 23) AS today', {}, tx);
      if (date > today) throw bad('วันที่รับต้องไม่เกินวันนี้');

      let po = null; let vendorId = null; let vendorName; let vat;
      if (isPo) {
        po = await loadForWrite(tx, { id: body.poId, ver: body.poVer });
        if (!OPEN.includes(po.status)) throw bad(`ใบ ${po.no} อยู่สถานะ "${poStatusText(po)}" รับของไม่ได้`);
        ({ vendorId, vat } = po); vendorName = po.vendor.name;
      } else if (body.vendorId) {
        const v = await loadVendor(tx, body.vendorId);
        if (!v) throw bad('ไม่พบบริษัทที่เลือก');
        vendorId = v.id; vendorName = v.name; vat = v.vat;
      } else {
        vendorName = cut(body.source, 200); vat = 'none';
        if (!vendorName) throw bad('เลือกบริษัท หรือใส่ชื่อร้านที่ซื้อ');
      }
      // เข้าสต๊อกไหนดูจากสถานที่ ณ วันที่รับ · ถูกลบหรือเปลี่ยนชื่อไปแล้วใช้ที่จำไว้ในใบ PO
      const place = (await readPlaces(tx)).find((p) => p.name === dest);
      const stock = place?.stock || (po?.shipTo === dest ? po.shipStock : stockByName(dest));
      if (!place && po?.shipTo !== dest && stock === 'no') throw bad(`ไม่พบสถานที่ "${dest}" อาจถูกลบหรือเปลี่ยนชื่อ เลือกที่ของเข้าใหม่`);
      const lines = checkLines(body.lines, po);
      if ([why, ...lines.map((l) => l.why)].some((w) => w.startsWith('อื่นๆ')) && !note) throw bad('เขียนเหตุผลในช่องหมายเหตุ');

      if (inv && !body.dupOk) {
        const [dup] = await q(`SELECT TOP 1 gr_no, CONVERT(CHAR(10), gr_date, 23) AS d FROM dbo.po_receipt
          WHERE status <> 'void' AND inv_no = @inv AND vendor_name = @vendorName ORDER BY gr_id DESC`, { inv, vendorName }, tx);
        if (dup) return { dup: { no: str(dup.gr_no), date: str(dup.d) } };
      }

      const { disc, total } = sumUp(lines, po, vat);
      const odd = !isPo || (invTotal !== null && Math.abs(invTotal - total) >= 1)
        || lines.some((l) => !l.inPo || l.qty !== l.remQty || l.price !== l.poPrice || (l.storeQty !== null && l.storeQty !== l.ordQty));

      const pre = `GR${(Number(date.slice(0, 4)) + 543) % 100}${date.slice(5, 7)}-`;
      const [m] = await q(`SELECT MAX(CAST(SUBSTRING(gr_no, ${pre.length + 1}, 10) AS INT)) AS n FROM dbo.po_receipt WHERE gr_no LIKE @pre`, { pre: `${pre}%` }, tx);
      const no = pre + String((m?.n || 0) + 1).padStart(4, '0');
      const [{ gr_id: id }] = await q(`INSERT INTO dbo.po_receipt (gr_no, req_id, kind, po_id, gr_date, vendor_id, vendor_name, dest, stock, inv_no, inv_total,
          vat, disc, why, note, status, net_total, created_by) OUTPUT INSERTED.gr_id
        VALUES (@no, @reqId, @kind, @poId, CONVERT(DATE, @date, 23), @vendorId, @vendorName, @dest, @stock, @inv, @invTotal, @vat, @disc, @why, @note, @status, @total, @by)`, {
        no, reqId, kind: isPo ? 'po' : 'direct', poId: po?.id ?? null, date, vendorId, vendorName, dest, stock, inv: inv || null, invTotal,
        vat: VAT_TYPES[vat] ? vat : 'none', disc, why: why || null, note: note || null, status: odd ? 'check' : 'ok', total, by,
      }, tx);
      const lp = { id };
      const names = ['key', 'code', 'name', 'stockUnit', 'unit', 'conv', 'qty', 'price', 'disc', 'inPo', 'ordQty', 'storeQty', 'remQty', 'poPrice', 'why'];
      const values = lines.map((l, i) => {
        names.forEach((n) => { lp[`${n}${i}`] = l[n] === '' ? null : l[n]; });
        return `(@id, ${i + 1}, ${names.map((n) => `@${n}${i}`).join(', ')})`;
      });
      await q(`INSERT INTO dbo.po_receipt_line (gr_id, seq, item_key, item_code, item_name, stock_unit, unit, conv, qty, price, disc, in_po,
          ord_qty, store_qty, rem_qty, po_price, why) VALUES ${values.join(', ')}`, lp, tx);
      await log(tx, 'gr', id, by, 'บันทึกรับของ', po ? `ตาม ${po.no}` : why);
      if (po) {
        const text = `${no}${inv ? ` ใบส่งของ ${inv}` : ''}`;
        const next = await settle(tx, po.id, by, text);
        if (next !== 'done') await log(tx, 'po', po.id, by, 'รับของ ยังไม่ครบ', text);
      }
      await syncKitchen(tx, id);
      return { id, no };
    });
  }

  /** ใส่ยอด/ราคาใหม่ลงใน r.lines คืนรายการที่เปลี่ยน — ใส่ 0 ได้ (ของไม่ได้มาจริง) แต่ต้องเหลืออย่างน้อยหนึ่งรายการ */
  function editLines(r, list) {
    const diff = [];
    for (const x of list) {
      const l = r.lines.find((y) => y.seq === Number(x?.seq));
      if (!l) throw bad('รายการที่แก้ไม่อยู่ในใบ โหลดใบใหม่แล้วลองอีกครั้ง');
      if ([x.qty, x.price].some((v) => str(v) === '' || !Number.isFinite(Number(v)))) throw bad(`ใส่จำนวนและราคาของ ${l.name}`);
      const qty = amount(x.qty, `จำนวนของ ${l.name} `); const price = amount(x.price, `ราคาของ ${l.name} `);
      if (qty !== l.qty) diff.push(`${l.name} รับ ${qtyText(l.qty)} → ${qtyText(qty)} ${l.unit}`);
      if (price !== l.price) diff.push(`${l.name} ราคา ${money(l.price)} → ${money(price)}`);
      l.qty = qty; l.price = price;
    }
    if (!r.lines.some((l) => l.qty > 0)) throw bad('เหลือ 0 ทั้งใบ ให้สโตร์ยกเลิกใบรับแทน');
    return diff;
  }

  async function loadReceiptForWrite(tx, body) {
    const [r] = await loadReceipts('r.gr_id = @id', { id: Number(body?.id) || 0 }, { top: 1, tx });
    if (!r) throw bad('ไม่พบใบรับของนี้');
    if (r.ver !== Number(body.ver)) throw bad(`ใบ ${r.no} มีคนแก้ไปแล้วระหว่างที่เปิดหน้านี้อยู่ โหลดใบใหม่แล้วลองอีกครั้ง`);
    return r;
  }

  /** สโตร์ยกเลิกใบรับ { id, ver, note, by } — ใบ PO กลับไปรอรับของ */
  async function voidReceipt(body) {
    const note = cut(body?.note, 500);
    if (!note) throw bad('ใส่เหตุผลก่อน');
    if (!(await ready())) throw bad('ไม่พบใบรับของนี้');
    const by = who(body);
    return write(async (tx) => {
      const r = await loadReceiptForWrite(tx, body);
      if (r.status === 'void') throw bad(`ใบ ${r.no} ถูกยกเลิกไปแล้ว`);
      await q("UPDATE dbo.po_receipt SET status = 'void', ver = ver + 1 WHERE gr_id = @id", { id: r.id }, tx);
      await log(tx, 'gr', r.id, by, 'ยกเลิกใบรับ', note);
      if (r.poId) {
        await log(tx, 'po', r.poId, by, `ยกเลิกใบรับ ${r.no}`, note);
        await settle(tx, r.poId, by, '');
      }
      await syncKitchen(tx, r.id);
      return { id: r.id, no: r.no };
    });
  }

  /**
   * ออฟฟิศยืนยันใบรับ หรือแก้ยอด/ราคาแล้วยืนยัน { id, ver, lines?: [{ seq, qty, price }], note?, by }
   * มี lines = แก้ (ต้องมีเหตุผล · แก้ใบที่ยืนยันไปแล้วได้ด้วย) · หลังจากนี้ใบเป็น 'ok' และยอดเข้าสต๊อก
   * ราคาของที่ไม่มีในใบ PO เริ่มมีผลตอนนี้
   */
  async function checkReceipt(body) {
    if (!(await ready())) throw bad('ไม่พบใบรับของนี้');
    const by = who(body);
    return write(async (tx) => {
      const r = await loadReceiptForWrite(tx, body);
      if (r.status === 'void') throw bad(`ใบ ${r.no} ถูกยกเลิกไปแล้ว`);
      const diff = Array.isArray(body.lines) ? editLines(r, body.lines) : [];
      if (r.status !== 'check' && !diff.length) throw bad(`ใบ ${r.no} ไม่ได้รอตรวจแล้ว`);
      await q("UPDATE dbo.po_receipt SET status = 'ok', checked_by = @by, ver = ver + 1 WHERE gr_id = @id", { id: r.id, by }, tx);
      if (diff.length) {
        const note = cut(body.note, 500);
        if (!note) throw bad('ใส่เหตุผลที่แก้');
        const po = r.poId ? await loadPo(tx, r.poId) : null;
        const { disc, total } = sumUp(r.lines, po, r.vat);
        for (const l of r.lines) {
          await q('UPDATE dbo.po_receipt_line SET qty = @qty, price = @price, disc = @disc WHERE gr_id = @id AND seq = @seq',
            { id: r.id, seq: l.seq, qty: l.qty, price: l.price, disc: l.disc }, tx);
        }
        await q('UPDATE dbo.po_receipt SET disc = @disc, net_total = @total WHERE gr_id = @id', { id: r.id, disc, total }, tx);
        await log(tx, 'gr', r.id, by, 'แก้ไขและยืนยัน', `${diff.join(' / ')} · ${note}`);
        if (po) {
          await log(tx, 'po', po.id, by, `แก้ใบรับ ${r.no}`, `${diff.join(' / ')} · ${note}`);
          // ใบที่ออฟฟิศสั่งปิดเองแล้ว ไม่เปิดกลับมาเพราะแก้ยอดรับ
          if (!po.closed) await settle(tx, po.id, by, `แก้ใบรับ ${r.no}`);
        }
      } else await log(tx, 'gr', r.id, by, 'ยืนยันแล้ว');
      await syncKitchen(tx, r.id);
      if (r.vendorId) {
        await learnPrices(tx, { no: r.no, vendorId: r.vendorId, vendor: { name: r.vendorName }, lines: r.lines.filter((l) => !l.inPo && l.qty > 0) }, by);
      }
      return { id: r.id, no: r.no };
    });
  }

  return { loadReceipts, readReceipts, readReceipt, settle, actions: { saveReceipt, voidReceipt, checkReceipt } };
}
