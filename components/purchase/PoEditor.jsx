import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Search, X } from 'lucide-react';
import { PLACE_STOCK, VAT_TYPES, calcPo, lineAmount, placeLine, toNum } from '../../lib/purchaseCalc.mjs';
import PoPaper from './PoPaper';
import VendorPicker from './VendorPicker';
import { Btn, Card, ErrorBox, Field, LinkBtn, addDays, inputCls, money, postPurchase, priceText, qtyText, todayIso } from './ui';

const newReqId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

/** บรรทัดใหม่จากวัตถุดิบ — ผูกกับบริษัทนี้แล้ว = ดึงหน่วยซื้อ/ราคามาให้ ยังไม่ผูก = ตั้งต้นด้วยหน่วยของวัตถุดิบ */
const makeLine = (item, src, qty) => ({
  key: item.key, code: item.code, name: item.name, stockUnit: item.unit,
  unit: src?.unit || item.unit, conv: src?.conv ?? 1, vcode: src?.vcode || '', qty: qty ?? src?.moq ?? 1, price: src?.price ?? '', disc: 0,
});

/** ใบเปล่า · from = ใบเดิมที่จะสั่งซ้ำ (ใช้ราคาปัจจุบันที่ผูกไว้ ไม่ใช่ราคาในใบเก่า) */
export function blankPo({ vendor, from, places, sourceOf }) {
  // สั่งซ้ำ = ส่งที่เดิม ถ้าสถานที่นั้นยังมีอยู่
  const place = places.find((p) => p.name === from?.shipTo) || places.find((p) => p.isDefault) || places[0];
  const date = todayIso();
  const po = {
    id: null, reqId: newReqId(), no: '', rev: 0, status: 'draft', date, due: addDays(date, 1), vendorId: '', vendor: {},
    shipTo: place?.name || '', creditDays: 0, vat: 'ex', disc: 0, note: '', lines: [],
  };
  if (vendor) applyVendor(po, vendor);
  if (from) {
    po.lines = from.lines.map((l) => {
      const src = vendor && sourceOf(l.key, vendor.id);
      const line = makeLine({ key: l.key, code: l.code, name: l.name, unit: l.stockUnit }, src, l.qty);
      return src ? line : { ...line, unit: l.unit, conv: l.conv, vcode: l.vcode, price: l.price };
    });
  }
  return po;
}
function applyVendor(po, v) {
  po.vendorId = v.id;
  po.vendor = { code: v.code, name: v.name, taxId: v.taxId, branch: v.branch, address: v.address, contact: v.contact, phone: v.phone };
  po.creditDays = v.creditDays;
  po.vat = v.vat;
  po.due = addDays(po.date, v.leadDays);
}

/* ฟอร์มออก/แก้ใบ PO — ค่าที่กรอกอยู่ในตัวแปร po ของหน้าแม่ (เก็บสำรองไว้ในเบราว์เซอร์กันหาย) */
export default function PoEditor({ po, setPo, vendors, items, sources, orders, setting, places, onClose, onSaved, onNewVendor, onNewPlace }) {
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState('');

  const isOpen = po.status === 'approved';      // แก้ใบที่เปิดไปแล้ว — บันทึกแล้วสโตร์เห็นยอดใหม่ทันที
  // ใบที่เปิดไปแล้วใช้ที่อยู่ที่จำไว้ในใบ จนกว่าจะเลือกใหม่ (กติกาเดียวกับ shipOf ใน lib/placeSql.mjs)
  const place = places.find((p) => p.name === po.shipTo);
  const keepShip = !place || (isOpen && !po.shipRefresh);
  const shipAddress = keepShip ? po.shipAddress : placeLine(place);
  const shipStock = keepShip && po.shipStock ? po.shipStock : place?.stock;

  const byItem = useMemo(() => {
    const m = new Map();
    for (const s of sources) { if (!m.has(s.key)) m.set(s.key, []); m.get(s.key).push(s); }
    return m;
  }, [sources]);
  const itemMap = useMemo(() => new Map(items.map((i) => [i.key, i])), [items]);
  const sourceOf = (key, vendorId) => byItem.get(key)?.find((s) => s.vendorId === vendorId);
  const set = (patch) => setPo({ ...po, ...patch });
  const setLine = (key, patch) => set({ lines: po.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) });

  const pickVendor = (id, list = vendors) => {
    const v = list.find((x) => x.id === Number(id));
    if (!v) { set({ vendorId: '', vendor: {} }); return; }
    const next = { ...po };
    applyVendor(next, v);
    next.lines = po.lines.map((l) => makeLine({ key: l.key, code: l.code, name: l.name, unit: l.stockUnit }, sourceOf(l.key, v.id), l.qty));
    setPo(next);
  };
  const add = (item) => {
    if (po.lines.some((l) => l.key === item.key)) return;
    set({ lines: [...po.lines, makeLine(item, sourceOf(item.key, po.vendorId))] });
    setSearch('');
  };

  const inPo = new Set(po.lines.map((l) => l.key));
  const linked = useMemo(
    () => sources.filter((s) => s.vendorId === po.vendorId).map((s) => ({ s, item: itemMap.get(s.key) })).filter((x) => x.item),
    [sources, po.vendorId, itemMap]);
  const found = useMemo(() => {
    const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    return items.filter((i) => i.active && !inPo.has(i.key) && words.every((w) => i.text.includes(w)))
      .sort((a, b) => Boolean(sourceOf(b.key, po.vendorId)) - Boolean(sourceOf(a.key, po.vendorId))).slice(0, 30);
  }, [search, items, po.lines, po.vendorId, byItem]); // eslint-disable-line react-hooks/exhaustive-deps
  const last = po.vendorId && orders.find((o) => o.vendorId === po.vendorId && o.status !== 'cancelled' && o.id !== po.id);

  // กรอกจำนวน/ราคาไม่ครบ ฝั่งเซิร์ฟเวอร์จะบอกเองว่าตัวไหน — ที่นี่เช็กเฉพาะที่ทำให้ส่งไปก็ไม่มีความหมาย
  const save = async (open) => {
    if (!po.vendorId) { setError('เลือกบริษัทผู้ขายก่อน'); return; }
    if (!po.lines.length) { setError('ใส่สินค้าอย่างน้อย 1 รายการ'); return; }
    setSaving(open ? 'open' : 'draft');
    setError('');
    try {
      const { id, ver, reqId, vendorId, date, due, shipTo, shipRefresh, creditDays, vat, disc, note, lines } = po;
      const res = await postPurchase('savePo', { id, ver, reqId, vendorId, date, due, shipTo, shipRefresh, creditDays, vat, disc, note, lines, open });
      await onSaved(res, isOpen ? 'edit' : open ? 'open' : 'draft');
    } catch (err) {
      setError(err.message);
      setSaving('');
    }
  };

  const sum = calcPo(po);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Btn icon={ArrowLeft} onClick={onClose}>กลับ</Btn>
        <h2 className="text-lg font-bold text-slate-800">{po.id ? `แก้ไข ${po.no}` : 'เปิด PO ใหม่'}</h2>
      </div>
      <div className="grid gap-4 2xl:grid-cols-[minmax(0,1fr)_minmax(0,600px)] items-start">
        <div className="space-y-4 min-w-0">
          <Card className="p-4 sm:p-5 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="บริษัทผู้ขาย" wide>
                <VendorPicker label="บริษัทผู้ขาย" vendors={vendors.filter((v) => v.active || v.id === po.vendorId)} value={po.vendorId} onChange={pickVendor} />
              </Field>
              <Field label="วันที่ออกใบ"><input type="date" className={inputCls} value={po.date} onChange={(e) => set({ date: e.target.value })} /></Field>
              <Field label="กำหนดส่ง"><input type="date" className={inputCls} value={po.due} onChange={(e) => set({ due: e.target.value })} /></Field>
              <Field label="ส่งที่">
                <select className={inputCls} value={po.shipTo} onChange={(e) => set({ shipTo: e.target.value, shipRefresh: true })}>
                  {!place && <option value={po.shipTo}>{po.shipTo ? `${po.shipTo} (ไม่มีในรายการแล้ว)` : 'เลือกสถานที่'}</option>}
                  {places.map((p) => <option key={p.name}>{p.name}</option>)}
                </select>
              </Field>
              <Field label="เครดิต (วัน)"><input type="number" min="0" className={inputCls} value={po.creditDays} onChange={(e) => set({ creditDays: e.target.value })} /></Field>
            </div>
            {po.shipTo && (
              <p className="text-xs text-slate-500 break-words">{shipAddress || (place ? 'สถานที่นี้ยังไม่ได้ใส่ที่อยู่ ในใบจะขึ้นแค่ชื่อ' : '')}{shipStock && ` · ${shipStock === 'no' ? 'รับแล้วไม่บวกสต๊อก' : `รับแล้วเข้าสต๊อก${PLACE_STOCK[shipStock]}`}`}</p>
            )}
            {place && keepShip && placeLine(place) !== (po.shipAddress || '') && (
              <div className="flex flex-wrap items-center gap-2 p-3 rounded-lg bg-amber-50 border border-amber-200 text-sm text-amber-900">
                <span className="flex-1 min-w-[200px] break-words">ที่อยู่ของ {place.name} แก้เป็น “{placeLine(place)}” หลังเปิดใบนี้</span><Btn onClick={() => set({ shipRefresh: true })}>ใช้ที่อยู่ใหม่</Btn></div>
            )}
            <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
              <LinkBtn onClick={() => onNewVendor((v, list) => pickVendor(v.id, list))}>+ เพิ่มบริษัทใหม่</LinkBtn>
              <LinkBtn onClick={() => onNewPlace((name) => set({ shipTo: name, shipRefresh: true }))}>+ เพิ่มสถานที่จัดส่งใหม่</LinkBtn>
            </div>
          </Card>

          <Card className="p-4 sm:p-5 space-y-4">
            <h3 className="font-bold text-slate-800">รายการสินค้า</h3>
            <div className="relative">
              <Search size={16} className="absolute left-3 top-3 text-slate-400" />
              <input type="search" autoComplete="off" className={`${inputCls} pl-9`} placeholder="พิมพ์รหัสหรือชื่อวัตถุดิบเพื่อเพิ่ม" aria-label="เพิ่มสินค้าจากวัตถุดิบ"
                value={search} onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && found[0]) { e.preventDefault(); add(found[0]); } if (e.key === 'Escape') setSearch(''); }} />
              {search.trim() && (
                <div className="absolute z-20 left-0 right-0 mt-1 max-h-80 overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-lg divide-y divide-slate-50">
                  {found.map((i) => {
                    const s = sourceOf(i.key, po.vendorId);
                    return (
                      <button key={i.key} type="button" onClick={() => add(i)} className="w-full flex items-start justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-amber-50">
                        <span className="min-w-0"><span className="text-slate-800">{i.name}</span><span className="block text-xs text-slate-400">{i.code}{i.group ? ` · ${i.group}` : ''}</span></span>
                        <span className="text-right text-xs whitespace-nowrap">{s ? <b className="text-slate-700">{priceText(s.price)}/{s.unit}</b> : <span className="text-slate-400">ยังไม่ผูกบริษัทนี้</span>}</span>
                      </button>
                    );
                  })}
                  {!found.length && <p className="p-4 text-sm text-slate-400 text-center">ไม่พบ หรืออยู่ในใบแล้ว · เพิ่มรหัสใหม่ได้ที่ QC/RD › วัตถุดิบ</p>}
                </div>
              )}
            </div>

            {!po.vendorId && <p className="text-sm text-slate-500">เลือกบริษัทก่อน แล้วสินค้าที่เคยซื้อจากบริษัทนั้นจะขึ้นให้กดเพิ่มตรงนี้</p>}
            {po.vendorId && linked.length > 0 && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-500">
                  <span>สินค้าของบริษัทนี้ กดเพื่อเพิ่ม</span>
                  {last && !po.lines.length && <LinkBtn onClick={() => set({ lines: blankPo({ places, from: last, vendor: vendors.find((v) => v.id === po.vendorId), sourceOf }).lines })}>สั่งเหมือน {last.no}</LinkBtn>}
                </div>
                <div className="flex flex-wrap gap-2 max-h-36 overflow-y-auto">
                  {linked.map(({ s, item }) => (
                    <button key={s.key} type="button" disabled={inPo.has(s.key)} onClick={() => add(item)}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-700 text-left hover:border-amber-400 hover:bg-amber-50 disabled:opacity-40">
                      {item.name} <b>{priceText(s.price)}/{s.unit}</b>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="divide-y divide-slate-100 border-t border-slate-100">
              {po.lines.map((l) => (
                <Line key={l.key} l={l} src={sourceOf(l.key, po.vendorId)} others={(byItem.get(l.key) || []).filter((s) => s.vendorId !== po.vendorId)}
                  vendors={vendors} item={itemMap.get(l.key)} onChange={(patch) => setLine(l.key, patch)}
                  onRemove={() => set({ lines: po.lines.filter((x) => x.key !== l.key) })} />
              ))}
              {!po.lines.length && <p className="py-8 text-center text-sm text-slate-400">ยังไม่มีรายการสินค้า</p>}
            </div>
          </Card>

          <Card className="p-4 sm:p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="ภาษี">
                <select className={inputCls} value={po.vat} onChange={(e) => set({ vat: e.target.value })}>
                  {Object.entries(VAT_TYPES).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
                </select>
              </Field>
              <Field label="ส่วนลดท้ายใบ (บาท)"><input type="number" min="0" step="any" className={inputCls} value={po.disc || ''} onChange={(e) => set({ disc: e.target.value })} /></Field>
              <Field label="หมายเหตุถึงผู้ขาย" wide><textarea rows={2} maxLength={500} className={inputCls} value={po.note} onChange={(e) => set({ note: e.target.value })} /></Field>
            </div>
            <div className="flex items-end justify-between border-t border-slate-100 pt-3">
              <span className="text-sm text-slate-500">{po.lines.length} รายการ{sum.vat ? ` · VAT ${money(sum.vat)}` : ''}</span>
              <span className="text-right"><span className="block text-xs text-slate-500">ยอดสุทธิ (บาท)</span><b className="text-xl text-slate-900 tabular-nums">{money(sum.total)}</b></span>
            </div>
            <ErrorBox>{error}</ErrorBox>
            <div className="flex flex-wrap gap-2">
              <Btn kind="primary" busy={saving === 'open'} disabled={Boolean(saving)} onClick={() => save(true)}>{isOpen ? 'บันทึกการแก้ไข' : 'เปิด PO'}</Btn>
              {!isOpen && <Btn busy={saving === 'draft'} disabled={Boolean(saving)} onClick={() => save(false)}>บันทึกร่าง</Btn>}
            </div>
          </Card>
        </div>
        <div className="overflow-x-auto border border-slate-200 rounded-lg shadow-sm bg-white 2xl:sticky 2xl:top-0"><PoPaper po={{ ...po, shipAddress }} setting={setting} /></div>
      </div>
    </div>
  );
}

function Line({ l, src, others, vendors, item, onChange, onRemove }) {
  const perUnit = toNum(l.price) / (toNum(l.conv) || 1);
  const known = src ? src.price / src.conv : 0;
  const diff = known && perUnit ? Math.round((perUnit / known - 1) * 1000) / 10 : 0;
  const cheaper = perUnit > 0 && others
    .map((s) => ({ s, v: vendors.find((v) => v.id === s.vendorId) }))
    .filter(({ s, v }) => v?.active && s.price / s.conv < perUnit - 0.001)
    .sort((a, b) => a.s.price / a.s.conv - b.s.price / b.s.conv)[0];
  const num = `${inputCls} text-right tabular-nums px-2`;
  return (
    <div className="py-3 grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_84px_104px_96px_28px] gap-x-3 gap-y-2 items-start">
      <div className="min-w-0 text-sm">
        <div className="text-slate-800 break-words">{l.name}</div>
        <div className="text-xs text-slate-400">{l.code}{src && ` · ${l.unit}${toNum(l.conv) !== 1 ? ` (${qtyText(l.conv)} ${l.stockUnit})` : ''}`}</div>
        {!src && (
          <div className="flex flex-wrap items-center gap-1.5 mt-1.5 text-xs text-slate-500">
            <span>ซื้อเป็น</span>
            <input className="w-20 px-2 py-1 border border-slate-200 rounded-md" value={l.unit} maxLength={50} aria-label={`หน่วยซื้อของ ${l.name}`} onChange={(e) => onChange({ unit: e.target.value })} />
            <span>1 {l.unit || 'หน่วย'} =</span>
            <input type="number" min="0" step="any" className="w-20 px-2 py-1 border border-slate-200 rounded-md text-right" value={l.conv} aria-label={`1 หน่วยซื้อเท่ากับกี่${l.stockUnit}`} onChange={(e) => onChange({ conv: e.target.value })} />
            <span>{l.stockUnit}</span>
          </div>
        )}
        {diff !== 0 && <div className={`text-xs mt-1 ${diff > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>{diff > 0 ? 'แพงขึ้น' : 'ถูกลง'} {Math.abs(diff)}% จากราคาที่ตั้งไว้ ({priceText(src.price)}/{src.unit})</div>}
        {!src && item?.price > 0 && <div className="text-xs mt-1 text-slate-500">ราคาใน QC/RD {priceText(item.price)}/{item.unit}</div>}
        {cheaper && <div className="text-xs mt-1 text-emerald-600">{cheaper.v.name} ขาย {priceText(cheaper.s.price)}/{cheaper.s.unit} ถูกกว่า</div>}
      </div>
      <button type="button" onClick={onRemove} aria-label={`ลบ ${l.name}`} className="sm:order-last p-1.5 text-slate-300 hover:text-rose-600"><X size={16} /></button>
      <div className="col-span-2 sm:col-span-1 sm:contents grid grid-cols-3 gap-2 items-center">
        <label className="text-[11px] text-slate-400">จำนวน<input type="number" min="0" step="any" inputMode="decimal" className={num} value={l.qty} aria-label={`จำนวน ${l.name}`} onChange={(e) => onChange({ qty: e.target.value })} /></label>
        <label className="text-[11px] text-slate-400">ราคา/{l.unit || 'หน่วย'}<input type="number" min="0" step="any" inputMode="decimal" className={num} value={l.price} aria-label={`ราคา ${l.name}`} onChange={(e) => onChange({ price: e.target.value })} /></label>
        <div className="text-right text-[11px] text-slate-400">รวม<div className="py-2 text-sm font-semibold text-slate-800 tabular-nums">{money(lineAmount(l))}</div></div>
      </div>
    </div>
  );
}
