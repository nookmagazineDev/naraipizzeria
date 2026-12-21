// ตรรกะ QC/RD บน SQL Server — ตัวที่มาแทน qcrd-apps-script.gs ทั้งไฟล์
//
// ไฟล์นี้ไม่รู้จักวิธีต่อฐานข้อมูล รับ "ตัวยิงคำสั่ง" เข้ามาแทน เพื่อให้ใช้ได้ทั้งสองทาง
// ที่หน้าเว็บมี — ต่อ SQL ตรงจาก Vercel (lib/qcrdPool.js) และผ่าน host API
// (host-server/qcrd-db.js) — โดยตรรกะการคิดต้นทุน/สูตร/cascade เป็นชุดเดียวกันเป๊ะ
// (เขียนสองที่เมื่อไหร่ = ต้นทุนที่ได้จากสองทางจะเริ่มไม่ตรงกันโดยไม่มีใครรู้)
//
//   db.q(text, params, tx)  ยิง 1 คำสั่ง คืน recordset (array)
//   db.withTx(fn)           รัน fn(tx) ใน transaction เดียว error แล้ว rollback ให้
//
// โครงตารางอยู่ใน docs/schema-qcrd.sql · ที่มาของแต่ละ action ดู docs/qcrd-sql-migration.md

// ── helpers (ต้องให้ผลตรงกับ qcrd-apps-script.gs และ lib/qcrdSheet.js) ──
export const str = v => (v === null || v === undefined ? '' : String(v).trim());
export const num = v => { const n = parseFloat(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : null; };
export const normCode = v => str(v).replace(/\.0+$/, '').replace(/^0+/, '').toLowerCase();
export const isTruthy = v => v === true || /^(y|yes|true|1|ใช่)$/i.test(str(v));
export const DEFAULT_CONVERTER = 1000;              // ตัวแปลงหน่วยเริ่มต้นเมื่อไม่ได้กรอก
// จำนวนรหัสสูงสุดที่ยอมให้ขอมาทีเดียวใน readItems(codes) — กัน IN (...) ยาวจนชน 2,100 พารามิเตอร์ของ SQL Server
export const MAX_ITEM_KEYS = 50;
const round4 = n => Math.round(n * 10000) / 10000;

/**
 * สัดส่วนจริงของเมนูที่ดึงมา (×0.2 = 20% ของสูตรต้นทาง) จากแถวของชุดนั้นในสูตร
 *
 * เคยมีบั๊ก: บันทึกเมนูแล้วฟอร์มจำสัดส่วนหาย พอเปิดแก้ซ้ำชิปขึ้น ×1 แล้วบันทึกอีกรอบ
 * ฐานจึงเก็บ src_factor = 1 ทั้งที่ยอดใช้ในแถวคิดจากทศนิยม (เช่น HL 106 ← HL ตับไก่ ×0.143)
 * ยอดใช้ (qty) กับยอดของสูตรต้นทาง (srcBase) ยังถูกอยู่ จึงย้อนหาสัดส่วนจริงได้จาก qty / srcBase
 *   · ค่าที่เก็บไว้ตรงกับทุกแถว → ใช้ค่าที่เก็บ
 *   · ไม่ตรง แต่ qty/srcBase ของทุกแถวไปทางเดียวกัน → ใช้ค่าที่คิดย้อน
 *   · แถวไม่ไปทางเดียวกัน (มีคนแก้ยอดใช้เองรายแถว) → ใช้ค่าที่เก็บตามเดิม
 * @param {Array<{qty:any, srcBase:any}>} rows แถวของเมนูต้นทางเดียวกันในสูตรหนึ่ง
 * @param {any} stored src_factor ที่เก็บไว้
 * @returns {number}
 */
// ⚠️ สำเนาของ inferSrcFactor ใน lib/qcrdPatch.mjs — ไฟล์นี้ไม่ import ไฟล์อื่น (host-server โหลดตรง) แก้ให้ตรงกันทั้งสองที่
function inferSrcFactor(rows, stored) {
  const s = Number(stored);
  const keep = s > 0 ? s : 1;
  const pts = (rows || []).map(r => ({ q: Number(r.qty), b: Number(r.srcBase) }))
    .filter(p => p.b > 0 && Number.isFinite(p.q));
  if (!pts.length) return keep;
  // ยอดใช้ถูกปัดเหลือ 4 ตำแหน่ง → แถวที่สูตรต้นทางใช้มากที่สุดคิดย้อนได้แม่นที่สุด
  const top = pts.reduce((a, p) => (p.b > a.b ? p : a));
  const fits = (f) => pts.every(p => Math.abs(p.q - p.b * f) <= 0.00006 + 0.01 * p.b * f);
  if (fits(keep)) return keep;
  const f = Number((top.q / top.b).toPrecision(6));
  return f > 0 && fits(f) ? f : keep;
}

/**
 * ผูกตรรกะ QC/RD เข้ากับตัวยิงคำสั่งชุดหนึ่ง
 * คืน: readMenus / readBom / readItems / readMenuGroups + actions (ชื่อเดียวกับฝั่ง Apps Script)
 */
export function createQcrd(db) {
  const { q, withTx } = db;

  /* ─────────────────────────── อ่านข้อมูล ─────────────────────────── */

  /** เมนูทั้งหมด เรียงตามลำดับเดิมในชีท (sort_order) พร้อมชื่อหมวดสำหรับแสดงผล */
  async function readMenus() {
    const withHist = await hasMenuHistory();
    const rows = await q(`
      SELECT m.menu_code, m.menu_name, m.group_code, g.group_name, m.price, m.cost,
             m.status, m.yield_qty, m.yield_unit
             ${withHist ? ', m.cost_updated_at, m.prev_cost, m.prev_cost_updated_at' : ''}
      FROM dbo.qcrd_menu m
      LEFT JOIN dbo.qcrd_menu_group g ON g.group_code = m.group_code
      ORDER BY m.sort_order, m.menu_code`);
    return rows.map(r => ({
      code: str(r.menu_code),
      name: str(r.menu_name),
      group: str(r.group_code),
      groupName: str(r.group_name),
      price: r.price === null ? null : Number(r.price),
      cost: r.cost === null ? null : Number(r.cost),
      status: str(r.status) || 'ใช้งาน',
      yieldQty: r.yield_qty === null ? null : Number(r.yield_qty),
      yieldUnit: str(r.yield_unit),
      costAt: withHist ? isoDay(r.cost_updated_at) : null,
      prevCost: withHist && r.prev_cost !== null ? Number(r.prev_cost) : null,
      prevCostAt: withHist ? isoDay(r.prev_cost_updated_at) : null,
    }));
  }

  /** สูตรทุกเมนู → { รหัสเมนู: { name, items: [...] } } รูปแบบเดียวกับที่หน้าเว็บใช้อยู่ */
  async function readBom() {
    const rows = await q(`
      SELECT b.menu_code, COALESCE(m.menu_name, b.menu_name) AS menu_name, b.seq,
             b.item_code, b.item_name, b.qty, b.converter, b.item_price, b.unit_cost, b.line_cost,
             b.src_code, b.src_name, b.src_factor, b.src_base, b.tag, b.no_deduct
      FROM dbo.qcrd_bom b
      LEFT JOIN dbo.qcrd_menu m ON m.menu_code = b.menu_code
      ORDER BY COALESCE(m.sort_order, 2147483647), b.menu_code, b.seq`);
    const map = {};
    rows.forEach(r => {
      const code = str(r.menu_code);
      if (!map[code]) map[code] = { name: str(r.menu_name), items: [] };
      map[code].items.push({
        seq: String(r.seq),
        itemCode: str(r.item_code),
        itemName: str(r.item_name),
        qty: r.qty === null ? null : Number(r.qty),
        converter: r.converter === null ? null : Number(r.converter),
        itemPrice: r.item_price === null ? null : Number(r.item_price),
        unitCost: r.unit_cost === null ? null : Number(r.unit_cost),
        lineCost: r.line_cost === null ? null : Number(r.line_cost),
        srcCode: str(r.src_code),
        srcName: str(r.src_name),
        srcFactor: r.src_factor === null ? null : Number(r.src_factor),
        srcBase: r.src_base === null ? null : Number(r.src_base),
        tag: str(r.tag),
        noDeduct: r.no_deduct === true || r.no_deduct === 1,
      });
    });
    return map;
  }

  /**
   * ตาราง stock_item มีคอลัมน์ use_unit แล้วหรือยัง (ถามครั้งเดียวต่อการเชื่อมต่อ)
   *
   * ⚠️ คอลัมน์นี้ถูกเพิ่มทีหลังด้วย docs/schema-qcrd.sql ซึ่งต้องรันที่เครื่องออฟฟิศเอง
   *    โค้ดขึ้นก่อนคนรันสคีมาเสมอ (Vercel deploy อัตโนมัติ) ถ้า SELECT มันไปตรง ๆ
   *    ฐานที่ยังไม่ได้รันจะตอบ "Invalid column name 'use_unit'" แล้วการอ่านทั้งหน้าล้ม
   *    → ตกไปโหมดอ่านชีท + ล็อกปุ่มบันทึกทั้งหน้า ทั้งที่ข้อมูลเดิมยังอ่านได้ทุกช่อง
   *    (อาการที่เจอจริงหลัง deploy รอบนี้) จึงถามก่อนแล้วค่อยประกอบคำสั่ง
   *
   * COL_LENGTH คืน NULL เมื่อไม่มีคอลัมน์นั้น — ไม่ต้องไปสแกน INFORMATION_SCHEMA ทั้งตาราง
   */
  let useUnitReady = null;   // null = ยังไม่ได้ถาม
  async function hasUseUnit(tx = null) {
    if (useUnitReady === null) {
      const rows = await q("SELECT COL_LENGTH('dbo.stock_item', 'use_unit') AS n", {}, tx);
      const n = rows[0]?.n;
      useUnitReady = n !== null && n !== undefined;
    }
    return useUnitReady;
  }

  /** ยังไม่มีคอลัมน์ แต่คนกรอกหน่วยใช้มา — ต้องฟ้อง ไม่ใช่เงียบแล้วทิ้งค่าที่เขาพิมพ์ */
  const needUseUnitColumn = () => new Error(
    'ยังไม่มีคอลัมน์ use_unit ในตาราง dbo.stock_item — ต้องรัน docs/schema-qcrd.sql ' +
    'ที่เครื่องออฟฟิศก่อน ถึงจะบันทึก "หน่วยใช้" ได้ (ช่องอื่นบันทึกได้ตามปกติ)'
  );

  /*
   * ประวัติราคาวัตถุดิบ / ต้นทุนเมนู (ค่าก่อนหน้า 1 รอบ + วันที่) — docs/schema-qcrd.sql
   * หัวข้อ "ประวัติราคาวัตถุดิบ / ต้นทุนเมนู" ต้องรันที่เครื่องออฟฟิศเองเหมือน use_unit
   *
   * ต่างจาก hasUseUnit ตรงที่จำเฉพาะตอน "มีแล้ว" — ยังไม่มีก็ถามใหม่ทุกครั้ง (คำสั่งเบามาก)
   * คนรันสคีมาเสร็จจะใช้ปุ่มอัปเดตราคา/คำนวณต้นทุนได้ทันที ไม่ต้องรีสตาร์ต host-server
   */
  let itemHistReady = false;
  let menuHistReady = false;
  async function hasItemHistory(tx = null) {
    if (!itemHistReady) {
      const rows = await q("SELECT COL_LENGTH('dbo.stock_item', 'prev_price_updated_at') AS n", {}, tx);
      itemHistReady = rows[0]?.n !== null && rows[0]?.n !== undefined;
    }
    return itemHistReady;
  }
  async function hasMenuHistory(tx = null) {
    if (!menuHistReady) {
      const rows = await q("SELECT COL_LENGTH('dbo.qcrd_menu', 'prev_cost_updated_at') AS n", {}, tx);
      menuHistReady = rows[0]?.n !== null && rows[0]?.n !== undefined;
    }
    return menuHistReady;
  }
  const needHistoryColumns = () => new Error(
    'ยังไม่มีคอลัมน์เก็บราคา/ต้นทุนก่อนหน้า — ต้องรัน docs/schema-qcrd.sql ' +
    '(หัวข้อ "ประวัติราคาวัตถุดิบ / ต้นทุนเมนู") ที่เครื่องออฟฟิศก่อน ' +
    'หรือเปิด /api/qcrd-migrate?key=...&step=schema&confirm=1'
  );

  /**
   * SET ของ UPDATE ที่ย้ายค่าเดิมไปช่อง prev_* "เฉพาะตอนค่าเปลี่ยนจริง" แล้วลงวันที่ค่าใหม่
   * ใน SET ของ SQL Server ทุกคอลัมน์ที่อ้างถึงคือค่าก่อน UPDATE จึงเขียนเรียงแบบนี้ได้
   * ค่าเท่าเดิม (ต่างไม่ถึง 0.0001) = ไม่แตะทั้งค่าก่อนหน้าและวันที่ — กดบันทึกซ้ำไม่ทำให้ประวัติหาย
   */
  function historySets(col, prevCol, atCol, prevAtCol, val) {
    const changed = `((${col} IS NULL AND ${val} IS NOT NULL) OR (${col} IS NOT NULL AND ${val} IS NULL)`
      + ` OR ABS(${col} - ${val}) >= 0.0001)`;
    return [
      `${prevCol} = CASE WHEN ${changed} THEN ${col} ELSE ${prevCol} END`,
      `${prevAtCol} = CASE WHEN ${changed} THEN ${atCol} ELSE ${prevAtCol} END`,
      `${atCol} = CASE WHEN ${changed} THEN SYSDATETIME() ELSE ${atCol} END`,
    ];
  }
  const priceHistorySets = val => historySets('price', 'prev_price', 'price_updated_at', 'prev_price_updated_at', val);
  const costHistorySets = val => historySets('cost', 'prev_cost', 'cost_updated_at', 'prev_cost_updated_at', val);

  /** DATETIME2 → 'YYYY-MM-DD' (mssql อ่านเวลาของเครื่องฐานเป็น UTC อยู่แล้ว ตัดเอาวันที่ตรง ๆ ได้เลย) */
  const isoDay = d => (d instanceof Date && !isNaN(d) ? d.toISOString().slice(0, 10) : null);

  /**
   * วัตถุดิบ (ทะเบียนเดียวกับหน้านับสต๊อก) + สาขาที่ใช้
   *
   * codes = อ่านเฉพาะรหัสที่ระบุ · ไม่ส่ง = ทั้งทะเบียน
   * มีไว้ให้หน้าเว็บตรวจ "ที่เพิ่งบันทึกเข้าจริงไหม" โดยไม่ต้องลากทะเบียนทั้งชุดกลับมา
   * (ของจริง 2,657 รายการ = JSON 1.17 MB + สแกนตารางสาขาอีกสองหมื่นกว่าแถว ทุกครั้งที่กดบันทึก)
   */
  async function readItems(codes = null) {
    const keys = Array.isArray(codes)
      ? [...new Set(codes.map(normCode).filter(Boolean))].slice(0, MAX_ITEM_KEYS)
      : null;
    if (keys && !keys.length) return [];
    // IN (...) แบบผูกพารามิเตอร์ ไม่ใช่ต่อสตริงรหัสเข้าไปในคำสั่งตรง ๆ
    const params = {};
    const where = keys
      ? ` WHERE item_key IN (${keys.map((k, i) => { params[`k${i}`] = k; return `@k${i}`; }).join(', ')})`
      : '';
    const withUseUnit = await hasUseUnit();
    const withHist = await hasItemHistory();
    const [rows, branchRows] = await Promise.all([
      q(`SELECT item_key, item_code, item_name, price, unit, status, store_cat, converter,
                sub_item1, sub_item2, sub_item3, item_type, used_when, pos_item_id, request_unit
                ${withUseUnit ? ', use_unit' : ''}
                ${withHist ? ', price_updated_at, prev_price, prev_price_updated_at' : ''}
         FROM dbo.stock_item${where}
         ORDER BY sort_order, item_code`, params),
      q(`SELECT item_key, branch FROM dbo.stock_item_branch${where}`, params),
    ]);
    const branchOf = {};
    branchRows.forEach(b => {
      const k = str(b.item_key);
      (branchOf[k] = branchOf[k] || []).push(str(b.branch).toUpperCase());
    });
    return rows.map(r => ({
      code: str(r.item_code),
      key: str(r.item_key),
      name: str(r.item_name),
      price: r.price === null ? null : Number(r.price),
      unit: str(r.unit),
      status: str(r.status) || 'ใช้งาน',
      subs: [r.sub_item1, r.sub_item2, r.sub_item3].map(str).filter(Boolean),
      converter: r.converter === null ? null : Number(r.converter),
      usedBranches: branchOf[str(r.item_key)] || [],
      storeCategory: str(r.store_cat),
      itemType: str(r.item_type),
      usedWhen: str(r.used_when),
      posItemId: str(r.pos_item_id),
      requestUnit: str(r.request_unit),
      useUnit: withUseUnit ? str(r.use_unit) : '',
      priceAt: withHist ? isoDay(r.price_updated_at) : null,
      prevPrice: withHist && r.prev_price !== null ? Number(r.prev_price) : null,
      prevPriceAt: withHist ? isoDay(r.prev_price_updated_at) : null,
    }));
  }

  async function readMenuGroups() {
    const rows = await q('SELECT group_code, group_name FROM dbo.qcrd_menu_group ORDER BY sort_order, group_code');
    return rows.map(r => ({ code: str(r.group_code), name: str(r.group_name) })).filter(g => g.name);
  }

  /* ─────────────────────────── เขียนข้อมูล ─────────────────────────── */

  /** ราคาวัตถุดิบ: item_key -> ราคาต่อหน่วยซื้อ (ใช้คิดต้นทุนสูตร) */
  async function itemPriceMap(tx) {
    const rows = await q('SELECT item_key, price FROM dbo.stock_item', {}, tx);
    const map = {};
    rows.forEach(r => { map[str(r.item_key)] = Number(r.price) || 0; });
    return map;
  }

  /** สร้างแถวสูตรของเมนูหนึ่ง + ต้นทุนรวม (ตรรกะเดียวกับ buildBomRows_ ของ Apps Script) */
  function buildBomRows(items, priceMap) {
    const rows = [];
    let total = 0;
    (items || []).forEach(it => {
      const itemCode = str(it.itemCode);
      if (!itemCode) return;
      const qty = Number(it.qty) || 0;
      const conv = Number(it.converter) || DEFAULT_CONVERTER;
      const key = normCode(itemCode);
      const price = priceMap[key] || 0;
      const unitCost = conv ? price / conv : 0;
      const lineCost = qty * unitCost;
      total += lineCost;
      rows.push({
        seq: rows.length + 1,
        itemCode, itemKey: key, itemName: str(it.itemName),
        qty, converter: conv,
        itemPrice: price || null,
        unitCost: price ? unitCost : null,
        lineCost: price ? lineCost : null,
        srcCode: str(it.srcCode) || null,
        srcName: str(it.srcName) || null,
        srcFactor: num(it.srcFactor),
        srcBase: num(it.srcBase),
        tag: str(it.tag) || null,
        noDeduct: isTruthy(it.noDeduct) ? 1 : 0,
      });
    });
    return { rows, total };
  }

  /** แทนที่สูตรของเมนูนั้นทั้งชุด (ลบเก่า → ใส่ใหม่เรียงลำดับ 1..n) */
  async function replaceBomRows(menuCode, menuName, rows, tx) {
    await q('DELETE FROM dbo.qcrd_bom WHERE menu_code = @menu_code', { menu_code: menuCode }, tx);
    for (const r of rows) {
      await q(`
        INSERT INTO dbo.qcrd_bom
          (menu_code, menu_name, seq, item_code, item_key, item_name, qty, converter, item_price,
           unit_cost, line_cost, src_code, src_name, src_factor, src_base, tag, no_deduct)
        VALUES (@menu_code, @menu_name, @seq, @item_code, @item_key, @item_name, @qty, @converter, @item_price,
                @unit_cost, @line_cost, @src_code, @src_name, @src_factor, @src_base, @tag, @no_deduct)`,
        {
          menu_code: menuCode, menu_name: menuName || null, seq: r.seq,
          item_code: r.itemCode, item_key: r.itemKey, item_name: r.itemName || null,
          qty: r.qty, converter: r.converter, item_price: r.itemPrice,
          unit_cost: r.unitCost, line_cost: r.lineCost,
          src_code: r.srcCode, src_name: r.srcName, src_factor: r.srcFactor, src_base: r.srcBase,
          tag: r.tag, no_deduct: r.noDeduct,
        }, tx);
    }
  }

  /** หมวดหมู่เมนู: มีรหัส = เปลี่ยนชื่อ, ไม่มีรหัส = หาจากชื่อก่อน ไม่เจอค่อยสร้างรหัสใหม่ */
  async function upsertMenuGroup(code, name, tx) {
    code = str(code);
    name = str(name);
    if (!code && !name) throw new Error('ต้องระบุรหัสหรือชื่อหมวดหมู่');
    const rows = await q('SELECT group_code, group_name FROM dbo.qcrd_menu_group', {}, tx);

    if (code) {
      const hit = rows.find(r => str(r.group_code) === code);
      if (hit) {
        const renamed = Boolean(name && name !== str(hit.group_name));
        if (renamed) {
          await q('UPDATE dbo.qcrd_menu_group SET group_name = @name, updated_at = SYSDATETIME() WHERE group_code = @code',
            { name, code }, tx);
        }
        return { code, name: name || str(hit.group_name), renamed };
      }
    } else {
      const byName = rows.find(r => str(r.group_name) === name);
      if (byName) return { code: str(byName.group_code), name };
    }
    if (!name) throw new Error(`ไม่พบรหัสหมวด ${code} และไม่ได้ระบุชื่อหมวดใหม่`);

    // รหัสใหม่ = เลขถัดจากรหัสตัวเลขที่มากที่สุด (เหมือน upsertMenuGroup_ ในสคริปต์เดิม)
    const maxCode = rows.reduce((max, r) => {
      const n = Number(str(r.group_code));
      return Number.isFinite(n) && n > max ? n : max;
    }, 0);
    const newCode = code || String(maxCode + 1);
    const sortOrder = rows.length;
    await q(`INSERT INTO dbo.qcrd_menu_group (group_code, group_name, sort_order)
             VALUES (@code, @name, @sort)`, { code: newCode, name, sort: sortOrder }, tx);
    return { code: newCode, name, created: true };
  }

  /**
   * เมนูอื่นที่ดึงสูตรของเมนูนี้ไปใช้ → คิดยอดใช้ใหม่ตามสูตรล่าสุด × สัดส่วนเดิมของเมนูนั้น
   * ตรรกะเดียวกับ cascadeFromMenu_ (กันวนซ้ำด้วย seen + จำกัดความลึก 3 ชั้น)
   */
  async function cascadeFromMenu(srcCode, priceMap, seen, depth, tx) {
    const out = [];
    if (!srcCode || depth > 3 || seen[srcCode]) return out;
    seen[srcCode] = true;

    const targets = await q(`
      SELECT b.menu_code, MIN(b.bom_id) AS first_id, MIN(b.src_factor) AS factor
      FROM dbo.qcrd_bom b
      WHERE b.src_code = @src AND b.menu_code <> @src
      GROUP BY b.menu_code
      ORDER BY MIN(b.bom_id)`, { src: srcCode }, tx);
    if (!targets.length) return out;

    const srcItems = await q(
      'SELECT item_code, item_name, qty, converter, tag, no_deduct FROM dbo.qcrd_bom WHERE menu_code = @src ORDER BY seq',
      { src: srcCode }, tx);
    const srcName = (await q('SELECT menu_name FROM dbo.qcrd_menu WHERE menu_code = @src', { src: srcCode }, tx))[0];

    for (const t of targets) {
      const tCode = str(t.menu_code);
      // สัดส่วนที่เก็บไว้อาจเป็น 1 จากบั๊กเก่า (ดู inferSrcFactor) — คิดย้อนจากแถวเดิมของชุดนี้ก่อน
      // ไม่งั้นแก้สูตรต้นทางทีเดียว ยอดใช้ของเมนูนี้จะพองเป็นสูตรเต็ม (เช่น ×0.026 → ×1)
      const prevRows = await q(
        'SELECT qty, src_base FROM dbo.qcrd_bom WHERE menu_code = @menu AND src_code = @src',
        { menu: tCode, src: srcCode }, tx);
      const factor = inferSrcFactor(prevRows.map(r => ({ qty: r.qty, srcBase: r.src_base })), t.factor);
      // แถวที่มาจากเมนูต้นทางนี้จะถูกสร้างใหม่ ที่เหลือเก็บไว้ตามเดิม
      const keepRows = await q(`
        SELECT item_code, item_name, qty, converter, src_code, src_name, src_factor, src_base, tag, no_deduct
        FROM dbo.qcrd_bom
        WHERE menu_code = @menu AND (src_code IS NULL OR src_code <> @src)
        ORDER BY seq`, { menu: tCode, src: srcCode }, tx);

      const keep = keepRows.map(r => ({
        itemCode: r.item_code, itemName: r.item_name, qty: r.qty, converter: r.converter,
        srcCode: r.src_code, srcName: r.src_name, srcFactor: r.src_factor, srcBase: r.src_base,
        tag: r.tag, noDeduct: r.no_deduct,
      }));
      srcItems.forEach(sr => {
        const base = Number(sr.qty) || 0;
        keep.push({
          itemCode: sr.item_code, itemName: sr.item_name,
          qty: round4(base * factor), converter: sr.converter,
          srcCode, srcName: str(srcName && srcName.menu_name), srcFactor: factor, srcBase: base,
          tag: sr.tag, noDeduct: sr.no_deduct,
        });
      });

      const tName = str((await q('SELECT menu_name FROM dbo.qcrd_menu WHERE menu_code = @c', { c: tCode }, tx))[0]?.menu_name) || tCode;
      const built = buildBomRows(keep, priceMap);
      await replaceBomRows(tCode, tName, built.rows, tx);
      const tCost = built.rows.length ? round4(built.total) : null;
      const histSets = (await hasMenuHistory(tx)) ? costHistorySets('CAST(@cost AS DECIMAL(18,4))') : [];
      await q(`UPDATE dbo.qcrd_menu SET ${[...histSets, 'cost = @cost', 'updated_at = SYSDATETIME()'].join(', ')}
               WHERE menu_code = @c`, { cost: tCost, c: tCode }, tx);
      // ส่ง cost กลับไปด้วย หน้าเว็บจะได้แก้ตัวเลขในตารางเองโดยไม่ต้องโหลดข้อมูลใหม่ทั้งชุด
      out.push({ code: tCode, name: tName, rows: built.rows.length, cost: tCost });
      out.push(...await cascadeFromMenu(tCode, priceMap, seen, depth + 1, tx));
    }
    return out;
  }

  /** เพิ่ม/แก้ไขเมนู + แทนที่สูตรทั้งชุด (payload เหมือน action saveMenu เดิมทุกช่อง) */
  async function saveMenu(data) {
    const code = str(data.code);
    const name = str(data.name);
    if (!code || !name) throw new Error('ต้องระบุรหัสและชื่อเมนู');

    return withTx(async (tx) => {
      // หมวดหมู่: null = ไม่แตะหมวดเดิมของแถวนั้น
      let groupCode = null;
      if (str(data.newGroupName)) groupCode = (await upsertMenuGroup('', data.newGroupName, tx)).code;
      else if (data.group !== undefined) groupCode = str(data.group);

      const priceMap = await itemPriceMap(tx);
      const built = buildBomRows(data.items, priceMap);
      const costCell = built.rows.length ? round4(built.total) : null;

      const exists = (await q('SELECT menu_code FROM dbo.qcrd_menu WHERE menu_code = @c', { c: code }, tx)).length > 0;
      if (exists) {
        const sets = ['menu_name = @name', 'menu_key = @key', 'updated_at = SYSDATETIME()'];
        const params = { c: code, name, key: normCode(code) };
        if (groupCode !== null) { sets.push('group_code = @group'); params.group = groupCode || null; }
        if (data.price !== undefined && str(data.price) !== '') { sets.push('price = @price'); params.price = num(data.price); }
        if (built.rows.length) {
          // ประวัติต้องมาก่อน cost = @cost (ลำดับใน SET ไม่มีผล แต่อ่านง่ายกว่า) — ดู historySets
          if (await hasMenuHistory(tx)) sets.push(...costHistorySets('CAST(@cost AS DECIMAL(18,4))'));
          sets.push('cost = @cost');
          params.cost = costCell;
        }
        if (data.yieldQty !== undefined) { sets.push('yield_qty = @yq'); params.yq = num(data.yieldQty); }
        if (data.yieldUnit !== undefined) { sets.push('yield_unit = @yu'); params.yu = str(data.yieldUnit) || null; }
        await q(`UPDATE dbo.qcrd_menu SET ${sets.join(', ')} WHERE menu_code = @c`, params, tx);
      } else {
        const maxSort = (await q('SELECT MAX(sort_order) AS s FROM dbo.qcrd_menu', {}, tx))[0]?.s;
        const costAt = (await hasMenuHistory(tx)) && costCell !== null;
        await q(`
          INSERT INTO dbo.qcrd_menu
            (menu_code, menu_key, menu_name, group_code, price, cost, status, yield_qty, yield_unit, sort_order
             ${costAt ? ', cost_updated_at' : ''})
          VALUES (@c, @key, @name, @group, @price, @cost, @status, @yq, @yu, @sort
                  ${costAt ? ', SYSDATETIME()' : ''})`, {
          c: code, key: normCode(code), name, group: groupCode || null,
          price: num(data.price), cost: costCell, status: null,
          yq: num(data.yieldQty), yu: str(data.yieldUnit) || null,
          sort: (Number(maxSort) || 0) + 1,
        }, tx);
      }

      await replaceBomRows(code, name, built.rows, tx);
      const cascaded = await cascadeFromMenu(code, priceMap, {}, 0, tx);
      return { code, bomRows: built.rows.length, totalCost: costCell, group: groupCode, cascaded };
    });
  }

  /** เปิด/ปิดใช้งานเมนู */
  async function saveMenuStatus(data) {
    const code = str(data.code);
    if (!code) throw new Error('ต้องระบุรหัสเมนู');
    const status = str(data.status) || 'ใช้งาน';
    const r = await q(
      'UPDATE dbo.qcrd_menu SET status = @s, updated_at = SYSDATETIME() WHERE menu_code = @c; SELECT @@ROWCOUNT AS n',
      { s: status, c: code });
    if (!Number(r[0]?.n)) throw new Error(`ไม่พบรหัส ${code} ในตารางเมนู`);
    return { code, status };
  }

  async function saveMenuGroup(data) {
    return withTx(tx => upsertMenuGroup(data.code, data.name, tx));
  }

  /** ช่องของวัตถุดิบที่หน้า QC/RD แก้ได้ → คอลัมน์ใน stock_item */
  const ITEM_FIELDS = [
    ['name', 'item_name', v => str(v)],
    ['price', 'price', v => num(v)],
    ['unit', 'unit', v => str(v) || null],
    ['status', 'status', v => str(v) || 'ใช้งาน'],
    ['converter', 'converter', v => (str(v) === '' ? null : num(v))],
    ['storeCategory', 'store_cat', v => str(v) || null],
    ['itemType', 'item_type', v => str(v) || null],
    ['usedWhen', 'used_when', v => str(v) || null],
    // สองช่องนี้ฝั่งสต๊อกใช้ (itemid ของ POS / หน่วยเบิก) — เดิมแก้ได้ที่ชีทเท่านั้น
    ['posItemId', 'pos_item_id', v => str(v) || null],
    ['requestUnit', 'request_unit', v => str(v) || null],
    // หน่วยใช้ = หน่วยเล็กที่สูตรใช้จริง (คู่กับ converter ซึ่งบอกแค่ตัวเลข ไม่เคยบอกว่าหน่วยอะไร)
    ['useUnit', 'use_unit', v => str(v) || null],
  ];

  /** เขียนสาขาที่ใช้วัตถุดิบใหม่ทั้งชุด (เก็บเป็นตัวพิมพ์เล็กตามกติกาของตารางสต๊อก) */
  async function writeItemBranches(itemKey, branches, tx) {
    await q('DELETE FROM dbo.stock_item_branch WHERE item_key = @k', { k: itemKey }, tx);
    for (const b of (branches || []).map(x => str(x).toLowerCase()).filter(Boolean)) {
      await q('INSERT INTO dbo.stock_item_branch (item_key, branch) VALUES (@k, @b)', { k: itemKey, b }, tx);
    }
  }

  /**
   * สาขาที่อยู่ในฐาน "จริง ๆ" ของวัตถุดิบตัวหนึ่ง (ตัวพิมพ์ใหญ่ กติกาเดียวกับ readItems)
   *
   * อ่านกลับมาหลังเขียนเสร็จ แล้วคืนไปกับผลการบันทึก เพื่อให้หน้าเว็บเอาไปแสดงได้ทันที
   * โดยไม่ต้องเดาจากค่าที่กรอก — และถ้าวันไหนเขียนไม่เข้าจริง ค่าที่คืนไปจะไม่ตรงกับที่ส่งมา
   * ซึ่งดีกว่าขึ้น "สำเร็จ" เฉย ๆ แล้วปล่อยให้คนใช้ไปเจอเองว่าข้อมูลไม่เปลี่ยน
   */
  async function readItemBranches(itemKey, tx) {
    const rows = await q(
      'SELECT branch FROM dbo.stock_item_branch WHERE item_key = @k ORDER BY branch', { k: itemKey }, tx);
    return rows.map(r => str(r.branch).toUpperCase());
  }

  /** แก้ไขวัตถุดิบ — เขียนเฉพาะช่องที่ส่งมา (ช่องที่ไม่ส่ง = คงค่าเดิม เหมือน saveItem_ เดิม) */
  async function saveItem(data) {
    const code = str(data.code);
    if (!code) throw new Error('ต้องระบุรหัสวัตถุดิบ');
    const key = normCode(code);
    return withTx(async (tx) => {
      const hit = await q('SELECT item_key FROM dbo.stock_item WHERE item_key = @k', { k: key }, tx);
      if (!hit.length) throw new Error(`ไม่พบรหัส ${code} ในทะเบียนวัตถุดิบ`);

      const sets = ['updated_at = SYSDATETIME()'];
      const params = { k: key };
      const withUseUnit = await hasUseUnit(tx);
      if (!withUseUnit && str(data.useUnit)) throw needUseUnitColumn();
      const withHist = await hasItemHistory(tx);
      ITEM_FIELDS.forEach(([field, col, conv], i) => {
        if (data[field] === undefined) return;
        if (field === 'useUnit' && !withUseUnit) return;         // ฐานยังไม่มีคอลัมน์ (ค่าว่างเท่านั้นถึงมาถึงตรงนี้)
        if (field === 'name' && !str(data.name)) return;         // ชื่อว่าง = ไม่ทับของเดิม
        // ราคาว่าง = ล้างค่า (เดิมข้ามไปเฉย ๆ คนลบราคาจึงเห็นราคาเก่าค้างทั้งที่ขึ้นว่าบันทึกแล้ว)
        // ส่วนค่าที่ไม่ใช่ตัวเลขถือว่าพิมพ์ผิด ไม่เขียนทับของเดิม — ตรงกับ saveItem_ ฝั่ง Apps Script
        if (field === 'price' && str(data.price) !== '' && num(data.price) === null) return;
        // แก้ราคาทีละตัวก็เก็บราคาเดิมไว้เหมือนอัปเดตจากไฟล์ (เฉพาะตอนราคาเปลี่ยนจริง)
        if (field === 'price' && withHist) sets.push(...priceHistorySets(`CAST(@p${i} AS DECIMAL(18,4))`));
        sets.push(`${col} = @p${i}`);
        params[`p${i}`] = conv(data[field]);
      });
      if (data.subs !== undefined) {
        const subs = (data.subs || []).slice(0, 3).map(str);
        sets.push('sub_item1 = @s1', 'sub_item2 = @s2', 'sub_item3 = @s3');
        Object.assign(params, { s1: subs[0] || null, s2: subs[1] || null, s3: subs[2] || null });
      }
      await q(`UPDATE dbo.stock_item SET ${sets.join(', ')} WHERE item_key = @k`, params, tx);
      if (data.branches !== undefined) await writeItemBranches(key, data.branches, tx);
      return { code, key, branches: await readItemBranches(key, tx) };
    });
  }

  /** เพิ่มวัตถุดิบใหม่ (กันรหัสซ้ำด้วย item_key เหมือนที่ตารางสต๊อกใช้เป็นคีย์) */
  async function addItem(data) {
    const code = str(data.code);
    const name = str(data.name);
    if (!code) throw new Error('ต้องระบุรหัสวัตถุดิบ');
    if (!name) throw new Error('ต้องระบุชื่อวัตถุดิบ');
    const key = normCode(code);
    return withTx(async (tx) => {
      const dup = await q('SELECT item_code FROM dbo.stock_item WHERE item_key = @k', { k: key }, tx);
      if (dup.length) throw new Error(`มีรหัส ${str(dup[0].item_code)} อยู่แล้วในทะเบียนวัตถุดิบ`);
      const maxSort = (await q('SELECT MAX(sort_order) AS s FROM dbo.stock_item', {}, tx))[0]?.s;
      const subs = (data.subs || []).slice(0, 3).map(str);
      const withUseUnit = await hasUseUnit(tx);
      if (!withUseUnit && str(data.useUnit)) throw needUseUnitColumn();
      const priceAt = (await hasItemHistory(tx)) && num(data.price) !== null;
      await q(`
        INSERT INTO dbo.stock_item
          (item_key, item_code, item_name, unit, price, status, store_cat, converter,
           sub_item1, sub_item2, sub_item3, item_type, used_when, pos_item_id, request_unit,
           ${withUseUnit ? 'use_unit,' : ''} ${priceAt ? 'price_updated_at,' : ''} sort_order)
        VALUES (@k, @code, @name, @unit, @price, @status, @store, @conv,
                @s1, @s2, @s3, @type, @used, @pos, @runit,
                ${withUseUnit ? '@uunit,' : ''} ${priceAt ? 'SYSDATETIME(),' : ''} @sort)`, {
        k: key, code, name,
        unit: str(data.unit) || null,
        price: num(data.price),
        status: str(data.status) || 'ใช้งาน',
        store: str(data.storeCategory) || null,
        conv: str(data.converter) === '' ? null : num(data.converter),
        s1: subs[0] || null, s2: subs[1] || null, s3: subs[2] || null,
        type: str(data.itemType) || null, used: str(data.usedWhen) || null,
        pos: str(data.posItemId) || null, runit: str(data.requestUnit) || null,
        ...(withUseUnit ? { uunit: str(data.useUnit) || null } : {}),
        sort: (Number(maxSort) || 0) + 1,
      }, tx);
      if (data.branches !== undefined) await writeItemBranches(key, data.branches, tx);
      return { code, key, branches: await readItemBranches(key, tx) };
    });
  }

  /** ลบวัตถุดิบ — บอกด้วยว่ามันถูกใช้ในสูตรกี่แถว เพื่อให้หน้าเว็บเตือนคนกดได้ */
  async function deleteItem(data) {
    const code = str(data.code);
    if (!code) throw new Error('ต้องระบุรหัสวัตถุดิบ');
    const key = normCode(code);
    return withTx(async (tx) => {
      const hit = await q('SELECT item_code FROM dbo.stock_item WHERE item_key = @k', { k: key }, tx);
      if (!hit.length) throw new Error(`ไม่พบรหัส ${code} ในทะเบียนวัตถุดิบ`);
      const used = Number((await q('SELECT COUNT(*) AS n FROM dbo.qcrd_bom WHERE item_key = @k', { k: key }, tx))[0]?.n) || 0;
      await q('DELETE FROM dbo.stock_item_branch WHERE item_key = @k', { k: key }, tx);
      await q('DELETE FROM dbo.stock_item WHERE item_key = @k', { k: key }, tx);
      return { code, key, usedInBom: used };
    });
  }

  /** เติมหน่วยให้วัตถุดิบที่ยังไม่มีหน่วย (ไม่ทับของเดิม) — payload { units: [{ code, unit }] } */
  async function updateItemUnits(data) {
    const units = (data.units || [])
      .map(u => ({ key: normCode(u.code), unit: str(u.unit) }))
      .filter(u => u.key && u.unit);
    if (!units.length) return { updated: 0 };
    return withTx(async (tx) => {
      let updated = 0;
      for (const u of units) {
        const r = await q(`
          UPDATE dbo.stock_item SET unit = @u, updated_at = SYSDATETIME()
          WHERE item_key = @k AND (unit IS NULL OR LTRIM(RTRIM(unit)) = '');
          SELECT @@ROWCOUNT AS n`, { u: u.unit, k: u.key }, tx);
        updated += Number(r[0]?.n) || 0;
      }
      return { updated };
    });
  }

  /**
   * เติมหน่วยใช้ (use_unit) ให้วัตถุดิบที่ยังว่าง — ไม่ทับของเดิม
   * payload { units: [{ code, useUnit, converter? }] } — ปุ่ม "เติมหน่วยใช้จากชื่อ" หน้าวัตถุดิบ
   * และตอนคัดลอกสูตร POS (หน่วยอ่านจากชื่อ — lib/unitFromName.mjs)
   *
   * converter ส่งมาด้วย = เติมตัวแปลงให้ด้วย "เฉพาะแถวที่ตัวแปลงยังว่าง/0" และเฉพาะแถวที่หน่วยใช้
   * ยังว่างอยู่จริงตอนเขียน — ตัวแปลงกับหน่วยใช้เป็นคู่กัน (1 หน่วยซื้อ = กี่หน่วยใช้) ถ้ามีคนตั้ง
   * หน่วยใช้เป็นอย่างอื่นไว้ระหว่างนั้น ตัวเลขที่อ่านจากชื่อจะไม่ใช่ของหน่วยนั้นแล้ว จึงไม่แตะทั้งคู่
   *
   * UPDATE … JOIN (VALUES …) ทีละ 500 แถว ไม่ใช่ UPDATE ทีละรหัสแบบ updateItemUnits
   * ครั้งหนึ่งส่งมาได้หลายร้อยตัว ยิงทีละแถวผ่านเน็ตไปเครื่องที่ร้านจะเกิน 60 วิของ Vercel
   * (500 แถว = 1,500 พารามิเตอร์ ต่ำกว่าเพดาน 2,100 ของ SQL Server)
   * @returns {{ updated: number, converters: number }}  แถวที่เติมหน่วยใช้ · ในนั้นเติมตัวแปลงไปกี่แถว
   */
  async function updateItemUseUnits(data) {
    const seen = new Set();
    const units = (data.units || [])
      .map(u => ({ key: normCode(u.code), unit: str(u.useUnit), conv: num(u.converter) }))
      .map(u => ({ ...u, conv: u.conv > 0 ? u.conv : null }))
      .filter(u => u.key && u.unit && !seen.has(u.key) && seen.add(u.key));
    if (!units.length) return { updated: 0, converters: 0 };
    return withTx(async (tx) => {
      if (!(await hasUseUnit(tx))) throw needUseUnitColumn();
      let updated = 0;
      let converters = 0;
      for (let i = 0; i < units.length; i += 500) {
        const params = {};
        const values = units.slice(i, i + 500).map((u, j) => {
          params[`k${j}`] = u.key;
          params[`u${j}`] = u.unit;
          params[`c${j}`] = u.conv;
          // พารามิเตอร์ไม่ได้ผูกชนิด (null ถูกเดาเป็นข้อความ) — แปลงเองให้ทั้งคอลัมน์ของ VALUES เป็นตัวเลข
          return `(@k${j}, @u${j}, CAST(@c${j} AS DECIMAL(18,4)))`;
        }).join(', ');
        // OUTPUT INTO ตัวแปรตาราง (ไม่ใช่ OUTPUT เฉย ๆ) — ใช้ได้แม้ตารางมี trigger
        const r = await q(`
          DECLARE @out TABLE (old_c DECIMAL(18,4), new_c DECIMAL(18,4));
          UPDATE s SET
            s.use_unit = v.u,
            s.converter = CASE WHEN (s.converter IS NULL OR s.converter = 0) AND v.c IS NOT NULL
                               THEN v.c ELSE s.converter END,
            s.updated_at = SYSDATETIME()
          OUTPUT deleted.converter, inserted.converter INTO @out
          FROM dbo.stock_item s
          JOIN (VALUES ${values}) AS v(k, u, c) ON s.item_key = v.k
          WHERE s.use_unit IS NULL OR LTRIM(RTRIM(s.use_unit)) = '';
          SELECT COUNT(*) AS n,
                 SUM(CASE WHEN (old_c IS NULL OR old_c = 0) AND new_c > 0 THEN 1 ELSE 0 END) AS c
            FROM @out`, params, tx);
        updated += Number(r[0]?.n) || 0;
        converters += Number(r[0]?.c) || 0;
      }
      return { updated, converters };
    });
  }

  /**
   * คัดลอก "สาขาที่ใช้" จากสาขาต้นแบบไปอีกสาขา — payload { from, to, mode }
   *
   * เปิดสาขาใหม่แล้วต้องไล่ติ๊กสาขาทีละวัตถุดิบเป็นพันตัว ทำทีเดียวจบตรงนี้แทน
   *   mode 'add'     = เติมสาขาปลายทางให้ทุกตัวที่สาขาต้นแบบใช้ (ของที่ปลายทางมีอยู่แล้วคงไว้)
   *   mode 'replace' = ปลายทางเหลือเฉพาะชุดเดียวกับต้นแบบเป๊ะ (ตัวที่ต้นแบบไม่ใช้ เอาปลายทางออก)
   * แตะเฉพาะแถวของสาขาปลายทาง สาขาอื่นของวัตถุดิบแต่ละตัวไม่เปลี่ยน
   */
  async function copyBranchItems(data) {
    const from = str(data.from).toLowerCase();
    const to = str(data.to).toLowerCase();
    const mode = str(data.mode) === 'replace' ? 'replace' : 'add';
    if (!from || !to) throw new Error('ต้องระบุสาขาต้นแบบและสาขาปลายทาง');
    if (from === to) throw new Error('สาขาต้นแบบกับสาขาปลายทางต้องไม่ใช่สาขาเดียวกัน');
    return withTx(async (tx) => {
      const src = Number((await q(
        'SELECT COUNT(*) AS n FROM dbo.stock_item_branch WHERE LOWER(branch) = @f', { f: from }, tx))[0]?.n) || 0;
      // ต้นแบบว่าง + โหมดแทนที่ = ล้างปลายทางทิ้งทั้งหมด เกือบแน่นอนว่าเลือกสาขาผิด
      if (!src) throw new Error(`สาขา ${from.toUpperCase()} ยังไม่มีวัตถุดิบให้คัดลอก`);
      let removed = 0;
      if (mode === 'replace') {
        const r = await q(`
          DELETE t FROM dbo.stock_item_branch t
          WHERE LOWER(t.branch) = @t
            AND NOT EXISTS (SELECT 1 FROM dbo.stock_item_branch s
                            WHERE s.item_key = t.item_key AND LOWER(s.branch) = @f);
          SELECT @@ROWCOUNT AS n`, { f: from, t: to }, tx);
        removed = Number(r[0]?.n) || 0;
      }
      const a = await q(`
        INSERT INTO dbo.stock_item_branch (item_key, branch)
        SELECT DISTINCT s.item_key, @t FROM dbo.stock_item_branch s
        WHERE LOWER(s.branch) = @f
          AND NOT EXISTS (SELECT 1 FROM dbo.stock_item_branch t
                          WHERE t.item_key = s.item_key AND LOWER(t.branch) = @t);
        SELECT @@ROWCOUNT AS n`, { f: from, t: to }, tx);
      const added = Number(a[0]?.n) || 0;
      const total = Number((await q(
        'SELECT COUNT(*) AS n FROM dbo.stock_item_branch WHERE LOWER(branch) = @t', { t: to }, tx))[0]?.n) || 0;
      return { from: from.toUpperCase(), to: to.toUpperCase(), mode, source: src, added, removed, total };
    });
  }

  /**
   * อัปเดตราคาวัตถุดิบทีละหลายตัว — ปุ่ม "อัปเดตราคาจากไฟล์" หน้าวัตถุดิบ
   * payload { prices: [{ code, price }] } (หน้าเว็บอ่านไฟล์ "ราคาซื้อสินค้าล่าสุด" มาให้แล้ว)
   *
   * ราคาเดิมย้ายไปช่อง prev_price พร้อมวันที่ ราคาใหม่ลงวันที่วันนี้ — เฉพาะตัวที่ราคาเปลี่ยนจริง
   * ราคาว่าง/0/ติดลบ ข้าม (ไฟล์ให้ 0 = ยังไม่มีการซื้อ ไม่ใช่ราคาจริง ห้ามทับราคาเดิม)
   * รหัสซ้ำในชุดเดียวกัน ใช้ตัวท้ายสุด · รหัสที่ไม่มีในทะเบียน ข้าม (นับกลับไปใน missing)
   *
   * UPDATE … JOIN (VALUES …) ทีละ 500 แถวแบบ updateItemUseUnits — ไฟล์หนึ่งมีเป็นพันรายการ
   * @returns {{ updated, unchanged, missing }}
   */
  async function updateItemPrices(data) {
    const byKey = new Map();
    (data.prices || []).forEach(p => {
      const key = normCode(p.code);
      const price = num(p.price);
      if (key && price > 0) byKey.set(key, price);
    });
    const list = [...byKey].map(([key, price]) => ({ key, price }));
    if (!list.length) return { updated: 0, unchanged: 0, missing: 0 };
    return withTx(async (tx) => {
      if (!(await hasItemHistory(tx))) throw needHistoryColumns();
      let updated = 0;
      let matched = 0;
      for (let i = 0; i < list.length; i += 500) {
        const params = {};
        const values = list.slice(i, i + 500).map((u, j) => {
          params[`k${j}`] = u.key;
          params[`p${j}`] = u.price;
          return `(@k${j}, CAST(@p${j} AS DECIMAL(18,4)))`;
        }).join(', ');
        const r = await q(`
          DECLARE @out TABLE (k NVARCHAR(50));
          UPDATE s SET
            s.prev_price = s.price,
            s.prev_price_updated_at = s.price_updated_at,
            s.price = v.p,
            s.price_updated_at = SYSDATETIME(),
            s.updated_at = SYSDATETIME()
          OUTPUT inserted.item_key INTO @out
          FROM dbo.stock_item s
          JOIN (VALUES ${values}) AS v(k, p) ON s.item_key = v.k
          WHERE s.price IS NULL OR ABS(s.price - v.p) >= 0.0001;
          SELECT (SELECT COUNT(*) FROM @out) AS n,
                 (SELECT COUNT(*) FROM dbo.stock_item s JOIN (VALUES ${values}) AS v(k, p) ON s.item_key = v.k) AS m`,
        params, tx);
        updated += Number(r[0]?.n) || 0;
        matched += Number(r[0]?.m) || 0;
      }
      return { updated, unchanged: matched - updated, missing: list.length - matched };
    });
  }

  /**
   * คิดต้นทุนทุกเมนูใหม่จากราคาวัตถุดิบล่าสุด — ปุ่ม "คำนวณต้นทุนใหม่" หน้าเมนู
   * payload { dryRun: true }              → ดูอย่างเดียว คืนรายการเมนูที่ต้นทุนจะเปลี่ยน (ค่าเริ่มต้น)
   *         { dryRun: false, codes: [...] } → บันทึกจริง เฉพาะเมนูที่ระบุ (ชุดเดียวกับที่หน้าสรุปโชว์)
   *
   * คิดด้วย buildBomRows ตัวเดียวกับ saveMenu ต้นทุนจึงตรงกับกดบันทึกสูตรทีละเมนูเป๊ะ
   * แตะแค่ราคา/ต้นทุนในบรรทัดสูตร (item_price · unit_cost · line_cost) กับต้นทุนเมนู ยอดใช้ไม่เปลี่ยน
   * ต้นทุนเดิมย้ายไปช่อง prev_cost พร้อมวันที่
   *
   * why = วัตถุดิบที่ราคาตอนนี้ไม่ตรงกับราคาที่จำไว้ในบรรทัดสูตรตอนบันทึกครั้งก่อน (ตัวที่ทำให้ต้นทุนเปลี่ยน)
   * noPrice = วัตถุดิบในสูตรที่ทะเบียนยังไม่มีราคา (คิดเป็น 0 เหมือน saveMenu)
   */
  async function recostMenus(data = {}) {
    const dryRun = !(data.dryRun === false || data.dryRun === 'false');
    const only = Array.isArray(data.codes) ? new Set(data.codes.map(str)) : null;

    const compute = async (tx) => {
      const withHist = await hasMenuHistory(tx);
      if (!dryRun && !withHist) throw needHistoryColumns();
      const priceMap = await itemPriceMap(tx);
      const menus = await q(`
        SELECT menu_code, menu_name, price, cost, status ${withHist ? ', cost_updated_at' : ''}
        FROM dbo.qcrd_menu ORDER BY sort_order, menu_code`, {}, tx);
      const lines = await q(`
        SELECT bom_id, menu_code, item_code, item_name, qty, converter, item_price
        FROM dbo.qcrd_bom ORDER BY menu_code, seq`, {}, tx);
      const byMenu = {};
      lines.forEach(r => { if (str(r.item_code)) (byMenu[str(r.menu_code)] ||= []).push(r); });

      const changes = [];
      let same = 0;
      let noBom = 0;
      for (const m of menus) {
        const code = str(m.menu_code);
        const rows = byMenu[code];
        if (!rows) { noBom++; continue; }
        if (only && !only.has(code)) continue;
        const built = buildBomRows(rows.map(r => ({
          itemCode: r.item_code, itemName: r.item_name, qty: r.qty, converter: r.converter,
        })), priceMap);
        const newCost = round4(built.total);
        const oldCost = m.cost === null ? null : Number(m.cost);
        if (oldCost !== null && Math.abs(newCost - oldCost) < 0.0001) { same++; continue; }

        const why = [];
        const noPrice = [];
        const seen = new Set();
        built.rows.forEach((b, i) => {
          const name = b.itemName || b.itemCode;
          if (!b.itemPrice) { noPrice.push(name); return; }
          const was = rows[i].item_price === null ? null : Number(rows[i].item_price);
          if (seen.has(b.itemKey) || (was !== null && Math.abs(was - b.itemPrice) < 0.0001)) return;
          seen.add(b.itemKey);
          why.push({ name, was, now: b.itemPrice });
        });
        changes.push({
          code, name: str(m.menu_name),
          price: m.price === null ? null : Number(m.price),
          status: str(m.status) || 'ใช้งาน',
          oldCost, newCost,
          oldCostAt: withHist ? isoDay(m.cost_updated_at) : null,
          why: why.slice(0, 4), whyMore: Math.max(0, why.length - 4),
          noPrice: noPrice.slice(0, 3), noPriceCount: noPrice.length,
          _ids: rows.map(r => r.bom_id), _rows: built.rows,
        });
      }
      return { menus: menus.length, same, noBom, changes };
    };

    const strip = ({ _ids, _rows, ...c }) => c;
    if (dryRun) {
      const r = await compute(null);
      return { dryRun: true, menus: r.menus, same: r.same, noBom: r.noBom, changes: r.changes.map(strip) };
    }

    return withTx(async (tx) => {
      const r = await compute(tx);
      // บรรทัดสูตร: ราคา/ต้นทุนต่อหน่วย/ต้นทุนแถว — ทีละ 400 แถว (4 พารามิเตอร์ต่อแถว ไม่เกิน 2,100)
      const lineUpd = r.changes.flatMap(c => c._ids.map((id, i) => ({ id, row: c._rows[i] })));
      for (let i = 0; i < lineUpd.length; i += 400) {
        const params = {};
        const values = lineUpd.slice(i, i + 400).map(({ id, row }, j) => {
          params[`i${j}`] = Number(id);
          params[`p${j}`] = row.itemPrice;
          params[`u${j}`] = row.unitCost;
          params[`l${j}`] = row.lineCost;
          return `(CAST(@i${j} AS BIGINT), CAST(@p${j} AS DECIMAL(18,4)), CAST(@u${j} AS DECIMAL(18,8)), CAST(@l${j} AS DECIMAL(18,8)))`;
        }).join(', ');
        await q(`
          UPDATE b SET b.item_price = v.p, b.unit_cost = v.u, b.line_cost = v.l, b.updated_at = SYSDATETIME()
          FROM dbo.qcrd_bom b JOIN (VALUES ${values}) AS v(id, p, u, l) ON b.bom_id = v.id`, params, tx);
      }
      // ต้นทุนเมนู + ย้ายต้นทุนเดิมไปช่องก่อนหน้า — ทีละ 500 เมนู
      for (let i = 0; i < r.changes.length; i += 500) {
        const params = {};
        const values = r.changes.slice(i, i + 500).map((c, j) => {
          params[`c${j}`] = c.code;
          params[`v${j}`] = c.newCost;
          return `(@c${j}, CAST(@v${j} AS DECIMAL(18,4)))`;
        }).join(', ');
        await q(`
          UPDATE m SET
            m.prev_cost = m.cost,
            m.prev_cost_updated_at = m.cost_updated_at,
            m.cost = v.cost,
            m.cost_updated_at = SYSDATETIME(),
            m.updated_at = SYSDATETIME()
          FROM dbo.qcrd_menu m JOIN (VALUES ${values}) AS v(code, cost) ON m.menu_code = v.code`, params, tx);
      }
      return { dryRun: false, updated: r.changes.length, lines: lineUpd.length };
    });
  }

  /**
   * sortBom — ในชีทต้องเรียงแถวจริงเพื่อให้สูตรของเมนูเดียวกันอยู่ติดกัน
   * บน SQL ไม่มีเรื่องนี้ ตัวอ่าน readBom() เรียงตาม (ลำดับเมนู, seq) ให้อยู่แล้ว
   * เก็บ action ไว้เพื่อให้หน้าเว็บเดิมยิงมาแล้วไม่ error
   */
  async function sortBom() {
    const rows = await q('SELECT COUNT(*) AS n FROM dbo.qcrd_bom');
    return { sortedRows: Number(rows[0]?.n) || 0, note: 'SQL เรียงตอนอ่านอยู่แล้ว ไม่ต้องจัดเรียงตาราง' };
  }

  /**
   * saveHumlaiMenuMap — ผูกเมนู HumLaiPOS (HL…) เข้ากับเมนูเดิมของ QC/RD (dbo.humlai_menu_map)
   *   items: [{ hlMenuId, hlMenuName, menuCode }] · menuCode ว่าง = เลิกผูก (ลบแถว → ยอดกลับเป็น HL:<id>)
   * เป็นแค่ตารางลิงก์ ไม่แตะ qcrd_menu · ยอดขาย/ต้นทุนของเมนูนั้นเปลี่ยนตามทันทีที่เปิดรายงานใหม่
   * ไม่มีตาราง = สร้างให้ (โครงเดียวกับ docs/schema-humlai-menu-map.sql)
   */
  async function saveHumlaiMenuMap(data) {
    const list = (Array.isArray(data.items) ? data.items : [data])
      .map(it => ({ id: str(it.hlMenuId), name: str(it.hlMenuName), code: str(it.menuCode) }))
      .filter(it => it.id);
    if (!list.length) throw new Error('ต้องระบุเมนู HumLai (hlMenuId) อย่างน้อยหนึ่งตัว');
    if (list.length > 500) throw new Error('ผูกได้ครั้งละไม่เกิน 500 เมนู');
    return withTx(async (tx) => {
      await q(`IF OBJECT_ID(N'dbo.humlai_menu_map', N'U') IS NULL
        CREATE TABLE dbo.humlai_menu_map (
          hl_menu_id   NVARCHAR(60)  NOT NULL PRIMARY KEY,
          hl_menu_name NVARCHAR(300) NULL,
          menu_code    NVARCHAR(50)  NULL,
          match_type   NVARCHAR(20)  NULL,
          note         NVARCHAR(500) NULL,
          updated_at   DATETIME2(0)  NOT NULL DEFAULT SYSDATETIME()
        )`, {}, tx);
      const codes = [...new Set(list.map(it => it.code).filter(Boolean))];
      if (codes.length) {
        const params = {};
        const inList = codes.map((c, i) => { params[`c${i}`] = c; return `@c${i}`; }).join(', ');
        const found = new Set((await q(`SELECT menu_code FROM dbo.qcrd_menu WHERE menu_code IN (${inList})`, params, tx))
          .map(r => str(r.menu_code)));
        const missing = codes.filter(c => !found.has(c));
        if (missing.length) throw new Error(`ไม่พบรหัสเมนู ${missing.join(', ')} ในตารางเมนู QC/RD`);
      }
      let mapped = 0, cleared = 0;
      for (const it of list) {
        if (!it.code) {
          const r = await q('DELETE FROM dbo.humlai_menu_map WHERE hl_menu_id = @id; SELECT @@ROWCOUNT AS n', { id: it.id }, tx);
          cleared += Number(r[0]?.n) || 0;
          continue;
        }
        await q(`MERGE dbo.humlai_menu_map AS t
          USING (SELECT @id AS id) s ON t.hl_menu_id = s.id
          WHEN MATCHED THEN UPDATE SET menu_code = @code, hl_menu_name = COALESCE(@name, t.hl_menu_name),
            match_type = N'manual', updated_at = SYSDATETIME()
          WHEN NOT MATCHED THEN INSERT (hl_menu_id, hl_menu_name, menu_code, match_type)
            VALUES (@id, @name, @code, N'manual');`,
          { id: it.id, name: it.name || null, code: it.code }, tx);
        mapped++;
      }
      return { mapped, cleared };
    });
  }

  /**
   * logHumlaiBillVoid — ประวัติการยกเลิกบิล HumLai จากเว็บออฟฟิศ (dbo.humlai_bill_void_log)
   * บิลถูกยกเลิกจริงที่ POS แล้ว (HumLaiPOS.dbo.BillVoids) แถวนี้เป็นสำเนาฝั่งออฟฟิศ: ใครกด (ล็อกอินไหน) ลงชื่อว่าอะไร เพราะอะไร
   */
  async function logHumlaiBillVoid(data) {
    const orderNumber = str(data.orderNumber).slice(0, 60);
    if (!orderNumber) throw new Error('ไม่ได้ระบุเลขบิล');
    await q(`IF OBJECT_ID(N'dbo.humlai_bill_void_log', N'U') IS NULL
      CREATE TABLE dbo.humlai_bill_void_log (
        id            INT IDENTITY(1,1) PRIMARY KEY,
        order_number  NVARCHAR(60)  NOT NULL,
        branch_code   NVARCHAR(30)  NULL,
        amount        DECIMAL(18,2) NULL,
        reason        NVARCHAR(300) NOT NULL,
        signed_name   NVARCHAR(100) NOT NULL,
        username      NVARCHAR(100) NOT NULL,
        crm_status    NVARCHAR(20)  NULL,
        source        NVARCHAR(50)  NULL,
        voided_at     DATETIME2(0)  NOT NULL DEFAULT SYSDATETIME()
      )`);
    await q(`INSERT INTO dbo.humlai_bill_void_log (order_number, branch_code, amount, reason, signed_name, username, crm_status, source)
      VALUES (@o, @b, @a, @r, @s, @u, @c, @src)`, {
      o: orderNumber, b: str(data.branchCode).slice(0, 30) || null,
      a: data.amount === undefined || data.amount === null || data.amount === '' ? null : num(data.amount),
      r: str(data.reason).slice(0, 300), s: str(data.signedName).slice(0, 100), u: str(data.username).slice(0, 100),
      c: str(data.crmStatus).slice(0, 20) || null, src: str(data.source).slice(0, 50) || null,
    });
    return { logged: true };
  }

  const ACTIONS = {
    saveMenu, saveMenuStatus, saveMenuGroup, saveHumlaiMenuMap, logHumlaiBillVoid,
    saveItem, addItem, deleteItem, updateItemUnits, updateItemUseUnits, copyBranchItems, sortBom,
    updateItemPrices, recostMenus,
  };

  return { readMenus, readBom, readItems, readMenuGroups, actions: ACTIONS };
}
