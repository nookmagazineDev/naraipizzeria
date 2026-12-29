import React, { useMemo, useState } from 'react';
import { inputCls } from './ui';

/* ช่องเลือกบริษัทแบบพิมพ์ค้นหา (ชื่อ รหัส เลขผู้เสียภาษี) — รายชื่อมีหลายร้อยราย รายการแบบเลื่อนหาไม่ไหว */
export default function VendorPicker({ vendors, value, onChange, label, placeholder = 'พิมพ์ชื่อหรือรหัสบริษัท' }) {
  const [term, setTerm] = useState(null);      // null = ไม่ได้กำลังค้น โชว์ชื่อที่เลือกไว้
  const chosen = vendors.find((v) => v.id === value);
  const list = useMemo(() => {
    if (term === null) return [];
    const words = term.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return vendors.filter((v) => { const t = `${v.code} ${v.name} ${v.taxId}`.toLowerCase(); return words.every((w) => t.includes(w)); });
  }, [vendors, term]);
  const pick = (v) => { setTerm(null); onChange(v.id); };
  return (
    <div className="relative">
      <input role="combobox" aria-label={label} aria-expanded={term !== null} autoComplete="off" className={inputCls} placeholder={chosen?.name || placeholder}
        value={term ?? chosen?.name ?? ''} onFocus={() => setTerm('')} onBlur={() => setTerm(null)} onChange={(e) => setTerm(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); if (term?.trim() && list[0]) { pick(list[0]); e.currentTarget.blur(); } }
          if (e.key === 'Escape') { e.stopPropagation(); e.currentTarget.blur(); }
        }} />
      {term !== null && (
        // mousedown ไม่ให้ช่องเสียโฟกัสก่อน ไม่งั้นรายการหายไปก่อนที่คลิกจะถึงปุ่ม
        <div onMouseDown={(e) => e.preventDefault()} className="absolute z-20 left-0 right-0 mt-1 max-h-72 overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-lg divide-y divide-slate-50">
          {list.slice(0, 50).map((v) => (
            <button key={v.id} type="button" onClick={(e) => { pick(v); e.currentTarget.closest('.relative').querySelector('input').blur(); }} className="w-full px-3 py-2 text-left text-sm hover:bg-amber-50">
              <span className="text-slate-800">{v.name}</span><span className="block text-xs text-slate-400">{v.code}</span>
            </button>
          ))}
          {!list.length && <p className="p-4 text-sm text-slate-400 text-center">ไม่พบบริษัท</p>}
          {list.length > 50 && <p className="p-2 text-xs text-slate-400 text-center">มีอีก {list.length - 50} ราย พิมพ์เพิ่มเพื่อค้นหา</p>}
        </div>
      )}
    </div>
  );
}
