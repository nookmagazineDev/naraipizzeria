// ตรรกะฝั่ง SQL ของ "ทะเบียนไอเทมหมวดแพลน" (ฐาน InventoryNarai — ตาราง dbo.plan_item)
//
// แนวเดียวกับ lib/planCancelledSql.mjs — ไฟล์นี้ไม่รู้ว่า "ต่อฐานยังไง" รับตัวยิง query (q) เข้ามา
//   lib/sheetsSource.js      ฝั่งเว็บที่ต่อ SQL ตรง
//   host-server/sheets-db.js เปิดเป็น GET /sheets/plan-item และ action ของ POST /sheets/save
// ห้าม import ไฟล์ .js ของโปรเจกต์นี้ (node ใน host-server มองเป็น CommonJS แล้ว import ไม่ได้)
//
// รายการตั้งต้น (seed) ผู้เรียกส่งมาเอง — ต้นฉบับอยู่ที่ PLAN_ITEMS ใน lib/planItems.js ที่เดียว

const TABLE = 'dbo.plan_item';
const MAX_ITEMS = 200;

const str = (v) => (v === null || v === undefined ? '' : String(v).trim());
const badRequest = (message) => Object.assign(new Error(message), { badRequest: true });

/** กติกาเดียวกับ normItemCode ใน lib/planItems.js — ตัด 0 นำหน้า */
const normCode = (v) => str(v).replace(/^0+/, '');

function toItem(it) {
  const code = normCode(it?.code);
  if (!code) throw badRequest('ต้องใส่รหัสสินค้า');
  if (!/^[0-9]{1,32}$/.test(code)) throw badRequest(`รหัสสินค้า "${code.slice(0, 40)}" ต้องเป็นตัวเลขล้วน ไม่เกิน 32 หลัก`);
  return {
    code,
    name: str(it.name).slice(0, 200) || null,
    status: str(it.status) === 'inactive' ? 'inactive' : 'active',
    note: str(it.note).slice(0, 400) || null,
    sortOrder: Math.trunc(Number(it.sortOrder)) || 0,
  };
}

function toItems(list) {
  if (!Array.isArray(list) || !list.length) throw badRequest('ไม่มีรายการให้บันทึก');
  if (list.length > MAX_ITEMS) throw badRequest(`บันทึกได้ครั้งละไม่เกิน ${MAX_ITEMS} รายการ`);
  // รหัสซ้ำในชุดเดียวกัน MERGE จะ error — เก็บตัวหลังสุด
  return [...new Map(list.map(toItem).map((it) => [it.code, it])).values()];
}

/** @param db.q  ยิง query: (text, params) => rows */
export function createPlanItems({ q }) {
  async function readPlanItems() {
    const rows = await q(`SELECT item_code, item_name, status, note, sort_order FROM ${TABLE}`);
    return rows.map((r) => ({
      code: normCode(r.item_code),
      name: str(r.item_name),
      status: str(r.status) || 'active',
      note: str(r.note),
      sortOrder: Number(r.sort_order) || 0,
    }));
  }

  /** ใส่หลายแถวในคำสั่งเดียว (ได้ทั้งชุดหรือไม่ได้เลย) · update = ทับแถวที่มีอยู่แล้วด้วย */
  async function merge(items, { update }) {
    const params = {};
    const values = items.map((it, i) => {
      Object.assign(params, {
        [`c${i}`]: it.code, [`n${i}`]: it.name, [`s${i}`]: it.status, [`t${i}`]: it.note, [`o${i}`]: it.sortOrder,
      });
      return `(@c${i}, @n${i}, @s${i}, @t${i}, @o${i})`;
    });
    await q(`
      MERGE ${TABLE} WITH (HOLDLOCK) AS t
      USING (VALUES ${values.join(', ')}) AS s(item_code, item_name, status, note, sort_order)
         ON t.item_code = s.item_code
      ${update ? `WHEN MATCHED THEN UPDATE SET
         item_name = s.item_name, status = s.status, note = s.note,
         sort_order = s.sort_order, updated_at = SYSDATETIME()` : ''}
      WHEN NOT MATCHED THEN
         INSERT (item_code, item_name, status, note, sort_order)
         VALUES (s.item_code, s.item_name, s.status, s.note, s.sort_order);`, params);
  }

  /**
   * ยังไม่มีตาราง = สร้าง (โครงเดียวกับ docs/schema-plan-item.sql) · ตารางว่าง = หยอดรายการตั้งต้น
   * ต้องทำก่อนเขียนทุกครั้ง: ตอนตารางว่าง/ไม่มี หน้าเว็บโชว์รายชื่อสำรองอยู่ ถ้าใส่แค่ตัวที่เพิ่งเพิ่ม
   * รายชื่อสำรองทั้งชุดจะหายไปจากหน้าทันที
   */
  async function ensureTable(seed) {
    await q(`IF OBJECT_ID(N'${TABLE}', N'U') IS NULL
      CREATE TABLE ${TABLE} (
        item_code   VARCHAR(32)   NOT NULL,
        item_name   NVARCHAR(200) NULL,
        status      VARCHAR(16)   NOT NULL CONSTRAINT DF_plan_item_status  DEFAULT ('active'),
        note        NVARCHAR(400) NULL,
        sort_order  INT           NOT NULL CONSTRAINT DF_plan_item_sort    DEFAULT (0),
        created_at  DATETIME2(0)  NOT NULL CONSTRAINT DF_plan_item_created DEFAULT (SYSDATETIME()),
        updated_at  DATETIME2(0)  NOT NULL CONSTRAINT DF_plan_item_updated DEFAULT (SYSDATETIME()),
        CONSTRAINT PK_plan_item PRIMARY KEY (item_code)
      )`);
    if (!Array.isArray(seed) || !seed.length) return 0;
    const [{ n } = {}] = await q(`SELECT COUNT(*) AS n FROM ${TABLE}`);
    if (Number(n) > 0) return 0;
    const items = toItems(seed);
    await merge(items, { update: false });
    return items.length;
  }

  /** { items: [{ code, name, status?, note?, sortOrder? }], seed } — เพิ่มหรือแก้ รหัสเป็นคีย์ */
  async function savePlanItems(body) {
    const items = toItems(body?.items);
    await ensureTable(body?.seed);
    await merge(items, { update: true });
    return { saved: items.length, codes: items.map((it) => it.code) };
  }

  async function deletePlanItem(body) {
    const code = normCode(body?.code);
    if (!code) throw badRequest('ต้องระบุรหัสสินค้าที่จะลบ');
    await ensureTable(body?.seed);
    const rows = await q(`DELETE FROM ${TABLE} OUTPUT deleted.item_code AS code WHERE item_code = @code`, { code });
    if (!rows.length) throw badRequest(`ไม่พบรหัส ${code} ในทะเบียนหมวดแพลน`);
    return { code };
  }

  const createPlanItemTable = async (body) => ({ seeded: await ensureTable(body?.seed) });

  return { readPlanItems, actions: { savePlanItems, deletePlanItem, createPlanItemTable } };
}
