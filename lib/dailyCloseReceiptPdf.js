// ── ใบปิดรายวันแบบใบเสร็จยาว (PDF กว้าง 80mm) — หน้า ACC › ใบปิดรายวัน ──
// สรุปยอด → ทุกบิลเรียงตามเลขบิล (รวมบิลยกเลิก) → ยอดขายแยกรายการอาหารตามหมวด
// วาดบรรทัดลง canvas เอง (ตำแหน่งตัวอักษรแน่นอน) แล้วห่อเป็นไฟล์ PDF เอง ไม่ต้องพึ่งไลบรารี PDF
//
// ยกมาจากใบปิดยอดของ HumLaiPOS (Narai-IT/HumLai-pos src/utils/dailyCloseReceiptPdf.js)
// ให้ใบจากออฟฟิศหน้าตาเดียวกับที่ร้านพิมพ์ — ที่ต่างคือ
//   · ไม่อ่านผังโต๊ะของเครื่อง POS (ประเภทโต๊ะคิดมาแล้วใน lib/dailyCloseReport.js)
//   · รายการที่ยกเลิกในบิล (void ของ NaraiPos) ขีดฆ่า · ส่วนลดของบิลแสดงชื่อรายการส่วนลด
//   · มี renderCloseReceiptPages ไว้โชว์ตัวอย่างบนจอก่อนดาวน์โหลด
// ⚠️ ไฟล์นี้ใช้จากหน้าเว็บเท่านั้น (ใช้ canvas/document)

const money2 = (n) => (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const sum = (arr, f) => arr.reduce((s, x) => s + (Number(f(x)) || 0), 0);

// ── ประเภทโต๊ะ: ตามโซนที่ตั้งในผังโต๊ะของสาขา · ไม่เจอในผัง = เดาจากชื่อโต๊ะ ──
// โซน VIP นับเป็นทานที่ร้าน · ใบปิดยอดที่พิมพ์ออกเครื่องใช้ชุดเดียวกัน (zoneSummary)
export const ZONES = [
  { key: 'DineIn', label: 'ทานที่ร้าน' },
  { key: 'Takehome', label: 'ห่อกลับบ้าน' },
  { key: 'Delivery', label: 'เดลิเวอรี่' },
  { key: 'Other', label: 'ไม่ระบุโต๊ะ' }
];
const zoneLabel = (k) => (ZONES.find(z => z.key === k) || ZONES[ZONES.length - 1]).label;
// [{ zone, total }] → [{ key, label, count, amount }] · ทานที่ร้าน/ห่อกลับบ้าน/เดลิเวอรี่ ขึ้นเสมอ · ไม่ระบุโต๊ะ ขึ้นเฉพาะเมื่อมี
export const zoneSummary = (bills) => ZONES.map(z => {
  const list = bills.filter(b => b.zone === z.key);
  return { key: z.key, label: z.label, count: list.length, amount: Math.round(sum(list, b => b.total) * 100) / 100 };
}).filter(z => z.key !== 'Other' || z.count > 0);

// เลขบิล → ลำดับ (UHC-261215-#031 → 31) ใช้เรียงบิล · ตัวนำหน้าต่างกัน (หลายสาขา/หลายวัน) เรียงตามตัวนำหน้าก่อน
const billSeq = (no) => { const m = /(\d+)\s*$/.exec(String(no || '')); return m ? parseInt(m[1], 10) : Infinity; };
export const sortByBillNo = (list) => [...list].sort((a, b) => {
  const pa = String(a.orderNumber).replace(/\d+\s*$/, ''), pb = String(b.orderNumber).replace(/\d+\s*$/, '');
  return pa === pb ? billSeq(a.orderNumber) - billSeq(b.orderNumber) : pa.localeCompare(pb);
});

// r = { shopName, taxId, posId, branchLabel, dateLabel, printedAt, printedBy, vatRate, vatable, vat,
//       bills: [{ orderNumber, time, tableNo, zone, paymentMethod, items:[{name,qty,price,options,void}], discounts:[{name,amount}], subtotal, total,
//                 cancelled, cancel:{at,by,reason}|null, edits:[{no,oldTotal,newTotal}] }],
//       categories: [{ name, items:[{name,qty,revenue}] }] }
// คืนเป็นก้อน (หัวรายงาน / แต่ละบิล / ท้ายรายงาน) ก้อนละหลายบรรทัด — ตัดหน้า PDF ระหว่างก้อนได้ ไม่ตัดกลางบิล
// บรรทัด: { l, r, b, size, align, strike, indent, muted, tag } · { hr } · { hr2 } · { sec } · { stamp } · { gap }
export const closeReceiptBlocks = (r) => {
  const row = (l, rt = '', o = {}) => ({ l, r: rt, ...o });
  const live = r.bills.filter(b => !b.cancelled);
  const dead = r.bills.filter(b => b.cancelled);
  const total = sum(live, b => b.total);
  const discount = sum(live, b => Math.max(0, b.subtotal - b.total));
  const charges = sum(live, b => Math.max(0, b.total - b.subtotal));
  const pays = new Map();
  live.forEach(b => { const k = b.paymentMethod || 'ไม่ระบุ'; const g = pays.get(k) || { k, n: 0, amt: 0 }; g.n += 1; g.amt += b.total; pays.set(k, g); });
  const zones = zoneSummary(live);
  const nums = r.bills.map(b => b.orderNumber);

  const head = [
    row(r.shopName, '', { align: 'c', b: true, size: 16 }),
    ...(r.branchLabel || r.taxId ? [row([r.branchLabel ? `สาขา ${r.branchLabel}` : '', r.taxId ? `เลขผู้เสียภาษี ${r.taxId}` : ''].filter(Boolean).join(' · '), '', { align: 'c', size: 10, muted: true })] : []),
    ...(r.posId ? [row(`POS ID: ${r.posId}`, '', { align: 'c', size: 10, muted: true })] : []),
    { hr: true },
    row('รายงานปิดยอดประจำวัน', '', { align: 'c', b: true, size: 14 }),
    row('DAILY CLOSE REPORT', '', { align: 'c', size: 10, muted: true }),
    { hr: true },
    row('วันที่ขาย', r.dateLabel), row('สาขา', r.branchLabel || 'ทุกสาขา'), row('พิมพ์เมื่อ', r.printedAt),
    ...(r.printedBy ? [row('ผู้พิมพ์', r.printedBy)] : []),
    { sec: 'สรุปยอด' },
    row('จำนวนบิล', `${live.length} บิล`),
    row('ยอดขายรวม', money2(total), { b: true }),
    row('ส่วนลด', money2(discount)),
    ...(charges > 0.005 ? [row('ค่าบริการ/ภาษีบวกเพิ่ม', money2(charges))] : []),
    row('มูลค่าสินค้าเสียภาษี', money2(r.vatable)),
    row(`ภาษีมูลค่าเพิ่ม ${r.vatRate}%`, money2(r.vat)),
    row(`บิลยกเลิก ${dead.length} บิล`, money2(sum(dead, b => b.total))),
    ...(nums.length ? [row('เลขบิล', `${nums[0]} – ${String(nums[nums.length - 1]).replace(/^.*-(#?\d+)$/, '$1')}`)] : []),
    { hr: true },
    row('ช่องทางชำระเงิน', '', { b: true }),
    ...[...pays.values()].sort((a, b) => b.amt - a.amt).map(p => row(`${p.k} (${p.n})`, money2(p.amt))),
    { hr: true },
    row('แยกตามประเภทโต๊ะ', '', { b: true }),
    ...zones.map(z => row(`${z.label} (${z.count} บิล)`, money2(z.amount))),
    { sec: 'รายการบิล (เรียงตามเลขบิล)' },
    ...(r.bills.length ? [] : [row('— ไม่มีบิล —', '', { align: 'c', muted: true })])
  ];

  const billBlocks = r.bills.map((b, i) => {
    const x = !!b.cancelled;
    return [
      ...(i ? [{ hr: true }] : []),
      row(b.orderNumber, b.time, { b: true, size: 13 }),
      row(b.tableNo ? `โต๊ะ ${b.tableNo}` : 'ไม่ระบุโต๊ะ', zoneLabel(b.zone), { tag: true }),
      ...(x ? [{ stamp: '*** บิลยกเลิก ***' }] : []),
      ...b.items.flatMap(it => [
        row(`${it.qty > 1 ? `${it.qty}x ` : ''}${it.name}${it.void ? ' (ยกเลิก)' : ''}`, money2(it.price), { strike: x || it.void, muted: x || it.void }),
        ...(it.options && it.options.length ? [row(it.options.join(', '), '', { size: 10, muted: true, indent: 10 })] : [])
      ]),
      ...(b.discounts || []).map(d => row(d.name || 'ส่วนลด', `-${money2(d.amount)}`, { strike: x })),
      ...(!(b.discounts || []).length && b.subtotal - b.total > 0.005 ? [row('ส่วนลด', `-${money2(b.subtotal - b.total)}`, { strike: x })] : []),
      ...(b.total - b.subtotal > 0.005 ? [row('ค่าบริการ/ภาษี', `+${money2(b.total - b.subtotal)}`, { strike: x })] : []),
      row('รวม', money2(b.total), { b: true, strike: x }),
      row('ชำระ', b.paymentMethod || '—'),
      ...(b.edits || []).map(e => row(`✎ แก้ไขครั้งที่ ${e.no} · ${money2(e.oldTotal)} → ${money2(e.newTotal)}`, '', { size: 10, muted: true })),
      ...(x ? [
        ...(b.cancel ? [row(`ยกเลิก ${b.cancel.at}${b.cancel.by ? ` โดย ${b.cancel.by}` : ''}`, '', { size: 10 }), row(`หมายเหตุ: ${b.cancel.reason || '—'}`, '', { size: 10 })] : []),
        row('ไม่นับรวมยอดขาย', '', { size: 10, b: true })
      ] : [])
    ];
  });

  const itemsQty = sum(r.categories, c => sum(c.items, i => i.qty));
  const tail = [
    { hr2: true },
    row(`รวม ${live.length} บิล`, money2(total), { b: true }),
    row(`ยกเลิก ${dead.length} บิล (ไม่นับ)`, money2(sum(dead, b => b.total))),
    { sec: 'ยอดขายแยกรายการอาหาร' },
    ...r.categories.flatMap((c, i) => [
      ...(i ? [{ gap: 4 }] : []),
      row(`${c.name} (${sum(c.items, it => it.qty)})`, money2(sum(c.items, it => it.revenue)), { b: true }),
      ...c.items.map(it => row(`${it.qty}x ${it.name}`, money2(it.revenue), { indent: 8 }))
    ]),
    { hr: true },
    row(`รวมรายการอาหาร ${itemsQty} รายการ`, money2(sum(r.categories, c => sum(c.items, i => i.revenue))), { b: true }),
    { gap: 22 }, row('ผู้ตรวจนับเงิน ________________'),
    { gap: 22 }, row('ผู้จัดการสาขา ________________'),
    { gap: 10 }, row('— จบรายงาน —', '', { align: 'c', size: 10, muted: true })
  ];
  return [head, ...billBlocks, tail];
};

// ── วาดลง canvas ──
const W = 302;           // 80mm ที่ 96dpi
const PAD = 13;
const FONT = "'Kanit','Sarabun','Tahoma','Leelawadee UI','Segoe UI',sans-serif";
const font = (o) => `${o.b ? 700 : 400} ${o.size || 11.5}px ${FONT}`;
const segmenter = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('th', { granularity: 'word' }) : null;
const pieces = (text) => (segmenter ? [...segmenter.segment(text)].map(s => s.segment) : String(text).split(/(\s+)/));
// ตัดคำภาษาไทยให้พอดีความกว้าง
const wrap = (ctx, text, maxW) => {
  const out = []; let cur = '';
  pieces(String(text)).forEach(p => {
    if (!cur || ctx.measureText(cur + p).width <= maxW) { cur += p; return; }
    out.push(cur.trimEnd()); cur = p.trimStart();
  });
  if (cur || !out.length) out.push(cur);
  return out;
};
// วางบรรทัดของก้อนหนึ่ง → คำสั่งวาด + ความสูง
const layout = (ctx, lines) => {
  const ops = []; let y = 0;
  lines.forEach(ln => {
    if (ln.gap) { y += ln.gap; return; }
    if (ln.hr || ln.hr2) { ops.push({ k: ln.hr2 ? 'hr2' : 'hr', y: y + (ln.hr2 ? 6 : 5) }); y += ln.hr2 ? 12 : 10; return; }
    if (ln.sec) { y += 3; ops.push({ k: 'sec', y, text: ln.sec }); y += 25; return; }
    if (ln.stamp) { ops.push({ k: 'stamp', y: y + 2, text: ln.stamp }); y += 25; return; }
    const size = ln.size || 11.5; const lh = Math.round(size * 1.6);
    ctx.font = font(ln);
    const rw = ln.r ? ctx.measureText(ln.r).width + (ln.tag ? 12 : 0) : 0;
    const x0 = PAD + (ln.indent || 0);
    const avail = ln.align === 'c' ? W - PAD * 2 : W - PAD - x0 - (rw ? rw + 8 : 0);
    wrap(ctx, ln.l || '', avail).forEach((t, i) => { ops.push({ k: 'text', y, lh, ln, t, rt: i === 0 ? ln.r : '', x0 }); y += lh; });
  });
  return { ops, h: y };
};
const centered = (ctx, text, y, color) => {
  ctx.fillStyle = color; ctx.font = font({ b: true }); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, W / 2, y); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
};
const draw = (ctx, ops, top) => {
  ops.forEach(o => {
    const y = top + o.y;
    if (o.k === 'hr') { ctx.strokeStyle = '#000'; ctx.lineWidth = 1; ctx.setLineDash([3, 2]); ctx.beginPath(); ctx.moveTo(PAD, y + 0.5); ctx.lineTo(W - PAD, y + 0.5); ctx.stroke(); ctx.setLineDash([]); return; }
    if (o.k === 'hr2') { ctx.fillStyle = '#000'; ctx.fillRect(PAD, y - 1, W - PAD * 2, 2); return; }
    if (o.k === 'sec') { ctx.fillStyle = '#000'; ctx.fillRect(PAD, y, W - PAD * 2, 21); centered(ctx, o.text, y + 11, '#fff'); return; }
    if (o.k === 'stamp') {
      ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5; ctx.strokeRect(PAD + 0.75, y + 0.75, W - PAD * 2 - 1.5, 19);
      centered(ctx, o.text, y + 11, '#000'); return;
    }
    const { ln, lh } = o; const size = ln.size || 11.5;
    const base = y + Math.round(lh / 2 + size * 0.36);
    ctx.font = font(ln); ctx.fillStyle = ln.muted ? '#444' : '#000'; ctx.textBaseline = 'alphabetic';
    const strike = (x, w) => { if (ln.strike) ctx.fillRect(x, base - size * 0.32, w, 1); };
    if (ln.align === 'c') { ctx.textAlign = 'center'; ctx.fillText(o.t, W / 2, base); ctx.textAlign = 'left'; }
    else { ctx.fillText(o.t, o.x0, base); strike(o.x0, ctx.measureText(o.t).width); }
    if (!o.rt) return;
    if (ln.tag) {
      ctx.font = font({ b: true, size: 9.5 }); const tw = ctx.measureText(o.rt).width;
      ctx.strokeStyle = '#000'; ctx.lineWidth = 1; ctx.strokeRect(W - PAD - tw - 10.5, y + (lh - 16) / 2 + 0.5, tw + 10, 16);
      ctx.fillStyle = '#000'; ctx.textBaseline = 'middle'; ctx.fillText(o.rt, W - PAD - tw - 5.5, y + lh / 2 + 1); ctx.textBaseline = 'alphabetic';
    } else {
      const w = ctx.measureText(o.rt).width;
      ctx.fillText(o.rt, W - PAD - w, base); strike(W - PAD - w, w);
    }
  });
};

// ── ไฟล์ PDF ขั้นต่ำ: แต่ละหน้า = รูป JPEG หนึ่งรูปเต็มหน้า ──
const dataUrlBytes = (url) => { const bin = atob(url.split(',')[1]); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; };
const buildPdf = (pages) => {
  const enc = new TextEncoder();
  const parts = []; const offsets = []; let len = 0;
  const push = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
  const obj = (n, body) => { offsets[n] = len; push(`${n} 0 obj\n`); body.forEach(push); push('\nendobj\n'); };
  push('%PDF-1.4\n');
  obj(1, ['<< /Type /Catalog /Pages 2 0 R >>']);
  obj(2, [`<< /Type /Pages /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] /Count ${pages.length} >>`]);
  pages.forEach((p, i) => {
    const n = 3 + i * 3;
    const w = p.wPt.toFixed(2), h = p.hPt.toFixed(2);
    const content = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
    obj(n, [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`]);
    obj(n + 1, [`<< /Length ${content.length} >>\nstream\n${content}\nendstream`]);
    obj(n + 2, [`<< /Type /XObject /Subtype /Image /Width ${p.wPx} /Height ${p.hPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`, p.jpeg, '\nendstream']);
  });
  const xref = len; const count = 3 + pages.length * 3;
  push(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let i = 1; i < count; i++) push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts, { type: 'application/pdf' });
};

// หน้าละไม่เกิน ~1.2 เมตร (ภาพยาวเกินไปเบราว์เซอร์วาดไม่ได้) — ตัดหน้าระหว่างบิลเท่านั้น
const MAX_PAGE_PX = 4500;
const SCALE = 2;
const PX_TO_PT = (80 / 25.4 * 72) / W;

const loadFonts = async () => {
  if (document.fonts && document.fonts.load) {
    await Promise.all([document.fonts.load(`400 12px ${FONT}`, 'ก'), document.fonts.load(`700 12px ${FONT}`, 'ก')]).catch(() => {});
  }
};

// วาดทั้งใบเป็นหน้า ๆ → [{ canvas, wPx, hPx, wPt, hPt }]
const renderCanvases = async (report) => {
  await loadFonts();
  const probe = document.createElement('canvas').getContext('2d');
  const blocks = closeReceiptBlocks(report).map(lines => layout(probe, lines));
  const groups = []; let cur = []; let h = 0;
  blocks.forEach(b => {
    if (cur.length && h + b.h > MAX_PAGE_PX) { groups.push(cur); cur = []; h = 0; }
    cur.push(b); h += b.h;
  });
  if (cur.length) groups.push(cur);

  return groups.map((g, i) => {
    const top = i === 0 ? 15 : 8; const bottom = i === groups.length - 1 ? 15 : 8;
    const hPx = Math.ceil(top + bottom + g.reduce((a, b) => a + b.h, 0));
    const canvas = document.createElement('canvas');
    canvas.width = W * SCALE; canvas.height = hPx * SCALE;
    const ctx = canvas.getContext('2d');
    ctx.scale(SCALE, SCALE);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, hPx);
    let y = top;
    g.forEach(b => { draw(ctx, b.ops, y); y += b.h; });
    return { canvas, wPx: canvas.width, hPx: canvas.height, wPt: W * PX_TO_PT, hPt: hPx * PX_TO_PT };
  });
};

// ตัวอย่างบนจอ: รูป PNG ของแต่ละหน้า (หน้าเดียวกับที่จะได้ใน PDF)
export const renderCloseReceiptPages = async (report) =>
  (await renderCanvases(report)).map(p => p.canvas.toDataURL('image/png'));

// สร้างไฟล์ PDF แล้วดาวน์โหลด · คืน { success, pages, error }
export const downloadCloseReceiptPdf = async (report, filename = 'daily-close.pdf') => {
  try {
    const pages = (await renderCanvases(report)).map(p => ({
      jpeg: dataUrlBytes(p.canvas.toDataURL('image/jpeg', 0.85)), wPx: p.wPx, hPx: p.hPx, wPt: p.wPt, hPt: p.hPt,
    }));
    const url = URL.createObjectURL(buildPdf(pages));
    const a = document.createElement('a');
    a.href = url; a.download = filename; a.style.display = 'none';
    document.body.appendChild(a); a.click();
    setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 30000);
    return { success: true, pages: pages.length };
  } catch (e) {
    return { success: false, error: e.message || String(e) };
  }
};
