// QC/RD › รายงานการเตรียมกับทิ้ง (ร้านข้าน้อยขอชาบู)
//
// ดึงรายการที่สาขาคีย์ลง POS ที่ "โต๊ะ 500 (เตรียม)" และ "โต๊ะ 600 (ทิ้ง)" มาสรุปให้ดูทีเดียว
//   แยกรายการ — ไอเทมไหนเตรียมเท่าไหร่ ทิ้งเท่าไหร่ (% ทิ้งต่อเตรียม ของไอเทมรหัสเดียวกัน)
//   แยกสาขา   — สาขาไหนคีย์เตรียม/ทิ้งกี่บรรทัด
//   รายวัน    — แต่ละวันคีย์อะไรบ้าง
// กดแถวไหนก็ได้เพื่อดูบรรทัดจริงจาก POS (เวลา · สาขา · พนักงาน · เลขบิล)
//
// ข้อมูลมาจาก /api/prep-waste-report สาขาละคำขอ (ยิงเป็นชุดเหมือน STOCK › ข้อมูลเศษ
// เพราะ host API ช้าลงมากเมื่อโดนพร้อมกันทุกสาขา) · เลขโต๊ะอยู่ที่ lib/prepWasteReport.js ที่เดียว
import { useState, useMemo } from 'react';
import { Loader2, Download, AlertTriangle, X, Search } from 'lucide-react';
import { toast } from 'react-hot-toast';
import * as XLSX from 'xlsx-js-style';
import { useBranches } from '../lib/useBranches';
import { isIncludedBranch } from '../lib/excludedBranches';
import { dateLabel } from '../lib/thaiDate';
import { PREP_WASTE_TABLES, kindLabel, kindTable } from '../lib/prepWasteReport';

const BRANCH_BATCH = 5;

const KIND_TONE = {
  prep: { text: 'text-emerald-700', bg: 'bg-emerald-50', border: 'border-t-emerald-600', pill: 'bg-emerald-100 text-emerald-800' },
  waste: { text: 'text-red-700', bg: 'bg-red-50', border: 'border-t-red-600', pill: 'bg-red-100 text-red-800' },
};

const VIEWS = [
  { key: 'item', label: 'แยกรายการ' },
  { key: 'branch', label: 'แยกสาขา' },
  { key: 'day', label: 'รายวัน' },
];

const fmt = n => (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtOrDash = n => (Math.abs(Number(n) || 0) < 0.0005 ? '–' : fmt(n));
const intOrDash = n => (n ? Number(n).toLocaleString('en-US') : '–');
const pct = (a, b) => (b > 0 ? `${((a / b) * 100).toFixed(1)}%` : '–');
const localYmd = d => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);

export default function QcRdPrepWaste() {
  const { branches: registry, loading: branchLoading } = useBranches();
  const allBranches = useMemo(
    () => registry.filter(b => b.outletId && isIncludedBranch(b.code)),
    [registry]
  );

  const [startDate, setStartDate] = useState(() => { const d = new Date(); d.setDate(1); return localYmd(d); });
  const [endDate, setEndDate] = useState(() => localYmd(new Date()));
  const [branchSel, setBranchSel] = useState('all');

  // lines = แถวแบนของทุกสาขา { branch, date, time, kind, table, code, name, qty, value, waiter, order }
  const [lines, setLines] = useState([]);
  const [loadedBranches, setLoadedBranches] = useState([]);
  const [loadedRange, setLoadedRange] = useState(null);
  const [warnings, setWarnings] = useState([]);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState('');

  const [view, setView] = useState('item');
  const [kindSel, setKindSel] = useState('all');   // all | prep | waste
  const [q, setQ] = useState('');
  const [drill, setDrill] = useState(null);         // { title, filter: line => bool }

  const fetchData = async () => {
    if (!startDate || !endDate) return toast.error('กรุณาระบุช่วงวันที่ให้ครบถ้วน');
    if (startDate > endDate) return toast.error('วันที่เริ่มต้นต้องไม่เกินวันที่สิ้นสุด');
    const targets = branchSel === 'all'
      ? allBranches
      : allBranches.filter(b => String(b.code).toUpperCase() === branchSel);
    if (!targets.length) return toast.error('ไม่พบสาขาที่มีรหัส outlet — ดึงข้อมูลไม่ได้');

    setLoading(true);
    setWarnings([]);
    const recs = [];
    const warn = [];
    const done = [];
    try {
      for (let i = 0; i < targets.length; i += BRANCH_BATCH) {
        const batch = targets.slice(i, i + BRANCH_BATCH);
        setProgress(`${Math.min(i + BRANCH_BATCH, targets.length)}/${targets.length} สาขา`);
        const results = await Promise.all(batch.map(b =>
          fetch(`/api/prep-waste-report?branch=${encodeURIComponent(b.code)}&outletId=${encodeURIComponent(b.outletId)}` +
                `&startDate=${startDate}&endDate=${endDate}`)
            .then(async r => {
              const text = await r.text();
              try { return JSON.parse(text); }
              catch { return { status: 'error', message: `เซิร์ฟเวอร์ตอบช้าหรือขัดข้อง (HTTP ${r.status})` }; }
            })
            .catch(err => ({ status: 'error', message: err.message }))
        ));
        results.forEach((res, idx) => {
          const code = String(batch[idx].code).toUpperCase();
          if (res.status !== 'success') {
            warn.push(`${code}: ${res.message || 'ดึงข้อมูลไม่สำเร็จ'}`);
            return;
          }
          done.push(code);
          (res.data?.lines || []).forEach(l => recs.push({ ...l, branch: code, qty: Number(l.qty) || 0, value: Number(l.value) || 0 }));
        });
      }
      setLines(recs);
      setLoadedBranches(done);
      setLoadedRange({ start: startDate, end: endDate });
      setWarnings(warn);
      if (!done.length) toast.error('ดึงข้อมูลไม่สำเร็จทุกสาขา');
      else if (warn.length) toast.error(`ดึงข้อมูลได้ไม่ครบ ${warn.length} สาขา — ดูรายละเอียดด้านบนตาราง`, { duration: 6000 });
      else toast.success(`ดึงข้อมูลแล้ว ${done.length} สาขา · ${recs.length.toLocaleString()} บรรทัด`);
    } finally {
      setLoading(false);
      setProgress('');
    }
  };

  // ตัวกรองที่หน้าเว็บ (ไม่ต้องดึงใหม่): ประเภท + ค้นชื่อ/รหัส
  const filtered = useMemo(() => {
    const kw = q.trim().toLowerCase();
    return lines.filter(l =>
      (kindSel === 'all' || l.kind === kindSel) &&
      (!kw || l.name.toLowerCase().includes(kw) || l.code.includes(kw))
    );
  }, [lines, kindSel, q]);

  // ── รวมยอดรอบเดียว ทุกมุมมองอ่านจากก้อนนี้ ──
  const agg = useMemo(() => {
    const blank = () => ({ prep: 0, waste: 0, prepLines: 0, wasteLines: 0, prepValue: 0, wasteValue: 0 });
    const items = {}, branches = {}, days = {};
    const total = blank();
    const add = (o, l) => {
      o[l.kind] += l.qty;
      o[`${l.kind}Lines`] += 1;
      o[`${l.kind}Value`] += l.value;
    };
    filtered.forEach(l => {
      const ik = l.code || l.name;
      if (!items[ik]) items[ik] = { key: ik, code: l.code, name: l.name, branches: new Set(), ...blank() };
      items[ik].branches.add(l.branch);
      add(items[ik], l);
      if (!branches[l.branch]) branches[l.branch] = { key: l.branch, items: new Set(), ...blank() };
      branches[l.branch].items.add(ik);
      add(branches[l.branch], l);
      if (!days[l.date]) days[l.date] = { key: l.date, items: new Set(), ...blank() };
      days[l.date].items.add(ik);
      add(days[l.date], l);
      add(total, l);
    });
    const itemSet = new Set(Object.keys(items));
    return {
      total,
      itemCount: itemSet.size,
      items: Object.values(items).sort((a, b) => b.waste - a.waste || b.prep - a.prep || a.name.localeCompare(b.name, 'th')),
      branches: loadedBranches.filter(b => branches[b]).map(b => branches[b]),
      days: Object.values(days).sort((a, b) => b.key.localeCompare(a.key)),
    };
  }, [filtered, loadedBranches]);

  // ── Export Excel: 4 ชีท ──
  const exportExcel = () => {
    if (!loadedRange) return toast.error('ยังไม่มีข้อมูลให้ export — กดดึงข้อมูลก่อน');
    const wb = XLSX.utils.book_new();
    const n = v => Number((Number(v) || 0).toFixed(3));

    const items = [['รหัส', 'รายการ', 'เตรียม (โต๊ะ 500)', 'ทิ้ง (โต๊ะ 600)', '% ทิ้ง/เตรียม', 'บรรทัดเตรียม', 'บรรทัดทิ้ง', 'มูลค่าทิ้ง (ราคา POS)', 'จำนวนสาขา']];
    agg.items.forEach(it => items.push([it.code, it.name, n(it.prep), n(it.waste),
      it.prep > 0 ? n((it.waste / it.prep) * 100) : '', it.prepLines, it.wasteLines, n(it.wasteValue), it.branches.size]));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(items), 'แยกรายการ');

    const br = [['สาขา', 'บรรทัดเตรียม', 'บรรทัดทิ้ง', 'จำนวนไอเทม', 'มูลค่าเตรียม', 'มูลค่าทิ้ง']];
    agg.branches.forEach(b => br.push([b.key, b.prepLines, b.wasteLines, b.items.size, n(b.prepValue), n(b.wasteValue)]));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(br), 'แยกสาขา');

    const day = [['วันที่', 'บรรทัดเตรียม', 'บรรทัดทิ้ง', 'จำนวนไอเทม', 'มูลค่าทิ้ง']];
    [...agg.days].reverse().forEach(d => day.push([d.key, d.prepLines, d.wasteLines, d.items.size, n(d.wasteValue)]));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(day), 'รายวัน');

    const det = [['วันที่', 'เวลา', 'สาขา', 'โต๊ะ', 'ประเภท', 'รหัส', 'รายการ', 'จำนวน', 'มูลค่า', 'พนักงาน', 'เลขบิล']];
    filtered.forEach(l => det.push([l.date, l.time, l.branch, l.table, kindLabel(l.kind), l.code, l.name, n(l.qty), n(l.value), l.waiter, l.order]));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(det), 'รายละเอียด');

    XLSX.writeFile(wb, `prep_waste_${loadedRange.start}_${loadedRange.end}.xlsx`);
  };

  const th = 'px-3 py-2 text-[11px] font-bold text-slate-500 bg-slate-50 border-b-2 border-slate-200 whitespace-nowrap';
  const td = 'px-3 py-1.5 border-b border-slate-100 whitespace-nowrap';
  const num = `${td} text-right tabular-nums`;
  const rowCls = 'cursor-pointer hover:bg-amber-50';

  const drillRows = useMemo(() => (drill ? filtered.filter(drill.filter) : []), [drill, filtered]);

  const card = (kind) => {
    const t = KIND_TONE[kind];
    const linesN = agg.total[`${kind}Lines`];
    const value = agg.total[`${kind}Value`];
    const itemsN = agg.items.filter(it => it[`${kind}Lines`] > 0).length;
    return (
      <button key={kind} onClick={() => setKindSel(kindSel === kind ? 'all' : kind)}
        title="กดเพื่อกรองเฉพาะประเภทนี้"
        className={`text-left bg-white border border-slate-200 border-t-4 ${t.border} rounded-xl p-4 transition ${kindSel === kind ? `ring-2 ring-amber-400 ${t.bg}` : 'hover:bg-slate-50'}`}>
        <div className={`text-[11px] font-bold tracking-wide ${t.text}`}>โต๊ะ {kindTable(kind)}</div>
        <div className="font-bold text-sm text-slate-800 mb-2">{kindLabel(kind)}</div>
        <div className={`text-2xl font-bold ${t.text}`}>{intOrDash(linesN)} <span className="text-xs font-normal text-slate-500">บรรทัด</span></div>
        <div className="text-[11px] text-slate-500">{intOrDash(itemsN)} ไอเทม{value > 0 ? ` · มูลค่า ${fmt(value)} บาท` : ''}</div>
      </button>
    );
  };

  return (
    <div className="space-y-4">
      <p className="text-xs text-slate-500">
        รายการที่สาขาร้านข้าน้อยขอชาบูคีย์ลง POS ที่{' '}
        {PREP_WASTE_TABLES.map(t => `โต๊ะ ${t.table} (${t.label})`).join(' และ ')}{' '}
        · ไม่นับรายการที่ void · จำนวนเป็นหน่วยตามชื่อไอเทมใน POS (กก. / ที่ / ชิ้น)
      </p>

      {/* ── ตัวกรอง ── */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-end gap-3">
        <label className="text-[11px] font-bold text-slate-500">
          <span className="block mb-1">ตั้งแต่วันที่</span>
          <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)}
            className="border border-slate-300 rounded-lg px-2.5 py-1.5 text-sm font-normal text-slate-800" />
        </label>
        <label className="text-[11px] font-bold text-slate-500">
          <span className="block mb-1">ถึงวันที่</span>
          <input type="date" value={endDate} onChange={e => setEndDate(e.target.value)}
            className="border border-slate-300 rounded-lg px-2.5 py-1.5 text-sm font-normal text-slate-800" />
        </label>
        <label className="text-[11px] font-bold text-slate-500">
          <span className="block mb-1">สาขา</span>
          <select value={branchSel} onChange={e => setBranchSel(e.target.value)}
            className="border border-slate-300 rounded-lg px-2.5 py-1.5 text-sm font-normal text-slate-800 min-w-[130px]">
            <option value="all">ทุกสาขา</option>
            {allBranches.map(b => {
              const code = String(b.code).toUpperCase();
              return <option key={code} value={code}>{b.name ? `${code} — ${b.name}` : code}</option>;
            })}
          </select>
        </label>
        <button onClick={fetchData} disabled={loading || branchLoading}
          className="bg-amber-500 hover:bg-amber-600 disabled:opacity-60 text-white font-bold text-sm rounded-lg px-4 py-2 flex items-center gap-2">
          {loading && <Loader2 size={15} className="animate-spin" />}
          {loading ? `กำลังดึง ${progress}` : 'ดึงข้อมูล'}
        </button>
        <button onClick={exportExcel} disabled={!loadedRange || loading}
          className="ml-auto border border-emerald-300 text-emerald-700 hover:bg-emerald-50 disabled:opacity-50 font-bold text-sm rounded-lg px-4 py-2 flex items-center gap-2">
          <Download size={15} /> Export Excel
        </button>
      </div>

      {warnings.length > 0 && (
        <div className="bg-amber-50 border border-amber-300 text-amber-800 rounded-xl p-3 text-xs">
          <div className="font-bold flex items-center gap-1.5 mb-1"><AlertTriangle size={14} /> ดึงข้อมูลได้ไม่ครบ — สาขาด้านล่างนี้ยังไม่รวมอยู่ในรายงาน</div>
          <ul className="list-disc pl-5 space-y-0.5">{warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
        </div>
      )}

      {!loadedRange ? (
        <div className="bg-white border border-dashed border-slate-300 rounded-xl p-10 text-center text-sm text-slate-500">
          เลือกช่วงวันที่แล้วกด <b>ดึงข้อมูล</b> เพื่อดูรายงาน
        </div>
      ) : (
        <>
          {/* ── การ์ดสรุป ── */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {card('prep')}
            {card('waste')}
            <div className="bg-white border border-slate-200 border-t-4 border-t-slate-500 rounded-xl p-4">
              <div className="text-[11px] font-bold tracking-wide text-slate-500">ช่วงที่ดึง</div>
              <div className="font-bold text-sm text-slate-800 mb-2">{dateLabel(loadedRange.start)} – {dateLabel(loadedRange.end)}</div>
              <div className="text-2xl font-bold text-slate-800">{agg.branches.length} <span className="text-xs font-normal text-slate-500">สาขาที่มีรายการ</span></div>
              <div className="text-[11px] text-slate-500">จาก {loadedBranches.length} สาขาที่ดึงสำเร็จ · {intOrDash(agg.itemCount)} ไอเทม</div>
            </div>
          </div>

          {/* ── แถบมุมมอง + ค้นหา ── */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex bg-slate-100 rounded-lg p-1">
              {VIEWS.map(v => (
                <button key={v.key} onClick={() => setView(v.key)}
                  className={`px-3 py-1.5 text-sm font-bold rounded-md ${view === v.key ? 'bg-white text-amber-700 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>
                  {v.label}
                </button>
              ))}
            </div>
            <div className="inline-flex bg-slate-100 rounded-lg p-1">
              {[{ key: 'all', label: 'ทั้งหมด' }, ...PREP_WASTE_TABLES.map(t => ({ key: t.kind, label: t.label }))].map(k => (
                <button key={k.key} onClick={() => setKindSel(k.key)}
                  className={`px-3 py-1.5 text-sm font-bold rounded-md ${kindSel === k.key ? 'bg-white text-amber-700 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>
                  {k.label}
                </button>
              ))}
            </div>
            <label className="ml-auto relative">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input value={q} onChange={e => setQ(e.target.value)} placeholder="ค้นชื่อ / รหัสไอเทม"
                className="border border-slate-300 rounded-lg pl-8 pr-2.5 py-1.5 text-sm w-56" />
            </label>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4">
            {filtered.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">ไม่มีรายการโต๊ะเตรียม/ทิ้งในช่วงหรือเงื่อนไขที่เลือก</div>
            ) : (
              <div className="overflow-x-auto">
                {view === 'item' && (
                  <table className="w-full text-[13px]">
                    <thead><tr>
                      <th className={`${th} text-left`}>รหัส</th>
                      <th className={`${th} text-left`}>รายการ</th>
                      <th className={`${th} text-right`}>เตรียม</th>
                      <th className={`${th} text-right`}>ทิ้ง</th>
                      <th className={`${th} text-right`}>% ทิ้ง/เตรียม</th>
                      <th className={`${th} text-right`}>บรรทัด</th>
                      <th className={`${th} text-right`}>มูลค่าทิ้ง</th>
                      <th className={`${th} text-right`}>สาขา</th>
                    </tr></thead>
                    <tbody>
                      {agg.items.map(it => (
                        <tr key={it.key} className={rowCls}
                          onClick={() => setDrill({ title: `${it.code} ${it.name}`, filter: l => (l.code || l.name) === it.key })}>
                          <td className={`${td} text-slate-500 tabular-nums`}>{it.code}</td>
                          <td className={`${td} font-medium text-slate-800`}>{it.name}</td>
                          <td className={`${num} text-emerald-700`}>{fmtOrDash(it.prep)}</td>
                          <td className={`${num} text-red-700 font-bold`}>{fmtOrDash(it.waste)}</td>
                          <td className={num}>{it.prep > 0 && it.waste > 0 ? pct(it.waste, it.prep) : '–'}</td>
                          <td className={`${num} text-slate-500`}>{it.prepLines + it.wasteLines}</td>
                          <td className={num}>{fmtOrDash(it.wasteValue)}</td>
                          <td className={`${num} text-slate-500`}>{it.branches.size}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}

                {view === 'branch' && (
                  <table className="w-full text-[13px]">
                    <thead><tr>
                      <th className={`${th} text-left`}>สาขา</th>
                      <th className={`${th} text-right`}>บรรทัดเตรียม</th>
                      <th className={`${th} text-right`}>บรรทัดทิ้ง</th>
                      <th className={`${th} text-right`}>จำนวนไอเทม</th>
                      <th className={`${th} text-right`}>มูลค่าเตรียม</th>
                      <th className={`${th} text-right`}>มูลค่าทิ้ง</th>
                    </tr></thead>
                    <tbody>
                      {agg.branches.map(b => (
                        <tr key={b.key} className={rowCls}
                          onClick={() => setDrill({ title: `สาขา ${b.key}`, filter: l => l.branch === b.key })}>
                          <td className={`${td} font-bold text-slate-800`}>{b.key}</td>
                          <td className={`${num} text-emerald-700`}>{intOrDash(b.prepLines)}</td>
                          <td className={`${num} text-red-700 font-bold`}>{intOrDash(b.wasteLines)}</td>
                          <td className={num}>{b.items.size}</td>
                          <td className={num}>{fmtOrDash(b.prepValue)}</td>
                          <td className={num}>{fmtOrDash(b.wasteValue)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}

                {view === 'day' && (
                  <table className="w-full text-[13px]">
                    <thead><tr>
                      <th className={`${th} text-left`}>วันที่</th>
                      <th className={`${th} text-right`}>บรรทัดเตรียม</th>
                      <th className={`${th} text-right`}>บรรทัดทิ้ง</th>
                      <th className={`${th} text-right`}>จำนวนไอเทม</th>
                      <th className={`${th} text-right`}>มูลค่าทิ้ง</th>
                    </tr></thead>
                    <tbody>
                      {agg.days.map(d => (
                        <tr key={d.key} className={rowCls}
                          onClick={() => setDrill({ title: `วันที่ ${dateLabel(d.key)}`, filter: l => l.date === d.key })}>
                          <td className={`${td} font-bold text-slate-800`}>{dateLabel(d.key)}</td>
                          <td className={`${num} text-emerald-700`}>{intOrDash(d.prepLines)}</td>
                          <td className={`${num} text-red-700 font-bold`}>{intOrDash(d.wasteLines)}</td>
                          <td className={num}>{d.items.size}</td>
                          <td className={num}>{fmtOrDash(d.wasteValue)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}
            {filtered.length > 0 && (
              <div className="text-[11px] text-slate-400 mt-2">กดแถวเพื่อดูบรรทัดจริงจาก POS</div>
            )}
          </div>
        </>
      )}

      {/* ── หน้าต่างรายละเอียด ── */}
      {drill && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={() => setDrill(null)}>
          <div className="bg-white rounded-xl shadow-xl w-full max-w-4xl max-h-[85vh] flex flex-col" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
              <div>
                <div className="font-bold text-slate-800">{drill.title}</div>
                <div className="text-[11px] text-slate-500">{drillRows.length.toLocaleString()} บรรทัด</div>
              </div>
              <button onClick={() => setDrill(null)} className="text-slate-400 hover:text-slate-700"><X size={20} /></button>
            </div>
            <div className="overflow-auto">
              <table className="w-full text-[13px]">
                <thead className="sticky top-0"><tr>
                  <th className={`${th} text-left`}>วันที่</th>
                  <th className={`${th} text-left`}>เวลา</th>
                  <th className={`${th} text-left`}>สาขา</th>
                  <th className={`${th} text-left`}>ประเภท</th>
                  <th className={`${th} text-left`}>รายการ</th>
                  <th className={`${th} text-right`}>จำนวน</th>
                  <th className={`${th} text-left`}>พนักงาน</th>
                  <th className={`${th} text-left`}>เลขบิล</th>
                </tr></thead>
                <tbody>
                  {drillRows.map((l, i) => (
                    <tr key={i}>
                      <td className={td}>{dateLabel(l.date)}</td>
                      <td className={`${td} tabular-nums`}>{l.time}</td>
                      <td className={`${td} font-bold`}>{l.branch}</td>
                      <td className={td}>
                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${KIND_TONE[l.kind]?.pill || ''}`}>
                          {kindLabel(l.kind)} · {l.table}
                        </span>
                      </td>
                      <td className={td}><span className="text-slate-400 mr-1.5 tabular-nums">{l.code}</span>{l.name}</td>
                      <td className={num}>{fmt(l.qty)}</td>
                      <td className={`${td} text-slate-600`}>{l.waiter || '–'}</td>
                      <td className={`${td} text-slate-500 tabular-nums`}>{l.order || '–'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
