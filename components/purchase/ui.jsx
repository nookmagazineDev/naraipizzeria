import React, { useEffect } from 'react';
import { X, Loader2 } from 'lucide-react';
import { nudgeModal } from '../../lib/modalNudge';
import { dateLabel } from '../../lib/thaiDate';
import { PO_STATUS, isLate, toNum } from '../../lib/purchaseCalc.mjs';

/* ชิ้นส่วนหน้าจอที่ใช้ร่วมกันในเมนูใบสั่งซื้อ (components/purchase/*) */

export const money = (n) => toNum(n).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** ราคาต่อหน่วย — มีเศษเกิน 2 ตำแหน่งได้ (ของที่ซื้อเป็นกรัม/ชิ้น) */
export const priceText = (n) => toNum(n).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
export const qtyText = (n) => toNum(n).toLocaleString('th-TH', { maximumFractionDigits: 3 });

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const todayIso = () => iso(new Date());
export const addDays = (day, n) => { const [y, m, d] = day.split('-').map(Number); return iso(new Date(y, m - 1, d + n)); };
/** วันแรกของเดือน ย้อนไป n เดือน */
export const monthStart = (back = 0) => { const d = new Date(); return iso(new Date(d.getFullYear(), d.getMonth() - back, 1)); };

/** เรียก /api/purchase — ไม่สำเร็จ = โยนข้อความที่ผู้ใช้อ่านแล้วแก้เองได้ */
async function call(url, init) {
  const r = await fetch(url, init);
  const res = await r.json().catch(() => null);
  if (!res) throw new Error(`เซิร์ฟเวอร์ตอบไม่ถูกต้อง (HTTP ${r.status})`);
  if (res.status !== 'success') throw new Error([res.message, res.hint].filter(Boolean).join(' — '));
  return res.data;
}
export const getPurchase = (query) => call(`/api/purchase?${new URLSearchParams(query)}`);
export const postPurchase = (action, body) => call('/api/purchase', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, action }),
});

export const inputCls = 'w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm text-slate-800 focus:ring-2 focus:ring-amber-400 focus:border-amber-400 outline-none disabled:bg-slate-50';

const BTN = {
  primary: 'bg-amber-500 text-white hover:bg-amber-600',
  plain: 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50',
  danger: 'bg-white text-rose-600 border border-rose-200 hover:bg-rose-50',
};
export function Btn({ kind = 'plain', busy = false, icon: Icon, className = '', children, ...rest }) {
  return (
    <button type="button" {...rest} disabled={busy || rest.disabled}
      className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition-colors disabled:opacity-50 ${BTN[kind]} ${className}`}>
      {busy ? <Loader2 size={15} className="animate-spin" /> : Icon ? <Icon size={15} /> : null}{children}
    </button>
  );
}

export function LinkBtn({ className = '', ...rest }) {
  return <button type="button" {...rest} className={`text-cyan-700 hover:underline text-left ${className}`} />;
}

export function Field({ label, wide = false, children }) {
  return (
    <label className={`block text-xs font-medium text-slate-500 space-y-1 ${wide ? 'sm:col-span-2' : ''}`}>
      <span>{label}</span>{children}
    </label>
  );
}

export function Card({ className = '', children }) {
  return <div className={`bg-white border border-slate-100 rounded-2xl shadow-sm ${className}`}>{children}</div>;
}

export function ErrorBox({ children }) {
  return children ? <p role="alert" className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-lg text-sm break-words">{children}</p> : null;
}

export function Loading({ text = 'กำลังโหลด' }) {
  return <div className="p-10 text-center text-slate-400 text-sm"><Loader2 size={20} className="animate-spin mx-auto mb-2" />{text}</div>;
}

const PILL = {
  draft: 'bg-slate-100 text-slate-600', wait: 'bg-amber-100 text-amber-800', approved: 'bg-cyan-100 text-cyan-800',
  partial: 'bg-indigo-100 text-indigo-800', done: 'bg-emerald-100 text-emerald-800', cancelled: 'bg-rose-50 text-rose-600',
};
export function StatusPill({ po }) {
  return (
    <span className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-semibold whitespace-nowrap ${PILL[po.status] || PILL.draft}`}>
      {po.closed ? 'ปิดใบแล้ว' : PO_STATUS[po.status] || po.status}
    </span>
  );
}

export function DueText({ po }) {
  const late = isLate(po, todayIso());
  return <span className={late ? 'text-rose-600 font-medium' : ''}>{dateLabel(po.due)}{late && <span className="block text-xs">เลยกำหนดส่ง</span>}</span>;
}

/** ปุ่มสลับหน้าย่อย — items = [[key, label]] */
export function Tabs({ items, value, onChange }) {
  return (
    <div className="flex flex-wrap gap-1 p-1 bg-slate-100 rounded-xl w-fit max-w-full">
      {items.map(([k, label]) => (
        <button key={k} type="button" onClick={() => onChange(k)} aria-pressed={value === k}
          className={`px-3.5 py-1.5 rounded-lg text-sm font-medium transition-colors ${value === k ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>
          {label}
        </button>
      ))}
    </div>
  );
}

/** ประวัติการทำรายการ — ใหม่สุดอยู่บน (เรียงมาจากฐานแล้ว) */
export function Timeline({ log }) {
  if (!log?.length) return <p className="text-sm text-slate-400">ยังไม่มีประวัติ</p>;
  return (
    <ul className="space-y-3 border-l-2 border-slate-100 pl-4">
      {log.map((e, i) => (
        <li key={i} className="text-sm">
          <div className="font-semibold text-slate-700">{e.act}</div>
          {e.text && <div className="text-slate-600 break-words">{e.text}</div>}
          <div className="text-xs text-slate-400">{dateLabel(e.at)} {e.at.slice(11, 16)}{e.by ? ` · ${e.by}` : ''}</div>
        </li>
      ))}
    </ul>
  );
}

export function Modal({ title, onClose, footer, wide = false, children }) {
  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div className="fixed inset-0 !m-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/50" onClick={nudgeModal}>
      <div role="dialog" aria-modal="true" aria-label={title}
        className={`bg-white rounded-2xl shadow-xl w-full ${wide ? 'max-w-3xl' : 'max-w-xl'} max-h-[92vh] flex flex-col`}>
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-100">
          <h2 className="font-bold text-slate-800 break-words min-w-0">{title}</h2>
          <button type="button" onClick={onClose} aria-label="ปิด" className="text-slate-400 hover:text-slate-700"><X size={20} /></button>
        </div>
        <div className="p-5 overflow-y-auto space-y-4">{children}</div>
        {footer && <div className="flex flex-wrap items-center justify-end gap-2 px-5 py-3 border-t border-slate-100">{footer}</div>}
      </div>
    </div>
  );
}
