import React, { useState, useEffect, useMemo } from 'react';
import { Loader2, AlertCircle, Download, FileText, Search, ChevronLeft, ChevronRight } from 'lucide-react';
import { useBranches } from '../lib/useBranches';
import { FALLBACK_BRANCHES } from '../lib/branches';
import { dateLabel } from '../lib/thaiDate';
import { OPEN_DATE_BUFFER_DAYS, addDaysStr, fetchChunkJson, normalizeArray } from '../lib/salesFetch';
import { buildDailyCloseReport } from '../lib/dailyCloseReport';
import { renderCloseReceiptPages, downloadCloseReceiptPdf, zoneSummary } from '../lib/dailyCloseReceiptPdf';

/*
 * ACC › ใบปิดรายวัน — ยอดของวันเดียว สาขาเดียว ในรูปใบปิดยอดแบบที่ HumLaiPOS พิมพ์ตอนปิดวัน
 * (ใบเสร็จยาว 80mm: สรุปยอด · ช่องทางชำระ · ประเภทโต๊ะ · ทุกบิลเรียงเลขบิล · ยอดแยกรายการอาหารตามหมวด)
 * ใช้ได้ทั้งสาขา NaraiPos และ HumLai · กติกาตัดบิลเดียวกับหน้ารายงานยอดการขาย (lib/dailyCloseReport.js)
 * โชว์ตัวอย่างใบบนจอก่อน แล้วกดดาวน์โหลดเป็น PDF
 */

const money = (n) => Number(n || 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const thNow = () => new Date(Date.now() + 7 * 3600e3).toISOString();
const thToday = () => thNow().slice(0, 10);
const nowLabel = () => { const s = thNow(); return `${dateLabel(s.slice(0, 10))} ${s.slice(11, 16)}`; };

export default function DailyClose({ printedBy = '' }) {
  const { branches, loading: branchLoading } = useBranches();
  const fallbackId = useMemo(() => Object.fromEntries(FALLBACK_BRANCHES.map(b => [b.code, b.outletId])), []);
  const options = useMemo(() => branches
    .map(b => ({ ...b, outletId: b.outletId ?? fallbackId[b.code] }))
    .filter(b => b.outletId != null), [branches, fallbackId]);

  const [date, setDate] = useState(() => addDaysStr(thToday(), -1));
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [notes, setNotes] = useState([]);
  const [report, setReport] = useState(null);
  const [pages, setPages] = useState([]);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => { if (!code && options.length) setCode(options[0].code); }, [options, code]);
  const branch = options.find(b => b.code === code);

  async function load() {
    if (!branch) return;
    setLoading(true); setError(''); setNotes([]); setReport(null); setPages([]);
    try {
      const q = `start=${date}&end=${addDaysStr(date, OPEN_DATE_BUFFER_DAYS)}&outlet=${encodeURIComponent(branch.outletId)}`;
      const label = `${date} ${branch.code}`;
      const onRetry = ({ attempt, total }) => setProgress(`ฐานตอบไม่ทัน กำลังลองใหม่ (ครั้งที่ ${attempt}/${total})...`);
      const side = Promise.all([
        fetch('/api/menugroup').then(r => (r.ok ? r.json() : {})).catch(() => ({})),
        fetch(`/api/humlai-voided?start=${date}&end=${date}&outlet=${encodeURIComponent(branch.outletId)}`)
          .then(r => (r.ok ? r.json() : { bills: [], items: [], humlai: { ok: false, error: `HTTP ${r.status}` } }))
          .catch(e => ({ bills: [], items: [], humlai: { ok: false, error: String(e?.message || e) } })),
        fetch('/api/extra-orders').then(r => (r.ok ? r.json() : {})).catch(() => ({})),
      ]);
      setProgress('กำลังดึงบิล...');
      const sales = normalizeArray(await fetchChunkJson(`/api/sales?${q}`, 'Sales API', label, { onRetry }));
      setProgress('กำลังดึงรายการ...');
      const details = normalizeArray(await fetchChunkJson(`/api/detail?${q}`, 'Detail API', label, { onRetry }));
      const [menuGroup, voided, extra] = await side;
      const warn = [];
      if (voided.humlai && !voided.humlai.ok && !voided.humlai.skipped) warn.push(`ดึงบิลยกเลิกของ HumLai ไม่ได้ (${voided.humlai.error || 'ไม่ทราบสาเหตุ'}) — ใบนี้ยังไม่มีบิลยกเลิก`);
      const r = buildDailyCloseReport({
        date, branch,
        sales: sales.concat(extra.sales || []),
        details: details.concat(extra.details || []),
        voidBills: voided.bills || [], voidItems: voided.items || [],
        menuGroup: menuGroup && typeof menuGroup === 'object' && !Array.isArray(menuGroup) ? menuGroup : {},
        dateLabel: dateLabel(date), printedAt: nowLabel(), printedBy,
      });
      if (r.excludedBills) warn.push(`ไม่นับ ${r.excludedBills} บิล (โต๊ะ 600/ทิ้ง หรือบิลยอดเหมา) — ตามกติกาเดียวกับหน้ารายงานยอดการขาย`);
      setNotes(warn);
      setReport(r);
      setProgress('กำลังวาดใบปิด...');
      setPages(await renderCloseReceiptPages(r));
    } catch (e) {
      setError(e?.message || String(e));
    } finally {
      setLoading(false); setProgress('');
    }
  }

  async function download() {
    if (!report) return;
    setDownloading(true);
    const res = await downloadCloseReceiptPdf(report, `daily-close-${report.branchLabel}-${date}.pdf`);
    setDownloading(false);
    if (!res.success) setError(`สร้าง PDF ไม่ได้: ${res.error}`);
  }

  const stats = useMemo(() => {
    if (!report) return null;
    const live = report.bills.filter(b => !b.cancelled);
    const dead = report.bills.filter(b => b.cancelled);
    const pays = new Map();
    live.forEach(b => { const g = pays.get(b.paymentMethod) || { k: b.paymentMethod, n: 0, amt: 0 }; g.n += 1; g.amt += b.total; pays.set(b.paymentMethod, g); });
    return {
      live, dead,
      deadAmt: dead.reduce((s, b) => s + b.total, 0),
      discount: live.reduce((s, b) => s + Math.max(0, b.subtotal - b.total), 0),
      pays: [...pays.values()].sort((a, b) => b.amt - a.amt),
      zones: zoneSummary(live),
    };
  }, [report]);

  const shiftDay = (d) => setDate(x => addDaysStr(x, d));

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-end gap-3">
        <div>
          <label className="block text-xs font-semibold text-slate-500 mb-1">วันที่ขาย</label>
          <div className="flex items-center gap-1">
            <button onClick={() => shiftDay(-1)} className="p-2 rounded-lg border border-slate-200 hover:bg-slate-50" title="วันก่อนหน้า"><ChevronLeft size={16} /></button>
            <input type="date" value={date} max={thToday()} onChange={e => e.target.value && setDate(e.target.value)}
              className="border border-slate-200 rounded-lg px-3 py-2 text-sm" />
            <button onClick={() => shiftDay(1)} disabled={date >= thToday()} className="p-2 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-40" title="วันถัดไป"><ChevronRight size={16} /></button>
          </div>
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-500 mb-1">สาขา</label>
          <select value={code} onChange={e => setCode(e.target.value)} disabled={branchLoading}
            className="border border-slate-200 rounded-lg px-3 py-2 text-sm min-w-[200px]">
            {options.map(b => <option key={b.code} value={b.code}>{b.code}{b.name ? ` — ${b.name}` : ''}</option>)}
          </select>
        </div>
        <button onClick={load} disabled={loading || !branch}
          className="inline-flex items-center gap-2 bg-amber-500 hover:bg-amber-600 text-white font-semibold rounded-lg px-4 py-2 text-sm disabled:opacity-50">
          {loading ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />} แสดงใบปิด
        </button>
        {report && (
          <button onClick={download} disabled={downloading || loading}
            className="inline-flex items-center gap-2 bg-slate-800 hover:bg-slate-900 text-white font-semibold rounded-lg px-4 py-2 text-sm disabled:opacity-50">
            {downloading ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />} ดาวน์โหลด PDF
          </button>
        )}
        {progress && <span className="text-sm text-slate-500">{progress}</span>}
      </div>

      {error && <div className="rounded-xl bg-rose-50 border border-rose-200 text-rose-700 px-4 py-3 text-sm flex gap-2"><AlertCircle size={18} className="shrink-0" />{error}</div>}
      {notes.map((n, i) => <div key={i} className="rounded-xl bg-amber-50 border border-amber-200 text-amber-800 px-4 py-2 text-sm">{n}</div>)}

      {!report && !loading && !error && (
        <div className="bg-white rounded-xl border border-dashed border-slate-300 p-10 text-center text-slate-400">
          <FileText size={40} className="mx-auto mb-2" />
          เลือกวันที่และสาขา แล้วกด "แสดงใบปิด"
        </div>
      )}

      {report && stats && (
        <div className="grid lg:grid-cols-[1fr_auto] gap-4 items-start">
          <div className="space-y-4">
            <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
              <Card label="ยอดขายรวม" value={`฿${money(report.total)}`} sub={`${stats.live.length} บิล`} tone="text-emerald-700" />
              <Card label="ส่วนลด" value={`฿${money(stats.discount)}`} sub="รวมทุกบิล" tone="text-rose-600" />
              <Card label={`ภาษีมูลค่าเพิ่ม ${report.vatRate}%`} value={`฿${money(report.vat)}`} sub={`ก่อน VAT ฿${money(report.vatable)}`} tone="text-slate-700" />
              <Card label="บิลยกเลิก" value={`${stats.dead.length} บิล`} sub={`฿${money(stats.deadAmt)} · ไม่นับยอด`} tone="text-slate-700" />
            </div>
            <div className="grid md:grid-cols-2 gap-3">
              <MiniTable title="ช่องทางชำระเงิน" rows={stats.pays.map(p => [`${p.k} (${p.n})`, money(p.amt)])} />
              <MiniTable title="แยกตามประเภทโต๊ะ" rows={stats.zones.map(z => [`${z.label} (${z.count} บิล)`, money(z.amount)])} />
            </div>
            <MiniTable title="ยอดขายแยกตามหมวด"
              rows={report.categories.map(c => [`${c.name} (${c.items.reduce((s, i) => s + i.qty, 0)})`, money(c.items.reduce((s, i) => s + i.revenue, 0))])} />
            {stats.dead.length > 0 && (
              <MiniTable title="บิลที่ยกเลิก"
                rows={stats.dead.map(b => [`${b.orderNumber} · ${b.cancel?.reason || '—'}${b.cancel?.by ? ` (โดย ${b.cancel.by} ${b.cancel.at})` : ''}`, money(b.total)])} />
            )}
          </div>
          <div className="bg-slate-100 rounded-xl border border-slate-200 p-3">
            <div className="text-xs font-semibold text-slate-500 mb-2 text-center">ตัวอย่างใบปิด ({pages.length} หน้า · กว้าง 80 มม.)</div>
            <div className="max-h-[80vh] overflow-y-auto space-y-2">
              {pages.length === 0 && <div className="w-[302px] h-40 flex items-center justify-center text-slate-400"><Loader2 className="animate-spin" /></div>}
              {pages.map((src, i) => <img key={i} src={src} alt={`หน้า ${i + 1}`} className="w-[302px] bg-white shadow-sm block mx-auto" />)}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Card({ label, value, sub, tone }) {
  return (
    <div className="bg-white rounded-xl border border-slate-200 p-4">
      <div className="text-xs font-semibold text-slate-500">{label}</div>
      <div className={`text-xl font-bold tabular-nums mt-1 ${tone}`}>{value}</div>
      <div className="text-xs text-slate-400 mt-0.5">{sub}</div>
    </div>
  );
}

function MiniTable({ title, rows }) {
  return (
    <div className="bg-white rounded-xl border border-slate-200 p-4">
      <div className="text-sm font-bold text-slate-700 mb-2">{title}</div>
      {rows.length === 0 ? <div className="text-sm text-slate-400">—</div> : (
        <table className="w-full text-sm">
          <tbody>
            {rows.map(([l, r], i) => (
              <tr key={i} className="border-b border-slate-50 last:border-0">
                <td className="py-1 text-slate-600">{l}</td>
                <td className="py-1 text-right tabular-nums font-semibold text-slate-800">{r}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
