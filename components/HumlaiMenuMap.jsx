import React, { useEffect, useMemo, useState } from 'react';
import { X, Loader2, AlertCircle, CheckCircle, Search, Link2, Unlink, Save, Wand2, RotateCcw } from 'lucide-react';

/* ════════════════ ผูกเมนู HumLaiPOS เข้ากับเมนูเดิมของ QC/RD ════════════════
 *
 * ยอดขายสาขา HumLai (เช่น UHC) ที่เมนูยังไม่ผูก จะขึ้นในรายงานเป็นรหัส HL:<id> ไม่มีต้นทุน
 * หน้านี้ให้เลือกว่าเมนู HumLai แต่ละตัวคือเมนูไหนของ QC/RD → เขียนลง dbo.humlai_menu_map
 * (/api/humlai-menu-map) ไม่สร้างเมนูใหม่ — ถ้ายังไม่มีเมนูให้ผูก ใช้ปุ่ม "เพิ่มจากฐานข้อมูล" สร้างก่อน
 *
 * คำแนะนำ: ชื่อตรงกันพอดี (จากฝั่งฐาน) ก่อน แล้วค่อยเป็นชื่อคล้ายกัน (คิดในเบราว์เซอร์)
 * เปลี่ยนแล้วยังไม่บันทึกจนกดปุ่ม "บันทึก" — เปลี่ยนใจได้ก่อน
 */

const baht = n => (Number(n) || 0).toLocaleString('th-TH', { maximumFractionDigits: 0 });
const norm = s => String(s ?? '').toLowerCase().replace(/[\s()\[\]{}\-_.,/+*'"]+/g, '');

/** ความคล้ายของชื่อ (Dice ของคู่ตัวอักษรติดกัน) 0..1 */
function similarity(a, b) {
  const x = norm(a), y = norm(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  if (x.length < 2 || y.length < 2) return x.includes(y) || y.includes(x) ? 0.5 : 0;
  const grams = s => { const m = new Map(); for (let i = 0; i < s.length - 1; i++) { const g = s.slice(i, i + 2); m.set(g, (m.get(g) || 0) + 1); } return m; };
  const gx = grams(x), gy = grams(y);
  let hit = 0;
  for (const [g, n] of gx) hit += Math.min(n, gy.get(g) || 0);
  const dice = (2 * hit) / (x.length - 1 + y.length - 1);
  return x.includes(y) || y.includes(x) ? Math.max(dice, 0.6) : dice;
}

// สถานะต้นทุนของรหัส QC/RD ที่ผูก — ไว้ไล่ดูว่าเมนูไหนยังไม่ได้ทำต้นทุน
//   none = ยังไม่ผูก · missing = รหัสไม่มีในทะเบียนเมนู · norecipe = ยังไม่มีสูตร · zero = มีสูตรแต่ต้นทุน 0
//   odd = ต้นทุนเกินราคาขาย หรือต่ำกว่า 6% ของราคา (สูตร/ตัวแปลงหน่วยน่าจะผิด) · ok = ใช้ได้
const NO_COST = new Set(['none', 'missing', 'norecipe', 'zero']);
const COST_BADGE = {
  none: ['ยังไม่มีต้นทุน', 'bg-slate-100 text-slate-500'],
  missing: ['รหัสไม่มีในเมนู', 'bg-rose-50 text-rose-600'],
  norecipe: ['ยังไม่มีสูตร', 'bg-rose-50 text-rose-600'],
  zero: ['ต้นทุน 0', 'bg-rose-50 text-rose-600'],
};
const money2 = n => (Number(n) || 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// สถานะการผูกของแถว — ขึ้นป้ายเสมอ จะได้แยกออกจากปุ่ม "แนะนำ" ที่เป็นแค่ชื่อใกล้เคียง
const LINK_BADGE = {
  linked: ['✓ ผูกแล้ว', 'bg-emerald-100 text-emerald-700'],
  pending: ['รอบันทึก', 'bg-amber-100 text-amber-800'],
  unlinked: ['ยังไม่ผูก', 'bg-slate-100 text-slate-500'],
};
const LinkBadge = ({ kind }) => (
  <span className={`inline-block shrink-0 whitespace-nowrap text-[11px] font-semibold rounded-full px-2 py-0.5 ${LINK_BADGE[kind][1]}`}>{LINK_BADGE[kind][0]}</span>
);

export default function HumlaiMenuMap({ menus = [], bom = {}, onClose }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [view, setView] = useState('unmapped');   // unmapped | mapped | all
  const [q, setQ] = useState('');
  const [staged, setStaged] = useState({});       // hlMenuId -> menuCode ('' = เลิกผูก)
  const [picking, setPicking] = useState(null);   // hlMenuId ที่เปิดช่องค้นหาอยู่
  const [pickQ, setPickQ] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState(null);

  const load = async () => {
    setLoading(true); setErr('');
    try {
      const r = await fetch('/api/humlai-menu-map', { cache: 'no-store' });
      const j = await r.json().catch(() => ({ status: 'error', message: 'เซิร์ฟเวอร์ตอบกลับมาไม่ใช่ JSON' }));
      if (j.status !== 'success') throw new Error(j.message || 'อ่านเมนู HumLai ไม่ได้');
      setData(j.data);
    } catch (e) { setErr(e.message); }
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  useEffect(() => {
    const onKey = e => {
      if (e.key !== 'Escape') return;
      if (picking) setPicking(null); else onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [picking, onClose]);

  const menuByCode = useMemo(() => {
    const m = {};
    menus.forEach(x => { if (x?.code) m[String(x.code)] = x; });
    return m;
  }, [menus]);

  const rows = useMemo(() => (data?.menus || []), [data]);

  /** คำแนะนำ 3 ตัวแรกของแต่ละเมนู HumLai: ชื่อตรงกันพอดีก่อน แล้วค่อยชื่อคล้าย (รหัส HM ได้แต้มต่อนิดหน่อย) */
  const suggest = useMemo(() => {
    const out = {};
    const pool = menus.filter(m => m?.code && m?.name);
    rows.forEach(r => {
      const exact = r.sameName || [];
      const scored = pool
        .map(m => ({ code: String(m.code), score: similarity(r.name, m.name) + (/^HM/i.test(m.code) ? 0.05 : 0) }))
        .filter(s => s.score >= 0.45 && !exact.includes(s.code))
        .sort((a, b) => b.score - a.score)
        .slice(0, 3);
      out[r.hlMenuId] = [...exact.map(code => ({ code, exact: true })), ...scored].slice(0, 3);
    });
    return out;
  }, [rows, menus, menuByCode]);

  const effective = r => (r.hlMenuId in staged ? staged[r.hlMenuId] : (r.menuCode || ''));

  /** ต้นทุนของรหัส QC/RD (ไม่ขึ้นกับเมนู HumLai) — { kind, cost, lines } */
  const codeCost = code => {
    if (!code) return { kind: 'none' };
    const m = menuByCode[code];
    if (!m) return { kind: 'missing' };
    const b = bom[code];
    const lines = b ? (b.count ?? (b.items || []).length) : 0;
    if (!lines) return { kind: 'norecipe' };
    const cost = Number(m.cost);
    if (!(cost > 0)) return { kind: 'zero', lines };
    return { kind: 'ok', cost, lines };
  };
  /** ต้นทุนของแถวเมนู HumLai = ต้นทุนของรหัสที่ผูก + % เทียบราคาขายของ HumLai */
  const rowCost = r => {
    const c = codeCost(effective(r));
    if (c.kind !== 'ok') return c;
    const pct = r.price > 0 ? (c.cost / r.price) * 100 : null;
    return { ...c, pct, kind: pct !== null && (pct > 100 || pct < 6) ? 'odd' : 'ok' };
  };

  const counts = useMemo(() => {
    let mapped = 0, unmapped = 0, unmappedAmt = 0, noCost = 0, noCostAmt = 0;
    rows.forEach(r => {
      if (effective(r)) mapped++;
      else { unmapped++; unmappedAmt += r.soldAmt || 0; }
      if (NO_COST.has(rowCost(r).kind)) { noCost++; noCostAmt += r.soldAmt || 0; }
    });
    return { mapped, unmapped, unmappedAmt, noCost, noCostAmt };
  }, [rows, staged, menuByCode, bom]);

  const shown = useMemo(() => {
    const k = q.trim().toLowerCase();
    return rows
      .filter(r => {
        const code = effective(r);
        if (view === 'unmapped' && code && !(r.hlMenuId in staged)) return false;
        if (view === 'mapped' && !code) return false;
        if (view === 'nocost' && !NO_COST.has(rowCost(r).kind) && !(r.hlMenuId in staged)) return false;
        if (!k) return true;
        return [r.name, r.nameEn, r.hlMenuId, r.category, code, menuByCode[code]?.name]
          .some(v => String(v || '').toLowerCase().includes(k));
      })
      .sort((a, b) => (b.soldAmt || 0) - (a.soldAmt || 0) || (b.active - a.active));
  }, [rows, view, q, staged, menuByCode, bom]);

  const pickResults = useMemo(() => {
    const k = pickQ.trim().toLowerCase();
    if (!picking) return [];
    const row = rows.find(r => r.hlMenuId === picking);
    const list = menus.filter(m => m?.code);
    if (!k) {
      return list
        .map(m => ({ m, s: similarity(row?.name, m.name) }))
        .sort((a, b) => b.s - a.s).slice(0, 15).map(x => x.m);
    }
    return list.filter(m => String(m.code).toLowerCase().includes(k) || String(m.name || '').toLowerCase().includes(k)).slice(0, 30);
  }, [picking, pickQ, menus, rows]);

  const stage = (id, code) => {
    const row = rows.find(r => r.hlMenuId === id);
    setStaged(prev => {
      const next = { ...prev };
      if ((row?.menuCode || '') === code) delete next[id]; else next[id] = code;
      return next;
    });
    setPicking(null); setPickQ(''); setMsg(null);
  };

  const exactOnes = rows.filter(r => !effective(r) && (r.sameName || []).length === 1);
  const stageExact = () => {
    setStaged(prev => {
      const next = { ...prev };
      exactOnes.forEach(r => { next[r.hlMenuId] = r.sameName[0]; });
      return next;
    });
    setMsg(null);
  };

  const nStaged = Object.keys(staged).length;
  const save = async () => {
    if (!nStaged) return;
    setSaving(true); setMsg(null);
    try {
      const items = Object.entries(staged).map(([hlMenuId, menuCode]) => ({
        hlMenuId, menuCode, hlMenuName: rows.find(r => r.hlMenuId === hlMenuId)?.name || '',
      }));
      const r = await fetch('/api/humlai-menu-map', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items }),
      });
      const j = await r.json().catch(() => ({ status: 'error', message: 'เซิร์ฟเวอร์ตอบกลับมาไม่ใช่ JSON' }));
      if (j.status !== 'success') throw new Error(j.message || 'บันทึกไม่สำเร็จ');
      const d = j.data || {};
      setMsg({ ok: true, text: `บันทึกแล้ว — ผูก ${d.mapped ?? 0} · เลิกผูก ${d.cleared ?? 0}` });
      setStaged({});
      await load();
    } catch (e) { setMsg({ ok: false, text: e.message }); }
    setSaving(false);
  };

  const CostHint = ({ code }) => {
    const c = codeCost(code);
    return c.kind === 'ok'
      ? <span className="text-[10px] text-emerald-700">ทุน ฿{money2(c.cost)}</span>
      : <span className="text-[10px] text-rose-500">{COST_BADGE[c.kind][0]}</span>;
  };
  const CostCell = ({ c }) => {
    if (COST_BADGE[c.kind]) {
      const [label, cls] = COST_BADGE[c.kind];
      return <span className={`text-[11px] font-semibold rounded-full px-2 py-0.5 ${cls}`}>{label}</span>;
    }
    return (
      <div title={`สูตร ${c.lines} แถว`}>
        <div className={`font-semibold ${c.kind === 'odd' ? 'text-amber-600' : 'text-slate-800'}`}>฿{money2(c.cost)}</div>
        {c.pct !== null && (
          <div className={`text-[11px] ${c.kind === 'odd' ? 'text-amber-600 font-semibold' : 'text-slate-400'}`}>
            {c.pct.toFixed(0)}% ของราคา{c.kind === 'odd' ? (c.pct > 100 ? ' · เกินราคา' : ' · ต่ำผิดปกติ') : ''}
          </div>
        )}
      </div>
    );
  };

  const MenuTag = ({ code, strike, withCost }) => {
    const m = menuByCode[code];
    return (
      <span className={`inline-flex items-center gap-1.5 ${strike ? 'line-through text-slate-400' : ''}`}>
        <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">{code}</span>
        <span className="text-slate-700">{m?.name || <span className="text-rose-500">ไม่พบในเมนู QC/RD</span>}</span>
        {m?.groupName && <span className="text-[10px] text-indigo-600 bg-indigo-50 rounded-full px-1.5">{m.groupName}</span>}
        {withCost && <CostHint code={code} />}
      </span>
    );
  };

  return (
    <div className="fixed inset-0 z-[60] bg-slate-900/40 flex items-center justify-center p-4" onMouseDown={e => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-6xl max-h-[92vh] flex flex-col">
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-100">
          <div>
            <h3 className="font-bold text-slate-800 flex items-center gap-2"><Link2 size={18} className="text-indigo-600" /> ผูกเมนู HumLai กับเมนู QC/RD</h3>
            <p className="text-xs text-slate-500 mt-1">
              เมนูที่ยังไม่ผูกจะขึ้นในรายงานเป็นรหัส <span className="font-mono">HL:…</span> และไม่มีต้นทุน · ผูกแล้วรายงานใช้รหัสเมนูเดิม (ต้นทุน/หมวดของ QC/RD) ตั้งแต่เปิดรายงานครั้งถัดไป
              · ยังไม่มีเมนูให้ผูก → ใช้ปุ่ม "เพิ่มจากฐานข้อมูล" สร้างเมนูก่อน
            </p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500"><X size={18} /></button>
        </div>

        <div className="px-5 py-3 border-b border-slate-100 flex flex-wrap items-center gap-2">
          {[['unmapped', `ยังไม่ผูก (${counts.unmapped})`], ['nocost', `ยังไม่มีต้นทุน (${counts.noCost})`], ['mapped', `ผูกแล้ว (${counts.mapped})`], ['all', `ทั้งหมด (${rows.length})`]].map(([k, label]) => (
            <button key={k} onClick={() => setView(k)}
              className={`text-xs font-semibold px-3 py-1.5 rounded-lg border ${view === k ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}>
              {label}
            </button>
          ))}
          <div className="relative">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="ค้นชื่อ / รหัส / หมวด"
              className="pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg w-56 focus:outline-none focus:ring-2 focus:ring-indigo-200" />
          </div>
          {counts.unmappedAmt > 0 && (
            <span className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1">
              ยอดขาย 30 วันของเมนูที่ยังไม่ผูก ฿{baht(counts.unmappedAmt)}
            </span>
          )}
          {counts.noCostAmt > counts.unmappedAmt && (
            <span className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1"
              title="รวมเมนูที่ผูกแล้วแต่รหัสปลายทางยังไม่มีสูตร/ต้นทุน 0">
              ยอดขาย 30 วันที่ยังไม่มีต้นทุน ฿{baht(counts.noCostAmt)}
            </span>
          )}
          <div className="flex-1" />
          {exactOnes.length > 0 && (
            <button onClick={stageExact}
              title="เลือกให้ทุกเมนูที่ยังไม่ผูกและมีเมนู QC/RD ชื่อตรงกันพอดีตัวเดียว (ยังไม่บันทึก ตรวจก่อนได้)"
              className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg border border-emerald-200 text-emerald-700 hover:bg-emerald-50">
              <Wand2 size={14} /> เลือกตัวที่ชื่อตรงกัน ({exactOnes.length})
            </button>
          )}
          {nStaged > 0 && (
            <button onClick={() => { setStaged({}); setMsg(null); }}
              className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50">
              <RotateCcw size={14} /> ล้างที่เลือก
            </button>
          )}
          <button onClick={save} disabled={!nStaged || saving}
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-400 text-white">
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} บันทึก ({nStaged})
          </button>
        </div>

        {msg && (
          <div className={`mx-5 mt-3 text-xs rounded-lg px-3 py-2 flex items-start gap-2 ${msg.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
            {msg.ok ? <CheckCircle size={14} className="mt-0.5 shrink-0" /> : <AlertCircle size={14} className="mt-0.5 shrink-0" />}
            <span className="whitespace-pre-line">{msg.text}</span>
          </div>
        )}

        <div className="flex-1 overflow-auto px-5 py-3">
          {loading ? (
            <div className="py-16 flex items-center justify-center gap-2 text-slate-500 text-sm"><Loader2 size={16} className="animate-spin" /> กำลังอ่านเมนู HumLai…</div>
          ) : err ? (
            <div className="py-6 text-sm text-rose-700 bg-rose-50 rounded-xl px-4 flex items-start gap-2 whitespace-pre-line">
              <AlertCircle size={16} className="mt-0.5 shrink-0" />{err}
            </div>
          ) : !shown.length ? (
            <div className="py-16 text-center text-sm text-slate-400">ไม่มีเมนูในมุมมองนี้</div>
          ) : (
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-white">
                <tr className="text-left text-slate-500 border-b border-slate-100">
                  <th className="py-2 pr-3 font-semibold">เมนู HumLai</th>
                  <th className="py-2 pr-3 font-semibold">หมวด (HumLai)</th>
                  <th className="py-2 pr-3 font-semibold text-right">ราคา</th>
                  <th className="py-2 pr-3 font-semibold text-right whitespace-nowrap">ขาย 30 วัน</th>
                  <th className="py-2 pr-3 font-semibold">ผูกกับเมนู QC/RD</th>
                  <th className="py-2 pr-3 font-semibold text-right whitespace-nowrap">ต้นทุน/หน่วย</th>
                  <th className="py-2 font-semibold w-24"></th>
                </tr>
              </thead>
              <tbody>
                {shown.map(r => {
                  const code = effective(r);
                  const changed = r.hlMenuId in staged;
                  const sugg = suggest[r.hlMenuId] || [];
                  return (
                    <React.Fragment key={r.hlMenuId}>
                      <tr className={`border-b border-slate-50 align-top ${changed ? 'bg-amber-50/60' : ''}`}>
                        <td className="py-2 pr-3">
                          <div className="font-medium text-slate-800">{r.name || '-'}</div>
                          <div className="text-[11px] text-slate-400 font-mono">HL:{r.hlMenuId}{!r.active && <span className="ml-1.5 font-sans text-rose-400">ปิดใช้งาน</span>}</div>
                        </td>
                        <td className="py-2 pr-3 text-slate-600">{r.category || '-'}</td>
                        <td className="py-2 pr-3 text-right text-slate-600">{r.price ? baht(r.price) : '-'}</td>
                        <td className="py-2 pr-3 text-right">
                          {r.soldQty ? <><div className="text-slate-700">{baht(r.soldQty)} ชิ้น</div><div className="text-[11px] text-slate-400">฿{baht(r.soldAmt)}</div></> : <span className="text-slate-300">-</span>}
                        </td>
                        <td className="py-2 pr-3">
                          {code ? (
                            <div className="space-y-0.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <LinkBadge kind={changed ? 'pending' : 'linked'} />
                                <MenuTag code={code} />
                              </div>
                              {changed && r.menuCode && <div className="text-[11px]">เดิม <MenuTag code={r.menuCode} strike /></div>}
                            </div>
                          ) : (
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <LinkBadge kind={changed && r.menuCode ? 'pending' : 'unlinked'} />
                                {changed && r.menuCode && <span className="text-[11px] text-rose-600">จะเลิกผูก <MenuTag code={r.menuCode} strike /></span>}
                              </div>
                              {sugg.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1">
                                  <span className="text-[11px] text-slate-400">แนะนำ:</span>
                                  {sugg.map(s => (
                                    <button key={s.code} onClick={() => stage(r.hlMenuId, s.code)}
                                      title={s.exact ? 'ชื่อตรงกันพอดี — กดเพื่อผูก' : 'แค่ชื่อคล้ายกัน อาจเป็นคนละเมนู ตรวจก่อนกดผูก'}
                                      className={`text-[11px] px-2 py-0.5 rounded-full border border-dashed ${s.exact ? 'border-indigo-300 bg-indigo-50 text-indigo-700' : 'border-slate-300 bg-white text-slate-500'} hover:border-indigo-400 hover:text-indigo-700`}>
                                      + {s.code} {menuByCode[s.code]?.name || ''} <CostHint code={s.code} />
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-2 pr-3 text-right whitespace-nowrap"><CostCell c={rowCost(r)} /></td>
                        <td className="py-2 text-right whitespace-nowrap">
                          <button onClick={() => { setPicking(picking === r.hlMenuId ? null : r.hlMenuId); setPickQ(''); }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50" title="ค้นหาเมนู QC/RD">
                            <Search size={12} /> เลือก
                          </button>
                          {code && (
                            <button onClick={() => stage(r.hlMenuId, '')} title="เลิกผูก"
                              className="ml-1 inline-flex items-center px-1.5 py-1 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50">
                              <Unlink size={12} />
                            </button>
                          )}
                        </td>
                      </tr>
                      {picking === r.hlMenuId && (
                        <tr className="bg-indigo-50/40">
                          <td colSpan={7} className="px-3 py-2">
                            <input autoFocus value={pickQ} onChange={e => setPickQ(e.target.value)}
                              placeholder="พิมพ์รหัสหรือชื่อเมนู QC/RD (ว่าง = แสดงชื่อที่คล้ายที่สุด)"
                              className="w-full px-3 py-1.5 text-xs border border-indigo-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-200" />
                            <div className="mt-2 max-h-56 overflow-auto grid sm:grid-cols-2 gap-1">
                              {pickResults.map(m => (
                                <button key={m.code} onClick={() => stage(r.hlMenuId, String(m.code))}
                                  className="text-left text-xs px-2 py-1.5 rounded-lg bg-white border border-slate-100 hover:border-indigo-300">
                                  <MenuTag code={String(m.code)} withCost />
                                </button>
                              ))}
                              {!pickResults.length && <div className="text-xs text-slate-400 px-2 py-1.5">ไม่พบเมนู</div>}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
