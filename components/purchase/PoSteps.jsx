import React from 'react';
import { leftQty } from '../../lib/purchaseCalc.mjs';
import { dateLabel } from '../../lib/thaiDate';

/* แถบสถานะของใบ: เปิด PO → รอจัดส่ง → รับสินค้า → ครบ / ยังไม่ครบ — เลื่อนเองตามใบรับของ ไม่มีใครต้องกด */
const DOT = { done: 'bg-emerald-600', now: 'bg-white border-4 border-cyan-600', warn: 'bg-amber-500', off: 'bg-slate-200' };
const TEXT = { done: 'text-slate-700', now: 'text-cyan-700 font-semibold', warn: 'text-amber-700 font-semibold', off: 'text-slate-400' };
/** วันที่แบบไม่มีปี — ช่องแคบบนมือถือ */
const day = (v) => dateLabel(v).replace(/ \d+$/, '');

export default function PoSteps({ po }) {
  const s = po.status;
  if (s === 'draft' || s === 'cancelled') return null;
  const left = po.lines.filter((l) => leftQty(l) > 0).length;
  const last = s === 'partial' ? ['warn', 'ยังไม่ครบ', `ค้าง ${left} รายการ`]
    : po.closed ? ['off', 'ปิดใบ', left ? `ขาด ${left} รายการ` : ''] : [s === 'done' ? 'done' : 'off', 'ครบ', ''];
  const got = s !== 'approved' && Boolean(po.receivedAt);
  const steps = [
    ['done', 'เปิด PO', day(po.date)],
    [s === 'approved' ? 'now' : 'done', 'รอจัดส่ง', `ส่ง ${day(po.due)}`],
    [got ? 'done' : 'off', 'รับสินค้า', got ? day(po.receivedAt) : ''],
    last,
  ];
  return (
    <ol className="grid grid-cols-4" aria-label="สถานะของใบ">
      {steps.map(([state, label, sub], i) => (
        <li key={label} aria-current={state === 'now' || state === 'warn' ? 'step' : undefined} className={`relative pt-6 px-0.5 text-center text-xs leading-snug ${TEXT[state]}`}>
          {i > 0 && <span aria-hidden="true" className={`absolute top-[6px] right-1/2 w-full h-1 ${state === 'off' ? DOT.off : DOT.done}`} />}
          <span aria-hidden="true" className={`absolute top-0 left-1/2 -translate-x-1/2 z-[1] w-4 h-4 rounded-full ${DOT[state]}`} />
          {label}{sub && <span className="block font-normal text-slate-500">{sub}</span>}
        </li>
      ))}
    </ol>
  );
}
