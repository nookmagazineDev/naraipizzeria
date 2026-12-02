// รวมยอดขายของสาขาที่ใช้ HumLaiPOS (เช่น UHC) เข้ากับยอดของ NaraiPos ใน /api/sales และ /api/detail
//
// host-server ส่ง /humlai/cpaidbetweendate · /humlai/ctranbetweendate ที่หน้าตาเหมือน Cpaid/Ctrans
// (outletID = hr_branch.outlet_id ของสาขานั้น) ทุกหน้าที่ใช้สองเส้นนี้จึงเห็นยอด UHC และแยกสาขาได้เอง
//
// หลักการ: ยอด HumLai เป็นของเสริม — ดึงไม่ได้ (host-server ยังเป็นรุ่นเก่า, ฐานล่ม, ช้า)
// ต้องไม่ทำให้ยอดของ NaraiPos ทั้งหน้าพังไปด้วย จึงคืนแถวว่าง + สถานะไว้ในช่อง `humlai` ของคำตอบ
// ปิดได้ด้วย HUMLAI_SALES=0 · ดู docs/humlai-sales.md

const TIMEOUT_MS = 20000;

const enabled = () => String(process.env.HUMLAI_SALES ?? '1') !== '0';

/**
 * เริ่มดึงยอด HumLai คู่ขนานกับคำขอหลัก — คืน promise ที่ไม่ reject เสมอ
 * @param {string} base   STORE_API_BASE
 * @param {'cpaid'|'ctran'} kind
 * @param {{start:string,end:string,outlet?:string}} q
 * @returns {Promise<{rows: any[], status: {ok:boolean, count:number, error?:string, skipped?:boolean}}>}
 */
export function fetchHumlai(base, kind, { start, end, outlet }) {
  if (!enabled()) return Promise.resolve({ rows: [], status: { ok: true, count: 0, skipped: true } });
  let url = `${base}/humlai/${kind}betweendate?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`;
  if (outlet) url += `&outlet=${encodeURIComponent(outlet)}`;
  return fetch(url, {
    cache: 'no-store',
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { 'ngrok-skip-browser-warning': 'true' },
  })
    .then(async (r) => {
      if (r.status === 404) {
        return { rows: [], status: { ok: false, count: 0, error: 'host-server ยังไม่มีเส้น /humlai (ยังไม่ได้อัปเดต)' } };
      }
      const body = await r.json().catch(() => null);
      if (!r.ok) {
        return { rows: [], status: { ok: false, count: 0, error: body?.error || `HTTP ${r.status}` } };
      }
      const rows = Array.isArray(body?.data) ? body.data : [];
      return { rows, status: { ok: true, count: rows.length } };
    })
    .catch((err) => ({ rows: [], status: { ok: false, count: 0, error: err?.name === 'TimeoutError' ? 'หมดเวลารอ' : String(err?.message || err) } }));
}

/** ต่อแถว HumLai ท้ายคำตอบของ NaraiPos ({ data: [...] }) พร้อมแนบสถานะไว้ดูตอนตรวจ */
export function mergeHumlai(payload, extra) {
  if (extra.status && !extra.status.ok && !extra.status.skipped) {
    console.warn('HumLai sales skipped:', extra.status.error);
  }
  const base = payload && typeof payload === 'object' ? payload : {};
  const data = Array.isArray(base.data) ? base.data : [];
  return { ...base, data: extra.rows.length ? data.concat(extra.rows) : data, humlai: extra.status };
}
