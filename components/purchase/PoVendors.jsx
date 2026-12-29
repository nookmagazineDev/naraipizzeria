import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Pencil, Plus, Search, Upload } from 'lucide-react';
import toast from 'react-hot-toast';
import { dateLabel } from '../../lib/thaiDate';
import { VAT_TYPES } from '../../lib/purchaseCalc.mjs';
import { ReceiptTable } from './PoReceipts';
import PoTable from './PoTable';
import VendorImport from './VendorImport';
import { Btn, Card, ErrorBox, Field, LinkBtn, Loading, Modal, Tabs, Timeline, getPurchase, inputCls, money, postPurchase, priceText, qtyText } from './ui';

const PAGE = 100;

/** [ช่อง, ชื่อ, เต็มแถว, ชนิด] */
const FIELDS = [
  ['name', 'ชื่อบริษัท', true], ['taxId', 'เลขประจำตัวผู้เสียภาษี (13 หลัก)'], ['branch', 'สำนักงานใหญ่ / สาขา'], ['address', 'ที่อยู่', true],
  ['contact', 'ผู้ติดต่อ'], ['phone', 'เบอร์โทร'], ['email', 'อีเมล'], ['vat', 'ภาษี', false, 'vat'],
  ['creditDays', 'เครดิต (วัน)', false, 'number'], ['leadDays', 'ใช้เวลาส่ง (วัน)', false, 'number'], ['bank', 'บัญชีรับเงิน', true], ['note', 'หมายเหตุ', true],
];
const EMPTY = { name: '', taxId: '', branch: 'สำนักงานใหญ่', address: '', contact: '', phone: '', email: '', vat: 'ex', creditDays: 0, leadDays: 1, bank: '', note: '', active: true };

/* บริษัทผู้ขาย — รายชื่อ */
export default function PoVendors({ vendors, onOpen, onNew, onChanged }) {
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [importing, setImporting] = useState(false);
  useEffect(() => setLimit(PAGE), [search]);
  const list = useMemo(() => {
    const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return vendors.filter((v) => { const t = [v.code, v.name, v.contact, v.phone, v.taxId].join(' ').toLowerCase(); return words.every((w) => t.includes(w)); })
      .sort((a, b) => (b.lastDate || '').localeCompare(a.lastDate || ''));      // ที่เพิ่งสั่งซื้อขึ้นก่อน ที่เหลือเรียงตามรหัส
  }, [vendors, search]);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[220px]"><Search size={16} className="absolute left-3 top-3 text-slate-400" />
          <input type="search" className={`${inputCls} pl-9`} placeholder="ค้นหาชื่อบริษัท ผู้ติดต่อ เบอร์ หรือเลขผู้เสียภาษี" aria-label="ค้นหาบริษัท" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        <Btn icon={Upload} onClick={() => setImporting(true)}>นำเข้าจาก Excel</Btn>
        <Btn kind="primary" icon={Plus} onClick={onNew}>เพิ่มบริษัท</Btn>
      </div>
      <p className="text-xs text-slate-400">{list.length.toLocaleString()} ราย</p>
      <Card className="overflow-x-auto">
        <table className="text-sm">
          <thead className="text-xs text-slate-500 bg-slate-50"><tr>
            <th className="px-4 py-3 text-left font-medium">บริษัท</th><th className="px-4 py-3 text-left font-medium hidden md:table-cell">ผู้ติดต่อ</th>
            <th className="px-4 py-3 text-left font-medium hidden lg:table-cell">เครดิต</th><th className="px-4 py-3 text-right font-medium hidden lg:table-cell">ใบที่ยังไม่ครบ</th>
            <th className="px-4 py-3 text-right font-medium">ยอดซื้อปีนี้ (บาท)</th><th className="px-4 py-3 text-left font-medium hidden md:table-cell">สั่งล่าสุด</th>
          </tr></thead>
          <tbody className="divide-y divide-slate-50">
            {list.slice(0, limit).map((v) => (
              <tr key={v.id} className="hover:bg-amber-50/50 cursor-pointer" onClick={() => onOpen(v.id)}>
                <td className="px-4 py-3 align-top"><LinkBtn className="font-medium">{v.name}</LinkBtn><div className="text-xs text-slate-400">{v.code}{!v.active && ' · เลิกใช้'}</div></td>
                <td className="px-4 py-3 align-top hidden md:table-cell">{v.contact}<div className="text-xs text-slate-400">{v.phone}</div></td>
                <td className="px-4 py-3 align-top hidden lg:table-cell whitespace-nowrap">{v.creditDays ? `${v.creditDays} วัน` : 'เงินสด'}</td>
                <td className="px-4 py-3 align-top text-right hidden lg:table-cell">{v.open || '-'}</td>
                <td className="px-4 py-3 align-top text-right tabular-nums"><b>{money(v.yearTotal)}</b></td>
                <td className="px-4 py-3 align-top hidden md:table-cell whitespace-nowrap">{v.lastDate ? dateLabel(v.lastDate) : '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!list.length && <p className="p-10 text-center text-sm text-slate-400">{vendors.length ? 'ไม่พบบริษัท' : 'ยังไม่มีบริษัท กด "เพิ่มบริษัท" หรือ "นำเข้าจาก Excel" เพื่อเริ่ม'}</p>}
        {list.length > limit && <div className="p-3 text-center border-t border-slate-50"><Btn onClick={() => setLimit(limit + PAGE)}>แสดงเพิ่ม (เหลือ {(list.length - limit).toLocaleString()})</Btn></div>}
      </Card>
      {importing && <VendorImport existing={vendors} onClose={() => setImporting(false)} onDone={onChanged} />}
    </div>
  );
}

/* บริษัทหนึ่งราย — ข้อมูล ใบสั่งซื้อทั้งหมด สินค้าและราคา ประวัติการแก้ */
export function VendorDetail({ vendor, sources, items, onBack, onNewPo, onOpenPo, onOpenReceipt, onChanged }) {
  const [tab, setTab] = useState('po');
  const [info, setInfo] = useState(null);       // { orders, receipts, log, bought }
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => getPurchase({ view: 'vendor', id: vendor.id }).then(setInfo).catch((err) => setError(err.message)), [vendor.id]);
  useEffect(() => { load(); }, [load, vendor.ver]);

  const itemMap = useMemo(() => new Map(items.map((i) => [i.key, i])), [items]);
  const mine = sources.filter((s) => s.vendorId === vendor.id);
  const toggle = async () => {
    if (vendor.active && !window.confirm(`เลิกใช้ ${vendor.name}? ประวัติยังอยู่ครบ แต่จะออกใบใหม่ให้บริษัทนี้ไม่ได้`)) return;
    setBusy(true); setError('');
    try { await postPurchase('savePoVendor', { ...vendor, active: !vendor.active }); await onChanged(); } catch (err) { setError(err.message); }
    setBusy(false);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3"><Btn icon={ArrowLeft} onClick={onBack}>กลับ</Btn><h2 className="text-lg font-bold text-slate-800">{vendor.name}</h2>
        {!vendor.active && <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-500">เลิกใช้</span>}</div>
      <div className="flex flex-wrap gap-2">
        {vendor.active && <Btn kind="primary" icon={Plus} onClick={onNewPo}>เปิด PO</Btn>}
        <Btn icon={Pencil} onClick={() => setEditing(true)}>แก้ไขข้อมูล</Btn>
        <Btn kind={vendor.active ? 'danger' : 'plain'} busy={busy} onClick={toggle}>{vendor.active ? 'เลิกใช้บริษัทนี้' : 'กลับมาใช้'}</Btn>
      </div>
      <ErrorBox>{error}</ErrorBox>
      <Card className="p-4 grid grid-cols-3 gap-3 text-center">
        {[[money(vendor.yearTotal), 'ยอดซื้อปีนี้ (บาท)'], [vendor.orders, 'ใบที่สั่งซื้อแล้ว'], [vendor.open, 'ใบที่ยังไม่ครบ']].map(([n, t]) => (
          <div key={t} className="min-w-0"><b className="block text-base sm:text-lg text-slate-900 tabular-nums break-words">{n}</b><span className="text-xs text-slate-500">{t}</span></div>
        ))}
      </Card>
      <Tabs value={tab} onChange={setTab} items={[['po', 'ใบสั่งซื้อ'], ['gr', 'ใบรับของ'], ['items', 'สินค้าและราคา'], ['info', 'ข้อมูลบริษัท'], ['log', 'บันทึกการแก้ไข']]} />
      {tab === 'info' && (
        <Card className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
          {FIELDS.map(([k, label, wide, type]) => <div key={k} className={`text-sm break-words ${wide ? 'sm:col-span-2' : ''}`}><div className="text-xs text-slate-400">{label}</div>{type === 'vat' ? VAT_TYPES[vendor[k]] : vendor[k] === '' ? '-' : vendor[k]}</div>)}
        </Card>
      )}
      {tab !== 'info' && !info && !error && <Loading />}
      {tab === 'po' && info && <Card className="overflow-x-auto"><PoTable orders={info.orders} hideVendor onOpen={onOpenPo} empty="ยังไม่มีใบสั่งซื้อ" /></Card>}
      {tab === 'gr' && info && <Card className="overflow-x-auto"><ReceiptTable receipts={info.receipts} hideVendor onOpen={onOpenReceipt} /></Card>}
      {tab === 'log' && info && <Card className="p-5"><Timeline log={info.log} /></Card>}
      {tab === 'items' && info && (
        <Card className="overflow-x-auto">
          <table className="text-sm">
            <thead className="text-xs text-slate-500 bg-slate-50"><tr><th className="px-4 py-3 text-left font-medium">สินค้า</th><th className="px-4 py-3 text-right font-medium">ราคาปัจจุบัน</th>
              <th className="px-4 py-3 text-right font-medium hidden sm:table-cell">ราคาครั้งแรก</th><th className="px-4 py-3 text-right font-medium hidden sm:table-cell">สั่งไปแล้ว</th></tr></thead>
            <tbody className="divide-y divide-slate-50">
              {mine.map((s) => {
                const it = itemMap.get(s.key); const b = info.bought.find((x) => x.key === s.key);
                const diff = b?.firstPrice ? Math.round((s.price / s.conv / (b.firstPrice / b.firstConv) - 1) * 1000) / 10 : 0;
                return (
                  <tr key={s.key}>
                    <td className="px-4 py-3 align-top">{it?.name || s.code}<div className="text-xs text-slate-400">{s.code}</div></td>
                    <td className="px-4 py-3 align-top text-right whitespace-nowrap tabular-nums"><b>{priceText(s.price)}</b>/{s.unit}{diff !== 0 && <div className={`text-xs ${diff > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>{diff > 0 ? '+' : ''}{diff}%</div>}</td>
                    <td className="px-4 py-3 align-top text-right whitespace-nowrap tabular-nums hidden sm:table-cell">{b ? <>{priceText(b.firstPrice)}<div className="text-xs text-slate-400">{dateLabel(b.firstDate)}</div></> : '-'}</td>
                    <td className="px-4 py-3 align-top text-right whitespace-nowrap hidden sm:table-cell">{b ? `${qtyText(b.qty)} ${it?.unit || ''}` : '-'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!mine.length && <p className="p-10 text-center text-sm text-slate-400">ยังไม่มีสินค้าผูกกับบริษัทนี้ ผูกได้ที่แท็บรหัสสินค้า หรือระบบผูกให้เองเมื่อเปิดใบ PO</p>}
        </Card>
      )}
      {editing && <VendorForm vendor={vendor} onClose={() => setEditing(false)} onSaved={async () => { setEditing(false); await onChanged(); }} />}
    </div>
  );
}

export function VendorForm({ vendor, onClose, onSaved }) {
  const [v, setV] = useState(vendor || EMPTY);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const save = async (e) => {
    e.preventDefault();
    setSaving(true); setError('');
    try {
      const res = await postPurchase('savePoVendor', v);
      toast.success('บันทึกบริษัทแล้ว');
      await onSaved(res.id);
    } catch (err) { setError(err.message); setSaving(false); }
  };
  return (
    <Modal title={vendor ? 'แก้ไขบริษัท' : 'เพิ่มบริษัท'} onClose={onClose}
      footer={<><Btn onClick={onClose}>ยกเลิก</Btn><Btn kind="primary" busy={saving} onClick={save}>บันทึก</Btn></>}>
      <form onSubmit={save} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {FIELDS.map(([k, label, wide, type]) => (
          <Field key={k} label={label} wide={wide}>
            {type === 'vat' ? <select className={inputCls} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })}>{Object.entries(VAT_TYPES).map(([a, t]) => <option key={a} value={a}>{t}</option>)}</select>
              : <input type={type || 'text'} min={type ? 0 : undefined} className={inputCls} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} />}
          </Field>
        ))}
        <button type="submit" hidden />
      </form>
      <ErrorBox>{error}</ErrorBox>
    </Modal>
  );
}
