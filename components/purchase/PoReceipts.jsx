import React, { forwardRef, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Pencil, Printer, Search } from 'lucide-react';
import toast from 'react-hot-toast';
import { dateLabel } from '../../lib/thaiDate';
import { RECEIPT_STATUS, calcPo, lineAmount, stockNote } from '../../lib/purchaseCalc.mjs';
import { PAPER_CSS, printPaper } from './PoPaper';
import { Btn, Card, ErrorBox, Field, LinkBtn, Loading, Modal, Timeline, getPurchase, inputCls, money, monthStart, postPurchase, priceText, qtyText, todayIso } from './ui';

/* ใบรับของ — สโตร์เป็นคนรับและยกเลิก (เว็บสโตร์) ฝั่งออฟฟิศยืนยัน หรือแก้ยอดแล้วยืนยัน ยอดถึงเข้าสต๊อก */

const PILL = { check: 'bg-amber-100 text-amber-800', ok: 'bg-emerald-100 text-emerald-800', void: 'bg-rose-50 text-rose-600' };
export const ReceiptPill = ({ status }) => (
  <span className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-semibold whitespace-nowrap ${PILL[status]}`}>{RECEIPT_STATUS[status]}</span>
);

export function ReceiptTable({ receipts, hideVendor = false, onOpen, empty = 'ยังไม่มีใบรับของ' }) {
  if (!receipts.length) return <p className="p-10 text-center text-sm text-slate-400">{empty}</p>;
  return (
    <table className="text-sm">
      <thead className="text-xs text-slate-500 bg-slate-50"><tr>
        <th className="px-4 py-3 text-left font-medium">เลขที่</th>
        {!hideVendor && <th className="px-4 py-3 text-left font-medium hidden md:table-cell">รับจาก</th>}
        <th className="px-4 py-3 text-left font-medium hidden sm:table-cell">อ้างอิง</th><th className="px-4 py-3 text-left font-medium hidden lg:table-cell">เข้าที่</th>
        <th className="px-4 py-3 text-right font-medium">มูลค่า (บาท)</th><th className="px-4 py-3 text-left font-medium">สถานะ</th>
      </tr></thead>
      <tbody className="divide-y divide-slate-50">
        {receipts.map((g) => (
          <tr key={g.id} className="hover:bg-amber-50/50 cursor-pointer" onClick={() => onOpen(g.id)}>
            <td className="px-4 py-3 align-top"><LinkBtn className="font-semibold whitespace-nowrap">{g.no}</LinkBtn><div className="text-xs text-slate-400">{dateLabel(g.date)}</div>
              {!hideVendor && <div className="text-xs text-slate-600 md:hidden">{g.vendorName}</div>}</td>
            {!hideVendor && <td className="px-4 py-3 align-top hidden md:table-cell">{g.vendorName}<div className="text-xs text-slate-400">{g.lines.length} รายการ</div></td>}
            <td className="px-4 py-3 align-top hidden sm:table-cell">{g.poNo || 'ไม่มีใบ PO'}{g.inv && <div className="text-xs text-slate-400">ใบส่งของ {g.inv}</div>}</td>
            <td className="px-4 py-3 align-top hidden lg:table-cell">{g.dest}</td>
            <td className="px-4 py-3 align-top text-right tabular-nums"><b>{money(g.total)}</b></td>
            <td className="px-4 py-3 align-top"><ReceiptPill status={g.status} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const FILTERS = [
  ['', 'ทั้งหมด', () => true], ['check', 'รอตรวจ', (g) => g.status === 'check'], ['po', 'มีใบ PO', (g) => g.kind === 'po'],
  ['direct', 'ไม่มีใบ PO', (g) => g.kind === 'direct'], ['void', 'ยกเลิก', (g) => g.status === 'void'],
];

export default function PoReceipts({ onOpen }) {
  const [range, setRange] = useState({ from: monthStart(1), to: todayIso() });
  const [receipts, setReceipts] = useState(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('');
  useEffect(() => {
    if (!range.from || !range.to) return undefined;
    let live = true;
    setError('');
    getPurchase({ view: 'receipts', ...range }).then((d) => { if (live) setReceipts(d.receipts); }).catch((err) => { if (live) { setError(err.message); setReceipts([]); } });
    return () => { live = false; };
  }, [range]);
  const base = useMemo(() => {
    const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return (receipts || []).filter((g) => {
      const text = [g.no, g.poNo, g.inv, g.vendorName, ...g.lines.map((l) => `${l.code} ${l.name}`)].join(' ').toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }, [receipts, search]);
  const test = FILTERS.find(([k]) => k === filter)[2];

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-500">สโตร์เป็นคนรับของในเว็บสโตร์ ใบที่จำนวนหรือราคาไม่ตรงกับใบ PO หรือรับโดยไม่มีใบ PO จะขึ้น “รอตรวจ” ให้ออฟฟิศยืนยันหรือแก้ไขก่อน ยอดถึงเข้าสต๊อก</p>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px]"><Search size={16} className="absolute left-3 top-3 text-slate-400" />
          <input type="search" className={`${inputCls} pl-9`} placeholder="ค้นหาเลขใบรับ ใบ PO ใบส่งของ บริษัท หรือสินค้า" aria-label="ค้นหาใบรับของ" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        <div className="flex items-center gap-1.5 text-sm text-slate-500">
          <input type="date" aria-label="รับตั้งแต่วันที่" className={`${inputCls} !w-36`} value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} />ถึง
          <input type="date" aria-label="รับถึงวันที่" className={`${inputCls} !w-36`} value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} />
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {FILTERS.map(([k, t, fn]) => (
          <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}
            className={`px-3 py-1 rounded-full text-xs font-medium border ${filter === k ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-600 border-slate-200 hover:border-slate-400'}`}>{t} {base.filter(fn).length}</button>
        ))}
      </div>
      <ErrorBox>{error}</ErrorBox>
      <Card className="overflow-x-auto">{receipts ? <ReceiptTable receipts={base.filter(test)} onOpen={onOpen} empty={receipts.length ? 'ไม่มีใบรับตามเงื่อนไขนี้' : 'ยังไม่มีใบรับของในช่วงนี้'} /> : <Loading />}</Card>
    </div>
  );
}

/** สิ่งที่ออฟฟิศต้องดูในใบรับ — เทียบกับใบ PO ณ ตอนรับ */
function findings(g) {
  const t = [];
  if (g.kind === 'direct') t.push(`รับโดยไม่มีใบ PO: ${g.why}`);
  for (const l of g.lines) {
    if (g.kind === 'po' && !l.inPo) t.push(`${l.name} ไม่มีในใบ PO`);
    if (l.inPo && l.qty !== l.remQty) t.push(`${l.name} ค้างรับ ${qtyText(l.remQty)} รับจริง ${qtyText(l.qty)} ${l.unit}${l.why ? ` (${l.why})` : ''}`);
    if (l.storeQty !== null && l.storeQty !== l.ordQty) t.push(`${l.name} ออฟฟิศสั่ง ${qtyText(l.ordQty)} สโตร์แก้เป็น ${qtyText(l.storeQty)} ${l.unit}`);
    if (l.poPrice !== null && l.poPrice !== l.price) t.push(`${l.name} ราคา ${priceText(l.price)} ใบ PO ${priceText(l.poPrice)}`);
    if (!l.price) t.push(`${l.name} ยังไม่มีราคา`);
  }
  if (g.invTotal !== null && Math.abs(g.invTotal - g.total) >= 1) t.push(`ใบกำกับ ${money(g.invTotal)} ต่างจากมูลค่าที่รับ ${money(g.total)}`);
  return t;
}

export function ReceiptDetail({ id, setting, onBack, onPo, onVendor, onChanged }) {
  const [data, setData] = useState(null);     // { receipt, log }
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const paper = useRef(null);
  const load = useCallback(() => getPurchase({ view: 'receipt', id }).then(setData), [id]);
  useEffect(() => { load().catch((err) => setError(err.message)); }, [load]);
  if (!data) return <div className="space-y-4"><Btn icon={ArrowLeft} onClick={onBack}>กลับ</Btn>{error ? <ErrorBox>{error}</ErrorBox> : <Loading />}</div>;
  const { receipt: g, log } = data;
  const list = findings(g);
  const check = async () => {
    setBusy(true); setError('');
    try { await postPurchase('checkReceipt', { id: g.id, ver: g.ver }); toast.success(`${g.no} ยืนยันแล้ว`); onChanged(); } catch (err) { setError(err.message); }
    await load().catch(() => {});
    setBusy(false);
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3"><Btn icon={ArrowLeft} onClick={onBack}>กลับ</Btn><h2 className="text-lg font-bold text-slate-800">{g.no}</h2><ReceiptPill status={g.status} /></div>
      <div className="flex flex-wrap gap-2">
        {g.status === 'check' && <Btn kind="primary" busy={busy} onClick={check}>ยืนยันใบรับ</Btn>}
        {g.status !== 'void' && <Btn icon={Pencil} disabled={busy} onClick={() => setEditing(true)}>{g.status === 'check' ? 'แก้ไขแล้วยืนยัน' : 'แก้ไข'}</Btn>}
        <Btn icon={Printer} onClick={() => printPaper(paper.current, `${g.no} ${g.vendorName}`)}>พิมพ์ / บันทึก PDF</Btn>
        {g.poId && <Btn onClick={() => onPo(g.poId)}>ดูใบ {g.poNo}</Btn>}
      </div>
      <ErrorBox>{error}</ErrorBox>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px] items-start">
        <div className="overflow-x-auto border border-slate-200 rounded-lg shadow-sm bg-white max-w-[820px]"><ReceiptPaper ref={paper} g={g} setting={setting} /></div>
        <div className="space-y-4 min-w-0">
          <Card className={`p-4 text-sm ${g.status === 'ok' ? 'text-emerald-700' : 'text-slate-600'}`}>{stockNote(g)}</Card>
          {list.length > 0 && (
            <Card className="p-4 space-y-2 text-sm"><h3 className="font-bold text-slate-800">จุดที่ต้องดู</h3>
              <ul className="space-y-1.5 text-slate-700 list-disc pl-4">{list.map((t) => <li key={t} className="break-words">{t}</li>)}</ul>
              {g.status === 'check' && g.vendorId && g.lines.some((l) => !l.inPo && l.price > 0) && <p className="text-xs text-slate-500">พอยืนยัน ราคาของรายการที่ไม่มีในใบ PO จะถูกจำเป็นราคาซื้อปัจจุบัน</p>}
            </Card>
          )}
          {g.vendorId && <Card className="p-4"><LinkBtn className="text-sm" onClick={() => onVendor(g.vendorId)}>ดูประวัติ {g.vendorName}</LinkBtn></Card>}
          <Card className="p-4 space-y-3"><h3 className="font-bold text-slate-800">ประวัติของใบนี้</h3><Timeline log={log} /></Card>
        </div>
      </div>
      {editing && <EditReceipt g={g} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); toast.success(`แก้ไขและยืนยัน ${g.no} แล้ว`); load().catch((err) => setError(err.message)); onChanged(); }} />}
    </div>
  );
}

/* แก้จำนวน/ราคาที่รับจริง — บันทึกแล้วใบเป็น "เรียบร้อย" และสต๊อกเปลี่ยนตามทันที */
function EditReceipt({ g, onClose, onSaved }) {
  const [lines, setLines] = useState(() => g.lines.map((l) => ({ ...l, qty: String(l.qty), price: String(l.price) })));
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (seq, patch) => setLines(lines.map((l) => (l.seq === seq ? { ...l, ...patch } : l)));
  const changed = lines.some((l, i) => Number(l.qty) !== g.lines[i].qty || Number(l.price) !== g.lines[i].price || l.qty === '' || l.price === '');
  const save = async () => {
    setSaving(true); setError('');
    try {
      await postPurchase('checkReceipt', { id: g.id, ver: g.ver, note, lines: lines.map(({ seq, qty, price }) => ({ seq, qty, price })) });
      onSaved();
    } catch (err) { setError(err.message); setSaving(false); }
  };
  return (
    <Modal wide title={`แก้ไขใบรับ ${g.no}`} onClose={onClose}
      footer={<><Btn onClick={onClose}>ยกเลิก</Btn><Btn kind="primary" busy={saving} disabled={!changed || !note.trim()} onClick={save}>บันทึกและยืนยัน</Btn></>}>
      <p className="text-sm text-slate-600">แก้ให้ตรงกับของที่ได้จริง ใส่ 0 ถ้ารายการนั้นไม่ได้มา ยอดในใบ PO และสต๊อกจะเปลี่ยนตาม</p>
      <div className="divide-y divide-slate-100">
        {lines.map((l, i) => (
          <div key={l.seq} className="py-3 grid grid-cols-2 sm:grid-cols-[minmax(0,1fr)_120px_130px] gap-3 items-end text-sm">
            <div className="col-span-2 sm:col-span-1 min-w-0"><div className="text-slate-800 break-words">{l.name}</div><div className="text-xs text-slate-400">{l.code}{l.conv !== 1 && ` · 1 ${l.unit} = ${qtyText(l.conv)} ${l.stockUnit}`} · สโตร์รับ {qtyText(g.lines[i].qty)} {l.unit}</div></div>
            <Field label={`รับจริง (${l.unit})`}><input type="number" min="0" step="any" inputMode="decimal" className={`${inputCls} text-right`} aria-label={`รับจริง ${l.name}`} value={l.qty} onChange={(e) => set(l.seq, { qty: e.target.value })} /></Field>
            <Field label={`ราคา/${l.unit}`}><input type="number" min="0" step="any" inputMode="decimal" className={`${inputCls} text-right`} aria-label={`ราคา ${l.name}`} value={l.price} onChange={(e) => set(l.seq, { price: e.target.value })} /></Field>
          </div>
        ))}
      </div>
      <Field label="เหตุผลที่แก้"><input className={inputCls} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <ErrorBox>{error}</ErrorBox>
    </Modal>
  );
}

const ReceiptPaper = forwardRef(function ReceiptPaper({ g, setting }, ref) {
  const c = calcPo(g);
  const po = g.kind === 'po';
  return (
    <div ref={ref}>
      <style dangerouslySetInnerHTML={{ __html: PAPER_CSS }} />
      <div className="po-paper" data-no-table-enhance>
        {g.status === 'void' && <div className="stamp">ยกเลิก</div>}
        <div className="two hd"><div><h3>{setting.name}</h3>{setting.address && <div>{setting.address}</div>}</div><div><h2>ใบรับของ</h2><div className="r">Goods Receipt</div></div></div>
        <div className="two">
          <div><b>รับจาก</b><div><b>{g.vendorName}</b></div>{g.why && <div><b>ไม่มีใบ PO</b> {g.why}</div>}</div>
          <dl><dt>เลขที่</dt><dd><b>{g.no}</b></dd><dt>วันที่รับ</dt><dd>{dateLabel(g.date)}</dd><dt>ใบ PO</dt><dd>{g.poNo || '-'}</dd><dt>ใบส่งของ</dt><dd>{g.inv || '-'}</dd><dt>เข้าที่</dt><dd>{g.dest}</dd></dl>
        </div>
        <table>
          <thead><tr><th>#</th><th>รหัส</th><th>รายการ</th>{po && <th>ค้าง</th>}<th>รับจริง</th><th>หน่วย</th><th>หน่วยสต๊อก</th><th>ราคา</th><th>รวม</th></tr></thead>
          <tbody>{g.lines.map((l) => (
            <tr key={l.seq}><td className="c">{l.seq}</td><td className="n">{l.code}</td>
              <td>{l.name}{po && !l.inPo && <div><b>ไม่มีในใบ PO</b></div>}{l.why && <div><b>{l.why}</b></div>}</td>
              {po && <td className="r n">{l.inPo ? qtyText(l.remQty) : '-'}</td>}<td className="r n"><b>{qtyText(l.qty)}</b></td><td className="c">{l.unit}</td>
              <td className="r">{qtyText(l.qty * l.conv)} {l.stockUnit}</td><td className="r n">{l.price ? priceText(l.price) : '-'}</td><td className="r n">{money(lineAmount(l))}</td></tr>
          ))}</tbody>
        </table>
        <div className="keep">
          <div className="two"><div>{g.note && <><b>หมายเหตุ</b> {g.note}</>}</div>
            <div className="sum"><span>รวมเงิน</span><span className="r">{money(c.sub)}</span>
              {g.disc > 0 && <><span>ส่วนลดท้ายใบ</span><span className="r">{money(g.disc)}</span></>}
              {g.vat !== 'none' && <><span>VAT 7%{g.vat === 'in' ? ' (รวมในราคาแล้ว)' : ''}</span><span className="r">{money(c.vat)}</span></>}
              <b>ยอดสุทธิ</b><b className="r">{money(c.total)}</b>{g.invTotal !== null && <><span>ยอดตามใบกำกับ</span><span className="r">{money(g.invTotal)}</span></>}</div></div>
          <div className="sig"><div>ผู้ส่งของ</div><div>ผู้รับของ{g.createdBy && <><br />{g.createdBy}</>}</div><div>ผู้ตรวจ{g.checkedBy && <><br />{g.checkedBy}</>}</div></div>
        </div>
      </div>
    </div>
  );
});
