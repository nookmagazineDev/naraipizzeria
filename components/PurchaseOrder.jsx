import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Plus, Search, Settings } from 'lucide-react';
import * as XLSX from 'xlsx-js-style';
import toast from 'react-hot-toast';
import { DEFAULT_PLACES, ORDERED, PO_STATUS, VAT_TYPES, hasAdjusted, isLate, itemKey, lineAmount, poStatusText } from '../lib/purchaseCalc.mjs';
import PoDetail from './purchase/PoDetail';
import PoEditor, { blankPo } from './purchase/PoEditor';
import PoItems from './purchase/PoItems';
import PoPlaces, { PlaceForm } from './purchase/PoPlaces';
import PoReceipts, { ReceiptDetail } from './purchase/PoReceipts';
import PoStock from './purchase/PoStock';
import PoTable from './purchase/PoTable';
import PoVendors, { VendorDetail, VendorForm } from './purchase/PoVendors';
import { Btn, Card, ErrorBox, Field, Loading, Modal, Tabs, getPurchase, inputCls, money, monthStart, postPurchase, todayIso } from './purchase/ui';

/*
 * จัดซื้อ — ใบสั่งซื้อ (PO): เปิดใบ · ดูสถานะ · ตรวจใบรับของ · รหัสสินค้าและราคาซื้อ · บริษัทผู้ขาย
 *
 * รหัส/ชื่อ/หน่วยสินค้าใช้ทะเบียนเดียวกับ QC/RD › วัตถุดิบ (/api/qcrd?sheet=item)
 * ใบ บริษัท และราคาซื้ออยู่ในตาราง dbo.po_* ผ่าน /api/purchase (ตรรกะทั้งหมดอยู่ที่ lib/purchaseSql.mjs)
 */

// ใบที่กรอกค้างไว้ — เก็บในแท็บนี้ เผลอกดเมนูอื่นหรือรีเฟรชแล้วกลับมากรอกต่อได้
const DRAFT_KEY = 'naraiPoDraft';
const readDraft = () => { try { return JSON.parse(window.sessionStorage.getItem(DRAFT_KEY)); } catch { return null; } };
const writeDraft = (po) => {
  try { if (po) window.sessionStorage.setItem(DRAFT_KEY, JSON.stringify(po)); else window.sessionStorage.removeItem(DRAFT_KEY); } catch { /* เก็บไม่ได้ก็แค่กรอกต่อไม่ได้ */ }
};

const FILTERS = [
  ['', 'ทั้งหมด', () => true], ...Object.entries(PO_STATUS).map(([k, t]) => [k, t, (p) => p.status === k]),
  ['late', 'เลยกำหนดส่ง', (p) => isLate(p, todayIso())], ['adj', 'สโตร์แก้ยอด', hasAdjusted],
];

export default function PurchaseOrder() {
  const [tab, setTab] = useState('po');
  const [page, setPage] = useState({ name: 'list' });      // list | edit | po (id) | vendor (id) | receipt (id)
  const [base, setBase] = useState(null);                  // { vendors, sources, setting, places }
  const [items, setItems] = useState([]);
  const [orders, setOrders] = useState([]);
  const [capped, setCapped] = useState(false);
  const [range, setRange] = useState({ from: monthStart(2), to: todayIso() });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [itemError, setItemError] = useState('');
  const [draft, setDraftState] = useState(null);
  const [vendorForm, setVendorForm] = useState(null);      // { after(vendor, vendors) }
  const [placeForm, setPlaceForm] = useState(null);        // { after(name) } เพิ่มสถานที่จากในใบที่กรอกอยู่
  const [showSetting, setShowSetting] = useState(false);
  useEffect(() => setDraftState(readDraft()), []);
  const setDraft = (po) => { setDraftState(po); writeDraft(po); };

  const loadBase = useCallback(() => getPurchase({ view: 'base' }).then((data) => {
    const d = { places: DEFAULT_PLACES, ...data };      // host-server รุ่นเก่ายังไม่ส่ง places มา
    setBase(d); return d;
  }), []);
  const loadOrders = useCallback(async () => {
    if (!range.from || !range.to) return;
    const d = await getPurchase({ view: 'orders', ...range });
    setOrders(d.orders); setCapped(d.capped);
  }, [range]);
  useEffect(() => { loadBase().catch((err) => setError(err.message)); }, [loadBase]);
  useEffect(() => { setLoading(true); setError(''); loadOrders().catch((err) => setError(err.message)).finally(() => setLoading(false)); }, [loadOrders]);
  useEffect(() => {
    fetch(`/api/qcrd?sheet=item&t=${Date.now()}`).then((r) => r.json()).then((res) => {
      if (res.status !== 'success') throw new Error(res.message || 'โหลดทะเบียนวัตถุดิบไม่สำเร็จ');
      const seen = new Set();
      setItems((res.data || []).map((i) => ({
        key: itemKey(i.code), code: String(i.code).trim(), name: i.name || String(i.code), unit: i.unit || 'หน่วย', price: i.price,
        group: i.storeCategory || '', active: i.status !== 'ปิดการใช้งาน', text: `${i.code} ${i.name}`.toLowerCase(),
      })).filter((i) => i.key && !seen.has(i.key) && seen.add(i.key)));
    }).catch((err) => setItemError(`โหลดวัตถุดิบไม่ได้: ${err.message}`));
  }, []);
  /** หลังบันทึก — โหลดใหม่เบื้องหลัง ของเดิมยังอ่านได้ระหว่างรอ */
  const refresh = useCallback(() => Promise.all([loadBase(), loadOrders()]).catch((err) => setError(err.message)), [loadBase, loadOrders]);

  const sourceOf = (key, vendorId) => base?.sources.find((s) => s.key === key && s.vendorId === vendorId);
  const startPo = (opts = {}) => {
    if (draft && !window.confirm('มีใบที่กรอกค้างไว้ยังไม่ได้บันทึก ทิ้งใบนั้นแล้วเริ่มใบใหม่?')) return;
    setDraft(blankPo({ ...opts, places: base.places, sourceOf })); setTab('po'); setPage({ name: 'edit' });
  };
  const editPo = (po) => {
    if (draft && draft.id !== po.id && !window.confirm('มีใบที่กรอกค้างไว้ยังไม่ได้บันทึก ทิ้งใบนั้นแล้วแก้ใบนี้?')) return;
    setDraft(po); setPage({ name: 'edit' });
  };
  const copyPo = (po) => startPo({ from: po, vendor: base.vendors.find((v) => v.id === po.vendorId && v.active) });
  const openPo = (id) => { setTab('po'); setPage({ name: 'po', id }); };
  const openReceipt = (id) => { setTab('receipts'); setPage({ name: 'receipt', id }); };
  const openVendor = (id) => { setTab('vendors'); setPage({ name: 'vendor', id }); };
  const list = () => setPage({ name: 'list' });

  if (!base) return error ? <ErrorBox>{error}</ErrorBox> : <Loading />;
  const vendor = page.name === 'vendor' && base.vendors.find((v) => v.id === page.id);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={tab} onChange={(k) => { setTab(k); list(); }} items={[['po', 'ใบสั่งซื้อ'], ['receipts', 'รับของ'], ['stock', 'สต๊อกคลังกลาง'], ['items', 'รหัสสินค้า'], ['vendors', 'บริษัทผู้ขาย'], ['places', 'สถานที่จัดส่ง']]} />
        <Btn icon={Settings} onClick={() => setShowSetting(true)}>ตั้งค่าหัวใบ</Btn>
      </div>
      <ErrorBox>{[error, itemError].filter(Boolean).join(' · ')}</ErrorBox>

      {page.name === 'edit' && draft ? (
        <PoEditor po={draft} setPo={setDraft} vendors={base.vendors} items={items} sources={base.sources} orders={orders} setting={base.setting} places={base.places}
          onClose={() => { if (draft.id) setPage({ name: 'po', id: draft.id }); else list(); }}
          onNewVendor={(after) => setVendorForm({ after })} onNewPlace={(after) => setPlaceForm({ after })}
          onSaved={async (res, mode) => { setDraft(null); toast.success({ open: `เปิด ${res.no} แล้ว สโตร์เห็นใบนี้แล้ว`, edit: `แก้ไข ${res.no} แล้ว`, draft: `บันทึกร่าง ${res.no} แล้ว` }[mode]); setPage({ name: 'po', id: res.id }); refresh(); }} />
      ) : page.name === 'po' ? (
        <PoDetail key={page.id} id={page.id} setting={base.setting} onBack={list} onEdit={editPo} onCopy={copyPo} onVendor={openVendor} onReceipt={openReceipt} onChanged={refresh} />
      ) : page.name === 'receipt' ? (
        <ReceiptDetail key={page.id} id={page.id} setting={base.setting} onBack={list} onPo={openPo} onVendor={openVendor} onChanged={refresh} />
      ) : vendor ? (
        <VendorDetail key={vendor.id} vendor={vendor} sources={base.sources} items={items} onBack={list} onNewPo={() => startPo({ vendor })} onOpenPo={openPo} onOpenReceipt={openReceipt} onChanged={refresh} />
      ) : tab === 'items' ? (
        <PoItems items={items} sources={base.sources} vendors={base.vendors} onOpenPo={openPo} onOpenReceipt={openReceipt} onChanged={refresh} />
      ) : tab === 'receipts' ? (
        <PoReceipts onOpen={openReceipt} />
      ) : tab === 'stock' ? (
        <PoStock />
      ) : tab === 'vendors' ? (
        <PoVendors vendors={base.vendors} onOpen={openVendor} onNew={() => setVendorForm({ after: (v) => openVendor(v.id) })} onChanged={refresh} />
      ) : tab === 'places' ? (
        <PoPlaces places={base.places} onChanged={loadBase} />
      ) : (
        <>
          {draft && (
            <Card className="p-4 flex flex-wrap items-center gap-3 !border-amber-300 bg-amber-50 text-sm">
              <span className="flex-1 min-w-[200px]">มีใบที่กรอกค้างไว้ {[draft.no || 'ใบใหม่', draft.vendor?.name, `${draft.lines.length} รายการ`].filter(Boolean).join(' · ')}</span>
              <Btn kind="primary" onClick={() => setPage({ name: 'edit' })}>กรอกต่อ</Btn>
              <Btn onClick={() => { if (window.confirm('ทิ้งที่กรอกค้างไว้?')) setDraft(null); }}>ทิ้ง</Btn>
            </Card>
          )}
          <PoList orders={orders} range={range} setRange={setRange} loading={loading} capped={capped} onOpen={openPo} onNew={() => startPo()} />
        </>
      )}

      {vendorForm && (
        <VendorForm onClose={() => setVendorForm(null)} onSaved={async (id) => {
          const d = await loadBase();
          setVendorForm(null);
          vendorForm.after(d.vendors.find((v) => v.id === id), d.vendors);
        }} />
      )}
      {placeForm && <PlaceForm onClose={() => setPlaceForm(null)} onSaved={async (name) => { await loadBase(); setPlaceForm(null); placeForm.after(name); }} />}
      {showSetting && <SettingForm setting={base.setting} onClose={() => setShowSetting(false)} onSaved={async () => { await loadBase(); setShowSetting(false); }} />}
    </div>
  );
}

/* รายการใบสั่งซื้อ */
function PoList({ orders, range, setRange, loading, capped, onOpen, onNew }) {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [vendor, setVendor] = useState('');
  const base = useMemo(() => {
    const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return orders.filter((p) => {
      if (vendor && p.vendorId !== Number(vendor)) return false;
      if (!words.length) return true;
      const text = [p.no, p.vendor.name, p.shipTo, ...p.lines.map((l) => `${l.code} ${l.name}`)].join(' ').toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }, [orders, search, vendor]);
  const ordered = useMemo(() => [...new Map(orders.map((p) => [p.vendorId, p.vendor.name]))].sort((a, b) => a[1].localeCompare(b[1], 'th')), [orders]);
  const shown = base.filter(FILTERS.find(([k]) => k === status)[2]);
  const count = (k) => base.filter(FILTERS.find(([x]) => x === k)[2]).length;
  const spent = base.filter((p) => ORDERED.includes(p.status) && p.date >= range.from && p.date <= range.to).reduce((s, p) => s + p.total, 0);

  const exportExcel = () => {
    const rows = [['เลขที่', 'แก้ครั้งที่', 'วันที่', 'กำหนดส่ง', 'บริษัท', 'ส่งที่', 'สถานะ', 'รหัส', 'รายการ', 'จำนวน', 'สโตร์แก้', 'หน่วย', 'ราคา', 'รวม', 'ภาษี', 'ยอดสุทธิทั้งใบ']];
    shown.forEach((p) => p.lines.forEach((l, i) => rows.push([p.no, p.rev, p.date, p.due, p.vendor.name, p.shipTo, poStatusText(p),
      l.code, l.name, l.qty, l.storeQty ?? '', l.unit, l.price, lineAmount(l), VAT_TYPES[p.vat], i === 0 ? p.total : ''])));
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = [14, 8, 11, 11, 32, 12, 12, 12, 40, 9, 9, 9, 10, 12, 20, 14].map((wch) => ({ wch }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'ใบสั่งซื้อ');
    XLSX.writeFile(wb, `purchase_orders_${range.from}_${range.to}.xlsx`);
  };

  return (
    <>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[[`${count('approved')} ใบ`, 'รอจัดส่ง'], [`${count('partial')} ใบ`, 'ยังไม่ครบ'], [`${count('late')} ใบ`, 'เลยกำหนดส่ง', count('late') > 0], [money(spent), 'ยอดสั่งซื้อในช่วงนี้ (บาท)']].map(([n, t, red]) => (
          <Card key={t} className="p-4"><b className={`block text-lg tabular-nums ${red ? 'text-rose-600' : 'text-slate-900'}`}>{n}</b><span className="text-xs text-slate-500">{t}</span></Card>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px]"><Search size={16} className="absolute left-3 top-3 text-slate-400" />
          <input type="search" className={`${inputCls} pl-9`} placeholder="ค้นหาเลขใบ บริษัท รหัส หรือชื่อสินค้า" aria-label="ค้นหาใบสั่งซื้อ" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        <select className={`${inputCls} sm:!w-56`} aria-label="บริษัท" value={vendor} onChange={(e) => setVendor(e.target.value)}>
          <option value="">ทุกบริษัท</option>{ordered.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
        <div className="flex items-center gap-1.5 text-sm text-slate-500">
          <input type="date" aria-label="ตั้งแต่วันที่" className={`${inputCls} !w-36`} value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} />ถึง
          <input type="date" aria-label="ถึงวันที่" className={`${inputCls} !w-36`} value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} />
        </div>
        <Btn icon={Download} disabled={!shown.length} onClick={exportExcel}>Excel</Btn>
        <Btn kind="primary" icon={Plus} onClick={onNew}>เปิด PO</Btn>
      </div>
      <div className="flex flex-wrap gap-2">
        {FILTERS.map(([k, t]) => (
          <button key={k} type="button" aria-pressed={status === k} onClick={() => setStatus(k)}
            className={`px-3 py-1 rounded-full text-xs font-medium border ${status === k ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-600 border-slate-200 hover:border-slate-400'}`}>{t} {count(k)}</button>
        ))}
      </div>
      {capped && <p className="text-sm text-amber-700">ใบในช่วงนี้มีมากเกินไป แสดงเฉพาะใบล่าสุด เลือกช่วงวันที่ให้สั้นลงเพื่อดูครบ</p>}
      <Card className="overflow-x-auto">
        {loading ? <Loading /> : <PoTable orders={shown} onOpen={onOpen} empty={orders.length ? 'ไม่มีใบตามเงื่อนไขนี้' : 'ยังไม่มีใบสั่งซื้อในช่วงนี้'} />}
      </Card>
      <p className="text-xs text-slate-400">ใบที่ยังไม่จบ (ร่าง รอจัดส่ง ยังไม่ครบ) แสดงเสมอ แม้อยู่นอกช่วงวันที่</p>
    </>
  );
}

const SETTING_LABELS = [['name', 'ชื่อบริษัท'], ['address', 'ที่อยู่'], ['taxId', 'เลขประจำตัวผู้เสียภาษี'], ['phone', 'เบอร์โทร'], ['terms', 'ข้อความท้ายใบ (เงื่อนไข)']];
function SettingForm({ setting, onClose, onSaved }) {
  const [v, setV] = useState(setting);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true); setError('');
    try { await postPurchase('savePoSetting', v); toast.success('บันทึกหัวใบแล้ว'); await onSaved(); } catch (err) { setError(err.message); setSaving(false); }
  };
  return (
    <Modal title="ข้อมูลของเราที่ขึ้นหัวใบ PO" onClose={onClose} footer={<><Btn onClick={onClose}>ยกเลิก</Btn><Btn kind="primary" busy={saving} onClick={save}>บันทึก</Btn></>}>
      {SETTING_LABELS.map(([k, t]) => <Field key={k} label={t}><input className={inputCls} maxLength={500} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></Field>)}
      <ErrorBox>{error}</ErrorBox>
    </Modal>
  );
}
