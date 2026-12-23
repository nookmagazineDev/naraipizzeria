// QC/RD › แพลนเตรียมข้าวมันไก่ — สาขาที่ขายผ่าน HumLaiPOS (เช่น UHC)
//
// แทนไฟล์ Excel ที่สาขาทำมือทุกสัปดาห์: เลือกวันที่จะเตรียม → ได้จำนวน ไก่ต้ม / ไก่ทอด / ตับ / ข้าว / ซุป
// แยกเป็นรอบ (เปิดร้าน · บ่าย · รอบสุดท้าย) จากยอดขายจริงของวันเดียวกันในสัปดาห์ก่อน ๆ
// การคิดเลขทั้งหมดอยู่ที่ lib/chickenPlan.js — ไฟล์นี้ดึงข้อมูลกับแสดงผลอย่างเดียว
//
// ข้อมูล: ขาย = /api/detail (แถว HumLai) · เตรียมจริง = /api/humlai-prep-waste · ดูอย่างเดียว
// สูตรที่แก้ + วันพิเศษที่ตัดออก เก็บในฐาน ใช้ร่วมกันทุกเครื่อง (ดู lib/useChickenPlanSettings.js)
import { useState, useEffect, useMemo, useRef } from 'react';
import { Loader2, Download, AlertTriangle, RefreshCw, Settings2, RotateCcw, Check } from 'lucide-react';
import { toast } from 'react-hot-toast';
import * as XLSX from 'xlsx-js-style';
import { useBranches } from '../lib/useBranches';
import { dateLabel } from '../lib/thaiDate';
import { useChickenPlanSettings } from '../lib/useChickenPlanSettings';
import {
  DEFAULT_SETTINGS, flattenSettings, INGREDIENTS, SAUCES, WEEKDAYS, addDays, weekdayOf, summarizeDays, buildPlan, extraPlan, sauceQty, needOf, soupCupMl,
} from '../lib/chickenPlan';

const CHUNK_DAYS = 7;      // ดึงทีละสัปดาห์ — ก้อนเดียวทั้งเดือนใหญ่เกินเวลารอของ host API
const PARALLEL = 2;
// รุ่นก่อนเก็บค่าไว้ในเครื่อง — ใช้แค่ถามว่าจะย้ายขึ้นฐานไหม แล้วลบทิ้ง
const SETTINGS_KEY = 'naraiChickenPlanSettings';
const excludedKey = outlet => `naraiChickenPlanExcluded:${outlet}`;

const TABS = [
  { key: 'plan', label: 'แพลนเตรียม' },
  { key: 'history', label: 'ย้อนหลัง เทียบเตรียมจริง' },
  { key: 'settings', label: 'สูตรและค่าตั้ง' },
];
const MODES = [
  { key: 'auto', label: 'เฉลี่ยย้อนหลัง' },
  { key: 'baht', label: 'ตั้งเป้ายอดขาย' },
  { key: 'sets', label: 'ใส่จำนวนชุดเอง' },
];
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];   // จันทร์ → อาทิตย์
const BASIS_NOTE = {
  weekday: 'ไม่มีข้อมูลของวันเดียวกัน ใช้ค่าเฉลี่ยวันจันทร์–ศุกร์แทน',
  weekend: 'ไม่มีข้อมูลของวันเดียวกัน ใช้ค่าเฉลี่ยเสาร์–อาทิตย์แทน',
  all: 'ไม่มีข้อมูลของวันเดียวกัน ใช้ค่าเฉลี่ยทุกวันแทน',
};

const localYmd = d => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const f0 = n => Math.round(Number(n) || 0).toLocaleString('en-US');
const f1 = n => (Number(n) || 0).toLocaleString('en-US', { maximumFractionDigits: 1 });
const f1dash = n => (Math.abs(Number(n) || 0) < 0.05 ? '–' : f1(n));
// หน่วยของช่อง "ใช้ตามสูตร / เตรียมจริง" · น้ำจิ้มไม่มี batchUnit ใช้หน่วยที่คีย์
const rawUnit = it => (!it.batchUnit ? it.unit : it.batchUnit === 'หม้อ' ? 'หม้อ' : 'กก.ดิบ');
const read = (key, fallback) => {
  try { return JSON.parse(window.localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
};

/** ค่าที่ค้างในเครื่องนี้จากรุ่นก่อน เฉพาะช่องที่ต่างจากค่าที่ใช้ร่วมกันอยู่ */
function readLegacy(outlet, settings, excluded) {
  const saved = read(SETTINGS_KEY, null);
  const now = flattenSettings(settings);
  const items = saved ? Object.fromEntries(Object.entries(flattenSettings(saved)).filter(([k, v]) => validValue(v) && v !== now[k])) : {};
  const days = read(excludedKey(outlet), []).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d) && !excluded.includes(d));
  return { items, days };
}
const validValue = v => Number.isFinite(v) && v >= 0 && v <= 1e6;

/** ชื่อช่องภาษาไทยของ 'menus.hainan.boiled' ฯลฯ */
const FIELD_LABEL = {
  'yields.boiled': 'Yield ไก่ต้ม', 'yields.fried': 'Yield ไก่ทอด', 'yields.liver': 'Yield ตับ', buffer: 'เผื่อขาด',
  boiledBatchKg: 'ไก่ต้ม 1 สูตร', riceDryKg: 'ข้าว 1 หม้อ ใช้ข้าวสาร', riceCookedKg: 'ข้าว 1 หม้อ ตักเสิร์ฟได้',
  soupBrothMl: 'ซุปฟัก 1 ถ้วย น้ำซุป', soupMelonG: 'ซุปฟัก 1 ถ้วย ตัวฟัก', soupPotL: 'ซุปฟัก 1 หม้อ ตักเสิร์ฟได้',
};
function fieldLabel(item) {
  const [a, b, c] = item.split('.');
  const col = k => [...INGREDIENTS, ...SAUCES].find(x => x.key === k)?.label;
  if (c) return `${DEFAULT_SETTINGS.menus.find(m => m.key === b)?.label} · ${col(c)}`;
  return FIELD_LABEL[item] || (a === 'sauceG' ? `${col(b)} 1 ${SAUCES.find(x => x.key === b)?.unit}` : item);
}

/** ช่องตัวเลข: ลบจนว่าง/พิมพ์ไม่ครบยังไม่บันทึก ออกจากช่องแล้วยังว่างอยู่ = กลับเป็นค่าก่อนแก้ */
function NumField({ value, onSave, ...props }) {
  const [text, setText] = useState(null);
  const before = useRef(value);
  return (
    <input type="number" min="0" step="any" {...props} value={text ?? value}
      onFocus={() => { before.current = value; setText(String(value)); }}
      onChange={e => {
        setText(e.target.value);
        if (e.target.value !== '' && validValue(Number(e.target.value))) onSave(Number(e.target.value));
      }}
      onBlur={() => {
        if (text === '' || !validValue(Number(text))) onSave(before.current);
        setText(null);
      }} />
  );
}

async function getRows(url) {
  const r = await fetch(url, { cache: 'no-store' });
  const body = await r.json().catch(() => null);
  if (!r.ok || !body) throw new Error(body?.error || body?.message || `เซิร์ฟเวอร์ตอบไม่สำเร็จ (HTTP ${r.status})`);
  // ฝั่ง HumLai ล้มเองได้โดยคำขอยังเป็น 200 — ต้องดูสถานะนี้ ไม่งั้นวันที่ดึงไม่ได้จะกลายเป็น "ขายศูนย์"
  if (body.humlai && !body.humlai.ok) throw new Error(body.humlai.error || 'อ่านข้อมูล HumLai ไม่ได้');
  return body.data || [];
}

const card = 'bg-white border border-slate-200 rounded-xl p-4';
const th = 'px-3 py-2 text-xs font-bold text-slate-500 bg-slate-50 border-b-2 border-slate-200 whitespace-nowrap';
const td = 'px-3 py-2 border-b border-slate-100 whitespace-nowrap';
const num = `${td} text-right tabular-nums`;
const input = 'border border-slate-300 rounded-lg px-2.5 py-1.5 text-sm font-normal text-slate-800';

export default function QcRdChickenPlan() {
  const { branches: registry, loading: branchLoading } = useBranches();
  // ทะเบียนสำรอง (ฐานล่ม) ไม่มี posDbKey — UHC เป็นสาขา HumLai ที่รู้แน่ จึงใส่ไว้เป็นตัวสำรอง
  const branches = useMemo(
    () => registry.filter(b => b.outletId && (/^humlai:/i.test(String(b.posDbKey || '')) || String(b.code).toUpperCase() === 'UHC')),
    [registry]
  );

  const [outlet, setOutlet] = useState('');
  const [planDate, setPlanDate] = useState(() => addDays(localYmd(new Date()), 1));
  const [weeks, setWeeks] = useState(4);
  const [raw, setRaw] = useState(null);      // { sales, preps, start, end }
  const [warnings, setWarnings] = useState([]);
  const [loading, setLoading] = useState(false);
  const [reload, setReload] = useState(0);

  const [tab, setTab] = useState('plan');
  const [mode, setMode] = useState('auto');
  const [target, setTarget] = useState('');
  const [carry, setCarry] = useState({});
  const [hover, setHover] = useState(null);
  const [wdSel, setWdSel] = useState([]);    // วันในสัปดาห์ที่เลือกดูในแท็บย้อนหลัง ([] = ทุกวัน)
  const [histView, setHistView] = useState('main');   // ตารางย้อนหลัง: วัตถุดิบหลัก | น้ำจิ้ม

  useEffect(() => { if (!outlet && branches.length) setOutlet(String(branches[0].outletId)); }, [branches, outlet]);

  const shared = useChickenPlanSettings(outlet);
  const { settings, excluded, edit } = shared;
  const toggleDay = date => {
    if (!shared.ready) { toast.error('ยังอ่านค่าตั้งจากฐานไม่ได้ จึงตัดวันออกไม่ได้'); return; }
    shared.setExcluded([date], !excluded.includes(date));
  };
  const resetSettings = () => {
    if (window.confirm('คืนสูตรทุกช่องเป็นค่าตั้งต้น? มีผลกับทุกเครื่อง')) shared.resetAll();
  };

  const [legacy, setLegacy] = useState(null);
  useEffect(() => {
    if (!shared.ready) { setLegacy(null); return; }
    const found = readLegacy(outlet, settings, excluded);
    setLegacy(Object.keys(found.items).length || found.days.length ? found : null);
    // ดูครั้งเดียวตอนอ่านฐานเสร็จ — แก้ค่าระหว่างนั้นไม่ต้องเทียบใหม่
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shared.ready, outlet]);
  const closeLegacy = use => {
    if (use) {
      if (Object.keys(legacy.items).length) edit(legacy.items);
      if (legacy.days.length) shared.setExcluded(legacy.days, true);
    }
    try { window.localStorage.removeItem(SETTINGS_KEY); window.localStorage.removeItem(excludedKey(outlet)); } catch { /* ถามใหม่รอบหน้า */ }
    setLegacy(null);
  };

  // วันนี้ยังขายไม่จบ เอามาเฉลี่ยไม่ได้ → ข้อมูลสิ้นสุดที่เมื่อวาน (หรือวันก่อนวันที่แพลน ถ้าดูย้อนหลัง)
  const yesterday = addDays(localYmd(new Date()), -1);
  const end = planDate && addDays(planDate, -1) < yesterday ? addDays(planDate, -1) : yesterday;
  const start = addDays(end, -7 * weeks + 1);

  const request = useRef(0);
  useEffect(() => {
    if (!outlet) return;
    const id = ++request.current;
    const chunks = [];
    for (let s = start; s <= end; s = addDays(s, CHUNK_DAYS)) {
      const e = addDays(s, CHUNK_DAYS - 1);
      chunks.push({ s, e: e < end ? e : end });
    }
    const q = c => `start=${c.s}&end=${c.e}&outlet=${encodeURIComponent(outlet)}`;
    (async () => {
      setLoading(true);
      const sales = [], preps = [], warn = [];
      for (let i = 0; i < chunks.length; i += PARALLEL) {
        await Promise.all(chunks.slice(i, i + PARALLEL).map(async c => {
          const span = `${dateLabel(c.s)} – ${dateLabel(c.e)}`;
          await Promise.all([
            getRows(`/api/detail?${q(c)}`).then(d => { for (const r of d) sales.push(r); })
              .catch(err => warn.push(`ยอดขาย ${span}: ${err.message}`)),
            getRows(`/api/humlai-prep-waste?${q(c)}`).then(d => { for (const r of d) preps.push(r); })
              .catch(err => warn.push(`บันทึกเตรียม ${span}: ${err.message}`)),
          ]);
        }));
        if (id !== request.current) return;   // เปลี่ยนสาขา/ช่วงไปแล้ว ทิ้งผลชุดเก่า
      }
      setRaw({ sales, preps, start, end });
      setWarnings(warn);
      setLoading(false);
    })();
  }, [outlet, start, end, reload]);

  const flat = useMemo(() => flattenSettings(settings), [settings]);
  const days = useMemo(() => (raw ? summarizeDays(raw.sales, raw.preps, settings) : {}), [raw, settings]);
  const plan = useMemo(
    () => (planDate ? buildPlan({ days, planDate, excluded, settings, mode, target, carry }) : null),
    [days, planDate, excluded, settings, mode, target, carry]
  );
  const extras = useMemo(() => (plan ? extraPlan(days, planDate, excluded, plan.sets) : []), [plan, days, planDate, excluded]);
  const history = useMemo(
    () => Object.values(days).filter(d => d.sets > 0).sort((a, b) => b.date.localeCompare(a.date))
      .map(d => ({
        ...d, need: needOf(d.menu, settings).raw,
        prep: { ...d.prep, ...Object.fromEntries(SAUCES.map(c => [c.key, sauceQty(d, c)])) },
      })),
    [days, settings]
  );

  // แท็บย้อนหลัง: แถวที่แสดง + ค่าเฉลี่ยของแถวที่ติ๊กไว้
  // "จริง" เฉลี่ยเฉพาะวันที่มีบันทึก — วันที่ไม่ได้คีย์ไม่ใช่เตรียมศูนย์
  const shown = useMemo(
    () => (wdSel.length ? history.filter(d => wdSel.includes(weekdayOf(d.date))) : history),
    [history, wdSel]
  );
  const shownAvg = useMemo(() => {
    const list = shown.filter(d => !excluded.includes(d.date));
    if (!list.length) return null;
    const avg = a => (a.length ? a.reduce((t, x) => t + x, 0) / a.length : 0);
    return {
      n: list.length,
      sets: avg(list.map(d => d.sets)),
      revenue: avg(list.map(d => d.revenue)),
      ...Object.fromEntries(['need', 'prep'].map(f => [f, {
        ...Object.fromEntries(INGREDIENTS.map(i => [i.key, avg(list.map(d => d[f][i.key]).filter(v => f === 'need' || v > 0))])),
        // น้ำจิ้มทำครั้งหนึ่งใช้หลายวัน วันที่ไม่ได้ทำจึงนับเป็น 0 — แต่เริ่มนับจากวันแรกที่สาขาเริ่มคีย์รายการนั้น
        ...Object.fromEntries(SAUCES.map(c => {
          const first = history.filter(d => d.prep[c.key] > 0).at(-1)?.date;
          return [c.key, avg((first ? list.filter(d => d.date >= first) : f === 'need' ? list : []).map(d => d[f][c.key]))];
        })),
      }])),
    };
  }, [shown, excluded, history]);
  const toggleWeekday = w => setWdSel(sel => (sel.includes(w) ? sel.filter(x => x !== w) : [...sel, w]));

  const histCols = histView === 'main' ? INGREDIENTS : SAUCES;

  const wd = planDate ? weekdayOf(planDate) : 0;
  const sameDays = history.filter(d => weekdayOf(d.date) === wd && d.date < planDate);
  const branchName = branches.find(b => String(b.outletId) === outlet)?.code || '';
  // จำนวนสูตร/หม้อ + น้ำหนัก เช่น "3.5 สูตร (28 กก.)" · ไก่ทอด/ตับนับเป็น กก. อยู่แล้ว
  const amountText = it => (it.key === 'boiled' ? `${f1(it.batches)} สูตร` : `${f1(it.batches)} ${it.batchUnit}`);
  const amountSub = it => {
    if (it.key === 'boiled') return `ไก่ดิบ ${f1(it.amount)} กก.`;
    if (it.key === 'rice') return `ข้าวสาร ${f1(it.batches * settings.riceDryKg)} กก.`;
    if (it.key === 'soup') {
      const cups = (it.batches * settings.soupPotL * 1000) / (soupCupMl(settings) || 1);
      return `น้ำซุป ${f1((cups * settings.soupBrothMl) / 1000)} ลิตร · เนื้อฟัก ${f1((cups * settings.soupMelonG) / 1000)} กก.`;
    }
    return 'น้ำหนักดิบ';
  };

  const exportExcel = () => {
    if (!plan) return toast.error('ยังไม่มีแพลนให้ export');
    const n = (v, d = 2) => Number((Number(v) || 0).toFixed(d));
    const rows = [
      [`แพลนเตรียมข้าวมันไก่ สาขา ${branchName} — วัน${WEEKDAYS[wd]} ${dateLabel(planDate)}`],
      ['คาดว่าขาย (ชุด)', n(plan.sets, 0), 'ยอดขาย (บาท)', n(plan.revenue, 0), 'เผื่อขาด %', n(settings.buffer)],
      ['เฉลี่ยจากวันที่', plan.base.list.map(d => dateLabel(d.date)).join(', ')],
      [],
      ['วัตถุดิบ', 'ใช้ตามสูตร (ดิบ)', 'รวมเผื่อขาด', 'เหลือยกมา', 'ต้องเตรียม', 'หน่วย', ...plan.rounds.map(r => `${r.label} (${r.ready})`)],
      ...plan.items.map(it => [it.label, n(it.raw), n(it.need), n(it.carry), n(it.batches), it.batchUnit, ...plan.rounds.map(r => n(r.cook[it.key]))]),
      [],
      ['น้ำจิ้มและเครื่องเคียง', 'ใช้ตามสูตร', 'รวมเผื่อขาด', 'เหลือยกมา', 'ต้องเตรียม', 'หน่วย', ...plan.rounds.map(r => `${r.label} (${r.ready})`)],
      ...plan.sauces.map(it => [it.label, n(it.raw), n(it.need), n(it.carry), n(it.batches), it.unit, ...plan.rounds.map(r => n(r.cook[it.key]))]),
      [],
      ['เมนู', 'คาดว่าขาย'],
      ...settings.menus.map(m => [m.label, n(plan.menu[m.key], 1)]),
      [],
      ['เครื่องดื่ม / อื่น ๆ (ประมาณจากที่เคยเตรียม)', 'จำนวน', 'หน่วย'],
      ...extras.map(e => [e.label, n(e.batches), e.unit]),
    ];
    const hist = [['วันที่', 'วัน', 'ใช้เฉลี่ย', 'ชุดที่ขาย', 'ยอดขาย',
      ...[...INGREDIENTS, ...SAUCES].flatMap(i => [`${i.label} ตามสูตร (${rawUnit(i)})`, `${i.label} เตรียมจริง (${rawUnit(i)})`])],
      ...history.map(d => [d.date, WEEKDAYS[weekdayOf(d.date)], excluded.includes(d.date) ? 'ตัดออก' : '', d.sets, n(d.revenue, 0),
        ...[...INGREDIENTS, ...SAUCES].flatMap(i => [n(d.need[i.key]), d.prep[i.key] ? n(d.prep[i.key]) : ''])])];
    const wb = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet(rows);
    sheet['!cols'] = [{ wch: 38 }, ...Array(8).fill({ wch: 18 })];
    XLSX.utils.book_append_sheet(wb, sheet, 'แพลนเตรียม');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(hist), 'ย้อนหลัง');
    XLSX.writeFile(wb, `chicken_plan_${branchName}_${planDate}.xlsx`);
  };

  const dayChip = d => {
    const off = excluded.includes(d.date);
    return (
      <button key={d.date} onClick={() => toggleDay(d.date)} aria-pressed={!off}
        title={off ? 'ตัดออกอยู่ — กดเพื่อเอากลับมาเฉลี่ย' : 'กดเพื่อตัดวันนี้ออกจากค่าเฉลี่ย (เช่น วันมีงาน/อีเวนต์)'}
        className={`px-3 py-1.5 rounded-lg border text-sm ${off ? 'border-slate-200 bg-slate-50 text-slate-400 line-through' : 'border-amber-300 bg-amber-50 text-amber-900'}`}>
        {dateLabel(d.date)} · <b>{f0(d.sets)}</b> ชุด
      </button>
    );
  };

  const maxHour = Math.max(1, ...(plan?.hourly || []).map(h => h.sets));

  return (
    <div className="space-y-4">
      {/* ── ตัวกรอง ── */}
      <div className={`${card} flex flex-wrap items-end gap-3`}>
        <label className="text-xs font-bold text-slate-500">
          <span className="block mb-1">สาขา</span>
          <select value={outlet} onChange={e => { setRaw(null); setOutlet(e.target.value); }} className={`${input} min-w-[120px]`}>
            {!branches.length && <option value="">{branchLoading ? 'กำลังโหลด…' : 'ไม่พบสาขา HumLai'}</option>}
            {branches.map(b => <option key={b.code} value={String(b.outletId)}>{b.name ? `${b.code} — ${b.name}` : b.code}</option>)}
          </select>
        </label>
        <label className="text-xs font-bold text-slate-500">
          <span className="block mb-1">เตรียมสำหรับวันที่</span>
          <input type="date" value={planDate} onChange={e => setPlanDate(e.target.value)} className={input} />
        </label>
        <label className="text-xs font-bold text-slate-500">
          <span className="block mb-1">ดูยอดขายย้อนหลัง</span>
          <select value={weeks} onChange={e => setWeeks(Number(e.target.value))} className={input}>
            {[2, 4, 6, 8].map(w => <option key={w} value={w}>{w} สัปดาห์</option>)}
          </select>
        </label>
        <button onClick={() => { setReload(n => n + 1); shared.reload(); }} disabled={loading || !outlet}
          className="border border-slate-300 text-slate-700 hover:bg-slate-50 disabled:opacity-50 font-bold text-sm rounded-lg px-3 py-2 flex items-center gap-2">
          {loading ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />} {loading ? 'กำลังดึงข้อมูล' : 'ดึงใหม่'}
        </button>
        <button onClick={exportExcel} disabled={!plan || loading}
          className="ml-auto border border-emerald-300 text-emerald-700 hover:bg-emerald-50 disabled:opacity-50 font-bold text-sm rounded-lg px-4 py-2 flex items-center gap-2">
          <Download size={15} /> Export Excel
        </button>
      </div>

      {warnings.length > 0 && (
        <div className="bg-amber-50 border border-amber-300 text-amber-800 rounded-xl p-3 text-xs">
          <div className="font-bold flex items-center gap-1.5 mb-1"><AlertTriangle size={14} /> ดึงข้อมูลได้ไม่ครบ — ช่วงด้านล่างไม่ได้อยู่ในแพลนนี้</div>
          <ul className="list-disc pl-5 space-y-0.5">{warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
        </div>
      )}

      {(shared.loadError || shared.save.state === 'error') && (
        <div className="bg-amber-50 border border-amber-300 text-amber-800 rounded-xl p-3 text-xs flex flex-wrap items-center gap-3">
          <div className="flex-1 min-w-[220px]">
            <div className="font-bold flex items-center gap-1.5 mb-1"><AlertTriangle size={14} /> {shared.save.state === 'error' ? 'บันทึกค่าตั้งไม่สำเร็จ — ค่าบนจอยังไม่ถึงเครื่องอื่น'
              : shared.ready ? 'อ่านค่าตั้งล่าสุดจากฐานไม่ได้ — กำลังใช้ค่าที่อ่านได้ก่อนหน้านี้' : 'อ่านค่าตั้งจากฐานไม่ได้ — แพลนนี้ใช้ค่าตั้งต้น ไม่ใช่สูตรที่แก้ไว้'}</div>
            <div className="break-words">{shared.save.state === 'error' ? shared.save.error : shared.loadError}</div>
          </div>
          <button onClick={shared.save.state === 'error' ? shared.retry : shared.reload} className="border border-amber-400 hover:bg-amber-100 font-bold rounded-lg px-3 py-1.5">ลองใหม่</button>
        </div>
      )}

      {legacy && (
        <div className="bg-sky-50 border border-sky-200 text-sky-900 rounded-xl p-3 text-xs space-y-2">
          <div className="font-bold">เครื่องนี้มีค่าที่เคยแก้ไว้ และไม่ตรงกับค่าที่ใช้ร่วมกันตอนนี้</div>
          <ul className="list-disc pl-5 space-y-0.5 max-h-40 overflow-y-auto">
            {Object.entries(legacy.items).map(([k, v]) => <li key={k}>{fieldLabel(k)}: เครื่องนี้ {f1(v)} · ใช้ร่วมกัน {f1(flattenSettings(settings)[k])}</li>)}
            {legacy.days.length > 0 && <li>วันที่ตัดออกจากค่าเฉลี่ย: {legacy.days.map(dateLabel).join(', ')}</li>}
          </ul>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => closeLegacy(true)} className="bg-sky-700 hover:bg-sky-800 text-white font-bold rounded-lg px-3 py-1.5">ใช้ค่าของเครื่องนี้กับทุกเครื่อง</button>
            <button onClick={() => closeLegacy(false)} className="border border-sky-300 hover:bg-sky-100 font-bold rounded-lg px-3 py-1.5">ใช้ค่าที่ใช้ร่วมกัน</button>
          </div>
        </div>
      )}

      <div className="inline-flex flex-wrap bg-slate-100 rounded-lg p-1">
        {TABS.map(t => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={`px-3 py-1.5 text-sm font-bold rounded-md ${tab === t.key ? 'bg-white text-amber-700 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>
            {t.label}
          </button>
        ))}
      </div>

      {!raw && tab !== 'settings' && (
        <div className={`${card} p-10 text-center text-sm text-slate-500`}>
          {outlet || branchLoading ? <span className="inline-flex items-center gap-2"><Loader2 size={16} className="animate-spin" /> กำลังดึงยอดขายย้อนหลัง</span>
            : 'ไม่พบสาขาที่ขายผ่าน HumLaiPOS ในทะเบียนสาขา'}
        </div>
      )}

      {/* ════════ แพลน ════════ */}
      {raw && tab === 'plan' && (
        <>
          <div className={`${card} space-y-3`}>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
              <div>
                <div className="text-sm text-slate-500">วัน{WEEKDAYS[wd]} {dateLabel(planDate)} คาดว่าขาย</div>
                <div className="text-3xl font-bold text-slate-900">{plan ? f0(plan.sets) : '–'} <span className="text-base font-normal text-slate-500">ชุด{plan ? ` · ประมาณ ${f0(plan.revenue)} บาท` : ''}</span></div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex bg-slate-100 rounded-lg p-1">
                  {MODES.map(m => (
                    <button key={m.key} onClick={() => { setMode(m.key); setTarget(''); }}
                      className={`px-3 py-1.5 text-sm rounded-md ${mode === m.key ? 'bg-white text-amber-700 font-bold shadow-sm' : 'text-slate-500'}`}>{m.label}</button>
                  ))}
                </div>
                {mode !== 'auto' && (
                  <label className="text-sm text-slate-600 flex items-center gap-2">
                    <input type="number" min="0" value={target} onChange={e => setTarget(e.target.value)} autoFocus
                      aria-label={mode === 'baht' ? 'เป้ายอดขาย บาท' : 'จำนวนชุด'}
                      placeholder={plan ? String(Math.round(mode === 'baht' ? plan.avgRevenue : plan.avgSets)) : ''} className={`${input} w-28`} />
                    {mode === 'baht' ? `บาท (เฉลี่ย ${plan ? f0(plan.perSet) : '–'} บาทต่อชุด)` : 'ชุด'}
                  </label>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-slate-500">เฉลี่ยจากวัน{WEEKDAYS[wd]}ที่ผ่านมา (กดเพื่อตัดวันพิเศษออก)</span>
              {sameDays.length ? sameDays.map(dayChip) : <span className="text-slate-400">ไม่มีข้อมูล</span>}
            </div>
            {plan && BASIS_NOTE[plan.base.basis] && (
              <div className="text-sm text-amber-800 flex items-center gap-1.5"><AlertTriangle size={14} /> {BASIS_NOTE[plan.base.basis]} ({plan.base.list.length} วัน)</div>
            )}
            {plan && plan.base.basis === 'same' && plan.base.list.length === 1 && (
              <div className="text-sm text-amber-800 flex items-center gap-1.5"><AlertTriangle size={14} /> มีข้อมูลแค่ 1 วัน ตัวเลขอาจแกว่ง ควรดูร่วมกับหน้างาน</div>
            )}
          </div>

          {!plan ? (
            <div className={`${card} p-10 text-center text-sm text-slate-500`}>ไม่มีวันให้เฉลี่ย ลองเพิ่มจำนวนสัปดาห์ หรือเอาวันที่ตัดออกกลับเข้ามา</div>
          ) : (
            <>
              {[
                ['วัตถุดิบหลัก', 'lg:grid-cols-5', plan.items.map(it => [it.key, it.label, amountText(it), amountSub(it)])],
                ['น้ำจิ้มและเครื่องเคียง', 'lg:grid-cols-4 xl:grid-cols-7', plan.sauces.map(it => [it.key, it.label, `${f1(it.batches)} ${it.unit}`, `ใช้ตามสูตร ${f1(it.raw)} ${it.unit}`])],
                ['เครื่องดื่มและอื่น ๆ (ยังไม่มีสูตรต่อชุด ประมาณจากที่สาขาเคยเตรียม)', 'lg:grid-cols-6', extras.map(e => [e.key, e.label, `${f1(e.batches)} ${e.unit}`, 'ประมาณการ'])],
              ].filter(([, , list]) => list.length).map(([title, cols, list]) => (
                <section key={title}>
                  <h3 className="text-sm font-bold text-slate-600 mb-2">{title}</h3>
                  <div className={`grid grid-cols-2 sm:grid-cols-3 ${cols} gap-3`}>
                    {list.map(([key, label, amount, sub]) => (
                      <div key={key} className={card}>
                        <div className="text-sm font-bold text-slate-700">{label}</div>
                        <div className="text-2xl font-bold text-slate-900 mt-1">{amount}</div>
                        <div className="text-xs text-slate-500">{sub}</div>
                      </div>
                    ))}
                  </div>
                </section>
              ))}

              <div className={card}>
                <h3 className="font-bold text-slate-800">ต้องเตรียมรอบไหน เท่าไหร่</h3>
                <p className="text-xs text-slate-500 mb-3">รวมเผื่อขาด {f1(settings.buffer)}% แล้ว · ปัดขึ้นทีละครึ่ง โดยหักของที่ปัดเกินจากรอบก่อน</p>
                {[['วัตถุดิบหลัก', plan.items], ['น้ำจิ้มและเครื่องเคียง', plan.sauces]].map(([title, list]) => (
                  <div key={title} className="overflow-x-auto mb-4 last:mb-0">
                    <table className="w-full text-sm">
                      <thead><tr>
                        <th className={`${th} text-left`}>{title}</th>
                        <th className={`${th} text-right`}>คาดว่าขาย</th>
                        {list.map(it => <th key={it.key} className={`${th} text-right`}>{it.label}<span className="block font-normal text-slate-500">{it.batchUnit || it.unit}</span></th>)}
                      </tr></thead>
                      <tbody>
                        {plan.rounds.map(r => (
                          <tr key={r.key}>
                            <td className={td}><b className="block text-slate-800">{r.label}</b><span className="block text-xs text-slate-500">{r.ready}</span><span className="block text-xs text-slate-500">{r.cover}</span></td>
                            <td className={num}>{f0(r.sets)} ชุด</td>
                            {list.map(it => <td key={it.key} className={`${num} font-bold text-slate-900`}>{f1dash(r.cook[it.key])}</td>)}
                          </tr>
                        ))}
                        <tr className="bg-amber-50">
                          <td className={`${td} font-bold`}>รวมทั้งวัน</td>
                          <td className={`${num} font-bold`}>{f0(plan.sets)} ชุด</td>
                          {list.map(it => <td key={it.key} className={`${num} font-bold`}>{f1dash(it.batches)}</td>)}
                        </tr>
                      </tbody>
                    </table>
                  </div>
                ))}
              </div>

              <div className={card}>
                <h3 className="font-bold text-slate-800">ที่มาของตัวเลข และของเหลือยกมา</h3>
                <p className="text-xs text-slate-500 mb-3">ใส่ของที่เหลือจากเมื่อวาน ระบบหักออกจากรอบแรกให้เอง</p>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead><tr>
                      <th className={`${th} text-left`}>วัตถุดิบ</th>
                      <th className={`${th} text-right`}>ปริมาณที่เสิร์ฟ (สุก)</th>
                      <th className={`${th} text-right`}>ใช้ตามสูตร</th>
                      <th className={`${th} text-right`}>รวมเผื่อขาด</th>
                      <th className={`${th} text-right`}>เหลือยกมา</th>
                      <th className={`${th} text-right`}>ต้องเตรียม</th>
                      <th className={`${th} text-right`}>วันเดียวกันที่ผ่านมาเตรียมจริง</th>
                    </tr></thead>
                    <tbody>
                      {plan.items.map(it => {
                        const unit = rawUnit(it);
                        return (
                          <tr key={it.key}>
                            <td className={`${td} font-bold text-slate-800`}>{it.label}</td>
                            <td className={num}>{f1(it.cooked)} {it.unit}</td>
                            <td className={num}>{f1(it.raw)} {unit}</td>
                            <td className={num}>{f1(it.need)} {unit}</td>
                            <td className={num}>
                              <input type="number" min="0" step="0.5" value={carry[it.key] ?? ''} placeholder="0" aria-label={`${it.label} เหลือยกมา (${unit})`}
                                onChange={e => setCarry(c => ({ ...c, [it.key]: e.target.value }))} className={`${input} w-20 text-right`} /> {unit}
                            </td>
                            <td className={`${num} font-bold text-slate-900`}>{f1(it.amount)} {unit}</td>
                            <td className={`${num} text-slate-500`}>{it.pastPrep === null ? 'ไม่ได้บันทึก' : `${f1(it.pastPrep)} ${unit}`}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className={card}>
                <h3 className="font-bold text-slate-800">ที่มาของน้ำจิ้มและเครื่องเคียง และของเหลือยกมา</h3>
                <p className="text-xs text-slate-500 mb-3">รวมเผื่อขาด {f1(settings.buffer)}% แล้ว · ใส่ของที่เหลือจากเมื่อวาน ระบบหักออกจากรอบแรกให้เอง</p>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead><tr>
                      <th className={`${th} text-left`}>รายการ</th>
                      <th className={`${th} text-right`}>ต้องเตรียม</th>
                      <th className={`${th} text-right`}>เหลือยกมา</th>
                      <th className={`${th} text-right`}>ใช้ตามสูตร</th>
                      <th className={`${th} text-right`}>น้ำหนักที่เสิร์ฟ</th>
                      <th className={`${th} text-right`}>วันเดียวกันที่ผ่านมาเตรียมจริง</th>
                    </tr></thead>
                    <tbody>
                      {plan.sauces.map(it => (
                        <tr key={it.key}>
                          <td className={`${td} font-bold text-slate-800`}>{it.label}</td>
                          <td className={`${num} font-bold text-slate-900`}>{f1(it.batches)} {it.unit}</td>
                          <td className={num}>
                            <input type="number" min="0" step="0.5" value={carry[it.key] ?? ''} placeholder="0" aria-label={`${it.label} เหลือยกมา (${it.unit})`}
                              onChange={e => setCarry(c => ({ ...c, [it.key]: e.target.value }))} className={`${input} w-20 text-right`} /> {it.unit}
                          </td>
                          <td className={num}>{f1(it.raw)} {it.unit}</td>
                          <td className={num}>{f1(it.cooked)} กก.</td>
                          <td className={`${num} text-slate-500`}>{it.pastPrep === null ? 'ไม่ได้บันทึก' : `${f1(it.pastPrep)} ${it.unit}`}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
                <div className={card}>
                  <h3 className="font-bold text-slate-800 mb-3">ชุดข้าวที่คาดว่าขายต่อชั่วโมง</h3>
                  <div className="flex items-end gap-1 h-44 border-b border-slate-300" onMouseLeave={() => setHover(null)}>
                    {plan.hourly.map(h => (
                      <div key={h.hour} className="relative flex-1 h-full flex flex-col justify-end items-center"
                        onMouseEnter={() => setHover(h.hour)} onFocus={() => setHover(h.hour)} onBlur={() => setHover(null)} tabIndex={0}
                        aria-label={`${h.hour}:00 ถึง ${h.hour}:59 ${f1(h.sets)} ชุด`}>
                        {hover === h.hour && (
                          <div className="absolute top-0 z-10 bg-slate-800 text-white text-xs rounded px-2 py-1 whitespace-nowrap pointer-events-none">
                            {h.hour}:00–{h.hour}:59 · {f1(h.sets)} ชุด ({f1((h.sets / plan.sets) * 100)}%)
                          </div>
                        )}
                        <span className="text-xs text-slate-600 tabular-nums mb-0.5">{f0(h.sets)}</span>
                        <div className="w-full max-w-[24px] bg-amber-600 rounded-t" style={{ height: `${(h.sets / maxHour) * 72}%` }} />
                      </div>
                    ))}
                  </div>
                  <div className="flex gap-1 mt-1">
                    {plan.hourly.map(h => <div key={h.hour} className="flex-1 text-center text-xs text-slate-500 tabular-nums">{h.hour}</div>)}
                  </div>
                  <div className="text-xs text-slate-400 text-center mt-1">ชั่วโมง (น.)</div>
                </div>

                <div className={card}>
                  <h3 className="font-bold text-slate-800 mb-3">แต่ละเมนูที่คาดว่าขาย</h3>
                  <div className="overflow-x-auto"><table className="w-full text-sm">
                    <thead><tr>
                      <th className={`${th} text-left`}>เมนู</th>
                      <th className={`${th} text-right`}>จำนวน</th>
                      <th className={`${th} text-right`}>สัดส่วนในชุดข้าว</th>
                    </tr></thead>
                    <tbody>
                      {settings.menus.filter(m => plan.menu[m.key] > 0).map(m => (
                        <tr key={m.key}>
                          <td className={td}>{m.label}</td>
                          <td className={`${num} font-bold`}>{f1(plan.menu[m.key])}</td>
                          <td className={`${num} text-slate-500`}>{m.set ? `${f1((plan.menu[m.key] / plan.sets) * 100)}%` : '–'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table></div>
                </div>
              </div>
            </>
          )}
        </>
      )}

      {/* ════════ ย้อนหลัง ════════ */}
      {raw && tab === 'history' && (
        <div className={card}>
          <h3 className="font-bold text-slate-800">ขายไปเท่านี้ ควรใช้เท่าไหร่ และเตรียมจริงเท่าไหร่</h3>
          <p className="text-xs text-slate-500 mb-3">สูตร = ยอดขายจริงของวันนั้น × กรัมต่อเสิร์ฟ ÷ yield (ไม่รวมเผื่อขาด) · จริง = ที่สาขาเตรียมตามที่บันทึกใน HumLai · ติ๊กออกเพื่อไม่ให้วันนั้นถูกนำไปเฉลี่ย</p>
          <div className="flex flex-wrap items-center gap-1.5 mb-2">
            <span className="text-sm text-slate-500 mr-1">ดูรายการ</span>
            {[['main', 'วัตถุดิบหลัก'], ['sauce', 'น้ำจิ้มและเครื่องเคียง']].map(([k, label]) => (
              <button key={k} onClick={() => setHistView(k)} aria-pressed={histView === k}
                className={`px-3 py-1.5 rounded-lg border text-sm ${histView === k ? 'border-amber-500 bg-amber-500 text-white font-bold' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}>
                {label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 mb-3">
            <span className="text-sm text-slate-500 mr-1">ดูเฉพาะวัน (เลือกได้หลายวัน)</span>
            {[null, ...WEEK_ORDER].map(w => {
              const on = w === null ? !wdSel.length : wdSel.includes(w);
              return (
                <button key={w ?? 'all'} onClick={() => (w === null ? setWdSel([]) : toggleWeekday(w))} aria-pressed={on}
                  className={`px-3 py-1.5 rounded-lg border text-sm ${on ? 'border-amber-500 bg-amber-500 text-white font-bold' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}>
                  {w === null ? 'ทุกวัน' : WEEKDAYS[w]}
                </button>
              );
            })}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className={`${th} text-left`} rowSpan={2}>ใช้เฉลี่ย</th>
                  <th className={`${th} text-left`} rowSpan={2}>วันที่</th>
                  <th className={`${th} text-right`} rowSpan={2}>ชุดที่ขาย</th>
                  <th className={`${th} text-right`} rowSpan={2}>ยอดขาย</th>
                  {histCols.map(i => <th key={i.key} colSpan={2} className={`${th} text-center border-l border-slate-200`}>{i.label} ({rawUnit(i)})</th>)}
                </tr>
                <tr>{histCols.flatMap(i => [
                  <th key={`${i.key}n`} className={`${th} text-right border-l border-slate-200`}>สูตร</th>,
                  <th key={`${i.key}p`} className={`${th} text-right`}>จริง</th>,
                ])}</tr>
              </thead>
              <tbody>
                {shownAvg && (
                  <tr className="bg-amber-50 font-bold text-slate-900">
                    <td className={td} colSpan={2}>เฉลี่ยวันที่ติ๊กไว้ ({shownAvg.n} วัน)</td>
                    <td className={num}>{f0(shownAvg.sets)}</td>
                    <td className={num}>{f0(shownAvg.revenue)}</td>
                    {histCols.flatMap(i => [
                      <td key={`${i.key}n`} className={`${num} border-l border-slate-100`}>{f1dash(shownAvg.need[i.key])}</td>,
                      <td key={`${i.key}p`} className={num}>{f1dash(shownAvg.prep[i.key])}</td>,
                    ])}
                  </tr>
                )}
                {!shown.length && (
                  <tr><td className={`${td} text-center text-slate-500`} colSpan={4 + histCols.length * 2}>ไม่มีข้อมูลของวันที่เลือกในช่วงนี้ ลองเพิ่มจำนวนสัปดาห์</td></tr>
                )}
                {shown.map(d => {
                  const off = excluded.includes(d.date);
                  return (
                    <tr key={d.date} className={off ? 'text-slate-400' : 'text-slate-800'}>
                      <td className={td}><input type="checkbox" checked={!off} onChange={() => toggleDay(d.date)} aria-label={`ใช้วันที่ ${dateLabel(d.date)} ในค่าเฉลี่ย`} className="accent-amber-600 w-4 h-4" /></td>
                      <td className={td}>{WEEKDAYS[weekdayOf(d.date)]} {dateLabel(d.date)}</td>
                      <td className={`${num} font-bold`}>{f0(d.sets)}</td>
                      <td className={num}>{f0(d.revenue)}</td>
                      {histCols.flatMap(i => [
                        <td key={`${i.key}n`} className={`${num} border-l border-slate-100`}>{f1dash(d.need[i.key])}</td>,
                        <td key={`${i.key}p`} className={num}>{f1dash(d.prep[i.key])}</td>,
                      ])}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ════════ สูตร ════════ */}
      {tab === 'settings' && (
        <div className={`${card} space-y-5`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="font-bold text-slate-800 flex items-center gap-2"><Settings2 size={17} className="text-amber-600" /> สูตรและค่าตั้ง</h3>
              <p className="text-xs text-slate-500">ค่าตั้งต้นมาจากสูตรของสาขา · แก้แล้วบันทึกให้เอง ทุกเครื่องและทุกสาขาใช้ค่าเดียวกัน</p>
              <p className="text-xs text-slate-500 mt-1 min-h-[1rem]" aria-live="polite">
                {!shared.ready ? (shared.loadError ? 'แก้ไม่ได้จนกว่าจะอ่านค่าจากฐานได้' : 'กำลังอ่านค่าจากฐาน…')
                  : shared.save.state === 'saving' ? 'กำลังบันทึก…'
                  : shared.save.state === 'error' ? <span className="text-red-600 font-bold">ยังไม่ได้บันทึก</span>
                  : <>
                    {shared.save.state === 'saved' && <span className="text-emerald-700 font-bold inline-flex items-center gap-1 mr-2"><Check size={13} /> บันทึกแล้ว</span>}
                    {shared.lastEdit && `แก้ล่าสุด ${dateLabel(shared.lastEdit.at.slice(0, 10))} ${shared.lastEdit.at.slice(11)} น.${shared.lastEdit.by ? ` โดย ${shared.lastEdit.by}` : ''}`}
                  </>}
              </p>
            </div>
            <button onClick={resetSettings} disabled={!shared.ready} className="disabled:opacity-50 border border-slate-300 text-slate-600 hover:bg-slate-50 text-sm font-bold rounded-lg px-3 py-1.5 flex items-center gap-1.5">
              <RotateCcw size={14} /> คืนค่าตั้งต้น
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              ['yields.boiled', '%'], ['yields.fried', '%'], ['yields.liver', '%'], ['buffer', '%'],
              ['boiledBatchKg', 'กก.ดิบ'], ['riceDryKg', 'กก.'], ['riceCookedKg', 'กก.'],
              ['soupBrothMl', 'มล.'], ['soupMelonG', 'กรัม'], ['soupPotL', 'ลิตร'],
              ...SAUCES.filter(c => c.unit !== 'กก.').map(c => [`sauceG.${c.key}`, 'กรัม']),
            ].map(([item, unit]) => (
              <label key={item} className="text-xs font-bold text-slate-500">
                <span className="block mb-1">{fieldLabel(item)} ({unit})</span>
                <NumField value={flat[item]} disabled={!shared.ready} onSave={v => edit({ [item]: v })} className={`${input} w-full disabled:bg-slate-50`} />
              </label>
            ))}
          </div>
          {[['เมนู (ปริมาณสุกต่อเสิร์ฟ)', INGREDIENTS], ['เมนู (น้ำจิ้มและเครื่องเคียงต่อเสิร์ฟ)', SAUCES]].map(([title, cols]) => (
          <div key={title} className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr>
                <th className={`${th} text-left`}>{title}</th>
                {cols.map(i => <th key={i.key} className={`${th} text-right`}>{i.label} ({i.key === 'soup' ? 'ถ้วย' : 'กรัม'})</th>)}
              </tr></thead>
              <tbody>
                {settings.menus.filter(m => cols.some(i => DEFAULT_SETTINGS.menus.find(x => x.key === m.key)[i.key] > 0 || m[i.key] > 0) || m.set).map(m => (
                  <tr key={m.key}>
                    <td className={`${td} text-slate-800`}>{m.label}</td>
                    {cols.map(i => (
                      <td key={i.key} className={num}>
                        <NumField value={m[i.key] ?? 0} disabled={!shared.ready} aria-label={`${m.label} ใช้${i.label} ${i.key === 'soup' ? 'ถ้วย' : 'กรัม'}`}
                          onSave={v => edit({ [`menus.${m.key}.${i.key}`]: v })}
                          className={`${input} w-20 text-right disabled:bg-slate-50`} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          ))}
        </div>
      )}
    </div>
  );
}
