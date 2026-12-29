// อ่านรายชื่อผู้ขายจากไฟล์ Excel → รูปแบบของ dbo.po_vendor (หน้า จัดซื้อ › บริษัทผู้ขาย › นำเข้าจาก Excel)
//
// รองรับรายงาน "รายละเอียดผู้ขาย" ของโปรแกรมบัญชี (cd pal-vend) ซึ่งหนึ่งรายใช้สองแถว
//   รหัส | ชื่อ | (ที่อยู่) | รหัสพื้นที่ | โทรศัพท์ | Fax. | เครดิต | วงเงิน | เขต/ประเภท
//        | ที่อยู่ทั้งบรรทัด
// และไฟล์ที่ทำเองซึ่งมีหัวตาราง "รหัส" กับ "ชื่อ" แล้วใส่ที่อยู่ไว้ในแถวเดียวกัน
// rows = ตารางดิบ (array ของ array เป็นข้อความ) — ไฟล์นี้ไม่ผูกกับไลบรารี Excel

const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const HEADS = {
  code: /^รหัส/, name: /^ชื่อ/, address: /^ที่อยู่/, phone: /^(โทร|เบอร์)/, fax: /^(fax|แฟกซ์|โทรสาร)/i, credit: /^เครดิต/,
  type: /ประเภท/, taxId: /ภาษี/, contact: /ติดต่อ/, email: /^(e-?mail|อีเมล)/i,
};

/** เลขนิติบุคคลไทย: 13 หลักขึ้นต้นด้วย 0 และหลักสุดท้ายตรงกับสูตร — กันเบอร์โทรสองเบอร์ติดกันถูกอ่านเป็นเลขภาษี */
export function isCompanyTaxId(d) {
  if (!/^0\d{12}$/.test(d)) return false;
  const sum = [...d.slice(0, 12)].reduce((s, c, i) => s + Number(c) * (13 - i), 0);
  return (11 - (sum % 11)) % 10 === Number(d[12]);
}

/** @returns {{ vendors: Array, skipped: number }} skipped = แถวที่มีรหัสแต่ไม่มีชื่อ */
export function parseVendorRows(rows) {
  const at = rows.findIndex((r) => r.some((c) => HEADS.code.test(clean(c))) && r.some((c) => HEADS.name.test(clean(c))));
  if (at < 0) throw new Error('ไม่พบหัวตารางที่มีคอลัมน์ "รหัส" และ "ชื่อ" ในไฟล์นี้');
  const head = rows[at].map(clean);
  const col = Object.fromEntries(Object.entries(HEADS).map(([k, re]) => [k, head.findIndex((h) => re.test(h))]));
  const raw = [];
  for (const r of rows.slice(at + 1).map((x) => x.map(clean))) {
    const code = r[col.code] || ''; const name = r[col.name] || '';
    if (HEADS.code.test(code) || /^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(code)) continue;      // หัวตารางซ้ำของหน้าใหม่ / วันที่พิมพ์ท้ายรายงาน
    if (code || (name && r.some((v, i) => v && i !== col.name))) raw.push({ r, code, name, extra: [] });
    else if (name && raw.length) raw[raw.length - 1].extra.push(name);                    // แถวที่มีแต่ช่องชื่อ = ที่อยู่ของรายก่อนหน้า
  }
  const get = (x, k) => (col[k] >= 0 ? x.r[col[k]] || '' : '');
  const vendors = raw.filter((x) => x.name).map((x) => {
    let name = x.name; let branch = '';
    const b = /\s*\((สำนักงานใหญ่|สาขา[^)]*)\)/.exec(name);
    if (b) { branch = b[1].trim(); name = clean(name.replace(b[0], ' ')); }
    let address = clean([get(x, 'address'), ...x.extra].join(' '));
    let taxId = get(x, 'taxId').replace(/\D/g, '');
    if (!taxId) {
      taxId = (address.match(/(?<!\d)\d{13}(?!\d)/g) || []).find(isCompanyTaxId) || '';
      if (taxId) address = clean(address.replace(taxId, ' ').replace(/เลข(ประจำตัว|ที่)?ผู้เสียภาษี(อากร)?/, ' '));
    }
    // รายงานบัญชีแยกรหัสพื้นที่ (02) ไว้ช่องก่อนเบอร์โทร บางรายใส่ซ้ำในเบอร์แล้ว
    const area = col.phone > 0 && col.phone - 1 !== col.address ? x.r[col.phone - 1] || '' : '';
    let phone = get(x, 'phone');
    if (phone && /^0\d{0,2}$/.test(area) && !phone.startsWith('0')) phone = `${area}-${phone}`;
    const fax = get(x, 'fax');
    if (fax) phone = clean(`${phone} Fax ${fax}`);      // ใบ PO พิมพ์ต่อจากคำว่า Tel
    return {
      code: x.code, name, branch, address, phone, taxId: taxId.length === 13 ? taxId : '', contact: get(x, 'contact'), email: get(x, 'email'),
      creditDays: Number(/\d+/.exec(get(x, 'credit'))?.[0] || 0), type: get(x, 'type'), note: '',
    };
  });
  return { vendors, skipped: raw.length - vendors.length };
}
