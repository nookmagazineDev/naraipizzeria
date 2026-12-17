import React, { useEffect, useState } from 'react';
import { Ban, X, Loader2, UserCheck, AlertCircle } from 'lucide-react';

/*
 * ยกเลิกบิล HumLai จากออฟฟิศ — ใช้ในหน้า ACC › ตรวจรายการโอนเงิน (BankRecon)
 * ต้องเลือก/พิมพ์สาเหตุ และพิมพ์ชื่อตัวเอง (ชื่อที่แสดงของบัญชีที่ล็อกอิน) เพื่อลงชื่อ
 * ยิง /api/humlai-void → ยกเลิกจริงที่ POS (เหมือนกดที่หน้าขาย) + เก็บประวัติฝั่งออฟฟิศ
 */

const money = (n) => Number(n || 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const VOID_REASONS = ['ลูกค้าไม่ได้โอนจริง / สลิปปลอม', 'สลิปเก่า / ใช้สลิปซ้ำ', 'กดวิธีชำระผิด (ไม่ได้รับเงิน)', 'บิลซ้ำ / คีย์ซ้ำ', 'ลูกค้ายกเลิกออเดอร์'];

export default function VoidBillDialog({ bill, me, branchCode = '', onClose, onDone }) {
  const [preset, setPreset] = useState('');
  const [note, setNote] = useState('');
  const [sign, setSign] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const myName = String(me?.displayName || me?.username || '').trim();
  const reason = [preset, note.trim()].filter(Boolean).join(' — ');
  const signed = !!sign.trim() && sign.trim() === myName;
  const ok = reason.length >= 3 && signed && !busy;

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !busy) onClose?.(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const submit = async () => {
    if (!ok) return;
    setBusy(true); setErr('');
    try {
      const r = await fetch('/api/humlai-void', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderNumber: bill.orderNumber, reason, signName: sign.trim(), amount: bill.amount, branchCode, source: 'transferCheck' }),
      });
      const j = await r.json().catch(() => ({ status: 'error', message: `เซิร์ฟเวอร์ตอบกลับไม่ใช่ JSON (HTTP ${r.status})` }));
      if (j.status !== 'success') throw new Error(j.message || 'ยกเลิกบิลไม่สำเร็จ');
      onDone?.(j.data);
    } catch (e) { setErr(e.message); setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-[70] bg-slate-900/40 flex items-center justify-center p-4"
      onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose?.(); }}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg">
        <div className="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3">
          <div>
            <h3 className="font-bold text-rose-700 flex items-center gap-2"><Ban size={18} /> ยกเลิกบิล {bill.orderNumber}</h3>
            <p className="text-xs text-slate-500 mt-1">
              {bill.tableNo ? `โต๊ะ ${bill.tableNo} · ` : ''}{bill.time ? `${bill.time} · ` : ''}ยอด <b className="text-slate-700">{money(bill.amount)}</b> บาท{bill.method ? ` · ${bill.method}` : ''}
            </p>
          </div>
          <button onClick={onClose} disabled={busy} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500"><X size={18} /></button>
        </div>

        <div className="px-5 py-4 space-y-4">
          <div>
            <div className="text-xs font-semibold text-slate-600 mb-1.5">สาเหตุที่ยกเลิก <span className="text-rose-500">*</span></div>
            <div className="flex flex-wrap gap-1.5">
              {VOID_REASONS.map((r) => (
                <button key={r} type="button" onClick={() => setPreset(preset === r ? '' : r)}
                  className={`text-xs px-2.5 py-1 rounded-full border ${preset === r ? 'bg-rose-600 text-white border-rose-600' : 'bg-white text-slate-600 border-slate-200 hover:border-rose-300'}`}>{r}</button>
              ))}
            </div>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={220}
              placeholder="รายละเอียดเพิ่มเติม เช่น ตรวจกับธนาคารแล้วไม่มีเงินเข้า / โทรถามลูกค้าแล้ว"
              className="mt-2 w-full text-sm border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-rose-200" />
          </div>

          <div>
            <div className="text-xs font-semibold text-slate-600 mb-1.5">ลงชื่อผู้ยกเลิก <span className="text-rose-500">*</span></div>
            <div className="text-[11px] text-slate-500 mb-1.5 flex items-center gap-1">
              <UserCheck size={12} /> เข้าสู่ระบบเป็น <b className="text-slate-700">{myName || '—'}</b>{me?.username && me.username !== myName ? ` (${me.username})` : ''} — พิมพ์ชื่อนี้เพื่อยืนยัน
            </div>
            <input value={sign} onChange={(e) => setSign(e.target.value)} placeholder={myName}
              className={`w-full text-sm border rounded-lg px-3 py-2 focus:outline-none focus:ring-2 ${sign && !signed ? 'border-rose-300 focus:ring-rose-200' : 'border-slate-200 focus:ring-emerald-200'}`} />
            {sign && !signed && <div className="text-[11px] text-rose-600 mt-1">ชื่อไม่ตรงกับบัญชีที่ล็อกอินอยู่</div>}
          </div>

          <div className="text-[11px] rounded-lg bg-amber-50 border border-amber-200 text-amber-800 px-3 py-2 leading-relaxed">
            ยกเลิกแล้ว: บิลเป็น <b>ยกเลิก</b> ใน POS หำไหล (เหมือนกดยกเลิกบิลที่หน้าขาย — หักแต้มสมาชิกคืน คืนคูปอง) ·
            ยอดหายจากรายงานออฟฟิศทุกหน้า · เก็บประวัติ ใคร/เมื่อไหร่/เพราะอะไร ทั้งใน POS และออฟฟิศ ·
            ไม่คืนเงินลูกค้าให้เอง · บิลที่ออกใบกำกับภาษีแล้วต้องยกเลิกใบกำกับก่อน · <b>ย้อนกลับไม่ได้</b>
          </div>

          {err && (
            <div className="text-xs rounded-lg bg-rose-50 border border-rose-200 text-rose-700 px-3 py-2 flex items-start gap-2 whitespace-pre-line">
              <AlertCircle size={14} className="mt-0.5 shrink-0" />{err}
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-slate-100 flex justify-end gap-2">
          <button onClick={onClose} disabled={busy} className="text-sm px-4 py-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50">ไม่ยกเลิก</button>
          <button disabled={!ok} onClick={submit}
            className="text-sm px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:bg-slate-200 disabled:text-slate-400 text-white font-semibold inline-flex items-center gap-1.5">
            {busy ? <Loader2 size={15} className="animate-spin" /> : <Ban size={15} />} ยืนยันยกเลิกบิล
          </button>
        </div>
      </div>
    </div>
  );
}
