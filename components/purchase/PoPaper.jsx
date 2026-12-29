import React, { forwardRef, useEffect, useRef, useState } from 'react';
import { bahtText, calcPo, isAdjusted, lineAmount, toNum } from '../../lib/purchaseCalc.mjs';
import { money, priceText, qtyText } from './ui';

/*
 * ใบสั่งซื้อที่ส่งให้ผู้ขาย — จัดวางตามใบเดิมของโปรแกรมบัญชี (PO-69xxxxxxx)
 * แบ่งหน้าเองทีละแผ่น A4 เพราะทุกหน้ามีหัวใบ ตารางเต็มความสูง และเลขหน้า ส่วนยอดรวมกับช่องเซ็นอยู่หน้าสุดท้าย
 */
const CSS = `
.po-sheet{position:relative;width:794px;height:1120px;padding:26px 30px 24px;background:#fff;color:#000;font:14px/1.45 'Noto Sans Thai',Inter,'Segoe UI',Tahoma,sans-serif;display:flex;flex-direction:column;overflow:hidden;overflow-wrap:break-word}
.po-sheet *{box-sizing:border-box}
.po-sheet .pg{text-align:right;font-size:13px;height:20px}
.po-sheet .top{display:flex;gap:10px;align-items:flex-start}
.po-sheet .top img{width:136px;height:68px;object-fit:contain;flex:none;margin-top:2px}
.po-sheet .us{flex:1;min-width:0;line-height:1.55}.po-sheet .us b{font-size:16px;font-weight:600;display:block}
.po-sheet .ttl{width:208px;flex:none;margin-top:12px;border:1px solid #000;border-radius:8px;text-align:center;font-size:15px}
.po-sheet .ttl div{padding:4px}.po-sheet .ttl div+div{border-top:1px solid #000;font-weight:700}
.po-sheet .ship{display:flex;justify-content:space-between;gap:16px;padding:14px 8px 6px;align-items:flex-end}
.po-sheet .ship span{padding-right:14px}
.po-sheet .ship>div:first-child{flex:none;white-space:nowrap}
.po-sheet .two{display:grid;grid-template-columns:minmax(0,1fr) 288px;gap:6px}
.po-sheet .box{border:1px solid #000;border-radius:8px;padding:8px 12px;min-height:122px}
.po-sheet .ven{display:grid;grid-template-columns:34px minmax(0,1fr);line-height:1.65}
.po-sheet .ref{display:grid;grid-template-columns:86px minmax(0,1fr);align-items:center;gap:2px 0;line-height:1.2}
.po-sheet .ref small{display:block;font-size:12px}
.po-sheet .main{flex:1;min-height:0;margin-top:8px;border:1px solid #000;border-radius:8px;overflow:hidden;display:flex;flex-direction:column}
.po-sheet .tb{flex:1;min-height:0}
.po-sheet table{width:100%;height:100%;border-collapse:collapse;table-layout:fixed;font:inherit}
.po-sheet th{font-weight:400;text-align:center;border-bottom:1px solid #000;padding:4px 1px;height:42px;line-height:1.25;white-space:nowrap}
.po-sheet th small{display:block;font-size:12px}
.po-sheet th+th,.po-sheet td+td{border-left:1px solid #000}
.po-sheet td{padding:5px 6px 2px;vertical-align:top;height:1px}
.po-sheet .fill td{height:auto;padding:0}
.po-sheet .r{text-align:right}.po-sheet .c{text-align:center}
.po-sheet .it{display:grid;grid-template-columns:86px minmax(0,1fr)}.po-sheet .it small{display:block;font-size:12px;color:#333}
.po-sheet .sum{display:grid;grid-template-columns:57% 22% 21%;border-top:1px solid #000;min-height:142px}
.po-sheet .sum>div{padding:8px 6px 8px 14px}.po-sheet .sum>div+div{border-left:1px solid #000;padding-left:10px}
.po-sheet .sum>div+div{display:flex;flex-direction:column;justify-content:flex-end;gap:6px}
.po-sheet .cnt{display:flex;gap:40px;margin-bottom:18px}
.po-sheet .more{border-top:1px solid #000;padding:6px 14px;text-align:right}
.po-sheet .sig{margin-top:6px;border:1px solid #000;border-radius:8px;height:132px;display:grid;grid-template-columns:repeat(3,1fr);gap:64px;align-items:end;padding:0 30px 16px;text-align:center}
.po-sheet .sig div{border-top:1px solid #000;padding-top:4px}
.po-sheet .stamp{position:absolute;top:46%;left:50%;transform:translate(-50%,-50%) rotate(-16deg);font-size:56px;font-weight:700;color:#b91c1c;opacity:.17;border:5px solid;padding:0 24px;border-radius:12px;white-space:nowrap}
`;
/** ส่งให้ printPaper — แต่ละแผ่นมีขอบในตัวแล้ว · สูง 296.5mm กันปัดเศษจนมีหน้าว่างแถมมา */
export const PO_PRINT_CSS = '@page{size:A4 portrait;margin:0} .po-sheet{width:210mm!important;height:296.5mm!important;break-after:page}.po-sheet:last-child{break-after:auto}';
const STAMP = { draft: 'ฉบับร่าง', cancelled: 'ยกเลิก' };

const dmy = (iso) => String(iso || '').split('-').reverse().join('/');
/** จำนวนตัวอักษรที่กินความกว้างจริง — สระบน/ล่างและวรรณยุกต์ไทยไม่กิน */
const width = (s) => String(s).replace(/[\u0e31\u0e34-\u0e3a\u0e47-\u0e4e]/g, '').length;
const rowsOf = (text, perRow) => Math.max(1, Math.ceil(width(text) / perRow));

// ความสูงของตาราง (px) ที่ใส่รายการได้ต่อแผ่น — หน้าสุดท้ายเสียที่ให้ยอดรวมกับช่องเซ็น
const LINE = 20.5;
const lineHeight = (l) => 8 + LINE * rowsOf(l.name, 36) + 17 * (Number(toNum(l.conv) !== 1) + Number(Boolean(l.vcode)));
function paginate(po, setting) {
  const v = po.vendor || {};
  // ชื่อ/ที่อยู่ยาวดันตารางให้เตี้ยลง
  const head = 23 * Math.max(0, rowsOf(`${v.name} ${v.branch}`, 52) + rowsOf(v.address || '', 52) - 3) + 22 * Math.max(0, rowsOf(setting.address || '', 52) - 2)
    + 21 * (rowsOf(po.shipAddress || '', 48) - 1);
  const foot = 21 * Math.max(0, rowsOf(po.note || '', 48) + (setting.terms ? rowsOf(setting.terms, 52) : 0) - 1);
  const full = 750 - head; const last = 480 - head - foot;
  const pages = [[]]; let used = 0;
  po.lines.forEach((l, i) => {
    const h = lineHeight(l);
    if (used + h > full && pages[pages.length - 1].length) { pages.push([]); used = 0; }
    pages[pages.length - 1].push({ l, no: i + 1 }); used += h;
  });
  if (used > last) {      // ยอดรวมลงหน้านี้ไม่พอ — ยกรายการท้าย ๆ ไปหน้าใหม่ด้วย จะได้ไม่มีหน้าที่มีแต่ยอดรวม
    const cur = pages[pages.length - 1]; const next = [];
    while (used > last && cur.length > 1) { const x = cur.pop(); next.unshift(x); used -= lineHeight(x.l); if (next.length >= 3 && used <= full) break; }
    if (next.length) pages.push(next);
  }
  return pages;
}

const PoPaper = forwardRef(function PoPaper({ po, setting }, ref) {
  // จอแคบกว่าแผ่นกระดาษ = ย่อให้พอดี แต่ไม่ต่ำกว่า 70% (เล็กกว่านั้นอ่านไม่ออก เลื่อนข้างดูแทน)
  const box = useRef(null);
  const [zoom, setZoom] = useState(1);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setZoom(Math.min(1, Math.max(0.7, e.contentRect.width / 794))));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);
  const pages = paginate(po, setting);
  return (
    <div ref={box}><div style={{ zoom }}>
      <div ref={ref} data-no-table-enhance>
        <style dangerouslySetInnerHTML={{ __html: CSS }} />
        {pages.map((rows, i) => <Sheet key={i} po={po} setting={setting} rows={rows} page={i + 1} pages={pages.length} />)}
      </div>
    </div></div>
  );
});
export default PoPaper;

function Sheet({ po, setting, rows, page, pages }) {
  const v = po.vendor || {};
  const c = calcPo(po);
  return (
    <div className="po-sheet">
      {STAMP[po.status] && <div className="stamp">{STAMP[po.status]}</div>}
      <div className="pg">หน้า : {page}{pages > 1 && `/${pages}`}</div>
      <div className="top">
        <img src="/narai-pizzeria-logo.png" alt="NARAI PIZZERIA" />
        <div className="us"><b>{setting.name}</b>{setting.address && <div>{setting.address}</div>}{setting.phone && <div>โทร. {setting.phone}</div>}{setting.taxId && <div>เลขประจำตัวผู้เสียภาษีอากร {setting.taxId}</div>}</div>
        <div className="ttl"><div>PURCHASE ORDER</div><div>ใบสั่งซื้อ</div></div>
      </div>
      <div className="ship">
        <div><span>รหัส</span>{v.code}{v.taxId && <><span> </span><span>เลขประจำตัวผู้เสียภาษีอากร</span>{v.taxId}</>}</div>
        <div><span>สถานที่จัดส่ง</span>{po.shipAddress || po.shipTo}</div>
      </div>
      <div className="two">
        <div className="box ven"><div>ชื่อ</div>
          <div><div>{v.name || 'ยังไม่ได้เลือกบริษัท'}{v.branch && ` (${v.branch})`}</div><div>{v.address}</div>
            {(v.phone || v.contact) && <div>{v.phone && `Tel ${v.phone}`}{v.contact && ` ติดต่อ ${v.contact}`}</div>}</div></div>
        <div className="box ref">
          <div>เลขที่<small>No</small></div><div>{po.no || 'ออกให้ตอนบันทึก'}</div>
          <div>วันที่<small>Date</small></div><div>{dmy(po.date)}</div>
          <div>กำหนดส่ง</div><div>{dmy(po.due)}</div>
          <div>Ref No.</div><div>{po.rev ? `แก้ไขครั้งที่ ${po.rev}` : ''}</div>
        </div>
      </div>
      <div className="main">
        <div className="tb"><table>
          <colgroup><col style={{ width: '7.7%' }} /><col style={{ width: '49.3%' }} /><col style={{ width: '10.5%' }} /><col style={{ width: '11.5%' }} /><col style={{ width: '8.5%' }} /><col /></colgroup>
          <thead><tr><th>No.</th><th>รายละเอียดสินค้า<small>Description</small></th><th>จำนวน<small>Quantity</small></th><th>หน่วยละ<small>Unit</small></th><th>ลด<small>Discount</small></th><th>จำนวนเงิน<small>Amount</small></th></tr></thead>
          <tbody>
            {rows.map(({ l, no }) => (
              <tr key={l.key}>
                <td className="c">{no}</td>
                <td><div className="it"><span>{l.code}</span><span>{l.name}{toNum(l.conv) !== 1 && <small>1 {l.unit} = {qtyText(l.conv)} {l.stockUnit}</small>}{l.vcode && <small>รหัสผู้ขาย {l.vcode}</small>}</span></div></td>
                <td className="c">{qtyText(l.qty)} {l.unit}{isAdjusted(l) && <div style={{ fontSize: 12 }}>สโตร์แก้ {qtyText(l.storeQty)}</div>}</td>
                <td className="r">{priceText(l.price)}</td><td className="r">{money(l.disc)}</td><td className="r">{money(lineAmount(l))}</td>
              </tr>
            ))}
            <tr className="fill"><td /><td /><td /><td /><td /><td /></tr>
          </tbody>
        </table></div>
        {page < pages ? <div className="more">มีต่อหน้า {page + 1}</div> : (
          <div className="sum">
            <div>
              <div className="cnt"><span>รวม {po.lines.length} รายการ</span><span>วิธีการชำระเงิน {toNum(po.creditDays) ? `${qtyText(po.creditDays)} วัน` : 'เงินสด'}</span></div>
              <div>({bahtText(c.total)})</div>
              <div>หมายเหตุ {po.note}</div>
              {setting.terms && <div>{setting.terms}</div>}
            </div>
            <div><span>รวม/TOTAL</span>{toNum(po.disc) > 0 && <span>ส่วนลด</span>}<span>ภาษีมูลค่าเพิ่ม {po.vat === 'none' ? '0%' : '7%'}</span><span>ยอดรวม/GRAND TOTAL</span></div>
            {/* ราคารวม VAT แล้ว: แยกฐานภาษีออกมา ให้ รวม + ภาษี = ยอดรวม เหมือนใบเดิม */}
            <div className="r"><span>{money(po.vat === 'in' ? c.base + toNum(po.disc) : c.sub)}</span>{toNum(po.disc) > 0 && <span>-{money(po.disc)}</span>}<span>{money(c.vat)}</span><span>{money(c.total)}</span></div>
          </div>
        )}
      </div>
      {page === pages && <div className="sig"><div>อนุมัติโดย</div><div>วันที่</div><div>ผู้รับมอบอำนาจ</div></div>}
    </div>
  );
}
