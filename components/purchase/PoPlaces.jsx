import React, { useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { PLACE_STOCK } from '../../lib/purchaseCalc.mjs';
import { Btn, Card, ErrorBox, Field, Modal, inputCls, postPurchase } from './ui';

/* สถานที่จัดส่ง — ตั้งชื่อเองได้ ใช้เลือกตอนเปิด PO และตอนสโตร์รับของ (กติกาอยู่ที่ lib/placeSql.mjs) */
export default function PoPlaces({ places, onChanged }) {
  const [form, setForm] = useState(null);      // {} = เพิ่มใหม่ · สถานที่ = แก้
  const [busy, setBusy] = useState('');        // `${step}${id}`
  const [error, setError] = useState('');
  const step = async (p, name) => {
    setBusy(`${name}${p.id}`); setError('');
    try {
      await postPurchase('stepPoPlace', { id: p.id, step: name });
      if (name === 'remove') {
        toast((t) => <span className="flex items-center gap-3 text-sm">ลบ {p.name} แล้ว<Btn onClick={() => { toast.dismiss(t.id); step(p, 'restore'); }}>เอากลับมา</Btn></span>, { duration: 8000 });
      } else toast.success(name === 'default' ? `${p.name} เป็นค่าเริ่มต้นแล้ว` : `เอา ${p.name} กลับมาแล้ว`);
      await onChanged();
    } catch (err) { setError(err.message); }
    setBusy('');
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500 flex-1 min-w-[220px]">เลือกตอนเปิด PO แล้วที่อยู่จะพิมพ์ในใบให้ผู้ขาย แก้หรือลบที่นี่ ใบที่เปิดไปแล้วยังใช้ที่อยู่เดิม</p>
        <Btn kind="primary" icon={Plus} onClick={() => setForm({})}>เพิ่มสถานที่</Btn>
      </div>
      <ErrorBox>{error}</ErrorBox>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {places.map((p) => (
          <Card key={p.name} className="p-4 flex flex-col gap-1 text-sm">
            <h3 className="font-bold text-base text-slate-800 break-words">{p.name}{p.isDefault && <span className="ml-2 inline-block px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 whitespace-nowrap">ค่าเริ่มต้น</span>}</h3>
            {p.address ? <p className="text-slate-700 break-words">{p.address}</p> : <p className="text-amber-700">ยังไม่ได้ใส่ที่อยู่ ในใบจะขึ้นแค่ชื่อ</p>}
            {p.contact && <p className="text-slate-500 break-words">ผู้รับ {p.contact}</p>}
            <p className="text-slate-500">{p.stock === 'no' ? 'รับแล้วไม่บวกสต๊อก' : `รับแล้วเข้าสต๊อก${PLACE_STOCK[p.stock]}`}</p>
            <div className="flex flex-wrap gap-2 mt-auto pt-2">
              <Btn icon={Pencil} onClick={() => setForm(p)}>แก้ไข</Btn>
              {/* id 0 = ค่าตั้งต้นที่ยังไม่ได้ลงฐาน บันทึกครั้งแรกแล้วปุ่มจะขึ้น */}
              {!p.isDefault && p.id > 0 && <>
                <Btn busy={busy === `default${p.id}`} disabled={Boolean(busy)} onClick={() => step(p, 'default')}>ตั้งเป็นค่าเริ่มต้น</Btn>
                <Btn kind="danger" icon={Trash2} busy={busy === `remove${p.id}`} disabled={Boolean(busy)} onClick={() => step(p, 'remove')}>ลบ</Btn>
              </>}
            </div>
          </Card>
        ))}
      </div>
      {form && <PlaceForm place={form.name ? form : null} onClose={() => setForm(null)} onSaved={async () => { await onChanged(); setForm(null); }} />}
    </div>
  );
}

export function PlaceForm({ place = null, onClose, onSaved }) {
  const [v, setV] = useState(() => ({ name: place?.name || '', address: place?.address || '', contact: place?.contact || '', stock: place?.stock || 'no' }));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const save = async (e) => {
    e.preventDefault();
    setSaving(true); setError('');
    try {
      const res = await postPurchase('savePoPlace', { ...v, ...(place && { id: place.id, ver: place.ver, was: place.name }) });
      toast.success(`บันทึก ${res.name} แล้ว`);
      await onSaved(res.name);
    } catch (err) { setError(err.message); setSaving(false); }
  };
  const on = (k) => ({ value: v[k], onChange: (e) => setV({ ...v, [k]: e.target.value }) });
  return (
    <Modal title={place ? `แก้ไข ${place.name}` : 'เพิ่มสถานที่จัดส่ง'} onClose={onClose}
      footer={<><Btn onClick={onClose}>ยกเลิก</Btn><Btn kind="primary" type="submit" form="po-place-form" busy={saving}>บันทึก</Btn></>}>
      <form id="po-place-form" onSubmit={save} className="space-y-4">
        <Field label="ชื่อที่ใช้เรียก"><input autoFocus className={inputCls} maxLength={60} placeholder="เช่น คลังบางนา" {...on('name')} /></Field>
        <Field label="ที่อยู่ที่พิมพ์ในใบ PO"><textarea rows={2} className={inputCls} maxLength={300} {...on('address')} /></Field>
        <Field label="ผู้รับและเบอร์โทร (ถ้ามี)"><input className={inputCls} maxLength={100} {...on('contact')} /></Field>
        <Field label="ของที่รับที่นี่เข้าสต๊อกไหน"><select className={inputCls} {...on('stock')}>{Object.entries(PLACE_STOCK).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></Field>
        <ErrorBox>{error}</ErrorBox>
      </form>
    </Modal>
  );
}
