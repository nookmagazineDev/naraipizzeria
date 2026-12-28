import React, { useState } from 'react';
import { PlusCircle, CheckSquare, Square, ChevronDown, ChevronUp, Loader2, AlertCircle } from 'lucide-react';

/*
 * แถบ "วันที่ส่งที่แพลนแล้ว" ของหน้า จัดซื้อ › แพลนสินค้า
 * กดวันที่ = ทำเครื่องหมายว่าสั่งของไปแล้ว → วันนั้นหายจากตาราง ยอดรวม และ Excel · กดซ้ำ = เอากลับมา
 * ถ้ามีใบของวันที่แพลนแล้วคีย์เข้ามาใหม่ ตาราง/Excel แสดงแค่ส่วนที่เพิ่ม (หักที่แพลนไว้แล้ว) แถบนี้บอกที่มา
 */
const fmtNum = v => Number(v || 0).toLocaleString('th-TH', { maximumFractionDigits: 2 });

export default function PlanDoneBar({
  dates, done, today, dayLabel, busy, saving, error, onRetry, onMark, onUnmark, showDone, setShowDone, late, checkNote,
}) {
  const [pastOpen, setPastOpen] = useState(false);
  const past = dates.filter(d => d.date < today);
  const next = dates.filter(d => d.date >= today);
  const pastLeft = past.filter(d => !done.has(d.date));
  const doneCount = dates.filter(d => done.has(d.date)).length;
  const locked = busy || saving || Boolean(error);

  const chip = d => {
    const info = done.get(d.date);
    const lateHere = late.some(x => x.date === d.date && x.add > 0);
    return (
      <button key={d.date} type="button" disabled={locked} aria-pressed={Boolean(info)}
        onClick={() => (info ? onUnmark([d.date]) : onMark([d.date]))}
        title={info
          ? `แพลนแล้ว${info.by ? ` โดย ${info.by}` : ''}${info.at ? ` เมื่อ ${info.at}` : ''} — กดเพื่อเอากลับมาคำนวณ`
          : `${d.branches} สาขา · ${d.items} สินค้า — กดเมื่อสั่งของวันนี้ไปแล้ว`}
        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold whitespace-nowrap transition-colors disabled:opacity-50 ${info
          ? `bg-emerald-50 text-emerald-700 ${lateHere ? 'border-cyan-400' : 'border-emerald-300'}`
          : 'bg-white border-slate-200 text-slate-700 hover:border-cyan-400'}`}>
        {info ? <CheckSquare size={14} /> : <Square size={14} className="text-slate-300" />}
        <span className={info ? 'line-through' : ''}>{dayLabel(d.date)}</span>
        {lateHere && <span className="text-cyan-700">+เพิ่ม</span>}
      </button>
    );
  };

  if (!dates.length && !error) return null;
  return (
    <div className="mx-4 mt-4 rounded-xl border border-slate-200 bg-slate-50/70">
      <div className="px-3 py-2.5 space-y-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <span className="text-sm font-bold text-slate-700">วันที่ส่งที่แพลนแล้ว</span>
          <span className="text-xs text-slate-500 flex-1 min-w-[220px]">
            กดวันที่ที่สั่งของไปแล้ว ตารางและ Excel จะไม่แสดงยอดที่แพลนแล้ว เหลือแค่ส่วนที่คีย์เพิ่มทีหลัง (ทุกเครื่องเห็นเหมือนกัน)
          </span>
          {(busy || saving) && <span className="inline-flex items-center gap-1 text-xs text-slate-400"><Loader2 size={12} className="animate-spin" /> {saving ? 'กำลังบันทึก…' : 'กำลังโหลด…'}</span>}
          {doneCount > 0 && (
            <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 cursor-pointer select-none">
              <input type="checkbox" checked={showDone} onChange={e => setShowDone(e.target.checked)} className="w-3.5 h-3.5 accent-cyan-600" />
              แสดงวันที่แพลนแล้วด้วย ({doneCount})
            </label>
          )}
        </div>
        {error && (
          <div className="flex items-start gap-1.5 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-2">
            <AlertCircle size={14} className="shrink-0 mt-0.5" />
            <span className="flex-1 whitespace-pre-line">{error}</span>
            <button type="button" onClick={onRetry} className="font-semibold underline whitespace-nowrap">ลองใหม่</button>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          {past.length > 0 && (
            <button type="button" onClick={() => setPastOpen(o => !o)}
              className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-semibold text-slate-500 hover:text-slate-800">
              {pastOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />} วันที่ผ่านแล้ว ({past.length}){pastLeft.length > 0 && past.length !== pastLeft.length ? ` · ยังไม่ติ๊ก ${pastLeft.length}` : ''}
            </button>
          )}
          {pastOpen && past.map(chip)}
          {pastLeft.length > 1 && (
            <button type="button" disabled={locked} onClick={() => onMark(pastLeft.map(d => d.date))}
              className="px-2.5 py-1.5 rounded-lg border border-dashed border-slate-300 text-xs font-semibold text-slate-600 hover:border-cyan-400 hover:text-cyan-700 disabled:opacity-50">
              ติ๊กวันที่ผ่านแล้วทั้งหมด ({pastLeft.length})
            </button>
          )}
          {next.map(chip)}
        </div>
      </div>
      {late.length > 0 && (
        <div className="border-t border-cyan-200 bg-cyan-50 rounded-b-xl px-3 py-2.5 text-xs text-cyan-950 space-y-1.5">
          <div className="font-bold flex items-center gap-1.5">
            <PlusCircle size={14} className="text-cyan-700" /> มีใบสั่งคีย์เพิ่มหลังแพลนไปแล้ว — ตารางและ Excel แสดงเฉพาะส่วนที่เพิ่ม
          </div>
          {checkNote && <div className="text-amber-700">ตรวจใบที่คีย์นอกช่วงไม่ได้ ({checkNote}) — ยอดที่แพลนไว้อาจหักไม่ครบ ตรวจก่อนสั่ง</div>}
          {[...new Set(late.map(x => x.date))].sort().map(date => (
            <div key={date} className="flex flex-wrap items-start gap-x-2 gap-y-1">
              <span className="font-semibold whitespace-nowrap">ส่ง {dayLabel(date)}:</span>
              <span className="flex-1 min-w-[240px]">
                {late.filter(x => x.date === date).map((x, i) => (
                  <span key={`${x.row.branch}${x.row.orderNo}${x.row.itemCode}${i}`} className={x.add > 0 ? '' : 'text-slate-500'}>
                    {i > 0 && ' · '}
                    <b>{x.row.branch}</b> #{x.row.orderNo} {x.row.itemName || x.row.itemCode}{' '}
                    {x.add > 0
                      ? <><b className="text-cyan-700">+{fmtNum(x.add)}</b> {x.row.unit} {x.planned > 0 ? `(แพลน ${fmtNum(x.planned)} · ใบใหม่ ${fmtNum(x.ordered)})` : '(ของใหม่)'}</>
                      : <>{x.ordered < x.planned ? `ลดจาก ${fmtNum(x.planned)} เหลือ ${fmtNum(x.ordered)}` : 'เท่าเดิม'} ไม่ต้องสั่งเพิ่ม</>}
                    {x.add > 0 && !x.inScope && <span className="text-amber-700"> คีย์นอกช่วงวันที่สั่งที่เลือก ยังไม่อยู่ในตาราง</span>}
                  </span>
                ))}
              </span>
              <button type="button" disabled={locked} onClick={() => onMark([date])} title="สั่งส่วนที่เพิ่มแล้ว — ส่วนนี้จะหายจากตารางและ Excel"
                className="px-2 py-0.5 rounded border border-cyan-300 bg-white font-semibold whitespace-nowrap disabled:opacity-50">แพลนส่วนเพิ่มแล้ว</button>
              <button type="button" disabled={locked} onClick={() => onUnmark([date])}
                className="px-2 py-0.5 rounded border border-slate-300 bg-white font-semibold text-slate-600 whitespace-nowrap disabled:opacity-50">เอาทั้งวันกลับมาคำนวณ</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
