import React, { useState, useEffect, useMemo, useRef } from 'react';
import { ClipboardList, Search, Loader2, AlertCircle, Download, X, Building2, Calendar, Info, RefreshCw, Plus, Trash2, Settings, AlertTriangle, ChevronDown, ChevronUp, Ban } from 'lucide-react';
import * as XLSX from 'xlsx-js-style';
import { isIncludedBranch } from '../lib/excludedBranches';
import { makePlanMatcher, normItemCode, validateItemCode, STATUS_INACTIVE } from '../lib/planItems';
import { cancelKey } from '../lib/planCancelled';
import { lineKey, supersededLines } from '../lib/planLatest.mjs';
import { deliverOf, latestStamps, planAdditions } from '../lib/planDone.mjs';
import PlanDoneBar from './PlanDoneBar';

/*
 * จัดซื้อ — แพลนสินค้า: ใบสั่งของจริงของแต่ละสาขา ผ่าน /api/plan
 *
 * ต้นทางคือ myfbdata.orderd ฝั่ง POS — ตัวเดียวกับที่แอปสั่งของของสาขาเขียนลง
 * ข้อมูลจึงตรงกันทันที (ทางถอย: สำเนาในชีท/SQL Server พร้อมแถบเตือนว่าอาจไม่สด)
 *
 * ทุกแถวมีสองวันที่ที่ต้องแยกให้ชัด: วันที่สั่ง (Ord_OrdDate) กับ วันที่ส่ง (Ord_DelDate)
 * ช่วงวันที่บนหน้าจอกรองด้วย "วันที่สั่ง" และถูกส่งไปให้ API จำกัดคิวรีด้วย
 * (orderd ใหญ่มากและไม่มี index ตามวันที่ — ดึงทั้งหมดไม่ได้)
 *
 * หน้าหลักสรุปยอดรวมต่อรายการ กดแถว → แยกตามสาขา + รายละเอียดทุกใบพร้อมสถานะรับของ
 */

const fmtNum = v => (v === null || v === undefined || isNaN(v)) ? '—'
  : Number(v).toLocaleString('th-TH', { maximumFractionDigits: 2 });
const fmtMoney = v => (v === null || v === undefined || isNaN(v)) ? '—'
  : Number(v).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const pad2 = v => String(v).padStart(2, '0');

// ปี พ.ศ. -> ค.ศ. (ชีทบางสาขาคีย์เป็น 2569) ปีที่เป็น ค.ศ. อยู่แล้วปล่อยผ่าน
const toAD = y => { const n = Number(y); return n > 2400 ? n - 543 : n; };

/**
 * แปลง "วันที่สั่ง" ให้เป็น YYYY-MM-DD เพื่อเทียบกับ <input type="date">
 *
 * ต้นทางส่งมาไม่เหมือนกันทุกทาง จึงต้องรับให้ครบ ไม่งั้นแถวที่อ่านไม่ออกจะถูกตัดทิ้งเงียบ ๆ
 * แล้วหน้าจอขึ้น 0 รายการทั้งที่ข้อมูลมีอยู่:
 *   25/08/2026 · 25/8/2026 · 25/08/2569 (พ.ศ.) · "25/08/2026 14:30:00" (มีเวลาต่อท้าย) · 2026-08-25
 */
const toISO = value => {
  const s = String(value ?? '').trim();
  if (!s) return '';

  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);          // 2026-08-25 (ตัดเวลาต่อท้ายทิ้ง)
  if (iso) return `${toAD(iso[1])}-${pad2(iso[2])}-${pad2(iso[3])}`;

  const slash = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);      // 25/08/2026 (ตัดเวลาต่อท้ายทิ้ง)
  if (slash) {
    let [, d, m] = slash;
    // ชีทที่ตั้งเป็นภาษาอังกฤษเขียน MM/DD/YYYY — ช่องเดือนเกิน 12 แปลว่าสลับกันมา
    if (Number(m) > 12 && Number(d) <= 12) [d, m] = [m, d];
    return `${toAD(slash[3])}-${pad2(m)}-${pad2(d)}`;
  }
  return '';
};

// คีย์เรียงเวลา = วันที่ (ปรับให้เป็นรูปแบบเดียว) + recordTime (HH:MM:SS)
const sortKey = r => {
  const iso = toISO(r.orderDate);
  return iso ? `${iso}${(r.recordTime || '').replace(/:/g, '')}` : '';
};

const MAX_DUP_SPAN_DAYS = 120;   // ช่วงวันที่ส่งที่ยอมดึงมาตรวจคีย์ซ้ำ
const isISODateStr = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));

// สถานะรับของ — มีเฉพาะข้อมูลสดจาก POS (ช่อง Ord_Rcv) ต้นทางสำเนาไม่มีให้
const statusText = r => (r.received === true ? 'รับแล้ว' : r.received === false ? 'รอรับ' : '');

/** หมายเหตุของแถวที่เป็นส่วนเพิ่มหลังแพลน */
const planNote = r => (!r.plan ? ''
  : r.plan.planned > 0 ? `เพิ่มจากที่แพลนไว้ ${fmtNum(r.plan.planned)} (ใบนี้ ${fmtNum(r.plan.ordered)})` : 'สั่งเพิ่มหลังแพลน (ไม่มีในรอบที่แพลน)');

// ชื่อวันแบบสั้น ไว้ทำหัวคอลัมน์ปฏิทิน (0 = อาทิตย์ ตาม getUTCDay)
const TH_DOW = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];

/** รวมจำนวนตามวันที่ส่ง เรียงจากวันแรก -> [{ date:'YYYY-MM-DD', qty, pending }] */
const deliverBreakdown = map => Object.entries(map)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([date, v]) => ({ date, qty: v.qty, pending: v.pending, added: Boolean(v.added) }));

/** ข้อความวันที่ส่งสำหรับ Excel: "จ 30/11 = 70 · พ 02/12 = 70" */
const deliverText = list => list.map(d => {
  if (d.date === '—') return `ไม่ระบุ = ${fmtNum(d.qty)}`;
  const t = dayParts(d.date);
  return `${t.dow} ${t.day}/${t.month} = ${fmtNum(d.qty)}`;
}).join(' · ');

/** 'YYYY-MM-DD' -> { dow:'จ', day:'08', month:'09', weekend:false } */
const dayParts = iso => {
  const d = new Date(`${iso}T00:00:00Z`);
  const n = d.getUTCDay();
  return { dow: TH_DOW[n], day: pad2(d.getUTCDate()), month: pad2(d.getUTCMonth() + 1), weekend: n === 0 || n === 6 };
};

const RANGE_DAYS = 30;   // ต้องตรงกับ DEFAULT_DAYS ใน pages/api/plan.js

const todayISO = () => new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Bangkok' }).slice(0, 10);
const shiftISO = (iso, days) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const defaultRange = () => { const to = todayISO(); return { from: shiftISO(to, -(RANGE_DAYS - 1)), to }; };

const HEAD_STYLE = {
  font: { name: 'Tahoma', sz: 11, bold: true, color: { rgb: 'FFFFFF' } },
  fill: { patternType: 'solid', fgColor: { rgb: '0E7490' } }, // cyan-700
};

// สีในชีทปฏิทิน ให้ตรงกับที่เห็นบนหน้าจอ
const CELL_PENDING = { font: { name: 'Tahoma', sz: 10, color: { rgb: '92400E' } }, fill: { patternType: 'solid', fgColor: { rgb: 'FEF3C7' } } };
const CELL_DONE = { font: { name: 'Tahoma', sz: 10, color: { rgb: '065F46' } }, fill: { patternType: 'solid', fgColor: { rgb: 'D1FAE5' } } };
const CELL_TITLE = { font: { name: 'Tahoma', sz: 12, bold: true } };
const CELL_TOTAL = { font: { name: 'Tahoma', sz: 10, bold: true }, fill: { patternType: 'solid', fgColor: { rgb: 'F1F5F9' } } };
const CELL_WEEKEND = { font: { name: 'Tahoma', sz: 11, bold: true, color: { rgb: 'FFFFFF' } }, fill: { patternType: 'solid', fgColor: { rgb: '475569' } } };

/**
 * ชื่อชีทของ Excel: ยาวได้ 31 ตัว ห้ามมี : \ / ? * [ ] และห้ามซ้ำกัน
 * ชื่อสินค้าไทยยาวเกินและมีวงเล็บ/ทับ จึงต้องตัดให้สั้นและกันชื่อซ้ำก่อนเสมอ
 */
const safeSheetName = (base, used) => {
  let name = String(base).replace(/[:\\/?*[\]]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 31) || 'sheet';
  for (let i = 2; used.has(name); i++) {
    const tail = `~${i}`;
    name = name.slice(0, 31 - tail.length) + tail;
  }
  used.add(name);
  return name;
};

export default function PlanList() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [warning, setWarning] = useState('');   // API อ่านฐานไม่ได้แล้วถอยไปอ่านชีท — ต้องบอกให้รู้
  const [search, setSearch] = useState('');
  const [branchFilter, setBranchFilter] = useState('');
  // หมวดสินค้า: true = เฉพาะรายการในทะเบียนหมวดแพลน · false = ทุกหมวดที่สาขาสั่ง
  const [onlyPlan, setOnlyPlan] = useState(true);

  // ทะเบียนหมวดแพลน (ตาราง dbo.plan_item ผ่าน /api/plan-items) — ต่อฐานไม่ได้จะได้รายชื่อสำรองมาแทน
  const [planItems, setPlanItems] = useState([]);
  const [planMeta, setPlanMeta] = useState({ canWrite: false, tableReady: false, warning: '', source: '' });
  const [manageOpen, setManageOpen] = useState(false);
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [bulkText, setBulkText] = useState('');   // วางหลายรายการทีเดียว (บรรทัดละรายการ)
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState({ ok: true, text: '' });
  // ช่วง "วันที่สั่ง" — ตัวนี้เป็นตัวกำหนดว่า API จะไปดึงใบสั่งช่วงไหนมา ไม่ใช่แค่กรองบนจอ
  const [dateFrom, setDateFrom] = useState(() => defaultRange().from);
  const [dateTo, setDateTo] = useState(() => defaultRange().to);
  const [source, setSource] = useState('');     // pos = สดจาก POS · sql/sheet = สำเนา
  const [selectedItem, setSelectedItem] = useState(null); // itemCode ที่กำลังดูรายละเอียด
  // เปลี่ยนวันที่รัว ๆ แล้วคำตอบของช่วงเก่ามาถึงทีหลัง จะทับข้อมูลของช่วงใหม่ — นับรอบกันไว้
  const reqId = useRef(0);

  /*
   * ใบเบิกที่สาขากดยกเลิก (แอปสาขา → ใบเบิกค้าง → ✕) — ใบสั่งใน POS ไม่ได้ถูกลบ จึงต้องตัดเองที่หน้านี้
   * ตั้งต้น = ไม่นับ แต่ยังให้เห็นว่าตัดอะไรไปบ้าง (แถบม่วง + ตารางใบที่ยกเลิก) ที่มา: lib/planCancelled.js
   * ตัวหลักคือตาราง SQL dbo.store_cancelled_doc + ของเก่าจากชีท (ดู pages/api/plan-cancelled.js)
   * message = warning เช่น อ่าน SQL ไม่ได้ (ยังตัดตามชีทเก่าได้ แต่ใบใหม่อาจหลุด)
   */
  const [cancelled, setCancelled] = useState({ state: 'idle', source: '', list: [], message: '' });
  const [includeCancelled, setIncludeCancelled] = useState(false);
  // สินค้าเดียวกัน สาขา+วันที่ส่งเดียวกัน อยู่หลายใบ: true = ใช้ยอดใบล่าสุด · false = รวมทุกใบ (ดู lib/planLatest.mjs)
  const [latestOnly, setLatestOnly] = useState(true);
  // วันที่ส่งที่แพลนไปแล้ว (dbo.plan_done_date ผ่าน /api/plan-done) — ไม่แสดง/ไม่คำนวณ/ไม่ export ซ้ำ
  const [planDone, setPlanDone] = useState({ state: 'loading', list: [], error: '' });
  const [doneSaving, setDoneSaving] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const planDoneCall = body => fetch('/api/plan-done', body && {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }).then(async r => {
    const res = await r.json().catch(() => ({ message: `เซิร์ฟเวอร์ตอบไม่ใช่ข้อมูล (HTTP ${r.status})` }));
    if (res.status !== 'success') throw new Error([res.message || 'ทำรายการไม่สำเร็จ', res.hint].filter(Boolean).join('\n→ '));
    setPlanDone({ state: 'done', list: res.data || [], error: '' });
  });
  const loadPlanDone = () => planDoneCall().catch(err =>
    // อ่านไม่ได้ = ไม่รู้ว่าวันไหนแพลนแล้ว ยอดบนจอรวมทุกวัน ต้องบอกให้รู้ ไม่ปล่อยให้คิดว่าตัดแล้ว
    setPlanDone(d => ({ ...d, state: 'error', error: `อ่านวันที่แพลนแล้วไม่ได้ — ${d.list.length ? 'ใช้รายการที่โหลดไว้ก่อนหน้า' : 'ยอดตอนนี้รวมทุกวัน'} (${err.message})` })));
  const [cxOpen, setCxOpen] = useState(false);
  const cxReqId = useRef(0);
  const loadCancelled = () => {
    const myId = ++cxReqId.current;
    setCancelled(c => ({ ...c, state: 'loading', message: '' }));
    fetch('/api/plan-cancelled')
      .then(async r => {
        const text = await r.text();
        try { return JSON.parse(text); }
        catch { throw new Error(`เซิร์ฟเวอร์ตอบไม่ใช่ข้อมูล (HTTP ${r.status})`); }
      })
      .then(res => {
        if (myId !== cxReqId.current) return;
        if (res.status !== 'success') throw new Error(res.message || 'โหลดไม่สำเร็จ');
        setCancelled({ state: 'done', source: res.source || '', list: res.data || [], message: res.warning || '' });
      })
      .catch(err => { if (myId === cxReqId.current) setCancelled({ state: 'error', source: '', list: [], message: err.message }); });
  };

  const load = () => {
    if (!dateFrom || !dateTo) return;
    const myId = ++reqId.current;
    setLoading(true);
    loadCancelled();
    loadPlanDone();
    fetch(`/api/plan?from=${dateFrom}&to=${dateTo}`)
      .then(async r => {
        // เซิร์ฟเวอร์ล่มมักตอบเป็นหน้า HTML ไม่ใช่ JSON — กัน error ดิบ ๆ ที่ผู้ใช้อ่านไม่รู้เรื่อง
        const text = await r.text();
        try { return JSON.parse(text); }
        catch { throw new Error(`เซิร์ฟเวอร์ตอบไม่ใช่ข้อมูล (HTTP ${r.status}) — ลองกดโหลดใหม่อีกครั้ง`); }
      })
      .then(res => {
        if (myId !== reqId.current) return;   // มีคำขอใหม่แซงไปแล้ว ทิ้งคำตอบนี้
        if (res.status === 'success') {
          setRows((res.data || []).filter(r => isIncludedBranch(r.branch)));  // ตัดสาขาที่ไม่นับรวม (lib/excludedBranches.js)
          setError(''); setWarning(res.warning || ''); setSource(res.source || '');
        } else { setError(res.message || 'โหลดข้อมูลไม่สำเร็จ'); setWarning(''); }
      })
      .catch(err => { if (myId === reqId.current) { setError(err.message); setWarning(''); } })
      .finally(() => { if (myId === reqId.current) setLoading(false); });
  };
  // เปลี่ยนช่วงวันที่ = ต้องไปดึงมาใหม่ ไม่ใช่แค่กรองของเดิม
  useEffect(load, [dateFrom, dateTo]);

  /*
   * ตรวจคีย์ซ้ำให้ครบ: ใบที่ส่งวันเดียวกันอาจถูกคีย์นอกช่วงวันที่สั่งที่เลือก (เช่น คีย์วันที่ 22 กับ 23 ส่งวันที่ 30)
   * จึงดึงใบตาม "วันที่ส่ง" ของช่วงวันที่ส่งที่เจอในข้อมูลชุดนี้มาเพิ่มอีกรอบ
   * แยกเป็นคำขอที่สองหลังตารางขึ้นแล้ว — orderd ไม่มี index ตามวันที่ คิวรีนี้กินเวลาอีกหลายวินาที ไม่ให้หน้ารอ
   */
  const [extraRows, setExtraRows] = useState([]);
  const [dupCheck, setDupCheck] = useState({ state: 'idle', message: '' }); // idle | loading | done | error
  const dupReqId = useRef(0);
  useEffect(() => {
    const myId = ++dupReqId.current;
    setExtraRows([]);
    const dates = rows.map(r => r.deliverDate || r.receiveDate).filter(isISODateStr);
    if (loading || !dates.length) { setDupCheck({ state: 'idle', message: '' }); return; }
    const from = dates.reduce((a, b) => (b < a ? b : a));
    const to = dates.reduce((a, b) => (b > a ? b : a));
    // วันที่ส่งเพี้ยน (เช่น คีย์ปีผิด) จะทำให้ช่วงกว้างจนคิวรีกวาดตารางนาน — เกินนี้ไม่ตรวจนอกช่วง
    const spanDays = (Date.parse(to) - Date.parse(from)) / 86400000;
    if (spanDays > MAX_DUP_SPAN_DAYS) {
      setDupCheck({ state: 'error', message: `วันที่ส่งกระจาย ${Math.round(spanDays)} วัน (${from} ถึง ${to}) กว้างเกินไป` });
      return;
    }
    setDupCheck({ state: 'loading', message: '' });
    fetch(`/api/plan?from=${from}&to=${to}&by=deliver`)
      .then(r => r.json())
      .then(res => {
        if (myId !== dupReqId.current) return;
        if (res.status !== 'success') throw new Error(res.message || 'โหลดไม่สำเร็จ');
        // ทางถอย (สำเนา) ไม่กรองช่วงให้ — กรองวันที่ส่งเองอีกชั้น
        setExtraRows((res.data || []).filter(r => {
          const d = r.deliverDate || r.receiveDate;
          return isIncludedBranch(r.branch) && d >= from && d <= to;
        }));
        setDupCheck({ state: 'done', message: '' });
      })
      .catch(err => { if (myId === dupReqId.current) setDupCheck({ state: 'error', message: err.message }); });
  }, [rows, loading]);

  const loadPlanItems = () =>
    fetch('/api/plan-items')
      .then(r => r.json())
      .then(res => {
        if (res.status !== 'success') return;
        setPlanItems(res.data || []);
        setPlanMeta({
          canWrite: !!res.canWrite, tableReady: !!res.tableReady,
          warning: res.warning || '', source: res.source || '',
        });
      })
      .catch(err => setPlanMeta(m => ({ ...m, warning: `อ่านทะเบียนหมวดแพลนไม่ได้: ${err.message}` })));
  useEffect(() => { loadPlanItems(); }, []);

  /** ส่งคำสั่งไปทะเบียน แล้วโหลดรายชื่อใหม่ถ้าสำเร็จ */
  const sendPlanItem = (body, okText) => {
    setSaving(true);
    setSaveMsg({ ok: true, text: '' });
    fetch('/api/plan-items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
      .then(r => r.json())
      .then(async res => {
        if (res.status !== 'success') { setSaveMsg({ ok: false, text: res.message || 'บันทึกไม่สำเร็จ' }); return; }
        await loadPlanItems();
        setSaveMsg({ ok: true, text: okText });
      })
      .catch(err => setSaveMsg({ ok: false, text: err.message }))
      .finally(() => setSaving(false));
  };

  const addPlanItem = () => {
    const bad = validateItemCode(newCode);
    if (bad) { setSaveMsg({ ok: false, text: bad }); return; }
    const code = normItemCode(newCode);
    if (planItems.some(i => normItemCode(i.code) === code)) {
      setSaveMsg({ ok: false, text: `รหัส ${code} อยู่ในหมวดแพลนอยู่แล้ว` });
      return;
    }
    sendPlanItem(
      { action: 'saveItem', code, name: newName, sortOrder: planItems.length + 1 },
      `เพิ่มรหัส ${code} เข้าหมวดแพลนแล้ว`
    );
    setNewCode(''); setNewName('');
  };

  /**
   * เพิ่มหลายรายการทีเดียว — วางรายการแบบที่ส่งกันในแชทได้เลย บรรทัดละรายการ เช่น
   *   1.11000330 แผ่นเกี๊ยวทอด
   *   11080005 สะโพกไก่ติดน่อง
   * ตัดเลขลำดับหน้าบรรทัด (1. / 2) ) ออก · คำแรกที่เป็นตัวเลขคือรหัส ที่เหลือคือชื่อกำกับ
   * รหัสที่มีอยู่แล้ว/ซ้ำในรายการ/ผิดรูปแบบ ข้ามไปแล้วบอกในข้อความสรุป
   */
  const parseBulk = (text) => {
    const out = []; const seen = new Set();
    for (const raw of String(text || '').split(/\r?\n/)) {
      const line = raw.replace(/^\s*\d{1,3}\s*[.)]\s*/, '').trim();
      const m = /^(\d+)\s*(.*)$/.exec(line);
      if (!m) continue;
      const code = normItemCode(m[1]);
      if (!code || seen.has(code)) continue;
      seen.add(code);
      out.push({ code, name: m[2].trim(), bad: validateItemCode(m[1]) });
    }
    return out;
  };
  const bulkPreview = useMemo(() => parseBulk(bulkText), [bulkText]);
  const addBulk = async () => {
    const list = bulkPreview;
    if (!list.length) { setSaveMsg({ ok: false, text: 'ไม่พบรหัสสินค้าในข้อความที่วาง' }); return; }
    const have = new Set(planItems.map(i => normItemCode(i.code)));
    const todo = list.filter(x => !x.bad && !have.has(x.code));
    const skipped = list.filter(x => have.has(x.code)).map(x => x.code);
    const invalid = list.filter(x => x.bad).map(x => x.code);
    setSaving(true);
    setSaveMsg({ ok: true, text: '' });
    // ส่งทั้งชุดในคำขอเดียว — ได้ครบทุกตัวหรือไม่ได้เลย และถ้าพลาดเห็นสาเหตุบรรทัดเดียว
    let error = '';
    if (todo.length) {
      try {
        const r = await fetch('/api/plan-items', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'saveItems',
            items: todo.map((it, i) => ({ code: it.code, name: it.name, sortOrder: planItems.length + i + 1 })),
          }),
        });
        const res = await r.json();
        if (res.status !== 'success') error = res.message || 'บันทึกไม่สำเร็จ';
      } catch (err) { error = err.message; }
    }
    await loadPlanItems();
    setSaving(false);
    const parts = [error ? `เพิ่ม ${todo.length} รายการไม่สำเร็จ: ${error}` : `เพิ่มเข้าหมวดแพลน ${todo.length} รายการ`];
    if (skipped.length) parts.push(`มีอยู่แล้ว ${skipped.length} (${skipped.join(', ')})`);
    if (invalid.length) parts.push(`รหัสไม่ถูกต้อง ${invalid.length} (${invalid.join(', ')})`);
    setSaveMsg({ ok: !error, text: parts.join(' · ') });
    if (!error) setBulkText('');
  };

  // เช็คว่าอยู่ในหมวดแพลนไหม — สร้างใหม่ทุกครั้งที่ทะเบียนเปลี่ยน
  const isPlan = useMemo(() => makePlanMatcher(planItems), [planItems]);
  const activePlanCount = useMemo(
    () => planItems.filter(i => i.status !== STATUS_INACTIVE).length, [planItems]);

  const branches = useMemo(() => [...new Set(rows.map(r => r.branch).filter(Boolean))].sort(), [rows]);

  // ช่วงวันที่ที่ "มีข้อมูลจริง" + จำนวนแถวที่อ่านวันที่ไม่ออก — ไว้บอกสาเหตุตอนกรองแล้วไม่เหลืออะไรเลย
  const dataRange = useMemo(() => {
    let min = '', max = '', minRaw = '', maxRaw = '', unreadable = 0;
    rows.forEach(r => {
      const iso = toISO(r.orderDate);
      if (!iso) { unreadable++; return; }
      if (!min || iso < min) { min = iso; minRaw = r.orderDate; }
      if (!max || iso > max) { max = iso; maxRaw = r.orderDate; }
    });
    return { min, max, minRaw, maxRaw, unreadable, readable: rows.length - unreadable };
  }, [rows]);

  // คีย์ "สาขา-เลขที่" ของใบที่ยกเลิก + รายละเอียด (ผู้ยกเลิก/เวลา) ไว้แสดงในตาราง
  const cancelledInfo = useMemo(() => {
    const m = new Map();
    cancelled.list.forEach(c => { if (!m.has(c.key)) m.set(c.key, c); });
    return m;
  }, [cancelled.list]);
  const isCancelledRow = useMemo(
    () => r => cancelledInfo.size > 0 && cancelledInfo.has(cancelKey(r.branch, r.orderNo)),
    [cancelledInfo]);
  // ตัดใบที่ยกเลิกออก (เว้นแต่ผู้ใช้เปิด "นับใบที่ยกเลิกด้วย") — ใช้กับทุกจุดที่คำนวณยอด
  const countThis = useMemo(
    () => r => includeCancelled || !isCancelledRow(r),
    [includeCancelled, isCancelledRow]);

  // คัดตามหมวด + ช่วงวันที่สั่ง (ยังรวมใบที่ยกเลิก) — ฐานของทั้ง baseRows และรายการใบที่ยกเลิก
  // scopeAll ยังรวมวันที่แพลนแล้ว (ไว้ทำปุ่มเลือกวันที่) · scopeRows ตัดวันที่แพลนแล้วออก ใช้คำนวณทุกอย่างต่อจากนี้
  const scopeAll = useMemo(() => rows.filter(r => {
    if (onlyPlan && !isPlan(r.itemCode)) return false;
    if (!dateFrom && !dateTo) return true;
    const iso = toISO(r.orderDate);
    if (!iso) return false;
    if (dateFrom && iso < dateFrom) return false;
    if (dateTo && iso > dateTo) return false;
    return true;
  }), [rows, dateFrom, dateTo, onlyPlan, isPlan]);
  const doneMap = useMemo(() => new Map(planDone.list.map(d => [d.date, d])), [planDone.list]);

  // superseded = แถวของใบเก่าที่มีใบใหม่กว่าสั่งสินค้าเดียวกันแทนแล้ว — ดูใบที่คีย์นอกช่วงด้วย (extraRows)
  const superseded = useMemo(() => {
    if (!latestOnly) return new Map();
    const seen = new Set(rows.map(lineKey));
    return supersededLines([...rows, ...extraRows.filter(r => !seen.has(lineKey(r)))].filter(countThis), sortKey);
  }, [latestOnly, rows, extraRows, countThis]);
  // ทุกแถวที่โหลดอยู่ (ในช่วง + ใบวันส่งเดียวกันที่คีย์นอกช่วง) ตามหมวดที่ดู · allLive = ไม่รวมใบที่ยกเลิก
  const allLoaded = useMemo(() => {
    const seen = new Set(rows.map(lineKey));
    return [...rows, ...extraRows.filter(r => !seen.has(lineKey(r)))].filter(r => !onlyPlan || isPlan(r.itemCode));
  }, [rows, extraRows, onlyPlan, isPlan]);
  const allLive = useMemo(() => allLoaded.filter(countThis), [allLoaded, countThis]);
  // วันส่งที่แพลนแล้ว: ส่วนที่คีย์เพิ่มหลังแพลน หักยอดที่แพลนไว้ออก (ดู lib/planDone.mjs)
  const additions = useMemo(() => {
    if (!doneMap.size) return [];
    // ใบที่อยู่ในรอบแพลนแล้วสาขามายกเลิกทีหลัง ของสั่งไปแล้ว ต้องเอามาหักด้วย ไม่งั้นคีย์ใหม่แทนใบที่ยกเลิกจะนับเต็ม
    const planned = allLoaded.filter(r => {
      if (countThis(r)) return true;
      const at = cancelledInfo.get(cancelKey(r.branch, r.orderNo))?.cancelledAt || '';
      const doneAt = doneMap.get(deliverOf(r))?.at || '';
      return Boolean(doneAt) && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(at) && at.slice(0, 16) >= doneAt;
    });
    const inScope = new Set(scopeAll.map(lineKey));
    return planAdditions({
      rows: allLive.filter(r => !superseded.has(lineKey(r))), planned, done: doneMap, timeKey: sortKey, replace: latestOnly,
    }).map(x => ({ ...x, inScope: inScope.has(lineKey(x.row)) }));
  }, [doneMap, allLoaded, allLive, countThis, cancelledInfo, scopeAll, superseded, latestOnly]);
  // แถวที่ใช้คำนวณ: วันส่งที่แพลนแล้วเหลือแค่ส่วนที่เพิ่ม (qty/total ปรับแล้ว · plan = ยอดเดิมไว้แสดง)
  const scopeRows = useMemo(() => {
    if (showDone || !doneMap.size) return scopeAll;
    const extra = additions.filter(x => x.inScope && x.add > 0).map(({ row, add, planned, ordered }) => ({
      ...row, qty: add, total: row.qty ? row.total * (add / row.qty) : 0, plan: { planned, ordered },
    }));
    return [...scopeAll.filter(r => !doneMap.has(deliverOf(r))), ...extra];
  }, [scopeAll, doneMap, showDone, additions]);

  // ชุดที่ใช้คำนวณจริง — ใช้ต่อทั้งสรุป/รายละเอียด/Excel จะได้เป็นชุดเดียวกันหมด
  const baseRows = useMemo(
    () => scopeRows.filter(r => countThis(r) && !superseded.has(lineKey(r))), [scopeRows, countThis, superseded]);
  // ปุ่มเลือกวันที่ส่ง — ทุกวันที่มีใบในช่วง/หมวดที่ดูอยู่ (ไม่ตามตัวกรองสาขา เพราะเครื่องหมายมีผลทุกสาขา)
  const doneDates = useMemo(() => {
    const g = {};
    scopeAll.forEach(r => {
      const d = deliverOf(r);
      if (!isISODateStr(d) || !countThis(r)) return;
      const x = g[d] || (g[d] = { date: d, b: new Set(), i: new Set() });
      x.b.add(r.branch); x.i.add(r.itemCode);
    });
    return Object.values(g).map(x => ({ date: x.date, branches: x.b.size, items: x.i.size }))
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [scopeAll, countThis]);
  const saveDone = body => {
    setDoneSaving(true);
    planDoneCall(body)
      .catch(err => setPlanDone(d => ({ ...d, error: `บันทึกไม่สำเร็จ — ${err.message}` })))
      .finally(() => setDoneSaving(false));
  };
  const markDone = dates => {
    // ใบของวันนั้นที่คีย์นอกช่วงวันที่สั่งที่เลือก ไม่ได้อยู่ในยอดบนจอ/Excel แต่จะถือว่าแพลนแล้วด้วย — ถามก่อน
    const want = new Set(dates);
    const inScope = new Set(scopeAll.map(lineKey));
    const outside = new Set(allLive
      .filter(r => want.has(deliverOf(r)) && !inScope.has(lineKey(r)) && !superseded.has(lineKey(r)))
      .map(r => `${r.branch} #${r.orderNo}`));
    if (outside.size && !window.confirm(
      `มีใบของวันส่งนี้อีก ${outside.size} ใบที่คีย์นอกช่วงวันที่สั่งที่เลือก จึงไม่ได้อยู่ในยอดบนจอ:\n${[...outside].slice(0, 12).join(', ')}${outside.size > 12 ? ' …' : ''}\n\nทำเครื่องหมายว่าแพลนแล้วรวมใบเหล่านี้ด้วยไหม`)) return;
    const stamps = latestStamps(allLive, sortKey);
    saveDone({ action: 'mark', dates: dates.filter(d => stamps[d]).map(d => ({ date: d, asOf: stamps[d] })) });
  };
  // แถวที่ตัดออกเพราะซ้ำ (เฉพาะที่อยู่ในช่วง/หมวด/สาขาที่ดูอยู่) — ไว้บอกจำนวนบรรทัดที่ตัด
  const supersededRows = useMemo(
    () => scopeRows.filter(r => superseded.has(lineKey(r)) && (!branchFilter || r.branch === branchFilter)),
    [scopeRows, superseded, branchFilter]);

  // แถวของใบที่ยกเลิกในช่วง/หมวด/สาขาที่กำลังดู — แสดงเสมอแม้เปิดนับรวม จะได้รู้ว่าใบไหนยกเลิก
  const cancelledRows = useMemo(
    () => scopeRows.filter(r => isCancelledRow(r) && (!branchFilter || r.branch === branchFilter)),
    [scopeRows, isCancelledRow, branchFilter]);

  // ใบที่ยกเลิก จัดกลุ่มเป็นใบ — ตาราง "ใบเบิกที่สาขายกเลิก"
  const cancelledOrders = useMemo(() => {
    const g = {};
    cancelledRows.forEach(r => {
      const k = cancelKey(r.branch, r.orderNo);
      const o = g[k] || (g[k] = {
        key: k, branch: r.branch, orderNo: r.orderNo, orderDate: r.orderDate,
        deliverDate: r.deliverDate || r.receiveDate || '', items: {}, lines: 0, total: 0,
        info: cancelledInfo.get(k) || {},
      });
      o.lines++;
      o.total += r.total;
      const it = o.items[r.itemCode] || (o.items[r.itemCode] = { itemCode: r.itemCode, itemName: r.itemName, unit: r.unit, qty: 0 });
      it.qty += r.qty;
    });
    return Object.values(g)
      .map(o => ({ ...o, items: Object.values(o.items).sort((a, b) => b.qty - a.qty) }))
      .sort((a, b) => (b.deliverDate || '').localeCompare(a.deliverDate || '') || a.branch.localeCompare(b.branch));
  }, [cancelledRows, cancelledInfo]);

  // ยอดที่ตัดออกต่อรายการ + ต่อวันที่ส่ง — ไว้โชว์ "เดิม X · ยกเลิก −Y" และชิปขีดฆ่าในตาราง
  const cancelledByItem = useMemo(() => {
    const g = {};
    cancelledRows.forEach(r => {
      const x = g[r.itemCode] || (g[r.itemCode] = { qty: 0, byDeliver: {} });
      x.qty += r.qty;
      const dd = r.deliverDate || r.receiveDate || '—';
      x.byDeliver[dd] = (x.byDeliver[dd] || 0) + r.qty;
    });
    return g;
  }, [cancelledRows]);

  // สรุปยอดรวมต่อรายการ (itemCode) พร้อมวันที่บันทึกข้อมูลล่าสุดของแต่ละรายการ
  const summary = useMemo(() => {
    const g = {};
    baseRows.forEach(r => {
      if (branchFilter && r.branch !== branchFilter) return;
      const k = r.itemCode;
      if (!g[k]) g[k] = { itemCode: k, itemName: r.itemName, unit: r.unit, qty: 0, total: 0, branches: new Set(), lines: 0, lastRecorded: '', lastDeliver: '', pending: 0, byDeliver: {}, _key: '' };
      g[k].qty += r.qty;
      g[k].total += r.total;
      g[k].branches.add(r.branch);
      g[k].lines++;
      if (r.received === false) g[k].pending++;
      if (r.deliverDate && r.deliverDate > g[k].lastDeliver) g[k].lastDeliver = r.deliverDate;
      // ยอดแยกตามวันที่ส่งของ — ใบที่คีย์ในช่วงวันที่สั่งนี้ ต้องส่งวันไหนเท่าไหร่
      const dd = r.deliverDate || r.receiveDate || '—';
      const slot = g[k].byDeliver[dd] || (g[k].byDeliver[dd] = { qty: 0, pending: 0 });
      slot.qty += r.qty;
      if (r.plan) slot.added = true;
      if (r.received === false) slot.pending++;
      const key = sortKey(r);
      if (key > g[k]._key) { g[k]._key = key; g[k].lastRecorded = r.orderDate; }
    });
    return Object.values(g).map(x => ({ ...x, branchCount: x.branches.size, deliveries: deliverBreakdown(x.byDeliver) }))
      .sort((a, b) => b.qty - a.qty);
  }, [baseRows, branchFilter]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return summary;
    return summary.filter(x => x.itemCode.toLowerCase().includes(q) || x.itemName.toLowerCase().includes(q));
  }, [summary, search]);

  const grand = useMemo(() => ({
    qty: filtered.reduce((s, x) => s + x.qty, 0),
    total: filtered.reduce((s, x) => s + x.total, 0),
  }), [filtered]);

  // แถวดิบของรายการที่เลือก (ตามตัวกรองสาขา+ช่วงวันที่บันทึกด้วย) เรียงคีย์เวลาล่าสุดก่อน
  /*
   * แจ้งเตือนคีย์ซ้ำ: สาขาเดียวกัน + วันที่ส่งเดียวกัน แต่มีใบสั่งมากกว่า 1 ใบ
   * ปกติสาขาหนึ่งควรมีใบเดียวต่อวันที่ส่ง — เกิน 1 ใบ = กดส่งซ้ำ หรือคีย์เพิ่มทีหลัง ต้องให้คนดูว่าตั้งใจไหม
   * รายการที่อยู่ในหลายใบของวันเดียวกัน (dupItems) คือตัวที่มีโอกาสส่งเกินจริงมากที่สุด
   * นับทั้งใบในช่วงวันที่สั่งที่เลือก + ใบวันที่ส่งเดียวกันที่คีย์นอกช่วง (extraRows) — หมวดตามตัวกรอง แต่ไม่ตามคำค้น
   * เตือนเฉพาะกลุ่มที่มีใบในช่วงที่เลือกอย่างน้อย 1 ใบ จะได้ตรงกับสิ่งที่กำลังดูอยู่
   */
  const dupAll = useMemo(() => {
    const groups = {};
    const seen = new Set(rows.map(lineKey));
    const hide = r => !showDone && doneMap.has(deliverOf(r));   // วันที่แพลนแล้วดูที่แถบวันที่ส่งแทน
    const outside = extraRows.filter(r => !seen.has(lineKey(r)) && !hide(r) && (!onlyPlan || isPlan(r.itemCode)));
    const add = (r, inRange) => {
      if (branchFilter && r.branch !== branchFilter) return;
      const date = r.deliverDate || r.receiveDate;
      if (!date || !r.orderNo) return;
      const gk = `${r.branch}|${date}`;
      const g = groups[gk] || (groups[gk] = { branch: r.branch, date, orders: {}, items: {}, hasInRange: false });
      if (inRange) g.hasInRange = true;
      const o = g.orders[r.orderNo] || (g.orders[r.orderNo] = {
        orderNo: r.orderNo, orderDate: r.orderDate, recordTime: r.recordTime, _key: sortKey(r), lines: 0,
        outside: !inRange, cancelled: !countThis(r),   // cancelled = สาขายกเลิกแล้ว และไม่ได้เปิดนับรวม
      });
      o.lines++;
      const it = g.items[r.itemCode] || (g.items[r.itemCode] = { itemCode: r.itemCode, itemName: r.itemName, unit: r.unit, perOrder: {} });
      it.perOrder[r.orderNo] = (it.perOrder[r.orderNo] || 0) + r.qty;
      if (superseded.has(lineKey(r))) { (it.dropped || (it.dropped = new Set())).add(String(r.orderNo)); o.dropped = (o.dropped || 0) + 1; }
    };
    // ใส่ใบที่ยกเลิกด้วย (scopeRows) เพื่อรู้ว่าจุดไหน "เคยซ้ำ แต่สาขายกเลิกใบซ้ำไปแล้ว"
    scopeRows.forEach(r => { if (!hide(r)) add(r, true); });
    outside.forEach(r => add(r, false));
    const active = [], resolved = [];
    Object.values(groups).forEach(g => {
      if (!g.hasInRange) return;
      const orders = Object.values(g.orders).sort((a, b) => a._key.localeCompare(b._key));
      const live = orders.filter(o => !o.cancelled);
      if (orders.length < 2) return;
      const liveNos = new Set(live.map(o => o.orderNo));
      const a = {
        branch: g.branch, date: g.date, orders, liveCount: live.length,
        dupItems: Object.values(g.items)
          .map(it => ({ ...it, perOrder: Object.fromEntries(Object.entries(it.perOrder).filter(([no]) => liveNos.has(no))) }))
          .filter(it => Object.keys(it.perOrder).length > 1)
          .map(it => {
            // เรียงตามเวลาที่คีย์ · used = ใบที่นับจริง (ใบเก่าที่ถูกแทนไม่นับ)
            const parts = orders.filter(o => o.orderNo in it.perOrder)
              .map(o => ({ orderNo: o.orderNo, qty: it.perOrder[o.orderNo], used: !it.dropped?.has(String(o.orderNo)) }));
            return { ...it, parts, total: parts.reduce((x, y) => x + (y.used ? y.qty : 0), 0) };
          }),
        outsideCount: live.filter(o => o.outside).length,
      };
      (live.length > 1 ? active : resolved).push(a);
    });
    const byDate = (a, b) => a.date.localeCompare(b.date) || a.branch.localeCompare(b.branch);
    return { active: active.sort(byDate), resolved: resolved.sort(byDate) };
  }, [rows, scopeRows, extraRows, branchFilter, onlyPlan, isPlan, countThis, superseded, showDone, doneMap]);
  // จุดที่ยังซ้ำจริง (ไม่นับใบที่ยกเลิก) · จุดที่หายไปเพราะสาขายกเลิกใบซ้ำแล้ว
  const dupAlerts = dupAll.active;
  const dupResolved = dupAll.resolved;

  // รายการ+วันที่ส่ง ที่อยู่ในหลายใบ — ไว้ติดป้ายเตือนบนชิปวันที่ส่งในตารางหลัก
  const dupItemDates = useMemo(() => {
    const set = new Set();
    if (latestOnly) return set;   // ใช้ใบล่าสุดแล้ว ยอดไม่ได้เกิน ไม่ต้องเตือนในตาราง
    dupAlerts.forEach(a => a.dupItems.forEach(it => set.add(`${it.itemCode}|${a.date}`)));
    return set;
  }, [dupAlerts, latestOnly]);
  const [dupOpen, setDupOpen] = useState(false);
  const DUP_PREVIEW = 3;

  const detailRows = useMemo(() => {
    if (!selectedItem) return [];
    return baseRows
      .filter(r => r.itemCode === selectedItem && (!branchFilter || r.branch === branchFilter))
      .sort((a, b) => sortKey(b).localeCompare(sortKey(a)));
  }, [baseRows, selectedItem, branchFilter]);

  const branchBreakdown = useMemo(() => {
    const g = {};
    detailRows.forEach(r => {
      if (!g[r.branch]) g[r.branch] = { branch: r.branch, qty: 0, total: 0, lines: 0, pending: 0 };
      g[r.branch].qty += r.qty;
      g[r.branch].total += r.total;
      g[r.branch].lines++;
      if (r.received === false) g[r.branch].pending++;
    });
    return Object.values(g).sort((a, b) => b.qty - a.qty);
  }, [detailRows]);

  // จำนวน/มูลค่าต่อ (สาขา, วันที่รับ) — ใช้แสดงตอนกดวันที่ในตาราง "แยกตามสาขา"
  const branchDateQty = useMemo(() => {
    const m = {};
    detailRows.forEach(r => {
      if (!r.receiveDate) return;
      const k = `${r.branch}|${r.receiveDate}`;
      if (!m[k]) m[k] = { qty: 0, total: 0, lines: 0, pending: 0 };
      m[k].qty += r.qty;
      m[k].total += r.total;
      m[k].lines++;
      if (r.received === false) m[k].pending++;
    });
    return m;
  }, [detailRows]);

  // วันที่ส่งทั้งหมดของรายการนี้ เรียงจากวันแรกไปวันหลัง — ใช้เป็นคอลัมน์ของตารางปฏิทิน
  const deliverDates = useMemo(
    () => [...new Set(detailRows.map(r => r.deliverDate || r.receiveDate).filter(Boolean))].sort(),
    [detailRows]
  );

  // ยอดรวมของแต่ละวัน (ท้ายตารางปฏิทิน)
  const dateTotals = useMemo(() => {
    const t = {};
    detailRows.forEach(r => {
      const d = r.deliverDate || r.receiveDate;
      if (!d) return;
      if (!t[d]) t[d] = { qty: 0, pending: 0 };
      t[d].qty += r.qty;
      if (r.received === false) t[d].pending++;
    });
    return t;
  }, [detailRows]);

  const selectedInfo = filtered.find(x => x.itemCode === selectedItem) || summary.find(x => x.itemCode === selectedItem);

  // Export Excel: ชีตสรุปรายการ + ชีตรายละเอียดทุกแถว (ตามตัวกรองปัจจุบัน)
  const exportExcel = () => {
    if (!filtered.length) return;
    const wb = XLSX.utils.book_new();

    const sumAoa = [['รหัสสินค้า', 'ชื่อสินค้า', 'หน่วย', 'จำนวนรวม', 'มูลค่ารวม', 'จำนวนสาขาที่สั่ง', 'จำนวนครั้งสั่ง', 'สั่งล่าสุด', 'วันที่ส่ง (จำนวน)', 'ยังรอรับ (ใบ)']];
    filtered.forEach(x => sumAoa.push([x.itemCode, x.itemName, x.unit, x.qty, x.total, x.branchCount, x.lines, x.lastRecorded, deliverText(x.deliveries), x.pending || 0]));
    const ws1 = XLSX.utils.aoa_to_sheet(sumAoa);
    ws1['!cols'] = [{ wch: 12 }, { wch: 36 }, { wch: 8 }, { wch: 12 }, { wch: 14 }, { wch: 14 }, { wch: 12 }, { wch: 12 }, { wch: 40 }, { wch: 12 }];
    for (let c = 0; c < 10; c++) { const cell = ws1[XLSX.utils.encode_cell({ r: 0, c })]; if (cell) cell.s = HEAD_STYLE; }
    XLSX.utils.book_append_sheet(wb, ws1, 'สรุปรายการ');

    const detAoa = [['วันที่สั่ง', 'เวลา', 'วันที่ส่ง', 'สาขา', 'เลขที่ใบสั่ง', 'รหัสสินค้า', 'ชื่อสินค้า', 'จำนวน', 'หน่วย', 'ราคา/หน่วย', 'มูลค่ารวม', 'สถานะ', 'ผู้บันทึก']];
    // ให้ตรงกับที่เห็นบนจอ: ตามช่วงวันที่ + สาขา + คำค้นหา (เดิมชีตนี้ไม่ตามคำค้น เลยได้คนละชุดกับชีตสรุป)
    const codes = new Set(filtered.map(x => x.itemCode));
    const detailSrc = baseRows.filter(r =>
      codes.has(r.itemCode) && (!branchFilter || r.branch === branchFilter));
    const hasAdded = detailSrc.some(r => r.plan);
    if (hasAdded) detAoa[0].push('หมายเหตุ');
    [...detailSrc].sort((a, b) => sortKey(b).localeCompare(sortKey(a))).forEach(r =>
      detAoa.push([r.orderDate, r.recordTime, r.deliverDate || r.receiveDate, r.branch, r.orderNo, r.itemCode, r.itemName, r.qty, r.unit, r.unitPrice, r.total, statusText(r), r.recordedBy, ...(hasAdded ? [planNote(r)] : [])]));
    const ws2 = XLSX.utils.aoa_to_sheet(detAoa);
    ws2['!cols'] = [{ wch: 12 }, { wch: 9 }, { wch: 12 }, { wch: 8 }, { wch: 10 }, { wch: 12 }, { wch: 34 }, { wch: 9 }, { wch: 8 }, { wch: 10 }, { wch: 12 }, { wch: 10 }, { wch: 12 }, { wch: 40 }];
    for (let c = 0; c < detAoa[0].length; c++) { const cell = ws2[XLSX.utils.encode_cell({ r: 0, c })]; if (cell) cell.s = HEAD_STYLE; }
    XLSX.utils.book_append_sheet(wb, ws2, 'รายละเอียดทั้งหมด');

    // ยอดตามวันที่ส่ง: ของที่คีย์ในช่วงวันที่สั่งนี้ ต้องส่งวันไหน รายการไหน เท่าไหร่
    const delAoa = [['วันที่ส่ง', 'วัน', 'รหัสสินค้า', 'ชื่อสินค้า', 'หน่วย', 'จำนวน', 'ยังรอรับ (ใบ)', ...(hasAdded ? ['หมายเหตุ'] : [])]];
    filtered
      .flatMap(x => x.deliveries.map(d => ({ ...d, x })))
      .sort((a, b) => a.date.localeCompare(b.date) || b.qty - a.qty)
      .forEach(({ date, qty, pending, added, x }) => delAoa.push([
        date, date === '—' ? '' : dayParts(date).dow, x.itemCode, x.itemName, x.unit, qty, pending || 0,
        ...(hasAdded ? [added ? 'เฉพาะส่วนที่เพิ่มหลังแพลน' : ''] : []),
      ]));
    const ws3 = XLSX.utils.aoa_to_sheet(delAoa);
    ws3['!cols'] = [{ wch: 12 }, { wch: 5 }, { wch: 12 }, { wch: 36 }, { wch: 8 }, { wch: 10 }, { wch: 12 }, { wch: 28 }];
    for (let c = 0; c < delAoa[0].length; c++) { const cell = ws3[XLSX.utils.encode_cell({ r: 0, c })]; if (cell) cell.s = HEAD_STYLE; }
    XLSX.utils.book_append_sheet(wb, ws3, 'ตามวันที่ส่ง');

    // คีย์ซ้ำ — สาขาเดียวกัน วันที่ส่งเดียวกัน มีหลายใบ (มีเฉพาะตอนเจอ และตอนรวมทุกใบเท่านั้น
    // ใช้ใบล่าสุด = ไฟล์มีแต่ใบที่นับจริง ไม่ต้องมีชีทนี้)
    if (dupAlerts.length && !latestOnly) {
      const dAoa = [['วันที่ส่ง', 'วัน', 'สาขา', 'จำนวนใบ', 'เลขที่ใบสั่ง (วันเวลาคีย์)', 'รายการที่อยู่ในหลายใบ (ไฟล์นี้รวมทุกใบ)']];
      dupAlerts.forEach(a => dAoa.push([
        a.date, dayParts(a.date).dow, a.branch, a.orders.length,
        a.orders.map(o => `${o.orderNo} (${`${o.orderDate} ${o.recordTime || ''}`.trim()}${o.outside ? ' · นอกช่วง' : ''}${o.cancelled ? ' · ยกเลิกแล้ว' : ''})`).join(', '),
        a.dupItems.map(it => `${it.itemName || it.itemCode} ${it.parts.map(q => fmtNum(q.qty)).join('+')} = ${fmtNum(it.total)} ${it.unit || ''}`.trim()).join(' · ') || '— (คนละรายการ)',
      ]));
      const ws4 = XLSX.utils.aoa_to_sheet(dAoa);
      ws4['!cols'] = [{ wch: 12 }, { wch: 5 }, { wch: 8 }, { wch: 9 }, { wch: 48 }, { wch: 70 }];
      for (let c = 0; c < 6; c++) { const cell = ws4[XLSX.utils.encode_cell({ r: 0, c })]; if (cell) cell.s = HEAD_STYLE; }
      XLSX.utils.book_append_sheet(wb, ws4, 'คีย์ซ้ำ');
    }

    // ใบเบิกที่สาขายกเลิก — ให้รู้ว่ายอดในไฟล์นี้ตัดอะไรออกไป (หรือรวมอะไรไว้ ถ้าเปิดนับรวม)
    if (cancelledRows.length) {
      const cAoa = [[includeCancelled ? 'ใบที่ยกเลิก (ไฟล์นี้นับรวมไว้ด้วย)' : 'ใบที่ยกเลิก (ไม่นับในไฟล์นี้)'],
        ['สาขา', 'เลขที่ใบสั่ง', 'วันที่สั่ง', 'วันที่ส่ง', 'รหัสสินค้า', 'ชื่อสินค้า', 'จำนวน', 'หน่วย', 'มูลค่า', 'ผู้ยกเลิก', 'เวลาที่ยกเลิก']];
      cancelledOrders.forEach(o => o.items.forEach(it => {
        const total = cancelledRows
          .filter(r => r.orderNo === o.orderNo && r.branch === o.branch && r.itemCode === it.itemCode)
          .reduce((a, r) => a + r.total, 0);
        cAoa.push([o.branch, o.orderNo, o.orderDate, o.deliverDate, it.itemCode, it.itemName, it.qty, it.unit, total, o.info.recorder || '', o.info.cancelledAt || '']);
      }));
      const ws5 = XLSX.utils.aoa_to_sheet(cAoa);
      ws5['!cols'] = [{ wch: 8 }, { wch: 11 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 34 }, { wch: 9 }, { wch: 8 }, { wch: 11 }, { wch: 12 }, { wch: 19 }];
      const t = ws5[XLSX.utils.encode_cell({ r: 0, c: 0 })]; if (t) t.s = CELL_TITLE;
      for (let c = 0; c < 11; c++) { const cell = ws5[XLSX.utils.encode_cell({ r: 1, c })]; if (cell) cell.s = HEAD_STYLE; }
      XLSX.utils.book_append_sheet(wb, ws5, 'ใบที่ยกเลิก');
    }

    // ปฏิทินแยกชีทต่อไอเทม — ทำเฉพาะตอนกรองหมวดแพลนไว้
    // (ถ้าเปิด "ทุกหมวด" จะได้ชีทเป็นร้อย ไฟล์เปิดไม่ไหว)
    if (onlyPlan) {
      const used = new Set(['สรุปรายการ', 'รายละเอียดทั้งหมด', 'ตามวันที่ส่ง', 'คีย์ซ้ำ', 'ใบที่ยกเลิก']);
      filtered.forEach(item => {
        const src = detailSrc.filter(r => r.itemCode === item.itemCode);
        if (!src.length) return;

        const dates = [...new Set(src.map(r => r.deliverDate || r.receiveDate).filter(Boolean))].sort();
        const byBranch = {};
        src.forEach(r => {
          const b = byBranch[r.branch] || (byBranch[r.branch] = { branch: r.branch, qty: 0, cells: {} });
          b.qty += r.qty;
          const d = r.deliverDate || r.receiveDate;
          if (!d) return;
          const cell = b.cells[d] || (b.cells[d] = { qty: 0, pending: 0 });
          cell.qty += r.qty;
          if (r.received === false) cell.pending++;
        });
        const branchRows = Object.values(byBranch).sort((a, b) => b.qty - a.qty);

        // หัวเรื่อง 3 บรรทัด แล้วค่อยเป็นตารางปฏิทิน (แถว = สาขา, คอลัมน์ = วันที่ส่ง)
        const aoa = [
          [item.itemName ? `${item.itemName} (รหัส ${item.itemCode})` : `รหัส ${item.itemCode}`],
          [`วันที่สั่ง ${dateFrom} ถึง ${dateTo}${branchFilter ? ` · เฉพาะสาขา ${branchFilter}` : ''}`],
          [`หน่วย: ${item.unit || '—'} · ตัวเลขในตารางคือจำนวนที่ต้องส่ง · พื้นเหลือง = ยังไม่ได้รับ · พื้นเขียว = รับแล้ว${src.some(r => r.plan) ? ` · วันส่ง ${[...new Set(src.filter(r => r.plan).map(deliverOf))].sort().map(d => { const t = dayParts(d); return `${t.day}/${t.month}`; }).join(', ')} เฉพาะส่วนที่เพิ่มหลังแพลน` : ''}`],
          [],
          ['สาขา', ...dates.map(d => { const t = dayParts(d); return `${t.dow} ${t.day}/${t.month}`; }), 'รวม'],
        ];
        const headRow = aoa.length - 1;
        const styled = [];   // ช่องที่ต้องลงสีทีหลัง

        branchRows.forEach(b => {
          const row = [b.branch];
          dates.forEach(d => {
            const c = b.cells[d];
            row.push(c ? c.qty : '');
            if (c) styled.push({ r: aoa.length, c: row.length - 1, s: c.pending > 0 ? CELL_PENDING : CELL_DONE });
          });
          row.push(b.qty);
          styled.push({ r: aoa.length, c: row.length - 1, s: CELL_TOTAL });
          aoa.push(row);
        });

        // แถวรวมท้ายตาราง — รวมต่อวัน
        const totalRow = ['รวมทุกสาขา'];
        dates.forEach(d => totalRow.push(branchRows.reduce((sum, b) => sum + (b.cells[d]?.qty || 0), 0)));
        totalRow.push(branchRows.reduce((sum, b) => sum + b.qty, 0));
        totalRow.forEach((_, i) => styled.push({ r: aoa.length, c: i, s: CELL_TOTAL }));
        aoa.push(totalRow);

        const ws = XLSX.utils.aoa_to_sheet(aoa);
        ws['!cols'] = [{ wch: 12 }, ...dates.map(() => ({ wch: 10 })), { wch: 10 }];
        ws[XLSX.utils.encode_cell({ r: 0, c: 0 })].s = CELL_TITLE;
        for (let c = 0; c <= dates.length + 1; c++) {
          const cell = ws[XLSX.utils.encode_cell({ r: headRow, c })];
          if (!cell) continue;
          // เสาร์อาทิตย์ให้หัวคอลัมน์เข้มกว่าวันธรรมดา จะได้กวาดตาเจอ
          const d = dates[c - 1];
          cell.s = (c > 0 && c <= dates.length && dayParts(d).weekend) ? CELL_WEEKEND : HEAD_STYLE;
        }
        styled.forEach(({ r, c, s: style }) => {
          const cell = ws[XLSX.utils.encode_cell({ r, c })];
          if (cell) cell.s = style;
        });

        XLSX.utils.book_append_sheet(wb, ws, safeSheetName(`${item.itemCode} ${item.itemName || ''}`, used));
      });
    }

    XLSX.writeFile(wb, `plan_procurement_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

  // ตารางว่างเพราะอะไร — บอกให้ตรงเหตุ ไม่ใช่ "ไม่พบรายการ" เฉย ๆ จนไล่ปัญหาไม่ถูก
  const emptyMessage = () => {
    if (!rows.length) return (
      <span>
        ไม่มีใบสั่งของสาขาไหนเลยในช่วงวันที่สั่ง {dateFrom} ถึง {dateTo}
        <button onClick={() => { const d = defaultRange(); setDateFrom(shiftISO(d.to, -89)); setDateTo(d.to); }}
          className="ml-2 text-cyan-600 hover:text-cyan-700 font-semibold underline">ลองขยายเป็น 90 วัน</button>
      </span>
    );

    if (!dataRange.readable) return (
      <span className="text-rose-500">
        อ่านรูปแบบ “วันที่สั่ง” จากต้นทางไม่ออกทั้ง {dataRange.unreadable.toLocaleString()} แถว
        (ตัวอย่างค่าที่ได้มา: “{rows[0]?.orderDate || 'ว่าง'}”) — กรองตามวันที่จึงไม่เหลืออะไรเลย
      </span>
    );

    if (!scopeRows.length && scopeAll.length) return (
      <span>
        ทุกวันที่ส่งในช่วงนี้ทำเครื่องหมายว่าแพลนแล้ว
        <button onClick={() => setShowDone(true)}
          className="ml-2 text-cyan-600 hover:text-cyan-700 font-semibold underline">แสดงวันที่แพลนแล้ว</button>
      </span>
    );

    if (!baseRows.length && onlyPlan) return (
      <span>
        ไม่มีการสั่งของในหมวดแพลนช่วง {dateFrom} ถึง {dateTo} (ใบสั่งช่วงนี้มี {rows.length.toLocaleString()} แถว แต่เป็นหมวดอื่นทั้งหมด)
        <button onClick={() => setOnlyPlan(false)}
          className="ml-2 text-cyan-600 hover:text-cyan-700 font-semibold underline">ดูทุกหมวด</button>
      </span>
    );

    if (!baseRows.length) return (
      <span>
        ไม่มีการสั่งของในช่วง {dateFrom || '…'} ถึง {dateTo || '…'}
        {dataRange.min && <> · ใบสั่งที่ดึงมาอยู่ระหว่าง {dataRange.minRaw} ถึง {dataRange.maxRaw}</>}
        <button onClick={() => { const d = defaultRange(); setDateFrom(d.from); setDateTo(d.to); }}
          className="ml-2 text-cyan-600 hover:text-cyan-700 font-semibold underline">กลับไป {RANGE_DAYS} วันล่าสุด</button>
      </span>
    );

    if (!summary.length) return <span>สาขา {branchFilter} ไม่มีการสั่งของในช่วงที่เลือก</span>;

    return <span>ไม่พบสินค้าที่ตรงกับ “{search.trim()}”</span>;
  };

  /**
   * ชิปวันที่ส่งของรายการ + ยอดของใบที่ยกเลิกในวันเดียวกัน (cx)
   * ไม่นับใบที่ยกเลิก: วันที่มีแต่ใบที่ยกเลิกจะไม่อยู่ใน deliveries จึงเติมเป็นชิปขีดฆ่า (onlyCancelled)
   */
  const withCancelledDates = x => {
    const cxMap = cancelledByItem[x.itemCode]?.byDeliver || {};
    const list = x.deliveries.map(d => ({ ...d, cx: cxMap[d.date] || 0 }));
    if (!includeCancelled) {
      const have = new Set(list.map(d => d.date));
      Object.entries(cxMap).forEach(([date, qty]) => {
        if (!have.has(date)) list.push({ date, qty: 0, pending: 0, cx: qty, onlyCancelled: true });
      });
      list.sort((a, b) => a.date.localeCompare(b.date));
    }
    return list;
  };

  /** หนึ่งจุดคีย์ซ้ำ — resolved = เคยซ้ำ แต่สาขายกเลิกใบซ้ำไปแล้ว (แสดงจาง ๆ ให้รู้) */
  const renderDupRow = (a, resolved) => {
    const t = dayParts(a.date);
    return (
      <div key={`${resolved ? 'x' : 'd'}|${a.branch}|${a.date}`}
        className={`px-3 py-2.5 flex flex-wrap items-start gap-x-4 gap-y-1.5 ${resolved ? 'bg-slate-50/80 opacity-80' : ''}`}>
        <div className="flex items-center gap-2 min-w-[190px]">
          <span className={`px-2 py-0.5 rounded-md bg-white border text-xs font-bold ${resolved ? 'border-slate-300 text-slate-500' : 'border-rose-200 text-rose-700'}`}>{a.branch}</span>
          <span className="font-mono text-xs text-slate-700">ส่ง {t.dow} {t.day}/{t.month}/{a.date.slice(0, 4)}</span>
          <span className={`px-1.5 py-0.5 rounded-full text-white text-[11px] font-bold ${resolved ? 'bg-slate-400' : 'bg-rose-600'}`}>{a.liveCount} ใบ</span>
        </div>
        <div className="flex flex-wrap gap-1.5 flex-1 min-w-[240px]">
          {a.orders.map(o => (
            <span key={o.orderNo}
              title={o.cancelled ? 'สาขายกเลิกใบนี้แล้ว — ไม่นับ' : o.dropped ? (o.dropped === o.lines ? 'สินค้าทุกตัวในใบนี้มีใบใหม่กว่าสั่งแทนแล้ว — ไม่นับ' : `มีใบใหม่กว่าสั่งแทน ${o.dropped} จาก ${o.lines} รายการ — ที่เหลือยังนับ`) : undefined}
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[11px] font-mono whitespace-nowrap ${o.cancelled
                ? 'bg-violet-50 border-violet-200 text-violet-500'
                : `bg-white text-slate-600 ${o.outside ? 'border-violet-300 border-dashed' : 'border-slate-200'}`}`}>
              <span className={`font-bold ${o.cancelled ? 'line-through text-violet-600' : o.dropped === o.lines ? 'line-through text-slate-400' : 'text-slate-800'}`}>#{o.orderNo}</span>
              <span className={o.cancelled ? 'line-through' : 'text-slate-400'}>คีย์ {o.orderDate} {o.recordTime}</span>
              {o.cancelled && <span className="px-1 rounded bg-violet-600 text-white font-sans font-semibold">ยกเลิกแล้ว</span>}
              {!o.cancelled && o.outside && <span className="px-1 rounded bg-violet-100 text-violet-700 font-sans font-semibold" title="ใบนี้คีย์นอกช่วงวันที่สั่งที่เลือก แต่ส่งวันเดียวกัน">นอกช่วง</span>}
            </span>
          ))}
        </div>
        <div className="w-full pl-0.5 text-xs">
          {resolved ? (
            <span className="text-emerald-700">✔ สาขายกเลิกใบที่ซ้ำแล้ว — เหลือใบเดียว ไม่ซ้ำแล้ว</span>
          ) : a.dupItems.length ? (
            <span className="text-rose-700">
              <span className="font-semibold">รายการซ้ำ: </span>
              {a.dupItems.map((it, i) => (
                <span key={it.itemCode}>
                  {i > 0 && <span className="text-rose-300"> · </span>}
                  {it.itemName || it.itemCode}{' '}
                  <span className="font-mono">
                    {it.parts.map((q, k) => (
                      <span key={q.orderNo}>
                        {k > 0 && (latestOnly ? ' → ' : ' + ')}
                        <span title={`ใบ #${q.orderNo}`} className={q.used ? 'font-bold' : 'line-through text-slate-400'}>{fmtNum(q.qty)}</span>
                      </span>
                    ))}
                    {' '}<span className={`font-bold ${latestOnly ? 'text-emerald-700' : ''}`}>{latestOnly ? 'ใช้' : '='} {fmtNum(it.total)}</span>
                  </span> {it.unit}
                </span>
              ))}
            </span>
          ) : (
            <span className="text-slate-500">คนละรายการกัน (ไม่มีสินค้าซ้ำระหว่างใบ) — น่าจะเป็นการสั่งเพิ่ม</span>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="w-full space-y-5">
      <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
        <div className="p-6 border-b border-slate-100 bg-gradient-to-r from-slate-50 to-white flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-cyan-100 text-cyan-700 rounded-xl"><ClipboardList className="w-6 h-6" /></div>
            <div>
              <h2 className="text-xl font-bold text-slate-800">แพลนสินค้า</h2>
              <p className="text-sm text-slate-500 mt-0.5">
                {filtered.length.toLocaleString()} รายการ · จำนวนรวม {fmtNum(grand.qty)} · มูลค่ารวม ฿{fmtMoney(grand.total)}
                {onlyPlan && <span className="ml-1.5 text-cyan-600 font-semibold">· เฉพาะหมวดแพลน</span>}
                {(dateFrom || dateTo) && (
                  <span className="ml-1.5 text-cyan-600 font-semibold">· วันที่สั่ง {dateFrom || '…'} ถึง {dateTo || '…'}</span>
                )}
                {source && !loading && (
                  <span className={`ml-1.5 px-1.5 py-0.5 rounded text-[11px] font-semibold ${source === 'pos'
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-amber-50 text-amber-700'}`}>
                    {source === 'pos' ? 'ข้อมูลสดจาก POS' : 'ข้อมูลจากสำเนา'}
                  </span>
                )}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={load} disabled={loading} title="โหลดข้อมูลใหม่"
              className="inline-flex items-center gap-2 border border-slate-200 hover:bg-slate-50 disabled:opacity-40 text-slate-600 font-semibold text-xs px-3 py-2 rounded-xl transition-all">
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> โหลดใหม่
            </button>
            <button onClick={exportExcel} disabled={loading || !filtered.length || planDone.state === 'loading' || (latestOnly && dupCheck.state === 'loading')}
              title={latestOnly && dupCheck.state === 'loading' ? 'กำลังตรวจใบซ้ำที่คีย์นอกช่วงวันที่ รอสักครู่' : undefined}
              className="inline-flex items-center gap-2 bg-cyan-600 hover:bg-cyan-700 disabled:bg-slate-200 disabled:text-slate-400 text-white font-semibold text-xs px-4 py-2 rounded-xl transition-all">
              <Download size={14} /> Export Excel
            </button>
          </div>
        </div>

        <div className="p-4 flex flex-wrap gap-3 border-b border-slate-100">
          <div className="relative flex-1 min-w-[220px]">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="ค้นหารหัส / ชื่อสินค้า…"
              className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-cyan-500" />
          </div>
          <select value={onlyPlan ? 'plan' : 'all'} onChange={e => setOnlyPlan(e.target.value === 'plan')}
            className="border border-slate-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-cyan-500">
            <option value="plan">หมวดแพลน ({activePlanCount} รายการ)</option>
            <option value="all">ทุกหมวด</option>
          </select>
          <button onClick={() => { setManageOpen(true); setSaveMsg({ ok: true, text: '' }); }}
            title="เพิ่ม/ลบรหัสสินค้าในหมวดแพลน"
            className="inline-flex items-center gap-1.5 border border-slate-200 hover:bg-slate-50 text-slate-600 text-xs font-semibold px-3 py-2 rounded-xl transition-colors">
            <Settings size={14} /> จัดการรายการ
          </button>
          <select value={branchFilter} onChange={e => setBranchFilter(e.target.value)}
            className="border border-slate-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-cyan-500">
            <option value="">ทุกสาขา ({branches.length})</option>
            {branches.map(b => <option key={b} value={b}>{b}</option>)}
          </select>
          <div className="flex items-center gap-2 bg-cyan-50/60 border border-cyan-100 rounded-xl px-3 py-1.5">
            <Calendar size={14} className="text-cyan-600 flex-shrink-0" />
            <span className="text-xs font-semibold text-cyan-700 whitespace-nowrap">วันที่สั่ง:</span>
            <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)}
              className="border border-slate-200 rounded-lg px-2 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-cyan-500" />
            <span className="text-slate-400 text-xs">-</span>
            <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)}
              className="border border-slate-200 rounded-lg px-2 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-cyan-500" />
            <button onClick={() => { const d = defaultRange(); setDateFrom(d.from); setDateTo(d.to); }}
              className="text-slate-400 hover:text-cyan-600 text-xs font-semibold whitespace-nowrap">{RANGE_DAYS} วันล่าสุด</button>
          </div>
        </div>

        {error && (
          <div className="m-4 p-3 bg-rose-50 border border-rose-100 rounded-xl text-sm text-rose-700 flex items-center gap-2">
            <AlertCircle size={16} /><span className="flex-1">{error}</span>
            <button onClick={load} className="font-semibold underline whitespace-nowrap">ลองใหม่</button>
          </div>
        )}

        {warning && !error && (
          <div className="m-4 p-3 bg-amber-50 border border-amber-100 rounded-xl text-sm text-amber-800 flex items-start gap-2">
            <AlertCircle size={16} className="flex-shrink-0 mt-0.5" /><span>{warning}</span>
          </div>
        )}

        {!loading && !error && (
          <PlanDoneBar dates={doneDates} done={doneMap} today={todayISO()}
            dayLabel={d => { const t = dayParts(d); return `${t.dow} ${t.day}/${t.month}`; }}
            busy={planDone.state === 'loading' || dupCheck.state === 'loading'} saving={doneSaving}
            error={planDone.error} onRetry={loadPlanDone} late={showDone ? [] : additions} checkNote={dupCheck.state === 'error' ? dupCheck.message : ''}
            onMark={markDone} onUnmark={dates => saveDone({ action: 'unmark', dates })}
            showDone={showDone} setShowDone={setShowDone} />
        )}

        {/* ใบเบิกที่สาขายกเลิก — ตัดออกจากยอดแล้ว แต่ยังให้เห็นว่าตัดอะไรไป */}
        {!loading && !error && cancelled.state === 'error' && (
          <div className="mx-4 mt-4 p-3 bg-amber-50 border border-amber-100 rounded-xl text-xs text-amber-800 flex items-center gap-2">
            <AlertCircle size={15} className="flex-shrink-0" />
            <span className="flex-1">อ่านรายการใบเบิกที่สาขายกเลิกไม่ได้ ({cancelled.message}) — ยอดตอนนี้<b>ยังรวมใบที่ยกเลิกอยู่</b></span>
            <button onClick={loadCancelled} className="font-semibold underline whitespace-nowrap">ลองใหม่</button>
          </div>
        )}
        {!loading && !error && cancelled.state === 'done' && cancelled.message && (
          <div className="mx-4 mt-4 p-3 bg-amber-50 border border-amber-100 rounded-xl text-xs text-amber-800 flex items-center gap-2">
            <AlertCircle size={15} className="flex-shrink-0" />
            <span className="flex-1">{cancelled.message}</span>
            <button onClick={loadCancelled} className="font-semibold underline whitespace-nowrap">ลองใหม่</button>
          </div>
        )}
        {!loading && !error && cancelledOrders.length > 0 && (
          <div className="mx-4 mt-4 rounded-xl border border-violet-200 bg-violet-50/70 text-sm">
            <div className="flex flex-wrap items-center gap-3 p-3">
              <div className="p-1.5 rounded-lg bg-violet-600 text-white flex-shrink-0"><Ban size={16} /></div>
              <div className="flex-1 min-w-[260px]">
                <div className="font-bold text-violet-800">
                  {includeCancelled
                    ? <>กำลังนับรวมใบเบิกที่สาขายกเลิก {cancelledOrders.length} ใบ</>
                    : <>ไม่นับใบเบิกที่สาขายกเลิก {cancelledOrders.length} ใบ</>}
                </div>
                <div className="text-xs text-violet-700/90 mt-0.5">
                  {includeCancelled ? 'ยอดในตารางรวมใบที่ยกเลิกไว้ด้วย' : 'ตัดออกจากยอดแล้ว'}{' '}
                  {fmtNum(cancelledRows.length)} บรรทัด · {fmtNum(Object.keys(cancelledByItem).length)} รายการ{onlyPlan ? 'ในหมวดแพลน' : ''}
                  {' '}· สาขากดยกเลิกจากหน้าใบเบิกค้าง (ใบสั่งใน POS ยังอยู่)
                </div>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-violet-800 cursor-pointer select-none">
                <input type="checkbox" checked={includeCancelled} onChange={e => setIncludeCancelled(e.target.checked)}
                  className="w-4 h-4 accent-violet-600" />
                นับใบที่ยกเลิกด้วย
              </label>
              <button onClick={() => setCxOpen(o => !o)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-violet-700 hover:text-violet-900 border border-violet-200 bg-white rounded-lg px-2.5 py-1.5">
                {cxOpen ? <><ChevronUp size={14} /> ซ่อนรายการ</> : <><ChevronDown size={14} /> ดูใบที่ยกเลิก</>}
              </button>
            </div>
            {cxOpen && (
              <div className="border-t border-violet-100 overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-violet-100/60 text-violet-800">
                    <tr className="font-semibold">
                      <th className="px-3 py-2 text-left">สาขา</th>
                      <th className="px-3 py-2 text-left">เลขที่ใบ</th>
                      <th className="px-3 py-2 text-left">วันที่สั่ง</th>
                      <th className="px-3 py-2 text-left">วันที่ส่ง</th>
                      <th className="px-3 py-2 text-left">สินค้า{onlyPlan ? 'หมวดแพลน' : ''}ในใบ</th>
                      <th className="px-3 py-2 text-left">ผู้ยกเลิก</th>
                      <th className="px-3 py-2 text-left">เวลาที่ยกเลิก</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-violet-100 bg-white/60">
                    {cancelledOrders.map(o => {
                      const t = o.deliverDate ? dayParts(o.deliverDate) : null;
                      return (
                        <tr key={o.key}>
                          <td className="px-3 py-2 font-bold text-slate-800">{o.branch}</td>
                          <td className="px-3 py-2 font-mono text-violet-700">#{o.orderNo}</td>
                          <td className="px-3 py-2 font-mono text-slate-600 whitespace-nowrap">{o.orderDate}</td>
                          <td className="px-3 py-2 font-mono text-slate-600 whitespace-nowrap">{t ? `${t.dow} ${t.day}/${t.month}/${o.deliverDate.slice(0, 4)}` : '—'}</td>
                          <td className="px-3 py-2 text-slate-700">
                            {o.items.map((it, i) => (
                              <span key={it.itemCode}>
                                {i > 0 && <span className="text-slate-300"> · </span>}
                                {it.itemName || it.itemCode} <span className="font-mono font-bold">{fmtNum(it.qty)}</span> {it.unit}
                              </span>
                            ))}
                          </td>
                          <td className="px-3 py-2 text-slate-600">{o.info.recorder || '—'}</td>
                          <td className="px-3 py-2 font-mono text-slate-600 whitespace-nowrap">{o.info.cancelledAt || '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* แจ้งเตือนคีย์ซ้ำ: สาขาเดียวกัน วันที่ส่งเดียวกัน มีใบสั่งมากกว่า 1 ใบ (ไม่นับใบที่ยกเลิก) */}
        {!loading && !error && latestOnly && dupAlerts.length > 0 && (
          <div className="m-4 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-600">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
              <Info size={14} className="flex-shrink-0 text-slate-400" />
              <span className="flex-1 min-w-[220px]">
                {supersededRows.length > 0
                  ? <>สินค้าที่สั่งซ้ำใช้ยอด<b>ใบล่าสุด</b>แล้ว (ไม่นับใบเก่า {fmtNum(supersededRows.length)} บรรทัด)</>
                  : <>สินค้าที่สั่งซ้ำใช้ยอด<b>ใบล่าสุด</b></>}
                {dupCheck.state === 'loading' && <span className="ml-1.5 inline-flex items-center gap-1 text-slate-400"><Loader2 size={11} className="animate-spin" /> กำลังตรวจใบที่คีย์นอกช่วง…</span>}
                {dupCheck.state === 'error' && <span className="ml-1.5 text-amber-700">· ตรวจใบที่คีย์นอกช่วงไม่ได้ ({dupCheck.message}) — เทียบเฉพาะใบในช่วง</span>}
              </span>
              <button onClick={() => setDupOpen(o => !o)} className="font-semibold text-slate-500 hover:text-slate-800 inline-flex items-center gap-1">
                {dupOpen ? <><ChevronUp size={13} /> ซ่อนใบซ้ำ</> : <><ChevronDown size={13} /> ดูใบซ้ำ</>}
              </button>
              <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer select-none whitespace-nowrap"
                title="ปิด = รวมจำนวนทุกใบ (ใช้ตอนที่สาขาตั้งใจสั่งเพิ่มจริง)">
                <input type="checkbox" checked onChange={() => { setLatestOnly(false); setDupOpen(false); }} className="w-3.5 h-3.5 accent-cyan-600" />
                ซ้ำกันใช้ใบล่าสุด
              </label>
            </div>
            {dupOpen && <div className="border-t border-slate-200 divide-y divide-slate-100 bg-white rounded-b-xl">{dupAlerts.map(a => renderDupRow(a, false))}</div>}
          </div>
        )}
        {!loading && !error && !latestOnly && (dupAlerts.length > 0 || dupResolved.length > 0) && (
          <div className="m-4 rounded-xl border border-rose-200 bg-rose-50/70 text-sm">
            <div className="flex items-start gap-2 p-3">
              <AlertTriangle size={18} className="flex-shrink-0 mt-0.5 text-rose-600" />
              <div className="flex-1">
                <div className="font-bold text-rose-700">
                  {dupAlerts.length > 0
                    ? <>พบการคีย์ใบสั่งมากกว่า 1 รอบ ในวันที่ส่งเดียวกัน — {dupAlerts.length} จุด</>
                    : <>ไม่มีการคีย์ซ้ำที่ค้างอยู่แล้ว</>}
                  {dupResolved.length > 0 && (
                    <span className="ml-1.5 font-normal text-violet-700">(ไม่นับ {dupResolved.length} จุดที่สาขายกเลิกใบซ้ำไปแล้ว)</span>
                  )}
                </div>
                <div className="text-xs font-semibold text-slate-700 mt-0.5">
                  ยอดในตารางตอนนี้<b>รวมทุกใบ</b> รวมใบที่ซ้ำด้วย
                </div>
                <div className="text-xs text-rose-600/80 mt-0.5">
                  ปกติแต่ละสาขาควรมีใบเดียวต่อวันที่ส่ง ตรวจว่าตั้งใจสั่งเพิ่มหรือกดส่งซ้ำ (นับรวมใบวันที่ส่งเดียวกันที่คีย์นอกช่วงวันที่สั่งด้วย)
                  {dupCheck.state === 'loading' && <span className="ml-1 inline-flex items-center gap-1 text-slate-500"><Loader2 size={11} className="animate-spin" /> กำลังตรวจใบที่คีย์นอกช่วง…</span>}
                  {dupCheck.state === 'error' && <span className="ml-1 text-amber-700">· ตรวจใบที่คีย์นอกช่วงไม่ได้ ({dupCheck.message}) — นับเฉพาะใบในช่วง</span>}
                </div>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-rose-800 cursor-pointer select-none whitespace-nowrap bg-white border border-rose-200 rounded-lg px-2.5 py-1.5"
                title="เปิด = สินค้าที่ซ้ำนับเฉพาะใบที่คีย์ล่าสุด">
                <input type="checkbox" checked={false} onChange={() => { setLatestOnly(true); setDupOpen(false); }} className="w-4 h-4 accent-rose-600" />
                ซ้ำกันใช้ใบล่าสุด
              </label>
            </div>
            <div className="border-t border-rose-100 divide-y divide-rose-100">
              {(dupOpen ? dupAlerts : dupAlerts.slice(0, DUP_PREVIEW)).map(a => renderDupRow(a, false))}
              {(dupOpen || dupAlerts.length === 0) && dupResolved.map(a => renderDupRow(a, true))}
            </div>
            {(dupAlerts.length > DUP_PREVIEW || (dupResolved.length > 0 && dupAlerts.length > 0)) && (
              <button onClick={() => setDupOpen(o => !o)}
                className="w-full border-t border-rose-100 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100/60 rounded-b-xl inline-flex items-center justify-center gap-1">
                {dupOpen ? <><ChevronUp size={14} /> ย่อ</> : <><ChevronDown size={14} /> ดูทั้งหมด {dupAlerts.length} จุด{dupResolved.length ? ` (+ ${dupResolved.length} จุดที่ยกเลิกแล้ว)` : ''}</>}
              </button>
            )}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-slate-500 sticky top-0">
              <tr className="text-xs font-bold uppercase tracking-wide">
                <th className="px-4 py-3 text-left">รหัสสินค้า</th>
                <th className="px-4 py-3 text-left">ชื่อสินค้า</th>
                <th className="px-3 py-3 text-center">หน่วย</th>
                <th className="px-4 py-3 text-right">จำนวนรวม</th>
                <th className="px-4 py-3 text-right">มูลค่ารวม</th>
                <th className="px-3 py-3 text-center">สาขาที่สั่ง</th>
                <th className="px-3 py-3 text-center">จำนวนครั้ง</th>
                <th className="px-4 py-3 text-left">สั่งล่าสุด</th>
                <th className="px-4 py-3 text-left">วันที่ส่ง (จำนวน)</th>
                <th className="px-3 py-3 text-center">รอรับ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan={10} className="px-4 py-10 text-center text-slate-400">
                  <Loader2 className="w-5 h-5 animate-spin inline mr-2" />กำลังดึงใบสั่งของ…
                </td></tr>
              ) : filtered.length === 0 ? (
                <tr><td colSpan={10} className="px-4 py-10 text-center text-slate-400 text-sm">{emptyMessage()}</td></tr>
              ) : filtered.map(x => (
                <tr key={x.itemCode} onClick={() => setSelectedItem(x.itemCode)}
                  className="cursor-pointer hover:bg-cyan-50/50 transition-colors">
                  <td className="px-4 py-2.5 font-mono text-xs text-slate-500 whitespace-nowrap">{x.itemCode}</td>
                  <td className="px-4 py-2.5 text-slate-800 font-medium">{x.itemName}</td>
                  <td className="px-3 py-2.5 text-center text-slate-500 whitespace-nowrap">{x.unit || '—'}</td>
                  <td className="px-4 py-2.5 text-right font-mono font-bold text-slate-800">
                    {fmtNum(x.qty)}
                    {cancelledByItem[x.itemCode] && (
                      <span className="block text-[10px] font-normal text-violet-600 whitespace-nowrap font-sans">
                        {includeCancelled
                          ? `รวมใบยกเลิก ${fmtNum(cancelledByItem[x.itemCode].qty)}`
                          : `เดิม ${fmtNum(x.qty + cancelledByItem[x.itemCode].qty)} · ยกเลิก −${fmtNum(cancelledByItem[x.itemCode].qty)}`}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-cyan-700">{fmtMoney(x.total)}</td>
                  <td className="px-3 py-2.5 text-center">
                    <span className="inline-block px-2 py-0.5 bg-cyan-50 text-cyan-700 rounded-full text-xs font-semibold">{x.branchCount}</span>
                  </td>
                  <td className="px-3 py-2.5 text-center text-slate-500">{x.lines}</td>
                  <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap font-mono text-xs">{x.lastRecorded || '—'}</td>
                  <td className="px-4 py-2.5">
                    {x.deliveries.length ? (
                      <div className="flex flex-wrap gap-1">
                        {withCancelledDates(x).map(d => {
                          const t = d.date === '—' ? null : dayParts(d.date);
                          const dup = dupItemDates.has(`${x.itemCode}|${d.date}`);
                          // วันนี้มีใบที่สาขายกเลิก: ไม่นับ = ขีดฆ่ายอดเดิมไว้ข้าง ๆ · ทั้งวันยกเลิกหมด = ขีดฆ่าทั้งชิป
                          if (d.onlyCancelled) return (
                            <span key={d.date} title={`สาขายกเลิกทั้งหมดของวันนี้ (${fmtNum(d.cx)}) — ไม่นับ`}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[11px] font-mono whitespace-nowrap border bg-violet-50 border-violet-200 text-violet-400 line-through">
                              <span>{t ? `${t.dow} ${t.day}/${t.month}` : 'ไม่ระบุ'}</span>
                              <span className="font-bold">{fmtNum(d.cx)}</span>
                            </span>
                          );
                          return (
                            <span key={d.date}
                              title={(d.added ? 'เฉพาะส่วนที่เพิ่มหลังแพลนวันนี้ไปแล้ว · ' : '') + (dup ? 'คีย์ซ้ำ: มีมากกว่า 1 ใบในวันที่ส่งนี้ · ' : '') + (d.pending ? `ยังรอรับ ${d.pending} ใบ` : 'รับครบแล้ว')
                                + (d.cx ? (includeCancelled ? ` · รวมใบที่ยกเลิก ${fmtNum(d.cx)}` : ` · ตัดใบที่ยกเลิกออก ${fmtNum(d.cx)} (เดิม ${fmtNum(d.qty + d.cx)})`) : '')}
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[11px] font-mono whitespace-nowrap border ${dup
                                ? 'bg-rose-50 border-rose-300 text-rose-700 ring-1 ring-rose-200'
                                : d.added
                                ? 'bg-cyan-50 border-cyan-300 text-cyan-800'
                                : d.cx
                                ? 'bg-violet-50 border-violet-300 text-violet-800'
                                : d.pending
                                ? 'bg-amber-50 border-amber-100 text-amber-800'
                                : 'bg-emerald-50 border-emerald-100 text-emerald-800'}`}>
                              {dup && <AlertTriangle size={11} className="text-rose-600" />}
                              <span>{t ? `${t.dow} ${t.day}/${t.month}` : 'ไม่ระบุ'}</span>
                              <span className="font-bold">{d.added ? '+' : ''}{fmtNum(d.qty)}</span>
                              {d.added && <span className="font-sans font-semibold">เพิ่ม</span>}
                              {d.cx > 0 && !includeCancelled && <span className="line-through text-violet-500">{fmtNum(d.qty + d.cx)}</span>}
                            </span>
                          );
                        })}
                      </div>
                    ) : <span className="text-slate-300 text-xs">—</span>}
                  </td>
                  <td className="px-3 py-2.5 text-center">
                    {x.pending > 0
                      ? <span className="inline-block px-2 py-0.5 bg-amber-50 text-amber-700 rounded-full text-xs font-semibold">{x.pending}</span>
                      : <span className="text-slate-300 text-xs">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!loading && (
          <div className="px-4 py-3 border-t border-slate-100 text-xs text-slate-400 flex items-center gap-2">
            <Info size={13} />
            กดแถวเพื่อดูว่าสาขาไหนสั่งวันไหน ส่งวันไหน และรับของแล้วหรือยัง
          </div>
        )}
      </div>

      {/* ───── Modal รายละเอียดรายการ ───── */}
      {selectedItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm" onClick={() => setSelectedItem(null)}>
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-[96vw] 2xl:max-w-[1600px] max-h-[90vh] flex flex-col" onClick={e => e.stopPropagation()}>
            <div className="p-5 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-slate-800">{selectedInfo?.itemName || selectedItem}</h3>
                <p className="text-xs text-slate-400 mt-0.5 font-mono">รหัส {selectedItem} · จำนวนรวม {fmtNum(selectedInfo?.qty)} {selectedInfo?.unit} · มูลค่ารวม ฿{fmtMoney(selectedInfo?.total)}</p>
              </div>
              <button onClick={() => setSelectedItem(null)} className="text-slate-400 hover:text-slate-700"><X size={20} /></button>
            </div>

            <div className="overflow-auto p-5 space-y-5">
              {/* แยกตามสาขา: สั่งเท่าไหร่ + รับของวันไหนบ้าง */}
              <div>
                <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wide mb-2 flex items-center gap-1.5">
                  <Building2 size={13} /> แยกตามสาขา
                </h4>
                <div className="overflow-x-auto border border-slate-100 rounded-xl">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 text-slate-500">
                      <tr className="text-xs font-bold">
                        <th className="px-3 py-2 text-left">สาขา</th>
                        <th className="px-3 py-2 text-right">จำนวนรวม</th>
                        <th className="px-3 py-2 text-right">มูลค่ารวม</th>
                        <th className="px-3 py-2 text-center">จำนวนครั้งสั่ง</th>
                        <th className="px-3 py-2 text-center">รอรับ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {branchBreakdown.map(b => (
                        <tr key={b.branch} className="hover:bg-slate-50/60">
                          <td className="px-3 py-2 font-semibold text-slate-800">{b.branch}</td>
                          <td className="px-3 py-2 text-right font-mono">{fmtNum(b.qty)}</td>
                          <td className="px-3 py-2 text-right font-mono text-cyan-700">{fmtMoney(b.total)}</td>
                          <td className="px-3 py-2 text-center text-slate-500">{b.lines}</td>
                          <td className="px-3 py-2 text-center">
                            {b.pending > 0
                              ? <span className="inline-block px-2 py-0.5 bg-amber-50 text-amber-700 rounded-full text-xs font-semibold">{b.pending}</span>
                              : <span className="text-slate-300 text-xs">—</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* ปฏิทินการส่ง: สาขา (แถว) x วันที่ส่ง (คอลัมน์) — อ่านทีเดียวว่าวันไหนต้องส่งสาขาไหนเท่าไหร่ */}
              {deliverDates.length > 0 && (
                <div>
                  <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wide mb-2 flex items-center gap-1.5">
                    <Calendar size={13} /> ปฏิทินการส่ง
                    <span className="ml-1 font-normal normal-case text-slate-400">
                      ตัวเลข = จำนวนที่ต้องส่ง · เหลือง = ยังไม่ได้รับ · เขียว = รับแล้ว
                    </span>
                  </h4>
                  <div className="overflow-x-auto border border-slate-100 rounded-xl">
                    <table className="text-sm border-collapse">
                      <thead className="bg-slate-50 text-slate-500">
                        <tr className="text-xs font-bold">
                          <th className="px-3 py-2 text-left sticky left-0 bg-slate-50 z-10 border-r border-slate-100">สาขา</th>
                          {deliverDates.map(d => {
                            const t = dayParts(d);
                            return (
                              <th key={d} className={`px-2 py-1.5 text-center whitespace-nowrap font-normal ${t.weekend ? 'bg-slate-100' : ''}`}>
                                <div className="text-[10px] text-slate-400">{t.dow}</div>
                                <div className="font-bold text-slate-600">{t.day}/{t.month}</div>
                              </th>
                            );
                          })}
                          <th className="px-3 py-2 text-right border-l border-slate-100">รวม</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {branchBreakdown.map(b => (
                          <tr key={b.branch} className="hover:bg-slate-50/60">
                            <td className="px-3 py-1.5 font-semibold text-slate-800 sticky left-0 bg-white z-10 border-r border-slate-100">{b.branch}</td>
                            {deliverDates.map(d => {
                              const info = branchDateQty[`${b.branch}|${d}`];
                              const weekend = dayParts(d).weekend;
                              if (!info) return <td key={d} className={`px-2 py-1.5 text-center text-slate-200 ${weekend ? 'bg-slate-50/70' : ''}`}>·</td>;
                              const waiting = info.pending > 0;
                              return (
                                <td key={d} className={`px-2 py-1.5 text-center ${weekend ? 'bg-slate-50/70' : ''}`}
                                  title={`${b.branch} · ส่ง ${d} · ${fmtNum(info.qty)} ${selectedInfo?.unit || ''}` + (waiting ? ` · ยังไม่ได้รับ ${info.pending} ใบ` : ' · รับแล้ว')}>
                                  <span className={`inline-block min-w-[2.2rem] px-1.5 py-0.5 rounded font-mono font-bold text-xs ${waiting
                                    ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                    : 'bg-emerald-50 text-emerald-700 border border-emerald-100'}`}>
                                    {fmtNum(info.qty)}
                                  </span>
                                </td>
                              );
                            })}
                            <td className="px-3 py-1.5 text-right font-mono font-bold text-slate-700 border-l border-slate-100">{fmtNum(b.qty)}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className="bg-slate-50 text-slate-600">
                        <tr className="text-xs font-bold">
                          <td className="px-3 py-2 sticky left-0 bg-slate-50 z-10 border-r border-slate-100">รวมทุกสาขา</td>
                          {deliverDates.map(d => (
                            <td key={d} className={`px-2 py-2 text-center font-mono ${dayParts(d).weekend ? 'bg-slate-100' : ''}`}>
                              {fmtNum(dateTotals[d]?.qty)}
                            </td>
                          ))}
                          <td className="px-3 py-2 text-right font-mono border-l border-slate-100">{fmtNum(selectedInfo?.qty)}</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              )}

              {/* รายละเอียดทุกแถว พร้อมวันที่คีย์ข้อมูล */}
              <div>
                <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wide mb-2">ทุกใบที่สั่ง — สั่งวันไหน ส่งวันไหน ({detailRows.length} แถว)</h4>
                <div className="overflow-x-auto border border-slate-100 rounded-xl max-h-80 overflow-y-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 text-slate-500 sticky top-0">
                      <tr className="font-bold">
                        <th className="px-3 py-2 text-left">วันที่สั่ง</th>
                        <th className="px-3 py-2 text-left">สาขา</th>
                        <th className="px-3 py-2 text-left">เลขที่ใบสั่ง</th>
                        <th className="px-3 py-2 text-right">จำนวน</th>
                        <th className="px-3 py-2 text-right">ราคา/หน่วย</th>
                        <th className="px-3 py-2 text-right">มูลค่า</th>
                        <th className="px-3 py-2 text-left">วันที่ส่ง</th>
                        <th className="px-3 py-2 text-center">สถานะ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {detailRows.map((r, i) => (
                        <tr key={i} className="hover:bg-slate-50/60">
                          <td className="px-3 py-1.5 font-mono whitespace-nowrap">{r.orderDate} <span className="text-slate-400">{r.recordTime}</span></td>
                          <td className="px-3 py-1.5 font-semibold">{r.branch}</td>
                          <td className="px-3 py-1.5 font-mono text-slate-500">{r.orderNo}</td>
                          <td className="px-3 py-1.5 text-right font-mono">
                            {r.plan ? '+' : ''}{fmtNum(r.qty)} {r.unit}
                            {r.plan && <span className="block text-[10px] font-sans text-cyan-700">{planNote(r)}</span>}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono">{fmtMoney(r.unitPrice)}</td>
                          <td className="px-3 py-1.5 text-right font-mono font-semibold">{fmtMoney(r.total)}</td>
                          <td className="px-3 py-1.5 whitespace-nowrap font-mono">{r.deliverDate || r.receiveDate || '—'}</td>
                          <td className="px-3 py-1.5 text-center whitespace-nowrap">
                            {r.received === true
                              ? <span className="px-1.5 py-0.5 bg-emerald-50 text-emerald-700 rounded text-[11px] font-semibold">รับแล้ว</span>
                              : r.received === false
                                ? <span className="px-1.5 py-0.5 bg-amber-50 text-amber-700 rounded text-[11px] font-semibold">รอรับ</span>
                                : <span className="text-slate-300">—</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ───── Modal จัดการรายการหมวดแพลน ───── */}
      {manageOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm" onClick={() => setManageOpen(false)}>
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-2xl max-h-[88vh] flex flex-col" onClick={e => e.stopPropagation()}>
            <div className="p-5 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-slate-800 flex items-center gap-2"><Settings size={16} /> จัดการรายการหมวดแพลน</h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  ใส่รหัสสินค้าฝั่ง POS ที่ต้องการให้นับเป็นหมวดแพลน · ตอนนี้มี {planItems.length} รายการ
                </p>
              </div>
              <button onClick={() => setManageOpen(false)} className="text-slate-400 hover:text-slate-700"><X size={20} /></button>
            </div>

            <div className="overflow-auto p-5 space-y-4">
              {planMeta.warning && (
                <div className="p-3 bg-amber-50 border border-amber-100 rounded-xl text-sm text-amber-800 flex items-start gap-2">
                  <AlertCircle size={16} className="flex-shrink-0 mt-0.5" />
                  <div className="flex-1">
                    <div>{planMeta.warning}</div>
                    {planMeta.canWrite && !planMeta.tableReady && (
                      <button onClick={() => sendPlanItem({ action: 'createTable' }, 'สร้างตารางและหยอดรายการตั้งต้นเรียบร้อย')}
                        disabled={saving}
                        className="mt-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white font-semibold text-xs px-3 py-1.5 rounded-lg">
                        สร้างตาราง
                      </button>
                    )}
                  </div>
                </div>
              )}

              {saveMsg.text && (
                <div className={`p-3 rounded-xl text-sm border ${saveMsg.ok
                  ? 'bg-emerald-50 border-emerald-100 text-emerald-700'
                  : 'bg-rose-50 border-rose-100 text-rose-700'}`}>
                  {saveMsg.text}
                </div>
              )}

              {/* เพิ่มรายการใหม่ */}
              <div className="flex flex-wrap items-end gap-2 p-3 bg-slate-50 rounded-xl border border-slate-100">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">รหัสสินค้า</label>
                  <input value={newCode} onChange={e => setNewCode(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') addPlanItem(); }}
                    placeholder="เช่น 11000188" inputMode="numeric"
                    className="w-40 px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-cyan-500" />
                </div>
                <div className="flex-1 min-w-[160px]">
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">ชื่อกำกับ (ไม่ใส่ก็ได้)</label>
                  <input value={newName} onChange={e => setNewName(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') addPlanItem(); }}
                    placeholder="ไว้ให้คนอ่านรู้ว่ารหัสนี้คืออะไร"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-cyan-500" />
                </div>
                <button onClick={addPlanItem} disabled={saving || !planMeta.canWrite}
                  className="inline-flex items-center gap-1.5 bg-cyan-600 hover:bg-cyan-700 disabled:bg-slate-200 disabled:text-slate-400 text-white font-semibold text-sm px-4 py-2 rounded-lg transition-colors">
                  {saving ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} เพิ่ม
                </button>
              </div>

              {/* เพิ่มหลายรายการทีเดียว — วางรายการจากแชท/Excel ได้เลย */}
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-100 space-y-2">
                <label className="block text-[11px] font-semibold text-slate-500">
                  เพิ่มหลายรายการ — วางรายการบรรทัดละรายการ (รหัส ตามด้วยชื่อ มีเลขลำดับนำหน้าก็ได้)
                </label>
                <textarea value={bulkText} onChange={e => setBulkText(e.target.value)} rows={4}
                  placeholder={'1.11000330 แผ่นเกี๊ยวทอด\n2.11080005 สะโพกไก่ติดน่อง'}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-cyan-500" />
                {bulkPreview.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {bulkPreview.map(x => {
                      const exists = planItems.some(i => normItemCode(i.code) === x.code);
                      return (
                        <span key={x.code} title={x.bad || (exists ? 'มีอยู่ในหมวดแพลนแล้ว' : 'จะเพิ่ม')}
                          className={`text-[11px] px-2 py-0.5 rounded-full border font-mono ${x.bad ? 'border-rose-200 bg-rose-50 text-rose-600'
                            : exists ? 'border-slate-200 bg-white text-slate-400 line-through' : 'border-cyan-200 bg-cyan-50 text-cyan-700'}`}>
                          {x.code}{x.name ? <span className="font-sans"> {x.name}</span> : null}
                        </span>
                      );
                    })}
                  </div>
                )}
                <div className="flex justify-end">
                  <button onClick={addBulk} disabled={saving || !planMeta.canWrite || !bulkPreview.length}
                    className="inline-flex items-center gap-1.5 bg-cyan-600 hover:bg-cyan-700 disabled:bg-slate-200 disabled:text-slate-400 text-white font-semibold text-sm px-4 py-2 rounded-lg transition-colors">
                    {saving ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
                    เพิ่มทั้งหมด{bulkPreview.length ? ` (${bulkPreview.filter(x => !x.bad && !planItems.some(i => normItemCode(i.code) === x.code)).length})` : ''}
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto border border-slate-100 rounded-xl">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-slate-500">
                    <tr className="text-xs font-bold">
                      <th className="px-3 py-2 text-left">รหัสสินค้า</th>
                      <th className="px-3 py-2 text-left">ชื่อกำกับ</th>
                      <th className="px-3 py-2 text-center w-16">ลบ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {planItems.length === 0 ? (
                      <tr><td colSpan={3} className="px-3 py-6 text-center text-slate-400 text-sm">ยังไม่มีรายการในหมวดแพลน</td></tr>
                    ) : planItems.map(it => (
                      <tr key={it.code} className="hover:bg-slate-50/60">
                        <td className="px-3 py-2 font-mono text-slate-700">{it.code}</td>
                        <td className="px-3 py-2 text-slate-500">{it.name || <span className="text-slate-300">—</span>}</td>
                        <td className="px-3 py-2 text-center">
                          <button
                            onClick={() => sendPlanItem({ action: 'deleteItem', code: it.code }, `ลบรหัส ${it.code} ออกจากหมวดแพลนแล้ว`)}
                            disabled={saving || !planMeta.canWrite}
                            title={planMeta.canWrite ? 'เอาออกจากหมวดแพลน' : 'ต่อฐานไม่ได้ จึงแก้ไม่ได้'}
                            className="text-slate-300 hover:text-rose-600 disabled:hover:text-slate-300 disabled:opacity-40">
                            <Trash2 size={15} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <p className="text-xs text-slate-400 flex items-start gap-1.5">
                <Info size={13} className="flex-shrink-0 mt-0.5" />
                ชื่อกำกับใช้ดูในหน้านี้เท่านั้น — ชื่อสินค้าบนตารางแพลนดึงจาก POS เสมอ จะได้ตรงกับที่สาขาเห็นตอนสั่ง
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
