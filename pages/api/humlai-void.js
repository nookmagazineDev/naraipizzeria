// ยกเลิกบิล HumLai จากเว็บออฟฟิศ — ACC › ตรวจรายการโอนเงิน › ปุ่ม "ยกเลิกบิล"
//
//   POST /api/humlai-void { orderNumber, reason, signName, amount?, branchCode?, source? }
//
// 1) ต้องล็อกอินและมีสิทธิ์ voidHumlaiBill (หน้าจัดการผู้ใช้ › ACC › ยกเลิกบิล HumLai) — admin ได้เสมอ
// 2) signName ต้องตรงกับชื่อที่แสดงของคนที่ล็อกอินอยู่ (ลงชื่อยืนยัน ลงชื่อแทนคนอื่นไม่ได้)
// 3) ยกเลิกจริงที่ POS: HumLai API action officeVoidBill (ตรวจด้วยกุญแจ) — ทำเหมือนกดยกเลิกที่หน้าขาย
//    เปลี่ยนบิลเป็นยกเลิก · BillVoids (เหตุผล/ผู้ยกเลิก) · หักแต้มคืน CRM · คืนสิทธิ์เมนูสมาชิก
//    รายงานยอดขายของออฟฟิศตัดบิลนี้เอง (อ่าน BillVoids ของ POS ตรง ๆ อยู่แล้ว ดู lib/humlaiSql.mjs)
// 4) เก็บประวัติฝั่งออฟฟิศ: InventoryNarai.dbo.humlai_bill_void_log (action logHumlaiBillVoid ของ lib/qcrdSql.mjs)
//    บันทึกไม่ได้ไม่ทำให้การยกเลิกล้ม (บิลยกเลิกที่ POS ไปแล้ว) แค่แจ้งเตือนกลับไป
//
// env (เครื่องที่รัน NaraiOfficeWeb):
//   HUMLAI_OFFICE_KEY  ค่าเดียวกับ OFFICE_VOID_KEY ใน .env ของเครื่อง API หำไหล — ไม่ตั้ง = ปิด
//   HUMLAI_API_URL     ค่าเริ่มต้น http://127.0.0.1:8080/api/pos (API หำไหลบนเครื่องเดียวกัน)
export const config = { maxDuration: 60 };

import { sessionFromRequest } from '../../lib/authToken';
import { hasPerm } from '../../lib/permissions';
import { saveQcrdSql } from '../../lib/qcrdSource';

const str = (v) => (v === null || v === undefined ? '' : String(v).trim());
const API_URL = () => str(process.env.HUMLAI_API_URL) || 'http://127.0.0.1:8080/api/pos';
const signNameOf = (me) => str(me?.displayName) || str(me?.username);

async function callHumlai(body) {
  const url = API_URL();
  let r;
  try {
    r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(45000),
    });
  } catch (err) {
    throw new Error(`ต่อ API หำไหล (${url}) ไม่ได้: ${err?.name === 'TimeoutError' ? 'หมดเวลารอ' : err.message} — ตรวจว่า API หำไหลเปิดอยู่ หรือตั้ง HUMLAI_API_URL`);
  }
  const j = await r.json().catch(() => null);
  if (!j) throw new Error(`API หำไหลตอบกลับไม่ใช่ JSON (HTTP ${r.status})`);
  if (/Unknown action/i.test(String(j.error || ''))) {
    throw new Error('API หำไหลยังเป็นรุ่นเก่า (ไม่รู้จัก officeVoidBill) — ที่เครื่อง API หำไหลรัน update-api.bat');
  }
  return j;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ status: 'error', message: 'POST เท่านั้น' });

  const me = await sessionFromRequest(req);
  if (!me) return res.status(401).json({ status: 'error', message: 'ยังไม่ได้เข้าสู่ระบบ' });
  if (!hasPerm(me, 'voidHumlaiBill')) {
    return res.status(403).json({ status: 'error', message: 'บัญชีนี้ไม่มีสิทธิ์ยกเลิกบิล HumLai (ผู้ดูแลระบบเปิดให้ได้ที่ จัดการผู้ใช้และสิทธิ์ › ACC)' });
  }

  const body = typeof req.body === 'string'
    ? (() => { try { return JSON.parse(req.body || '{}'); } catch { return {}; } })()
    : (req.body || {});
  const orderNumber = str(body.orderNumber);
  const reason = str(body.reason).slice(0, 300);
  const signName = str(body.signName);
  const myName = signNameOf(me);
  if (!orderNumber) return res.status(400).json({ status: 'error', message: 'ไม่ได้ระบุเลขบิล' });
  if (reason.length < 3) return res.status(400).json({ status: 'error', message: 'กรุณาระบุสาเหตุที่ยกเลิก' });
  if (!signName || signName !== myName) {
    return res.status(400).json({ status: 'error', message: `ลงชื่อไม่ตรงกับบัญชีที่ล็อกอินอยู่ (ต้องพิมพ์ "${myName}")` });
  }

  const key = str(process.env.HUMLAI_OFFICE_KEY);
  if (!key) {
    return res.status(200).json({ status: 'error', message: 'ยังไม่ได้ตั้ง HUMLAI_OFFICE_KEY ที่เครื่องเว็บออฟฟิศ (ต้องตรงกับ OFFICE_VOID_KEY ของ API หำไหล) — ปุ่มยกเลิกบิลยังใช้ไม่ได้' });
  }

  try {
    const r = await callHumlai({
      action: 'officeVoidBill', officeKey: key,
      orderNumber, reason, voidedBy: myName, voidedByUid: str(me.username),
    });
    if (!r.success) return res.status(200).json({ status: 'error', message: r.error || 'POS ไม่ยอมยกเลิกบิลนี้' });

    let logWarning = '';
    try {
      await saveQcrdSql({
        action: 'logHumlaiBillVoid', orderNumber, reason, signedName: myName, username: str(me.username),
        amount: body.amount, branchCode: str(body.branchCode), crmStatus: str(r.crmStatus), source: str(body.source) || 'transferCheck',
      });
    } catch (err) {
      console.error('humlai-void: เก็บประวัติฝั่งออฟฟิศไม่ได้:', err.message);
      logWarning = `ยกเลิกที่ POS แล้ว แต่เก็บประวัติฝั่งออฟฟิศไม่ได้: ${err.message}`;
    }
    console.log(`humlai-void: ${orderNumber} ยกเลิกโดย ${myName} (${me.username}) — ${reason}`);
    return res.status(200).json({
      status: 'success',
      data: {
        orderNumber, reason, by: myName, at: new Date().toISOString(),
        crmStatus: r.crmStatus || '', crmLabel: r.crmLabel || '', crmError: r.crmError || '',
        logWarning,
      },
    });
  } catch (err) {
    console.error('humlai-void error:', err.message);
    return res.status(200).json({ status: 'error', message: err.message });
  }
}
