import React, { forwardRef } from 'react';
import { bahtText, calcPo, calcStore, hasAdjusted, hasAsk, isAdjusted, lineAmount, toNum } from '../../lib/purchaseCalc.mjs';
import { dateLabel } from '../../lib/thaiDate';
import { money, priceText, qtyText } from './ui';

/*
 * ตัวใบสั่งซื้อที่ส่งให้ผู้ขาย — หน้าจอกับกระดาษใช้ element ชุดเดียวกัน
 * สไตล์อยู่ในไฟล์นี้ทั้งหมด (ไม่ใช้ Tailwind) เพราะตอนพิมพ์ยกไปวางในกรอบเปล่าที่ไม่มี CSS ของเว็บ
 */
export const PAPER_CSS = `
.po-paper{position:relative;min-width:560px;padding:32px 34px;background:#fff;color:#111;font:13px/1.5 'Noto Sans Thai',Inter,'Segoe UI',Tahoma,sans-serif;overflow-wrap:anywhere}
.po-paper *{box-sizing:border-box}
.po-paper h2{margin:0;font-size:21px;font-weight:700;line-height:1.3;text-align:right}
.po-paper h3{margin:0;font-size:15.5px;font-weight:700}
.po-paper .two{display:grid;grid-template-columns:1.35fr 1fr;gap:20px;padding:13px 0}
.po-paper .hd{border-bottom:2px solid #111;padding-top:0}
.po-paper dl{display:grid;grid-template-columns:auto 1fr;gap:2px 12px;margin:0;align-content:start}
.po-paper dt{color:#555}.po-paper dd{margin:0;text-align:right}
.po-paper table{width:100%;border-collapse:collapse;font:inherit}
.po-paper th{background:#eee;padding:6px 7px;font-size:12.5px;font-weight:600;border:1px solid #bbb;text-align:center;white-space:nowrap}
.po-paper td{padding:6px 7px;border:1px solid #ccc;vertical-align:top}
.po-paper tr{break-inside:avoid}
.po-paper .r{text-align:right}.po-paper .c{text-align:center}.po-paper .n{white-space:nowrap}
.po-paper .sq{background:#eaf5fc}
.po-paper .keep{break-inside:avoid}
.po-paper .sum{display:grid;grid-template-columns:1fr auto;gap:3px 12px;align-content:start}
.po-paper .sum b{font-size:15.5px;border-top:1px solid #111;border-bottom:3px double #111;padding:3px 0}
.po-paper .sig{display:grid;grid-template-columns:repeat(3,1fr);gap:26px;padding-top:56px;text-align:center}
.po-paper .sig div{border-top:1px dotted #555;padding-top:5px}
.po-paper .stamp{position:absolute;top:44%;left:50%;transform:translate(-50%,-50%) rotate(-16deg);font-size:52px;font-weight:700;color:#b91c1c;opacity:.17;border:5px solid;padding:0 24px;border-radius:12px;white-space:nowrap;pointer-events:none}
`;
const STAMP = { draft: 'ฉบับร่าง', wait: 'รออนุมัติ', cancelled: 'ยกเลิก' };

const PoPaper = forwardRef(function PoPaper({ po, setting }, ref) {
  const v = po.vendor || {};
  const c = calcPo(po);
  const lineDisc = po.lines.some((l) => toNum(l.disc));
  const store = hasAdjusted(po) || hasAsk(po);
  return (
    <div ref={ref}>
      <style dangerouslySetInnerHTML={{ __html: PAPER_CSS }} />
      <div className="po-paper" data-no-table-enhance>
        {STAMP[po.status] && <div className="stamp">{STAMP[po.status]}</div>}
        <div className="two hd">
          <div>
            <h3>{setting.name}</h3>
            {setting.address && <div>{setting.address}</div>}
            {setting.taxId && <div>เลขประจำตัวผู้เสียภาษี {setting.taxId}</div>}
            {setting.phone && <div>โทร {setting.phone}</div>}
          </div>
          <div><h2>ใบสั่งซื้อ</h2><div className="r">Purchase Order</div></div>
        </div>
        <div className="two">
          <div>
            <b>ผู้ขาย</b>
            {v.name ? (
              <>
                <div><b>{v.name}</b>{v.branch ? ` (${v.branch})` : ''}</div>
                {v.address && <div>{v.address}</div>}
                {v.taxId && <div>เลขประจำตัวผู้เสียภาษี {v.taxId}</div>}
                {(v.contact || v.phone) && <div>ติดต่อ {[v.contact, v.phone].filter(Boolean).join(' โทร ')}</div>}
              </>
            ) : <div>ยังไม่ได้เลือกบริษัท</div>}
          </div>
          <dl>
            <dt>เลขที่</dt><dd><b>{po.no || 'ออกให้ตอนบันทึก'}</b>{po.rev ? ` แก้ไขครั้งที่ ${po.rev}` : ''}</dd>
            <dt>วันที่</dt><dd>{dateLabel(po.date)}</dd>
            <dt>กำหนดส่ง</dt><dd>{dateLabel(po.due)}</dd>
            <dt>ส่งที่</dt><dd>{po.shipTo}</dd>
            <dt>เครดิต</dt><dd>{toNum(po.creditDays) ? `${qtyText(po.creditDays)} วัน` : 'เงินสด'}</dd>
          </dl>
        </div>
        <table>
          <thead>
            <tr>
              <th>#</th><th>รหัส</th><th>รายการ</th><th>{store ? 'ออฟฟิศสั่ง' : 'จำนวน'}</th>{store && <th>สโตร์แก้</th>}
              <th>หน่วย</th><th>ราคา</th>{lineDisc && <th>ส่วนลด</th>}<th>รวม</th>
            </tr>
          </thead>
          <tbody>
            {po.lines.map((l, i) => (
              <tr key={l.key}>
                <td className="c">{i + 1}</td>
                <td className="n">{l.code}{l.vcode && <div>{l.vcode}</div>}</td>
                <td>{l.name}{toNum(l.conv) !== 1 && <div>1 {l.unit} = {qtyText(l.conv)} {l.stockUnit}</div>}</td>
                <td className="r n">{qtyText(l.qty)}</td>
                {store && (
                  <td className="r sq">
                    {isAdjusted(l) ? <b>{qtyText(l.storeQty)}</b> : l.askQty == null && '-'}
                    {l.askQty != null && <div>ขอ {qtyText(l.askQty)}<br />รออนุมัติ</div>}
                  </td>
                )}
                <td className="c">{l.unit}</td>
                <td className="r n">{priceText(l.price)}</td>
                {lineDisc && <td className="r n">{toNum(l.disc) ? money(l.disc) : ''}</td>}
                <td className="r n">{money(lineAmount(l))}</td>
              </tr>
            ))}
            {!po.lines.length && <tr><td colSpan={9} className="c">ยังไม่มีรายการ</td></tr>}
          </tbody>
        </table>
        <div className="keep">
          <div className="two">
            <div>
              <div>({bahtText(c.total)})</div>
              {po.note && <div><b>หมายเหตุ</b> {po.note}</div>}
              {setting.terms && <div>{setting.terms}</div>}
            </div>
            <div className="sum">
              <span>รวมเงิน</span><span className="r">{money(c.sub)}</span>
              {toNum(po.disc) > 0 && <><span>ส่วนลดท้ายใบ</span><span className="r">{money(po.disc)}</span></>}
              {po.vat !== 'none' && (
                <><span>มูลค่าก่อน VAT</span><span className="r">{money(c.base)}</span><span>VAT 7%</span><span className="r">{money(c.vat)}</span></>
              )}
              <b>ยอดสุทธิ</b><b className="r">{money(c.total)}</b>
              {hasAdjusted(po) && <><span>ยอดตามที่สโตร์แก้</span><span className="r">{money(calcStore(po).total)}</span></>}
            </div>
          </div>
          <div className="sig">
            <div>ผู้จัดทำ{po.createdBy && <><br />{po.createdBy}</>}</div>
            <div>ผู้อนุมัติ{po.approvedBy && <><br />{po.approvedBy}</>}</div>
            <div>ผู้ขายรับทราบ</div>
          </div>
        </div>
      </div>
    </div>
  );
});
export default PoPaper;

/** พิมพ์ / บันทึกเป็น PDF — วางใบลงกรอบเปล่าแล้วสั่งพิมพ์เฉพาะกรอบนั้น ใบยาวกี่หน้าก็ออกครบ */
export async function printPaper(el, title) {
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;left:-9999px;top:0;width:794px;height:1123px;border:0';
  frame.setAttribute('aria-hidden', 'true');
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  doc.open();
  doc.write(`<!doctype html><html lang="th"><head><meta charset="utf-8">
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+Thai:wght@400;600;700&display=swap">
    <style>@page{size:A4 portrait;margin:12mm}body{margin:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}
    body .po-paper{min-width:0;padding:0 1px}</style></head><body>${el.innerHTML}</body></html>`);
  doc.close();
  doc.title = title;
  // ฟอนต์ไทยต้องมาก่อน ไม่งั้นกระดาษออกมาเป็นฟอนต์สำรอง — เน็ตช้าหรือโหลดไม่ได้ก็ไม่รอเกิน 3 วิ
  const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
  await Promise.race([new Promise((r) => { if (doc.readyState === 'complete') r(); else frame.contentWindow.addEventListener('load', r, { once: true }); }), wait(3000)]);
  await Promise.race([doc.fonts?.ready, wait(3000)]);
  // ชื่อไฟล์ PDF เบราว์เซอร์บางตัวเอาจากชื่อหน้าหลัก
  const was = document.title;
  document.title = title;
  frame.contentWindow.focus();
  frame.contentWindow.print();
  document.title = was;
  setTimeout(() => frame.remove(), 60000);
}
