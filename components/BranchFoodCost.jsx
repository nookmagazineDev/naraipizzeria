import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Loader2, AlertCircle, Download, X, ChevronRight, ChevronLeft, Info, FileText, Package,
} from 'lucide-react';
import * as XLSX from 'xlsx-js-style';
import { FOOD_COST_CATS, foodCostCatOf } from '../lib/foodCostCats';
import { fetchDailySales } from '../lib/laborSales';
import { exportTableXlsx } from '../lib/exportTable';

/*
 * NARAI OFFICE — ACC → ต้นทุนใบเบิกสาขา
 *
 * ข้อมูลชุดเดียวกับส่วน "Cost" ในหน้าสรุปกำไร / ขาดทุนของแดชบอร์ดสาขา แต่ดูได้ทุกสาขาพร้อมกัน
 *   Total Food Cost = ต้นทุนจากใบเบิก + รายจ่ายจาก Supplier + ยอดยกมาเดือนที่แล้ว − ยอดมูลค่าสตอคปัจจุบัน
 *
 *   /api/food-cost         ยอดรวมต่อสาขา (แยกหมวด) + สต๊อก/Supplier — ทั้งหน้า
 *   /api/food-cost?branch= แนบรายการสต๊อก/Supplier ของสาขาที่กดดู
 *   /api/withdrawals       ใบเบิกทีละใบของสาขาที่กดดู (ใบเบิกรายใบ / รายการที่เบิก → ประวัติเบิก)
 *   lib/laborSales.js      ยอดขายก่อน VAT ต่อสาขา (ไว้คิด % ของยอดขาย) — ดึงต่อท้ายเพราะช้ากว่า
 */

const baht = (n) =>
  '฿' + (Number(n) || 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = (n) => (Number(n) || 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const int = (n) => Math.round(Number(n) || 0).toLocaleString('th-TH');
const qtyFmt = (n) => (Number(n) || 0).toLocaleString('th-TH', { maximumFractionDigits: 2 });
const pctOf = (v, base) => (base > 0 ? `${((v / base) * 100).toFixed(2)}%` : '—');
const ymd = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function quickRange(key) {
  const t = new Date();
  if (key === 'last') {
    const e = new Date(t.getFullYear(), t.getMonth(), 0);
    return [ymd(new Date(e.getFullYear(), e.getMonth(), 1)), ymd(e)];
  }
  return [ymd(new Date(t.getFullYear(), t.getMonth(), 1)), ymd(t)]; // month
}
const QUICK = [{ key: 'month', label: 'เดือนนี้' }, { key: 'last', label: 'เดือนที่แล้ว' }];

const stockTag = (date, source, empty = '') =>
  (date ? ` (${source === 'closing' ? 'ปิดรอบ' : 'นับ'} ${date})` : empty);

const TH = 'px-3 py-2 text-xs font-semibold text-slate-500 bg-slate-50 border-b border-slate-200 whitespace-nowrap text-right';
const TD = 'px-3 py-2 border-b border-slate-100 whitespace-nowrap text-right font-mono tabular-nums';

const Chip = ({ on, children, ...p }) => (
  <button type="button" {...p}
    className={`px-3 py-1.5 rounded-full text-sm border transition-colors ${
      on ? 'bg-amber-500 border-amber-500 text-white' : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'}`}>
    {children}
  </button>
);

const Kpi = ({ label, value, sub, tone = 'text-rose-600' }) => (
  <div className="rounded-xl p-4 border bg-white border-slate-200">
    <div className="text-xs font-semibold text-slate-500">{label}</div>
    <div className={`text-xl md:text-2xl font-bold mt-1 font-mono tabular-nums ${tone}`}>{value}</div>
    {sub && <div className="text-xs text-slate-400 mt-0.5">{sub}</div>}
  </div>
);

/** Modal ตารางทั่วไป (รายการในหมวด / ประวัติเบิก / สต๊อก / Supplier) */
function TableModal({ title, subtitle, cols, rows, onRow, foot, extraExport, onBack, onClose }) {
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-900/60" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-3xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}>
        <div className="px-5 py-3 bg-slate-800 text-white flex items-center justify-between">
          <div className="min-w-0 flex items-center gap-2">
            {onBack && (
              <button onClick={onBack} className="p-1 rounded hover:bg-slate-700 shrink-0" title="ย้อนกลับ"><ChevronLeft size={18} /></button>
            )}
            <div className="min-w-0">
              <h3 className="font-bold truncate">{title}</h3>
              {subtitle && <p className="text-xs text-slate-300">{subtitle}</p>}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {extraExport && rows.length > 0 && (
              <button onClick={extraExport.onClick}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-400 text-emerald-300 text-xs font-semibold hover:bg-emerald-500/20"
                title={extraExport.title || ''}>
                <Download size={14} /> {extraExport.label}
              </button>
            )}
            {rows.length > 0 && (
              <button
                onClick={() => exportTableXlsx({ title, subtitle, cols: cols.map((c) => ({ ...c, right: !c.left })), rows, foot })}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-400 text-emerald-300 text-xs font-semibold hover:bg-emerald-500/20"
                title="ส่งออกหน้านี้เป็น Excel">
                <Download size={14} /> Excel
              </button>
            )}
            <button onClick={onClose} className="p-1 rounded hover:bg-slate-700"><X size={18} /></button>
          </div>
        </div>
        <div className="flex-1 overflow-auto">
          {rows.length === 0 ? (
            <div className="py-16 text-center text-slate-400 text-sm">ไม่มีรายการ</div>
          ) : (
            <table className="w-full text-sm border-collapse">
              <thead className="sticky top-0">
                <tr>{cols.map((c) => <th key={c.label} className={`${TH} ${c.left ? '!text-left' : ''}`}>{c.label}</th>)}</tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} onClick={onRow ? () => onRow(r) : undefined}
                    className={onRow ? 'cursor-pointer hover:bg-amber-50' : ''}>
                    {cols.map((c) => (
                      <td key={c.label} className={`${TD} ${c.left ? '!text-left !font-sans' : ''} ${c.cls || ''}`}>{c.cell ? c.cell(r) : c.render(r)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
              {foot && (
                <tfoot className="sticky bottom-0 bg-slate-50 font-bold">
                  <tr>{cols.map((c, i) => <td key={c.label} className={`${TD} ${c.left ? '!text-left !font-sans' : ''}`}>{foot[i] ?? ''}</td>)}</tr>
                </tfoot>
              )}
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

/** เลขที่ใบเบิกแบบกดได้ (ไม่มี onClick = ให้แถวเป็นตัวกดแทน) */
const DocLink = ({ label, onClick }) => (
  <button type="button"
    onClick={onClick ? (e) => { e.stopPropagation(); onClick(); } : undefined}
    className="text-blue-600 hover:underline font-mono">
    {label}
  </button>
);

/** แถวหนึ่งในตาราง Cost ของรายละเอียดสาขา */
const CostRow = ({ label, value, pct, onClick, bold, tone = 'text-rose-600', indent }) => (
  <tr onClick={onClick} className={`${onClick ? 'cursor-pointer hover:bg-rose-50/50' : ''} ${bold ? 'bg-slate-50 font-bold' : ''}`}>
    <td className={`px-3 py-2 border-b border-slate-100 text-sm ${indent ? 'pl-7' : ''}`}>
      {onClick && <ChevronRight size={14} className="inline mr-1 text-slate-400" />}
      {label}
    </td>
    <td className={`px-3 py-2 border-b border-slate-100 text-right font-mono tabular-nums ${tone}`}>{baht(value)}</td>
    <td className="px-3 py-2 border-b border-slate-100 text-right font-mono text-xs text-slate-400 w-20">{pct}</td>
  </tr>
);

export default function BranchFoodCost() {
  const [range, setRange] = useState(() => quickRange('month'));
  const [quick, setQuick] = useState('month');
  const [data, setData] = useState(null);        // คำตอบของ /api/food-cost
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [sales, setSales] = useState(null);      // { byOutlet, total } | null
  const [salesNote, setSalesNote] = useState('');

  const [selected, setSelected] = useState('');  // รหัสสาขาที่กดดูรายละเอียด
  const [popupOpen, setPopupOpen] = useState(false);
  const [itemQ, setItemQ] = useState('');          // ค้นหาในรายการที่เบิก // ป๊อปอัพรายละเอียดสาขา (ปิดแล้วกดสาขาเดิมซ้ำ ไม่ต้องดึงใหม่)
  const [detail, setDetail] = useState(null);    // { code, lines, stock }
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  // modal ซ้อนกันได้ (รายการในหมวด → ประวัติเบิก → ใบเบิก) ปุ่ม ← ย้อนกลับไปชั้นก่อน
  const [modals, setModals] = useState([]);
  const setModal = (m) => setModals((st) => [...st, m]);
  const modal = modals[modals.length - 1] || null;

  const load = useCallback(async (from, to) => {
    if (!from || !to) return;
    if (from > to) { setError('วันที่เริ่มต้นต้องไม่เกินวันที่สิ้นสุด'); return; }
    setLoading(true);
    setError('');
    setSales(null);
    setSelected('');
    setPopupOpen(false);
    setDetail(null);
    try {
      const r = await fetch(`/api/food-cost?start=${from}&end=${to}`);
      const res = await r.json();
      if (res.status !== 'success') throw new Error(res.message || 'โหลดข้อมูลไม่สำเร็จ');
      setData(res);
      // ยอดขายก่อน VAT ต่อสาขา — ไว้คิด % (ช้ากว่าเพราะต้องดึงบิล+รายการ ทีละ 5 วัน จึงดึงต่อท้าย)
      const codeOfOutlet = Object.fromEntries((res.branches || []).filter((b) => b.outletId).map((b) => [String(b.outletId), b.code]));
      setSalesNote('กำลังดึงยอดขาย…');
      fetchDailySales({ start: from, end: to, codeOfOutlet, onProgress: (t) => setSalesNote(t) })
        .then((s) => { setSales({ byOutlet: s.beforeVatByOutlet || {}, total: s.beforeVat }); setSalesNote(''); })
        .catch((e) => setSalesNote(`ดึงยอดขายไม่สำเร็จ (${e.message}) — ไม่แสดง % ของยอดขาย`));
    } catch (e) {
      setError(e.message);
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(...quickRange('month')); }, [load]);

  const pickQuick = (key) => {
    const r = quickRange(key);
    setQuick(key);
    setRange(r);
    load(...r);
  };

  const rows = data?.branches || [];
  const salesOf = (b) => (sales ? Number(sales.byOutlet[String(b.outletId)] || 0) : 0);

  const total = useMemo(() => {
    const t = { withdraw: 0, sup: 0, supCount: 0, prevStock: 0, curStock: 0, foodCost: 0, sales: 0, cats: {} };
    FOOD_COST_CATS.forEach((c) => { t.cats[c.key] = 0; });
    rows.forEach((b) => {
      ['withdraw', 'sup', 'supCount', 'prevStock', 'curStock', 'foodCost'].forEach((k) => { t[k] += Number(b[k]) || 0; });
      FOOD_COST_CATS.forEach((c) => { t.cats[c.key] += Number(b.cats?.[c.key]) || 0; });
      t.sales += salesOf(b);
    });
    return t;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, sales]);

  /* ── รายละเอียดสาขา ── */
  const openBranch = async (b) => {
    setPopupOpen(true);
    if (selected === b.code && (detail || detailLoading)) return;
    setSelected(b.code);
    setItemQ('');
    setDetail(null);
    setDetailError('');
    setDetailLoading(true);
    const [from, to] = [data.start, data.end];
    try {
      const qs = new URLSearchParams({ branch: b.code, startDate: from, endDate: to });
      if (b.outletId) qs.set('outletId', b.outletId);
      const [w, s] = await Promise.all([
        fetch(`/api/withdrawals?${qs}`).then((r) => r.json()),
        fetch(`/api/food-cost?start=${from}&end=${to}&branch=${encodeURIComponent(b.code)}`).then((r) => r.json()),
      ]);
      if (w.status !== 'success') throw new Error(w.message || 'ดึงใบเบิกไม่สำเร็จ');
      const lines = [];
      for (const doc of w.data || []) {
        for (const it of doc.items || []) {
          lines.push({
            itemCode: String(it.itemCode || ''), itemName: it.itemName || '-', qty: Number(it.qty) || 0,
            unit: it.unit || '', unitPrice: Number(it.unitPrice) || 0, amount: Number(it.amount) || 0,
            docDate: doc.docDate || '', invNo: doc.invNo || doc.docNo || '', docKey: doc.invNo || `DOC-${doc.docNo}`,
            cat: foodCostCatOf(it.itemCode),
          });
        }
      }
      // ใบเบิกรายใบ — มูลค่าต่อใบรวมจากบรรทัดที่ปัดสองตำแหน่งแล้ว (เกณฑ์เดียวกับยอดรวมของสาขา)
      const docs = (w.data || []).map((doc) => ({
        invNo: doc.invNo || '', docNo: doc.docNo, docLabel: doc.invNo || `DOC-${doc.docNo}`,
        docDate: doc.docDate || '', docType: doc.docType || '',
        items: (doc.items || []).map((it) => ({ ...it, itemCode: String(it.itemCode || ''), cat: foodCostCatOf(it.itemCode) })),
        amount: Math.round((doc.items || []).reduce((t, it) => t + (Number(it.amount) || 0), 0) * 100) / 100,
      }));
      setDetail({ code: b.code, lines, docs, stock: s.status === 'success' ? s.detail : null });
    } catch (e) {
      setDetailError(e.message);
    } finally {
      setDetailLoading(false);
    }
  };

  const sel = rows.find((b) => b.code === selected);
  const closeBranch = () => { setPopupOpen(false); setModals([]); };

  // Esc: ปิดหน้าต่างบนสุดก่อน (รายการ/ใบเบิก) แล้วจึงปิดป๊อปอัพสาขา
  useEffect(() => {
    if (!popupOpen) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      setModals((st) => {
        if (st.length) return st.slice(0, -1);
        setPopupOpen(false);
        return st;
      });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [popupOpen]);
  const selSales = sel ? salesOf(sel) : 0;

  // ใบเบิกของสาขาที่เลือก รวมต่อสินค้า (ทุกหมวด) → บรรทัดเบิก
  const allItems = useMemo(() => {
    const m = {};
    for (const ln of detail?.lines || []) {
      const it = m[ln.itemCode] || (m[ln.itemCode] = {
        itemCode: ln.itemCode, itemName: ln.itemName, unit: ln.unit, cat: ln.cat, qty: 0, amount: 0, lines: [],
      });
      it.qty += ln.qty;
      it.amount += ln.amount;
      it.lines.push(ln);
    }
    return Object.values(m).sort((x, y) => y.amount - x.amount);
  }, [detail]);
  const shownItems = useMemo(() => {
    const q = itemQ.trim().toLowerCase();
    if (!q) return allItems;
    return allItems.filter((it) => it.itemCode.toLowerCase().includes(q) || String(it.itemName).toLowerCase().includes(q));
  }, [allItems, itemQ])

  const showHistory = (it) => setModal({
    title: it.itemName, subtitle: `รหัส ${it.itemCode} • เบิก ${it.lines.length} ครั้ง`,
    rows: it.lines.slice().sort((a, b) => String(a.docDate).localeCompare(String(b.docDate))),
    cols: [
      { label: 'วันที่เบิก', left: true, render: (r) => r.docDate },
      {
        label: 'เลขที่ใบเบิก', left: true, render: (r) => r.invNo || '-',
        cell: (r) => <DocLink label={r.invNo || '-'} onClick={() => openDocByKey(r.docKey)} />,
      },
      { label: 'จำนวน', render: (r) => qtyFmt(r.qty) },
      { label: 'หน่วย', left: true, render: (r) => r.unit || '-' },
      { label: 'ราคา/หน่วย', render: (r) => money(r.unitPrice) },
      { label: 'มูลค่ารวม', cls: 'text-rose-600', render: (r) => money(r.amount) },
    ],
    foot: ['รวม', '', qtyFmt(it.qty), '', '', money(it.amount)],
  });

  /* ── ใบเบิกรายใบ ── */
  const docs = detail?.docs || [];
  const catLabel = (k) => FOOD_COST_CATS.find((c) => c.key === k)?.label || '';

  const showDoc = (d) => setModal({
    title: `ใบเบิก ${d.docLabel} — สาขา ${String(selected).toUpperCase()}`,
    subtitle: `วันที่ ${d.docDate} • ${d.docType} • ${d.items.length} รายการ • ${baht(d.amount)}`,
    rows: d.items,
    cols: [
      { label: 'รหัส', left: true, render: (r) => r.itemCode },
      { label: 'รายการ', left: true, render: (r) => r.itemName || '-' },
      { label: 'หมวด', left: true, render: (r) => catLabel(r.cat) },
      { label: 'จำนวน', render: (r) => qtyFmt(r.qty) },
      { label: 'หน่วย', left: true, render: (r) => r.unit || '-' },
      { label: 'ราคา/หน่วย', render: (r) => money(r.unitPrice) },
      { label: 'มูลค่ารวม', cls: 'text-rose-600', render: (r) => money(r.amount) },
    ],
    foot: ['', 'รวม', '', '', '', '', money(d.amount)],
  });
  const openDocByKey = (key) => {
    const d = docs.find((x) => x.docLabel === key);
    if (d) showDoc(d);
  };

  /** Excel รายการที่เบิก (รวมต่อสินค้า) ของสาขา + ส่วนประกอบ Total Food Cost ด้านบน */
  const exportItemsXlsx = () => {
    if (!allItems.length) return;
    exportTableXlsx({
      title: `รายการที่เบิก สาขา ${String(selected).toUpperCase()} ${data.start} ถึง ${data.end}`,
      subtitle: `${allItems.length} รายการ`,
      header: [
        { label: 'รวมต้นทุนจากใบเบิก', v: sel.withdraw },
        { label: '+ รายจ่ายจาก Supplier', v: sel.sup },
        { label: '+ ยอดยกมาเดือนที่แล้ว', v: sel.prevStock },
        { label: '− ยอดมูลค่าสตอคปัจจุบัน', v: -sel.curStock },
      ],
      total: sel.foodCost,
      fileName: `withdraw_items_${selected}_${data.start}_to_${data.end}`,
      cols: [
        { label: 'รหัส', render: (r) => r.itemCode },
        { label: 'รายการ', render: (r) => r.itemName },
        { label: 'หมวด', render: (r) => catLabel(r.cat) },
        { label: 'จำนวน', right: true, x: (r) => Number(r.qty.toFixed(2)), render: () => '' },
        { label: 'หน่วย', render: (r) => r.unit || '' },
        { label: 'เบิก (ครั้ง)', right: true, x: (r) => r.lines.length, render: () => '' },
        { label: 'มูลค่ารวม', right: true, x: (r) => Number(r.amount.toFixed(2)), render: () => '' },
      ],
      rows: allItems,
      foot: ['', 'รวม', '', '', '', '', Number(allItems.reduce((t, r) => t + r.amount, 0).toFixed(2))],
    });
  };

  /** Excel ใบเบิกทุกใบของสาขา — ชีตสรุปรายใบ + ชีตรายการทุกบรรทัด */
  const exportDocsXlsx = () => {
    if (!docs.length) return;
    const head = { font: { bold: true, color: { rgb: 'FFFFFF' } }, fill: { patternType: 'solid', fgColor: { rgb: '334155' } } };
    const sheet = (aoa, headRow, widths, boldRow) => {
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      ws['!cols'] = widths.map((w) => ({ wch: w }));
      widths.forEach((_, c) => {
        const h = ws[XLSX.utils.encode_cell({ r: headRow, c })];
        if (h) h.s = head;
        const f = boldRow !== undefined && ws[XLSX.utils.encode_cell({ r: boldRow, c })];
        if (f) f.s = { font: { bold: true } };
      });
      const t = ws.A1;
      if (t) t.s = { font: { bold: true, sz: 13 } };
      return ws;
    };
    const title = `ใบเบิกสาขา ${String(selected).toUpperCase()} ${data.start} ถึง ${data.end}`;
    const sorted = docs.slice().sort((a, b) => String(a.docDate).localeCompare(String(b.docDate)) || a.docLabel.localeCompare(b.docLabel));
    const sumAmt = Number(sorted.reduce((t, d) => t + d.amount, 0).toFixed(2));

    const s1 = [[title], [],
      ['วันที่', 'เลขที่ใบเบิก', 'ประเภท', 'จำนวนรายการ', 'มูลค่ารวม'],
      ...sorted.map((d) => [d.docDate, d.docLabel, d.docType, d.items.length, d.amount]),
      ['รวม', `${sorted.length} ใบ`, '', sorted.reduce((t, d) => t + d.items.length, 0), sumAmt]];
    const lines = sorted.flatMap((d) => d.items.map((it) => [d.docDate, d.docLabel, d.docType, it.itemCode, it.itemName || '',
      catLabel(it.cat), Number(it.qty) || 0, it.unit || '', Number(it.unitPrice) || 0, Number(it.amount) || 0]));
    const s2 = [[title], [],
      ['วันที่', 'เลขที่ใบเบิก', 'ประเภท', 'รหัส', 'รายการ', 'หมวด', 'จำนวน', 'หน่วย', 'ราคา/หน่วย', 'มูลค่ารวม'],
      ...lines,
      ['รวม', '', '', '', '', '', '', '', '', sumAmt]];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, sheet(s1, 2, [12, 18, 8, 12, 14], s1.length - 1), 'สรุปรายใบ');
    XLSX.utils.book_append_sheet(wb, sheet(s2, 2, [12, 18, 8, 12, 36, 16, 10, 10, 12, 14], s2.length - 1), 'รายการทุกใบ');
    XLSX.writeFile(wb, `withdrawals_${selected}_${data.start}_to_${data.end}.xlsx`);
  };

  const showStock = (title, items) => setModal({
    title: `${title} — สาขา ${String(selected).toUpperCase()}`, subtitle: `${items.length} รายการ`,
    rows: items,
    cols: [
      { label: 'รหัส', left: true, render: (r) => r.itemCode },
      { label: 'รายการ', left: true, render: (r) => r.itemName },
      { label: 'คงเหลือ', render: (r) => qtyFmt(r.qty) },
      { label: 'หน่วย', left: true, render: (r) => r.unit || '-' },
      { label: 'ราคา/หน่วย', render: (r) => (r.priced ? money(r.unitPrice) : 'ไม่มีราคา') },
      { label: 'มูลค่า', cls: 'text-rose-600', render: (r) => money(r.value) },
    ],
    foot: ['', 'รวม', '', '', '', money(items.reduce((s, r) => s + (r.value || 0), 0))],
  });

  const showSup = (items) => setModal({
    title: `รายจ่ายจาก Supplier — สาขา ${String(selected).toUpperCase()}`, subtitle: `${items.length} รายการ`,
    rows: items,
    cols: [
      { label: 'วันที่', left: true, render: (r) => r.date },
      { label: 'รายการ', left: true, render: (r) => r.name },
      { label: 'จำนวน', render: (r) => qtyFmt(r.qty) },
      { label: 'หน่วย', left: true, render: (r) => r.unit || '-' },
      { label: 'ราคา/หน่วย', render: (r) => money(r.unitPrice) },
      { label: 'มูลค่า', cls: 'text-rose-600', render: (r) => money(r.amount) },
    ],
    foot: ['รวม', '', '', '', '', money(items.reduce((s, r) => s + r.amount, 0))],
  });

  /* ── Excel ── */
  const exportExcel = () => {
    if (!rows.length) return;
    const head = ['สาขา', ...FOOD_COST_CATS.map((c) => c.label), 'รวมต้นทุนจากใบเบิก', 'รายจ่าย Supplier',
      'ยอดยกมาเดือนที่แล้ว', 'ยอดมูลค่าสตอคปัจจุบัน', 'Total Food Cost', 'ยอดขายก่อน VAT', '% ของยอดขาย'];
    const line = (name, b, s) => [name, ...FOOD_COST_CATS.map((c) => Number((b.cats[c.key] || 0).toFixed(2))),
      Number(b.withdraw.toFixed(2)), Number(b.sup.toFixed(2)), Number(b.prevStock.toFixed(2)),
      Number(b.curStock.toFixed(2)), Number(b.foodCost.toFixed(2)), sales ? Number(s.toFixed(2)) : '',
      sales && s > 0 ? Number(((b.foodCost / s) * 100).toFixed(2)) : ''];
    const aoa = [
      [`ต้นทุนใบเบิกสาขา ${data.start} ถึง ${data.end}`], [],
      head,
      ...rows.map((b) => line(b.code, b, salesOf(b))),
      line('รวม', total, total.sales),
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = head.map((h, i) => ({ wch: i === 0 ? 10 : 16 }));
    head.forEach((_, i) => {
      const cell = ws[XLSX.utils.encode_cell({ r: 2, c: i })];
      if (cell) cell.s = { font: { bold: true, color: { rgb: 'FFFFFF' } }, fill: { patternType: 'solid', fgColor: { rgb: 'B45309' } } };
    });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'ต้นทุนใบเบิก');
    XLSX.writeFile(wb, `food_cost_${data.start}_to_${data.end}.xlsx`);
  };

  return (
    <div className="space-y-4">
      {/* ตัวกรอง */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-end gap-3">
        <div className="flex gap-2">
          {QUICK.map((q) => <Chip key={q.key} on={quick === q.key} onClick={() => pickQuick(q.key)}>{q.label}</Chip>)}
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">ตั้งแต่</label>
          <input type="date" value={range[0]} onChange={(e) => { setQuick(''); setRange([e.target.value, range[1]]); }}
            className="border border-slate-300 rounded-lg px-3 py-1.5 text-sm" />
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">ถึง</label>
          <input type="date" value={range[1]} onChange={(e) => { setQuick(''); setRange([range[0], e.target.value]); }}
            className="border border-slate-300 rounded-lg px-3 py-1.5 text-sm" />
        </div>
        <button onClick={() => load(...range)} disabled={loading}
          className="px-4 py-2 rounded-lg bg-amber-500 text-white font-semibold text-sm hover:bg-amber-600 disabled:opacity-50 flex items-center gap-2">
          {loading && <Loader2 size={16} className="animate-spin" />} ดึงข้อมูล
        </button>
        <button onClick={exportExcel} disabled={!rows.length}
          className="px-4 py-2 rounded-lg border border-emerald-500 text-emerald-600 font-semibold text-sm hover:bg-emerald-50 disabled:opacity-40 flex items-center gap-2">
          <Download size={16} /> Excel
        </button>
        {salesNote && <span className="text-xs text-slate-500 flex items-center gap-1"><Loader2 size={12} className="animate-spin" />{salesNote}</span>}
      </div>

      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-700 rounded-xl p-3 text-sm flex gap-2"><AlertCircle size={18} />{error}</div>
      )}
      {(data?.warnings || []).map((w) => (
        <div key={w} className="bg-amber-50 border border-amber-200 text-amber-800 rounded-xl p-3 text-sm flex gap-2"><Info size={18} />{w}</div>
      ))}

      {loading && !data && (
        <div className="py-20 text-center text-slate-400"><Loader2 className="animate-spin inline mr-2" />กำลังดึงใบเบิกทุกสาขา…</div>
      )}

      {data && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Kpi label="รวมต้นทุนจากใบเบิก (ทุกสาขา)" value={baht(total.withdraw)} sub={`${rows.length} สาขา`} />
            <Kpi label="+ รายจ่ายจาก Supplier" value={baht(total.sup)} sub={`${int(total.supCount)} รายการ`} />
            <Kpi label="Total Food Cost" value={baht(total.foodCost)} sub="ใบเบิก + Supplier + ยกมา − คงเหลือ" />
            <Kpi label="Food Cost % ของยอดขาย" tone="text-slate-800"
              value={sales ? pctOf(total.foodCost, total.sales) : '…'}
              sub={sales ? `ยอดขายก่อน VAT ${baht(total.sales)}` : 'รอยอดขาย'} />
          </div>

          <div className="space-y-4">
            {/* เทียบทุกสาขา */}
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="px-4 py-3 flex items-center justify-between">
                <h3 className="font-bold text-slate-800">เทียบทุกสาขา</h3>
                <span className="text-xs text-amber-600">กดแถวสาขาเพื่อดูรายละเอียดและใบเบิกรายใบ</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <thead><tr>
                    <th className={`${TH} !text-left`}>สาขา</th><th className={TH}>ใบเบิก</th><th className={TH}>Supplier</th>
                    <th className={TH}>ยกมา − คงเหลือ</th><th className={TH}>Total Food Cost</th><th className={TH}>% ยอดขาย</th>
                  </tr></thead>
                  <tbody>
                    {rows.map((b) => {
                      const s = salesOf(b);
                      return (
                        <tr key={b.code} onClick={() => openBranch(b)}
                          className={`cursor-pointer ${popupOpen && selected === b.code ? 'bg-amber-50' : 'hover:bg-slate-50'}`}>
                          <td className={`${TD} !text-left !font-sans font-semibold uppercase`}>{b.code}</td>
                          <td className={TD}>{money(b.withdraw)}</td>
                          <td className={TD}>{money(b.sup)}</td>
                          <td className={TD}>{money(b.prevStock - b.curStock)}</td>
                          <td className={`${TD} text-rose-600 font-semibold`}>{money(b.foodCost)}</td>
                          <td className={`${TD} text-slate-500`}>{sales ? pctOf(b.foodCost, s) : '…'}</td>
                        </tr>
                      );
                    })}
                    {rows.length === 0 && (
                      <tr><td colSpan={6} className="py-10 text-center text-slate-400">ไม่มีใบเบิกในช่วงนี้</td></tr>
                    )}
                  </tbody>
                  {rows.length > 0 && (
                    <tfoot><tr className="bg-slate-50 font-bold">
                      <td className={`${TD} !text-left !font-sans`}>รวม</td>
                      <td className={TD}>{money(total.withdraw)}</td>
                      <td className={TD}>{money(total.sup)}</td>
                      <td className={TD}>{money(total.prevStock - total.curStock)}</td>
                      <td className={`${TD} text-rose-600`}>{money(total.foodCost)}</td>
                      <td className={TD}>{sales ? pctOf(total.foodCost, total.sales) : ''}</td>
                    </tr></tfoot>
                  )}
                </table>
              </div>
            </div>

            {/* แยกหมวดตามสาขา */}
            {rows.length > 0 && (
              <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
                <h3 className="px-4 py-3 font-bold text-slate-800">ต้นทุนจากใบเบิก แยกหมวดตามสาขา</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm border-collapse">
                    <thead><tr>
                      <th className={`${TH} !text-left sticky left-0`}>หมวด</th>
                      {rows.map((b) => <th key={b.code} className={`${TH} uppercase`}>{b.code}</th>)}
                      <th className={TH}>รวม</th>
                    </tr></thead>
                    <tbody>
                      {FOOD_COST_CATS.map((c) => (
                        <tr key={c.key}>
                          <td className={`${TD} !text-left !font-sans sticky left-0 bg-white`}>{c.label}</td>
                          {rows.map((b) => <td key={b.code} className={TD}>{int(b.cats[c.key])}</td>)}
                          <td className={`${TD} font-semibold`}>{int(total.cats[c.key])}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot><tr className="bg-slate-50 font-bold">
                      <td className={`${TD} !text-left !font-sans sticky left-0 bg-slate-50`}>รวมใบเบิก</td>
                      {rows.map((b) => <td key={b.code} className={TD}>{int(b.withdraw)}</td>)}
                      <td className={TD}>{int(total.withdraw)}</td>
                    </tr></tfoot>
                  </table>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {/* รายละเอียดสาขา (ป๊อปอัพ) — หน้าตาเดียวกับส่วน Cost ของหน้าสรุปกำไรสาขา + ใบเบิกรายใบ */}
      {popupOpen && sel && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/60" onClick={closeBranch}>
          <div className="bg-white rounded-2xl w-full max-w-6xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}>
                <>
                  <div className="px-5 py-3 bg-slate-800 text-white flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="font-bold">รายละเอียด — สาขา <span className="uppercase">{sel.code}</span></h3>
                      <p className="text-xs text-slate-300">{data.start} ถึง {data.end} • Total Food Cost {baht(sel.foodCost)}
                        {sales ? ` (${pctOf(sel.foodCost, selSales)} ของยอดขาย)` : ''}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {detailLoading && <Loader2 size={16} className="animate-spin text-slate-300" />}
                      <button onClick={closeBranch} className="p-1 rounded hover:bg-slate-700" title="ปิด"><X size={18} /></button>
                    </div>
                  </div>
                  {detailError && <div className="mx-4 mt-3 text-sm text-rose-600">{detailError}</div>}
                  <div className="flex-1 overflow-auto grid grid-cols-1 lg:grid-cols-2 lg:divide-x divide-slate-200 items-start">
                  <div className="flex flex-col">
                    {/* รายการที่เบิก — รวมต่อสินค้า ไม่แยกหมวด */}
                    <div className="px-4 py-3 flex items-center justify-between gap-2">
                      <h4 className="font-bold text-slate-800 flex items-center gap-1.5 min-w-0">
                        <Package size={16} className="text-amber-500 shrink-0" /> รายการที่เบิก
                        <span className="text-xs font-normal text-slate-400 truncate">({allItems.length} รายการ • กดรายการเพื่อดูประวัติเบิก)</span>
                      </h4>
                      <button onClick={exportItemsXlsx} disabled={!allItems.length}
                        className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-500 text-emerald-600 text-xs font-semibold hover:bg-emerald-50 disabled:opacity-40 shrink-0"
                        title="ส่งออกรายการที่เบิก (รวมต่อสินค้า) เป็น Excel">
                        <Download size={14} /> Excel
                      </button>
                    </div>
                    {detail && allItems.length > 0 && (
                      <div className="px-4 pb-2">
                        <input value={itemQ} onChange={(e) => setItemQ(e.target.value)} placeholder="ค้นหารหัส / ชื่อสินค้า"
                          className="w-full border border-slate-300 rounded-lg px-3 py-1.5 text-sm" />
                      </div>
                    )}
                    {!detail ? (
                      <div className="py-16 text-center text-slate-400 text-sm">
                        {detailLoading ? <><Loader2 size={16} className="animate-spin inline mr-2" />กำลังดึงใบเบิก…</> : 'ดึงใบเบิกไม่สำเร็จ'}
                      </div>
                    ) : allItems.length === 0 ? (
                      <div className="py-10 text-center text-slate-400 text-sm">ไม่มีรายการเบิกในช่วงนี้</div>
                    ) : (
                      <div className="max-h-[42vh] overflow-auto">
                        <table className="w-full text-sm border-collapse">
                          <thead className="sticky top-0"><tr>
                            <th className={`${TH} !text-left`}>รายการ</th>
                            <th className={TH}>จำนวน</th>
                            <th className={`${TH} !text-left`}>หน่วย</th>
                            <th className={TH}>มูลค่า</th>
                            <th className={TH}>%</th>
                          </tr></thead>
                          <tbody>
                            {shownItems.map((it) => (
                              <tr key={it.itemCode} onClick={() => showHistory(it)} className="cursor-pointer hover:bg-amber-50">
                                <td className={`${TD} !text-left !font-sans !whitespace-normal`}>
                                  <div className="text-slate-800">{it.itemName}</div>
                                  <div className="text-[11px] text-slate-400 font-mono">{it.itemCode} • เบิก {it.lines.length} ครั้ง</div>
                                </td>
                                <td className={TD}>{qtyFmt(it.qty)}</td>
                                <td className={`${TD} !text-left !font-sans text-slate-500`}>{it.unit || '-'}</td>
                                <td className={`${TD} text-rose-600`}>{money(it.amount)}</td>
                                <td className={`${TD} text-xs text-slate-400`}>{pctOf(it.amount, selSales)}</td>
                              </tr>
                            ))}
                            {shownItems.length === 0 && (
                              <tr><td colSpan={5} className="py-8 text-center text-slate-400">ไม่พบ "{itemQ}"</td></tr>
                            )}
                          </tbody>
                          <tfoot className="sticky bottom-0"><tr className="bg-slate-50 font-bold">
                            <td className={`${TD} !text-left !font-sans`} colSpan={3}>
                              รวม {shownItems.length}{itemQ ? ` จาก ${allItems.length}` : ''} รายการ
                            </td>
                            <td className={`${TD} text-rose-600`}>{money(shownItems.reduce((t, it) => t + it.amount, 0))}</td>
                            <td className={TD} />
                          </tr></tfoot>
                        </table>
                      </div>
                    )}

                    {/* สรุป Total Food Cost */}
                    <table className="w-full border-collapse border-t border-slate-200">
                      <tbody>
                        <CostRow label="รวมต้นทุนจากใบเบิก" value={sel.withdraw} pct={pctOf(sel.withdraw, selSales)} bold />
                        <CostRow indent label={`+ รายจ่ายจาก Supplier${sel.supCount ? ` (${sel.supCount} รายการ)` : ''}`}
                          value={sel.sup} pct={pctOf(sel.sup, selSales)}
                          onClick={detail?.stock?.supCost?.items?.length ? () => showSup(detail.stock.supCost.items) : undefined} />
                        <CostRow indent label={`+ ยอดยกมาเดือนที่แล้ว${stockTag(sel.prevDate, sel.prevSource)}`}
                          value={sel.prevStock} pct={pctOf(sel.prevStock, selSales)}
                          onClick={detail?.stock?.previous?.items?.length ? () => showStock('ยอดยกมาเดือนที่แล้ว', detail.stock.previous.items) : undefined} />
                        <CostRow indent label={`− ยอดมูลค่าสตอคปัจจุบัน${stockTag(sel.curDate, sel.curSource, ' (ยังไม่นับ)')}`}
                          value={-sel.curStock} pct={pctOf(sel.curStock, selSales)} tone="text-emerald-600"
                          onClick={detail?.stock?.current?.items?.length ? () => showStock('ยอดมูลค่าสตอคปัจจุบัน', detail.stock.current.items) : undefined} />
                        <tr className="bg-rose-50 font-bold text-rose-700">
                          <td className="px-3 py-2.5">Total Food Cost</td>
                          <td className="px-3 py-2.5 text-right font-mono">{baht(sel.foodCost)}</td>
                          <td className="px-3 py-2.5 text-right font-mono text-sm">{pctOf(sel.foodCost, selSales)}</td>
                        </tr>
                      </tbody>
                    </table>
                    <p className="px-4 py-3 text-xs text-slate-400 leading-relaxed">
                      * Total Food Cost = ต้นทุนจากใบเบิก + รายจ่ายจาก Supplier + ยอดยกมาเดือนที่แล้ว − ยอดมูลค่าสตอคปัจจุบัน
                      {sel.curUnpriced ? ` • สต๊อกปัจจุบันมี ${sel.curUnpriced} รายการที่ไม่มีราคาในทะเบียน (คิดเป็น 0)` : ''}
                      {sales ? ` • % เทียบยอดขายก่อน VAT ${baht(selSales)}` : ''}
                    </p>
                  </div>

                  {/* ใบเบิกรายใบ */}
                  <div className="border-t lg:border-t-0 border-slate-200">
                  {!detail ? (
                    <div className="py-16 text-center text-slate-400 text-sm">
                      {detailLoading ? <><Loader2 size={16} className="animate-spin inline mr-2" />กำลังดึงใบเบิก…</> : 'ดึงใบเบิกไม่สำเร็จ'}
                    </div>
                  ) : (
                    <div>
                      <div className="px-4 py-3 flex items-center justify-between gap-2">
                        <h4 className="font-bold text-slate-800 flex items-center gap-1.5">
                          <FileText size={16} className="text-amber-500" /> ใบเบิกรายใบ
                          <span className="text-xs font-normal text-slate-400">({docs.length} ใบ • กดเลขที่ใบเบิกเพื่อดูรายการ)</span>
                        </h4>
                        <button onClick={exportDocsXlsx} disabled={!docs.length}
                          className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-500 text-emerald-600 text-xs font-semibold hover:bg-emerald-50 disabled:opacity-40"
                          title="ส่งออกใบเบิกทุกใบ (สรุปรายใบ + รายการทุกบรรทัด) เป็น Excel">
                          <Download size={14} /> Excel
                        </button>
                      </div>
                      {docs.length === 0 ? (
                        <div className="pb-6 text-center text-slate-400 text-sm">ไม่มีใบเบิกในช่วงนี้</div>
                      ) : (
                        <div className="max-h-[60vh] overflow-auto">
                          <table className="w-full text-sm border-collapse">
                            <thead className="sticky top-0"><tr>
                              <th className={`${TH} !text-left`}>วันที่</th>
                              <th className={`${TH} !text-left`}>เลขที่ใบเบิก</th>
                              <th className={TH}>รายการ</th>
                              <th className={TH}>มูลค่ารวม</th>
                            </tr></thead>
                            <tbody>
                              {docs.map((d) => (
                                <tr key={d.docLabel} onClick={() => showDoc(d)} className="cursor-pointer hover:bg-amber-50">
                                  <td className={`${TD} !text-left`}>{d.docDate}</td>
                                  <td className={`${TD} !text-left`}><DocLink label={d.docLabel} /></td>
                                  <td className={`${TD} text-slate-500`}>{d.items.length}</td>
                                  <td className={`${TD} text-rose-600`}>{money(d.amount)}</td>
                                </tr>
                              ))}
                            </tbody>
                            <tfoot className="sticky bottom-0"><tr className="bg-slate-50 font-bold">
                              <td className={`${TD} !text-left !font-sans`} colSpan={2}>รวม {docs.length} ใบ</td>
                              <td className={TD}>{docs.reduce((t, d) => t + d.items.length, 0)}</td>
                              <td className={`${TD} text-rose-600`}>{money(docs.reduce((t, d) => t + d.amount, 0))}</td>
                            </tr></tfoot>
                          </table>
                        </div>
                      )}
                    </div>
                  )}
                  </div>
                  </div>
                </>
          </div>
        </div>
      )}

      {modal && (
        <TableModal {...modal}
          onBack={modals.length > 1 ? () => setModals((st) => st.slice(0, -1)) : undefined}
          onClose={() => setModals([])} />
      )}
    </div>
  );
}
