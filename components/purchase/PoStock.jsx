import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Search } from 'lucide-react';
import { dateLabel } from '../../lib/thaiDate';
import { Card, ErrorBox, LinkBtn, Loading, Modal, addDays, getPurchase, inputCls, qtyText, todayIso } from './ui';

/* สต๊อกคลังกลาง — ดูอย่างเดียว นับสต๊อกทำที่เว็บสโตร์ (สูตรคงเหลืออยู่ที่ lib/warehouseSql.mjs) */
export default function PoStock() {
  const [data, setData] = useState(null);     // { items, lastOut }
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(null);
  useEffect(() => { getPurchase({ view: 'stock' }).then(setData).catch((err) => setError(err.message)); }, []);
  const list = useMemo(() => {
    const w = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return (data?.items || []).filter((i) => { const t = `${i.code} ${i.name}`.toLowerCase(); return w.every((x) => t.includes(x)); });
  }, [data, search]);
  if (!data) return error ? <ErrorBox>{error}</ErrorBox> : <Loading />;
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-500">คงเหลือ = ยอดนับล่าสุด + รับเข้าจากใบรับที่ยืนยันแล้ว − ของที่จัดส่งให้สาขา นับสต๊อกทำที่เว็บสโตร์ › สต๊อกคลังกลาง</p>
      {data.items.length > 0 && data.lastOut < addDays(todayIso(), -7) && (
        <p className="p-3 bg-amber-50 border border-amber-200 text-amber-800 rounded-lg text-sm flex gap-2"><AlertTriangle size={16} className="shrink-0 mt-0.5" />
          {data.lastOut ? `ข้อมูลจัดส่งล่าสุดในฐานคือ ${dateLabel(data.lastOut)}` : 'ยังไม่มีข้อมูลจัดส่งในฐาน'} ยอดจ่ายออกอาจไม่ครบ คงเหลือจึงอาจสูงกว่าจริง</p>
      )}
      <div className="relative max-w-xl"><Search size={16} className="absolute left-3 top-3 text-slate-400" />
        <input type="search" className={`${inputCls} pl-9`} placeholder="ค้นหารหัสหรือชื่อ" aria-label="ค้นหาสต๊อก" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
      <Card className="overflow-x-auto">
        <table className="text-sm">
          <thead className="text-xs text-slate-500 bg-slate-50"><tr><th className="px-4 py-3 text-left font-medium">สินค้า</th><th className="px-4 py-3 text-right font-medium hidden sm:table-cell">นับล่าสุด</th>
            <th className="px-4 py-3 text-right font-medium hidden sm:table-cell">รับเข้า</th><th className="px-4 py-3 text-right font-medium hidden sm:table-cell">จ่ายออก</th><th className="px-4 py-3 text-right font-medium">คงเหลือ</th></tr></thead>
          <tbody className="divide-y divide-slate-50">
            {list.map((i) => (
              <tr key={i.key} className="hover:bg-amber-50/50 cursor-pointer" onClick={() => setOpen(i)}>
                <td className="px-4 py-3 align-top"><LinkBtn>{i.name}</LinkBtn><div className="text-xs text-slate-400">{i.code}</div></td>
                <td className="px-4 py-3 align-top text-right tabular-nums hidden sm:table-cell">{i.count === null ? <span className="text-amber-700">ยังไม่เคยนับ</span> : <>{qtyText(i.count)}<div className="text-xs text-slate-400">{dateLabel(i.countDate)}</div></>}</td>
                <td className="px-4 py-3 align-top text-right tabular-nums hidden sm:table-cell">{i.in ? `+${qtyText(i.in)}` : '-'}</td>
                <td className="px-4 py-3 align-top text-right tabular-nums hidden sm:table-cell">{i.out ? `−${qtyText(i.out)}` : '-'}</td>
                <td className={`px-4 py-3 align-top text-right tabular-nums whitespace-nowrap ${i.balance < 0 ? 'text-rose-600' : ''}`}><b>{qtyText(i.balance)}</b> {i.unit}{i.count === null && <div className="text-xs text-amber-700 sm:hidden">ยังไม่เคยนับ</div>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!list.length && <p className="p-10 text-center text-sm text-slate-400">{data.items.length ? 'ไม่พบสินค้าตามคำค้นนี้' : 'ยังไม่มีของในคลังกลาง จะขึ้นเมื่อมีใบรับที่ยืนยันแล้วเข้าคลังกลาง หรือสโตร์นับสต๊อก'}</p>}
      </Card>
      {open && <StockCard item={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function StockCard({ item, onClose }) {
  const [data, setData] = useState(null);     // { moves, counts }
  const [error, setError] = useState('');
  useEffect(() => { getPurchase({ view: 'stockItem', code: item.code }).then(setData).catch((err) => setError(err.message)); }, [item.code]);
  return (
    <Modal wide title={`${item.code} ${item.name}`} onClose={onClose}>
      <p className="text-sm">คงเหลือ <b className="text-lg">{qtyText(item.balance)}</b> {item.unit}</p>
      <ErrorBox>{error}</ErrorBox>
      {!data ? !error && <Loading /> : (
        <>
          <div><h3 className="font-bold text-sm text-slate-800 mb-2">เข้า–ออก{item.count === null ? '' : `หลังนับ ${dateLabel(item.countDate)}`}</h3>
            {data.moves.length ? <table className="text-sm"><tbody className="divide-y divide-slate-50">{data.moves.map((m, i) => (
              <tr key={i}><td className="py-2 pr-3 whitespace-nowrap align-top">{dateLabel(m.date)}</td><td className="py-2 pr-3 align-top">{m.kind === 'in' ? 'รับเข้า' : 'จัดส่ง'} {m.ref}<div className="text-xs text-slate-400">{m.who}</div></td>
                <td className={`py-2 text-right whitespace-nowrap tabular-nums align-top ${m.kind === 'in' ? 'text-emerald-700' : 'text-rose-600'}`}>{m.kind === 'in' ? '+' : '−'}{qtyText(m.qty)}</td></tr>
            ))}</tbody></table> : <p className="text-sm text-slate-400">ยังไม่มีรายการ</p>}</div>
          {data.counts.length > 0 && <div><h3 className="font-bold text-sm text-slate-800 mb-2">ประวัติการนับ</h3>
            {data.counts.map((c, i) => <div key={i} className="flex justify-between gap-3 text-sm py-1"><span>{dateLabel(c.date)} <span className="text-xs text-slate-400">{[c.by, c.note].filter(Boolean).join(' · ')}</span></span><b className="tabular-nums">{qtyText(c.qty)}</b></div>)}</div>}
        </>
      )}
    </Modal>
  );
}
