import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx-js-style';
import { VAT_TYPES } from '../../lib/purchaseCalc.mjs';
import { parseVendorRows } from '../../lib/vendorImport.mjs';
import { Btn, ErrorBox, Field, Modal, inputCls, postPurchase } from './ui';

const CHUNK = 200;
// ประเภทในรายงานของโปรแกรมบัญชี
const TYPE_LABEL = { TRD: 'เจ้าหนี้การค้า (TRD)', OHT: 'เจ้าหนี้อื่น (OHT)', '': 'ไม่ระบุประเภท' };

/* นำเข้าบริษัทจาก Excel — อ่านไฟล์ในเบราว์เซอร์ ให้ดูและเลือกก่อน แล้วค่อยส่งเฉพาะรายที่เลือก */
export default function VendorImport({ existing, onClose, onDone }) {
  const [file, setFile] = useState(null);      // { name, vendors, skipped }
  const [types, setTypes] = useState([]);
  const [off, setOff] = useState(() => new Set());      // รายที่ติ๊กออกเอง
  const [vat, setVat] = useState('ex');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [progress, setProgress] = useState(null);       // จำนวนที่ส่งไปแล้ว
  const [result, setResult] = useState(null);           // { saved, skipped }

  const read = async (f) => {
    setError(''); setFile(null); setOff(new Set());
    if (!f) return;
    try {
      const wb = XLSX.read(await f.arrayBuffer(), { codepage: 874 });
      const { vendors, skipped } = parseVendorRows(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' }));
      if (!vendors.length) throw new Error('ไม่พบรายชื่อบริษัทในไฟล์นี้');
      const codes = new Set(existing.map((v) => v.code.toUpperCase())); const names = new Set(existing.map((v) => v.name));
      const all = [...new Set(vendors.map((v) => v.type))];
      setFile({ name: f.name, skipped, vendors: vendors.map((v, i) => ({ ...v, i, has: codes.has(v.code.toUpperCase()) || names.has(v.name) })) });
      setTypes(all.includes('TRD') ? ['TRD'] : all);    // ใบ PO ใช้ซื้อของเข้า จึงเริ่มจากเจ้าหนี้การค้าก่อน
    } catch (err) { setError(`อ่านไฟล์ไม่ได้: ${err.message}`); }
  };
  const byType = useMemo(() => { const m = new Map(); for (const v of file?.vendors || []) m.set(v.type, (m.get(v.type) || 0) + 1); return [...m].sort((a, b) => b[1] - a[1]); }, [file]);
  const inType = useMemo(() => (file?.vendors || []).filter((v) => types.includes(v.type)), [file, types]);
  const picked = inType.filter((v) => !v.has && !off.has(v.i));
  const shown = useMemo(() => { const w = search.trim().toLowerCase().split(/\s+/).filter(Boolean); return inType.filter((v) => { const t = `${v.code} ${v.name}`.toLowerCase(); return w.every((x) => t.includes(x)); }); }, [inType, search]);
  const toggle = (i) => { const n = new Set(off); if (!n.delete(i)) n.add(i); setOff(n); };

  const run = async () => {
    setError(''); setProgress(0);
    const total = { saved: 0, skipped: [] };
    try {
      for (let i = 0; i < picked.length; i += CHUNK) {
        const vendors = picked.slice(i, i + CHUNK).map(({ i: _i, has: _has, type: _type, ...v }) => ({ ...v, vat, leadDays: 1 }));
        const r = await postPurchase('importPoVendors', { vendors });
        total.saved += r.saved; total.skipped.push(...r.skipped);
        setProgress(Math.min(picked.length, i + CHUNK));
      }
      setResult(total);
    } catch (err) {
      setError(`${err.message}${total.saved ? ` (นำเข้าไปแล้ว ${total.saved} ราย กดนำเข้าอีกครั้งได้ รายที่เข้าแล้วจะข้ามให้)` : ''}`);
      setProgress(null);
    }
    onDone();
  };
  const busy = progress !== null && !result;

  if (result) {
    return (
      <Modal title="นำเข้าเสร็จแล้ว" onClose={onClose} footer={<Btn kind="primary" onClick={onClose}>ปิด</Btn>}>
        <p className="text-sm">เพิ่มบริษัท <b>{result.saved.toLocaleString()}</b> ราย{result.skipped.length > 0 && ` ข้าม ${result.skipped.length} รายที่ซ้ำ`}</p>
        {result.skipped.length > 0 && <ul className="text-sm text-slate-600 space-y-1 max-h-60 overflow-y-auto">{result.skipped.map((s, i) => <li key={i}>{s.code} {s.name} · {s.why}</li>)}</ul>}
      </Modal>
    );
  }
  return (
    <Modal wide title="นำเข้าบริษัทจาก Excel" onClose={busy ? () => {} : onClose}
      footer={<><Btn disabled={busy} onClick={onClose}>ยกเลิก</Btn><Btn kind="primary" busy={busy} disabled={!picked.length} onClick={run}>{busy ? `กำลังนำเข้า ${progress}/${picked.length}` : `นำเข้า ${picked.length.toLocaleString()} ราย`}</Btn></>}>
      <Field label="ไฟล์ Excel ที่มีคอลัมน์รหัสและชื่อ (ใช้รายงาน “รายละเอียดผู้ขาย” จากโปรแกรมบัญชีได้เลย)">
        <input type="file" accept=".xls,.xlsx,.csv" disabled={busy} className={inputCls} onChange={(e) => read(e.target.files[0])} />
      </Field>
      <ErrorBox>{error}</ErrorBox>
      {file && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <fieldset className="text-sm space-y-1.5"><legend className="text-xs font-medium text-slate-500 mb-1">ประเภทที่จะนำเข้า</legend>
              {byType.map(([t, n]) => <label key={t} className="flex items-center gap-2"><input type="checkbox" disabled={busy} checked={types.includes(t)} onChange={() => setTypes(types.includes(t) ? types.filter((x) => x !== t) : [...types, t])} />{TYPE_LABEL[t] || t} {n.toLocaleString()} ราย</label>)}
            </fieldset>
            <Field label="ภาษีเริ่มต้นของทุกราย (ในไฟล์ไม่มีบอก แก้ทีหลังรายบริษัทได้)">
              <select className={inputCls} disabled={busy} value={vat} onChange={(e) => setVat(e.target.value)}>{Object.entries(VAT_TYPES).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
            </Field>
          </div>
          <input type="search" className={inputCls} placeholder="ค้นหาในรายชื่อ เพื่อติ๊กออกรายที่ไม่ใช้" aria-label="ค้นหาในรายชื่อที่จะนำเข้า" value={search} onChange={(e) => setSearch(e.target.value)} />
          <div className="border border-slate-200 rounded-xl max-h-72 overflow-y-auto divide-y divide-slate-100">
            {shown.map((v) => (
              <label key={v.i} className={`flex items-start gap-3 px-3 py-2 text-sm ${v.has ? 'opacity-50' : ''}`}>
                <input type="checkbox" className="mt-1" disabled={v.has || busy} checked={!v.has && !off.has(v.i)} onChange={() => toggle(v.i)} />
                <span className="min-w-0"><span className="text-slate-800">{v.name}</span>{v.has && <b className="font-medium"> · มีแล้ว</b>}
                  <span className="block text-xs text-slate-400 break-words">{[v.code, v.phone, v.creditDays ? `เครดิต ${v.creditDays} วัน` : '', v.address].filter(Boolean).join(' · ')}</span></span>
              </label>
            ))}
            {!shown.length && <p className="p-6 text-center text-sm text-slate-400">ไม่มีรายชื่อตามที่เลือก</p>}
          </div>
          {file.skipped > 0 && <p className="text-xs text-slate-500">มี {file.skipped} แถวที่มีรหัสแต่ไม่มีชื่อ จึงข้ามไป</p>}
        </>
      )}
    </Modal>
  );
}
