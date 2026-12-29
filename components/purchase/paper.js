/*
 * กระดาษที่พิมพ์ในเมนูใบสั่งซื้อ — หน้าจอกับกระดาษใช้ element ชุดเดียวกัน
 * สไตล์ของกระดาษไม่ใช้ Tailwind เพราะตอนพิมพ์ยกไปวางในกรอบเปล่าที่ไม่มี CSS ของเว็บ
 */

/** สไตล์ของใบรับของ (ใบ PO มีของตัวเองใน PoPaper.jsx) */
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
.po-paper .sig{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:26px;padding-top:56px;text-align:center}
.po-paper .sig div{border-top:1px dotted #555;padding-top:5px}
.po-paper .stamp{position:absolute;top:44%;left:50%;transform:translate(-50%,-50%) rotate(-16deg);font-size:52px;font-weight:700;color:#b91c1c;opacity:.17;border:5px solid;padding:0 24px;border-radius:12px;white-space:nowrap;pointer-events:none}
`;

/** ใบที่ปล่อยให้เบราว์เซอร์ตัดหน้าเอง — ใบที่จัดหน้ามาครบแล้วส่ง css ของตัวเองมาแทน */
const PAGE_CSS = '@page{size:A4 portrait;margin:12mm} body .po-paper{min-width:0;padding:0 1px}';

/** พิมพ์ / บันทึกเป็น PDF — วางใบลงกรอบเปล่าแล้วสั่งพิมพ์เฉพาะกรอบนั้น ใบยาวกี่หน้าก็ออกครบ */
export async function printPaper(el, title, { css = PAGE_CSS } = {}) {
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;left:-9999px;top:0;width:794px;height:1123px;border:0';
  frame.setAttribute('aria-hidden', 'true');
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  doc.open();
  doc.write(`<!doctype html><html lang="th"><head><meta charset="utf-8">
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+Thai:wght@400;600;700&display=swap">
    <style>${css} body{margin:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}</style></head><body>${el.innerHTML}</body></html>`);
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
