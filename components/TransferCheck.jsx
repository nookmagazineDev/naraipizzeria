import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Search, Loader2, AlertCircle, RefreshCw, Download, Copy, Check, X, Receipt, Image as ImageIcon,
  CheckCircle2, XCircle, AlertTriangle, Clock, Banknote, ChevronLeft, ChevronRight, ArrowLeftRight, ListChecks,
} from 'lucide-react';
import * as XLSX from 'xlsx-js-style';
import { addSheet } from '../lib/xlsxSheet';
import { useBranches } from '../lib/useBranches';
import { normalizeOutletId } from '../lib/branches';
import { dateLabel } from '../lib/thaiDate';
import BankRecon from './BankRecon';

/*
 * ACC › ตรวจรายการโอนเงิน — สลิปที่ลูกค้าแนบผ่านหน้าสั่งอาหารของหำไหล (HumLai POS)
 *
 *   ระบบของ HumLai ส่งสลิปไปตรวจกับธนาคารทันทีที่ลูกค้าแนบ แล้วเก็บผลไว้ที่ dbo.SlipChecks
 *   หน้านี้ดึงทุกใบในช่วงวันที่มาไว้ที่เบราว์เซอร์ทีเดียว (/api/humlai-slips) แล้วกรอง/ค้นที่นี่
 *   → เปลี่ยนตัวกรองไม่ต้องยิงฐานซ้ำ · กดเลขบิล = ดึงบิลนั้นใบเดียว · กดรูป = ดึงรูปสลิปใบเดียว
 *
 * ปุ่ม Excel ส่งออกเท่าที่กรองอยู่ — 3 ชีท: รายการสลิป · สรุปรายวัน · สรุปตามสาขา
 * เลขอ้างอิงธนาคารเก็บเป็นข้อความ (ตัวเลขยาว ถ้าเป็นตัวเลข Excel จะปัดหลักท้ายทิ้ง)
 */

const PAGE = 100;
const MAX_DAYS = 93;
const money = (n) => Number(n || 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const amt = (n) => (n === null || n === undefined ? '—' : money(n));
const hm = (iso) => String(iso || '').slice(11, 16);
const thToday = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const addDays = (ymd, d) => new Date(Date.parse(`${ymd}T00:00:00Z`) + d * 864e5).toISOString().slice(0, 10);
const shortDT = (iso) => (iso ? `${dateLabel(iso.slice(0, 10))} ${hm(iso)}` : '—');

const QUICK = [
  { id: 'today', label: 'วันนี้', range: (t) => [t, t] },
  { id: 'yesterday', label: 'เมื่อวาน', range: (t) => [addDays(t, -1), addDays(t, -1)] },
  { id: '7d', label: '7 วัน', range: (t) => [addDays(t, -6), t] },
  { id: 'month', label: 'เดือนนี้', range: (t) => [`${t.slice(0, 8)}01`, t] },
  { id: 'lastMonth', label: 'เดือนก่อน', range: (t) => {
    const first = `${t.slice(0, 8)}01`;
    const last = addDays(first, -1);
    return [`${last.slice(0, 8)}01`, last];
  } },
];

const RESULTS = [
  { id: 'all', label: 'ทั้งหมด' },
  { id: 'passed', label: 'ผ่าน' },
  { id: 'failed', label: 'ไม่ผ่าน' },
  { id: 'duplicate', label: 'สลิปซ้ำ' },
  { id: 'error', label: 'ตรวจไม่ได้' },
  { id: 'waiting', label: 'รอธนาคาร' },
];

const KIND = {
  passed: { label: 'ผ่าน', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200', Icon: CheckCircle2 },
  failed: { label: 'ไม่ผ่าน', cls: 'bg-rose-50 text-rose-700 border-rose-200', Icon: XCircle },
  duplicate: { label: 'สลิปซ้ำ', cls: 'bg-orange-50 text-orange-700 border-orange-200', Icon: AlertTriangle },
  error: { label: 'ตรวจไม่ได้', cls: 'bg-slate-100 text-slate-600 border-slate-200', Icon: AlertCircle },
  waiting: { label: 'รอธนาคาร', cls: 'bg-sky-50 text-sky-700 border-sky-200', Icon: Clock },
};
const kindOf = (s) => (s.duplicate ? 'duplicate' : s.kind);
const kindLabel = (s) => KIND[kindOf(s)]?.label || s.kind;
const byLabel = (by) => (by === 'auto' ? 'อัตโนมัติ' : by || '');

async function getJson(url) {
  const r = await fetch(url, { cache: 'no-store' });
  const j = await r.json().catch(() => ({ message: `เซิร์ฟเวอร์ตอบกลับไม่ใช่ JSON (HTTP ${r.status})` }));
  if (!r.ok || j.status === 'error') throw new Error(j.message || j.error || `HTTP ${r.status}`);
  return j;
}

function CopyBtn({ text }) {
  const [done, setDone] = useState(false);
  if (!text) return null;
  return (
    <button type="button" title="คัดลอก"
      onClick={(e) => {
        e.stopPropagation();
        navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1200); }).catch(() => {});
      }}
      className="text-slate-300 hover:text-amber-600 shrink-0">
      {done ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
    </button>
  );
}

function Badge({ slip }) {
  const k = KIND[kindOf(slip)] || KIND.error;
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-semibold whitespace-nowrap ${k.cls}`}>
      <k.Icon size={12} /> {k.label}
    </span>
  );
}

function Modal({ title, onClose, children, wide }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3" onClick={onClose}>
      <div className={`bg-white rounded-2xl shadow-xl w-full ${wide ? 'max-w-2xl' : 'max-w-md'} max-h-[92vh] flex flex-col`} onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-3 border-b border-slate-100">
          <h3 className="font-bold text-slate-800">{title}</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700"><X size={18} /></button>
        </div>
        <div className="overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}

function ImageModal({ id, onClose }) {
  const [state, setState] = useState({ url: '', err: '' });
  useEffect(() => {
    let url = '';
    let alive = true;
    fetch(`/api/humlai-slips?image=${id}`, { cache: 'no-store' })
      .then(async (r) => {
        if (!r.ok) {
          const j = await r.json().catch(() => ({}));
          throw new Error(j.message || `HTTP ${r.status}`);
        }
        url = URL.createObjectURL(await r.blob());
        if (alive) setState({ url, err: '' });
      })
      .catch(err => { if (alive) setState({ url: '', err: err.message }); });
    return () => { alive = false; if (url) URL.revokeObjectURL(url); };
  }, [id]);
  return (
    <Modal title={`รูปสลิป #${id}`} onClose={onClose}>
      {state.err ? <p className="text-sm text-rose-600 flex gap-1.5"><AlertCircle size={16} className="shrink-0 mt-0.5" />{state.err}</p>
        : state.url ? <img src={state.url} alt="สลิปโอนเงิน" className="mx-auto max-h-[70vh] rounded-lg border border-slate-200" />
          : <p className="text-sm text-slate-500 flex items-center gap-2"><Loader2 size={16} className="animate-spin" /> กำลังโหลดรูป…</p>}
    </Modal>
  );
}

function BillModal({ slip, branchOf, onClose, onImage }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    getJson(`/api/humlai-slips?bill=${slip.id}`).then(setData).catch(e => setErr(e.message));
  }, [slip.id]);
  const b = data?.bill;
  return (
    <Modal title={`บิล ${slip.orderNumber}`} onClose={onClose} wide>
      {err ? <p className="text-sm text-rose-600 flex gap-1.5"><AlertCircle size={16} className="shrink-0 mt-0.5" />{err}</p>
        : !b ? <p className="text-sm text-slate-500 flex items-center gap-2"><Loader2 size={16} className="animate-spin" /> กำลังโหลดบิล…</p>
          : (
            <div className="space-y-4 text-sm">
              {b.cancelled && <div className="rounded-lg bg-rose-50 border border-rose-200 text-rose-700 px-3 py-2 font-semibold">บิลนี้ถูกยกเลิกแล้ว</div>}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2">
                <Info label="สาขา" value={branchOf(b.outletID, b.branchCode)} />
                <Info label="โต๊ะ" value={b.tableNo || '—'} />
                <Info label="ทานที่ร้าน/กลับบ้าน" value={b.dining === 'takeaway' ? 'กลับบ้าน' : b.dining ? 'ทานที่ร้าน' : '—'} />
                <Info label="เวลาชำระ" value={b.at ? shortDT(String(b.at).replace(' ', 'T')) : '—'} />
                <Info label="วิธีชำระ" value={b.paymentMethod || '—'} />
                <Info label="ปิดบิลโดย" value={b.by === 'auto' ? 'ตรวจสลิปอัตโนมัติ' : (b.by || b.staff || '—')} />
              </div>
              {!b.found ? <p className="text-slate-500">ไม่พบรายการอาหารของบิลนี้ในฐาน</p> : (
                <table className="w-full text-[13px]">
                  <thead><tr className="text-slate-500 border-b border-slate-200">
                    <th className="text-left font-semibold py-1.5">รายการ</th>
                    <th className="text-right font-semibold py-1.5 w-14">จำนวน</th>
                    <th className="text-right font-semibold py-1.5 w-24">ราคา</th>
                  </tr></thead>
                  <tbody>
                    {b.items.map((it, i) => (
                      <tr key={i} className="border-b border-slate-50 align-top">
                        <td className="py-1.5">{it.name}
                          {it.options.length > 0 && <div className="text-[11px] text-slate-400">{it.options.join(' · ')}</div>}
                        </td>
                        <td className="py-1.5 text-right tabular-nums">{it.qty}</td>
                        <td className="py-1.5 text-right tabular-nums">{money(it.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    {b.discountAmount > 0 && <tr><td colSpan={2} className="pt-2 text-right text-slate-500">ส่วนลด {b.discountName}</td><td className="pt-2 text-right tabular-nums text-rose-600">-{money(b.discountAmount)}</td></tr>}
                    <tr><td colSpan={2} className="pt-2 text-right font-bold">ยอดสุทธิ</td><td className="pt-2 text-right font-bold tabular-nums">{amt(b.total)}</td></tr>
                  </tfoot>
                </table>
              )}
              <div>
                <h4 className="font-semibold text-slate-700 mb-1.5">สลิปที่แนบมากับการชำระนี้ ({data.slips.length})</h4>
                <div className="space-y-1.5">
                  {data.slips.map(s => (
                    <div key={s.id} className={`rounded-lg border px-3 py-2 flex flex-wrap items-center gap-x-3 gap-y-1 ${s.id === slip.id ? 'border-amber-300 bg-amber-50/50' : 'border-slate-200'}`}>
                      <Badge slip={{ ...s, duplicate: s.kind === 'failed' && /ถูกใช้ชำระไปแล้ว/.test(s.reason) }} />
                      <span className="tabular-nums font-semibold">{amt(s.amount)}</span>
                      <span className="font-mono text-[12px] text-slate-600 break-all">{s.transRef || '—'}</span>
                      <span className="text-[12px] text-slate-500">{s.senderName}{s.senderBank ? ` · ${s.senderBank}` : ''}</span>
                      <span className="text-[11px] text-slate-400 ml-auto">{shortDT(s.at)}</span>
                      {s.hasImage && <button onClick={() => onImage(s.id)} className="text-amber-700 hover:underline text-[12px] inline-flex items-center gap-1"><ImageIcon size={13} />รูป</button>}
                      {s.reason && s.kind !== 'passed' && <div className="w-full text-[11px] text-slate-500">{s.reason}</div>}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
    </Modal>
  );
}

const Info = ({ label, value }) => (
  <div><div className="text-[11px] text-slate-400">{label}</div><div className="font-semibold text-slate-700">{value}</div></div>
);

function Tile({ label, value, sub, tone = 'slate', Icon }) {
  const tones = {
    slate: 'text-slate-800', emerald: 'text-emerald-700', rose: 'text-rose-700', orange: 'text-orange-700', amber: 'text-amber-700',
  };
  return (
    <div className="bg-white rounded-xl border border-slate-200 px-4 py-3">
      <div className="text-[11px] text-slate-500 flex items-center gap-1">{Icon && <Icon size={13} />}{label}</div>
      <div className={`text-xl font-bold tabular-nums ${tones[tone]}`}>{value}</div>
      {sub && <div className="text-[11px] text-slate-400 tabular-nums">{sub}</div>}
    </div>
  );
}

function SlipList() {
  const { branches } = useBranches({ activeOnly: false });
  const branchOf = useMemo(() => {
    const m = {};
    branches.forEach(b => { if (b.outletId) m[String(normalizeOutletId(b.outletId))] = b; });
    return (id, fallback) => m[String(normalizeOutletId(id))]?.code || fallback || (id == null ? '—' : `#${id}`);
  }, [branches]);

  const today = thToday();
  const [quick, setQuick] = useState('today');
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [data, setData] = useState(null);   // { slips, truncated, ready, from, to }
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);

  const [branch, setBranch] = useState('');
  const [result, setResult] = useState('all');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(0);
  const [billSlip, setBillSlip] = useState(null);
  const [imageId, setImageId] = useState(null);

  const load = useCallback((f, t) => {
    const [a, b] = f <= t ? [f, t] : [t, f];
    if ((Date.parse(b) - Date.parse(a)) / 864e5 + 1 > MAX_DAYS) { setErr(`เลือกช่วงวันที่ได้ไม่เกิน ${MAX_DAYS} วัน`); return; }
    setLoading(true);
    setErr('');
    getJson(`/api/humlai-slips?start=${a}&end=${b}`)
      .then(j => { setData({ ...j, from: a, to: b }); setPage(0); })
      .catch(e => setErr(e.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { load(today, today); }, [load, today]);

  const pickQuick = (qk) => {
    const [a, b] = qk.range(today);
    setQuick(qk.id); setFrom(a); setTo(b); load(a, b);
  };

  const slips = data?.slips || [];
  const branchOptions = useMemo(() => {
    const set = new Map();
    slips.forEach(s => set.set(String(s.outletID), branchOf(s.outletID, s.branchCode)));
    return [...set.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [slips, branchOf]);

  const needle = q.trim().toLowerCase();
  const inBranch = useMemo(() => slips.filter(s => !branch || String(s.outletID) === branch), [slips, branch]);
  const filtered = useMemo(() => inBranch.filter(s => {
    if (result === 'duplicate' && !s.duplicate) return false;
    if (result === 'failed' && (s.kind !== 'failed' || s.duplicate)) return false;
    if (!['all', 'duplicate', 'failed'].includes(result) && s.kind !== result) return false;
    if (!needle) return true;
    return [s.transRef, s.senderName, s.senderBank, s.orderNumber, s.tableNo, s.reason, String(s.amount ?? '')]
      .some(v => String(v || '').toLowerCase().includes(needle));
  }), [inBranch, result, needle]);

  useEffect(() => { setPage(0); }, [branch, result, needle]);

  const stats = useMemo(() => {
    const st = { total: inBranch.length, passed: 0, passedAmt: 0, failed: 0, dup: 0, error: 0, waiting: 0, bills: 0 };
    inBranch.forEach(s => {
      if (s.kind === 'passed') { st.passed++; st.passedAmt += Number(s.amount) || 0; }
      else if (s.duplicate) st.dup++;
      else if (s.kind === 'failed') st.failed++;
      else if (s.kind === 'waiting') st.waiting++;
      else st.error++;
    });
    st.bills = new Set(inBranch.filter(s => s.orderNumber).map(s => `${s.outletID}#${s.orderNumber}`)).size;
    return st;
  }, [inBranch]);
  const countOf = (id) => ({ all: stats.total, passed: stats.passed, failed: stats.failed, duplicate: stats.dup, error: stats.error, waiting: stats.waiting }[id]);

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const shown = filtered.slice(page * PAGE, page * PAGE + PAGE);
  const groups = useMemo(() => {
    const out = [];
    shown.forEach(s => {
      const d = s.at.slice(0, 10);
      if (!out.length || out[out.length - 1].day !== d) out.push({ day: d, rows: [] });
      out[out.length - 1].rows.push(s);
    });
    return out;
  }, [shown]);
  const dayTotals = useMemo(() => {
    const m = {};
    filtered.forEach(s => {
      const d = s.at.slice(0, 10);
      m[d] = m[d] || { n: 0, passed: 0 };
      m[d].n++;
      if (s.kind === 'passed') m[d].passed += Number(s.amount) || 0;
    });
    return m;
  }, [filtered]);

  const exportXlsx = () => {
    if (!filtered.length) return;
    const wb = XLSX.utils.book_new();
    const rows = [...filtered].sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id);
    const sumPassed = rows.reduce((s, r) => s + (r.kind === 'passed' ? Number(r.amount) || 0 : 0), 0);
    addSheet(wb, 'รายการสลิป', [
      ['วันที่', 'เวลาแนบ', 'สาขา', 'โต๊ะ', 'ยอดที่ต้องจ่าย', 'ยอดในสลิป', 'เลขอ้างอิงธนาคาร', 'เวลาในสลิป',
        'ชื่อผู้โอน', 'ธนาคารผู้โอน', 'บัญชีผู้รับ', 'ผลตรวจ', 'เหตุผล', 'เลขบิล', 'ปิดบิลโดย', 'รหัสสลิป'],
      ...rows.map(s => [s.at.slice(0, 10), hm(s.at), branchOf(s.outletID, s.branchCode), s.tableNo,
        s.expected ?? '', s.amount ?? '', String(s.transRef || ''), s.slipAt ? s.slipAt.replace('T', ' ').slice(0, 16) : '',
        s.senderName, s.senderBank, s.receiver, kindLabel(s), s.kind === 'passed' ? '' : s.reason,
        s.orderNumber, byLabel(s.billBy), s.id]),
      ['รวม (เฉพาะที่ผ่าน)', '', '', '', '', sumPassed, '', '', '', '', '', `${rows.length} ใบ`, '', '', '', ''],
    ], [11, 7, 7, 7, 12, 12, 26, 16, 22, 14, 18, 10, 34, 14, 14, 9], { money: [4, 5], total: true });

    const byDay = {};
    rows.forEach(s => {
      const d = s.at.slice(0, 10);
      const r = byDay[d] = byDay[d] || { n: 0, passed: 0, amt: 0, failed: 0, dup: 0, other: 0 };
      r.n++;
      if (s.kind === 'passed') { r.passed++; r.amt += Number(s.amount) || 0; }
      else if (s.duplicate) r.dup++;
      else if (s.kind === 'failed') r.failed++;
      else r.other++;
    });
    const dayRows = Object.keys(byDay).sort().map(d => [d, byDay[d].n, byDay[d].passed, byDay[d].amt, byDay[d].failed, byDay[d].dup, byDay[d].other]);
    const sumCol = (i) => dayRows.reduce((s, r) => s + r[i], 0);
    addSheet(wb, 'สรุปรายวัน', [
      ['วันที่', 'สลิปทั้งหมด', 'ผ่าน', 'ยอดโอนที่ผ่าน', 'ไม่ผ่าน', 'สลิปซ้ำ', 'ตรวจไม่ได้/รอ'],
      ...dayRows,
      ['รวม', sumCol(1), sumCol(2), sumCol(3), sumCol(4), sumCol(5), sumCol(6)],
    ], [12, 11, 8, 15, 9, 9, 13], { money: [3], total: true });

    const byBr = {};
    rows.forEach(s => {
      const k = branchOf(s.outletID, s.branchCode);
      const r = byBr[k] = byBr[k] || { n: 0, passed: 0, amt: 0, bad: 0 };
      r.n++;
      if (s.kind === 'passed') { r.passed++; r.amt += Number(s.amount) || 0; } else r.bad++;
    });
    const brRows = Object.keys(byBr).sort().map(k => [k, byBr[k].n, byBr[k].passed, byBr[k].amt, byBr[k].bad]);
    addSheet(wb, 'สรุปตามสาขา', [
      ['สาขา', 'สลิปทั้งหมด', 'ผ่าน', 'ยอดโอนที่ผ่าน', 'ไม่ผ่าน/อื่น ๆ'],
      ...brRows,
      ['รวม', ...[1, 2, 3, 4].map(i => brRows.reduce((s, r) => s + r[i], 0))],
    ], [10, 11, 8, 15, 13], { money: [3], total: true });

    const brTag = branch ? `_${branchOf(branch)}` : '';
    XLSX.writeFile(wb, `transfer-check_${data.from}_${data.to}${brTag}.xlsx`);
  };

  return (
    <div className="space-y-4">
      {/* ───── ตัวกรอง ───── */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {QUICK.map(qk => (
            <button key={qk.id} onClick={() => pickQuick(qk)} disabled={loading}
              className={`px-3 py-1 rounded-full text-xs font-semibold border ${quick === qk.id ? 'bg-amber-50 border-amber-400 text-amber-700' : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50'}`}>
              {qk.label}
            </button>
          ))}
          <div className="flex items-center gap-1.5 text-xs text-slate-500">
            <input type="date" value={from} max={today} onChange={e => { setFrom(e.target.value); setQuick(''); }}
              className="border border-slate-200 rounded-lg px-2 py-1 text-slate-700" />
            ถึง
            <input type="date" value={to} max={today} onChange={e => { setTo(e.target.value); setQuick(''); }}
              className="border border-slate-200 rounded-lg px-2 py-1 text-slate-700" />
            <button onClick={() => load(from, to)} disabled={loading || !from || !to}
              className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-900 text-white font-semibold disabled:opacity-40">
              {loading ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} ดึงข้อมูล
            </button>
          </div>
          <button onClick={exportXlsx} disabled={!filtered.length} title="ส่งออกรายการที่กรองอยู่เป็น Excel"
            className="ml-auto inline-flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white disabled:bg-slate-200 disabled:text-slate-400">
            <Download size={14} /> Excel
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select value={branch} onChange={e => setBranch(e.target.value)}
            className="border border-slate-200 rounded-lg px-2 py-1.5 text-xs text-slate-700 bg-white">
            <option value="">ทุกสาขา</option>
            {branchOptions.map(([id, code]) => <option key={id} value={id}>{code}</option>)}
          </select>
          <div className="flex flex-wrap gap-1">
            {RESULTS.map(r => (
              <button key={r.id} onClick={() => setResult(r.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${result === r.id ? 'bg-slate-800 border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50'}`}>
                {r.label} <span className="opacity-60 tabular-nums">{countOf(r.id) ?? 0}</span>
              </button>
            ))}
          </div>
          <div className="relative flex-1 min-w-[200px]">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="ค้นเลขอ้างอิง / ชื่อผู้โอน / เลขบิล / โต๊ะ / ยอด…"
              className="w-full border border-slate-200 rounded-lg pl-8 pr-2 py-1.5 text-xs" />
          </div>
        </div>
      </div>

      {err && <div className="rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm px-4 py-3 flex gap-2"><AlertCircle size={16} className="shrink-0 mt-0.5" />{err}</div>}
      {data && !data.ready && <div className="rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-sm px-4 py-3">ฐานหำไหลยังไม่มีตารางตรวจสลิป (SlipChecks) — ยังไม่เคยเปิดใช้ระบบตรวจสลิป</div>}
      {data?.truncated && <div className="rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-sm px-4 py-3">ข้อมูลเกิน 20,000 ใบ แสดงเฉพาะ 20,000 ใบล่าสุด — เลือกช่วงวันที่สั้นลง</div>}

      {/* ───── สรุป ───── */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <Tile label="สลิปทั้งหมด" value={stats.total.toLocaleString()} sub={`${stats.bills.toLocaleString()} บิล`} Icon={Receipt} />
        <Tile label="ยอดโอนที่ผ่าน" value={money(stats.passedAmt)} sub="บาท" tone="amber" Icon={Banknote} />
        <Tile label="ผ่าน" value={stats.passed.toLocaleString()} tone="emerald" Icon={CheckCircle2} />
        <Tile label="ไม่ผ่าน" value={stats.failed.toLocaleString()} sub={stats.error + stats.waiting ? `ตรวจไม่ได้/รอ ${stats.error + stats.waiting}` : ''} tone="rose" Icon={XCircle} />
        <Tile label="สลิปซ้ำ" value={stats.dup.toLocaleString()} sub="ใช้ชำระไปแล้ว" tone="orange" Icon={AlertTriangle} />
      </div>

      {/* ───── ตาราง ───── */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        {loading && !data ? (
          <div className="p-10 text-center text-slate-500 text-sm flex items-center justify-center gap-2"><Loader2 size={16} className="animate-spin" /> กำลังดึงรายการโอนเงิน…</div>
        ) : !filtered.length ? (
          <div className="p-10 text-center text-slate-400 text-sm">{data ? 'ไม่มีสลิปตามเงื่อนไขนี้' : ''}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px] min-w-[1000px]">
              <thead className="bg-slate-50 text-slate-500 text-[11px]">
                <tr>
                  <th className="text-left font-semibold px-3 py-2 w-14">เวลา</th>
                  <th className="text-left font-semibold px-2 py-2 w-14">สาขา</th>
                  <th className="text-left font-semibold px-2 py-2 w-14">โต๊ะ</th>
                  <th className="text-right font-semibold px-2 py-2 w-28">ยอดโอน</th>
                  <th className="text-left font-semibold px-2 py-2">เลขอ้างอิงธนาคาร</th>
                  <th className="text-left font-semibold px-2 py-2">ผู้โอน</th>
                  <th className="text-left font-semibold px-2 py-2">ผลตรวจ</th>
                  <th className="text-left font-semibold px-2 py-2 w-32">บิล</th>
                  <th className="px-3 py-2 w-10" />
                </tr>
              </thead>
              <tbody>
                {groups.map(g => (
                  <React.Fragment key={g.day}>
                    <tr className="bg-amber-50/60 border-y border-amber-100">
                      <td colSpan={9} className="px-3 py-1.5 text-[12px] font-semibold text-amber-800">
                        {dateLabel(g.day)}
                        <span className="font-normal text-amber-700/80"> · {dayTotals[g.day]?.n} ใบ · โอนผ่าน {money(dayTotals[g.day]?.passed)} บาท</span>
                      </td>
                    </tr>
                    {g.rows.map(s => {
                      const mismatch = s.expected !== null && s.amount !== null && Math.abs(s.expected - s.amount) > 0.009;
                      return (
                        <tr key={s.id} className="border-b border-slate-100 hover:bg-slate-50/60 align-top">
                          <td className="px-3 py-2 tabular-nums text-slate-600">{hm(s.at)}</td>
                          <td className="px-2 py-2 font-semibold text-slate-700">{branchOf(s.outletID, s.branchCode)}</td>
                          <td className="px-2 py-2 text-slate-600">{s.tableNo || '—'}{s.dining === 'takeaway' && <div className="text-[10px] text-slate-400">กลับบ้าน</div>}</td>
                          <td className="px-2 py-2 text-right tabular-nums">
                            <div className="font-semibold text-slate-800">{amt(s.amount)}</div>
                            {mismatch && <div className="text-[10px] text-rose-600">ต้องจ่าย {money(s.expected)}</div>}
                          </td>
                          <td className="px-2 py-2">
                            {s.transRef ? (
                              <div className="flex items-center gap-1.5"><span className="font-mono text-[12px] text-slate-700 break-all">{s.transRef}</span><CopyBtn text={s.transRef} /></div>
                            ) : <span className="text-slate-300">—</span>}
                            {s.slipAt && <div className="text-[10px] text-slate-400">ในสลิป {shortDT(s.slipAt)}</div>}
                          </td>
                          <td className="px-2 py-2">
                            <div className="text-slate-700">{s.senderName || '—'}</div>
                            {s.senderBank && <div className="text-[10px] text-slate-400">{s.senderBank}</div>}
                          </td>
                          <td className="px-2 py-2 max-w-[240px]">
                            <Badge slip={s} />
                            {s.kind !== 'passed' && s.reason && <div className="text-[11px] text-slate-500 mt-0.5">{s.reason}</div>}
                          </td>
                          <td className="px-2 py-2">
                            {s.orderNumber ? (
                              <>
                                <button onClick={() => setBillSlip(s)} className="font-mono text-[12px] text-amber-700 hover:underline font-semibold">{s.orderNumber}</button>
                                <div className="text-[10px] text-slate-400">{s.billBy === 'auto' ? 'ปิดอัตโนมัติ' : s.billBy ? `โดย ${s.billBy}` : ''}</div>
                              </>
                            ) : <span className="text-slate-300">—</span>}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {s.hasImage && <button onClick={() => setImageId(s.id)} title="ดูรูปสลิป" className="text-slate-400 hover:text-amber-600"><ImageIcon size={16} /></button>}
                          </td>
                        </tr>
                      );
                    })}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {filtered.length > PAGE && (
          <div className="flex items-center justify-between px-4 py-2 border-t border-slate-100 text-xs text-slate-500">
            <span>แสดง {page * PAGE + 1}–{Math.min(filtered.length, (page + 1) * PAGE)} จาก {filtered.length.toLocaleString()} ใบ</span>
            <div className="flex items-center gap-1">
              <button onClick={() => setPage(p => Math.max(0, p - 1))} disabled={page === 0} className="p-1 rounded hover:bg-slate-100 disabled:opacity-30"><ChevronLeft size={16} /></button>
              <span className="tabular-nums">{page + 1}/{pages}</span>
              <button onClick={() => setPage(p => Math.min(pages - 1, p + 1))} disabled={page >= pages - 1} className="p-1 rounded hover:bg-slate-100 disabled:opacity-30"><ChevronRight size={16} /></button>
            </div>
          </div>
        )}
      </div>

      {billSlip && <BillModal slip={billSlip} branchOf={branchOf} onClose={() => setBillSlip(null)} onImage={setImageId} />}
      {imageId && <ImageModal id={imageId} onClose={() => setImageId(null)} />}
    </div>
  );
}

/* แท็บ: รายการสลิป · กระทบยอดกับธนาคาร — ซ่อนแทนการถอด จะได้ไม่เสียตัวกรอง/ไฟล์ที่เลือกไว้ตอนสลับไปมา */
export default function TransferCheck() {
  const { branches } = useBranches({ activeOnly: false });
  const branchOf = useMemo(() => {
    const m = {};
    branches.forEach(b => { if (b.outletId) m[String(normalizeOutletId(b.outletId))] = b; });
    return (id, fallback) => m[String(normalizeOutletId(id))]?.code || fallback || (id == null ? '—' : `#${id}`);
  }, [branches]);
  const [tab, setTab] = useState('slips');
  const Tab = ({ id, Icon, label }) => (
    <button onClick={() => setTab(id)}
      className={`px-4 py-2 text-sm flex items-center gap-1.5 -mb-px border-b-2 ${tab === id ? 'font-bold text-amber-700 border-amber-500' : 'text-slate-500 border-transparent hover:text-slate-700'}`}>
      <Icon size={14} />{label}
    </button>
  );
  return (
    <div className="space-y-4">
      <div className="flex gap-1 border-b border-slate-200 overflow-x-auto">
        <Tab id="slips" Icon={ListChecks} label="รายการสลิป" />
        <Tab id="bank" Icon={ArrowLeftRight} label="กระทบยอดกับธนาคาร" />
      </div>
      <div className={tab === 'slips' ? '' : 'hidden'}><SlipList /></div>
      <div className={tab === 'bank' ? '' : 'hidden'}><BankRecon branchOf={branchOf} /></div>
    </div>
  );
}
