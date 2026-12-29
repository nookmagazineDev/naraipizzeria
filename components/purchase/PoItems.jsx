import React, { useEffect, useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { dateLabel } from '../../lib/thaiDate';
import { sourcesSig, toNum } from '../../lib/purchaseCalc.mjs';
import { Btn, Card, ErrorBox, Field, LinkBtn, Loading, Modal, Timeline, getPurchase, inputCls, postPurchase, priceText, qtyText } from './ui';
import VendorPicker from './VendorPicker';

const PAGE = 100;

/* รหัสสินค้า — รหัส/ชื่อ/หน่วยมาจาก QC/RD › วัตถุดิบ หน้านี้ตั้งว่าซื้อจากบริษัทไหน หน่วยอะไร ราคาเท่าไร */
export default function PoItems({ items, sources, vendors, onOpenPo, onOpenReceipt, onChanged }) {
  const [search, setSearch] = useState('');
  const [group, setGroup] = useState('');
  const [vendor, setVendor] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [open, setOpen] = useState(null);

  const byItem = useMemo(() => {
    const m = new Map();
    for (const s of sources) { if (!m.has(s.key)) m.set(s.key, []); m.get(s.key).push(s); }
    return m;
  }, [sources]);
  const withPrice = useMemo(() => { const ids = new Set(sources.map((s) => s.vendorId)); return vendors.filter((v) => ids.has(v.id)); }, [vendors, sources]);
  const vendorName = useMemo(() => new Map(vendors.map((v) => [v.id, v.name])), [vendors]);
  const groups = useMemo(() => [...new Set(items.map((i) => i.group).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'th')), [items]);
  const list = useMemo(() => {
    const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return items.filter((i) => {
      const src = byItem.get(i.key);
      if (!i.active && !src) return false;
      if (group && i.group !== group) return false;
      if (vendor === '-' ? src : vendor && !src?.some((s) => s.vendorId === Number(vendor))) return false;
      return words.every((w) => i.text.includes(w));
    });
  }, [items, byItem, search, group, vendor]);
  useEffect(() => setLimit(PAGE), [search, group, vendor]);

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-500">รหัส ชื่อ และหน่วยดึงมาจาก QC/RD › วัตถุดิบ หน้านี้ตั้งว่าซื้อจากบริษัทไหน หน่วยซื้ออะไร ราคาเท่าไร</p>
      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[220px]"><Search size={16} className="absolute left-3 top-3 text-slate-400" />
          <input type="search" className={`${inputCls} pl-9`} placeholder="ค้นหารหัสหรือชื่อ" aria-label="ค้นหาสินค้า" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        <select className={`${inputCls} sm:!w-48`} aria-label="หมวด" value={group} onChange={(e) => setGroup(e.target.value)}>
          <option value="">ทุกหมวด</option>{groups.map((g) => <option key={g}>{g}</option>)}
        </select>
        <select className={`${inputCls} sm:!w-60`} aria-label="บริษัท" value={vendor} onChange={(e) => setVendor(e.target.value)}>
          <option value="">ทุกบริษัท</option><option value="-">ยังไม่ผูกบริษัท</option>
          {withPrice.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select>
      </div>
      <Card className="overflow-x-auto">
        <table className="text-sm">
          <thead className="text-xs text-slate-500 bg-slate-50"><tr>
            <th className="px-4 py-3 text-left font-medium">รหัส</th><th className="px-4 py-3 text-left font-medium">ชื่อวัตถุดิบ</th>
            <th className="px-4 py-3 text-left font-medium hidden md:table-cell">บริษัทที่ซื้อ</th><th className="px-4 py-3 text-right font-medium">ราคาบริษัทหลัก</th>
          </tr></thead>
          <tbody className="divide-y divide-slate-50">
            {list.slice(0, limit).map((i) => {
              const src = byItem.get(i.key) || [];
              const s = src.find((x) => x.main) || src[0];
              const name = s ? <>{vendorName.get(s.vendorId)}{src.length > 1 && <span className="text-slate-400"> +{src.length - 1}</span>}</> : <span className="text-slate-400">ยังไม่ผูก</span>;
              return (
                <tr key={i.key} className="hover:bg-amber-50/50 cursor-pointer" onClick={() => setOpen(i)}>
                  <td className="px-4 py-3 align-top whitespace-nowrap"><LinkBtn className="font-medium">{i.code}</LinkBtn></td>
                  <td className="px-4 py-3 align-top">{i.name}<div className="text-xs text-slate-400">{[i.group, `หน่วย ${i.unit}`, i.active ? '' : 'ปิดการใช้งาน'].filter(Boolean).join(' · ')}</div><div className="text-xs md:hidden">{name}</div></td>
                  <td className="px-4 py-3 align-top hidden md:table-cell">{name}</td>
                  <td className="px-4 py-3 align-top text-right whitespace-nowrap tabular-nums">{s && <><b>{priceText(s.price)}</b>/{s.unit}{s.conv !== 1 && <div className="text-xs text-slate-400">{priceText(s.price / s.conv)}/{i.unit}</div>}</>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!list.length && <p className="p-10 text-center text-sm text-slate-400">ไม่พบรหัสสินค้าตามเงื่อนไขนี้</p>}
        {list.length > limit && <div className="p-3 text-center border-t border-slate-50"><Btn onClick={() => setLimit(limit + PAGE)}>แสดงเพิ่ม (เหลือ {(list.length - limit).toLocaleString()})</Btn></div>}
      </Card>
      {open && <ItemDialog item={open} sources={byItem.get(open.key) || []} vendors={vendors} onOpenPo={onOpenPo} onOpenReceipt={onOpenReceipt}
        onClose={() => setOpen(null)} onSaved={() => { setOpen(null); onChanged(); }} />}
    </div>
  );
}

function ItemDialog({ item, sources, vendors, onOpenPo, onOpenReceipt, onClose, onSaved }) {
  const [seen] = useState(() => sourcesSig(sources));     // ชุดที่เห็นตอนเปิด — เซิร์ฟเวอร์ใช้จับว่ามีคนแก้ตัดหน้าไหม
  const [rows, setRows] = useState(sources);
  const [info, setInfo] = useState(null);                 // { history, received, log }
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => { getPurchase({ view: 'item', code: item.code }).then(setInfo).catch((err) => { setInfo({ history: [], received: [], log: [] }); setError(err.message); }); }, [item.code]);

  const vendorOf = (id) => vendors.find((v) => v.id === id);
  const set = (i, patch) => setRows(rows.map((r, n) => (n === i ? { ...r, ...patch } : r)));
  const per = (r) => toNum(r.price) / (toNum(r.conv) || 1);
  const best = Math.min(...rows.filter((r) => toNum(r.price)).map(per));
  const free = vendors.filter((v) => v.active && !rows.some((r) => r.vendorId === v.id));
  const save = async () => {
    setSaving(true); setError('');
    try {
      await postPurchase('savePoItemSources', { code: item.code, sources: rows, seen });
      toast.success('บันทึกราคาซื้อแล้ว');
      onSaved();
    } catch (err) { setError(err.message); setSaving(false); }
  };

  return (
    <Modal wide title={`${item.code} ${item.name}`} onClose={onClose}
      footer={<><Btn onClick={onClose}>ปิด</Btn><Btn kind="primary" busy={saving} onClick={save}>บันทึก</Btn></>}>
      {rows.map((r, i) => (
        <div key={r.vendorId} className="border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex items-start gap-3">
            <b className="text-sm text-slate-800 flex-1 min-w-0 break-words">{vendorOf(r.vendorId)?.name}
              {rows.length > 1 && toNum(r.price) > 0 && per(r) <= best + 0.0001 && <span className="ml-2 text-xs font-semibold text-emerald-700">ถูกสุดต่อหน่วย</span>}</b>
            <label className="flex items-center gap-1.5 text-xs text-slate-600 whitespace-nowrap"><input type="radio" name="main" checked={Boolean(r.main)} onChange={() => setRows(rows.map((x, n) => ({ ...x, main: n === i })))} />บริษัทหลัก</label>
            <button type="button" aria-label={`เลิกผูก ${vendorOf(r.vendorId)?.name}`} className="text-slate-300 hover:text-rose-600" onClick={() => setRows(rows.filter((_, n) => n !== i))}><X size={16} /></button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <Field label="หน่วยซื้อ"><input className={inputCls} maxLength={50} value={r.unit} onChange={(e) => set(i, { unit: e.target.value })} /></Field>
            <Field label={`1 ${r.unit || 'หน่วยซื้อ'} = กี่ ${item.unit}`}><input type="number" min="0" step="any" className={inputCls} value={r.conv} onChange={(e) => set(i, { conv: e.target.value })} /></Field>
            <Field label={`ราคาต่อ ${r.unit || 'หน่วยซื้อ'} (บาท)`}><input type="number" min="0" step="any" className={inputCls} value={r.price} onChange={(e) => set(i, { price: e.target.value })} /></Field>
            <Field label="สั่งขั้นต่ำ"><input type="number" min="0" step="any" className={inputCls} value={r.moq} onChange={(e) => set(i, { moq: e.target.value })} /></Field>
            <Field label="รหัสของผู้ขาย (ขึ้นในใบ)"><input className={inputCls} maxLength={50} value={r.vcode} onChange={(e) => set(i, { vcode: e.target.value })} /></Field>
            <div className="text-xs text-slate-500 self-end pb-2">{toNum(r.price) > 0 && toNum(r.conv) > 0 && `เท่ากับ ${priceText(per(r))}/${item.unit}`}</div>
          </div>
        </div>
      ))}
      {!rows.length && <p className="text-sm text-slate-500">ยังไม่ได้ผูกกับบริษัทไหน</p>}
      {free.length > 0 && (
        <Field label="ผูกกับบริษัทเพิ่ม">
          <VendorPicker label="ผูกกับบริษัทเพิ่ม" vendors={free} value={null} onChange={(id) => setRows([...rows, { vendorId: id, unit: item.unit, conv: 1, price: '', moq: 1, vcode: '', main: !rows.length }])} />
        </Field>
      )}
      {!vendors.length && <p className="text-sm text-slate-500">ยังไม่มีบริษัท เพิ่มที่แท็บบริษัทผู้ขายก่อน</p>}
      <ErrorBox>{error}</ErrorBox>
      {!info ? <Loading /> : (
        <>
          <div>
            <h3 className="font-bold text-sm text-slate-800 mb-2">ประวัติราคาจากใบ PO</h3>
            {info.history.length ? (
              <table className="text-sm"><tbody className="divide-y divide-slate-50">
                {info.history.map((h) => (
                  <tr key={h.poId}><td className="py-2 pr-3 align-top whitespace-nowrap">{dateLabel(h.date)}<LinkBtn className="block text-xs" onClick={() => onOpenPo(h.poId)}>{h.no}</LinkBtn></td>
                    <td className="py-2 pr-3 align-top">{h.vendor}</td><td className="py-2 pr-3 align-top text-right whitespace-nowrap">{qtyText(h.qty)} {h.unit}</td>
                    <td className="py-2 align-top text-right whitespace-nowrap tabular-nums">{priceText(h.price)}{h.conv !== 1 && <div className="text-xs text-slate-400">{priceText(h.price / h.conv)}/{item.unit}</div>}</td></tr>
                ))}
              </tbody></table>
            ) : <p className="text-sm text-slate-400">ยังไม่เคยสั่งซื้อ</p>}
          </div>
          {info.received.length > 0 && (
            <div>
              <h3 className="font-bold text-sm text-slate-800 mb-2">ประวัติรับของ</h3>
              <table className="text-sm"><tbody className="divide-y divide-slate-50">
                {info.received.map((h) => (
                  <tr key={h.id}><td className="py-2 pr-3 align-top whitespace-nowrap">{dateLabel(h.date)}<LinkBtn className="block text-xs" onClick={() => onOpenReceipt(h.id)}>{h.no}</LinkBtn></td>
                    <td className="py-2 pr-3 align-top">{h.vendor}{h.kind === 'direct' && <div className="text-xs text-slate-400">ไม่มีใบ PO</div>}</td>
                    <td className="py-2 pr-3 align-top text-right whitespace-nowrap">{qtyText(h.qty)} {h.unit}</td><td className="py-2 align-top text-right whitespace-nowrap tabular-nums">{h.price ? priceText(h.price) : '-'}</td></tr>
                ))}
              </tbody></table>
            </div>
          )}
          {info.log.length > 0 && <div><h3 className="font-bold text-sm text-slate-800 mb-3">บันทึกการแก้ไข</h3><Timeline log={info.log} /></div>}
        </>
      )}
    </Modal>
  );
}
