import React from 'react';
import { dateLabel } from '../../lib/thaiDate';
import { hasAdjusted, isLate } from '../../lib/purchaseCalc.mjs';
import PoSteps from './PoSteps';
import { LinkBtn, StatusPill, money, todayIso } from './ui';

/* รายการใบสั่งซื้อพร้อมแถบสถานะ — ใช้ทั้งหน้ารายการใบและหน้าประวัติของบริษัท */
export default function PoTable({ orders, hideVendor = false, onOpen, empty }) {
  if (!orders.length) return <p className="p-10 text-center text-sm text-slate-400">{empty}</p>;
  return (
    <div className="divide-y divide-slate-100">
      {orders.map((p) => (
        <div key={p.id} onClick={() => onOpen(p.id)}
          className="p-4 grid grid-cols-[minmax(0,1fr)_auto] lg:grid-cols-[minmax(0,1fr)_minmax(0,460px)_150px] gap-x-5 gap-y-3 items-center text-sm cursor-pointer hover:bg-amber-50/50">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2"><LinkBtn className="font-semibold">{p.no}{p.rev ? ` R${p.rev}` : ''}</LinkBtn><StatusPill po={p} /></div>
            {!hideVendor && <div className="text-slate-700 break-words">{p.vendor.name}</div>}
            <div className="text-xs text-slate-400">{dateLabel(p.date)} · {p.lines.length} รายการ · ส่งที่ {p.shipTo}</div>
            {isLate(p, todayIso()) && <div className="text-xs font-medium text-rose-600">เลยกำหนดส่ง</div>}
            {hasAdjusted(p) && <div className="text-xs text-cyan-700">สโตร์แก้ยอด</div>}
          </div>
          <div className="order-last lg:order-none col-span-2 lg:col-span-1"><PoSteps po={p} /></div>
          <div className="text-right self-start lg:self-center"><b className="tabular-nums">{money(p.total)}</b><div className="text-xs text-slate-400">บาท</div></div>
        </div>
      ))}
    </div>
  );
}
