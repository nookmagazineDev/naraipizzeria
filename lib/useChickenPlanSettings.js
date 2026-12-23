// ค่าตั้งของแพลนเตรียมข้าวมันไก่ ใช้ร่วมกันทุกเครื่องผ่าน /api/chicken-plan-settings
//
// บันทึกทีละช่อง (ไม่ใช่ทั้งชุด) สองเครื่องแก้คนละช่องพร้อมกันจึงไม่ทับกัน · พิมพ์แล้วรอ SAVE_DELAY ค่อยส่ง
import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { DEFAULT_FLAT, settingsFrom } from './chickenPlan';

const API = '/api/chicken-plan-settings';
const SAVE_DELAY = 700;

async function call(url, init) {
  const r = await fetch(url, { cache: 'no-store', ...init });
  const body = await r.json().catch(() => null);
  if (!r.ok || body?.status !== 'success') {
    throw new Error([body?.message || `เซิร์ฟเวอร์ตอบไม่สำเร็จ (HTTP ${r.status})`, body?.hint].filter(Boolean).join(' — '));
  }
  return body.data;
}

/** งานใหม่ทับงานเก่าเฉพาะช่องที่ซ้ำ · คืนค่าตั้งต้น (reset) ล้างงานเก่าทั้งหมด */
const mergeJob = (old, next) => {
  if (!old || next?.reset) return next || old;
  return { reset: old.reset, items: { ...old.items, ...next?.items } };
};
const applyJob = (map, job) => {
  if (!job) return map;
  const out = job.reset ? {} : { ...map };
  for (const [k, v] of Object.entries(job.items)) { if (v === null) delete out[k]; else out[k] = v; }
  return out;
};

export function useChickenPlanSettings(outlet) {
  const exScope = `excluded:${outlet}`;
  const [server, setServer] = useState(null);     // { outlet, settings, excluded, lastEdit } ตามฐาน
  const [loadError, setLoadError] = useState('');
  const [save, setSave] = useState({ state: 'idle', error: '' });   // idle | saving | saved | error
  const [, redraw] = useState(0);

  const pending = useRef({});    // scope → { reset, items } ที่ยังไม่ได้ส่ง
  const sending = useRef(null);  // { scope, job } ที่กำลังส่ง
  const writes = useRef(0);
  const timer = useRef(null);
  const outletRef = useRef(outlet);
  outletRef.current = outlet;

  const load = useCallback(async () => {
    const id = outletRef.current;
    if (!id) return;
    try {
      let data, seen;
      do {
        seen = writes.current;
        data = await call(`${API}?outlet=${encodeURIComponent(id)}`);
      } while (seen !== writes.current);          // มีการบันทึกเสร็จระหว่างอ่าน ผลที่ได้อาจเก่า อ่านใหม่
      if (id !== outletRef.current) return;
      setServer({ outlet: id, ...data });
      setLoadError('');
    } catch (err) {
      if (id === outletRef.current) setLoadError(err.message);
    }
  }, []);

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    if (sending.current || !Object.keys(pending.current).length) return;
    setSave({ state: 'saving', error: '' });
    try {
      while (Object.keys(pending.current).length) {
        const scope = Object.keys(pending.current)[0];
        const job = pending.current[scope];
        delete pending.current[scope];
        sending.current = { scope, job };
        try {
          await call(API, {
            method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ scope, ...job }),
          });
        } catch (err) {
          pending.current[scope] = mergeJob(job, pending.current[scope]);
          throw err;
        }
        writes.current++;
        // ย้ายเข้าชุด "ตามฐาน" ทันที ค่าบนจอจะได้ไม่กระพริบกลับระหว่างรออ่านใหม่
        setServer(s => {
          if (!s) return s;
          if (scope === 'settings') return { ...s, settings: applyJob(s.settings, job) };
          if (scope !== `excluded:${s.outlet}`) return s;
          return { ...s, excluded: Object.keys(applyJob(Object.fromEntries(s.excluded.map(d => [d, 1])), job)) };
        });
      }
      setSave({ state: 'saved', error: '' });
      sending.current = null;
      load();
    } catch (err) {
      setSave({ state: 'error', error: err.message });
    } finally {
      sending.current = null;
    }
  }, [load]);

  const queue = useCallback((scope, job, delay = SAVE_DELAY) => {
    pending.current[scope] = mergeJob(pending.current[scope], job);
    redraw(n => n + 1);
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, delay);
  }, [flush]);

  useEffect(() => { setLoadError(''); load(); }, [outlet, load]);

  // กลับมาที่แท็บนี้ = อ่านใหม่ เผื่อเครื่องอื่นแก้ไว้ · ออกจากหน้า = ส่งที่ค้างอยู่ทันที
  useEffect(() => {
    const onVisible = () => (document.visibilityState === 'visible' ? load() : flush());
    document.addEventListener('visibilitychange', onVisible);
    return () => { document.removeEventListener('visibilitychange', onVisible); flush(); };
  }, [load, flush]);

  const jobOf = scope => mergeJob(sending.current?.scope === scope ? sending.current.job : undefined, pending.current[scope]);
  const ready = Boolean(server && server.outlet === outlet);
  const overrides = JSON.stringify(applyJob(server?.settings || {}, jobOf('settings')));
  const excludedKey = Object.keys(applyJob(Object.fromEntries((ready ? server.excluded : []).map(d => [d, 1])), jobOf(exScope))).sort().join();

  return {
    settings: useMemo(() => settingsFrom(JSON.parse(overrides)), [overrides]),
    excluded: useMemo(() => (excludedKey ? excludedKey.split(',') : []), [excludedKey]),
    ready, loadError, save, lastEdit: server?.lastEdit || null,
    reload: load,
    retry: flush,
    /** แก้หลายช่องพร้อมกัน { 'yields.boiled': 72 } · เท่าค่าตั้งต้น = ลบออกจากฐาน */
    edit: items => queue('settings', {
      items: Object.fromEntries(Object.entries(items).map(([k, v]) => [k, v === DEFAULT_FLAT[k] ? null : v])),
    }),
    resetAll: () => queue('settings', { reset: true, items: {} }, 0),
    setExcluded: (dates, off) => queue(exScope, { items: Object.fromEntries(dates.map(d => [d, off ? 1 : null])) }),
  };
}
