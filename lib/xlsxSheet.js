import * as XLSX from 'xlsx-js-style';

// หัวตาราง/แถวรวมของไฟล์ Excel หน้า ACC › ตรวจรายการโอนเงิน (ทั้งแท็บรายการสลิปและกระทบยอดกับธนาคาร)
export const HEAD_STYLE = {
  font: { name: 'Tahoma', sz: 11, bold: true, color: { rgb: 'FFFFFF' } },
  fill: { patternType: 'solid', fgColor: { rgb: 'B45309' } }, // amber-700
};
export const TOTAL_STYLE = { font: { name: 'Tahoma', sz: 11, bold: true }, fill: { patternType: 'solid', fgColor: { rgb: 'FEF3C7' } } };

/** แถวแรกเป็นหัวตาราง · money = คอลัมน์เงิน (ใส่รูปแบบ #,##0.00) · total = แถวสุดท้ายเป็นแถวรวม */
export function addSheet(wb, name, aoa, cols, { money: moneyCols = [], total = false } = {}) {
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = cols.map(wch => ({ wch }));
  // ตัวกรองไม่คลุมแถวรวม (เรียงข้อมูลแล้วแถวรวมจะได้ไม่ถูกย้ายไปกลางตาราง)
  ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(aoa.length - (total ? 2 : 1), 0), c: aoa[0].length - 1 } }) };
  for (let r = 0; r < aoa.length; r++) {
    for (let c = 0; c < aoa[0].length; c++) {
      const cell = ws[XLSX.utils.encode_cell({ r, c })];
      if (!cell) continue;
      if (r === 0) cell.s = HEAD_STYLE;
      else if (total && r === aoa.length - 1) cell.s = TOTAL_STYLE;
      if (r > 0 && moneyCols.includes(c) && typeof cell.v === 'number') cell.z = '#,##0.00';
    }
  }
  XLSX.utils.book_append_sheet(wb, ws, name);
}
