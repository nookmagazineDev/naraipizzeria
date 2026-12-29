// สถานที่จัดส่ง (dbo.po_place) — ออฟฟิศตั้งชื่อและที่อยู่เองที่หน้า จัดซื้อ › ใบสั่งซื้อ (PO) › สถานที่จัดส่ง
//
// ใบ PO เก็บสำเนาที่อยู่ไว้ในใบ (po_order.ship_address / ship_stock) แก้หรือลบสถานที่ทีหลังใบที่เปิดไปแล้วจึงไม่เปลี่ยน
// stock = ของที่รับที่นี่เข้าสต๊อกไหน: 'wh' คลังกลาง · 'kt' ครัวกลาง · 'no' ไม่บวก — ใบรับเก็บสำเนาไว้เช่นกัน (po_receipt.stock)
// ลบ = active 0 (เอากลับมาได้) ชื่อซ้ำได้เฉพาะกับที่ลบไปแล้ว
import { STATUS_INACTIVE } from './branchCore.mjs';
import { DEFAULT_PLACES, PLACE_STOCK, placeLine } from './purchaseCalc.mjs';

/** คอลัมน์ที่เพิ่มให้ตารางเดิม — ต้องรันก่อนสร้าง po_place (มี po_place แล้ว = คอลัมน์พวกนี้มีครบแล้ว) */
export const PLACE_COLUMNS = [
  `IF COL_LENGTH(N'dbo.po_order', N'ship_address') IS NULL
ALTER TABLE dbo.po_order ADD ship_address NVARCHAR(500) NULL, ship_stock VARCHAR(2) NULL`,
  `IF COL_LENGTH(N'dbo.po_receipt', N'stock') IS NULL
ALTER TABLE dbo.po_receipt ADD stock VARCHAR(2) NULL`,
];
export const PLACE_DDL = [
  ['po_place', `CREATE TABLE dbo.po_place (
    place_id   INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_po_place PRIMARY KEY,
    name       NVARCHAR(60)  NOT NULL,
    address    NVARCHAR(300) NULL,
    contact    NVARCHAR(100) NULL,
    stock      VARCHAR(2)    NOT NULL DEFAULT ('no'),
    is_default BIT           NOT NULL DEFAULT (0),
    active     BIT           NOT NULL DEFAULT (1),
    ver        INT           NOT NULL DEFAULT (1)
  )`],
];

const str = (v) => (v === null || v === undefined ? '' : String(v).trim());
const placeOut = (r) => ({
  id: r.place_id, name: str(r.name), address: str(r.address), contact: str(r.contact), stock: str(r.stock), isDefault: Boolean(r.is_default), ver: r.ver,
});

/** @param core ตัวช่วยจาก createPurchase: { bad, cut, who, ensure, write, log } */
export function createPlaces({ q, core }) {
  const { bad, cut, who, ensure, write, log } = core;

  const readPlaces = async (tx = null) => (await q('SELECT * FROM dbo.po_place WHERE active = 1 ORDER BY is_default DESC, place_id', {}, tx)).map(placeOut);

  /** ตารางเพิ่งสร้าง → ใส่คลังกลาง ครัวกลาง และสาขาในทะเบียนไว้ให้ แล้วเติมที่อยู่ให้ใบที่เปิดไว้ก่อนมีหน้านี้ */
  async function seed() {
    const empty = async (tx) => !(await q('SELECT TOP 1 place_id FROM dbo.po_place', {}, tx)).length;
    if (!(await empty(null))) return;
    await write(async (tx) => {
      if (!(await empty(tx))) return;      // เว็บกับ host-server เปิดพร้อมกัน อีกตัวใส่ไปแล้ว
      const list = [...DEFAULT_PLACES];
      const [t] = await q("SELECT OBJECT_ID(N'dbo.hr_branch', N'U') AS t", {}, tx);
      if (t.t) {
        const rows = await q("SELECT branch_code FROM dbo.hr_branch WHERE ISNULL(status, N'') <> @off ORDER BY sort_order, branch_code", { off: STATUS_INACTIVE }, tx);
        for (const r of rows) {
          const name = str(r.branch_code).toUpperCase().slice(0, 60);
          if (name && !list.some((p) => p.name === name)) list.push({ name, address: '', stock: 'no', isDefault: false });
        }
      }
      for (const p of list) {
        await q('INSERT INTO dbo.po_place (name, address, stock, is_default) VALUES (@name, @address, @stock, @def)',
          { name: p.name, address: p.address || null, stock: p.stock, def: p.isDefault }, tx);
      }
      await q(`UPDATE o SET ship_address = p.address, ship_stock = p.stock FROM dbo.po_order o JOIN dbo.po_place p ON p.name = o.ship_to
        WHERE o.ship_stock IS NULL`, {}, tx);
    });
  }

  /**
   * ที่อยู่ที่จะเก็บลงใบ — old = ใบเดิม (ตอนแก้) · refresh = คนแก้เลือกให้ใช้ที่อยู่ปัจจุบัน
   * ใบที่เปิดไปแล้วและไม่ได้เปลี่ยนที่ส่ง ใช้ที่อยู่เดิมในใบ · สถานที่ถูกลบหรือเปลี่ยนชื่อไปแล้วก็ยังใช้ของเดิมในใบได้
   */
  async function shipOf(tx, name, old = null, refresh = false) {
    const keep = old?.shipTo === name ? { shipTo: name, shipAddress: old.shipAddress, shipStock: old.shipStock } : null;
    if (keep && old.status === 'approved' && !refresh) return keep;
    const p = (await readPlaces(tx)).find((x) => x.name === name);
    if (p) return { shipTo: name, shipAddress: placeLine(p), shipStock: p.stock };
    if (keep) return keep;
    throw bad(`ไม่พบสถานที่จัดส่ง "${name}" อาจถูกลบหรือเปลี่ยนชื่อ เลือกใหม่อีกครั้ง`);
  }

  /** เพิ่ม/แก้สถานที่ { id?, ver?, was?, name, address, contact, stock, by } — was = ชื่อเดิม ใช้แทน id ตอนที่ฐานยังไม่มีตาราง */
  async function savePoPlace(body) {
    const v = { name: cut(body?.name, 60), address: cut(body?.address, 300), contact: cut(body?.contact, 100), stock: str(body?.stock) };
    if (!v.name) throw bad('ใส่ชื่อที่ใช้เรียก');
    if (!v.address) throw bad('ใส่ที่อยู่ที่จะพิมพ์ในใบ');
    if (!Object.prototype.hasOwnProperty.call(PLACE_STOCK, v.stock)) throw bad('เลือกว่าของที่รับที่นี่เข้าสต๊อกไหน');
    const by = who(body);
    await ensure();
    return write(async (tx) => {
      const all = await readPlaces(tx);
      const editing = Boolean(body.id || body.was);
      const old = editing ? all.find((p) => (body.id ? p.id === Number(body.id) : p.name === str(body.was))) : null;
      if (editing && !old) throw bad('ไม่พบสถานที่นี้ อาจถูกลบไปแล้ว');
      if (old && old.ver !== Number(body.ver)) throw bad(`${old.name} มีคนแก้ไปแล้วระหว่างที่เปิดหน้านี้อยู่ โหลดใหม่แล้วลองอีกครั้ง`);
      if (all.some((p) => p !== old && p.name.toLowerCase() === v.name.toLowerCase())) throw bad(`มีสถานที่ชื่อ ${v.name} อยู่แล้ว`);
      if (old) {
        await q('UPDATE dbo.po_place SET name = @name, address = @address, contact = @contact, stock = @stock, ver = ver + 1 WHERE place_id = @id',
          { ...v, contact: v.contact || null, id: old.id }, tx);
        const diff = [['ชื่อ', old.name, v.name], ['ที่อยู่', old.address, v.address], ['ผู้รับ', old.contact, v.contact], ['เข้าสต๊อก', PLACE_STOCK[old.stock], PLACE_STOCK[v.stock]]]
          .filter(([, a, b]) => a !== b).map(([t, a, b]) => `${t} ${a || 'ว่าง'} → ${b || 'ว่าง'}`);
        if (diff.length) await log(tx, 'place', old.id, by, 'แก้ไขสถานที่', diff.join(' / '));
        return { id: old.id, name: v.name };
      }
      const [r] = await q(`INSERT INTO dbo.po_place (name, address, contact, stock, is_default) OUTPUT INSERTED.place_id
        VALUES (@name, @address, @contact, @stock, @def)`, { ...v, contact: v.contact || null, def: !all.length }, tx);
      await log(tx, 'place', r.place_id, by, 'เพิ่มสถานที่', `${v.name} ${placeLine(v)}`);
      return { id: r.place_id, name: v.name };
    });
  }

  /** { id, step: 'default' | 'remove' | 'restore', by } */
  async function stepPoPlace(body) {
    const id = Number(body?.id) || 0; const step = str(body?.step);
    if (!['default', 'remove', 'restore'].includes(step)) throw bad('ไม่รู้จักคำสั่งนี้');
    const by = who(body);
    await ensure();
    return write(async (tx) => {
      const [row] = await q('SELECT * FROM dbo.po_place WHERE place_id = @id', { id }, tx);
      if (!row || (step !== 'restore' && !row.active)) throw bad('ไม่พบสถานที่นี้ อาจถูกลบไปแล้ว');
      const p = placeOut(row);
      if (step === 'default') {
        await q('UPDATE dbo.po_place SET is_default = CASE WHEN place_id = @id THEN 1 ELSE 0 END', { id }, tx);
      } else if (step === 'remove') {
        if (p.isDefault) throw bad(`${p.name} เป็นค่าเริ่มต้นอยู่ ตั้งที่อื่นเป็นค่าเริ่มต้นก่อนแล้วค่อยลบ`);
        await q('UPDATE dbo.po_place SET active = 0, ver = ver + 1 WHERE place_id = @id', { id }, tx);
      } else {
        if (row.active) return { id, name: p.name };
        if ((await readPlaces(tx)).some((x) => x.name.toLowerCase() === p.name.toLowerCase())) throw bad(`มีสถานที่ชื่อ ${p.name} อยู่แล้ว`);
        await q('UPDATE dbo.po_place SET active = 1, ver = ver + 1 WHERE place_id = @id', { id }, tx);
      }
      await log(tx, 'place', id, by, { default: 'ตั้งเป็นค่าเริ่มต้น', remove: 'ลบสถานที่', restore: 'เอากลับมาใช้' }[step], p.name);
      return { id, name: p.name };
    });
  }

  return { readPlaces, seed, shipOf, actions: { savePoPlace, stepPoPlace } };
}
