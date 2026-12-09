import React, { useEffect, useState } from 'react';
import { X, AlertCircle, Loader2 } from 'lucide-react';

/**
 * รูปสลิป 1 ใบ (/api/humlai-slips?image=<id>) — ใช้ทั้งรายการสลิปและกระทบยอดกับธนาคาร
 * z-[60] เพื่อให้เปิดซ้อนบนหน้าต่างอื่น (เช่น ข้อมูลโต๊ะ) ได้ · Esc ปิดเฉพาะหน้าต่างนี้
 */
export default function SlipImageModal({ id, caption, onClose }) {
  const [state, setState] = useState({ url: '', err: '' });

  useEffect(() => {
    let url = '';
    let alive = true;
    setState({ url: '', err: '' });
    fetch(`/api/humlai-slips?image=${encodeURIComponent(id)}`, { cache: 'no-store' })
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

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); onClose(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[60] bg-slate-900/60 flex items-center justify-center p-3" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md max-h-[92vh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2 px-5 py-3 border-b border-slate-100">
          <div className="min-w-0">
            <h3 className="font-bold text-slate-800">รูปสลิป #{id}</h3>
            {caption && <p className="text-[12px] text-slate-500 truncate">{caption}</p>}
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700 shrink-0"><X size={18} /></button>
        </div>
        <div className="overflow-y-auto p-5">
          {state.err ? <p className="text-sm text-rose-600 flex gap-1.5"><AlertCircle size={16} className="shrink-0 mt-0.5" />{state.err}</p>
            : state.url ? <img src={state.url} alt="สลิปโอนเงิน" className="mx-auto max-h-[70vh] rounded-lg border border-slate-200" />
              : <p className="text-sm text-slate-500 flex items-center gap-2"><Loader2 size={16} className="animate-spin" /> กำลังโหลดรูป…</p>}
        </div>
      </div>
    </div>
  );
}
