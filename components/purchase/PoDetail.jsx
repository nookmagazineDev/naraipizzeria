import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Copy, Pencil, Printer } from 'lucide-react';
import toast from 'react-hot-toast';
import { OPEN, ORDERED, calcStore, hasAsk, isLate, needQty, receivedPct, toNum } from '../../lib/purchaseCalc.mjs';
import { dateLabel } from '../../lib/thaiDate';
import PoPaper, { printPaper } from './PoPaper';
import { Btn, Card, ErrorBox, Field, LinkBtn, Loading, Modal, StatusPill, Timeline, getPurchase, inputCls, money, postPurchase, qtyText, todayIso } from './ui';

/** กล่องยืนยันของแต่ละขั้น — reason = ต้องใส่เหตุผล (ฝั่งเซิร์ฟเวอร์บังคับซ้ำอีกชั้น) */
const ASK = {
  approve: { title: 'อนุมัติและสั่งซื้อ', ok: 'อนุมัติ', text: (p) => `${p.vendor.name} ยอด ${money(p.total)} บาท ราคาในใบนี้จะถูกจำเป็นราคาซื้อปัจจุบันของแต่ละรหัส` },
  back: { title: 'ตีกลับให้แก้', ok: 'ตีกลับ', text: () => 'ใบจะกลับไปเป็นร่าง', reason: 'ต้องแก้อะไร' },
  revise: { title: 'แก้ไขใบที่อนุมัติแล้ว', ok: 'ดึงกลับมาแก้', text: () => 'ใบจะกลับเป็นร่าง นับเป็นการแก้ไขครั้งใหม่ และต้องขออนุมัติอีกรอบ ยอดที่สโตร์แก้ไว้จะถูกล้าง', reason: 'เหตุผล' },
  cancel: { title: 'ยกเลิกใบนี้', ok: 'ยกเลิกใบ', text: () => 'ใบยังอยู่ในประวัติ แต่กลับมาใช้ไม่ได้', reason: 'เหตุผลที่ยกเลิก' },
  close: { title: 'ปิดใบ', ok: 'ปิดใบ', text: () => 'ใช้เมื่อไม่รอของที่เหลือแล้ว สโตร์จะรับของตามใบนี้ต่อไม่ได้ ถ้ารับครบระบบปิดใบให้เอง', reason: 'ปิดเพราะอะไร' },
  askNo: { title: 'ไม่อนุมัติยอดที่ขอเพิ่ม', ok: 'ไม่อนุมัติ', text: () => 'ใบจะใช้ยอดเดิมต่อ และสโตร์จะเห็นเหตุผลในประวัติของใบ', reason: 'เหตุผล' },
};
const DONE = {
  send: 'ส่งขออนุมัติแล้ว', approve: 'อนุมัติแล้ว', back: 'ตีกลับแล้ว', revise: 'ดึงกลับมาแก้แล้ว', cancel: 'ยกเลิกใบแล้ว', close: 'ปิดใบแล้ว',
  askOk: 'อนุมัติยอดเพิ่มแล้ว', askNo: 'ไม่อนุมัติยอดเพิ่ม',
};

export default function PoDetail({ id, setting, canApprove, onBack, onEdit, onCopy, onVendor, onReceipt, onChanged }) {
  const [data, setData] = useState(null);      // { po, log, receipts }
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [dialog, setDialog] = useState('');
  const paper = useRef(null);

  const load = useCallback(() => getPurchase({ view: 'po', id }).then((d) => { setData(d); return d.po; }), [id]);
  useEffect(() => { load().catch((err) => setError(err.message)); }, [load]);

  const run = async (step, note = '') => {
    setBusy(step);
    setError('');
    try {
      await postPurchase('stepPo', { id, ver: data.po.ver, step, note });
      setDialog('');
      toast.success(`${data.po.no} ${DONE[step]}`);
      onChanged();
      const po = await load();
      if (step === 'revise') onEdit(po);
    } catch (err) {
      // ใบอาจถูกคนอื่นแก้ไปแล้ว — โหลดของล่าสุดมาให้เห็นพร้อมข้อความ
      setDialog('');
      setError(err.message);
      load().catch(() => {});
    } finally {
      setBusy('');
    }
  };

  if (!data) return <div className="space-y-4"><Btn icon={ArrowLeft} onClick={onBack}>กลับ</Btn>{error ? <ErrorBox>{error}</ErrorBox> : <Loading />}</div>;
  const { po, log, receipts } = data;
  const s = po.status;
  const act = (step, label, kind, extra) => <Btn kind={kind} busy={busy === step} disabled={Boolean(busy)} onClick={() => (ASK[step] ? setDialog(step) : run(step))} {...extra}>{label}</Btn>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Btn icon={ArrowLeft} onClick={onBack}>กลับ</Btn>
        <h2 className="text-lg font-bold text-slate-800">{po.no}{po.rev ? ` แก้ไขครั้งที่ ${po.rev}` : ''}</h2>
        <StatusPill po={po} />
        {isLate(po, todayIso()) && <span className="text-sm text-rose-600 font-medium">เลยกำหนดส่ง</span>}
      </div>
      <div className="flex flex-wrap gap-2">
        {s === 'draft' && <>{canApprove && act('approve', 'อนุมัติและสั่งซื้อ', 'primary')}{act('send', canApprove ? 'ส่งให้คนอื่นอนุมัติ' : 'ส่งขออนุมัติ', canApprove ? 'plain' : 'primary')}<Btn icon={Pencil} disabled={Boolean(busy)} onClick={() => onEdit(po)}>แก้ไข</Btn></>}
        {s === 'wait' && <>{canApprove && act('approve', 'อนุมัติและสั่งซื้อ', 'primary')}{act('back', 'ตีกลับให้แก้')}</>}
        {s === 'approved' && act('revise', 'แก้ไขใบ', 'plain', { icon: Pencil })}
        <Btn icon={Printer} onClick={() => printPaper(paper.current, `${po.no} ${po.vendor.name}`)}>พิมพ์ / บันทึก PDF</Btn>
        <Btn icon={Copy} onClick={() => onCopy(po)}>สั่งซ้ำ</Btn>
        {OPEN.includes(s) && act('close', 'ปิดใบ')}
        {['draft', 'wait', 'approved'].includes(s) && act('cancel', 'ยกเลิกใบ', 'danger')}
      </div>
      {s === 'wait' && !canApprove && <p className="text-sm text-slate-500">รอผู้มีสิทธิ์อนุมัติ</p>}
      <ErrorBox>{error}</ErrorBox>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px] items-start">
        <div className="overflow-x-auto border border-slate-200 rounded-lg shadow-sm bg-white max-w-[820px]"><PoPaper ref={paper} po={po} setting={setting} /></div>
        <div className="space-y-4 min-w-0">
          {hasAsk(po) && <AskCard po={po} canApprove={canApprove} act={act} />}
          {ORDERED.includes(s) && <ReceivedCard po={po} receipts={receipts} onReceipt={onReceipt} />}
          <Card className="p-4"><LinkBtn className="text-sm" onClick={() => onVendor(po.vendorId)}>ดูประวัติ {po.vendor.name}</LinkBtn></Card>
          <Card className="p-4 space-y-3"><h3 className="font-bold text-slate-800">ประวัติของใบนี้</h3><Timeline log={log} /></Card>
        </div>
      </div>
      {dialog && <StepDialog cfg={ASK[dialog]} po={po} busy={Boolean(busy)} onClose={() => setDialog('')} onOk={(note) => run(dialog, note)} />}
    </div>
  );
}

function ReceivedCard({ po, receipts, onReceipt }) {
  const pct = receivedPct(po);
  return (
    <Card className="p-4 space-y-3">
      <div className="flex justify-between"><h3 className="font-bold text-slate-800">การรับของ</h3><span className="tabular-nums">{pct}%</span></div>
      <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden"><div className="h-full bg-emerald-500" style={{ width: `${pct}%` }} /></div>
      {po.lines.map((l) => (
        <div key={l.key} className="flex justify-between gap-3 text-sm"><span className="min-w-0 break-words">{l.name}</span>
          <span className={`whitespace-nowrap tabular-nums ${l.got < needQty(l) ? 'text-rose-600' : 'text-emerald-700'}`}>{qtyText(l.got)}/{qtyText(needQty(l))} {l.unit}</span></div>
      ))}
      {receipts.map((g) => (
        <LinkBtn key={g.id} className={`block text-sm ${g.status === 'void' ? 'line-through opacity-60' : ''}`} onClick={() => onReceipt(g.id)}>{g.no} รับ {dateLabel(g.date)}{g.status === 'check' ? ' · รอตรวจ' : ''}</LinkBtn>
      ))}
      {OPEN.includes(po.status) && <p className="text-xs text-slate-500">สโตร์เห็นใบนี้แล้ว และเป็นฝั่งที่กดรับของ</p>}
    </Card>
  );
}

function AskCard({ po, canApprove, act }) {
  const more = calcStore(po, true).total - calcStore(po).total;
  return (
    <Card className="p-4 space-y-3 !border-amber-300 bg-amber-50">
      <h3 className="font-bold text-slate-800">สโตร์ขอเพิ่มยอด</h3>
      {po.lines.filter((l) => l.askQty !== null).map((l) => (
        <div key={l.key} className="flex justify-between gap-3 text-sm">
          <span className="min-w-0 break-words">{l.name}</span>
          <span className="text-right whitespace-nowrap"><b>{qtyText(needQty(l))} → {qtyText(l.askQty)} {l.unit}</b>
            {needQty(l) !== toNum(l.qty) && <span className="block text-xs text-slate-500">ออฟฟิศสั่ง {qtyText(l.qty)}</span>}</span>
        </div>
      ))}
      <div className="flex justify-between text-sm"><span>เงินเพิ่มถ้าอนุมัติ</span><b className="text-rose-600">+{money(more)}</b></div>
      {canApprove ? <div className="flex flex-wrap gap-2">{act('askOk', 'อนุมัติยอดเพิ่ม', 'primary')}{act('askNo', 'ไม่อนุมัติ')}</div>
        : <p className="text-sm text-slate-500">รอผู้มีสิทธิ์อนุมัติ</p>}
    </Card>
  );
}

function StepDialog({ cfg, po, busy, onClose, onOk }) {
  const [note, setNote] = useState('');
  return (
    <Modal title={`${cfg.title} ${po.no}`} onClose={onClose}
      footer={<><Btn onClick={onClose}>ยังไม่ทำ</Btn><Btn kind="primary" busy={busy} disabled={Boolean(cfg.reason) && !note.trim()} onClick={() => onOk(note.trim())}>{cfg.ok}</Btn></>}>
      <p className="text-sm text-slate-600">{cfg.text(po)}</p>
      {cfg.reason && <Field label={cfg.reason}><textarea autoFocus rows={3} maxLength={1000} className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} /></Field>}
    </Modal>
  );
}
