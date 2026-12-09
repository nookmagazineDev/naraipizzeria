import React, { useEffect, useMemo, useRef } from 'react';
import { X, Receipt, CheckCircle2, XCircle, AlertTriangle, AlertCircle, Clock, Banknote, ArrowRight, Image as ImageIcon } from 'lucide-react';
import { sofLabel } from '../lib/bankRecon';

/*
 * กดที่โต๊ะ (หน้า กระทบยอดกับธนาคาร) → ทุกบิลและทุกสลิปของโต๊ะนั้นในวันของไฟล์ธนาคาร
 *   แต่ละบิล: เวลา ยอด วิธีชำระ คนรับเงิน · สลิปที่แนบกับบิลนั้น · เงินเข้าธนาคารที่จับคู่ได้ (หรือ "ไม่พบเงินเข้า")
 *   สลิปที่ไม่ได้ผูกกับบิล (ตรวจไม่ผ่าน/ลูกค้าแนบผิด) แยกไว้ท้ายสุด
 * ใช้ข้อมูลที่หน้านั้นโหลดมาแล้วทั้งหมด ไม่ยิงเซิร์ฟเวอร์เพิ่ม
 */

const money = (n) => Number(n || 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const hm = (s) => (/[T ](\d{2}:\d{2})/.exec(String(s || '')) || [])[1] || '—';
const gap = (d) => `${d > 0 ? '+' : ''}${d} นาที`;
export const tableKey = (t) => String(t ?? '').trim().toLowerCase();

const KIND = {
  passed: { label: 'ผ่าน', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200', Icon: CheckCircle2 },
  failed: { label: 'ไม่ผ่าน', cls: 'bg-rose-50 text-rose-700 border-rose-200', Icon: XCircle },
  duplicate: { label: 'สลิปซ้ำ', cls: 'bg-orange-50 text-orange-700 border-orange-200', Icon: AlertTriangle },
  error: { label: 'ตรวจไม่ได้', cls: 'bg-slate-100 text-slate-600 border-slate-200', Icon: AlertCircle },
  waiting: { label: 'รอธนาคาร', cls: 'bg-sky-50 text-sky-700 border-sky-200', Icon: Clock },
};
const SlipBadge = ({ s }) => {
  const k = KIND[s.duplicate ? 'duplicate' : s.kind] || KIND.error;
  return <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border text-[10px] font-semibold whitespace-nowrap ${k.cls}`}><k.Icon size={11} />{k.label}</span>;
};

function BankLine({ hit, amount }) {
  if (!hit) {
    return (
      <div className="flex items-center gap-1.5 text-[12px] text-orange-700 font-semibold">
        <AlertTriangle size={13} /> ไม่พบเงินเข้า {money(amount)} บาท ในไฟล์ธนาคาร
      </div>
    );
  }
  const { bank, how, diff } = hit;
  return (
    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px] text-emerald-700">
      <Banknote size={13} /> เงินเข้า <b className="tabular-nums">{bank.time}</b> · {money(bank.amount)} · {sofLabel(bank.sof)}
      {bank.ref && <span className="font-mono text-[11px] text-emerald-600/80">{bank.ref}</span>}
      <span className="text-slate-400">({how}{typeof diff === 'number' ? ` · ${gap(diff)}` : ''})</span>
    </div>
  );
}

const ImgBtn = ({ s, onImage }) => (s.hasImage && onImage
  ? <button type="button" onClick={() => onImage(s)} className="inline-flex items-center gap-0.5 text-amber-700 hover:underline font-semibold"><ImageIcon size={12} />ดูสลิป</button>
  : null);

export default function TableDayModal({ table, focus, dateText, branchText, bills, slips, result, onClose, onImage }) {
  const focusRef = useRef(null);
  // บิลที่กดเข้ามา → เลื่อนไปหาและเน้นไว้ (โต๊ะหนึ่งมีหลายบิลต่อวัน)
  useEffect(() => { focusRef.current?.scrollIntoView({ block: 'center' }); }, [focus]);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const data = useMemo(() => {
    const key = tableKey(table);
    const tBills = bills.filter(b => tableKey(b.tableNo) === key).sort((a, b) => String(a.at).localeCompare(String(b.at)));
    const tSlips = slips.filter(s => tableKey(s.tableNo) === key).sort((a, b) => String(a.at).localeCompare(String(b.at)));
    // เงินเข้าที่จับคู่ได้ ต่อบิล/ต่อสลิป
    const bankOfBill = new Map();
    const bankOfSlip = new Map();
    result.matchedBill.forEach(m => bankOfBill.set(m.bill.orderNumber, { bank: m.bank, how: 'บิลไม่ได้ตรวจสลิป', diff: m.diff }));
    result.matchedSlip.forEach(m => {
      const hit = { bank: m.bank, how: m.how === 'ref' ? 'สลิป · เลข K SHOP' : 'สลิป · ยอด+เวลา', diff: m.how === 'ref' ? undefined : m.diff };
      bankOfSlip.set(m.slip.id, hit);
      if (m.slip.orderNumber && !bankOfBill.has(m.slip.orderNumber)) bankOfBill.set(m.slip.orderNumber, hit);
    });
    const orders = new Set(tBills.map(b => b.orderNumber));
    const rows = tBills.map(b => ({ bill: b, slips: tSlips.filter(s => s.orderNumber && s.orderNumber === b.orderNumber), hit: bankOfBill.get(b.orderNumber) }));
    const loose = tSlips.filter(s => !s.orderNumber || !orders.has(s.orderNumber));
    const sum = (arr, f) => arr.reduce((t, x) => t + (Number(f(x)) || 0), 0);
    return {
      rows, loose, bankOfSlip,
      total: sum(tBills, b => b.total),
      transfer: sum(tBills, b => b.transfer),
      cash: sum(tBills, b => b.cash),
      transferOk: sum(rows.filter(r => r.bill.transfer > 0 && r.hit), r => r.bill.transfer),
      missing: rows.filter(r => r.bill.transfer > 0 && !r.hit).length,
      slipPassed: tSlips.filter(s => s.kind === 'passed').length,
      slipBad: tSlips.filter(s => s.kind !== 'passed').length,
    };
  }, [table, bills, slips, result]);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-2xl max-h-[92vh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-3 border-b border-slate-100">
          <div>
            <h3 className="font-bold text-slate-800">โต๊ะ {table}</h3>
            <div className="text-[11px] text-slate-500">{dateText}{branchText ? ` · ${branchText}` : ''}</div>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700"><X size={18} /></button>
        </div>

        <div className="overflow-y-auto p-5 space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
            <div className="rounded-xl bg-slate-50 px-2 py-2"><div className="text-[11px] text-slate-500">บิล</div><div className="font-bold tabular-nums">{data.rows.length}</div><div className="text-[11px] text-slate-400 tabular-nums">{money(data.total)}</div></div>
            <div className="rounded-xl bg-slate-50 px-2 py-2"><div className="text-[11px] text-slate-500">จ่ายโอน</div><div className="font-bold tabular-nums text-amber-700">{money(data.transfer)}</div><div className="text-[11px] text-slate-400 tabular-nums">เงินสด {money(data.cash)}</div></div>
            <div className="rounded-xl bg-emerald-50 px-2 py-2"><div className="text-[11px] text-emerald-700">เงินเข้าธนาคารแล้ว</div><div className="font-bold tabular-nums text-emerald-700">{money(data.transferOk)}</div><div className="text-[11px] text-emerald-600/70">{data.missing ? `ขาด ${data.missing} บิล` : 'ครบ'}</div></div>
            <div className="rounded-xl bg-slate-50 px-2 py-2"><div className="text-[11px] text-slate-500">สลิป</div><div className="font-bold tabular-nums">{data.slipPassed + data.slipBad}</div><div className="text-[11px] text-slate-400">ผ่าน {data.slipPassed} · ไม่ผ่าน {data.slipBad}</div></div>
          </div>

          {!data.rows.length && !data.loose.length && <p className="text-sm text-slate-500">ไม่มีบิลหรือสลิปของโต๊ะนี้ในวันของไฟล์</p>}

          <div className="space-y-2">
            {data.rows.map(({ bill: b, slips: ss, hit }) => (
              <div key={b.orderNumber} ref={b.orderNumber === focus ? focusRef : null}
                className={`rounded-xl border px-3 py-2.5 ${b.transfer > 0 && !hit ? 'border-orange-300 bg-orange-50/40' : 'border-slate-200'} ${b.orderNumber === focus ? 'ring-2 ring-sky-400' : ''}`}>
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span className="tabular-nums font-semibold text-slate-700">{hm(b.at)}</span>
                  <span className="font-mono text-[12px] font-semibold text-amber-700 flex items-center gap-1"><Receipt size={12} />{b.orderNumber}</span>
                  <span className="text-[12px] text-slate-500">{b.method || '—'}{b.staff ? ` · ${b.staff}` : ''}</span>
                  <span className="ml-auto font-bold tabular-nums">{money(b.total)}</span>
                </div>
                {b.transfer > 0 && b.transfer + 0.005 < b.total && (
                  <div className="text-[11px] text-slate-400 tabular-nums">โอน {money(b.transfer)} · เงินสด {money(b.cash)}</div>
                )}
                {ss.map(s => (
                  <div key={s.id} className="mt-1.5 ml-3 pl-2 border-l-2 border-slate-200 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px]">
                    <SlipBadge s={s} />
                    <span className="tabular-nums">{hm(s.slipAt || s.at)}</span>
                    <span className="tabular-nums font-semibold">{s.amount == null ? '—' : money(s.amount)}</span>
                    {s.transRef && <span className="font-mono text-[11px] text-slate-500">{s.transRef}</span>}
                    {s.senderName && <span className="text-slate-500">{s.senderName}</span>}
                    <ImgBtn s={s} onImage={onImage} />
                    {s.kind !== 'passed' && s.reason && <span className="w-full text-[11px] text-slate-400">{s.reason}</span>}
                  </div>
                ))}
                {b.transfer > 0
                  ? <div className="mt-1.5 flex items-start gap-1"><ArrowRight size={13} className="text-slate-300 mt-0.5" /><BankLine hit={hit} amount={b.transfer} /></div>
                  : <div className="mt-1 text-[11px] text-slate-400">ไม่ได้จ่ายด้วยเงินโอน</div>}
              </div>
            ))}
          </div>

          {data.loose.length > 0 && (
            <div>
              <h4 className="text-[12px] font-semibold text-slate-600 mb-1.5">สลิปที่ไม่ได้ผูกกับบิลของโต๊ะนี้ ({data.loose.length})</h4>
              <div className="space-y-1.5">
                {data.loose.map(s => {
                  const hit = data.bankOfSlip.get(s.id);
                  return (
                    <div key={s.id} className="rounded-lg border border-slate-200 px-3 py-2 text-[12px] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <SlipBadge s={s} />
                      <span className="tabular-nums">{hm(s.slipAt || s.at)}</span>
                      <span className="tabular-nums font-semibold">{s.amount == null ? '—' : money(s.amount)}</span>
                      {s.transRef && <span className="font-mono text-[11px] text-slate-500">{s.transRef}</span>}
                      {s.senderName && <span className="text-slate-500">{s.senderName}</span>}
                      {s.orderNumber && <span className="text-slate-400">บิล {s.orderNumber}</span>}
                      <ImgBtn s={s} onImage={onImage} />
                      {s.reason && s.kind !== 'passed' && <span className="w-full text-[11px] text-slate-400">{s.reason}</span>}
                      {hit && <div className="w-full"><BankLine hit={hit} amount={s.amount} /></div>}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
