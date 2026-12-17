import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Upload, FileSpreadsheet, CheckCircle2, AlertTriangle, XCircle, HelpCircle, Banknote, ArrowLeftRight,
  Download, ChevronDown, ChevronRight, Loader2, AlertCircle, Hash, Image as ImageIcon, CornerDownRight, Ban,
} from 'lucide-react';
import * as XLSX from 'xlsx-js-style';
import { addSheet } from '../lib/xlsxSheet';
import TableDayModal from './TableDayModal';
import SlipImageModal from './SlipImageModal';
import VoidBillDialog from './VoidBillDialog';
import { hasPerm } from '../lib/permissions';
import { dateLabel } from '../lib/thaiDate';
import {
  parseKshop, reconcile, sofLabel, SLIP_WINDOW, BILL_BEFORE, BILL_AFTER,
} from '../lib/bankRecon';

/*
 * ACC › ตรวจรายการโอนเงิน › กระทบยอดกับธนาคาร
 *
 *   1) อัปโหลดรายงาน K SHOP (DETAIL_KSHOP_REF_….xls / .csv) — อ่านในเบราว์เซอร์ ไม่ได้เก็บไฟล์ไว้ที่ไหน
 *   2) ดึงสลิป (/api/humlai-slips) + บิล (/api/humlai-slips?bills=1) ของวันในไฟล์
 *   3) จับคู่ตาม lib/bankRecon.js แล้วแบ่ง 4 กลุ่ม:
 *        เงินเข้าแต่หาไม่เจอ · ระบบว่าโอนแต่ไม่มีเงินเข้า · ประกบกับบิลที่ไม่ได้ตรวจสลิป · ตรงกับสลิป
 *
 * รหัสร้าน K SHOP → สาขา: จำไว้ในเบราว์เซอร์ (เลือกครั้งเดียว) · มีสาขาเดียวในวันนั้นก็เลือกให้เอง
 */

const money = (n) => Number(n || 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const hm = (s) => (/[T ](\d{2}:\d{2})/.exec(String(s || '')) || [])[1] || '—';
const gap = (d) => `${d > 0 ? '+' : ''}${d} นาที`;
const outletKey = (mid) => `naraiKshopOutlet:${mid}`;
const remember = (mid, outlet) => { try { localStorage.setItem(outletKey(mid), String(outlet)); } catch { /* ไม่มี storage ก็ไม่เป็นไร */ } };
const recall = (mid) => { try { return localStorage.getItem(outletKey(mid)) || ''; } catch { return ''; } };

async function getJson(url) {
  const r = await fetch(url, { cache: 'no-store' });
  const j = await r.json().catch(() => ({ message: `เซิร์ฟเวอร์ตอบกลับไม่ใช่ JSON (HTTP ${r.status})` }));
  if (!r.ok || j.status === 'error') throw new Error(j.message || j.error || `HTTP ${r.status}`);
  return j;
}

/**
 * ไฟล์ .xls ของ K SHOP จริง ๆ เป็นข้อความ CSV (ชื่อไฟล์เลยมักเป็น .xls.csv) → เจอหัวคอลัมน์ MERID = อ่านเป็นข้อความ
 * ถ้าเป็น Excel จริง (เปิดแล้วเซฟใหม่) ให้ xlsx แปลงเป็น CSV ก่อน
 */
async function readBankFile(file) {
  const buf = await file.arrayBuffer();
  const text = new TextDecoder('utf-8').decode(buf);
  if (/MERID/i.test(text.slice(0, 4000))) return parseKshop(text);
  const wb = XLSX.read(buf, { type: 'array', raw: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  return parseKshop(XLSX.utils.sheet_to_csv(ws, { rawNumbers: true }));
}

function Tile({ label, n, amt, tone, Icon, sub, active, onClick }) {
  const t = { slate: 'text-slate-800', emerald: 'text-emerald-700', amber: 'text-amber-700', rose: 'text-rose-700', orange: 'text-orange-700' }[tone];
  const ring = { slate: 'ring-slate-400', emerald: 'ring-emerald-400', amber: 'ring-amber-400', rose: 'ring-rose-400', orange: 'ring-orange-400' }[tone];
  return (
    <button type="button" onClick={onClick} title={active ? 'กดอีกครั้งเพื่อแสดงทุกกลุ่ม' : 'กดเพื่อดูเฉพาะกลุ่มนี้'}
      className={`text-left bg-white rounded-xl border px-4 py-3 transition hover:shadow-md hover:border-slate-300 ${active ? `ring-2 ${ring} border-transparent shadow-md` : 'border-slate-200'}`}>
      <div className="text-[11px] text-slate-500 flex items-center gap-1"><Icon size={13} />{label}</div>
      <div className={`text-xl font-bold tabular-nums ${t}`}>{n.toLocaleString()} <span className="text-sm font-semibold">รายการ</span></div>
      <div className="text-[11px] text-slate-400 tabular-nums">{money(amt)} บาท{sub ? ` · ${sub}` : ''}</div>
    </button>
  );
}

function Section({ tone, Icon, title, count, hint, children, open = true, onToggle }) {
  const c = {
    rose: 'border-rose-200 bg-rose-50 text-rose-800', orange: 'border-orange-200 bg-orange-50 text-orange-800',
    amber: 'border-amber-200 bg-amber-50 text-amber-800', emerald: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    slate: 'border-slate-200 bg-slate-50 text-slate-800',
  }[tone];
  const Head = onToggle ? 'button' : 'div';
  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      <Head onClick={onToggle} className={`w-full text-left px-4 py-2.5 ${open ? 'border-b' : ''} ${c} flex flex-wrap items-center gap-x-2 gap-y-0.5`}>
        <Icon size={16} /><span className="font-bold text-sm">{title}</span><span className="text-xs font-semibold opacity-70">{count}</span>
        {hint && <span className="text-[11px] opacity-70 md:ml-2 w-full md:w-auto">{hint}</span>}
        {onToggle && <span className="ml-auto">{open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</span>}
      </Head>
      {open && children}
    </div>
  );
}

const PILL = {
  slip: 'bg-emerald-50 border-emerald-200 text-emerald-700',
  bill: 'bg-amber-50 border-amber-200 text-amber-700',
  unmatched: 'bg-rose-50 border-rose-200 text-rose-700',
};

const th = 'text-left font-semibold px-3 py-2 text-[11px] text-slate-500 whitespace-nowrap';
const td = 'px-3 py-2 text-[13px] align-top';

const SLIP_KIND = {
  passed: ['ผ่าน', 'bg-emerald-50 border-emerald-200 text-emerald-700'],
  failed: ['ไม่ผ่าน', 'bg-rose-50 border-rose-200 text-rose-700'],
};
const slipKind = (s) => SLIP_KIND[s.kind] || ['ตรวจไม่ได้', 'bg-slate-100 border-slate-200 text-slate-600'];
const bankText = (r) => `${r.time} · ${money(r.amount)} · ${sofLabel(r.sof)}`;

/** ปุ่มดูรูปสลิป (มีรูปเท่านั้น) */
const SlipImgBtn = ({ s, onImage }) => (s?.hasImage
  ? <button type="button" onClick={() => onImage(s)} title="ดูรูปสลิป"
      className="inline-flex items-center gap-0.5 text-amber-700 hover:underline font-semibold"><ImageIcon size={12} />ดูสลิป</button>
  : null);

/** สลิป 1 ใบแบบย่อ: ผล · เวลา · ยอด · บิล/โต๊ะ · ผู้โอน · เลขอ้างอิง · ดูสลิป */
function SlipChip({ s, Tbl, onImage }) {
  const [label, cls] = slipKind(s);
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
      <span className={`text-[10px] px-1.5 rounded-full border font-semibold ${cls}`}>สลิป{label}</span>
      <span className="tabular-nums">{hm(s.slipAt || s.at)} · {s.amount == null ? '—' : money(s.amount)}</span>
      {s.orderNumber && <span className="font-mono text-amber-700">{s.orderNumber}</span>}
      <Tbl t={s.tableNo} order={s.orderNumber} small />
      {s.senderName && <span>{s.senderName}</span>}
      {s.transRef && <span className="font-mono text-[10px] text-slate-400">{s.transRef}</span>}
      <SlipImgBtn s={s} onImage={onImage} />
    </span>
  );
}

/**
 * รายละเอียดของสิ่งที่คำใบ้พูดถึง (lib/bankRecon.js → near)
 *   เงินเข้าหาไม่เจอ:    { slip, match? } | { bill }
 *   ระบบว่าโอนไม่มีเงิน: { bank, match? }   (match.kind = 'slip' | 'bill')
 */
function NearBox({ near, Tbl, onImage }) {
  if (!near) return null;
  const line = 'mt-1 flex items-start gap-1 text-[11px] text-slate-600';
  const how = (m) => (m.how === 'ref' ? 'เลข K SHOP' : `ยอด+เวลา ${gap(m.diff)}`);
  return (
    <div className="mt-1 rounded-lg bg-slate-50 border border-slate-200 px-2 py-1.5">
      {near.slip && <div className="text-[11px] text-slate-600"><SlipChip s={near.slip} Tbl={Tbl} onImage={onImage} /></div>}
      {near.slip && near.match && (
        <div className={line}><CornerDownRight size={12} className="shrink-0 mt-0.5 text-slate-400" />
          <span>ใช้จับคู่กับเงินเข้า <b className="tabular-nums">{bankText(near.match.bank)}</b>
            {near.match.bank.ref && <span className="font-mono text-[10px] text-slate-400"> {near.match.bank.ref}</span>}
            <span className="text-slate-400"> ({how(near.match)})</span></span>
        </div>
      )}
      {near.bill && (
        <div className="text-[11px] text-slate-600 flex flex-wrap items-center gap-x-1.5">
          <span className="text-[10px] px-1.5 rounded-full border font-semibold bg-amber-50 border-amber-200 text-amber-700">บิล</span>
          <span className="font-mono text-amber-700">{near.bill.orderNumber}</span>
          <span className="tabular-nums">{hm(near.bill.at)} · {money(near.bill.total)}</span>
          <Tbl t={near.bill.tableNo} order={near.bill.orderNumber} small />
          <span>{near.bill.method || '—'}{near.bill.staff ? ` · ${near.bill.staff}` : ''}</span>
        </div>
      )}
      {near.bank && (
        <div className="text-[11px] text-slate-600">
          เงินเข้า <b className="tabular-nums">{bankText(near.bank)}</b>
          {near.bank.ref && <span className="font-mono text-[10px] text-slate-400"> {near.bank.ref}</span>}
        </div>
      )}
      {near.bank && near.match && (
        <div className={line}><CornerDownRight size={12} className="shrink-0 mt-0.5 text-slate-400" />
          {near.match.kind === 'slip'
            ? <span className="flex flex-wrap items-center gap-x-1.5">จับคู่กับ <SlipChip s={near.match.slip} Tbl={Tbl} onImage={onImage} /><span className="text-slate-400">({how(near.match)})</span></span>
            : <span className="flex flex-wrap items-center gap-x-1.5">จับคู่กับบิล <span className="font-mono text-amber-700">{near.match.bill.orderNumber}</span>
                <span className="tabular-nums">{hm(near.match.bill.at)} · โอน {money(near.match.bill.transfer)}</span>
                <Tbl t={near.match.bill.tableNo} order={near.match.bill.orderNumber} small />
                <span>{near.match.bill.method || '—'}{near.match.bill.staff ? ` · ${near.match.bill.staff}` : ''}</span>
                <span className="text-slate-400">({gap(near.match.diff)})</span></span>}
        </div>
      )}
    </div>
  );
}

const BankCells = ({ r, tone = '' }) => (
  <>
    <td className={`${td} tabular-nums font-semibold whitespace-nowrap`}>{r.time}</td>
    <td className={`${td} text-right tabular-nums font-bold whitespace-nowrap ${tone}`}>{money(r.amount)}</td>
    <td className={`${td} whitespace-nowrap`}>{sofLabel(r.sof)}</td>
    <td className={`${td} font-mono text-[12px] text-slate-500 whitespace-nowrap`}>{r.ref || '—'}</td>
  </>
);

export default function BankRecon({ branchOf }) {
  const inputRef = useRef(null);
  const [drag, setDrag] = useState(false);
  const [file, setFile] = useState(null);       // { name, parsed }
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);
  const [sys, setSys] = useState(null);         // { slips, bills }
  const [outlet, setOutlet] = useState('');
  const [showOk, setShowOk] = useState(false);
  const [view, setView] = useState('');        // '' = ทุกกลุ่ม · กดการ์ด = ดูเฉพาะกลุ่มนั้น
  const listRef = useRef(null);
  const pick = (v) => {
    setView(cur => (cur === v ? '' : v));
    setTimeout(() => listRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };
  const shown = (v) => !view || view === v;

  const onFile = async (f) => {
    if (!f) return;
    setErr(''); setSys(null); setFile(null); setLoading(true); setView('');
    try {
      const parsed = await readBankFile(f);
      setFile({ name: f.name, parsed });
      const start = parsed.dates[0];
      const end = parsed.dates[parsed.dates.length - 1];
      const [s, b] = await Promise.all([
        getJson(`/api/humlai-slips?start=${start}&end=${end}`),
        getJson(`/api/humlai-slips?bills=1&start=${start}&end=${end}`),
      ]);
      const slips = s.slips || [];
      const bills = b.bills || [];
      setSys({ slips, bills, ready: s.ready !== false });
      const present = [...new Set([...slips, ...bills].map(x => String(x.outletID)))];
      const saved = recall(parsed.merchantId);
      setOutlet(present.includes(saved) ? saved : (present[0] || saved || ''));
    } catch (e) {
      setErr(e.message);
    } finally {
      setLoading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const outlets = useMemo(() => {
    if (!sys) return [];
    const m = new Map();
    [...sys.slips, ...sys.bills].forEach(x => m.set(String(x.outletID), branchOf(x.outletID, x.branchCode)));
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [sys, branchOf]);

  const mine = useMemo(() => {
    if (!sys) return { slips: [], bills: [] };
    const ok = (x) => !outlet || String(x.outletID) === outlet;
    return { slips: sys.slips.filter(ok), bills: sys.bills.filter(ok) };
  }, [sys, outlet]);

  const result = useMemo(() => {
    if (!file || !sys) return null;
    return reconcile({ bank: file.parsed.rows, slips: mine.slips, bills: mine.bills });
  }, [file, sys, mine]);

  // กดที่โต๊ะ → บิล/สลิป/เงินเข้าทั้งหมดของโต๊ะนั้น (TableDayModal)
  const [tableOpen, setTableOpen] = useState(null);
  const [slipImg, setSlipImg] = useState(null);   // สลิปที่กำลังดูรูป
  // ปุ่มยกเลิกบิล (กลุ่ม "ระบบว่าโอน แต่ธนาคารไม่มี") — เฉพาะบัญชีที่มีสิทธิ์ voidHumlaiBill · ยกเลิกจริงที่ POS
  const [me, setMe] = useState(null);
  const [voidOpen, setVoidOpen] = useState(null);   // แถวที่กำลังจะยกเลิก
  const [voided, setVoided] = useState({});         // เลขบิล → ผลการยกเลิก (แสดงในแถวจนกว่าจะโหลดไฟล์ใหม่)
  useEffect(() => {
    fetch('/api/auth', { cache: 'no-store' }).then(r => r.json()).then(j => setMe(j?.data?.user || null)).catch(() => {});
  }, []);
  const canVoid = hasPerm(me, 'voidHumlaiBill');
  const Tbl = ({ t, small, order }) => (t
    ? <button type="button" onClick={() => setTableOpen({ t, order })} title="ดูข้อมูลของโต๊ะนี้"
        className={`font-semibold text-sky-700 hover:underline ${small ? 'text-[11px]' : ''}`}>{small ? `โต๊ะ ${t}` : t}</button>
    : (small ? null : '—'));

  // ผลของเงินเข้าแต่ละรายการ (การ์ด "เงินเข้าธนาคาร")
  const byBank = useMemo(() => {
    const m = new Map();
    if (!result) return m;
    result.matchedSlip.forEach(x => m.set(x.bank.seq, {
      kind: 'slip', table: x.slip.tableNo, order: x.slip.orderNumber, label: x.how === 'ref' ? 'สลิป · เลข K SHOP' : 'สลิป · ยอด+เวลา',
      detail: `${x.slip.orderNumber ? `บิล ${x.slip.orderNumber} · ` : ''}${x.slip.senderName || ''}${x.how === 'time' ? ` · ${gap(x.diff)}` : ''}`,
    }));
    result.matchedBill.forEach(x => m.set(x.bank.seq, {
      kind: 'bill', table: x.bill.tableNo, order: x.bill.orderNumber, label: 'บิลไม่ได้ตรวจสลิป', detail: `บิล ${x.bill.orderNumber} · ${hm(x.bill.at)} · ${x.bill.method} · ${gap(x.diff)}`,
    }));
    result.unmatchedBank.forEach(x => m.set(x.bank.seq, { kind: 'unmatched', label: 'หาไม่เจอ', detail: x.hint }));
    return m;
  }, [result]);

  const pickOutlet = (v) => { setOutlet(v); if (file) remember(file.parsed.merchantId, v); };

  const exportXlsx = () => {
    if (!result) return;
    const p = file.parsed;
    const wb = XLSX.utils.book_new();
    const st = result.stats;
    addSheet(wb, 'สรุป', [
      ['หัวข้อ', 'รายการ', 'จำนวนเงิน'],
      ['เงินเข้าธนาคาร (ไฟล์ K SHOP)', st.bank.n, st.bank.amt],
      ['ตรงกับสลิปที่ตรวจผ่าน', st.slip.n, st.slip.amt],
      ['  — จับคู่ด้วยเลข K SHOP', st.slip.byRef, ''],
      ['ตรงกับบิลที่ไม่ได้ตรวจสลิป', st.bill.n, st.bill.amt],
      ['เงินเข้า แต่หาในระบบไม่เจอ', st.unmatched.n, st.unmatched.amt],
      ['ระบบว่าโอน แต่ธนาคารไม่มี', st.noBank.n, st.noBank.amt],
    ], [34, 10, 14], { money: [2] });

    const status = new Map();
    result.matchedSlip.forEach(m => status.set(m.bank.seq, ['ตรงกับสลิป', m.how === 'ref' ? 'เลข K SHOP' : `ยอด+เวลา (${gap(m.diff)})`, m.slip.orderNumber, m.slip.transRef]));
    result.matchedBill.forEach(m => status.set(m.bank.seq, ['ตรงกับบิลที่ไม่ได้ตรวจสลิป', `ยอด+เวลา (${gap(m.diff)})`, m.bill.orderNumber, '']));
    result.unmatchedBank.forEach(u => status.set(u.bank.seq, ['หาในระบบไม่เจอ', u.hint, '', '']));
    addSheet(wb, 'เงินเข้าธนาคาร', [
      ['วันที่', 'เวลา', 'จำนวนเงิน', 'ช่องทาง', 'เลขรายการ K SHOP', 'ผล', 'จับคู่ด้วย / คำใบ้', 'เลขบิล', 'เลขอ้างอิงในสลิป'],
      ...p.rows.map(r => [r.date, r.time, r.amount, sofLabel(r.sof), r.ref, ...(status.get(r.seq) || ['', '', '', ''])]),
      ['รวม', '', p.total, '', '', '', '', '', ''],
    ], [11, 7, 12, 11, 18, 24, 48, 16, 24], { money: [2], total: true });

    addSheet(wb, 'ระบบว่าโอนแต่ไม่มีเงินเข้า', [
      ['เวลา', 'เลขบิล', 'โต๊ะ', 'ยอดโอน', 'ที่มา', 'วิธีชำระ', 'รับเงินโดย', 'คำใบ้'],
      ...result.noBank.map(x => [hm(x.at), x.orderNumber, x.tableNo, x.amount, x.source === 'slip' ? 'สลิปตรวจผ่าน' : 'บิลเงินโอน', x.method, x.by, x.hint]),
    ], [7, 16, 9, 12, 14, 22, 16, 50], { money: [3] });

    addSheet(wb, 'ประกบกับบิล', [
      ['เวลาเงินเข้า', 'จำนวนเงิน', 'ช่องทาง', 'เลขบิล', 'เวลาปิดบิล', 'ยอดโอนในบิล', 'วิธีชำระ', 'รับเงินโดย', 'ห่างกัน (นาที)', 'ยอดซ้ำช่วงเดียวกัน'],
      ...result.matchedBill.map(m => [m.bank.time, m.bank.amount, sofLabel(m.bank.sof), m.bill.orderNumber, hm(m.bill.at), m.bill.transfer, m.bill.method, m.bill.staff, m.diff, m.crowded ? 'ใช่' : '']),
    ], [11, 12, 11, 16, 10, 12, 24, 16, 13, 16], { money: [1, 5] });

    const tag = outlet ? `_${branchOf(outlet)}` : '';
    XLSX.writeFile(wb, `bank-recon_${p.dates[0]}${p.dates.length > 1 ? `_${p.dates[p.dates.length - 1]}` : ''}${tag}.xlsx`);
  };

  const p = file?.parsed;
  const st = result?.stats;
  const totalOk = p && (p.fileTotal === null || Math.abs(p.fileTotal - p.total) < 0.005);

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 flex flex-wrap items-center gap-3">
        <label
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); onFile(e.dataTransfer.files?.[0]); }}
          className={`flex items-center gap-3 border-2 border-dashed rounded-xl px-4 py-2.5 cursor-pointer min-w-0 flex-1 md:flex-none md:max-w-[640px] ${drag ? 'border-amber-500 bg-amber-50' : 'border-amber-300 bg-amber-50/50 hover:bg-amber-50'}`}>
          <input ref={inputRef} type="file" accept=".csv,.xls,.xlsx,.txt" className="hidden" onChange={e => onFile(e.target.files?.[0])} />
          {loading ? <Loader2 size={18} className="text-amber-600 animate-spin shrink-0" /> : <Upload size={18} className="text-amber-600 shrink-0" />}
          {p ? (
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-700 flex items-center gap-1.5 min-w-0"><FileSpreadsheet size={14} className="text-emerald-600 shrink-0" /><span className="truncate">{file.name}</span></div>
              <div className="text-[11px] text-slate-500">
                K SHOP {p.merchantName ? `· ${p.merchantName} ` : ''}· {p.dates.map(dateLabel).join(', ')} · {p.rows.length} รายการ · {money(p.total)} บาท
                {p.fileTotal !== null && (totalOk ? ' · ยอดรวมท้ายไฟล์ตรง ✓' : ` · ⚠ ยอดรวมท้ายไฟล์ ${money(p.fileTotal)}`)}
                {p.skipped > 0 && ` · ข้าม ${p.skipped} แถวที่ไม่ใช่รายการขาย`}
              </div>
            </div>
          ) : (
            <div>
              <div className="text-sm font-semibold text-slate-700">{loading ? 'กำลังอ่านไฟล์…' : 'เลือกหรือลากไฟล์รายงาน K SHOP มาวาง'}</div>
              <div className="text-[11px] text-slate-500">ไฟล์ DETAIL_KSHOP_REF_….xls หรือ .csv จากธนาคารกสิกรไทย</div>
            </div>
          )}
        </label>
        {p && outlets.length > 0 && (
          <label className="text-xs text-slate-500 flex items-center gap-1.5">
            สาขา
            <select value={outlet} onChange={e => pickOutlet(e.target.value)}
              className="border border-slate-200 rounded-lg px-2 py-1.5 text-xs text-slate-700 bg-white">
              {outlets.map(([id, code]) => <option key={id} value={id}>{code}</option>)}
            </select>
          </label>
        )}
        <div className="text-[11px] text-slate-400 leading-relaxed">
          จับคู่: เลข K SHOP ก่อน → สลิป ยอดเท่ากัน ±{SLIP_WINDOW} นาที → บิลเงินโอน ปิดบิล −{BILL_BEFORE} ถึง +{BILL_AFTER} นาที
        </div>
        <button onClick={exportXlsx} disabled={!result}
          className="ml-auto inline-flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white disabled:bg-slate-200 disabled:text-slate-400">
          <Download size={14} /> Excel
        </button>
      </div>

      {err && <div className="rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm px-4 py-3 flex gap-2"><AlertCircle size={16} className="shrink-0 mt-0.5" />{err}</div>}
      {!p && !err && !loading && (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 space-y-1">
          <Banknote className="mx-auto text-amber-500" size={28} />
          <p>อัปโหลดรายงานเงินเข้าจาก K SHOP แล้วระบบจะเทียบกับสลิปที่ลูกค้าแนบและบิลที่รับเงินโอน</p>
          <p className="text-[12px] text-slate-400">บอกได้ว่ายอดไหนเข้าแล้วแต่หาในระบบไม่เจอ และบิลไหนบันทึกว่าโอนแต่ไม่มีเงินเข้า</p>
        </div>
      )}

      {result && (
        <>
          {st.passedSlips > 0 && (
            <div className="text-[12px] text-slate-500 flex items-center gap-1.5 px-1">
              <Hash size={13} />
              {st.slipsWithRef > 0
                ? `สลิปที่ตรวจผ่าน ${st.passedSlips} ใบ มีเลข K SHOP ติดมา ${st.slipsWithRef} ใบ → จับคู่ด้วยเลขได้ ${st.slip.byRef} รายการ ที่เหลือใช้ยอด+เวลา`
                : `สลิปที่ตรวจผ่าน ${st.passedSlips} ใบไม่มีเลข K SHOP ติดมาจากระบบตรวจสลิป → จับคู่ด้วยยอด+เวลาทั้งหมด`}
            </div>
          )}

          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <Tile label="เงินเข้าธนาคาร" n={st.bank.n} amt={st.bank.amt} tone="slate" Icon={Banknote}
              active={view === 'bank'} onClick={() => pick('bank')}
              sub={`K PLUS ${p.rows.filter(r => r.sof === 'KPLUS').length} · พร้อมเพย์ ${p.rows.filter(r => r.sof === 'PROMPT-PAY').length}`} />
            <Tile label="ตรงกับสลิปที่ตรวจผ่าน" n={st.slip.n} amt={st.slip.amt} tone="emerald" Icon={CheckCircle2} sub={st.slip.byRef ? `ด้วยเลข ${st.slip.byRef}` : ''}
              active={view === 'slip'} onClick={() => pick('slip')} />
            <Tile label="ตรงกับบิลที่ไม่ได้ตรวจสลิป" n={st.bill.n} amt={st.bill.amt} tone="amber" Icon={HelpCircle} sub="ให้ดูว่าตรงไหม"
              active={view === 'bill'} onClick={() => pick('bill')} />
            <Tile label="เงินเข้า แต่หาในระบบไม่เจอ" n={st.unmatched.n} amt={st.unmatched.amt} tone="rose" Icon={XCircle}
              active={view === 'unmatched'} onClick={() => pick('unmatched')} />
            <Tile label="ระบบว่าโอน แต่ธนาคารไม่มี" n={st.noBank.n} amt={st.noBank.amt} tone="orange" Icon={AlertTriangle}
              active={view === 'noBank'} onClick={() => pick('noBank')} />
          </div>

          {sys && !sys.slips.length && !sys.bills.length && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-sm px-4 py-3">
              ไม่พบสลิปหรือบิลของหำไหลในวันที่ของไฟล์ — ตรวจว่าเลือกไฟล์ถูกวัน/ถูกร้าน
            </div>
          )}

          <div ref={listRef} className="scroll-mt-4" />
          {view && (
            <div className="flex items-center gap-2 text-[12px] text-slate-500 px-1">
              แสดงเฉพาะกลุ่มที่เลือก
              <button onClick={() => setView('')} className="font-semibold text-amber-700 hover:underline">แสดงทุกกลุ่ม</button>
            </div>
          )}

          {view === 'bank' && (
            <Section tone="slate" Icon={Banknote} title="เงินเข้าธนาคารทั้งหมด (ตามไฟล์ K SHOP)"
              count={`${st.bank.n} รายการ · ${money(st.bank.amt)} บาท`}>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[900px]">
                  <thead className="bg-slate-50"><tr>
                    <th className={th}>เงินเข้า</th><th className={`${th} text-right`}>จำนวน</th><th className={th}>ช่องทาง</th><th className={th}>เลข K SHOP</th>
                    <th className={th}>ผล</th><th className={th}>คู่ในระบบ</th>
                  </tr></thead>
                  <tbody>
                    {p.rows.map(r => {
                      const x = byBank.get(r.seq) || {};
                      return (
                        <tr key={r.seq} className="border-t border-slate-100">
                          <BankCells r={r} tone={x.kind === 'unmatched' ? 'text-rose-700' : ''} />
                          <td className={td}><span className={`text-[11px] px-2 py-0.5 rounded-full border font-semibold whitespace-nowrap ${PILL[x.kind] || ''}`}>{x.label}</span></td>
                          <td className={`${td} text-[12px] text-slate-500`}>{x.table && <span className="mr-1.5"><Tbl t={x.table} order={x.order} small /></span>}{x.detail}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Section>
          )}

          {shown('unmatched') && <Section tone="rose" Icon={XCircle} title="เงินเข้าธนาคาร แต่หาในระบบไม่เจอ"
            count={`${st.unmatched.n} รายการ · ${money(st.unmatched.amt)} บาท`} hint="ไม่มีสลิปที่ตรวจผ่าน และไม่มีบิลเงินโอนที่ยอดตรงในช่วงเวลานั้น">
            {result.unmatchedBank.length ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px]">
                  <thead className="bg-slate-50"><tr><th className={th}>เวลาเงินเข้า</th><th className={`${th} text-right`}>จำนวนเงิน</th><th className={th}>ช่องทาง</th><th className={th}>เลขรายการ K SHOP</th><th className={th}>ใกล้เคียงที่สุดในระบบ</th></tr></thead>
                  <tbody>
                    {result.unmatchedBank.map(u => (
                      <tr key={u.bank.seq} className="border-t border-slate-100">
                        <BankCells r={u.bank} tone="text-rose-700" />
                        <td className={`${td} text-[12px] text-slate-500`}>{u.hint}<NearBox near={u.near} Tbl={Tbl} onImage={setSlipImg} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="px-4 py-3 text-sm text-emerald-700">ไม่มี — เงินเข้าทุกรายการหาเจอในระบบ</p>}
          </Section>}

          {shown('noBank') && <Section tone="orange" Icon={AlertTriangle} title="ระบบบันทึกว่าโอน แต่ไม่มีเงินเข้าธนาคาร"
            count={`${st.noBank.n} รายการ · ${money(st.noBank.amt)} บาท`}
            hint="ควรตรวจ — สลิปปลอม/สลิปเก่า, กดวิธีชำระผิด หรือลูกค้าโอนเข้าบัญชีอื่นที่ไม่ใช่ K SHOP นี้">
            {result.noBank.length ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px]">
                  <thead className="bg-slate-50"><tr><th className={th}>เวลา</th><th className={th}>เลขบิล</th><th className={th}>โต๊ะ</th><th className={`${th} text-right`}>ยอดโอน</th><th className={th}>วิธีชำระ</th><th className={th}>รับเงินโดย</th><th className={th}>คำใบ้</th>{canVoid && <th className={th} />}</tr></thead>
                  <tbody>
                    {result.noBank.map((x, i) => {
                      const v = x.orderNumber && voided[x.orderNumber];
                      return (
                      <tr key={i} className={`border-t border-slate-100 ${v ? 'bg-rose-50/40' : ''}`}>
                        <td className={`${td} tabular-nums font-semibold`}>{hm(x.at)}</td>
                        <td className={`${td} font-mono text-[12px] font-semibold ${v ? 'text-slate-400 line-through' : 'text-amber-700'}`}>{x.orderNumber || '—'}</td>
                        <td className={td}><Tbl t={x.tableNo} order={x.orderNumber} /></td>
                        <td className={`${td} text-right tabular-nums font-bold ${v ? 'text-slate-400 line-through' : 'text-orange-700'}`}>{money(x.amount)}</td>
                        <td className={`${td} text-[12px]`}>{x.method}{x.source === 'slip' && x.slip?.transRef ? <div className="font-mono text-[11px] text-slate-400">{x.slip.transRef}</div> : null}{x.source === 'slip' && <div className="text-[11px]"><SlipImgBtn s={x.slip} onImage={setSlipImg} /></div>}</td>
                        <td className={`${td} text-[12px]`}>{x.by || '—'}</td>
                        <td className={`${td} text-[12px] text-slate-500`}>{x.hint}<NearBox near={x.near} Tbl={Tbl} onImage={setSlipImg} />
                          {v && (
                            <div className="mt-1.5 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-[11px] text-rose-700">
                              <b>ยกเลิกแล้ว</b> · {v.reason}
                              <div className="text-slate-500">โดย {v.by} · {new Date(v.at).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' })}{v.crmLabel ? ` · ${v.crmLabel}` : ''}</div>
                              {v.crmError && <div className="text-amber-700">ระบบสมาชิก: {v.crmError}</div>}
                              {v.logWarning && <div className="text-amber-700">{v.logWarning}</div>}
                            </div>
                          )}
                        </td>
                        {canVoid && (
                          <td className={`${td} text-right`}>
                            {v ? <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 whitespace-nowrap"><CheckCircle2 size={13} /> ยกเลิกแล้ว</span>
                              : x.orderNumber ? (
                                <button onClick={() => setVoidOpen(x)} title="ยกเลิกบิลนี้ใน POS หำไหล (ต้องระบุสาเหตุและลงชื่อ)"
                                  className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 whitespace-nowrap">
                                  <Ban size={13} /> ยกเลิกบิล
                                </button>
                              ) : null}
                          </td>
                        )}
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : <p className="px-4 py-3 text-sm text-emerald-700">ไม่มี — ทุกบิลที่บันทึกว่าโอนมีเงินเข้าจริง</p>}
          </Section>}

          {shown('bill') && <Section tone="amber" Icon={HelpCircle} title="ประกบเงินเข้า ↔ บิลที่ไม่ได้ผ่านการตรวจสลิป"
            count={`${st.bill.n} คู่ · ${money(st.bill.amt)} บาท`} hint="พนักงานรับโอนเอง ไม่ได้ให้ลูกค้าแนบสลิป — ดูว่าคู่ไหนตรงกัน">
            {result.matchedBill.length ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[900px]">
                  <thead className="bg-slate-50"><tr>
                    <th className={th}>เงินเข้า</th><th className={`${th} text-right`}>จำนวน</th><th className={th}>ช่องทาง</th><th className={th}>เลข K SHOP</th>
                    <th className="w-8" /><th className={th}>เลขบิล</th><th className={th}>ปิดบิล</th><th className={`${th} text-right`}>ยอดโอน</th><th className={th}>วิธีชำระ · ผู้รับเงิน</th><th className={th}>ห่างกัน</th>
                  </tr></thead>
                  <tbody>
                    {result.matchedBill.map(m => (
                      <tr key={m.bank.seq} className={`border-t border-slate-100 ${m.crowded ? 'bg-sky-50/50' : ''}`}>
                        <BankCells r={m.bank} />
                        <td className="text-center text-slate-300 align-top pt-2"><ArrowLeftRight size={14} className="inline" /></td>
                        <td className={`${td} font-mono text-[12px] font-semibold text-amber-700`}>{m.bill.orderNumber}<div className="font-sans"><Tbl t={m.bill.tableNo} order={m.bill.orderNumber} small /></div></td>
                        <td className={`${td} tabular-nums`}>{hm(m.bill.at)}</td>
                        <td className={`${td} text-right tabular-nums font-bold`}>{money(m.bill.transfer)}{m.bill.total > m.bill.transfer + 0.005 && <div className="text-[10px] font-normal text-slate-400">บิล {money(m.bill.total)}</div>}</td>
                        <td className={`${td} text-[12px] text-slate-500`}>{m.bill.method} · {m.bill.staff || '—'}</td>
                        <td className={td}>
                          <span className={`text-[11px] px-2 py-0.5 rounded-full border font-semibold whitespace-nowrap ${m.crowded ? 'bg-sky-50 border-sky-200 text-sky-700' : m.diff > 10 ? 'bg-amber-50 border-amber-200 text-amber-700' : 'bg-emerald-50 border-emerald-200 text-emerald-700'}`}>
                            {gap(m.diff)}{m.crowded ? ' · ยอดซ้ำช่วงเดียวกัน' : ''}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="px-4 py-3 text-sm text-slate-500">ไม่มีบิลเงินโอนที่ไม่ได้ผ่านการตรวจสลิป</p>}
          </Section>}

          {shown('slip') && <Section tone="emerald" Icon={CheckCircle2} title="ตรงกับสลิปที่ตรวจผ่านแล้ว"
            count={`${st.slip.n} รายการ · ${money(st.slip.amt)} บาท`}
            open={showOk || view === 'slip'} onToggle={view === 'slip' ? undefined : () => setShowOk(v => !v)}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px]">
                <thead className="bg-slate-50"><tr>
                  <th className={th}>เงินเข้า</th><th className={`${th} text-right`}>จำนวน</th><th className={th}>ช่องทาง</th><th className={th}>เลข K SHOP</th>
                  <th className={th}>จับคู่ด้วย</th><th className={th}>เลขบิล</th><th className={th}>เลขอ้างอิงในสลิป</th><th className={th}>ผู้โอน</th>
                </tr></thead>
                <tbody>
                  {result.matchedSlip.map(m => (
                    <tr key={m.bank.seq} className="border-t border-slate-100">
                      <BankCells r={m.bank} />
                      <td className={`${td} text-[12px] whitespace-nowrap`}>
                        {m.how === 'ref'
                          ? <span className="text-emerald-700 font-semibold">เลข K SHOP</span>
                          : <span className="text-slate-500">ยอด+เวลา {gap(m.diff)}{m.crowded ? ' · ยอดซ้ำ' : ''}</span>}
                      </td>
                      <td className={`${td} font-mono text-[12px] text-amber-700 font-semibold`}>{m.slip.orderNumber || '—'}<div className="font-sans"><Tbl t={m.slip.tableNo} order={m.slip.orderNumber} small /></div></td>
                      <td className={`${td} font-mono text-[12px] text-slate-500`}>{m.slip.transRef || '—'}<div className="font-sans text-[11px]"><SlipImgBtn s={m.slip} onImage={setSlipImg} /></div></td>
                      <td className={`${td} text-[12px]`}>{m.slip.senderName || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>}
        </>
      )}

      {tableOpen && result && (
        <TableDayModal table={tableOpen.t} focus={tableOpen.order} bills={mine.bills} slips={mine.slips} result={result}
          dateText={p.dates.map(dateLabel).join(', ')} branchText={outlet ? branchOf(outlet) : ''}
          onClose={() => setTableOpen(null)} onImage={setSlipImg} />
      )}
      {voidOpen && (
        <VoidBillDialog me={me} branchCode={outlet ? branchOf(outlet) : ''}
          bill={{ orderNumber: voidOpen.orderNumber, amount: voidOpen.amount, tableNo: voidOpen.tableNo, time: hm(voidOpen.at), method: voidOpen.method }}
          onClose={() => setVoidOpen(null)}
          onDone={(d) => { setVoided(prev => ({ ...prev, [voidOpen.orderNumber]: d })); setVoidOpen(null); }} />
      )}
      {slipImg && (
        <SlipImageModal id={slipImg.id} onClose={() => setSlipImg(null)}
          caption={[hm(slipImg.slipAt || slipImg.at), slipImg.amount != null && `${money(slipImg.amount)} บาท`, slipImg.orderNumber, slipImg.senderName].filter(Boolean).join(' · ')} />
      )}
    </div>
  );
}
