// ตรรกะฝั่ง SQL ของ "วันที่ส่งที่แพลนไปแล้ว" (ฐาน InventoryNarai — ตาราง dbo.plan_done_date)
//
// หน้า จัดซื้อ › แพลนสินค้า ทำเครื่องหมายวันที่ส่งที่สั่งของไปแล้ว → ไม่แสดง/ไม่คำนวณ/ไม่ export ซ้ำ
// แนวเดียวกับ lib/chickenPlanSql.mjs — ไม่รู้ว่า "ต่อฐานยังไง" รับตัวยิง query (q) เข้ามา ใช้ร่วมกันสองฝั่ง:
//   lib/sheetsSource.js      ฝั่งเว็บที่ต่อ SQL ตรง
//   host-server/sheets-db.js เปิดเป็น GET /sheets/plan-done และ action ของ POST /sheets/save
//
// as_of = เวลาที่คีย์ของใบล่าสุดที่เห็นตอนกดแพลน ('YYYY-MM-DD HH:MM:SS' ตามนาฬิกาของ POS)
//   ใบของวันนั้นที่คีย์หลังเวลานี้ = ยังไม่ได้แพลน หน้าเว็บใช้เตือน (lib/planDone.mjs)

const TABLE = 'dbo.plan_done_date';
const MAX_DATES = 200;
const KEEP_DAYS = 400;

const str = (v) => (v === null || v === undefined ? '' : String(v).trim());
const badRequest = (message) => Object.assign(new Error(message), { badRequest: true });
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const isStamp = (s) => /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s);

function checkList(list) {
  if (!Array.isArray(list) || !list.length) throw badRequest('ไม่ได้เลือกวันที่');
  if (list.length > MAX_DATES) throw badRequest(`เลือกได้ครั้งละไม่เกิน ${MAX_DATES} วัน`);
  return list;
}

/** @param db.q  ยิง query: (text, params) => rows */
export function createPlanDone({ q }) {
  /** ยังไม่มีตาราง (ไม่เคยมีใครทำเครื่องหมาย) = ว่าง */
  async function readPlanDone() {
    const rows = await q(`
      IF OBJECT_ID(N'${TABLE}', N'U') IS NOT NULL
        SELECT CONVERT(VARCHAR(10), deliver_date, 120) AS deliver_date, as_of, done_by,
               CONVERT(VARCHAR(16), done_at, 120) AS done_at
          FROM ${TABLE}
         WHERE deliver_date >= DATEADD(DAY, -${KEEP_DAYS}, SYSDATETIME())
         ORDER BY deliver_date`);
    return rows.map((r) => ({ date: str(r.deliver_date), asOf: str(r.as_of), by: str(r.done_by), at: str(r.done_at) }));
  }

  /** { dates: [{ date, asOf }], by } — ทำเครื่องหมายว่าแพลนแล้ว (ทำซ้ำ = เลื่อน as_of มาเป็นล่าสุด) */
  async function savePlanDone(body) {
    const items = new Map();
    for (const it of checkList(body?.dates)) {
      const date = str(it?.date); const asOf = str(it?.asOf);
      if (!isDate(date)) throw badRequest(`วันที่ "${date.slice(0, 20)}" ไม่ถูกต้อง`);
      if (!isStamp(asOf)) throw badRequest(`เวลาอ้างอิงของวันที่ ${date} ไม่ถูกต้อง`);
      items.set(date, asOf);
    }
    const params = { by: str(body?.by).slice(0, 100) || null };
    const values = [...items].map(([date, asOf], i) => {
      params[`d${i}`] = date; params[`a${i}`] = asOf;
      return `(CONVERT(DATE, @d${i}, 23), @a${i})`;
    });
    // ไม่มีตาราง = สร้างให้ (โครงเดียวกับ docs/schema-plan-done.sql)
    await q(`IF OBJECT_ID(N'${TABLE}', N'U') IS NULL
      CREATE TABLE ${TABLE} (
        deliver_date DATE          NOT NULL,
        as_of        VARCHAR(19)   NOT NULL,
        done_by      NVARCHAR(100) NULL,
        done_at      DATETIME2(0)  NOT NULL CONSTRAINT DF_plan_done_date_at DEFAULT (SYSDATETIME()),
        CONSTRAINT PK_plan_done_date PRIMARY KEY (deliver_date)
      )`);
    await q(`
      MERGE ${TABLE} WITH (HOLDLOCK) AS t
      USING (VALUES ${values.join(', ')}) AS s(deliver_date, as_of) ON t.deliver_date = s.deliver_date
      WHEN MATCHED THEN UPDATE SET as_of = s.as_of, done_by = @by, done_at = SYSDATETIME()
      WHEN NOT MATCHED THEN INSERT (deliver_date, as_of, done_by) VALUES (s.deliver_date, s.as_of, @by);`, params);
    return { saved: items.size };
  }

  /** { dates: ['YYYY-MM-DD'] } — เอาเครื่องหมายออก วันนั้นกลับมาคำนวณตามปกติ */
  async function removePlanDone(body) {
    const params = {};
    const names = [...new Set(checkList(body?.dates).map(str))].map((date, i) => {
      if (!isDate(date)) throw badRequest(`วันที่ "${date.slice(0, 20)}" ไม่ถูกต้อง`);
      params[`d${i}`] = date;
      return `CONVERT(DATE, @d${i}, 23)`;
    });
    await q(`IF OBJECT_ID(N'${TABLE}', N'U') IS NOT NULL
      DELETE FROM ${TABLE} WHERE deliver_date IN (${names.join(', ')})`, params);
    return { removed: names.length };
  }

  return { readPlanDone, actions: { savePlanDone, removePlanDone } };
}
