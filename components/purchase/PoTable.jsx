import React from 'react';
import { dateLabel } from '../../lib/thaiDate';
import { hasAdjusted, hasAsk, receivedPct } from '../../lib/purchaseCalc.mjs';
import { DueText, LinkBtn, StatusPill, money } from './ui';

/* ตารางใบสั่งซื้อ — ใช้ทั้งหน้ารายการใบและหน้าประวัติของบริษัท */
export default function PoTable({ orders, hideVendor = false, onOpen, empty }) {
  if (!orders.length) return <p className="p-10 text-center text-sm text-slate-400">{empty}</p>;
  return (
    <table className="text-sm">
      <thead className="text-xs text-slate-500 bg-slate-50"><tr>
        <th className="px-4 py-3 text-left font-medium">เลขที่</th>
        {!hideVendor && <th className="px-4 py-3 text-left font-medium hidden md:table-cell">บริษัท</th>}
        <th className="px-4 py-3 text-left font-medium hidden lg:table-cell">ส่งที่</th>
        <th className="px-4 py-3 text-left font-medium hidden sm:table-cell">กำหนดส่ง</th>
        <th className="px-4 py-3 text-right font-medium">ยอดรวม (บาท)</th><th className="px-4 py-3 text-left font-medium">สถานะ</th>
      </tr></thead>
      <tbody className="divide-y divide-slate-50">
        {orders.map((p) => (
          <tr key={p.id} className="hover:bg-amber-50/50 cursor-pointer" onClick={() => onOpen(p.id)}>
            <td className="px-4 py-3 align-top"><LinkBtn className="font-semibold whitespace-nowrap">{p.no}{p.rev ? ` R${p.rev}` : ''}</LinkBtn>
              <div className="text-xs text-slate-400">{dateLabel(p.date)}</div>{!hideVendor && <div className="text-xs text-slate-600 md:hidden">{p.vendor.name}</div>}</td>
            {!hideVendor && <td className="px-4 py-3 align-top hidden md:table-cell">{p.vendor.name}<div className="text-xs text-slate-400">{p.lines.length} รายการ</div></td>}
            <td className="px-4 py-3 align-top hidden lg:table-cell">{p.shipTo}</td>
            <td className="px-4 py-3 align-top whitespace-nowrap hidden sm:table-cell"><DueText po={p} /></td>
            <td className="px-4 py-3 align-top text-right tabular-nums"><b>{money(p.total)}</b></td>
            <td className="px-4 py-3 align-top"><StatusPill po={p} />{p.status === 'partial' && <div className="text-xs text-slate-500 mt-1">รับแล้ว {receivedPct(p)}%</div>}
              {hasAsk(p) ? <div className="text-xs text-rose-600 mt-1">สโตร์ขอเพิ่มยอด</div> : hasAdjusted(p) && <div className="text-xs text-cyan-700 mt-1">สโตร์แก้ยอด</div>}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
