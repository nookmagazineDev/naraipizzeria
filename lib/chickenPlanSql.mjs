// ตรรกะฝั่ง SQL ของค่าตั้ง "แพลนเตรียมข้าวมันไก่" (ฐาน InventoryNarai — ตาราง dbo.chicken_plan_setting)
//
// แนวเดียวกับ lib/scanEditSql.mjs — ไม่รู้ว่า "ต่อฐานยังไง" รับตัวยิง query (q) เข้ามา ใช้ร่วมกันสองฝั่ง:
//   lib/sheetsSource.js      ฝั่งเว็บที่ต่อ SQL ตรง
//   host-server/sheets-db.js เปิดเป็น /sheets/chicken-plan-setting
//
// หนึ่งแถว = ค่าหนึ่งช่องที่ "ต่างจากค่าตั้งต้นในโค้ด" ไม่ได้เก็บทั้งชุดเป็นก้อนเดียว เพราะ
//   - สองเครื่องแก้คนละช่องพร้อมกันจะไม่ทับกัน
//   - ช่องที่ไม่มีใครแก้ยังตามค่าตั้งต้นใน lib/chickenPlan.js เมื่อปรับสูตรในโค้ดรุ่นใหม่
//
//   scope = 'settings'          item = 'menus.hainan.boiled' / 'buffer' / …   value = ตัวเลข (ใช้ร่วมทุกสาขา)
//   scope = 'excluded:<outlet>' item = 'YYYY-MM-DD'                           value = 1 (วันที่ตัดออกจากค่าเฉลี่ย)

const TABLE = 'dbo.chicken_plan_setting';
const MAX_ITEMS = 400;

const str = (v) => (v === null || v === undefined ? '' : String(v).trim());
const badRequest = (message) => Object.assign(new Error(message), { badRequest: true });

const isOutlet = (s) => /^\d{1,10}$/.test(s);
const ITEM_RE = { settings: /^[A-Za-z]+(\.[A-Za-z]+){0,2}$/, excluded: /^\d{4}-\d{2}-\d{2}$/ };

function parseScope(value) {
  const scope = str(value);
  if (scope === 'settings') return { scope, re: ITEM_RE.settings };
  if (scope.startsWith('excluded:') && isOutlet(scope.slice(9))) return { scope, re: ITEM_RE.excluded };
  throw badRequest('scope ต้องเป็น settings หรือ excluded:<outletId>');
}

/** @param db.q  ยิง query: (text, params) => rows */
export function createChickenPlan({ q }) {
  /** ค่าที่แก้ไว้ + วันที่ตัดออกของสาขา · ยังไม่มีตาราง (ไม่เคยมีใครแก้) = ว่าง */
  async function readChickenPlanSettings({ outlet } = {}) {
    if (!isOutlet(str(outlet))) throw badRequest('ต้องระบุ outlet เป็นตัวเลข');
    const rows = await q(`
      IF OBJECT_ID(N'${TABLE}', N'U') IS NOT NULL
        SELECT scope, item, value, updated_by, CONVERT(VARCHAR(16), updated_at, 120) AS updated_at
        FROM ${TABLE}
        WHERE scope IN (N'settings', @ex)
        ORDER BY item`, { ex: `excluded:${str(outlet)}` });
    const own = rows.filter((r) => r.scope === 'settings');
    const last = own.reduce((a, r) => (!a || r.updated_at > a.updated_at ? r : a), null);
    return {
      settings: Object.fromEntries(own.map((r) => [r.item, Number(r.value)])),
      excluded: rows.filter((r) => r.scope !== 'settings').map((r) => r.item),
      lastEdit: last ? { by: str(last.updated_by), at: last.updated_at } : null,
    };
  }

  /**
   * { scope, items: { <item>: ตัวเลข | null }, reset?, updatedBy? }
   * null = ลบแถว (กลับไปใช้ค่าตั้งต้น / เอาวันนั้นกลับมาเฉลี่ย) · reset = ลบทั้ง scope ก่อน
   */
  async function saveChickenPlanSettings(body) {
    const { scope, re } = parseScope(body?.scope);
    const entries = Object.entries(body?.items || {});
    const reset = body?.reset === true;
    if (!entries.length && !reset) throw badRequest('ไม่มีรายการให้บันทึก');
    if (entries.length > MAX_ITEMS) throw badRequest(`บันทึกได้ครั้งละไม่เกิน ${MAX_ITEMS} ช่อง`);

    const params = { scope, by: str(body?.updatedBy).slice(0, 100) || null };
    const values = entries.map(([item, value], i) => {
      if (item.length > 80 || !re.test(item)) throw badRequest(`ชื่อช่อง "${item.slice(0, 80)}" ไม่ถูกต้อง`);
      if (value !== null && (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1e6)) {
        throw badRequest(`ค่าของ "${item}" ต้องเป็นตัวเลข 0 – 1,000,000`);
      }
      params[`i${i}`] = item;
      params[`v${i}`] = value === null ? null : String(value);
      return `(@i${i}, CAST(@v${i} AS DECIMAL(18,4)))`;
    });

    // ไม่มีตาราง = สร้างให้ (โครงเดียวกับ docs/schema-chicken-plan.sql)
    await q(`IF OBJECT_ID(N'${TABLE}', N'U') IS NULL
      CREATE TABLE ${TABLE} (
        scope      NVARCHAR(40)  NOT NULL,
        item       NVARCHAR(80)  NOT NULL,
        value      DECIMAL(18,4) NOT NULL,
        updated_by NVARCHAR(100) NULL,
        updated_at DATETIME2(0)  NOT NULL CONSTRAINT DF_chicken_plan_setting_updated DEFAULT (SYSDATETIME()),
        CONSTRAINT PK_chicken_plan_setting PRIMARY KEY (scope, item)
      )`);
    if (reset) await q(`DELETE FROM ${TABLE} WHERE scope = @scope`, { scope });
    if (values.length) {
      await q(`
        MERGE ${TABLE} WITH (HOLDLOCK) AS t
        USING (VALUES ${values.join(', ')}) AS s(item, value) ON t.scope = @scope AND t.item = s.item
        WHEN MATCHED AND s.value IS NULL THEN DELETE
        WHEN MATCHED THEN UPDATE SET value = s.value, updated_by = @by, updated_at = SYSDATETIME()
        WHEN NOT MATCHED AND s.value IS NOT NULL THEN
          INSERT (scope, item, value, updated_by) VALUES (@scope, s.item, s.value, @by);`, params);
    }
    return { saved: entries.length, reset };
  }

  return { readChickenPlanSettings, actions: { saveChickenPlanSettings } };
}
