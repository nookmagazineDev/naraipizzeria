// ยอดนับสต๊อกของสาขาที่ใช้ HumLaiPOS (เช่น UHC) — ใช้ร่วมกันโดย
//   lib/stockCountSql.mjs  หน้า STOCK › ดูยอดรวมทุกสาขา
//   lib/foodCostSql.mjs    หน้า ACC › ต้นทุนใบเบิกสาขา (ยอดยกมา / ยอดคงเหลือ)
//
// ทำไมต้องมี: สาขา HumLai ไม่ได้นับสต๊อกที่หน้าสาขา (Narai-branch → InventoryNarai.dbo.stock_count)
// แต่นับที่หลังบ้าน HumLaiPOS (สต๊อก › นับสต๊อกและขอเบิก แบบเชื่อมระบบเบิกของ)
// ยอดนับลง HumLaiPOS.dbo.StockCounts โดย IngId = 'ORD:' + รหัสสินค้าของระบบเบิกของ
// (= InventoryNarai.dbo.stock_item.item_code) — ดู api/_lib/orderLink.js (saveOrderCount) ของโปรเจกต์ HumLai-pos
// ยอดนับแบบวัตถุดิบ BOM ของ POS (IngId ไม่มี 'ORD:') ไม่มีรหัสกลางให้จับคู่ จึงไม่อ่าน
//
// ฐาน HumLaiPOS อยู่บน SQL Server เครื่องเดียวกับ InventoryNarai อ่านข้ามฐานด้วยชื่อเต็ม (แบบเดียวกับ lib/humlaiSql.mjs)
// สาขาผูกด้วย hr_branch.pos_db_key = 'humlai:<BranchId>' + alias ใน Settings 'branch_aliases' ของ HumLai
//
// ไฟล์นี้ไม่รู้ว่า "ต่อฐานยังไง" — รับตัวยิง query (q) ที่ต่อ InventoryNarai อยู่เข้ามา

const str = (v) => (v === null || v === undefined ? '' : String(v).trim());

export const HUMLAI_ORDER_PREFIX = 'ORD:';
const HUMLAI_POS_KEY = 'humlai:';
const sqlIdent = (v) => String(v).replace(/[^A-Za-z0-9_]/g, '');
const humlaiDb = () => sqlIdent(
  (typeof process !== 'undefined' && process.env && process.env.HUMLAI_DB_NAME) || 'HumLaiPOS');

/**
 * @param {{ q: (text:string, params?:object) => Promise<object[]> }} deps
 */
export function createHumlaiStock({ q }) {
  /** BranchId ของ HumLai (ตัวพิมพ์เล็ก) -> รหัสสาขา (ตัวพิมพ์เล็ก) · null = ไม่มีสาขา HumLai / ไม่มีตาราง */
  async function readBranchMap(HDB) {
    const regs = await q(`SELECT branch_code, pos_db_key FROM dbo.hr_branch WHERE pos_db_key LIKE @p`,
      { p: `${HUMLAI_POS_KEY}%` });
    const codeOf = {};
    regs.forEach((r) => {
      const id = str(r.pos_db_key).slice(HUMLAI_POS_KEY.length).toLowerCase();
      if (id && str(r.branch_code)) codeOf[id] = str(r.branch_code).toLowerCase();
    });
    if (!Object.keys(codeOf).length) return null;

    const has = await q(`SELECT CASE WHEN OBJECT_ID(N'[${HDB}].dbo.StockCounts', N'U') IS NULL THEN 0 ELSE 1 END AS ok`);
    if (!has[0]?.ok) return null;

    try {
      const s = await q(`SELECT [value] FROM [${HDB}].dbo.Settings WHERE [key] = 'branch_aliases'`);
      const aliases = s.length ? JSON.parse(s[0].value || '{}') || {} : {};
      Object.entries(aliases).forEach(([from, to]) => {
        const target = codeOf[str(to).toLowerCase()];
        if (target && str(from)) codeOf[str(from).toLowerCase()] = target;
      });
    } catch { /* ไม่มี alias ก็ใช้ทะเบียนตรง ๆ */ }
    return codeOf;
  }

  /**
   * ยอดนับล่าสุดต่อ (สาขา, สินค้า[, เดือน])
   *
   * @param {object} p
   * @param {string|null} [p.fromText] 'YYYY-MM-DD HH:mm:ss' — ไม่ใส่ = ตั้งแต่แรก
   * @param {string|null} [p.toText]   'YYYY-MM-DD HH:mm:ss' — ไม่ใส่ = ถึงล่าสุด
   * @param {boolean} [p.perMonth]     true = ล่าสุดของแต่ละเดือน (สำหรับยอดยกมา/คงเหลือ)
   * @returns {Promise<Array<{ branch, mon, code, itemName, remaining, countedText }>>}
   *   branch ตัวพิมพ์เล็ก · code = รหัสสินค้าตามระบบเบิกของ (ยังไม่ normalize) · countedText 'YYYY-MM-DD HH:mm:ss' เวลาไทย
   *   อ่านไม่ได้ (ไม่มีฐาน/ไม่มีสิทธิ์) = คืนว่าง ไม่ลากยอดของสาขาอื่นให้พังตาม
   */
  async function readLatestCounts({ fromText = null, toText = null, perMonth = false } = {}) {
    try {
      const HDB = humlaiDb();
      const codeOf = await readBranchMap(HDB);
      if (!codeOf) return [];
      const codes = [...new Set(Object.values(codeOf))];

      // TsLocal เก็บเป็นเวลาไทยอยู่แล้ว · ล่าสุด = RowId มากสุด (กติกาเดียวกับหน้านับของ HumLai เอง)
      const monthPart = perMonth ? ', CONVERT(NVARCHAR(7), TsLocal, 23)' : '';
      const rows = await q(
        `SELECT x.branch_id, x.ing_id, x.ing_name, x.remaining, x.mon, x.counted_text
           FROM (
             SELECT BranchId AS branch_id, IngId AS ing_id, IngName AS ing_name, CountQty AS remaining,
                    CONVERT(NVARCHAR(7), TsLocal, 23) AS mon,
                    CONVERT(NVARCHAR(19), TsLocal, 120) AS counted_text,
                    ROW_NUMBER() OVER (PARTITION BY ISNULL(BranchId, N''), IngId${monthPart}
                                       ORDER BY RowId DESC) AS rn
               FROM [${HDB}].dbo.StockCounts
              WHERE IngId LIKE @pre
                AND (@fromText IS NULL OR TsLocal >= CONVERT(DATETIME2(0), @fromText, 120))
                AND (@toText IS NULL OR TsLocal <= CONVERT(DATETIME2(0), @toText, 120))
           ) x
          WHERE x.rn = 1`,
        { pre: `${HUMLAI_ORDER_PREFIX}%`, fromText, toText });

      const out = [];
      rows.forEach((r) => {
        const id = str(r.branch_id).toLowerCase();
        // BranchId ว่าง (เครื่องที่ไม่ได้เลือกสาขา) นับให้สาขาเดียวที่ลงทะเบียนไว้ ถ้ามีสาขาเดียว
        const branch = id ? codeOf[id] : (codes.length === 1 ? codes[0] : '');
        const code = str(r.ing_id).slice(HUMLAI_ORDER_PREFIX.length);
        if (!branch || !code) return;
        out.push({
          branch, mon: str(r.mon), code, itemName: str(r.ing_name),
          remaining: r.remaining, countedText: str(r.counted_text),
        });
      });
      return out;
    } catch (err) {
      console.error('humlaiStockSql: อ่านยอดนับจาก HumLaiPOS ไม่ได้ — สาขา HumLai จะไม่มียอดนับ:', err.message);
      return [];
    }
  }

  /**
   * ประวัติการนับทั้งหมดของสาขาเดียว เรียงเก่า -> ใหม่ (หน้า STOCK › นับสต๊อกและขอเบิก)
   *
   * @param {string} branch รหัสสาขา (ตัวพิมพ์ไหนก็ได้)
   * @returns {Promise<Array<{ code, remaining, staff, countedText }>>} ไม่ใช่สาขา HumLai / อ่านไม่ได้ = คืนว่าง
   */
  async function readCountHistory(branch) {
    const want = str(branch).toLowerCase();
    if (!want) return [];
    try {
      const HDB = humlaiDb();
      const codeOf = await readBranchMap(HDB);
      if (!codeOf) return [];
      const codes = [...new Set(Object.values(codeOf))];
      if (!codes.includes(want)) return [];
      const ids = Object.keys(codeOf).filter((id) => codeOf[id] === want);
      const params = { pre: `${HUMLAI_ORDER_PREFIX}%` };
      const inList = ids.map((id, i) => { params[`b${i}`] = id; return `@b${i}`; }).join(', ');
      // BranchId ว่าง นับให้สาขานี้ด้วยถ้ามีสาขา HumLai สาขาเดียว (กติกาเดียวกับ readLatestCounts)
      const blank = codes.length === 1 ? " OR ISNULL(BranchId, N'') = N''" : '';
      const rows = await q(
        `SELECT IngId AS ing_id, CountQty AS remaining, Staff AS staff,
                CONVERT(NVARCHAR(19), TsLocal, 120) AS counted_text
           FROM [${HDB}].dbo.StockCounts
          WHERE IngId LIKE @pre
            AND (LOWER(BranchId) IN (${inList})${blank})
          ORDER BY TsLocal, RowId`, params);
      return rows.map((r) => ({
        code: str(r.ing_id).slice(HUMLAI_ORDER_PREFIX.length),
        remaining: r.remaining, staff: str(r.staff), countedText: str(r.counted_text),
      })).filter((r) => r.code);
    } catch (err) {
      console.error('humlaiStockSql: อ่านประวัติการนับจาก HumLaiPOS ไม่ได้:', err.message);
      return [];
    }
  }

  return { readLatestCounts, readCountHistory };
}
