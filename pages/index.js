import Head from 'next/head';
import { useState, useEffect, useMemo, useRef } from 'react';
import { 
  LayoutDashboard, 
  TrendingUp, 
  DollarSign, 
  Users, 
  Receipt, 
  Menu, 
  X, 
  Download, 
  Search, 
  ChevronLeft, 
  ChevronRight, 
  ChevronDown,
  Folder,
  ShoppingBag,
  CreditCard,
  Building2,
  Calendar,
  Layers,
  ArrowRightLeft,
  Banknote,
  Eye,
  CheckCircle,
  XCircle,
  HelpCircle,
  Filter,
  PackageSearch,
  BarChart3,
  AlertTriangle,
  ClipboardList,
  FileText,
  PackageOpen,
  Fingerprint,
  Wallet,
  Store,
  Settings,
  UserCog,
  LogOut,
  KeyRound,
  Lock,
  Loader2,
  Truck,
  ExternalLink,
  Coins,
  Trash2,
  Printer,
  ChefHat
} from 'lucide-react';
import StockList from '../components/StockList';
import StockTotalList from '../components/StockTotalList';
import StockUsagePerHead from '../components/StockUsagePerHead';
import MonthEndList from '../components/MonthEndList';
import ScrapReport from '../components/ScrapReport';
import EmployeeList from '../components/EmployeeList';
import Attendance from '../components/Attendance';
import BranchList from '../components/BranchList';
import BranchUserList from '../components/BranchUserList';
import SalaryReport from '../components/SalaryReport';
import UniformReport from '../components/UniformReport';
import OtherExpense from '../components/OtherExpense';
import BranchSupReport from '../components/BranchSupReport';
import TaxInvoice from '../components/TaxInvoice';
import MemberLookup from '../components/MemberLookup';
import TransferCheck from '../components/TransferCheck';
import DailyClose from '../components/DailyClose';
import BranchFoodCost from '../components/BranchFoodCost';
import DashboardCostSummary from '../components/DashboardCostSummary';
import CostDrillModal from '../components/CostDrillModal';
import QcRdMenu from '../components/QcRdMenu';
import QcRdItems from '../components/QcRdItems';
import QcRdProduction from '../components/QcRdProduction';
import QcRdChickenPlan from '../components/QcRdChickenPlan';
import QcRdPrepWaste from '../components/QcRdPrepWaste';
import AiNarai from '../components/AiNarai';
import PlanList from '../components/PlanList';
import BranchRequisition from '../components/BranchRequisition';
import PurchaseOrder from '../components/PurchaseOrder';
import Franchise from '../components/Franchise';
import LoginPage from '../components/LoginPage';
import UserList from '../components/UserList';
import ChangePasswordModal from '../components/ChangePasswordModal';
import { MENU_GROUPS, MENU_LABELS, ROLE_ADMIN, firstAllowedMenu, hasPerm } from '../lib/permissions';
import { FALLBACK_BRANCHES } from '../lib/branches';
import { isIncludedBranch } from '../lib/excludedBranches';
// กติกาตัดบิลชุดเดียวกับยอดขายในหน้ารายละเอียดค่าแรง (ดูสแกนหน้า) — แก้ที่ lib/salesRules.js ที่เดียว
import { EXCLUDE_TABLES, EXCLUDE_TABLE_NAME, lumpSumBillChecker, applyVoucher1, tableOrderType } from '../lib/salesRules';
import { detailKind, DETAIL_KIND_LABEL, hhmmOf, inTimeRange } from '../lib/prepWasteReport';
import {
  OPEN_DATE_BUFFER_DAYS, addDaysStr, dateFromRow, fetchChunkJson, getChunks, normalizeArray,
  timeFromRow, timeWindowCheck, rangeLabel, TIME_MODES, TIME_ALL_DAY,
} from '../lib/salesFetch';
import { 
  ResponsiveContainer, 
  AreaChart, 
  Area, 
  BarChart, 
  Bar, 
  LineChart, 
  Line, 
  PieChart, 
  Pie, 
  Cell, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  Legend 
} from 'recharts';
import * as XLSX from 'xlsx';

/* ───────── OUTLETS ─────────
   ตารางแมป { 7: 'SJP', ... } — รหัสร้านฝั่ง POS -> รหัสสาขา

   เมื่อก่อนเป็นรายชื่อ 20 ตัวที่พิมพ์ไว้ตรงนี้ ซึ่งเป็นชุดที่ 11 ของรายชื่อเดียวกัน
   เปิดสาขาใหม่ทีต้องไล่แก้ทุกที่ ตอนนี้:
     - ค่าตั้งต้น มาจากรายชื่อสำรองชุดเดียวกับฝั่ง API (lib/branches.js)
     - ของจริง เติมทับตอนเปิดหน้าจากทะเบียนสาขาใน /api/branches (useOutletRegistry ข้างล่าง)
   เพิ่มสาขาที่หน้า HR > จัดการสาขา แล้วหน้านี้เห็นเองโดยไม่ต้องแก้โค้ด

   ⚠️ ตั้งใจให้เป็น object ที่เปลี่ยนค่าได้ ไม่ใช่ค่าคงที่ — outletLabel() เป็นฟังก์ชัน
      ระดับโมดูลที่ถูกเรียกจากอีกสามสิบจุดทั้งในและนอกคอมโพเนนต์ การส่งตารางแมป
      เข้าไปทีละจุดคือการรื้อไฟล์ห้าพันบรรทัดโดยไม่ได้อะไรเพิ่ม
      ตัวที่ทำให้หน้าจอวาดใหม่หลังเติมค่าคือ state ใน useOutletRegistry ไม่ใช่การแก้ object นี้

   ⚠️ เติมได้อย่างเดียว ไม่ลบ — สาขาที่หลุดออกจากทะเบียนต้องยังแปลรหัสได้อยู่
      ไม่งั้นรายงานย้อนหลังของสาขานั้นจะขึ้นเป็น 'Unknown' ทั้งแถบ                     */
const OUTLETS = Object.fromEntries(
  FALLBACK_BRANCHES.filter((b) => b.outletId).map((b) => [b.outletId, b.code]));

// สาขาที่ไม่นับรวม (lib/excludedBranches.js) ไม่ขึ้นใน dropdown/ตัวเลือกเปรียบเทียบสาขา
const outletListOf = (map) => Object.entries(map)
  .filter(([, name]) => isIncludedBranch(name))
  .map(([id, name]) => ({ id: parseInt(id), name }))
  .sort((a, b) => a.id - b.id);

// dropdown เลือกสาขาของหน้ายอดขาย — รวมสาขาที่ปิดไปแล้วด้วย เพราะยังต้องดูยอดย้อนหลังได้
let OUTLET_LIST = outletListOf(OUTLETS);

/**
 * เติมตารางแมปด้านบนจากทะเบียนสาขาจริง แล้วสั่งวาดใหม่เมื่อมีอะไรเปลี่ยน
 * ยิงไม่ถึง/ตอบเพี้ยน = เงียบไว้แล้วใช้ค่าตั้งต้นต่อ — ตารางแมปนี้ห้ามว่าง
 * ไม่งั้นทั้งหน้ายอดขายจะขึ้นชื่อสาขาเป็น 'Unknown' หมด
 */
function useOutletRegistry() {
  const [, bump] = useState(0);
  useEffect(() => {
    let alive = true;
    fetch('/api/branches')
      .then((r) => r.json())
      .then((res) => {
        if (!alive || !Array.isArray(res?.data)) return;
        let changed = false;
        for (const b of res.data) {
          if (b.outletId && OUTLETS[b.outletId] !== b.code) {
            OUTLETS[b.outletId] = b.code;
            changed = true;
          }
        }
        if (changed) {
          OUTLET_LIST = outletListOf(OUTLETS);
          bump((n) => n + 1);
        }
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);
}

/* ───────── EXCLUSIONS (ไม่นำมาคำนวณ) ───────── */
// EXCLUDE_TABLES (โต๊ะที่ตัดออก) กับไอเทมยอดเหมาที่ตัดทั้งบิล อยู่ใน lib/salesRules.js
const EXCLUDE_ITEMS = [206001, 290016];            // itemCode เดี่ยวที่ตัดออก (290016 = ข้าวกล่องยอดเหมา)
const EXCLUDE_ITEM_RANGES = [[500002, 500026]];    // ช่วง itemCode ที่ตัดออก
const COVER_ITEMS = [101001, 101002, 101003, 101004, 101107, 101108]; // ไอเทมบุฟเฟ่ใช้นับ "จำนวนคน"
// วัตถุดิบ (กก) โต๊ะเตรียม — แยกออกจากต้นทุนที่ใช้คิดกำไร/ขาดทุน
const PREP_KG_ITEMS = [206041, 206038, 205003, 205002, 205007, 205006, 205021, 206035, 206040, 205014, 205004, 206034];
function isPrepKgItem(code) { return PREP_KG_ITEMS.indexOf(parseInt(code)) >= 0; }

// ช่องทางการจ่ายในตารางรายวัน → predicate หาบิลที่เข้าช่องนั้น (กดดูรายการบิลได้)
const _pt = r => String(r.paidType || r.PaidType || '').toUpperCase();
const PAYMENT_CELLS = {
  cash:      { label: 'Cash',      fn: r => billChannelAmount(r, 'cash') > 0 },
  credit:    { label: 'Credit',    fn: r => billChannelAmount(r, 'credit') > 0 },
  qrCredit:  { label: 'QRcredit',  fn: r => billChannelAmount(r, 'qrCredit') > 0 },
  qr:        { label: 'QR',        fn: r => billChannelAmount(r, 'qr') > 0 },
  oc:        { label: 'OC',        fn: r => parseFloat(r.oc || r._OC || r._oc || 0) > 0 },
  grab:      { label: 'GRAB',      fn: r => _pt(r).includes('GRAB') || parseFloat(r.grab || 0) > 0 },
  robinhood: { label: 'ROBINHOOD', fn: r => _pt(r).includes('ROBINHOOD') || parseFloat(r.robinhood || 0) > 0 },
  shopee:    { label: 'SHOPEE',    fn: r => _pt(r).includes('SHOPEE') || parseFloat(r.shopee || 0) > 0 },
  lineMan:   { label: 'LINE MAN',  fn: r => _pt(r).includes('LINE MAN') || _pt(r).includes('LINEMAN') || parseFloat(r.lineMan || 0) > 0 },
  voucher:   { label: 'Voucher',   fn: r => parseFloat(r.voucher || r._Voucher || r._voucher || 0) > 0 || _pt(r).includes('VOUCHER') },
  alipay:    { label: 'Alipay',    fn: r => parseFloat(r.alipay || r._Alipay || r._alipay || 0) > 0 || _pt(r).includes('ALIPAY') },
  wechat:    { label: 'WeChat',    fn: r => parseFloat(r.weChat || r.wechat || r._WeChat || r._wechat || 0) > 0 || _pt(r).includes('WECHAT') },
  copay:     { label: 'คนละครึ่ง 2', fn: r => _pt(r).includes('SPAYLATE2') || _pt(r).includes('คนละครึ่ง') || _pt(r).includes('HALF') || parseFloat(r.copay || 0) > 0 },
  catering:  { label: 'จัดเลี้ยง', fn: r => _pt(r).includes('CATERING') || _pt(r).includes('จัดเลี้ยง') || parseFloat(r.catering || 0) > 0 },
  totalSales:{ label: 'Total Sales', fn: () => true },
};

// ผลรวมยอดช่องทางจ่ายแบบดิบของบิล (ใช้ตรวจบิลยอด 0 ที่มีรับเงินค้าง)
function billRawPayment(r) {
  const f = k => parseFloat(r[k] || 0);
  return f('cash') + f('credit') + f('qrCredit') + f('qr') + f('oc') + f('grab')
    + f('robinhood') + f('shopee') + f('lineMan') + f('voucher') + f('alipay')
    + f('weChat') + f('wechat') + f('copay') + f('catering') + f('gojek');
}

// ยอดของช่องทางจ่ายหลัก (cash/credit/qrCredit/qr) ของบิล
// ปกติอ่านจากช่องตัวเลข แต่ถ้าช่องตัวเลข = 0 และ paidType บอกช่องนั้น
// และบิลไม่มียอดในช่องทางตัวเลขใดเลย -> ใช้ billTotal แทน
// (รองรับบิลที่ POS บันทึก paidType ไว้ แต่ไม่ลงยอดในช่อง เช่น paidType=QR แต่ qr=0)
function billChannelAmount(r, ch) {
  const f = k => parseFloat(r[k] || 0);
  const pt = _pt(r);
  const ptTH = String(r.paidType || r.PaidType || '');
  const bt = parseFloat(r.billTotal || r.BillTotal || r.amount || 0);
  let v = 0, match = false;
  if (ch === 'cash') {
    v = f('cash') + f('_Cash') + f('_cash');
    match = pt.includes('CASH') || ptTH.includes('เงินสด');
  } else if (ch === 'credit') {
    v = f('credit') + f('_Credit') + f('_credit');
    match = (pt.includes('CREDIT') && !pt.includes('QRCREDIT')) || ptTH.includes('บัตร');
  } else if (ch === 'qrCredit') {
    v = f('qrCredit') + f('_QRcredit') + f('_qrCredit') + f('_qrcredit');
    match = pt.includes('QRCREDIT');
  } else if (ch === 'qr') {
    v = f('qr') + f('_QR') + f('_qr');
    match = (pt.includes('QR') && !pt.includes('QRCREDIT')) || ptTH.includes('โอน') || ptTH.includes('พร้อม');
  }
  if (v) return v;
  if (match && bt > 0 && billRawPayment(r) === 0) return bt;   // fallback ตาม paidType
  return 0;
}

// ยอดที่บิลนี้ "ถูกนับ" เข้า Total Sales (ตรงกับตรรกะการรวมช่องทางจ่ายในตารางรายวัน)
// คืน 0 ถ้า billTotal = 0 (บิล void/ยอด 0 ไม่ถูกนับ) — ใช้เทียบกับ billTotal เพื่อหาสาเหตุที่ Total != Gross
function billCountedToTotal(r) {
  const bt = parseFloat(r.billTotal || r.BillTotal || r.amount || 0);
  if (!(bt > 0)) return 0;
  const pt = _pt(r);
  const ptTH = String(r.paidType || r.PaidType || '');
  const f = k => parseFloat(r[k] || 0);
  let s = billChannelAmount(r, 'cash')
    + billChannelAmount(r, 'credit')
    + billChannelAmount(r, 'qrCredit')
    + billChannelAmount(r, 'qr')
    + (f('oc') + f('_OC') + f('_oc'));
  s += pt.includes('GRAB') ? bt : f('grab');
  s += pt.includes('ROBINHOOD') ? bt : f('robinhood');
  s += pt.includes('SHOPEE') ? bt : f('shopee');
  s += (pt.includes('LINE MAN') || pt.includes('LINEMAN')) ? bt : f('lineMan');
  s += Math.max(f('voucher') + f('_Voucher') + f('_voucher'), pt.includes('VOUCHER') ? bt : 0);
  s += Math.max(f('alipay') + f('_Alipay') + f('_alipay'), pt.includes('ALIPAY') ? bt : 0);
  s += Math.max(f('weChat') + f('wechat') + f('_WeChat') + f('_wechat'), pt.includes('WECHAT') ? bt : 0);
  s += (pt.includes('SPAYLATE2') || ptTH.includes('คนละครึ่ง') || pt.includes('HALF')) ? bt : f('copay');
  s += (pt.includes('CATERING') || ptTH.includes('จัดเลี้ยง')) ? bt : f('catering');
  s += pt.includes('GOJEK') ? bt : f('gojek');
  return s;
}

// แยกยอดตาม "ประเภทการชำระเงิน" ของบิลเดียว (จากแถว sales) → คืนเฉพาะช่องที่มียอด > 0
function billPaymentBreakdown(r) {
  if (!r) return [];
  const f = k => parseFloat(r[k] || 0);
  const list = [
    { label: 'เงินสด (Cash)', amount: f('cash') },
    { label: 'บัตรเครดิต (Credit)', amount: f('credit') },
    { label: 'QR Credit', amount: f('qrCredit') },
    { label: 'QR / โอน', amount: f('qr') },
    { label: 'Alipay', amount: f('alipay') },
    { label: 'WeChat', amount: f('weChat') + f('wechat') },
    { label: 'Voucher', amount: f('voucher') },
    { label: 'OC', amount: f('oc') },
  ];
  if (f('other1') > 0) list.push({ label: r.otherType1 || 'อื่นๆ 1', amount: f('other1') });
  if (f('other2') > 0) list.push({ label: r.otherType2 || 'อื่นๆ 2', amount: f('other2') });
  let out = list.filter(x => x.amount > 0);
  // ถ้าไม่มียอดในช่องตัวเลขเลย แต่บิลมียอดรวม → ใช้ paidType + billTotal เป็น fallback
  if (out.length === 0) {
    const bt = parseFloat(r.billTotal || r.amount || 0);
    if (bt > 0) out = [{ label: r.paidType || 'ไม่ระบุประเภท', amount: bt }];
  }
  return out;
}

function isExcludedTable(tid) {
  return EXCLUDE_TABLES.indexOf(parseInt(tid)) >= 0 || EXCLUDE_TABLE_NAME.test(String(tid ?? ''));
}
function isExcludedItem(code) {
  const ic = parseInt(code);
  if (EXCLUDE_ITEMS.indexOf(ic) >= 0) return true;
  return EXCLUDE_ITEM_RANGES.some(r => ic >= r[0] && ic <= r[1]);
}

/**
 * ข้อความเตือนใต้แถบค้นหา — บอกว่าตัวเลขบนหน้ารอบนี้ "มาจากไหน" ('' = ปกติ ไม่ต้องเตือน)
 *
 * ⚠️ ต้องนับบิลจาก POS แยกจากออเดอร์เพิ่มเติมในชีท (โต๊ะ 800) เสมอ
 *    ของเดิมนับรวมกันแล้วถามแค่ว่า "ยังเหลือแถวไหม" ซึ่งกลบอาการที่เจอมาแล้วจริง:
 *    POS ไม่ส่งบิลมาเลยสักใบ แต่ชีทมี 87 ใบ หน้าจึงขึ้นยอดขาย ฿7,499 เหมือนทุกอย่างปกติ
 *    ทั้งที่ต้นทุน · จำนวนลูกค้า · ต้นทุนโต๊ะเตรียม · รายการไม่นับคำนวณ เป็น 0 หมด
 *    (รายการจากชีทใช้รหัสสังเคราะห์ X8xxxx ที่ไม่มีในตารางต้นทุนและไม่ใช่ไอเทมบุฟเฟต์
 *     ดู pages/api/extra-orders.js) — ไม่มีอะไรบนจอบอกเลยว่าต้นทางฝั่ง POS เงียบไป
 *
 * สามเคสที่ต้องแยกให้เห็นด้วยตา เพราะหน้าตาบนจอเหมือนกันเป๊ะแต่คนละทางแก้:
 *   1) POS ส่งบิลมา แต่ไม่เหลือสักใบหลังกรองช่วงวัน → คอลัมน์ StartTime ที่ฐานใช้เทียบวันไม่ได้
 *   2) POS ไม่ส่งอะไรมาเลย แต่ชีทมี                → ต้นทางฝั่ง POS/host เงียบ
 *   3) ไม่มีทั้งคู่                                  → ช่วงวัน/สาขาที่เลือกไม่มีข้อมูลจริง
 */
function salesSourceNote(posRows, posKept, sheetKept, startDate, endDate) {
  const range = startDate === endDate ? startDate : `${startDate} ถึง ${endDate}`;

  if (posRows.length && !posKept) {
    const seen = [...new Set(posRows.map(dateFromRow))].sort();
    const shown = seen.slice(0, 6).join(', ') + (seen.length > 6 ? ` และอีก ${seen.length - 6} ค่า` : '');
    return `ดึงบิลจาก POS มาได้ ${posRows.length} ใบ แต่ไม่มีใบไหนที่ "วันเปิดบิล" อยู่ในช่วง ${range} เลย ` +
      `— วันที่ที่อ่านได้จากข้อมูลคือ ${shown} ` +
      `(ถ้าค่าเหล่านี้ไม่ใช่วันที่ที่ควรเป็น แปลว่าคอลัมน์ StartTime ที่ฐานไม่ได้เก็บวันที่เต็ม)`;
  }

  if (!posRows.length && sheetKept) {
    return `ไม่มีบิลจาก POS เลยสักใบในช่วง ${range} — ตัวเลขทุกการ์ดบนหน้านี้มาจาก ` +
      `"ออเดอร์เพิ่มเติม" ในชีท (โต๊ะ 800) ${sheetKept} ใบเท่านั้น จึงไม่ใช่ยอดขายจริงของทั้งบริษัท ` +
      `และต้นทุน · จำนวนลูกค้า · ต้นทุนโต๊ะเตรียม จะเป็น 0 เสมอ เพราะรายการในชีทไม่มีรหัสสินค้าของ POS ` +
      `— ให้ตรวจว่าเครื่องออฟฟิศยังส่งข้อมูล POS ขึ้นฐานอยู่ไหม`;
  }

  if (!posRows.length && !sheetKept) {
    return `ไม่พบข้อมูลของช่วง ${range} ตามเงื่อนไขที่เลือกเลย ทั้งบิลจาก POS และออเดอร์เพิ่มเติมในชีท ` +
      `— ถ้าช่วงนี้ควรมียอดขาย ให้ไปตรวจต้นทางฝั่ง POS ก่อน ไม่ใช่อาการของตัวหน้าเว็บ`;
  }

  return '';
}

/* ───────── HELPERS ───────── */
const fmtMoney = v => {
  const n = parseFloat(v);
  return isNaN(n) ? '-' : '฿' + n.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

const fmtNum = v => {
  if (v === null || v === undefined || v === '') return '-';
  const n = parseFloat(v);
  return isNaN(n) ? String(v) : n.toLocaleString('th-TH');
};

// บิลที่ผูกกับสมาชิก: ช่อง MemberTel (เลขที่สมาชิก) มีค่าจริง
// POS ปล่อยว่าง/ขีด/เลขศูนย์ล้วนมาได้เมื่อไม่ได้กรอก จึงไม่นับพวกนี้เป็นสมาชิก
const hasMemberTel = row => {
  const v = String(row.memberTel ?? row.MemberTel ?? '').trim();
  return v !== '' && v !== '-' && !/^0+$/.test(v);
};

// การ์ดแดชบอร์ดแต่ละใบ → คอลัมน์ที่จะส่งออก Excel (ทุกใบส่งออกแบบ "แยกสาขา" เหมือนกันหมด)
// key ตรงกับฟิลด์ใน branchCardStats.rows
const DASH_CARDS = [
  { key: 'sales', title: 'ยอดขายรวมทั้งหมด',
    cols: [['ยอดขายก่อน VAT', 'beforeVat'], ['ยอดรวม VAT', 'gross'], ['VAT', 'vat'], ['จำนวนบิล', 'bills']] },
  { key: 'cost', title: 'ต้นทุนรวมทั้งหมด',
    cols: [['ต้นทุนรวม', 'cost'], ['ยอดขายก่อน VAT', 'beforeVat'], ['ต้นทุน %', 'costPct']] },
  { key: 'prep', title: 'ต้นทุนโต๊ะเตรียม(กก)',
    cols: [['ต้นทุนโต๊ะเตรียม', 'prepCost'], ['จำนวน (กก.)', 'prepQty']] },
  { key: 'withdraw', title: 'ยอดใบเบิกจริง',
    cols: [['ยอดใบเบิก', 'withdraw'], ['ยอดขายก่อน VAT', 'beforeVat'], ['ใบเบิก % ของยอดขาย', 'withdrawPct']] },
  { key: 'profit', title: 'กำไร ขาดทุนสุทธิ',
    cols: [['ยอดขายก่อน VAT', 'beforeVat'], ['ต้นทุนรวม', 'cost'], ['กำไรสุทธิ', 'profit'], ['อัตรากำไร %', 'profitPct']] },
  { key: 'bills', title: 'จำนวนบิลทั้งหมด',
    cols: [['จำนวนบิล', 'bills'], ['บิลมีเลขที่สมาชิก', 'memberBills'], ['% สมาชิก', 'memberPct'], ['ยอดรวม VAT', 'gross']] },
  { key: 'avgBill', title: 'ยอดเฉลี่ยต่อบิล',
    cols: [['ยอดเฉลี่ยต่อบิล', 'avgBill'], ['จำนวนบิล', 'bills'], ['ยอดรวม VAT', 'gross']] },
  { key: 'covers', title: 'จำนวนลูกค้าทั้งหมด',
    cols: [['จำนวนลูกค้า (คน)', 'covers'], ['ยอดขายก่อน VAT', 'beforeVat'], ['ยอดใช้จ่ายต่อหัว', 'spendPerHead']] },
  { key: 'excluded', title: 'รายการไม่นับคำนวณ',
    cols: [['ต้นทุนที่ไม่นับ', 'excludedCost'], ['จำนวนชิ้น', 'excludedQty']] },
];

// ปุ่มส่งออกเล็ก ๆ มุมการ์ด — ใช้ span เพราะการ์ดบางใบทั้งใบเป็นปุ่มอยู่แล้ว (ห้ามซ้อนปุ่มในปุ่ม)
const CardExportButton = ({ onExport, className = 'hover:text-slate-600' }) => {
  // กันไม่ให้คลิกปุ่มนี้ไปเปิด modal ของการ์ดที่ตัวเองอยู่ (การ์ดบางใบทั้งใบเป็นปุ่ม)
  const fire = e => { e.preventDefault(); e.stopPropagation(); onExport(); };
  return (
    <span
      role="button"
      tabIndex={0}
      title="ส่งออก Excel (แยกสาขา)"
      onClick={fire}
      onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && fire(e)}
      className={`text-slate-300 cursor-pointer transition-colors ${className}`}
    >
      <Download size={13} />
    </span>
  );
};

const outletLabel = id => {
  const name = OUTLETS[parseInt(id)];
  return name ? `${id} · ${name}` : (id != null ? String(id) : '-');
};

// ชื่อสาขาอย่างเดียว ไม่มีเลขนำหน้า — หน้ารายละเอียดรายการขอให้ตัดเลขสาขาออก
const outletName = id => OUTLETS[parseInt(id)] || (id != null ? String(id) : '-');

const PAGE_SIZE = 50;

function ExcelFilterDropdown({
  columnKey,
  label,
  value = [],
  onChange,
  dataset,
  getValFn
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const dropdownRef = useRef(null);

  // Get all unique values from dataset
  const allUniqueOptions = useMemo(() => {
    if (!isOpen) return [];
    if (!dataset || !dataset.length) return [];
    const set = new Set();
    dataset.forEach(row => {
      const v = getValFn ? getValFn(row, columnKey) : String(row[columnKey] ?? '');
      set.add(v || '-');
    });
    return Array.from(set).sort((a, b) => {
      const na = parseFloat(a), nb = parseFloat(b);
      if (!isNaN(na) && !isNaN(nb)) return na - nb;
      return String(a).localeCompare(String(b), 'th');
    });
  }, [dataset, columnKey, getValFn, isOpen]);

  // Click outside listener to close dropdown
  useEffect(() => {
    function handleClickOutside(event) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    }
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  // Search filter options
  const filteredOptions = useMemo(() => {
    const q = searchQuery.toLowerCase();
    if (!q) return allUniqueOptions;
    return allUniqueOptions.filter(opt => String(opt).toLowerCase().includes(q));
  }, [allUniqueOptions, searchQuery]);

  // Toggle selection
  const handleToggleOption = (opt) => {
    let next;
    if (value.includes(opt)) {
      next = value.filter(v => v !== opt);
    } else {
      next = [...value, opt];
    }
    onChange(next);
  };

  // Select all matching search
  const handleSelectAll = () => {
    const allSelected = filteredOptions.every(opt => value.includes(opt));
    if (allSelected) {
      onChange(value.filter(opt => !filteredOptions.includes(opt)));
    } else {
      onChange(Array.from(new Set([...value, ...filteredOptions])));
    }
  };

  const handleClear = () => {
    onChange([]);
    setSearchQuery('');
  };

  const isFiltered = value && value.length > 0;

  return (
    <div className="relative inline-block w-full text-left" ref={dropdownRef}>
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className={`w-full flex items-center justify-between gap-1 px-1.5 py-0.5 border rounded text-[9px] font-medium transition-all bg-white select-none ${
          isFiltered 
            ? 'border-amber-500 text-amber-700 bg-amber-50/50 ring-1 ring-amber-500 font-bold' 
            : 'border-slate-200 text-slate-500 hover:border-slate-300'
        }`}
      >
        <span className="truncate max-w-[80px]">
          {isFiltered 
            ? `${value.length} รายการ`
            : 'ทั้งหมด'
          }
        </span>
        {isFiltered ? (
          <Filter size={8} className="text-amber-600 flex-shrink-0 fill-current" />
        ) : (
          <ChevronDown size={8} className="text-slate-400 flex-shrink-0" />
        )}
      </button>

      {isOpen && (
        <div className="absolute left-0 mt-1 w-56 rounded-lg bg-white shadow-xl ring-1 ring-black/5 focus:outline-none z-50 text-slate-700 border border-slate-100 flex flex-col max-h-[300px]">
          {/* Search box */}
          <div className="p-2 border-b border-slate-100 flex-shrink-0 bg-slate-50 rounded-t-lg">
            <input
              type="text"
              placeholder="ค้นหาค่าตัวกรอง..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="w-full px-2 py-1 text-xs border border-slate-200 rounded focus:outline-none focus:ring-1 focus:ring-amber-500 bg-white"
            />
          </div>

          {/* Quick controls */}
          <div className="px-2 py-1.5 border-b border-slate-100 flex justify-between text-[10px] text-slate-500 flex-shrink-0 select-none bg-white">
            <button
              type="button"
              onClick={handleSelectAll}
              className="hover:text-amber-600 font-semibold"
            >
              {filteredOptions.every(opt => value.includes(opt)) ? 'ล้างการเลือก' : 'เลือกทั้งหมด'}
            </button>
            {isFiltered && (
              <button
                type="button"
                onClick={handleClear}
                className="text-rose-500 hover:text-rose-700 font-semibold"
              >
                ล้างฟิลเตอร์
              </button>
            )}
          </div>

          {/* List of options */}
          <div className="overflow-y-auto flex-1 py-1 max-h-[180px]">
            {filteredOptions.length === 0 ? (
              <div className="px-3 py-2 text-center text-xs text-slate-400">ไม่พบตัวเลือก</div>
            ) : (
              filteredOptions.map(opt => {
                const checked = value.includes(opt);
                return (
                  <label
                    key={opt}
                    className="flex items-center gap-2 px-3 py-1 text-xs hover:bg-slate-50 cursor-pointer select-none text-slate-700 font-normal"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => handleToggleOption(opt)}
                      className="rounded border-slate-300 text-amber-600 focus:ring-amber-500 w-3.5 h-3.5 flex-shrink-0"
                    />
                    <span className="truncate">{opt}</span>
                  </label>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* ───────── COLUMN DEFINITIONS & FILTER VALUE HELPERS ───────── */
const SALES_COLUMNS = [
  { key: 'Date', label: 'วันที่', type: 'date' },
  { key: 'checkID', label: 'Check ID', type: 'text' },
  { key: 'outletID', label: 'สาขา', type: 'outlet' },
  { key: 'tableID', label: 'โต๊ะ', type: 'num' },
  { key: 'cashierName', label: 'แคชเชียร์', type: 'text' },
  { key: 'waiterName', label: 'พนักงานรับออเดอร์', type: 'text' },
  { key: 'amount', label: 'Amount', type: 'amount' },
  { key: 'beforeVat', label: 'ยอดขายก่อน Vat', type: 'money' },
  { key: 'vat', label: 'Vat', type: 'money' },
  { key: 'billTotal', label: 'Bill Total', type: 'bill' },
  { key: 'billCost', label: 'ต้นทุนรวม', type: 'money' },
  { key: 'paidType', label: 'ประเภทชำระ', type: 'badge' },
  { key: 'memberTel', label: 'เลขที่สมาชิก', type: 'text' },
  { key: 'cover', label: 'Cover', type: 'num' },
  { key: 'coverAd', label: 'Cover Ad', type: 'num' },
  { key: 'coverAll', label: 'Cover All', type: 'num' },
  { key: 'startTime', label: 'เวลาเริ่ม', type: 'datetime' },
  { key: 'date', label: 'เวลาปิดบิล', type: 'datetime' },
  { key: 'checkDesc', label: 'รายละเอียด', type: 'text' },
  { key: 'orderID', label: 'Order ID', type: 'text' },
  { key: 'voidCount', label: 'Void', type: 'void_count' },
];

// คอลัมน์วันที่+เวลา — ตอนส่งออก Excel แยกเป็น 2 คอลัมน์ "วันที่…" กับ "เวลา…" (บนจอยังรวมคอลัมน์เดียว)
const DATETIME_KEYS = new Set(['startTime', 'date', 'prtOrdTime', 'voidTime']);
const splitDateTime = (v) => {
  const s = String(v ?? '').trim();
  const m = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}(?::\d{2})?))?/.exec(s);
  return m ? [m[1], m[2] || ''] : ['', s];
};
const MONEY_TYPES = new Set(['money', 'money_bold', 'amount', 'bill', 'percent']);
const dateLabelOf = (label) => (label.startsWith('เวลา') ? `วันที่${label.slice(4)}` : `${label} (วันที่)`);

const DETAIL_COLUMNS = [
  { key: '_date', label: 'วันที่', type: 'date' },
  { key: 'chkCheckID', label: 'เลขที่บิล', type: 'text' },
  // เลขสาขาแยกเป็นคอลัมน์ของตัวเอง ส่วนคอลัมน์สาขาเหลือแต่ชื่อ — ค่าจริงอ่านจาก outletID
  { key: '_outletNo', label: 'เลขสาขา', type: 'text' },
  { key: 'outletID', label: 'สาขา', type: 'outlet' },
  { key: 'itemCode', label: 'รหัสสินค้า', type: 'text' },
  { key: 'nameThai', label: 'ชื่อรายการ', type: 'text' },
  { key: 'menuGroup', label: 'หมวดหมู่', type: 'text' },
  { key: 'quantity', label: 'จำนวน', type: 'num' },
  { key: 'unitPrice', label: 'ราคา/หน่วย', type: 'money' },
  { key: 'grossPrice', label: 'มูลค่ารวม', type: 'money' },
  { key: 'unitCost', label: 'ต้นทุน/หน่วย', type: 'money' },
  { key: 'lineCost', label: 'ต้นทุนรวม', type: 'money' },
  { key: 'tax', label: 'ภาษี', type: 'money' },
  { key: 'tableID', label: 'เลขที่โต๊ะ', type: 'num' },
  { key: 'prtOrdTime', label: 'เวลาสั่ง', type: 'datetime' },
  { key: 'void', label: 'การยกเลิก', type: 'void' },
  { key: 'voidTime', label: 'เวลายกเลิก', type: 'datetime' },
  { key: 'orderID', label: 'เลขที่ออเดอร์', type: 'text' },
];

// ไอเทมค่าธรรมเนียม 2.5% — แยกออกจากยอดขายในรายงานยอดรายวัน
const FEE_ITEM_CODE = '101119';

const DAILY_COLUMNS = [
  { key: 'date', label: 'วันที่', type: 'date' },
  { key: 'outletID', label: 'รหัสสาขา', type: 'outlet' },
  { key: 'name', label: 'ชื่อสาขา', type: 'text' },
  { key: 'dineIn', label: 'Dine-in', type: 'money' },
  { key: 'takeHome', label: 'Take-Home', type: 'money' },
  { key: 'delivery', label: 'Delivery', type: 'money' },
  { key: 'serviceChg', label: 'ค่าธรรมเนียม 2.5%', type: 'money' },
  { key: 'netSales', label: 'Net Sales', type: 'money' },
  { key: 'vat', label: 'Vat', type: 'money' },
  { key: 'grossSales', label: 'Gross Sales', type: 'money' },
  { key: 'cash', label: 'Cash', type: 'money' },
  { key: 'credit', label: 'Credit', type: 'money' },
  { key: 'qrCredit', label: 'QRcredit', type: 'money' },
  { key: 'qr', label: 'QR', type: 'money' },
  { key: 'oc', label: 'OC', type: 'money' },
  { key: 'grab', label: 'GRAB', type: 'money' },
  { key: 'robinhood', label: 'ROBINHOOD', type: 'money' },
  { key: 'shopee', label: 'SHOPEE', type: 'money' },
  { key: 'lineMan', label: 'LINE MAN', type: 'money' },
  { key: 'voucher', label: 'Voucher', type: 'money' },
  { key: 'alipay', label: 'Alipay', type: 'money' },
  { key: 'wechat', label: 'WeChat', type: 'money' },
  { key: 'copay', label: 'คนละครึ่ง 2', type: 'money' },
  { key: 'catering', label: 'จัดเลี้ยง', type: 'money' },
  { key: 'totalSales', label: 'Total Sales', type: 'money_bold' },
  { key: 'billCount', label: 'ผลรวมบิล', type: 'number' },
  { key: 'totalCovers', label: 'จำนวนหัว', type: 'number' },
  { key: 'takeHomeBills', label: 'บิล Take-Home', type: 'number' },
  { key: 'takeHomeCost', label: 'ต้นทุน Take-Home', type: 'money' },
  { key: 'deliveryBills', label: 'บิล Delivery', type: 'number' },
  { key: 'deliveryCost', label: 'ต้นทุน Delivery', type: 'money' },
  { key: 'buffet259Qty', label: 'จำนวน Buffet 259', type: 'number' },
  { key: 'buffet259Amt', label: 'ยอดขาย Buffet 259', type: 'money' },
  { key: 'buffet359Qty', label: 'จำนวน Premium 359', type: 'number' },
  { key: 'buffet359Amt', label: 'ยอดขาย Premium 359', type: 'money' },
  { key: 'kid159Qty', label: 'จำนวน Kid Premium 159', type: 'number' },
  { key: 'kid159Amt', label: 'ยอดขาย Kid Premium 159', type: 'money' },
  { key: 'kid109Qty', label: 'จำนวน Kid Buffet 109', type: 'number' },
  { key: 'kid109Amt', label: 'ยอดขาย Kid Buffet 109', type: 'money' },
  { key: 'kidFreeQty', label: 'จำนวนเด็กฟรี (101005)', type: 'number' },
  { key: 'elderFreeQty', label: 'จำนวนผู้สูงอายุฟรี', type: 'number' },
  { key: 'totalCost', label: 'ต้นทุนรวม', type: 'money' },
  { key: 'prepCost', label: 'ต้นทุนโต๊ะเตรียม(กก)', type: 'money' },
  { key: 'costPct', label: '% ต้นทุน/ยอดขาย', type: 'percent' }
];

const ITEM_COLUMNS = [
  { key: 'itemCode', label: 'รหัสไอเทม', type: 'text' },
  { key: 'nameThai', label: 'ชื่อรายการ (ไทย)', type: 'text' },
  { key: 'menuGroup', label: 'หมวดหมู่', type: 'text' },
  { key: 'nameEng', label: 'ชื่อ (Eng)', type: 'text' },
  { key: 'totalQty', label: 'จำนวนรวม', type: 'num' },
  { key: 'totalGross', label: 'มูลค่ารวม (฿)', type: 'money' },
  { key: 'totalCost', label: 'ต้นทุนรวม (฿)', type: 'money' },
  { key: 'profit', label: 'กำไร (฿)', type: 'money' }
];

function getColFilterValue(row, key) {
  if (key === '_date') {
    const t = row.prtOrdTime || row.postTime || row.startTime;
    return t ? String(t).slice(0, 10) : '';
  }
  if (key === 'Date') return dateFromRow(row);
  if (key === 'startTime' || key === 'date' || key === 'prtOrdTime' || key === 'voidTime') {
    const v = row[key];
    return v ? String(v).slice(0, 19) : '';
  }
  if (key === 'outletID') return outletName(row[key]);
  if (key === '_outletNo') return row.outletID != null ? String(row.outletID) : '';
  if (key === 'void') return row[key] ? 'ยกเลิก' : 'ปกติ';
  if (key === 'voidCount') return (row.voidCount > 0) ? `มี Void (${row.voidCount})${row.voidTypes ? ' · ' + row.voidTypes : ''}` : 'ปกติ';

  // Formatting money and numbers for exact match/display
  const isSalesCol = SALES_COLUMNS.find(c => c.key === key);
  const isDetailCol = DETAIL_COLUMNS.find(c => c.key === key);
  const col = isSalesCol || isDetailCol;
  if (col) {
    if (col.type === 'money' || col.type === 'money_bold' || col.type === 'amount' || col.type === 'bill') return fmtMoney(row[key]);
    if (col.type === 'number' || col.type === 'num') return fmtNum(row[key]);
  }
  return String(row[key] ?? '');
}

const getDailyColFilterValue = (row, key) => {
  if (key === 'outletID') return outletLabel(row.outletID);
  if (key === 'date') return String(row.date ?? '').slice(0, 10);
  const col = DAILY_COLUMNS.find(c => c.key === key);
  if (col) {
    if (col.type === 'money' || col.type === 'money_bold') return fmtMoney(row[key]);
    if (col.type === 'number') return fmtNum(row[key]);
    if (col.type === 'percent') return `${parseFloat(row[key] || 0).toFixed(2)}%`;
  }
  return String(row[key] ?? '');
};

const getItemColFilterValue = (row, key) => {
  if (key === 'totalQty') return fmtNum(row[key]);
  if (key === 'totalGross' || key === 'totalCost' || key === 'profit') return fmtMoney(row[key]);
  return String(row[key] ?? '');
};

/* แท็บที่ใช้แผงกรอง "กำหนดช่วงวันที่และสาขา" (ช่วงวันที่ + outlet ของฝั่งยอดขาย) ร่วมกัน
   เขียนเป็นรายชื่อ "หน้าที่ใช้" แทนรายชื่อ "หน้าที่ไม่ใช้" เพราะตอนเพิ่มเมนูใหม่มักลืมไปต่อท้าย
   แล้วแผงกรองของยอดขายจะไปโผล่ในหน้าที่ไม่เกี่ยวข้อง (เคยหลุดไปแล้วที่หน้ารายงานเงินเดือน) */
const SALES_TABS = ['dashboard', 'sales', 'dailySale', 'details', 'itemSearch', 'taxInvoice'];

/* เมนู "เฟรนไชส์" (ข้อมูลจากฐาน Aoringo — ดู docs/franchise-aoringo.md)
   ห้าหน้าย่อยใช้คอมโพเนนต์ตัวเดียวกัน เปลี่ยนแค่ prop view เพื่อให้ข้อมูลที่โหลดไว้
   ไม่หายตอนสลับเมนู (ถ้าแยกเป็นคนละ element React จะถอดของเก่าทิ้งแล้ว state หายทุกครั้ง) */
const FRANCHISE_TABS = ['fcDashboard', 'fcReport', 'fcDaily', 'fcSales', 'fcDetail', 'fcExpense'];
const FRANCHISE_TITLES = {
  fcDashboard: 'เฟรนไชส์ — แดชบอร์ด',
  fcReport: 'เฟรนไชส์ — รายงานยอดขาย',
  fcDaily: 'เฟรนไชส์ — ยอดขายรายวัน',
  fcSales: 'เฟรนไชส์ — รายการขาย',
  fcDetail: 'เฟรนไชส์ — รายละเอียดการขาย',
  fcExpense: 'เฟรนไชส์ — รายจ่าย',
};

/* ───────── แถบเมนูด้านข้าง ─────────
   รายชื่อเมนูและกลุ่มอยู่ที่ lib/permissions.js (MENU_GROUPS) ที่เดียว — ทะเบียนเดียวกับ
   ที่หน้า "จัดการผู้ใช้" เอาไปให้ติ๊กสิทธิ์ เปิดเมนูใหม่ที่นั่นแล้วมันจะโผล่ทั้งสองที่พร้อมกัน
   ที่นี่เก็บเฉพาะ "หน้าตา" ของแต่ละกลุ่ม/เมนู (ไอคอนและสี) ซึ่งเป็นเรื่องของหน้าเว็บล้วน ๆ */
const MENU_ICONS = {
  dashboard: LayoutDashboard, sales: TrendingUp, dailySale: Receipt, details: Layers,
  itemSearch: Search, taxInvoice: FileText, otherExpense: DollarSign, supReport: Truck, memberLookup: Users, transferCheck: Banknote, dailyClose: Printer, foodCost: Coins,
  stockList: PackageSearch, stockTotal: Eye, stockUsagePerHead: BarChart3, monthEnd: Calendar, scrapReport: ArrowRightLeft,
  employeeList: Users, attendance: Fingerprint, salaryReport: Wallet, uniformReport: ShoppingBag, branchList: Building2,
  branchUsers: KeyRound,
  qcrdMenu: FileText, qcrdItems: PackageSearch, qcrdProduction: BarChart3, qcrdPrepWaste: Trash2, qcrdChickenPlan: ChefHat, qcrdOrderWeb: Truck,
  planList: ClipboardList, branchRequisition: PackageOpen, purchaseOrder: FileText,
  fcDashboard: LayoutDashboard, fcReport: FileText, fcDaily: Receipt,
  fcSales: TrendingUp, fcDetail: Layers, fcExpense: DollarSign,
  userList: UserCog,
};

// สีเหลืองอำพันคือชุดหลักของร้านตัวเอง · เขียวคือเฟรนไชส์ (แยกให้เห็นตั้งแต่แรกเห็น)
const AMBER_STYLE = {
  icon: Folder,
  rule: 'border-slate-800',
  groupIcon: 'text-amber-500',
  header: 'hover:bg-slate-800 text-slate-400 hover:text-slate-200',
  headerOpen: 'bg-slate-800 text-white',
  active: 'bg-amber-500 text-white',
  idle: 'hover:bg-slate-800 text-slate-400 hover:text-slate-200',
};
const GROUP_STYLE = {
  acc: { ...AMBER_STYLE, icon: Folder },
  stock: { ...AMBER_STYLE, icon: PackageSearch },
  hr: { ...AMBER_STYLE, icon: Users },
  qcrd: { ...AMBER_STYLE, icon: ClipboardList },
  purchase: { ...AMBER_STYLE, icon: ShoppingBag },
  franchise: {
    icon: Store,
    rule: 'border-emerald-800/60',
    groupIcon: 'text-emerald-400',
    header: 'hover:bg-emerald-900/30 text-emerald-400 hover:text-emerald-300',
    headerOpen: 'bg-emerald-900/40 text-emerald-300',
    active: 'bg-emerald-600 text-white',
    idle: 'hover:bg-slate-800 text-slate-400 hover:text-emerald-300',
  },
  // AI NARAI มีเมนูเดียว วาดเป็นปุ่มเดี่ยวไม่ต้องมีหัวข้อให้กดพับ
  ai: { ...AMBER_STYLE, flat: true, emoji: '✨', active: 'bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white' },
  system: { ...AMBER_STYLE, icon: Settings },
};

export default function App() {
  // ทะเบียนสาขาคุมชื่อสาขาทุกจุดในหน้านี้ — ดึงตั้งแต่เปิดหน้า ไม่ต้องรอกดค้นหา
  useOutletRegistry();

  const [isMounted, setIsMounted] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [activeTab, setActiveTab] = useState('dashboard'); // 'dashboard', 'sales', 'dailySale', 'details', 'itemSearch'
  // กลุ่มเมนูที่ถูกพับเก็บไว้ — ค่าเริ่มต้นกางหมดเหมือนเดิม (ไม่มีชื่อกลุ่มในนี้ = กางอยู่)
  const [collapsedGroups, setCollapsedGroups] = useState({});

  // ── เข้าสู่ระบบ ──
  // authUser มาจากตั๋วในคุกกี้ httpOnly ที่ JS อ่านเองไม่ได้ — ต้องถาม /api/auth ทุกครั้งที่เปิดหน้า
  const [authUser, setAuthUser] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);   // false = ยังไม่รู้ว่าล็อกอินอยู่ไหม
  const [authSetup, setAuthSetup] = useState(null);        // สถานะการตั้งค่า (ไว้ขึ้นแถบเตือนหน้าล็อกอิน)
  const [showChangePwd, setShowChangePwd] = useState(false);
  const [branchChartMode, setBranchChartMode] = useState('sales'); // 'sales' or 'covers'
  const [dashValueMode, setDashValueMode] = useState('money'); // 'money' | 'percent' (การ์ดแดชบอร์ด: ตัวเงิน หรือ %ของยอดขาย)
  const [pendingSearch, setPendingSearch] = useState(false); // ตั้งวันที่จากปุ่มด่วนแล้วให้ค้นหาอัตโนมัติ

  // Date filters
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  // ช่วงเวลา (เวลาเปิดบิล) — 00:00–23:59 = ทั้งวันแบบเดิม · ดู timeWindowCheck ใน lib/salesFetch.js
  const [timeFrom, setTimeFrom] = useState(TIME_ALL_DAY.from);
  const [timeTo, setTimeTo] = useState(TIME_ALL_DAY.to);
  const [timeMode, setTimeMode] = useState('range');
  const [loadedLabel, setLoadedLabel] = useState('');   // ช่วงวัน+เวลาของข้อมูลที่ดึงมาแล้ว (หัวหน้าจอ)
  const [selectedOutlet, setSelectedOutlet] = useState('');

  // Datasets
  const [salesRaw, setSalesRaw] = useState([]);
  // บิลครบทุกแถว (ยังไม่ตัดโต๊ะ 600 / บิลยอดเหมา) — หน้าใบกำกับภาษีใช้ชุดนี้
  // เพราะใบที่ออกไปแล้วคือเอกสารที่ลูกค้าถืออยู่จริง ต้องเห็นครบแม้ยอดนั้นจะไม่ถูกนับเป็นยอดขาย
  const [salesAllRaw, setSalesAllRaw] = useState([]);
  const [detailRaw, setDetailRaw] = useState([]);        // กรองแล้ว (ใช้คำนวณ)
  const [detailAllRaw, setDetailAllRaw] = useState([]);  // ครบทุกแถว (ใช้แสดงหน้ารายละเอียด)
  // บันทึกการเตรียม/ทิ้งจากหลังบ้าน HumLai (ไม่ใช่บิล) — ต่อท้ายเฉพาะหน้ารายละเอียดรายการ ไม่ปนยอดขาย/ต้นทุนหน้าอื่น
  const [humlaiLogRaw, setHumlaiLogRaw] = useState([]);
  const [humlaiLogNote, setHumlaiLogNote] = useState('');
  // บิล HumLai ที่ยกเลิกแล้ว (แสดงขีดฆ่าในรายงานยอดการขาย/รายละเอียดรายการ ไม่นับยอด) — ดู pages/api/humlai-voided.js
  const [humlaiVoidBills, setHumlaiVoidBills] = useState([]);
  const [humlaiVoidItems, setHumlaiVoidItems] = useState([]);
  const [humlaiVoidNote, setHumlaiVoidNote] = useState('');
  const [costMap, setCostMap] = useState({});
  const [menuGroupMap, setMenuGroupMap] = useState({});  // itemCode -> ชื่อหมวดหมู่เมนู
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  // ช่วงวันที่ของข้อมูลที่โหลดอยู่จริง (แก้ช่องวันที่แล้วยังไม่กดค้นหา = ยังเป็นช่วงเดิม) — การ์ดสรุปรวมใช้ตัวนี้
  const [loadedRange, setLoadedRange] = useState({ start: '', end: '' });
  const [loadProgress, setLoadProgress] = useState(null); // { current, total, text }
  const [dataNote, setDataNote] = useState('');          // ดึงมาได้แต่ถูกกรองทิ้งจนหมด

  // Tab 2 - Sales filter & states
  const [salesSearch, setSalesSearch] = useState('');
  const [salesSort, setSalesSort] = useState({ col: null, asc: true });
  const [salesPage, setSalesPage] = useState(1);
  const [salesColF, setSalesColF] = useState({});

  // Tab 3 - Details filter & states
  const [detailSearch, setDetailSearch] = useState('');
  const [detailSort, setDetailSort] = useState({ col: null, asc: true });
  const [detailPage, setDetailPage] = useState(1);
  const [detailColF, setDetailColF] = useState({});
  // หน้ารายละเอียดรายการ: ดูเฉพาะ ขาย/เตรียม/ทิ้ง + ช่วงเวลาของวัน (เช่น 11:00–14:00 · ข้ามเที่ยงคืนได้)
  const [detailKindSel, setDetailKindSel] = useState('all');
  const [detailTimeFrom, setDetailTimeFrom] = useState('');
  const [detailTimeTo, setDetailTimeTo] = useState('');

  // Tab 4 - Daily Sales filter & states
  const [dailySearch, setDailySearch] = useState('');
  const [dailySort, setDailySort] = useState({ col: 'date', asc: false });
  const [dailyPage, setDailyPage] = useState(1);
  const [dailyColF, setDailyColF] = useState({});

  // Modal
  const [modal, setModal] = useState({ open: false, checkID: null, rows: [], loading: false, error: '' });
  const [costModalOpen, setCostModalOpen] = useState(false);
  const [prepModalOpen, setPrepModalOpen] = useState(false);
  const [dailyCostModal, setDailyCostModal] = useState({ open: false, type: 'cost', date: null, outletID: null });
  const [excludedRaw, setExcludedRaw] = useState([]);
  const [excludedModalOpen, setExcludedModalOpen] = useState(false);
  const [billsModalOpen, setBillsModalOpen] = useState(false);
  // การ์ด "ยอดใบเบิกจริง" — /api/food-cost (ชุดเดียวกับ ACC › ต้นทุนใบเบิกสาขา) โหลดครั้งเดียว แบ่งให้การ์ดสรุปรวมด้านล่างใช้ด้วย
  const [foodCostChunk, setFoodCostChunk] = useState({ key: '', loading: false, error: '', data: null });
  const [withdrawModalOpen, setWithdrawModalOpen] = useState(false);
  const [withdrawDrill, setWithdrawDrill] = useState(null);   // { code, outletId }

  // Comparison State
  const [compareOutlets, setCompareOutlets] = useState([]); // Array of outlet IDs

  // Item Search Tab State
  const [itemSearch, setItemSearch] = useState('');
  const [itemSearchSort, setItemSearchSort] = useState({ col: 'totalQty', asc: false });
  const [selectedItem, setSelectedItem] = useState(null); // { itemCode, nameThai, nameEng }
  // รวมโต๊ะ 600 (ของเสีย/เศษ — ไม่มีมูลค่าขาย แต่มีต้นทุน) ในหน้าค้นหารายไอเทม
  // ปิดไว้เป็นค่าเริ่มต้น เพื่อให้ตัวเลขตรงกับแดชบอร์ด/รายงานที่ตัดโต๊ะ 600 ออก
  const [includeT600, setIncludeT600] = useState(false);
  const [itemColF, setItemColF] = useState({});
  const [showDailyBillsModal, setShowDailyBillsModal] = useState({ open: false, title: '', bills: [] });
  const [showTotalDiffModal, setShowTotalDiffModal] = useState({ open: false, date: '', outletID: null, gross: 0, total: 0, diff: 0, issues: [] });

  useEffect(() => {
    setIsMounted(true);
    const now = new Date();
    const som = new Date(now.getFullYear(), now.getMonth(), 1);
    setStartDate(som.toISOString().slice(0, 10));
    setEndDate(now.toISOString().slice(0, 10));
  }, []);

  /* ───────── เข้าสู่ระบบ ─────────
     ถามว่าตอนนี้เป็นใครทุกครั้งที่เปิดหน้า — ตั๋วอยู่ในคุกกี้ httpOnly ที่ JS อ่านไม่ได้
     ถามไม่สำเร็จ (เน็ตหลุด/เซิร์ฟเวอร์ล่ม) ถือว่ายังไม่ได้ล็อกอิน แล้วโชว์หน้าล็อกอินไปก่อน */
  useEffect(() => {
    fetch('/api/auth')
      .then((r) => r.json())
      .then((res) => {
        if (res.status !== 'success') return;
        setAuthUser(res.data.user || null);
        setAuthSetup(res.data);
      })
      .catch(() => { /* ถามไม่ได้ = ให้ล็อกอินใหม่ */ })
      .finally(() => setAuthChecked(true));
  }, []);

  // เมนูที่ค้างอยู่เปิดไม่ได้แล้ว (รีเฟรชหน้าแล้วสิทธิ์ไม่ครอบเมนูเดิม) — ย้ายไปเมนูแรกที่เปิดได้
  useEffect(() => {
    if (!authUser || hasPerm(authUser, activeTab)) return;
    setActiveTab(firstAllowedMenu(authUser) || 'dashboard');
  }, [authUser, activeTab]);

  /** เมนูนี้ผู้ใช้ที่ล็อกอินอยู่เปิดได้ไหม */
  const can = (key) => hasPerm(authUser, key);

  const onLoggedIn = (data) => {
    setAuthUser(data.user);
    setAuthSetup(data);
    // หน้าแรกหลังล็อกอิน = เมนูแรกที่คนนี้เปิดได้ (ไม่ใช่แดชบอร์ดเสมอไป
    // เพราะบางบัญชีอาจไม่ได้สิทธิ์แดชบอร์ดเลย แล้วจะเจอหน้าว่างตั้งแต่เข้ามา)
    setActiveTab(firstAllowedMenu(data.user) || 'dashboard');
  };

  const doLogout = async () => {
    try {
      await fetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'logout' }),
      });
    } catch { /* ล้างคุกกี้ไม่สำเร็จก็ยังต้องเด้งออกจากหน้าจอ */ }
    setAuthUser(null);
    setShowChangePwd(false);
  };

  const openTab = (key) => {
    setActiveTab(key);
    if (window.innerWidth < 768) setSidebarOpen(false);
  };

  const toggleGroup = (key) => setCollapsedGroups((prev) => ({ ...prev, [key]: !prev[key] }));

  // Fetch both APIs sequentially in chunks
  async function loadData() {
    if (!startDate || !endDate) {
      setError('กรุณาเลือกวันที่เริ่มต้นและวันที่สิ้นสุด');
      return;
    }
    if (startDate > endDate) {
      setError('วันที่เริ่มต้นต้องไม่มากกว่าวันที่สิ้นสุด');
      return;
    }
    if (timeMode === 'range' && startDate === endDate && (timeFrom || TIME_ALL_DAY.from) > (timeTo || TIME_ALL_DAY.to)) {
      setError('วันเดียวกัน เวลาเริ่มต้นต้องไม่มากกว่าเวลาสิ้นสุด (ถ้าต้องการข้ามเที่ยงคืนทุกวัน เลือก "เฉพาะช่วงเวลานี้ของทุกวัน")');
      return;
    }

    setLoading(true);
    setError('');
    setDataNote('');
    
    // Reset view states
    setSalesSearch('');
    setSalesSort({ col: null, asc: true });
    setSalesPage(1);
    setSalesColF({});

    setDetailSearch('');
    setDetailSort({ col: null, asc: true });
    setDetailPage(1);
    setDetailColF({});

    setDailySearch('');
    setDailySort({ col: 'date', asc: false });
    setDailyPage(1);
    setDailyColF({});

    setItemSearch('');
    setItemSearchSort({ col: 'totalQty', asc: false });
    setSelectedItem(null);
    setItemColF({});

    try {
      // ดึงเผื่อท้ายช่วง +buffer วัน เพื่อให้ได้บิลที่เปิดในช่วงแต่ปิด/ชำระข้ามวันมาด้วย
      const fetchEndDate = addDaysStr(endDate, OPEN_DATE_BUFFER_DAYS);
      const chunks = getChunks(startDate, fetchEndDate, 5); // 5-day chunks
      let allSales = [];
      let allDetails = [];
      
      // Start fetching costs in parallel
      const costPromise = fetch(`/api/cost`).then(async r => {
        if (!r.ok) {
          const errJson = await r.json().catch(() => ({}));
          throw new Error(errJson.error || `Cost API: HTTP ${r.status}`);
        }
        return r.json();
      });

      // หมวดหมู่เมนู (itemCode -> ชื่อหมวด) — ไม่บังคับ ถ้าโหลดไม่ได้แค่ไม่โชว์หมวด
      const menuGroupPromise = fetch(`/api/menugroup`)
        .then(r => (r.ok ? r.json() : {}))
        .catch(() => ({}));

      // ถ้าระบุสาขา → ดึงเฉพาะสาขานั้น (เร็วขึ้นมาก) ; ไม่ระบุ → ดึงทุกสาขาเหมือนเดิม
      const outletParam = selectedOutlet ? `&outlet=${encodeURIComponent(selectedOutlet)}` : '';

      // ออเดอร์เพิ่มเติมจาก Google Sheet (โต๊ะ 800) — แยกสาขาตามคอลัมน์ L แล้ว
      // ดึงทุกครั้ง (คำขอเดียว) แล้วค่อยกรองตามสาขาที่เลือกด้านล่าง เพื่อรองรับสาขาใหม่อัตโนมัติ
      // บันทึกการเตรียม/ทิ้งของสาขา HumLai — คำขอเดียวทั้งช่วง (ข้อมูลน้อย) · ดึงไม่ได้ไม่กระทบยอดขาย
      setHumlaiLogRaw([]);
      setHumlaiLogNote('');
      const prepWastePromise = fetch(`/api/humlai-prep-waste?start=${startDate}&end=${endDate}${outletParam}`)
        .then(r => (r.ok ? r.json() : { data: [], humlai: { ok: false, error: `HTTP ${r.status}` } }))
        .catch(e => ({ data: [], humlai: { ok: false, error: String(e?.message || e) } }));

      // บิล HumLai ที่ยกเลิก — คำขอเดียวทั้งช่วง แยกจากยอดขาย ดึงไม่ได้ไม่กระทบยอดขาย
      setHumlaiVoidBills([]);
      setHumlaiVoidItems([]);
      setHumlaiVoidNote('');
      const voidPromise = fetch(`/api/humlai-voided?start=${startDate}&end=${endDate}${outletParam}`)
        .then(r => (r.ok ? r.json() : { bills: [], items: [], humlai: { ok: false, error: `HTTP ${r.status}` } }))
        .catch(e => ({ bills: [], items: [], humlai: { ok: false, error: String(e?.message || e) } }));

      const extraPromise = fetch(`/api/extra-orders`)
        .then(r => r.ok ? r.json() : { sales: [], details: [] })
        .catch(() => ({ sales: [], details: [] }));

      for (let i = 0; i < chunks.length; i++) {
        const chunk = chunks[i];
        const chunkLabel = `${chunk.start} ถึง ${chunk.end}`;
        // บอกบนแถบความคืบหน้าว่ากำลังดึงอะไรอยู่ — ยิงทีละตัวแล้วแต่ละก้อนใช้เวลานานขึ้น
        // ถ้าไม่บอกว่าถึงไหนแล้ว คนดูจะนึกว่าค้าง
        const say = (what) => setLoadProgress({
          current: i,
          total: chunks.length,
          text: `กำลังดึง${what}ช่วง ${chunk.start} ถึง ${chunk.end} (ชุดที่ ${i + 1}/${chunks.length})`
        });
        // บอกบนแถบความคืบหน้าว่ากำลังลองใหม่อยู่ ไม่ใช่ค้าง (รอบหนึ่งรอได้ถึง 55 วิ)
        const onRetry = ({ attempt, total, chunkLabel: c }) => setLoadProgress(p => ({
          current: i, total: chunks.length, ...p,
          text: `ช่วง ${c} ตอบไม่ทัน กำลังลองใหม่ (ครั้งที่ ${attempt}/${total})...`,
        }));

        // ── ยิงบิลก่อน แล้วค่อยรายการ ไม่ยิงพร้อมกัน ──
        //
        // ฐานที่ร้านไม่มี index ตามวันที่ (Cpaid 3.4 แสนแถว · Ctrans 7.5 ล้านแถว —
        // ดู docs/fix-slow-sales-index.sql) ทุกคำขอจึงเท่ากับสแกนทั้งตาราง บนเครื่อง
        // 2 คอร์ RAM 4 GB ที่แคชได้ ~1.4 GB แต่ฐานใหญ่ 4.6 GB — ยิงสองคำขอพร้อมกัน
        // คือปล่อยให้สแกนคู่ขนานสองชุดแย่งซีพียูและแคชกันเอง ทั้งคู่ช้าลงพร้อมกัน
        // แล้วไปชนเพดาน 55 วิของฝั่ง Vercel พร้อมกัน = อาการ "ดึงแล้วมาบ้างไม่มาบ้าง"
        //
        // ยิงทีละตัวแล้วตอนฐานว่างจะรวมช้ากว่าเดิม แต่ตอนฐานหนัก (ซึ่งเป็นตอนที่พังจริง)
        // แต่ละคำขอได้เครื่องทั้งเครื่อง และตัวที่สองมักได้แคชที่ตัวแรกเพิ่งอุ่นไว้
        // หลักเดียวกับที่ fetchChunkJson หน่วงก่อนลองใหม่แทนที่จะยิงซ้ำทันที
        //
        // ⚠️ นี่เป็นแค่การลดอาการ ต้นเหตุคือ index ที่ยังไม่ได้สร้างที่เครื่องออฟฟิศ
        //    (node scripts/fix-sales-index.mjs — ขั้น Ctrans ต้องทำตอนปิดร้าน)
        //
        // ไม่ต้องใช้ allSettled แล้ว เพราะมีคำขอเดียวลอยอยู่ ณ เวลาหนึ่ง พังเมื่อไหร่
        // await โยนออกไปเอง ไม่มี promise ตัวอื่นค้างเป็น unhandled rejection
        say('บิล');
        const salesJson = await fetchChunkJson(
          `/api/sales?start=${chunk.start}&end=${chunk.end}${outletParam}`,
          'Sales API', chunkLabel, { onRetry });

        say('รายการ');
        const detailJson = await fetchChunkJson(
          `/api/detail?start=${chunk.start}&end=${chunk.end}${outletParam}`,
          'Detail API', chunkLabel, { onRetry });

        allSales = allSales.concat(normalizeArray(salesJson));
        allDetails = allDetails.concat(normalizeArray(detailJson));
      }

      // รวมออเดอร์เพิ่มเติมจาก Google Sheet (โต๊ะ 800) ก่อนกรองช่วงวัน
      // ถ้าเลือกสาขาเดียว กรองออเดอร์เพิ่มเติมให้เหลือเฉพาะสาขานั้น (API คืนมาทุกสาขา)
      //
      // ⚠️ จับแถวของ POS แยกไว้ก่อนรวม — ตัวเตือนท้ายบล็อกนี้ต้องนับสองต้นทางแยกกัน
      //    (ดู salesSourceNote) ไม่งั้นแถวจากชีทกลบอาการ "POS ไม่ส่งบิลมาเลย" จนไม่มีใครเห็น
      //    concat คืน array ใหม่เสมอ posSales จึงถือแถวของ POS ล้วน ๆ ต่อไปได้
      const posSales = allSales;
      const extra = await extraPromise;
      const extraSales = selectedOutlet
        ? (extra.sales || []).filter(r => String(r.outletID) === String(selectedOutlet))
        : (extra.sales || []);
      const extraDetails = selectedOutlet
        ? (extra.details || []).filter(r => String(r.outletID) === String(selectedOutlet))
        : (extra.details || []);
      allSales = allSales.concat(extraSales);
      allDetails = allDetails.concat(extraDetails);

      // ตัดสาขาที่ไม่นับรวม (lib/excludedBranches.js) ก่อนทุกอย่าง — ทุกหน้าในกลุ่ม ACC
      // (แดชบอร์ด/ยอดขาย/ยอดรายวัน/รายละเอียด/ค้นหารายไอเทม/ใบกำกับภาษี) อ่านจากชุดนี้
      const keepOutlet = r => isIncludedBranch(OUTLETS[parseInt(r.outletID ?? r.OutletID)]);
      allSales = allSales.filter(keepOutlet);
      allDetails = allDetails.filter(keepOutlet);

      // คัดเฉพาะแถวที่ "วันเปิดบิล" (startTime) อยู่ในช่วงที่เลือกจริง ๆ
      // (ตัดบิลส่วนเกินที่ดึงเผื่อมาจาก buffer ท้ายช่วงออก)
      const inDateRange = r => {
        const d = dateFromRow(r);
        return d >= startDate && d <= endDate;
      };
      // ช่วงเวลา: เทียบกับ "เวลาเปิดบิล" · เลือกทั้งวัน (00:00–23:59) = timeOk เป็น null กรองแค่วันแบบเดิม
      const timeOk = timeWindowCheck({ start: startDate, end: endDate, from: timeFrom, to: timeTo, mode: timeMode });
      const inOpenRange = !timeOk ? inDateRange
        : r => inDateRange(r) && timeOk(dateFromRow(r), timeFromRow(r));
      // รายการ (Ctrans/Orders) ต้องตามบิลของมัน — เวลาของรายการคือเวลาสั่ง ไม่ใช่เวลาเปิดบิล
      // (บิลเปิด 11:50 สั่งเพิ่ม 12:10 ถ้าตัดที่ 12:00 รายการต้องอยู่กับบิล ไม่งั้นยอดบิลกับรายการไม่ตรงกัน)
      // แถวที่ไม่มีบิล (เช่น โต๊ะ 500 เตรียมของ) ใช้เวลาของแถวเอง
      const billKey = r => `${r.outletID ?? r.OutletID ?? ''}|${String(r.checkID ?? r.CheckID ?? r.chkCheckID ?? '').trim()}`;
      const followBill = (bills) => {
        if (!timeOk) return inOpenRange;
        const byKey = new Map(bills.map(b => [billKey(b), b]));
        return r => {
          const b = String(r.chkCheckID ?? '').trim() ? byKey.get(billKey(r)) : null;
          return inOpenRange(b || r);
        };
      };
      // นับแยกก่อนกรองรวม — ไว้เทียบว่า "หายตอนกรอง" หรือ "ไม่มีมาแต่แรก" และของใครหาย
      // นับตามวันอย่างเดียว: ตัดด้วยช่วงเวลาจนเหลือ 0 บิล ไม่ใช่อาการ "POS ไม่ส่งข้อมูล"
      const posKept = posSales.filter(inDateRange).length;
      const sheetKept = extraSales.filter(inDateRange).length;
      const detailKeep = followBill(allSales);
      allSales = allSales.filter(inOpenRange);
      allDetails = allDetails.filter(detailKeep);
      setDataNote(salesSourceNote(posSales, posKept, sheetKept, startDate, endDate));

      setLoadProgress({
        current: chunks.length,
        total: chunks.length,
        text: 'กำลังโหลดข้อมูลราคาต้นทุน...'
      });

      const costJson = await costPromise;

      // หัก voucher1 (ส่วนลด/วอเชอร์ที่บวกอยู่ใน billTotal แต่ไม่ใช่รายได้จริง) ออกจาก billTotal
      // → billTotal สุทธิ = ยอดที่จ่ายจริง (= amount = ผลรวมรายการหลังหักส่วนลด)
      // ปกติ voucher1 = 0 จึงแตะเฉพาะบิลที่มีส่วนลดวอเชอร์ ทำให้ Gross ตรงกับ Total Sales
      applyVoucher1(allSales);

      // กรองโต๊ะ/ไอเทมที่ไม่นำมาคำนวณ (เช่น โต๊ะ 500/600, ไอเทมเตรียมของ)
      // บิลที่มีไอเทมยอดเหมา (290016 ข้าวกล่อง) → ตัดทั้งบิลออกจากยอดขาย
      // เก็บคีย์ทั้งจาก orderID และ checkID+outlet เพื่อจับให้ครบแม้ orderID ว่าง
      const isLumpSumBill = lumpSumBillChecker(allDetails);
      const cleanSales = allSales.filter(r => !isExcludedTable(r.tableID ?? r.TableID) && !isLumpSumBill(r));
      const cleanDetails = allDetails.filter(r =>
        !isExcludedTable(r.tableID ?? r.TableID) && !isExcludedItem(r.itemCode));
      // เก็บแถวที่ถูกตัดออก (โต๊ะ 600 + ไอเทม 206001/500002-500026) ไว้แสดงในการ์ด "ไม่นับ"
      const excludedDetails = allDetails.filter(r =>
        isExcludedTable(r.tableID ?? r.TableID) || isExcludedItem(r.itemCode));

      setSalesRaw(cleanSales);
      setSalesAllRaw(allSales);
      setDetailRaw(cleanDetails);
      setDetailAllRaw(allDetails);
      const prepWaste = await prepWastePromise;
      setHumlaiLogRaw((Array.isArray(prepWaste.data) ? prepWaste.data : []).filter(r => keepOutlet(r) && (!timeOk || inOpenRange(r))));
      setHumlaiLogNote(prepWaste.humlai && !prepWaste.humlai.ok && !prepWaste.humlai.skipped ? (prepWaste.humlai.error || 'ดึงไม่ได้') : '');
      const voided = await voidPromise;
      const voidBills = Array.isArray(voided.bills) ? voided.bills : [];
      const voidItemKeep = followBill(voidBills);
      setHumlaiVoidBills(voidBills.filter(r => keepOutlet(r) && inOpenRange(r)));
      setHumlaiVoidItems((Array.isArray(voided.items) ? voided.items : []).filter(r => keepOutlet(r) && voidItemKeep(r)));
      setHumlaiVoidNote(voided.humlai && !voided.humlai.ok && !voided.humlai.skipped ? (voided.humlai.error || 'ดึงไม่ได้') : '');
      setExcludedRaw(excludedDetails);
      setCostMap(costJson);
      setMenuGroupMap(await menuGroupPromise);
      setLoaded(true);
      setLoadedRange({ start: startDate, end: endDate });
      setLoadedLabel(rangeLabel({ start: startDate, end: endDate, from: timeFrom, to: timeTo, mode: timeMode }));

      // Prepopulate branch comparison with top 3 outlets by sales
      const outletTotals = {};
      allSales.forEach(r => {
        const outlet = r.outletID;
        outletTotals[outlet] = (outletTotals[outlet] || 0) + (parseFloat(r.billTotal) || 0);
      });
      const topOutlets = Object.entries(outletTotals)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([id]) => parseInt(id));
      setCompareOutlets(topOutlets);

    } catch (err) {
      console.error(err);
      setError('ไม่สามารถดึงข้อมูลได้: ' + err.message);
    } finally {
      setLoading(false);
      setLoadProgress(null);
    }
  }

  // ── ปุ่มเลือกช่วงด่วน: ตั้งวันที่แล้วค้นหาอัตโนมัติ ──
  const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const applyThisMonth = () => {
    const n = new Date();
    setStartDate(ymd(new Date(n.getFullYear(), n.getMonth(), 1)));
    setEndDate(ymd(n));
    setPendingSearch(true);
  };
  const applyLastMonth = () => {
    const n = new Date();
    setStartDate(ymd(new Date(n.getFullYear(), n.getMonth() - 1, 1)));
    setEndDate(ymd(new Date(n.getFullYear(), n.getMonth(), 0))); // วันสุดท้ายของเดือนก่อน
    setPendingSearch(true);
  };
  // เมื่อปุ่มด่วนตั้งวันที่เสร็จ (state อัปเดตแล้ว) → ค้นหาให้อัตโนมัติ
  useEffect(() => {
    if (!pendingSearch) return;
    setPendingSearch(false);
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingSearch]);

  function applyFilters(arr, cols, searchVal, colFilters, selectedBranch) {
    let d = [...arr];
    
    // Global filter by Branch selection in top bar
    if (selectedBranch) {
      d = d.filter(r => String(r.outletID) === String(selectedBranch));
    }

    // Global Search
    if (searchVal) {
      const q = searchVal.toLowerCase();
      d = d.filter(r => 
        cols.some(c => String(r[c.key] ?? '').toLowerCase().includes(q)) ||
        String(r.nameEng ?? '').toLowerCase().includes(q)
      );
    }

    // Column Filters (Excel-like multiselect)
    const activeF = Object.entries(colFilters).filter(([, vals]) => vals && vals.length > 0);
    if (activeF.length) {
      d = d.filter(row =>
        activeF.every(([key, selectedVals]) => {
          const val = getColFilterValue(row, key) || '-';
          return selectedVals.includes(val);
        })
      );
    }

    return d;
  }

  function sortArray(arr, col, asc) {
    if (!col) return arr;
    if (col === '_outletNo') col = 'outletID';
    return [...arr].sort((a, b) => {
      let va = a[col], vb = b[col];
      const na = parseFloat(va), nb = parseFloat(vb);
      if (!isNaN(na) && !isNaN(nb)) { va = na; vb = nb; }
      else { va = String(va ?? ''); vb = String(vb ?? ''); }
      return va < vb ? (asc ? -1 : 1) : va > vb ? (asc ? 1 : -1) : 0;
    });
  }
  // Map checkID to its total cost
  const salesCostMap = useMemo(() => {
    const map = {};
    if (!detailRaw.length || !costMap) return map;
    detailRaw.forEach(r => {
      if (r.void || !r.chkCheckID) return;
      const cid = String(r.chkCheckID);
      const qty = parseFloat(r.quantity || 0);
      const unitCost = parseFloat(costMap[r.itemCode] || 0);
      map[cid] = (map[cid] || 0) + (qty * unitCost);
    });
    return map;
  }, [detailRaw, costMap]);

  // Map checkID -> waiterName (พนักงานรับออเดอร์ จากข้อมูลรายละเอียด)
  const checkWaiterMap = useMemo(() => {
    const map = {};
    detailRaw.forEach(r => {
      if (!r.chkCheckID) return;
      const cid = String(r.chkCheckID);
      if (!map[cid] && r.waiterName) map[cid] = r.waiterName;
    });
    return map;
  }, [detailRaw]);

  // Map checkID -> { count, types } ของรายการที่ถูก void ในบิลนั้น (ไฮไลต์แดง + คอลัมน์ Void/VoidType)
  const checkVoidMap = useMemo(() => {
    const acc = {};
    detailRaw.forEach(r => {
      if (!r.chkCheckID || !r.void) return;
      const cid = String(r.chkCheckID);
      if (!acc[cid]) acc[cid] = { count: 0, types: new Set() };
      acc[cid].count += 1;
      const vt = String(r.voidType ?? '').trim();
      if (vt) acc[cid].types.add(vt);
    });
    const map = {};
    Object.entries(acc).forEach(([cid, v]) => { map[cid] = { count: v.count, types: [...v.types].join(', ') }; });
    return map;
  }, [detailRaw]);

  // Sales data with computed billCost attached
  const salesWithCost = useMemo(() => {
    return salesRaw.map(row => {
      const cid = String(row.checkID);
      const amt = parseFloat(row.amount || row.Amount || 0);
      const vatVal = parseFloat(row.vat || row.Vat || 0);
      return {
        ...row,
        billCost: salesCostMap[cid] ?? 0,
        vat: vatVal,
        beforeVat: amt - vatVal,
        waiterName: checkWaiterMap[cid] || '',
        voidCount: checkVoidMap[cid]?.count || 0,
        voidTypes: checkVoidMap[cid]?.types || ''
      };
    });
  }, [salesRaw, salesCostMap, checkWaiterMap, checkVoidMap]);

  // ตารางรายงานยอดการขาย = บิลปกติ + บิล HumLai ที่ยกเลิก (billVoided — แสดงขีดฆ่า ไม่นับในการ์ดสรุป)
  // ชุดนี้ใช้เฉพาะตารางหน้านี้ ส่วนอื่น (ยอดรายวัน แดชบอร์ด ฯลฯ) ยังอ่าน salesWithCost ที่ไม่มีบิลยกเลิก
  const salesTableRows = useMemo(() => {
    if (!humlaiVoidBills.length) return salesWithCost;
    const itemCount = {};
    humlaiVoidItems.forEach(r => { const k = String(r.chkCheckID); itemCount[k] = (itemCount[k] || 0) + 1; });
    return salesWithCost.concat(humlaiVoidBills.map(row => {
      const amt = parseFloat(row.amount || 0);
      const vatVal = parseFloat(row.vat || 0);
      return {
        ...row, vat: vatVal, beforeVat: amt - vatVal, billCost: 0,
        voidCount: itemCount[String(row.checkID)] || 0,
        voidTypes: [row.voidReason, row.voidedBy && `โดย ${row.voidedBy}`].filter(Boolean).join(' · '),
      };
    }));
  }, [salesWithCost, humlaiVoidBills, humlaiVoidItems]);

  // Processed Data
  const filteredSales = useMemo(() => {
    const d = applyFilters(salesTableRows, SALES_COLUMNS, salesSearch, salesColF, selectedOutlet);
    return sortArray(d, salesSort.col, salesSort.asc);
  }, [salesTableRows, salesSearch, salesColF, selectedOutlet, salesSort]);

  // Enrich detail rows with unit cost & line cost (ต้นทุน/หน่วย, ต้นทุนรวม)
  // หาชื่อหมวดจาก itemCode (เผื่อรหัสมี/ไม่มีศูนย์นำหน้า)
  // row = แถวขาย (ถ้ามี) — รหัสที่ไม่มีหมวดฝั่ง QC/RD (เมนู HumLai ที่ยังไม่ผูก HL:…) ใช้หมวดจาก HumLaiPOS แทน
  const groupOf = (code, row) => {
    const c = String(code ?? '').trim();
    return menuGroupMap[c] || menuGroupMap[c.replace(/^0+/, '')] || (row && row.hlCategory) || '';
  };

  // แถวที่ POS ไม่ได้ใส่เวลาสั่ง (เช่น ส่วนลด, ไอเทมโต๊ะ 500) ทำให้ช่องวันที่/เวลาสั่งว่าง —
  // เติมให้ครบ: ใช้เวลาสั่งของรายการอื่นในบิลเดียวกันก่อน ไม่มีค่อยใช้เวลาโพสต์/เวลาเปิดบิล
  // (เติมเฉพาะชุดที่แสดงในหน้านี้ ข้อมูลต้นทางที่ใช้คำนวณส่วนอื่นไม่ถูกแตะ)
  const detailsWithCost = useMemo(() => {
    const billKey = r => `${r.outletID ?? ''}|${String(r.chkCheckID ?? '').trim()}`;
    const billTime = {};
    detailAllRaw.forEach(r => {
      if (r.prtOrdTime && String(r.chkCheckID ?? '').trim() && !billTime[billKey(r)]) billTime[billKey(r)] = r.prtOrdTime;
    });
    return detailAllRaw.concat(humlaiLogRaw, humlaiVoidItems).map(r => {
      // บันทึกทิ้งของ HumLai มีมูลค่าที่คิดไว้ตอนบันทึก (logValue) → ใช้เป็นต้นทุนรวมตรง ๆ
      const logQty = parseFloat(r.quantity) || 0;
      const unitCost = r.logValue != null && logQty ? r.logValue / logQty : (costMap[r.itemCode] ?? 0);
      const prtOrdTime = r.prtOrdTime
        || (String(r.chkCheckID ?? '').trim() && billTime[billKey(r)])
        || r.postTime || r.startTime || '';
      const kind = detailKind(r);
      return { ...r, prtOrdTime, unitCost, lineCost: unitCost * (parseFloat(r.quantity) || 0), menuGroup: groupOf(r.itemCode, r),
        _kindKey: kind, _kind: DETAIL_KIND_LABEL[kind] };
    });
  }, [detailAllRaw, humlaiLogRaw, humlaiVoidItems, costMap, menuGroupMap]);

  // แถวตามตัวกรองทั้งหมด + ช่วงเวลา (ยังไม่แยกประเภท) — ใช้ทั้งการ์ดสรุปและตาราง
  const detailScoped = useMemo(() => {
    const d = applyFilters(detailsWithCost, DETAIL_COLUMNS, detailSearch, detailColF, selectedOutlet);
    return detailTimeFrom || detailTimeTo ? d.filter(r => inTimeRange(hhmmOf(r.prtOrdTime), detailTimeFrom, detailTimeTo)) : d;
  }, [detailsWithCost, detailSearch, detailColF, selectedOutlet, detailTimeFrom, detailTimeTo]);

  // การ์ดสรุป ขาย/เตรียม/ทิ้ง — ไม่นับรายการที่ยกเลิก (void)
  const detailKindSummary = useMemo(() => {
    const out = {};
    ['sale', 'prep', 'waste'].forEach(k => { out[k] = { rows: 0, lines: 0, qty: 0, gross: 0, cost: 0 }; });
    detailScoped.forEach(r => {
      const o = out[r._kindKey] || out.sale;
      o.rows += 1;
      if (r.void) return;
      o.lines += 1;
      o.qty += parseFloat(r.quantity) || 0;
      o.gross += parseFloat(r.grossPrice) || 0;
      o.cost += r.lineCost || 0;
    });
    return out;
  }, [detailScoped]);

  const filteredDetails = useMemo(() => {
    const d = detailKindSel === 'all' ? detailScoped : detailScoped.filter(r => r._kindKey === detailKindSel);
    return sortArray(d, detailSort.col, detailSort.asc);
  }, [detailScoped, detailKindSel, detailSort]);

  // บันทึกการเตรียมจากหลังบ้าน HumLai (สาขาที่ใช้ HumLai เช่น UHC) — นับเข้า "ต้นทุนโต๊ะเตรียม(กก)" ด้วย
  // สาขา NaraiPos คีย์วัตถุดิบโต๊ะเตรียมเป็น กก. (PREP_KG_ITEMS) ส่วน HumLai บันทึกเป็นสูตร/หม้อ/ชุด ตามหน่วยของรายการนั้น
  // ต้นทุน = logValue (ถ้า HumLai คิดไว้ตอนบันทึก) ไม่งั้น จำนวน × ต้นทุนต่อหน่วยของ SourceCode ใน QC/RD
  // จำนวนไม่รวมเข้า "กก." (หน่วยไม่เหมือนกัน) — นับแยกเป็นจำนวนบันทึก
  const humlaiPrepRows = useMemo(() => humlaiLogRaw.filter(r => r.kitchenLog === 'prep' && !r.void), [humlaiLogRaw]);
  const humlaiPrepCost = r => (r.logValue != null
    ? (parseFloat(r.logValue) || 0)
    : (costMap[r.itemCode] ?? 0) * (parseFloat(r.quantity) || 0));

  const dailyCostSplitMap = useMemo(() => {
    const map = {};
    if (!costMap || (!salesRaw.length && !humlaiPrepRows.length)) return map;

    // Map checkID -> tableID
    const checkTableIDMap = {};
    salesRaw.forEach(row => {
      checkTableIDMap[String(row.checkID)] = tableOrderType(row.tableID ?? row.TableID);
    });

    detailRaw.forEach(r => {
      if (r.void === 'V' || r.Void === 'V' || r.void) return;
      const d = dateFromRow(r);
      const oid = r.outletID;
      const key = `${d}_${oid}`;
      if (!map[key]) {
        map[key] = { dineInCost: 0, takeHomeCost: 0, deliveryCost: 0, prepCost: 0 };
      }
      const qty = parseFloat(r.quantity || r.Qty || 0);
      const code = String(r.itemCode || '');
      const costVal = parseFloat(costMap[code] || 0);
      const cost = qty * costVal;

      if (isPrepKgItem(code)) { map[key].prepCost += cost; return; }   // ต้นทุนโต๊ะเตรียม(กก) แยก

      const kind = checkTableIDMap[String(r.chkCheckID)] || 'dineIn';
      if (kind === 'takeHome') {
        map[key].takeHomeCost += cost;
      } else if (kind === 'delivery') {
        map[key].deliveryCost += cost;
      } else {
        map[key].dineInCost += cost;
      }
    });
    // บันทึกการเตรียมของ HumLai → ต้นทุนโต๊ะเตรียมของวัน/สาขานั้น
    humlaiPrepRows.forEach(r => {
      const key = `${dateFromRow(r)}_${r.outletID}`;
      if (!map[key]) map[key] = { dineInCost: 0, takeHomeCost: 0, deliveryCost: 0, prepCost: 0 };
      map[key].prepCost += humlaiPrepCost(r);
    });
    return map;
  }, [detailRaw, costMap, salesRaw, humlaiPrepRows]);

  // ค่าธรรมเนียม 2.5% (ไอเทม 101119) ต่อบิล — ยอดก่อน VAT (grossPrice ของรายการ)
  // ใช้แยกออกจากยอดขาย Dine-in/Take-Home/Delivery ไปแสดงในคอลัมน์ "ค่าธรรมเนียม 2.5%"
  const feeByCheckMap = useMemo(() => {
    const map = {};
    detailRaw.forEach(r => {
      if (r.void === 'V' || r.Void === 'V' || r.void) return;
      if (String(r.itemCode || '').trim() !== FEE_ITEM_CODE) return;
      const cid = String(r.chkCheckID);
      map[cid] = (map[cid] || 0) + (parseFloat(r.grossPrice || 0) || 0);
    });
    return map;
  }, [detailRaw]);

  const dailyBuffetItemsMap = useMemo(() => {
    const map = {};
    if (!detailRaw.length) return map;

    detailRaw.forEach(r => {
      if (r.void === 'V' || r.Void === 'V' || r.void) return;
      const d = dateFromRow(r);
      const oid = r.outletID;
      const key = `${d}_${oid}`;
      if (!map[key]) {
        map[key] = {
          buffet259Qty: 0,
          buffet259Amt: 0,
          buffet359Qty: 0,
          buffet359Amt: 0,
          kid159Qty: 0,
          kid159Amt: 0,
          kid109Qty: 0,
          kid109Amt: 0,
          kidFreeQty: 0,
          elderFreeQty: 0
        };
      }

      const qty = parseFloat(r.quantity || r.Qty || 0);
      const grossPrice = parseFloat(r.grossPrice || r.amount || 0);
      const code = String(r.itemCode || '').trim();

      if (code === '101107' || code === '101001') {
        map[key].buffet259Qty += qty;
        map[key].buffet259Amt += grossPrice;
      } else if (code === '101002') {
        map[key].buffet359Qty += qty;
        map[key].buffet359Amt += grossPrice;
      } else if (code === '101004' || code === '101104') {
        map[key].kid159Qty += qty;
        map[key].kid159Amt += grossPrice;
      } else if (code === '101108') {
        map[key].kid109Qty += qty;
        map[key].kid109Amt += grossPrice;
      } else if (code === '101005') {
        map[key].kidFreeQty += qty;
      } else if (code === '401087' || code === '401105' || code === '401112') {
        map[key].elderFreeQty += qty;
      }
    });
    return map;
  }, [detailRaw]);

  const dailyReportData = useMemo(() => {
    if (!salesRaw.length) return [];
    
    const groups = {};
    salesRaw.forEach(row => {
      const d = dateFromRow(row);
      const oid = row.outletID;
      const key = `${d}_${oid}`;
      if (!groups[key]) {
        groups[key] = [];
      }
      groups[key].push(row);
    });

    return Object.entries(groups).map(([key, bills]) => {
      const [date, outletStr] = key.split('_');
      const outletID = parseInt(outletStr);
      const name = OUTLETS[outletID] || 'Unknown';

      // 1. Order type Net Sales (amount - vat)
      let dineIn = 0;
      let takeHome = 0;
      let delivery = 0;
      let dineInBills = 0;
      let takeHomeBills = 0;
      let deliveryBills = 0;
      let serviceChg = 0;

      bills.forEach(r => {
        // ใช้ billTotal (ยอดจริงต่อบิล) เพื่อให้ตรงกับหน้ารายงานยอดขาย
        const billTotal = parseFloat(r.billTotal || r.BillTotal || r.amount || r.Amount || 0);
        // บิลยอดติดลบ (ปรับลด/คืนเงิน) → ตัดเป็น 0 ไม่นำเข้ายอด
        // เพราะ Total Sales ก็ไม่นับบิลยอดติดลบ การข้ามตรงนี้ทำให้ Gross = Total (ไม่เกิดส่วนต่างแจ้งเตือน)
        if (billTotal < 0) return;
        const vat = parseFloat(r.vat || r.Vat || 0);
        // ตัดค่าธรรมเนียม 2.5% (101119) ออกจากยอดขาย → ไปรวมในคอลัมน์ค่าธรรมเนียม (serviceChg)
        const fee = feeByCheckMap[String(r.checkID)] || 0;
        serviceChg += fee;
        const net = billTotal - vat - fee;

        // โต๊ะ 800 = ออเดอร์เพิ่มเติม XUM (Google Sheet) → นับเข้า Take-Home (net = ยอดก่อน VAT) · ดู tableOrderType
        const kind = tableOrderType(r.tableID ?? r.TableID);
        if (kind === 'takeHome') {
          takeHome += net;
          takeHomeBills++;
        } else if (kind === 'delivery') {
          delivery += net;
          deliveryBills++;
        } else {
          dineIn += net;
          dineInBills++;
        }
      });

      // 2. Net, Vat, Gross Sales (Net Sales รวมค่าธรรมเนียม 2.5% ด้วย เพื่อให้ Gross = Total Sales เท่าเดิม)
      const netSales = dineIn + takeHome + delivery + serviceChg;
      // vat รวมเฉพาะบิลที่ไม่ติดลบ (ให้สอดคล้องกับการตัดบิลยอดติดลบเป็น 0 ด้านบน)
      const vat = bills.reduce((sum, r) => {
        const bt = parseFloat(r.billTotal || r.BillTotal || r.amount || 0);
        if (bt < 0) return sum;
        return sum + parseFloat(r.vat || r.Vat || 0);
      }, 0);
      const grossSales = netSales + vat;

      // 4. Payments
      // นับช่องทางจ่ายเฉพาะบิลที่มียอดจริง (billTotal > 0) เพื่อกันบิล void/ยอด 0
      // ที่มีรับเงินค้างอยู่ (เช่น qr มีค่าแต่ billTotal=0) ไม่ให้ทำให้ Total Sales เกิน Gross
      const paidBills = bills.filter(r => parseFloat(r.billTotal || r.BillTotal || r.amount || 0) > 0);

      const cash = paidBills.reduce((sum, r) => sum + billChannelAmount(r, 'cash'), 0);
      const credit = paidBills.reduce((sum, r) => sum + billChannelAmount(r, 'credit'), 0);
      const qrCredit = paidBills.reduce((sum, r) => sum + billChannelAmount(r, 'qrCredit'), 0);
      const qr = paidBills.reduce((sum, r) => sum + billChannelAmount(r, 'qr'), 0);
      const oc = paidBills.reduce((sum, r) => sum + parseFloat(r.oc || r._OC || r._oc || 0), 0);

      const grab = paidBills.reduce((sum, r) => {
        const pt = String(r.paidType || r.PaidType || '').toUpperCase();
        if (pt.includes('GRAB')) return sum + parseFloat(r.billTotal || r.BillTotal || r.amount || 0);
        return sum + parseFloat(r.grab || 0);
      }, 0);

      const robinhood = paidBills.reduce((sum, r) => {
        const pt = String(r.paidType || r.PaidType || '').toUpperCase();
        if (pt.includes('ROBINHOOD')) return sum + parseFloat(r.billTotal || r.BillTotal || r.amount || 0);
        return sum + parseFloat(r.robinhood || 0);
      }, 0);

      const shopee = paidBills.reduce((sum, r) => {
        const pt = String(r.paidType || r.PaidType || '').toUpperCase();
        if (pt.includes('SHOPEE')) return sum + parseFloat(r.billTotal || r.BillTotal || r.amount || 0);
        return sum + parseFloat(r.shopee || 0);
      }, 0);

      const lineMan = paidBills.reduce((sum, r) => {
        const pt = String(r.paidType || r.PaidType || '').toUpperCase();
        if (pt.includes('LINE MAN') || pt.includes('LINEMAN')) return sum + parseFloat(r.billTotal || r.BillTotal || r.amount || 0);
        return sum + parseFloat(r.lineMan || 0);
      }, 0);

      const voucher = paidBills.reduce((sum, r) => {
        const fromCol = parseFloat(r.voucher || r._Voucher || r._voucher || 0);
        const pt = String(r.paidType || r.PaidType || '').toUpperCase();
        const fromPt = pt.includes('VOUCHER') ? parseFloat(r.billTotal || r.BillTotal || r.amount || 0) : 0;
        return sum + Math.max(fromCol, fromPt);
      }, 0);

      const alipay = paidBills.reduce((sum, r) => {
        const fromCol = parseFloat(r.alipay || r._Alipay || r._alipay || 0);
        const pt = String(r.paidType || r.PaidType || '').toUpperCase();
        const fromPt = pt.includes('ALIPAY') ? parseFloat(r.billTotal || r.BillTotal || r.amount || 0) : 0;
        return sum + Math.max(fromCol, fromPt);
      }, 0);

      const wechat = paidBills.reduce((sum, r) => {
        const fromCol = parseFloat(r.weChat || r.wechat || r._WeChat || r._wechat || 0);
        const pt = String(r.paidType || r.PaidType || '').toUpperCase();
        const fromPt = pt.includes('WECHAT') ? parseFloat(r.billTotal || r.BillTotal || r.amount || 0) : 0;
        return sum + Math.max(fromCol, fromPt);
      }, 0);

      const copay = paidBills.reduce((sum, r) => {
        const pt = String(r.paidType || r.PaidType || '').toUpperCase();
        if (pt.includes('SPAYLATE2') || pt.includes('คนละครึ่ง') || pt.includes('HALF')) return sum + parseFloat(r.billTotal || r.BillTotal || r.amount || 0);
        return sum + parseFloat(r.copay || 0);
      }, 0);

      const catering = paidBills.reduce((sum, r) => {
        const pt = String(r.paidType || r.PaidType || '').toUpperCase();
        if (pt.includes('CATERING') || pt.includes('จัดเลี้ยง')) return sum + parseFloat(r.billTotal || r.BillTotal || r.amount || 0);
        return sum + parseFloat(r.catering || 0);
      }, 0);

      const gojek = paidBills.reduce((sum, r) => {
        const pt = String(r.paidType || r.PaidType || '').toUpperCase();
        if (pt.includes('GOJEK')) return sum + parseFloat(r.billTotal || r.BillTotal || r.amount || 0);
        return sum + parseFloat(r.gojek || 0);
      }, 0);

      // Total Sales = sum of all payment methods
      const totalSales = cash + credit + qrCredit + qr + oc + grab + robinhood + shopee + lineMan + voucher + alipay + wechat + copay + catering + gojek;

      const billCount = bills.length;

      const costData = dailyCostSplitMap[key] || { dineInCost: 0, takeHomeCost: 0, deliveryCost: 0, prepCost: 0 };
      const dineInCost = costData.dineInCost;
      const takeHomeCost = costData.takeHomeCost;
      const deliveryCost = costData.deliveryCost;
      const prepCost = costData.prepCost;
      const totalCost = dineInCost + takeHomeCost + deliveryCost;   // ไม่รวม prep

      const buffetData = dailyBuffetItemsMap[key] || {
        buffet259Qty: 0,
        buffet259Amt: 0,
        buffet359Qty: 0,
        buffet359Amt: 0,
        kid159Qty: 0,
        kid159Amt: 0,
        kid109Qty: 0,
        kid109Amt: 0,
        kidFreeQty: 0,
        elderFreeQty: 0
      };

      // จำนวนหัว
      // - สาขา 501, 503: ดึงจาก Cover All (ผลรวม coverAll ของทุกบิลในวัน+สาขานั้น)
      // - สาขาอื่น: จำนวนหัวที่ "จ่ายเงิน" = ผลรวมจานบุฟเฟต์ที่ขายจริง (ไม่รวมเด็กฟรี 101005)
      const COVERALL_OUTLETS = [501, 503];
      const totalCovers = COVERALL_OUTLETS.includes(outletID)
        ? bills.reduce((s, r) => {
            // ข้ามบิลยอดติดลบ (ปรับลด/คืนเงิน) ไม่ให้นับจำนวนหัวซ้ำ
            if ((parseFloat(r.billTotal ?? r.BillTotal ?? r.amount ?? 0) || 0) < 0) return s;
            return s + (parseFloat(r.coverAll ?? r.CoverAll ?? 0) || 0);
          }, 0)
        : buffetData.buffet259Qty + buffetData.buffet359Qty + buffetData.kid159Qty + buffetData.kid109Qty;

      const costPct = netSales > 0 ? (totalCost / netSales) * 100 : 0;

      return {
        date,
        outletID,
        name,
        dineIn,
        takeHome,
        takeHomeBills,
        takeHomeCost,
        delivery,
        deliveryBills,
        deliveryCost,
        serviceChg,
        netSales,
        vat,
        grossSales,
        cash,
        credit,
        qrCredit,
        qr,
        oc,
        grab,
        robinhood,
        shopee,
        lineMan,
        voucher,
        alipay,
        wechat,
        copay,
        catering,
        gojek,
        totalSales,
        billCount,
        totalCovers,
        totalCost,
        prepCost,
        dineInBills,
        dineInCost,
        buffet259Qty: buffetData.buffet259Qty,
        buffet259Amt: buffetData.buffet259Amt,
        buffet359Qty: buffetData.buffet359Qty,
        buffet359Amt: buffetData.buffet359Amt,
        kid159Qty: buffetData.kid159Qty,
        kid159Amt: buffetData.kid159Amt,
        kid109Qty: buffetData.kid109Qty,
        kid109Amt: buffetData.kid109Amt,
        kidFreeQty: buffetData.kidFreeQty,
        elderFreeQty: buffetData.elderFreeQty,
        costPct
      };
    }).sort((a, b) => b.date.localeCompare(a.date) || a.outletID - b.outletID);
  }, [salesRaw, dailyCostSplitMap, dailyBuffetItemsMap, feeByCheckMap]);

  const filteredDailyReport = useMemo(() => {
    let d = [...dailyReportData];
    
    // Global filter by Branch selection in top bar
    if (selectedOutlet) {
      d = d.filter(r => String(r.outletID) === String(selectedOutlet));
    }

    // Global Search (search by date or branch name/ID)
    if (dailySearch) {
      const q = dailySearch.toLowerCase();
      d = d.filter(r => 
        String(r.date).toLowerCase().includes(q) ||
        String(r.outletID).toLowerCase().includes(q) ||
        String(r.name).toLowerCase().includes(q)
      );
    }

    // Column Filters (Excel-like multiselect)
    const activeF = Object.entries(dailyColF).filter(([, vals]) => vals && vals.length > 0);
    if (activeF.length) {
      d = d.filter(row =>
        activeF.every(([key, selectedVals]) => {
          const val = getDailyColFilterValue(row, key) || '-';
          return selectedVals.includes(val);
        })
      );
    }

    // Sorting
    if (dailySort.col) {
      const col = dailySort.col;
      const asc = dailySort.asc;
      d.sort((a, b) => {
        let va = a[col], vb = b[col];
        const na = parseFloat(va), nb = parseFloat(vb);
        if (!isNaN(na) && !isNaN(nb)) { va = na; vb = nb; }
        else { va = String(va ?? ''); vb = String(vb ?? ''); }
        return va < vb ? (asc ? -1 : 1) : va > vb ? (asc ? 1 : -1) : 0;
      });
    }

    return d;
  }, [dailyReportData, dailySearch, dailyColF, selectedOutlet, dailySort]);

  // วัน/สาขา ที่ Total Sales ไม่ตรงกับ Gross Sales (ใช้แจ้งเตือนหลังดึงข้อมูล)
  const dailyDiffRows = useMemo(() =>
    dailyReportData
      .filter(r => Math.abs((r.grossSales || 0) - (r.totalSales || 0)) > 0.01)
      .map(r => ({ date: r.date, outletID: r.outletID, gross: r.grossSales, total: r.totalSales, diff: r.grossSales - r.totalSales }))
      .sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.outletID - b.outletID),
    [dailyReportData]);

  // สรุป Void รายวัน แยกตามสาขา (ใช้แจ้งเตือนในหน้ายอดรายวัน — กดสาขาเพื่อดูบิลได้)
  const dailyVoidSummary = useMemo(() => {
    const byDate = {};
    salesWithCost.forEach(r => {
      if (!(r.voidCount > 0)) return;
      const d = dateFromRow(r);
      const oid = r.outletID;
      if (!byDate[d]) byDate[d] = { date: d, bills: 0, items: 0, branches: {} };
      byDate[d].bills += 1;
      byDate[d].items += r.voidCount;
      if (!byDate[d].branches[oid]) byDate[d].branches[oid] = { outletID: oid, bills: 0, items: 0 };
      byDate[d].branches[oid].bills += 1;
      byDate[d].branches[oid].items += r.voidCount;
    });
    return Object.values(byDate)
      .map(x => ({ ...x, branches: Object.values(x.branches).sort((a, b) => b.bills - a.bills) }))
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [salesWithCost]);

  // Tab 1 (Dashboard) Calculations
  const stats = useMemo(() => {
    const sales = selectedOutlet 
      ? salesRaw.filter(r => String(r.outletID) === String(selectedOutlet)) 
      : salesRaw;

    const details = selectedOutlet
      ? detailRaw.filter(r => String(r.outletID) === String(selectedOutlet))
      : detailRaw;

    const count = sales.length;
    const memberCount = sales.reduce((n, r) => n + (hasMemberTel(r) ? 1 : 0), 0);
    const sumAmount = sales.reduce((s, r) => s + (parseFloat(r.amount) || 0), 0);
    const sumBill = sales.reduce((s, r) => s + (parseFloat(r.billTotal) || 0), 0);
    const sumVat = sales.reduce((s, r) => s + (parseFloat(r.vat || r.Vat || 0) || 0), 0);
    const sumBeforeVat = sumBill - sumVat;
    // จำนวนคน = ผลรวมจำนวนไอเทมบุฟเฟ่ 101001-101004 (ไม่นับรายการ void)
    const sumCover = details.reduce((s, r) => {
      if (r.void) return s;
      return COVER_ITEMS.indexOf(parseInt(r.itemCode)) >= 0 ? s + (parseFloat(r.quantity) || 0) : s;
    }, 0);
    const avgBill = count ? sumBill / count : 0;

    // ต้นทุน: แยกวัตถุดิบโต๊ะเตรียม(กก) ออกจากต้นทุนที่ใช้คิดกำไร
    let sumCost = 0, sumPrepCost = 0;
    details.forEach(r => {
      if (r.void) return;
      const c = (costMap[r.itemCode] ?? 0) * (parseFloat(r.quantity) || 0);
      if (isPrepKgItem(r.itemCode)) sumPrepCost += c;
      else sumCost += c;
    });
    // บันทึกการเตรียมของ HumLai (ไม่อยู่ในต้นทุนที่คิดกำไร เหมือนโต๊ะเตรียมของ NaraiPos)
    humlaiPrepRows.forEach(r => {
      if (selectedOutlet && String(r.outletID) !== String(selectedOutlet)) return;
      sumPrepCost += humlaiPrepCost(r);
    });

    const sumProfit = sumBeforeVat - sumCost;

    return { count, memberCount, sumAmount, sumBill, sumVat, sumBeforeVat, sumCover, avgBill, sumCost, sumPrepCost, sumProfit };
  }, [salesRaw, detailRaw, selectedOutlet, costMap, humlaiPrepRows]);

  // โหลดยอดใบเบิก (food-cost) ตามช่วงวันที่ที่แดชบอร์ดโหลดไว้ — เฉพาะคนที่มีสิทธิ์ ACC › ต้นทุนใบเบิกสาขา
  const canFoodCost = can('foodCost');
  useEffect(() => {
    const key = loaded && canFoodCost && loadedRange?.start ? `${loadedRange.start}~${loadedRange.end}` : '';
    if (!key) return undefined;
    let alive = true;
    setFoodCostChunk({ key, loading: true, error: '', data: null });
    fetch(`/api/food-cost?start=${loadedRange.start}&end=${loadedRange.end}`)
      .then(r => r.json().catch(() => null).then(j => {
        if (!j || j.status !== 'success') throw new Error(j?.message || `HTTP ${r.status}`);
        return j;
      }))
      .then(data => { if (alive) setFoodCostChunk({ key, loading: false, error: '', data }); })
      .catch(e => { if (alive) setFoodCostChunk({ key, loading: false, error: e.message || 'โหลดไม่สำเร็จ', data: null }); });
    return () => { alive = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, canFoodCost, loadedRange?.start, loadedRange?.end]);

  // ยอดใบเบิกต่อ outletID (สาขาที่ไม่มี outletId ในผล food-cost → หาจากรหัสสาขาในตาราง OUTLETS)
  const withdrawByOutlet = useMemo(() => {
    const out = {};
    const byCode = Object.fromEntries(Object.entries(OUTLETS).map(([id, code]) => [String(code).toLowerCase(), id]));
    for (const b of foodCostChunk.data?.branches || []) {
      const oid = String(b.outletId || byCode[String(b.code || '').toLowerCase()] || '');
      if (!oid) continue;
      const x = out[oid] || (out[oid] = { outletID: oid, code: String(b.code || '').toUpperCase(), withdraw: 0, sup: 0 });
      x.withdraw += Number(b.withdraw) || 0;
      x.sup += Number(b.sup) || 0;
    }
    return out;
  }, [foodCostChunk.data]);

  // ตัวเลขของ "ทุกการ์ดแดชบอร์ด" แยกตามสาขา — ใช้ทั้งใน modal จำนวนบิลและปุ่มส่งออก Excel ของทุกการ์ด
  // เคารพตัวกรองสาขาที่เลือกอยู่ และใช้ชุดข้อมูล/กติกาเดียวกับ stats เป๊ะ (แถวรวมท้ายตารางจึงตรงกับหน้าการ์ด)
  const branchCardStats = useMemo(() => {
    const pick = arr => selectedOutlet ? arr.filter(r => String(r.outletID) === String(selectedOutlet)) : arr;
    const g = {};
    const rowOf = oid => {
      const k = String(oid);
      if (!g[k]) g[k] = {
        outletID: oid, name: OUTLETS[parseInt(oid)] || k,
        bills: 0, memberBills: 0, gross: 0, vat: 0,
        cost: 0, prepCost: 0, prepQty: 0, covers: 0, excludedQty: 0, excludedCost: 0, withdraw: 0,
      };
      return g[k];
    };

    pick(salesRaw).forEach(r => {
      const x = rowOf(r.outletID ?? r.OutletID);
      x.bills += 1;
      if (hasMemberTel(r)) x.memberBills += 1;
      x.gross += parseFloat(r.billTotal) || 0;
      x.vat += parseFloat(r.vat || r.Vat || 0) || 0;
    });

    pick(detailRaw).forEach(r => {
      if (r.void) return;
      const x = rowOf(r.outletID ?? r.OutletID);
      const qty = parseFloat(r.quantity) || 0;
      const c = (costMap[r.itemCode] ?? 0) * qty;
      if (isPrepKgItem(r.itemCode)) { x.prepCost += c; x.prepQty += qty; }
      else x.cost += c;
      if (COVER_ITEMS.indexOf(parseInt(r.itemCode)) >= 0) x.covers += qty;
    });

    // บันทึกการเตรียมของ HumLai: ต้นทุนเข้าต้นทุนโต๊ะเตรียม · จำนวนไม่รวมเข้า กก. (หน่วยเป็นสูตร/หม้อ)
    pick(humlaiPrepRows).forEach(r => {
      rowOf(r.outletID).prepCost += humlaiPrepCost(r);
    });

    // ยอดใบเบิกจริง (food-cost) — เฉพาะสาขาที่นับรวม
    pick(Object.values(withdrawByOutlet)).forEach(w => {
      if (!isIncludedBranch(OUTLETS[parseInt(w.outletID)] || w.code)) return;
      if (w.withdraw) rowOf(w.outletID).withdraw += w.withdraw;
    });

    pick(excludedRaw).forEach(r => {
      if (r.void) return;
      const x = rowOf(r.outletID ?? r.OutletID);
      const qty = parseFloat(r.quantity) || 0;
      x.excludedQty += qty;
      x.excludedCost += (costMap[r.itemCode] ?? 0) * qty;
    });

    // ค่าที่คำนวณต่อ (%, ค่าเฉลี่ย) ต้องหาใหม่จากยอดรวม ไม่ใช่เฉลี่ยของสาขา — แถวรวมจึงถูกต้อง
    const derive = x => {
      const beforeVat = x.gross - x.vat;
      return {
        ...x, beforeVat,
        profit: beforeVat - x.cost,
        costPct: beforeVat > 0 ? (x.cost / beforeVat) * 100 : 0,
        profitPct: beforeVat > 0 ? ((beforeVat - x.cost) / beforeVat) * 100 : 0,
        avgBill: x.bills ? x.gross / x.bills : 0,
        memberPct: x.bills ? (x.memberBills / x.bills) * 100 : 0,
        spendPerHead: x.covers > 0 ? beforeVat / x.covers : 0,
        withdrawPct: beforeVat > 0 ? (x.withdraw / beforeVat) * 100 : 0,
      };
    };

    const raws = Object.values(g);
    const SUM_KEYS = ['bills', 'memberBills', 'gross', 'vat', 'cost', 'prepCost', 'prepQty', 'covers', 'excludedQty', 'excludedCost', 'withdraw'];
    const totalRaw = raws.reduce((t, x) => {
      SUM_KEYS.forEach(k => { t[k] += x[k]; });
      return t;
    }, { outletID: '', name: 'รวมทั้งหมด', ...Object.fromEntries(SUM_KEYS.map(k => [k, 0])) });

    return {
      rows: raws.map(derive).sort((a, b) => b.beforeVat - a.beforeVat),
      total: derive(totalRaw),
    };
  }, [salesRaw, detailRaw, excludedRaw, selectedOutlet, costMap, humlaiPrepRows, withdrawByOutlet]);

  // การ์ด "จำนวนบิลทั้งหมด" กดแล้วดูได้ว่าสาขาไหนกี่บิล และมีบิลสมาชิกกี่ใบ (เรียงบิลมาก→น้อย)
  const billBranchBreakdown = useMemo(
    () => [...branchCardStats.rows].sort((a, b) => b.bills - a.bills),
    [branchCardStats]
  );

  // การ์ดแดชบอร์ด: แสดงเป็นตัวเงิน หรือ % ของยอดขาย(ก่อน VAT) ตามโหมดที่เลือก
  const dashMoney = (v) => {
    if (dashValueMode !== 'percent') return fmtMoney(v);
    const base = stats.sumBeforeVat || 0;
    if (!(base > 0)) return '—';
    return `${((parseFloat(v) || 0) / base * 100).toFixed(1)}%`;
  };

  // Breakdown ต้นทุนต่อไอเทม (ใช้ในการ์ดต้นทุนแดชบอร์ดที่กดได้)
  const costBreakdown = useMemo(() => {
    const details = selectedOutlet
      ? detailRaw.filter(r => String(r.outletID) === String(selectedOutlet))
      : detailRaw;
    const grouped = {};
    details.forEach(r => {
      if (r.void) return;
      if (isPrepKgItem(r.itemCode)) return;   // ต้นทุนโต๊ะเตรียม(กก) แยกไปการ์ดอื่น
      const code = String(r.itemCode || '');
      const unitCost = costMap[code] ?? 0;
      const qty = parseFloat(r.quantity) || 0;
      if (!grouped[code]) grouped[code] = { itemCode: code, name: r.nameThai || r.nameEng || '-', unitCost, qty: 0, totalCost: 0 };
      grouped[code].qty += qty;
      grouped[code].totalCost += unitCost * qty;
    });
    return Object.values(grouped).filter(g => g.totalCost > 0).sort((a, b) => b.totalCost - a.totalCost);
  }, [detailRaw, selectedOutlet, costMap]);

  // รวมบันทึกการเตรียมของ HumLai เข้ากลุ่มรายไอเทม (แยกตามรหัส + ชื่อพร้อมหน่วย — หน่วยต่างกันไม่รวมกัน)
  const addHumlaiPrep = (grouped, rows) => {
    rows.forEach(r => {
      const code = String(r.itemCode || '');
      const key = `hl|${code}|${r.nameThai || ''}`;
      const qty = parseFloat(r.quantity) || 0;
      if (!grouped[key]) grouped[key] = { itemCode: code, name: `${r.nameThai || '-'} · HumLai`, unitCost: 0, qty: 0, totalCost: 0, humlai: true, logs: 0 };
      const g = grouped[key];
      g.qty += qty;
      g.logs += 1;
      g.totalCost += humlaiPrepCost(r);
      g.unitCost = g.qty ? g.totalCost / g.qty : (costMap[code] ?? 0);
    });
  };

  // Breakdown ต้นทุนโต๊ะเตรียม(กก) — ไอเทมวัตถุดิบ (กก) + บันทึกการเตรียมของ HumLai
  const prepBreakdown = useMemo(() => {
    const details = selectedOutlet
      ? detailRaw.filter(r => String(r.outletID) === String(selectedOutlet))
      : detailRaw;
    const grouped = {};
    details.forEach(r => {
      if (r.void) return;
      if (!isPrepKgItem(r.itemCode)) return;
      const code = String(r.itemCode || '');
      const unitCost = costMap[code] ?? 0;
      const qty = parseFloat(r.quantity) || 0;
      if (!grouped[code]) grouped[code] = { itemCode: code, name: r.nameThai || r.nameEng || '-', unitCost, qty: 0, totalCost: 0 };
      grouped[code].qty += qty;
      grouped[code].totalCost += unitCost * qty;
    });
    addHumlaiPrep(grouped, selectedOutlet ? humlaiPrepRows.filter(r => String(r.outletID) === String(selectedOutlet)) : humlaiPrepRows);
    return Object.values(grouped).sort((a, b) => b.totalCost - a.totalCost);
  }, [detailRaw, selectedOutlet, costMap, humlaiPrepRows]);

  // จำนวน กก. นับเฉพาะวัตถุดิบโต๊ะเตรียมของ NaraiPos — บันทึก HumLai หน่วยเป็นสูตร/หม้อ นับแยกเป็นจำนวนบันทึก
  const prepStats = useMemo(() => ({
    totalQty: prepBreakdown.reduce((s, c) => s + (c.humlai ? 0 : c.qty), 0),
    totalCost: prepBreakdown.reduce((s, c) => s + c.totalCost, 0),
    lines: prepBreakdown.length,
    humlaiLogs: prepBreakdown.reduce((s, c) => s + (c.humlai ? c.logs : 0), 0),
  }), [prepBreakdown]);

  // รายละเอียดต้นทุนต่อ "วัน+สาขา" (ใช้ตอนกดเซลล์ในตารางรายวัน) — type: 'cost' (หลัก) หรือ 'prep'
  const dailyCostDetail = useMemo(() => {
    const { open, type, date, outletID } = dailyCostModal;
    if (!open) return { rows: [], totalCost: 0, totalQty: 0 };
    const grouped = {};
    detailRaw.forEach(r => {
      if (r.void) return;
      if (dateFromRow(r) !== date || String(r.outletID) !== String(outletID)) return;
      const isPrep = isPrepKgItem(r.itemCode);
      if (type === 'prep' ? !isPrep : isPrep) return;
      const code = String(r.itemCode || '');
      const unitCost = costMap[code] ?? 0;
      const qty = parseFloat(r.quantity) || 0;
      if (!grouped[code]) grouped[code] = { itemCode: code, name: r.nameThai || r.nameEng || '-', unitCost, qty: 0, totalCost: 0 };
      grouped[code].qty += qty;
      grouped[code].totalCost += unitCost * qty;
    });
    if (type === 'prep') {
      addHumlaiPrep(grouped, humlaiPrepRows.filter(r => dateFromRow(r) === date && String(r.outletID) === String(outletID)));
    }
    let rows = Object.values(grouped).sort((a, b) => b.totalCost - a.totalCost);
    if (type === 'cost') rows = rows.filter(g => g.totalCost > 0);
    return {
      rows,
      totalCost: rows.reduce((s, c) => s + c.totalCost, 0),
      totalQty: rows.reduce((s, c) => s + (c.humlai ? 0 : c.qty), 0),
    };
  }, [dailyCostModal, detailRaw, costMap, humlaiPrepRows]);

  // Breakdown รายการโต๊ะ 500/600 ที่ไม่ถูกนำมาคำนวณ (แยกตามโต๊ะ + ไอเทม)
  const excludedBreakdown = useMemo(() => {
    const rows = selectedOutlet
      ? excludedRaw.filter(r => String(r.outletID) === String(selectedOutlet))
      : excludedRaw;
    const grouped = {};
    rows.forEach(r => {
      if (r.void) return;
      const code = String(r.itemCode || '');
      const tid = parseInt(r.tableID ?? r.TableID) || 0;
      const reason = isExcludedTable(tid) ? `โต๊ะ ${tid}` : 'ไอเทมเตรียม';
      const key = reason + '|' + code;
      const unitCost = costMap[code] ?? 0;
      const qty = parseFloat(r.quantity) || 0;
      if (!grouped[key]) grouped[key] = { reason, tableID: tid, itemCode: code, name: r.nameThai || r.nameEng || '-', unitCost, qty: 0, totalCost: 0 };
      grouped[key].qty += qty;
      grouped[key].totalCost += unitCost * qty;
    });
    return Object.values(grouped).sort((a, b) => b.totalCost - a.totalCost || b.qty - a.qty);
  }, [excludedRaw, selectedOutlet, costMap]);

  const excludedStats = useMemo(() => ({
    totalQty: excludedBreakdown.reduce((s, c) => s + c.qty, 0),
    totalCost: excludedBreakdown.reduce((s, c) => s + c.totalCost, 0),
    lines: excludedBreakdown.length,
  }), [excludedBreakdown]);

  // Tab 2 (Sales Report) stats
  const salesTabStats = useMemo(() => {
    if (!filteredSales.length) {
      return { totalRevenue: 0, totalBeforeVat: 0, totalCost: 0, totalProfit: 0, totalVat: 0 };
    }
    // บิลที่ยกเลิกทั้งบิล (billVoided) อยู่ในตารางให้เห็นเท่านั้น ไม่นับยอด
    const counted = filteredSales.filter(r => !r.billVoided);
    const filteredCheckIDs = new Set(counted.map(r => String(r.checkID)));
    const totalRevenue = counted.reduce((sum, r) => sum + (parseFloat(r.billTotal) || 0), 0);
    const totalVat = counted.reduce((sum, r) => sum + (parseFloat(r.vat || r.Vat || 0) || 0), 0);
    const totalCost = detailRaw.reduce((sum, r) => {
      if (r.void || !r.chkCheckID) return sum;
      if (isPrepKgItem(r.itemCode)) return sum;   // แยกต้นทุนโต๊ะเตรียม(กก) ออกจากกำไร
      if (filteredCheckIDs.has(String(r.chkCheckID))) {
        const unitCost = costMap[r.itemCode] ?? 0;
        const qty = parseFloat(r.quantity) || 0;
        return sum + (unitCost * qty);
      }
      return sum;
    }, 0);
    const totalBeforeVat = totalRevenue - totalVat;
    const totalProfit = totalBeforeVat - totalCost;
    return { totalRevenue, totalBeforeVat, totalCost, totalProfit, totalVat };
  }, [filteredSales, detailRaw, costMap]);

  // Chart 1: Daily Sales Trend
  const dailyChartData = useMemo(() => {
    const sales = selectedOutlet 
      ? salesRaw.filter(r => String(r.outletID) === String(selectedOutlet)) 
      : salesRaw;

    const grouped = {};
    sales.forEach(r => {
      const d = dateFromRow(r);
      grouped[d] = (grouped[d] || 0) + (parseFloat(r.billTotal) || 0);
    });

    return Object.entries(grouped)
      .map(([date, total]) => ({ date, total }))
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [salesRaw, selectedOutlet]);

  // Chart 2: Sales by Branch
  const branchChartData = useMemo(() => {
    const grouped = {};
    salesRaw.forEach(r => {
      const b = r.outletID;
      if (!grouped[b]) {
        grouped[b] = { total: 0, covers: 0 };
      }
      grouped[b].total += parseFloat(r.billTotal) || 0;
      grouped[b].covers += parseFloat(r.cover) || 0;
    });

    return Object.entries(grouped)
      .map(([outletID, data]) => ({
        outletID: parseInt(outletID),
        name: outletLabel(outletID),
        total: data.total,
        covers: data.covers
      }));
  }, [salesRaw]);

  const sortedBranchChartData = useMemo(() => {
    return [...branchChartData].sort((a, b) => {
      if (branchChartMode === 'covers') {
        return b.covers - a.covers;
      }
      return b.total - a.total;
    });
  }, [branchChartData, branchChartMode]);

  // Chart 3: Top Selling Menu Items
  const menuChartData = useMemo(() => {
    const details = selectedOutlet
      ? detailRaw.filter(r => String(r.outletID) === String(selectedOutlet))
      : detailRaw;

    const grouped = {};
    details.forEach(r => {
      if (r.void) return; // ignore voided transactions
      const name = r.nameThai || 'Unknown';
      grouped[name] = (grouped[name] || 0) + (parseFloat(r.quantity) || 0);
    });

    return Object.entries(grouped)
      .map(([name, qty]) => ({ name, qty }))
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 10);
  }, [detailRaw, selectedOutlet]);

  // Item Search: aggregate all items with total qty, gross, cost
  const itemSummaryData = useMemo(() => {
    // เปิด "รวมโต๊ะ 600" → ใช้ชุดครบทุกแถว (ตัดเฉพาะไอเทมเตรียมของ/ยอดเหมา) จึงมีโต๊ะ 600 ติดมาด้วย
    const src = includeT600
      ? detailAllRaw.filter(r => !isExcludedItem(r.itemCode))
      : detailRaw;
    const details = selectedOutlet
      ? src.filter(r => String(r.outletID) === String(selectedOutlet))
      : src;

    const grouped = {};
    details.forEach(r => {
      if (r.void) return;
      const code = r.itemCode || '-';
      const name = r.nameThai || r.nameEng || '-';
      const nameEng = r.nameEng || '';
      const qty = parseFloat(r.quantity) || 0;
      const gross = parseFloat(r.grossPrice) || 0;
      const unitCost = costMap[code] ?? 0;
      const cost = unitCost * qty;

      if (!grouped[code]) {
        grouped[code] = { itemCode: code, nameThai: name, menuGroup: groupOf(code, r), nameEng, totalQty: 0, totalGross: 0, totalCost: 0, t600Qty: 0 };
      }
      grouped[code].totalQty += qty;
      grouped[code].totalGross += gross;
      grouped[code].totalCost += cost;
      if (parseInt(r.tableID) === 600) grouped[code].t600Qty += qty;
    });

    return Object.values(grouped).map(item => ({
      ...item,
      profit: item.totalGross - item.totalCost
    }));
  }, [detailRaw, detailAllRaw, includeT600, selectedOutlet, costMap, menuGroupMap]);

  // Item Search: breakdown of selected item by branch
  const itemBranchData = useMemo(() => {
    if (!selectedItem) return [];
    const src = includeT600 ? detailAllRaw.filter(r => !isExcludedItem(r.itemCode)) : detailRaw;
    const details = src.filter(r =>
      !r.void && String(r.itemCode) === String(selectedItem.itemCode)
    );
    const grouped = {};
    details.forEach(r => {
      const oid = r.outletID;
      const qty = parseFloat(r.quantity) || 0;
      const gross = parseFloat(r.grossPrice) || 0;
      const unitCost = costMap[r.itemCode] ?? 0;
      const cost = unitCost * qty;
      if (!grouped[oid]) {
        grouped[oid] = { outletID: oid, name: outletLabel(oid), totalQty: 0, totalGross: 0, totalCost: 0 };
      }
      grouped[oid].totalQty += qty;
      grouped[oid].totalGross += gross;
      grouped[oid].totalCost += cost;
    });
    return Object.values(grouped)
      .map(b => ({ ...b, profit: b.totalGross - b.totalCost }))
      .sort((a, b) => b.totalQty - a.totalQty);
  }, [detailRaw, detailAllRaw, includeT600, selectedItem, costMap]);

  // Filtered + sorted item search list
  const filteredItemSummary = useMemo(() => {
    let d = [...itemSummaryData];
    if (itemSearch && itemSearch.trim()) {
      const q = itemSearch.toLowerCase();
      d = d.filter(r => {
        if (!r) return false;
        const itemCode = r.itemCode ? String(r.itemCode).toLowerCase() : '';
        const nameThai = r.nameThai ? String(r.nameThai).toLowerCase() : '';
        const nameEng = r.nameEng ? String(r.nameEng).toLowerCase() : '';
        return itemCode.includes(q) || nameThai.includes(q) || nameEng.includes(q);
      });
    }

    // Column Filters (Excel-like multiselect)
    const activeF = Object.entries(itemColF).filter(([, vals]) => vals && vals.length > 0);
    if (activeF.length) {
      d = d.filter(row =>
        activeF.every(([key, selectedVals]) => {
          const val = getItemColFilterValue(row, key) || '-';
          return selectedVals.includes(val);
        })
      );
    }

    const { col, asc } = itemSearchSort;
    d.sort((a, b) => {
      let va = a[col], vb = b[col];
      const na = parseFloat(va), nb = parseFloat(vb);
      if (!isNaN(na) && !isNaN(nb)) { va = na; vb = nb; }
      else { va = String(va ?? ''); vb = String(vb ?? ''); }
      return va < vb ? (asc ? -1 : 1) : va > vb ? (asc ? 1 : -1) : 0;
    });
    return d;
  }, [itemSummaryData, itemSearch, itemColF, itemSearchSort]);


  const paymentChartData = useMemo(() => {
    const sales = selectedOutlet 
      ? salesRaw.filter(r => String(r.outletID) === String(selectedOutlet)) 
      : salesRaw;

    const grouped = {};
    sales.forEach(r => {
      const type = r.paidType || 'อื่น ๆ';
      grouped[type] = (grouped[type] || 0) + (parseFloat(r.billTotal) || 0);
    });

    const colors = ['#4f73ff', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#6b7280'];
    return Object.entries(grouped).map(([name, value], i) => ({
      name,
      value,
      color: colors[i % colors.length]
    })).sort((a, b) => b.value - a.value);
  }, [salesRaw, selectedOutlet]);

  // Comparison Chart Data
  const comparisonChartData = useMemo(() => {
    if (compareOutlets.length === 0) return [];
    
    // Group daily totals for each selected branch
    const datesSet = new Set();
    const outletDailyTotals = {}; // { outletID: { date: total } }

    compareOutlets.forEach(oid => {
      outletDailyTotals[oid] = {};
    });

    salesRaw.forEach(r => {
      const date = dateFromRow(r);
      const oid = parseInt(r.outletID);
      if (compareOutlets.includes(oid)) {
        datesSet.add(date);
        outletDailyTotals[oid][date] = (outletDailyTotals[oid][date] || 0) + (parseFloat(r.billTotal) || 0);
      }
    });

    const sortedDates = [...datesSet].sort();
    return sortedDates.map(date => {
      const row = { date };
      compareOutlets.forEach(oid => {
        row[outletLabel(oid)] = outletDailyTotals[oid][date] || 0;
      });
      return row;
    });
  }, [salesRaw, compareOutlets]);

  // Export functions for each chart
  // ── ส่งออกการ์ดแดชบอร์ดเป็น Excel (แยกสาขาเสมอ) ──
  // ปุ่มบนการ์ด = ชีทเดียวเฉพาะการ์ดนั้น · ปุ่มด้านบน = ชีทรวมทุกการ์ดในไฟล์เดียว
  const dashCardAoa = (card, rows, total) => {
    const aoa = [
      [card.title, `${selectedOutlet ? `สาขา ${outletLabel(selectedOutlet)}` : 'ทุกสาขา'} • ${loadedLabel || `${startDate} ถึง ${endDate}`}`],
      [],
      ['สาขา', ...card.cols.map(c => c[0])],
    ];
    const r2 = v => Math.round((parseFloat(v) || 0) * 100) / 100;
    rows.forEach(b => aoa.push([outletLabel(b.outletID), ...card.cols.map(c => r2(b[c[1]]))]));
    aoa.push(['รวมทั้งหมด', ...card.cols.map(c => r2(total[c[1]]))]);
    return aoa;
  };

  const sheetTitle = t => String(t).replace(/[:\\/?*[\]]/g, ' ').trim().slice(0, 31);

  function exportDashCardXLSX(cardKey) {
    const card = DASH_CARDS.find(c => c.key === cardKey);
    const { rows, total } = branchCardStats;
    if (!card || !rows.length) return;
    const ws = XLSX.utils.aoa_to_sheet(dashCardAoa(card, rows, total));
    ws['!cols'] = [{ wch: 14 }, ...card.cols.map(() => ({ wch: 18 }))];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, sheetTitle(card.title));
    XLSX.writeFile(wb, `dashboard_${cardKey}_${startDate}_to_${endDate}.xlsx`);
  }

  function exportAllDashCardsXLSX() {
    const { rows, total } = branchCardStats;
    if (!rows.length) return;
    const wb = XLSX.utils.book_new();

    // ชีทแรก: ทุกตัวเลขของทุกการ์ดในตารางเดียว (คอลัมน์ซ้ำจะถูกตัดออก)
    const allCols = [];
    DASH_CARDS.forEach(c => c.cols.forEach(col => {
      if (!allCols.some(x => x[1] === col[1])) allCols.push(col);
    }));
    const summary = { key: 'all', title: 'ทุกการ์ดแยกสาขา', cols: allCols };
    const wsAll = XLSX.utils.aoa_to_sheet(dashCardAoa(summary, rows, total));
    wsAll['!cols'] = [{ wch: 14 }, ...allCols.map(() => ({ wch: 18 }))];
    XLSX.utils.book_append_sheet(wb, wsAll, 'ทุกการ์ดแยกสาขา');

    // แล้วแยกชีทของแต่ละการ์ดไว้ให้ส่งต่อทีละใบได้
    DASH_CARDS.forEach(card => {
      const ws = XLSX.utils.aoa_to_sheet(dashCardAoa(card, rows, total));
      ws['!cols'] = [{ wch: 14 }, ...card.cols.map(() => ({ wch: 18 }))];
      XLSX.utils.book_append_sheet(wb, ws, sheetTitle(card.title));
    });

    XLSX.writeFile(wb, `dashboard_cards_${startDate}_to_${endDate}.xlsx`);
  }

  // ตารางรายไอเทมใน modal (ต้นทุน / โต๊ะเตรียม / รายการไม่นับ) → aoa สำหรับชีทรายละเอียด
  const itemDetailAoa = (list, qtyLabel = 'จำนวน', withReason = false) => {
    const r2 = v => Math.round((parseFloat(v) || 0) * 100) / 100;
    const lead = withReason ? ['เหตุผล'] : [];
    const aoa = [[...lead, 'รหัสไอเทม', 'ชื่อรายการ', qtyLabel, 'ต้นทุน/หน่วย', 'ต้นทุนรวม']];
    list.forEach(c => aoa.push([
      ...(withReason ? [c.reason] : []), c.itemCode, c.name, r2(c.qty), r2(c.unitCost), r2(c.totalCost),
    ]));
    aoa.push([
      ...(withReason ? [''] : []), '', 'รวมทั้งหมด',
      r2(list.reduce((t, c) => t + (c.humlai ? 0 : c.qty), 0)), '', r2(list.reduce((t, c) => t + c.totalCost, 0)),   // บันทึก HumLai หน่วยไม่ใช่ กก. ไม่รวมจำนวน
    ]);
    return aoa;
  };

  // ปุ่มส่งออกในหัว modal: ชีทแยกสาขาของการ์ดนั้น + ชีทรายละเอียดที่กำลังเปิดดูอยู่ (ถ้ามี)
  function exportDashModalXLSX(cardKey, detail) {
    const card = DASH_CARDS.find(c => c.key === cardKey);
    const { rows, total } = branchCardStats;
    if (!card || !rows.length) return;
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(dashCardAoa(card, rows, total));
    ws['!cols'] = [{ wch: 14 }, ...card.cols.map(() => ({ wch: 18 }))];
    XLSX.utils.book_append_sheet(wb, ws, sheetTitle(card.title));
    if (detail && detail.aoa && detail.aoa.length > 2) {
      const ws2 = XLSX.utils.aoa_to_sheet(detail.aoa);
      ws2['!cols'] = detail.aoa[0].map(h => ({ wch: String(h) === 'ชื่อรายการ' ? 34 : 16 }));
      XLSX.utils.book_append_sheet(wb, ws2, sheetTitle(detail.name));
    }
    XLSX.writeFile(wb, `dashboard_${cardKey}_${startDate}_to_${endDate}.xlsx`);
  }

  function exportXLSX(data, cols, filename, { outletNameOnly = false } = {}) {
    if (!data.length) return;
    
    const rows = data.map(r => {
      const obj = {};
      cols.forEach(c => {
        let val = r[c.key];
        // Handle special values representation
        if (c.key === 'outletID') {
          val = outletNameOnly ? outletName(val) : outletLabel(val);
        } else if (c.key === '_outletNo') {
          val = r.outletID;
        } else if (c.key === 'Date') {
          val = dateFromRow(r);
        } else if (c.key === '_date') {
          const t = r.prtOrdTime || r.postTime || r.startTime;
          val = t ? String(t).slice(0, 10) : '';
        } else if (c.key === 'void') {
          val = val ? (r.billVoided ? `ยกเลิกทั้งบิล${r.voidType ? ' — ' + r.voidType : ''}` : 'ยกเลิก') : 'ปกติ';
        } else if (c.key === 'voidCount' && r.billVoided) {
          val = `ยกเลิกทั้งบิล (ไม่นับยอด)${r.voidTypes ? ' — ' + r.voidTypes : ''}${r.voidTime ? ' · ' + r.voidTime : ''}`;
        } else if (c.type === 'datetime' && DATETIME_KEYS.has(c.key)) {
          const [d, t] = splitDateTime(val);
          obj[dateLabelOf(c.label)] = d;
          obj[c.label] = t;
          return;
        }
        // ยอดเงิน/เปอร์เซ็นต์ปัด 2 ตำแหน่ง — ผลบวกทศนิยมได้ค่าอย่าง 1352.5799999999992 ไปโผล่ในไฟล์
        if (typeof val === 'number' && MONEY_TYPES.has(c.type)) val = Math.round(val * 100) / 100;
        obj[c.label] = val ?? '';
      });
      return obj;
    });

    const worksheet = XLSX.utils.json_to_sheet(rows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Data');
    XLSX.writeFile(workbook, `${filename}_${startDate}_to_${endDate}.xlsx`);
  }

  // Export หน้าค้นหารายไอเทม: ตัดคอลัมน์ชื่อ (Eng) ออก และใต้แต่ละรายการแสดง "สาขาที่ขายได้"
  // (จำนวน/มูลค่า/ต้นทุน/กำไร/สัดส่วน%) แบบเดียวกับ modal แยกตามสาขา
  function exportItemXLSX() {
    const items = filteredItemSummary;
    if (!items.length) return;
    const r2 = v => Math.round((parseFloat(v) || 0) * 100) / 100;

    // ข้อมูลแยกตามสาขาของทุกไอเทม (สอดคล้องกับ itemSummaryData: ตามสาขาที่เลือก + สวิตช์รวมโต๊ะ 600)
    const src = includeT600 ? detailAllRaw.filter(r => !isExcludedItem(r.itemCode)) : detailRaw;
    const details = selectedOutlet
      ? src.filter(r => String(r.outletID) === String(selectedOutlet))
      : src;
    const branchMap = {}; // itemCode -> { outletID -> { name, totalQty, totalGross, totalCost } }
    details.forEach(r => {
      if (r.void) return;
      const code = String(r.itemCode || '-');
      const oid = r.outletID;
      const qty = parseFloat(r.quantity) || 0;
      const gross = parseFloat(r.grossPrice) || 0;
      const cost = (costMap[r.itemCode] ?? 0) * qty;
      if (!branchMap[code]) branchMap[code] = {};
      if (!branchMap[code][oid]) branchMap[code][oid] = { name: outletLabel(oid), totalQty: 0, totalGross: 0, totalCost: 0 };
      const b = branchMap[code][oid];
      b.totalQty += qty; b.totalGross += gross; b.totalCost += cost;
    });

    const header = ['รหัสไอเทม', 'ชื่อรายการ (ไทย)', 'หมวดหมู่', 'สาขา', 'จำนวน (ชิ้น)', 'มูลค่ารวม (฿)', 'ต้นทุนรวม (฿)', 'กำไร (฿)', 'สัดส่วน (%)'];
    const aoa = [header];

    items.forEach(item => {
      const code = String(item.itemCode);
      // แถวสรุปรวมของไอเทม
      aoa.push([code, item.nameThai, item.menuGroup || '', 'รวมทั้งหมด', r2(item.totalQty), r2(item.totalGross), r2(item.totalCost), r2(item.profit), 100]);
      // แถวย่อยแยกตามสาขา (เรียงจำนวนมาก→น้อย)
      const branches = Object.values(branchMap[code] || {})
        .map(b => ({ ...b, profit: b.totalGross - b.totalCost }))
        .sort((a, b) => b.totalQty - a.totalQty);
      const sumQty = branches.reduce((s, b) => s + b.totalQty, 0) || item.totalQty || 1;
      branches.forEach(b => {
        aoa.push(['', '', '', b.name, r2(b.totalQty), r2(b.totalGross), r2(b.totalCost), r2(b.profit), Math.round((b.totalQty / sumQty) * 1000) / 10]);
      });
    });

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [{ wch: 12 }, { wch: 34 }, { wch: 18 }, { wch: 16 }, { wch: 12 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 11 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'รายไอเทมแยกสาขา');

    // ชีตที่ 2: ดูเฉพาะ "จำนวน" แบบ pivot — สาขาเป็นหัวคอลัมน์, รายการเป็นแถว
    const branchOidSet = new Set();
    items.forEach(item => {
      const m = branchMap[String(item.itemCode)];
      if (m) Object.keys(m).forEach(oid => branchOidSet.add(parseInt(oid)));
    });
    const branchOids = [...branchOidSet].sort((a, b) => a - b);
    const shortName = oid => OUTLETS[parseInt(oid)] || String(oid);
    const pivotHeader = ['รหัสไอเทม', 'ชื่อรายการ (ไทย)', 'หมวดหมู่', ...branchOids.map(shortName), 'รวม'];
    const pivotAoa = [pivotHeader];
    items.forEach(item => {
      const code = String(item.itemCode);
      const m = branchMap[code] || {};
      const qtyCells = branchOids.map(oid => {
        const q = m[oid] ? m[oid].totalQty : 0;
        return q ? r2(q) : '';   // เว้นว่างถ้าสาขานั้นไม่ได้ขาย เพื่ออ่านง่าย
      });
      pivotAoa.push([code, item.nameThai, item.menuGroup || '', ...qtyCells, r2(item.totalQty)]);
    });
    const ws2 = XLSX.utils.aoa_to_sheet(pivotAoa);
    ws2['!cols'] = [{ wch: 12 }, { wch: 32 }, { wch: 18 }, ...branchOids.map(() => ({ wch: 8 })), { wch: 10 }];
    XLSX.utils.book_append_sheet(wb, ws2, 'จำนวนแยกสาขา');

    XLSX.writeFile(wb, `item_report_${startDate}_to_${endDate}.xlsx`);
  }

  // Export รายละเอียดรายการในบิล (modal) → Excel: รวมคอลัมน์ Void/VoidTime/VoidType + ยอดประเภทการชำระ
  function exportBillXLSX() {
    const rows = modal.rows;
    if (!rows || !rows.length) return;
    const r2 = v => Math.round((parseFloat(v) || 0) * 100) / 100;

    const header = ['รหัสรายการ', 'ชื่อรายการอาหาร', 'จำนวน', 'ราคาต่อหน่วย', 'ราคาก่อน Vat', 'ภาษี (Vat)', 'ราคารวม', 'ต้นทุนรวม', 'ต้นทุนต่อหน่วย', 'โต๊ะ', 'เวลาที่สั่ง', 'Void', 'VoidTime', 'VoidType', 'เลขออเดอร์'];
    const aoa = [['รายละเอียดรายการในบิล — Check ID:', modal.checkID], [], header];

    rows.forEach(r => {
      const qty = parseFloat(r.quantity) || 0;
      const unitCost = costMap[r.itemCode] ?? 0;
      const lineVat = parseFloat(r.tax || 0);
      const lineGross = parseFloat(r.grossPrice || 0);
      aoa.push([
        r.itemCode || '', r.nameThai || '', qty, r2(r.unitPrice), r2(lineGross), r2(lineVat),
        r2(lineGross + lineVat), r2(unitCost * qty), r2(unitCost), r.tableID || '', r.prtOrdTime || '',
        r.void ? 'V' : '', r.voidTime || '', r.voidType || '', r.orderID || ''
      ]);
    });

    const totalQty = rows.reduce((s, r) => s + (r.billVoided ? 0 : parseFloat(r.quantity) || 0), 0);
    const totalGross = rows.reduce((s, r) => s + (r.billVoided ? 0 : parseFloat(r.grossPrice) || 0), 0);
    const totalVat = rows.reduce((s, r) => s + (r.billVoided ? 0 : parseFloat(r.tax) || 0), 0);
    const totalCost = rows.reduce((s, r) => r.void ? s : s + ((costMap[r.itemCode] ?? 0) * (parseFloat(r.quantity) || 0)), 0);
    aoa.push([]);
    aoa.push(['ยอดรวมทั้งหมด', '', r2(totalQty), '', r2(totalGross), r2(totalVat), r2(totalGross + totalVat), r2(totalCost)]);
    aoa.push(['กำไร / ขาดทุนสุทธิ (ของบิลนี้)', '', '', '', '', '', '', '', '', '', '', '', '', '', r2(totalGross - totalCost)]);

    // ยอดตามประเภทการชำระเงิน
    const billSale = salesRaw.find(s => String(s.checkID) === String(modal.checkID));
    const payments = billPaymentBreakdown(billSale);
    if (payments.length) {
      aoa.push([]);
      aoa.push(['ยอดตามประเภทการชำระเงิน']);
      payments.forEach(p => aoa.push([p.label, '', '', '', '', '', r2(p.amount)]));
      aoa.push(['รวมยอดชำระ', '', '', '', '', '', r2(payments.reduce((s, p) => s + p.amount, 0))]);
    }

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [{ wch: 14 }, { wch: 26 }, { wch: 8 }, { wch: 12 }, { wch: 12 }, { wch: 10 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 7 }, { wch: 18 }, { wch: 7 }, { wch: 18 }, { wch: 12 }, { wch: 16 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'รายการในบิล');
    XLSX.writeFile(wb, `bill_${modal.checkID}.xlsx`);
  }

  function exportChartData(chartType) {
    let headers = [];
    let rows = [];
    let filename = '';

    if (chartType === 'daily') {
      headers = ['วันที่', 'ยอดขายรวม (บาท)'];
      rows = dailyChartData.map(r => [r.date, r.total]);
      filename = 'daily_sales';
    } else if (chartType === 'branch') {
      headers = ['รหัสสาขา', 'ชื่อสาขา', 'ยอดขายรวม (บาท)', 'จำนวนลูกค้า (คน)'];
      rows = sortedBranchChartData.map(r => [r.outletID, r.name, r.total, r.covers]);
      filename = branchChartMode === 'sales' ? 'sales_by_branch' : 'covers_by_branch';
    } else if (chartType === 'menu') {
      headers = ['รายการเมนู', 'จำนวนที่ขาย (ชิ้น)'];
      rows = menuChartData.map(r => [r.name, r.qty]);
      filename = 'top_menu_sales';
    } else if (chartType === 'payment') {
      headers = ['ประเภทชำระเงิน', 'ยอดเงินรวม (บาท)'];
      rows = paymentChartData.map(r => [r.name, r.value]);
      filename = 'payment_types';
    } else if (chartType === 'compare') {
      if (!comparisonChartData.length) return;
      const branches = compareOutlets.map(oid => outletLabel(oid));
      headers = ['วันที่', ...branches];
      rows = comparisonChartData.map(r => [
        r.date, 
        ...branches.map(b => r[b] || 0)
      ]);
      filename = 'branch_comparison';
    }

    if (!rows.length) return;

    const sheetData = [headers, ...rows];
    const worksheet = XLSX.utils.aoa_to_sheet(sheetData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Data');
    XLSX.writeFile(workbook, `${filename}_${startDate}_to_${endDate}.xlsx`);
  }

  // Open Modal logic
  async function openDetail(row) {
    const checkID = row.checkID;
    const date = dateFromRow(row);
    setModal({ open: true, checkID, rows: [], loading: true, error: '' });

    // บิล HumLai ที่ยกเลิก — รายการอยู่ในชุดบิลยกเลิก (void ทุกแถว) ไม่ได้อยู่ใน detailRaw
    if (row.billVoided) {
      const rows = humlaiVoidItems.filter(r => String(r.chkCheckID) === String(checkID));
      setModal({ open: true, checkID, rows, loading: false, error: rows.length ? '' : 'ไม่พบรายการของบิลที่ยกเลิกนี้' });
      return;
    }
    
    // Check locally in detailRaw first
    const localMatched = detailRaw.filter(r => String(r.chkCheckID) === String(checkID));
    if (localMatched.length > 0) {
      setModal({ open: true, checkID, rows: localMatched, loading: false, error: '' });
      return;
    }

    // Fallback: Fetch from API for that specific day
    try {
      // ลองใหม่เองได้เหมือนตอนดึงชุดใหญ่ — ป๊อปอัปนี้กดตอนไหนก็ได้ ฐานอาจกำลังยุ่งพอดี
      const json = await fetchChunkJson(`/api/detail?start=${date}&end=${date}`, 'Detail API', date);
      const list = normalizeArray(json);
      const matched = list.filter(r => String(r.chkCheckID) === String(checkID));
      setModal({ open: true, checkID, rows: matched, loading: false, error: '' });
    } catch (e) {
      setModal({ open: true, checkID, rows: [], loading: false, error: 'ไม่สามารถดึงข้อมูลได้: ' + e.message });
    }
  }

  const handleDailyCellClick = (date, outletID, typeLabel, typeFilterFn) => {
    const matchingBills = salesWithCost.filter(r => {
      const d = dateFromRow(r);
      const matchesDateAndOutlet = d === date && String(r.outletID) === String(outletID);
      return matchesDateAndOutlet && typeFilterFn(r);
    });
    setShowDailyBillsModal({
      open: true,
      title: `${typeLabel} - สาขา ${OUTLETS[outletID] || 'Unknown'} วันที่ ${date}`,
      bills: matchingBills
    });
  };

  // หาสาเหตุที่ Total Sales (รวมช่องทางจ่าย) ไม่เท่ากับ Gross Sales ของวัน/สาขานั้น
  const openTotalSalesDiff = (date, outletID, grossSales, totalSales) => {
    const rows = salesWithCost.filter(r =>
      dateFromRow(r) === date && String(r.outletID) === String(outletID));
    const issues = [];
    rows.forEach(r => {
      const bt = parseFloat(r.billTotal || r.BillTotal || r.amount || 0);
      const ptLabel = r.paidType || r.PaidType || '-';
      if (bt > 0) {
        const counted = billCountedToTotal(r);
        if (Math.abs(counted - bt) > 0.01) {
          const reason = counted === 0
            ? `บิลจ่ายแบบ "${ptLabel}" แต่ไม่มียอดบันทึกในช่องทางจ่าย จึงไม่ถูกนับเข้า Total Sales`
            : counted > bt
              ? `รับเงินเกินยอดบิล (รับ ${fmtMoney(counted)} / บิล ${fmtMoney(bt)})`
              : `รับเงินไม่ครบยอดบิล (รับ ${fmtMoney(counted)} / บิล ${fmtMoney(bt)})`;
          issues.push({ r, bt, counted, diff: bt - counted, reason });
        }
      } else {
        const paid = billRawPayment(r);
        if (paid > 0.01) {
          issues.push({ r, bt, counted: 0, diff: 0, reason: `บิลยอด 0 แต่มีรับเงิน ${fmtMoney(paid)} → ไม่นำมาคิด (ปกติเป็นบิล void)` });
        }
      }
    });
    setShowTotalDiffModal({
      open: true, date, outletID,
      gross: grossSales, total: totalSales, diff: grossSales - totalSales,
      issues,
    });
  };

  const toggleCompareOutlet = (id) => {
    setCompareOutlets(prev => {
      if (prev.includes(id)) {
        return prev.filter(x => x !== id);
      } else {
        return [...prev, id];
      }
    });
  };

  const getCompareBranchColor = (index) => {
    const colors = ['#3b82f6', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#ef4444'];
    return colors[index % colors.length];
  };

  if (!isMounted) return null;

  // ยังไม่รู้ว่าล็อกอินอยู่ไหม — อย่าเพิ่งวาดอะไร ไม่งั้นหน้าล็อกอินจะแวบขึ้นมาให้คนที่ล็อกอินอยู่แล้ว
  if (!authChecked) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-900 text-slate-400 text-sm gap-2">
        <Loader2 size={18} className="animate-spin" />
        กำลังตรวจสอบสิทธิ์…
      </div>
    );
  }

  if (!authUser) {
    return (
      <>
        <Head>
          <title>เข้าสู่ระบบ — NARAI OFFICE</title>
          <meta name="viewport" content="width=device-width, initial-scale=1" />
        </Head>
        <LoginPage setup={authSetup} onSuccess={onLoggedIn} />
      </>
    );
  }

  return (
    <>
      <Head>
        <title>NARAI OFFICE</title>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
      </Head>

      <div className="flex h-screen overflow-hidden bg-slate-50 text-slate-800 print-reset">
        
        {/* SIDEBAR */}
        <aside className={`no-print fixed inset-y-0 left-0 z-20 flex flex-col w-64 bg-slate-900 border-r border-slate-800 text-slate-300 transition-transform duration-300 transform md:relative md:translate-x-0 ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}>
          {/* Logo / Branding */}
          <div className="flex items-center justify-between h-16 px-6 bg-slate-950 border-b border-slate-800">
            <div className="flex items-center gap-2">
              <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-amber-500 font-bold text-white text-lg">N</div>
              <span className="text-xl font-bold tracking-wider text-white">NARAI OFFICE</span>
            </div>
            <button className="md:hidden text-slate-400 hover:text-white" onClick={() => setSidebarOpen(false)}>
              <X size={20} />
            </button>
          </div>

          {/* Navigation Links */}
          <nav className="flex-1 px-4 py-6 space-y-2 overflow-y-auto">
            {/* เมนูทั้งหมดวาดจาก MENU_GROUPS (lib/permissions.js) — ทะเบียนเดียวกับที่หน้า
                "จัดการผู้ใช้" เอาไปให้ติ๊กสิทธิ์ เมนูที่ผู้ใช้คนนี้ไม่ได้สิทธิ์จะไม่ถูกวาดเลย
                กลุ่มที่ไม่เหลือเมนูให้ดูสักอันก็ไม่ต้องมีหัวข้อ

                ⚠️ การซ่อนปุ่มตรงนี้เป็นแค่ชั้นหน้าจอ — ด่านจริงอยู่ที่ middleware.js
                   (ไม่มีตั๋ว = ยิง /api/* ไม่ผ่าน) และ /api/users ที่เช็กบทบาทซ้ำอีกชั้น */}
            {MENU_GROUPS.map((group) => {
              const items = group.items.filter((i) => !i.action && can(i.key));
              if (!items.length) return null;
              const style = GROUP_STYLE[group.key] || AMBER_STYLE;

              // กลุ่มเมนูเดียว (AI NARAI) วาดเป็นปุ่มเดี่ยว ไม่ต้องมีหัวข้อให้กดพับ
              if (style.flat) {
                const item = items[0];
                return (
                  <div key={group.key} className="pt-2">
                    <button
                      onClick={() => openTab(item.key)}
                      className={`flex items-center justify-between w-full px-4 py-3 rounded-lg text-sm font-semibold transition-colors ${activeTab === item.key ? style.active : style.idle}`}
                    >
                      <div className="flex items-center gap-3">
                        <span className="text-base leading-none">{style.emoji}</span>
                        <span>{group.label}</span>
                      </div>
                    </button>
                  </div>
                );
              }

              const GroupIcon = style.icon;
              const open = !collapsedGroups[group.key];
              return (
                <div key={group.key} className="pt-2 first:pt-0">
                  <button
                    onClick={() => toggleGroup(group.key)}
                    className={`flex items-center justify-between w-full px-4 py-3 rounded-lg text-sm font-semibold transition-colors ${open ? style.headerOpen : style.header}`}
                  >
                    <div className="flex items-center gap-3">
                      <GroupIcon size={18} className={style.groupIcon} />
                      <span>{group.label}</span>
                    </div>
                    {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                  </button>

                  {open && (
                    <div className={`pl-4 space-y-1.5 mt-1 border-l ${style.rule} ml-6`}>
                      {items.map((item) => {
                        const Icon = MENU_ICONS[item.key] || Folder;
                        // เมนูที่เป็นลิงก์ออกไปเว็บอื่น (href ใน lib/permissions.js) — เปิดแท็บใหม่ ไม่เปลี่ยน activeTab
                        if (item.href) {
                          return (
                            <a
                              key={item.key}
                              href={item.href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={`flex items-center gap-3 w-full px-4 py-2.5 rounded-lg text-xs font-medium transition-colors ${style.idle}`}
                            >
                              <Icon size={16} />
                              <span className="flex-1">{item.label}</span>
                              <ExternalLink size={12} className="opacity-60" />
                            </a>
                          );
                        }
                        return (
                          <button
                            key={item.key}
                            onClick={() => openTab(item.key)}
                            className={`flex items-center gap-3 w-full px-4 py-2.5 rounded-lg text-xs font-medium transition-colors ${activeTab === item.key ? style.active : style.idle}`}
                          >
                            <Icon size={16} />
                            <span>{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>

          {/* Sidebar Footer — ใครล็อกอินอยู่ และปุ่มออกจากระบบ */}
          <div className="p-4 bg-slate-950 border-t border-slate-800 text-xs text-slate-500 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-slate-300 font-semibold truncate">{authUser.displayName || authUser.username}</div>
                <div className="font-mono text-[11px] truncate">
                  {authUser.username}
                  {authUser.role === ROLE_ADMIN && <span className="ml-1 text-violet-400">· ผู้ดูแลระบบ</span>}
                </div>
              </div>
              <button
                onClick={doLogout}
                title="ออกจากระบบ"
                className="p-2 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-slate-800 transition-colors flex-shrink-0"
              >
                <LogOut size={16} />
              </button>
            </div>
            <button
              onClick={() => setShowChangePwd(true)}
              className="flex items-center gap-2 w-full px-2 py-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors"
            >
              <KeyRound size={13} />
              <span>เปลี่ยนรหัสผ่าน</span>
            </button>
            <div className="pt-1 border-t border-slate-800/80">เวอร์ชัน: 1.0.0 (Tailwind Build)</div>
          </div>
        </aside>

        {/* MAIN CONTAINER */}
        <main className="flex-1 flex flex-col overflow-hidden print-reset">
          
          {/* TOP BAR */}
          <header className="no-print flex items-center justify-between h-16 px-6 bg-white border-b border-slate-100 shadow-sm flex-shrink-0">
            <div className="flex items-center gap-4">
              <button className="md:hidden text-slate-600 hover:text-slate-900" onClick={() => setSidebarOpen(true)}>
                <Menu size={24} />
              </button>
              <h1 className="text-lg font-bold text-slate-800 flex items-center gap-2">
                {activeTab === 'dashboard' && <LayoutDashboard size={20} className="text-amber-600" />}
                {activeTab === 'sales' && <TrendingUp size={20} className="text-amber-600" />}
                {activeTab === 'dailySale' && <Receipt size={20} className="text-amber-600" />}
                {activeTab === 'details' && <Layers size={20} className="text-amber-600" />}
                {activeTab === 'itemSearch' && <Search size={20} className="text-amber-600" />}
                {(activeTab === 'stockList' || activeTab === 'stockTotal') && <PackageSearch size={20} className="text-amber-600" />}
                {activeTab === 'stockUsagePerHead' && <BarChart3 size={20} className="text-amber-600" />}
                {activeTab === 'monthEnd' && <Calendar size={20} className="text-amber-600" />}
                {activeTab === 'scrapReport' && <ArrowRightLeft size={20} className="text-amber-600" />}
                {activeTab === 'employeeList' && <Users size={20} className="text-amber-600" />}
                {activeTab === 'attendance' && <Fingerprint size={20} className="text-amber-600" />}
                {activeTab === 'branchList' && <Building2 size={20} className="text-amber-600" />}
                {activeTab === 'branchUsers' && <KeyRound size={20} className="text-amber-600" />}
                {activeTab === 'salaryReport' && <Wallet size={20} className="text-amber-600" />}
                {activeTab === 'uniformReport' && <ShoppingBag size={20} className="text-amber-600" />}
                {activeTab === 'taxInvoice' && <FileText size={20} className="text-amber-600" />}
                {activeTab === 'otherExpense' && <DollarSign size={20} className="text-amber-600" />}
                {activeTab === 'supReport' && <Truck size={20} className="text-amber-600" />}
                {activeTab === 'memberLookup' && <Users size={20} className="text-amber-600" />}
                {activeTab === 'transferCheck' && <Banknote size={20} className="text-amber-600" />}
                {activeTab === 'dailyClose' && <Printer size={20} className="text-amber-600" />}
                {activeTab === 'foodCost' && <Coins size={20} className="text-amber-600" />}
                {activeTab === 'qcrdMenu' && <FileText size={20} className="text-amber-600" />}
                {activeTab === 'qcrdItems' && <ClipboardList size={20} className="text-amber-600" />}
                {activeTab === 'qcrdProduction' && <BarChart3 size={20} className="text-amber-600" />}
                {activeTab === 'qcrdPrepWaste' && <Trash2 size={20} className="text-amber-600" />}
                {activeTab === 'qcrdChickenPlan' && <ChefHat size={20} className="text-amber-600" />}
                {activeTab === 'planList' && <ShoppingBag size={20} className="text-amber-600" />}
                {activeTab === 'branchRequisition' && <PackageOpen size={20} className="text-amber-600" />}
                {activeTab === 'purchaseOrder' && <FileText size={20} className="text-amber-600" />}
                {activeTab === 'fcDashboard' && <LayoutDashboard size={20} className="text-emerald-600" />}
                {activeTab === 'fcReport' && <FileText size={20} className="text-emerald-600" />}
                {activeTab === 'fcDaily' && <Receipt size={20} className="text-emerald-600" />}
                {activeTab === 'fcSales' && <TrendingUp size={20} className="text-emerald-600" />}
                {activeTab === 'fcDetail' && <Layers size={20} className="text-emerald-600" />}
                {activeTab === 'fcExpense' && <DollarSign size={20} className="text-emerald-600" />}
                {activeTab === 'userList' && <UserCog size={20} className="text-amber-600" />}
                {activeTab === 'dashboard' ? 'แดชบอร์ดหลัก'
                  : activeTab === 'sales' ? 'รายงานยอดการขาย'
                  : activeTab === 'dailySale' ? 'รายงานยอดรายวันทุกสาขา'
                  : activeTab === 'itemSearch' ? 'ค้นหารายไอเทม'
                  : activeTab === 'stockList' ? 'นับสต๊อกและขอเบิก'
                  : activeTab === 'stockTotal' ? 'ดูยอดรวมทุกสาขา'
                  : activeTab === 'stockUsagePerHead' ? 'รายงานการใช้วัตถุดิบต่อหัว ของสาขา'
                  : activeTab === 'monthEnd' ? 'ดูข้อมูลปิดรอบเดือน'
                  : activeTab === 'scrapReport' ? 'ข้อมูลเศษ'
                  : activeTab === 'employeeList' ? 'รายชื่อพนักงาน'
                  : activeTab === 'attendance' ? 'ดูสแกนหน้า (เข้า-ออกงาน)'
                  : activeTab === 'branchList' ? 'จัดการสาขา'
                  : activeTab === 'branchUsers' ? 'login สาขา (บัญชีที่สาขาใช้เข้าระบบลงตารางงาน)'
                  : activeTab === 'salaryReport' ? 'รายงานเงินเดือน'
                  : activeTab === 'uniformReport' ? 'ยูนิฟอร์ม — สรุปยูนิฟอร์มของสาขา'
                  : activeTab === 'taxInvoice' ? 'ใบกำกับภาษี (เต็มรูป / อย่างย่อ ABB)'
                  : activeTab === 'otherExpense' ? 'ค่าใช้จ่ายอื่นๆ'
                  : activeTab === 'supReport' ? 'รายงานจากซัพหน้าสาขา'
                  : activeTab === 'memberLookup' ? 'ค้นหาสมาชิก (ทุกบิลของสาขาหลัก)'
                  : activeTab === 'transferCheck' ? 'ตรวจรายการโอนเงิน (สลิปที่ลูกค้าหำไหลแนบ)'
                  : activeTab === 'dailyClose' ? 'ใบปิดรายวัน (ยอดรายวันของสาขา · ดาวน์โหลด PDF)'
                  : activeTab === 'foodCost' ? 'ต้นทุนใบเบิกสาขา (Total Food Cost)'
                  : activeTab === 'qcrdMenu' ? 'QC/RD — เมนูและสูตร'
                  : activeTab === 'qcrdItems' ? 'QC/RD — วัตถุดิบ'
                  : activeTab === 'qcrdProduction' ? 'QC/RD — รายงานการผลิต (ครัวกลาง)'
                  : activeTab === 'qcrdPrepWaste' ? 'QC/RD — รายงานการเตรียมกับทิ้ง (โต๊ะ 500 / 600)'
                  : activeTab === 'qcrdChickenPlan' ? 'QC/RD — แพลนเตรียมข้าวมันไก่'
                  : activeTab === 'planList' ? 'จัดซื้อ — แพลนสินค้า'
                  : activeTab === 'branchRequisition' ? 'จัดซื้อ — เบิกของสาขา'
                  : activeTab === 'purchaseOrder' ? 'จัดซื้อ — ใบสั่งซื้อ (PO)'
                  : activeTab === 'userList' ? 'จัดการผู้ใช้และสิทธิ์'
                  : FRANCHISE_TABS.includes(activeTab) ? FRANCHISE_TITLES[activeTab]
                  : activeTab === 'aiNarai' ? '✨ AI NARAI'
                  : 'รายละเอียดรายการ'}
              </h1>
            </div>

            {/* Current Context — ช่วงวันที่/สาขาของแผงกรองยอดขาย จึงขึ้นเฉพาะหน้าที่ใช้แผงนั้น
                (หน้าอื่นมีช่วงวันที่ของตัวเอง ขึ้นคู่กันแล้วสับสนว่าอันไหนคือช่วงที่กำลังดูอยู่) */}
            {SALES_TABS.includes(activeTab) && (
            <div className="hidden sm:flex items-center gap-2 text-xs font-semibold text-slate-500 bg-slate-100 px-3 py-1.5 rounded-full">
              <Calendar size={14} />
              <span>{loaded ? (loadedLabel || `${startDate} ถึง ${endDate}`) : 'กรุณาค้นหาข้อมูล'}</span>
              {selectedOutlet && (
                <>
                  <span className="text-slate-300">|</span>
                  <Building2 size={14} />
                  <span>สาขา: {outletLabel(selectedOutlet)}</span>
                </>
              )}
            </div>
            )}
          </header>

          {/* PAGE CONTENT CONTAINER */}
          <div className="flex-1 overflow-y-auto p-6 space-y-6 print-reset">

            {/* กันหน้าที่ไม่ได้สิทธิ์ไว้อีกชั้น — เมนูที่ไม่ได้สิทธิ์ไม่โผล่ในแถบข้างอยู่แล้ว
                แต่ activeTab อาจค้างอยู่ที่เมนูเดิมได้ (เช่นสิทธิ์เพิ่งถูกแก้ระหว่างเปิดหน้าค้างไว้) */}
            {!can(activeTab) ? (
              <div className="bg-white border border-slate-100 rounded-2xl p-10 shadow-sm text-center space-y-2">
                <Lock size={28} className="mx-auto text-slate-300" />
                <div className="font-bold text-slate-700">ไม่มีสิทธิ์เข้าเมนูนี้</div>
                <div className="text-sm text-slate-500">
                  {MENU_LABELS[activeTab] ? `เมนู "${MENU_LABELS[activeTab]}" ` : ''}
                  ต้องให้ผู้ดูแลระบบเปิดสิทธิ์ให้ที่หน้า “ระบบ → จัดการผู้ใช้” ก่อน
                </div>
              </div>
            ) : (
            <>
            
            {error && (
              <div className="p-4 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-sm flex items-center gap-2">
                <XCircle size={18} />
                <span>{error}</span>
              </div>
            )}

            {/* ไม่ใช่ error (ทางดึงข้อมูลทำงานปกติ) แต่ต้องเห็นทันทีว่าข้อมูลมาแล้วหายตอนกรอง
                ไม่งั้นเห็นแค่ยอด 0 ทุกการ์ดแล้วเดาไม่ถูกว่าต้องไปตามหาที่ฝั่งไหน */}
            {dataNote && !loading && (
              <div className="p-4 bg-orange-50 border border-orange-200 text-orange-800 rounded-xl text-sm flex items-start gap-2">
                <AlertTriangle size={18} className="mt-0.5 flex-shrink-0" />
                <span>{dataNote}</span>
              </div>
            )}

            {/* STOCK VIEWS (จาก Narai-branch — โหมดดูอย่างเดียว) */}
            {activeTab === 'stockList' && <StockList />}
            {activeTab === 'stockTotal' && <StockTotalList />}

            {/* STOCK: รายงานการใช้วัตถุดิบต่อหัว — ยอดใช้ (BOM) ของแต่ละสาขา หารด้วยจำนวนหัวลูกค้า
                ใช้ /api/usage-bom สาขาละคำขอเดียว (คำตอบมีทั้งยอดใช้และจำนวนหัวในตัว) */}
            {activeTab === 'stockUsagePerHead' && <StockUsagePerHead />}

            {/* STOCK: ดูข้อมูลปิดรอบเดือน — จากตาราง dbo.stock_month_end ผ่าน /api/stock-month-end */}
            {activeTab === 'monthEnd' && <MonthEndList />}

            {/* STOCK: ข้อมูลเศษ — เทียบ เบิก → เตรียม → เศษ ของแต่ละสาขา ผ่าน /api/scrap-report */}
            {activeTab === 'scrapReport' && <ScrapReport />}

            {/* HR VIEWS (รายชื่อพนักงาน — ดึงจาก Google Sheet ผ่าน GAS) */}
            {activeTab === 'employeeList' && <EmployeeList />}

            {/* HR: ดูสแกนหน้า (เข้า-ออกงาน) — จากเครื่องสแกน ZKBio Time ผ่าน /api/attendance */}
            {activeTab === 'attendance' && <Attendance />}

            {/* HR: จัดการสาขา — ทะเบียนสาขากลางที่ dropdown ทุกหน้าดึงไปใช้ (InventoryNarai.dbo.hr_branch) */}
            {activeTab === 'branchList' && <BranchList />}
            {activeTab === 'branchUsers' && <BranchUserList />}

            {/* HR: รายงานเงินเดือน — สรุปวันทำงาน/วันลา/OT รายคน ตามสาขาและช่วงวันที่ แล้วสั่งพิมพ์ */}
            {activeTab === 'salaryReport' && <SalaryReport />}

            {/* HR: ยูนิฟอร์ม — รายงานสรุปจาก InventoryNarai.dbo.UniformBranch (ดูอย่างเดียว) */}
            {activeTab === 'uniformReport' && <UniformReport />}

            {/* ACC: ค่าใช้จ่ายอื่นๆ (กรอก+บันทึกลง Google Sheet) */}
            {activeTab === 'otherExpense' && <OtherExpense />}

            {/* ACC: รายงานจากซัพหน้าสาขา — ของที่สาขาซื้อเองหน้าร้าน (ชีท "ต้นทุนจากsup" ที่ Narai-branch กรอก) */}
            {activeTab === 'supReport' && <BranchSupReport />}

            {/* ACC: ค้นหาสมาชิก — ทุกบิลในฐาน NaraiPos ตามเลขสมาชิก (ช่อง MemberTel) ไม่จำกัดช่วงวันที่ */}
            {activeTab === 'memberLookup' && <MemberLookup />}
            {activeTab === 'transferCheck' && <TransferCheck />}
            {activeTab === 'dailyClose' && <DailyClose printedBy={authUser?.displayName || authUser?.username || ''} />}

            {/* ACC: ต้นทุนใบเบิกสาขา — Total Food Cost ทุกสาขา ชุดเดียวกับหน้าสรุปกำไรของแดชบอร์ดสาขา */}
            {activeTab === 'foodCost' && <BranchFoodCost />}

            {/* QC/RD: เมนู+สูตร (BOM) และวัตถุดิบ จากชีทต้นทุนเมนู */}
            {activeTab === 'qcrdMenu' && <QcRdMenu />}
            {activeTab === 'qcrdItems' && <QcRdItems />}
            {/* รายงานการผลิตของครัวกลาง — ข้อมูลชุดเดียวกับหน้าครัวกลาง ดูอย่างเดียว (ดู lib/kitchenReport.js) */}
            {activeTab === 'qcrdProduction' && <QcRdProduction />}
            {/* รายการโต๊ะ 500 (เตรียม) / 600 (ทิ้ง) ของสาขาชาบู จาก POS (ดู lib/prepWasteReport.js) */}
            {activeTab === 'qcrdPrepWaste' && <QcRdPrepWaste />}
            {/* แพลนต้มไก่/หุงข้าวของสาขาข้าวมันไก่ (HumLai) จากยอดขายย้อนหลัง (ดู lib/chickenPlan.js) */}
            {activeTab === 'qcrdChickenPlan' && <QcRdChickenPlan />}

            {/* AI NARAI: แชทถามข้อมูลด้วย Gemini */}
            {activeTab === 'aiNarai' && <AiNarai />}

            {/* จัดซื้อ: แพลนสินค้า จากชีท plan */}
            {activeTab === 'planList' && <PlanList />}

            {/* จัดซื้อ: เบิกของสาขา จากชีท ใบเบิก + data */}
            {activeTab === 'branchRequisition' && <BranchRequisition />}

            {/* จัดซื้อ: ใบสั่งซื้อ PO · รหัสสินค้าและราคาซื้อ · บริษัทผู้ขาย (dbo.po_* ผ่าน /api/purchase) */}
            {activeTab === 'purchaseOrder' && <PurchaseOrder me={authUser} />}

            {/* ระบบ: จัดการผู้ใช้และสิทธิ์เมนู (InventoryNarai.dbo.app_user ผ่าน /api/users) */}
            {activeTab === 'userList' && <UserList me={authUser} />}

            {/* เฟรนไชส์: แดชบอร์ด · ยอดขายรายวัน · รายการขาย · รายละเอียดการขาย · รายจ่าย
                (ฐาน Aoringo บน SQL Server 203.154.185.48 ผ่าน /api/franchise)
                เรนเดอร์ element เดียวสำหรับทั้ง 5 เมนู เปลี่ยนแค่ prop view — ข้อมูลที่โหลดไว้
                จะได้ไม่หายตอนสลับหน้าย่อย (ไม่งั้นต้องกดค้นหาใหม่ทุกครั้งที่เปลี่ยนเมนู) */}
            {FRANCHISE_TABS.includes(activeTab) && <Franchise view={activeTab} />}

            {/* FILTER PANEL — เฉพาะหน้าที่ใช้ช่วงวันที่/สาขาชุดนี้จริงเท่านั้น (ดู SALES_TABS)
                หน้าอื่น (HR, สต๊อก, QC/RD, จัดซื้อ) มีตัวกรองของตัวเองอยู่แล้ว */}
            {SALES_TABS.includes(activeTab) && (
            <div className="bg-white border border-slate-100 rounded-2xl p-6 shadow-sm">
              <h2 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3">กำหนดช่วงวันที่ เวลา และสาขา</h2>
              <div className="flex flex-wrap items-center gap-2 mb-4">
                <span className="text-[11px] font-semibold text-slate-400">เลือกด่วน:</span>
                <button
                  onClick={applyThisMonth}
                  disabled={loading}
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 text-slate-600 hover:border-amber-400 hover:text-amber-600 disabled:opacity-50 transition-colors"
                >เดือนนี้</button>
                <button
                  onClick={applyLastMonth}
                  disabled={loading}
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 text-slate-600 hover:border-amber-400 hover:text-amber-600 disabled:opacity-50 transition-colors"
                >เดือนที่แล้ว</button>
                <span className="text-[11px] font-semibold text-slate-400 ml-3">ช่วงเวลา:</span>
                {[['ทั้งวัน', TIME_ALL_DAY.from, TIME_ALL_DAY.to], ['เช้า', '06:00', '11:59'], ['กลางวัน', '12:00', '16:59'], ['เย็น', '17:00', '23:59']].map(([label, f, t]) => (
                  <button
                    key={label}
                    onClick={() => { setTimeFrom(f); setTimeTo(t); if (label !== 'ทั้งวัน') setTimeMode('daily'); }}
                    disabled={loading}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg border disabled:opacity-50 transition-colors ${timeFrom === f && timeTo === t ? 'border-amber-400 bg-amber-50 text-amber-700' : 'border-slate-200 text-slate-600 hover:border-amber-400 hover:text-amber-600'}`}
                  >{label}</button>
                ))}
                {(timeFrom !== TIME_ALL_DAY.from || timeTo !== TIME_ALL_DAY.to) && (
                  <select
                    value={timeMode}
                    onChange={e => setTimeMode(e.target.value)}
                    disabled={loading}
                    className="border border-amber-300 bg-amber-50 text-amber-800 rounded-lg px-2 py-1.5 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-amber-500"
                  >
                    {TIME_MODES.map(m => <option key={m.key} value={m.key}>{m.label}</option>)}
                  </select>
                )}
              </div>
              <div className="flex flex-col lg:flex-row gap-4 items-end">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 flex-1 w-full">
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-bold text-slate-500">วันที่เริ่มต้น / เวลา</label>
                    <div className="flex gap-2">
                      <input 
                        type="date" 
                        value={startDate} 
                        onChange={e => setStartDate(e.target.value)} 
                        className="flex-1 min-w-0 border border-slate-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500" 
                      />
                      <input
                        type="time"
                        value={timeFrom}
                        onChange={e => setTimeFrom(e.target.value || TIME_ALL_DAY.from)}
                        aria-label="เวลาเริ่มต้น"
                        className={`w-[7.5rem] border rounded-xl px-2 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500 ${timeFrom !== TIME_ALL_DAY.from ? 'border-amber-400 bg-amber-50' : 'border-slate-200'}`}
                      />
                    </div>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-bold text-slate-500">วันที่สิ้นสุด / เวลา</label>
                    <div className="flex gap-2">
                      <input 
                        type="date" 
                        value={endDate} 
                        onChange={e => setEndDate(e.target.value)} 
                        className="flex-1 min-w-0 border border-slate-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500" 
                      />
                      <input
                        type="time"
                        value={timeTo}
                        onChange={e => setTimeTo(e.target.value || TIME_ALL_DAY.to)}
                        aria-label="เวลาสิ้นสุด"
                        className={`w-[7.5rem] border rounded-xl px-2 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500 ${timeTo !== TIME_ALL_DAY.to ? 'border-amber-400 bg-amber-50' : 'border-slate-200'}`}
                      />
                    </div>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-bold text-slate-500">สาขา (Outlet)</label>
                    <select 
                      value={selectedOutlet} 
                      onChange={e => {
                        setSelectedOutlet(e.target.value);
                        setSalesPage(1);
                        setDetailPage(1);
                        setDailyPage(1);
                        // เปลี่ยนสาขาแล้วดึงข้อมูลใหม่ทันที — ข้อมูลที่ถืออยู่ดึงมาตามสาขาเดิม
                        // (เลือกสาขาเดียว = ดึงเฉพาะสาขานั้น) ถ้าแค่กรองชุดเดิม ตัวเลขจะเป็นของสาขาเก่า
                        // ทั้งที่หัวข้อขึ้นสาขาใหม่ เช่น เลือก "ทั้งหมด" แต่เห็นแค่ยอดของสาขาที่ดึงไว้รอบก่อน
                        // (loadData อ่านสาขาจาก state รอบถัดไป ผ่าน pendingSearch แบบเดียวกับปุ่มเลือกช่วงด่วน)
                        if (loaded) setPendingSearch(true);
                      }} 
                      disabled={loading}
                      className="border border-slate-200 bg-white rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500 disabled:opacity-60"
                    >
                      <option value="">— ทั้งหมดทุกสาขา —</option>
                      {OUTLET_LIST.map(o => (
                        <option key={o.id} value={String(o.id)}>{o.id} · {o.name}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex gap-2 w-full lg:w-auto">
                  <button 
                    onClick={loadData} 
                    disabled={loading}
                    className="flex-1 lg:flex-none bg-amber-600 hover:bg-amber-700 disabled:bg-slate-300 text-white font-semibold text-sm px-6 py-2.5 rounded-xl transition-all flex items-center justify-center gap-2 shadow-lg shadow-amber-100"
                  >
                    {loading ? (
                      <>
                        <div className="animate-spin rounded-full h-4 w-4 border-2 border-white border-t-transparent" />
                        <span>กำลังโหลด…</span>
                      </>
                    ) : (
                      <>
                        <Search size={16} />
                        <span>ค้นหาข้อมูล</span>
                      </>
                    )}
                  </button>

                  {/* ปุ่มส่งออกกลางของแผงนี้ส่งออก "ตารางของหน้าที่เปิดอยู่" — หน้าใบกำกับภาษีมีปุ่มส่งออก
                      ของตัวเอง (คนละชุดคอลัมน์) ถ้าปล่อยปุ่มนี้ไว้จะได้ไฟล์รายละเอียดรายการมาแทน */}
                  {activeTab !== 'taxInvoice' && (
                  <button 
                    disabled={!loaded || (
                      activeTab === 'sales' ? filteredSales.length === 0 :
                      activeTab === 'dailySale' ? filteredDailyReport.length === 0 :
                      activeTab === 'itemSearch' ? filteredItemSummary.length === 0 :
                      filteredDetails.length === 0
                    )}
                    onClick={() => {
                      if (activeTab === 'sales') {
                        exportXLSX(filteredSales, SALES_COLUMNS.map(c => ({ key: c.key, label: c.label, type: c.type })), 'sales_report');
                      } else if (activeTab === 'dailySale') {
                        exportXLSX(filteredDailyReport, DAILY_COLUMNS.map(c => ({ key: c.key, label: c.label, type: c.type })), 'daily_sales_report');
                      } else if (activeTab === 'itemSearch') {
                        exportItemXLSX();
                      } else {
                        exportXLSX(filteredDetails, DETAIL_COLUMNS.map(c => ({ key: c.key, label: c.label, type: c.type })), 'detail_report', { outletNameOnly: true });
                      }
                    }}
                    className="flex-1 lg:flex-none border border-emerald-200 hover:bg-emerald-50 disabled:bg-slate-50 disabled:border-slate-100 disabled:text-slate-400 text-emerald-700 font-semibold text-sm px-5 py-2.5 rounded-xl transition-all flex items-center justify-center gap-2"
                  >
                    <Download size={16} />
                    <span>Export Excel</span>
                  </button>
                  )}
                </div>
              </div>
            </div>
            )}

            {/* TAB CONTENT OR PROGRESS */}
            {loading && loadProgress ? (
              <div className="bg-white border border-amber-100 rounded-2xl p-8 shadow-sm flex flex-col items-center justify-center space-y-5 max-w-md mx-auto my-12 shadow-amber-50">
                <div className="relative flex items-center justify-center">
                  <div className="animate-spin rounded-full h-16 w-16 border-4 border-amber-500 border-t-transparent" />
                  <span className="absolute text-xs font-bold text-amber-600">
                    {Math.round((loadProgress.current / loadProgress.total) * 100)}%
                  </span>
                </div>
                
                <div className="text-center space-y-2">
                  <h4 className="text-sm font-bold text-slate-800">กำลังดาวน์โหลดข้อมูลแยกสาขา...</h4>
                  <p className="text-xs text-slate-500 font-mono bg-slate-50 border border-slate-100 px-3 py-2 rounded-xl">
                    {loadProgress.text}
                  </p>
                </div>
                
                <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden">
                  <div 
                    className="bg-amber-500 h-full transition-all duration-300 rounded-full" 
                    style={{ width: `${(loadProgress.current / loadProgress.total) * 100}%` }}
                  />
                </div>
                
                <div className="text-[10px] text-slate-400 text-center leading-relaxed">
                  * ดาวน์โหลดทีละ 5 วันเพื่อความเสถียรสูงสุดและป้องกันปัญหาการเชื่อมต่อหลุดกับระบบเครื่องหน้าร้าน
                </div>
              </div>
            ) : (
              <>
                {/* ACC: ใบกำกับภาษีเต็มรูป — คัดจากบิลชุดเดียวกับแดชบอร์ด (salesAllRaw) ที่โหลดไว้แล้ว
                    ไม่ยิง /api/sales ซ้ำของตัวเอง กดค้นหาทีเดียวใช้ได้ทุกหน้าในกลุ่มนี้ */}
                {activeTab === 'taxInvoice' && (
                  <TaxInvoice
                    bills={salesAllRaw}
                    loaded={loaded}
                    startDate={startDate}
                    endDate={endDate}
                    selectedOutlet={selectedOutlet}
                    onOpenDetail={openDetail}
                  />
                )}

                {/* TAB 1: DASHBOARD VIEW */}
                {activeTab === 'dashboard' && (
              <>
                {!loaded ? (
                  <div className="flex flex-col items-center justify-center py-20 bg-white border border-slate-100 rounded-2xl shadow-sm text-slate-400">
                    <LayoutDashboard size={48} className="text-slate-300 mb-4 stroke-[1.5]" />
                    <p className="text-sm">กรุณากดปุ่ม &quot;ค้นหาข้อมูล&quot; ด้านบน เพื่อแสดงผลข้อมูลแดชบอร์ด</p>
                  </div>
                ) : (
                  <div className="space-y-6">
                    {/* Toggle: ตัวเงิน / เปอร์เซ็นต์ (สัดส่วนต่อยอดขาย) + ส่งออกทุกการ์ด */}
                    <div className="flex items-center justify-end gap-2 flex-wrap">
                      <button
                        onClick={exportAllDashCardsXLSX}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-200 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-50 hover:text-slate-800 transition-colors"
                        title="ไฟล์เดียว: ชีทรวมทุกการ์ด + ชีทแยกของแต่ละการ์ด (แยกสาขาทั้งหมด)"
                      >
                        <Download size={14} /> ส่งออกทุกการ์ด (แยกสาขา)
                      </button>
                      <span className="text-[11px] text-slate-400 font-semibold">มุมมองการ์ด:</span>
                      <div className="inline-flex items-center gap-1 bg-slate-100 rounded-xl p-1 text-xs font-semibold">
                        <button
                          onClick={() => setDashValueMode('money')}
                          className={`px-3 py-1.5 rounded-lg transition-all ${dashValueMode === 'money' ? 'bg-white text-amber-600 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
                        >฿ ตัวเงิน</button>
                        <button
                          onClick={() => setDashValueMode('percent')}
                          className={`px-3 py-1.5 rounded-lg transition-all ${dashValueMode === 'percent' ? 'bg-white text-amber-600 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
                        >% เปอร์เซ็นต์</button>
                      </div>
                    </div>
                    {/* KPI CARDS */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
                      {/* Card 1: Total Sales */}
                      <div className="bg-white border border-slate-100 rounded-2xl p-4 shadow-sm flex items-center justify-between">
                        <div className="space-y-1">
                          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">ยอดขายรวมทั้งหมด</span>
                          <h3 className="text-lg font-bold text-emerald-600 truncate">{dashMoney(stats.sumBeforeVat)}</h3>
                          <p className="text-[10px] text-slate-400">{dashValueMode === 'percent' ? 'ฐาน 100% ของยอดขาย' : 'ก่อน VAT (Bill − VAT)'}</p>
                        </div>
                        <div className="flex flex-col items-center gap-1.5 flex-shrink-0">
                          <div className="w-10 h-10 rounded-xl bg-emerald-50 flex items-center justify-center text-emerald-500">
                            <DollarSign size={20} />
                          </div>
                          <CardExportButton onExport={() => exportDashCardXLSX('sales')} className="hover:text-emerald-600" />
                        </div>
                      </div>

                      {/* Card 2: Total Cost (กดดูรายละเอียดได้) */}
                      <button type="button" onClick={() => setCostModalOpen(true)} className="w-full text-left bg-white border border-slate-100 rounded-2xl p-4 shadow-sm flex items-center justify-between cursor-pointer hover:border-rose-300 hover:shadow-md transition-all">
                        <div className="space-y-1">
                          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">ต้นทุนรวมทั้งหมด</span>
                          <h3 className="text-lg font-bold text-rose-600 truncate">{dashMoney(stats.sumCost)}</h3>
                          <p className="text-[10px] text-rose-500 font-semibold">{dashValueMode === 'percent' ? '% ของยอดขาย • คลิกดู →' : 'คลิกดูรายละเอียด →'}</p>
                        </div>
                        <div className="flex flex-col items-center gap-1.5 flex-shrink-0">
                          <div className="w-10 h-10 rounded-xl bg-rose-50 flex items-center justify-center text-rose-500">
                            <Layers size={20} />
                          </div>
                          <CardExportButton onExport={() => exportDashCardXLSX('cost')} className="hover:text-rose-600" />
                        </div>
                      </button>

                      {/* Card 2b: ต้นทุนโต๊ะเตรียม(กก) (กดดูได้) */}
                      <button type="button" onClick={() => setPrepModalOpen(true)} className="w-full text-left bg-white border border-slate-100 rounded-2xl p-4 shadow-sm flex items-center justify-between cursor-pointer hover:border-orange-300 hover:shadow-md transition-all">
                        <div className="space-y-1">
                          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">ต้นทุนโต๊ะเตรียม(กก)</span>
                          <h3 className="text-lg font-bold text-orange-500 truncate">{dashMoney(stats.sumPrepCost)}</h3>
                          <p className="text-[10px] text-orange-500 font-semibold">{fmtNum(prepStats.totalQty)} กก.{prepStats.humlaiLogs > 0 && ` + HumLai ${fmtNum(prepStats.humlaiLogs)} บันทึก`} • คลิกดู →</p>
                        </div>
                        <div className="flex flex-col items-center gap-1.5 flex-shrink-0">
                          <div className="w-10 h-10 rounded-xl bg-orange-50 flex items-center justify-center text-orange-500">
                            <Layers size={20} />
                          </div>
                          <CardExportButton onExport={() => exportDashCardXLSX('prep')} className="hover:text-orange-600" />
                        </div>
                      </button>

                      {/* Card 2c: ยอดใบเบิกจริง — ยอดใบเบิกล้วน ๆ (ยังไม่หัก/บวกสต๊อก) · กดดูรายสาขา → ใบเบิกทีละใบ */}
                      {canFoodCost && (
                        <button type="button"
                          onClick={() => {
                            if (!foodCostChunk.data) return;
                            if (selectedOutlet) {
                              const w = withdrawByOutlet[String(selectedOutlet)];
                              setWithdrawDrill({ code: (w?.code || OUTLETS[parseInt(selectedOutlet)] || '').toLowerCase(), outletId: String(selectedOutlet) });
                            } else setWithdrawModalOpen(true);
                          }}
                          className="w-full text-left bg-white border border-slate-100 rounded-2xl p-4 shadow-sm flex items-center justify-between cursor-pointer hover:border-pink-300 hover:shadow-md transition-all">
                          <div className="space-y-1 min-w-0">
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">ยอดใบเบิกจริง</span>
                            {foodCostChunk.loading ? (
                              <h3 className="text-sm font-semibold text-slate-400 flex items-center gap-1.5 py-1"><Loader2 size={14} className="animate-spin" /> กำลังโหลด…</h3>
                            ) : foodCostChunk.error ? (
                              <h3 className="text-xs font-semibold text-rose-600 py-1 truncate" title={foodCostChunk.error}>โหลดไม่ได้: {foodCostChunk.error}</h3>
                            ) : (
                              <h3 className="text-lg font-bold text-pink-600 truncate">{dashMoney(branchCardStats.total.withdraw)}</h3>
                            )}
                            <p className="text-[10px] text-pink-600 font-semibold">
                              {foodCostChunk.data
                                ? `${(branchCardStats.total.withdrawPct || 0).toFixed(1)}% ของยอดขาย • คลิกดู →`
                                : 'ACC › ต้นทุนใบเบิกสาขา'}
                            </p>
                          </div>
                          <div className="flex flex-col items-center gap-1.5 flex-shrink-0">
                            <div className="w-10 h-10 rounded-xl bg-pink-50 flex items-center justify-center text-pink-500">
                              <ClipboardList size={20} />
                            </div>
                            <CardExportButton onExport={() => exportDashCardXLSX('withdraw')} className="hover:text-pink-600" />
                          </div>
                        </button>
                      )}

                      {/* Card 3: Profit / Loss */}
                      <div className="bg-white border border-slate-100 rounded-2xl p-4 shadow-sm flex items-center justify-between">
                        <div className="space-y-1">
                          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">กำไร / ขาดทุนสุทธิ</span>
                          <h3 className={`text-lg font-bold truncate ${stats.sumProfit >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                            {dashMoney(stats.sumProfit)}
                          </h3>
                          <p className="text-[10px] text-slate-400">{dashValueMode === 'percent' ? 'อัตรากำไร (% ของยอดขาย)' : 'ผลกำไรสุทธิ'}</p>
                        </div>
                        <div className="flex flex-col items-center gap-1.5 flex-shrink-0">
                          <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${stats.sumProfit >= 0 ? 'bg-emerald-50 text-emerald-500' : 'bg-rose-50 text-rose-500'}`}>
                            <TrendingUp size={20} />
                          </div>
                          <CardExportButton onExport={() => exportDashCardXLSX('profit')} className="hover:text-emerald-600" />
                        </div>
                      </div>

                      {/* Card 4: Total Bills (กดดูรายสาขาได้) */}
                      <button type="button" onClick={() => setBillsModalOpen(true)} className="w-full text-left bg-white border border-slate-100 rounded-2xl p-4 shadow-sm flex items-center justify-between cursor-pointer hover:border-amber-300 hover:shadow-md transition-all">
                        <div className="space-y-1">
                          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">จำนวนบิลทั้งหมด</span>
                          <h3 className="text-lg font-bold text-slate-800 truncate">{fmtNum(stats.count)}</h3>
                          <p className="text-[10px] text-slate-400">
                            สมาชิก <span className="font-bold text-violet-600">{fmtNum(stats.memberCount)}</span> บิล
                            {stats.count > 0 && ` (${(stats.memberCount / stats.count * 100).toFixed(1)}%)`}
                          </p>
                          <p className="text-[10px] text-amber-500 font-semibold">คลิกดูรายสาขา →</p>
                        </div>
                        <div className="flex flex-col items-center gap-1.5 flex-shrink-0">
                          <div className="w-10 h-10 rounded-xl bg-amber-50 flex items-center justify-center text-amber-500">
                            <Receipt size={20} />
                          </div>
                          <CardExportButton onExport={() => exportDashCardXLSX('bills')} className="hover:text-amber-600" />
                        </div>
                      </button>

                      {/* Card 5: Avg Bill Value */}
                      <div className="bg-white border border-slate-100 rounded-2xl p-4 shadow-sm flex items-center justify-between">
                        <div className="space-y-1">
                          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">ยอดเฉลี่ยต่อบิล</span>
                          <h3 className="text-lg font-bold text-amber-600 truncate">{fmtMoney(stats.avgBill)}</h3>
                          <p className="text-[10px] text-slate-400">เฉลี่ยต่อบิล</p>
                        </div>
                        <div className="flex flex-col items-center gap-1.5 flex-shrink-0">
                          <div className="w-10 h-10 rounded-xl bg-amber-50 flex items-center justify-center text-amber-500">
                            <TrendingUp size={20} />
                          </div>
                          <CardExportButton onExport={() => exportDashCardXLSX('avgBill')} className="hover:text-amber-600" />
                        </div>
                      </div>

                      {/* Card 6: Total Covers */}
                      <div className="bg-white border border-slate-100 rounded-2xl p-4 shadow-sm flex items-center justify-between">
                        <div className="space-y-1">
                          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">จำนวนลูกค้าทั้งหมด</span>
                          <h3 className="text-lg font-bold text-slate-800 truncate">{fmtNum(stats.sumCover)}</h3>
                          <p className="text-[10px] text-slate-400">คน (Covers)</p>
                        </div>
                        <div className="flex flex-col items-center gap-1.5 flex-shrink-0">
                          <div className="w-10 h-10 rounded-xl bg-amber-50 flex items-center justify-center text-amber-500">
                            <Users size={20} />
                          </div>
                          <CardExportButton onExport={() => exportDashCardXLSX('covers')} className="hover:text-amber-600" />
                        </div>
                      </div>

                      {/* Card 7: Excluded tables 500/600 (กดดูได้) */}
                      <button type="button" onClick={() => setExcludedModalOpen(true)} className="w-full text-left bg-white border border-slate-100 rounded-2xl p-4 shadow-sm flex items-center justify-between cursor-pointer hover:border-slate-300 hover:shadow-md transition-all">
                        <div className="space-y-1">
                          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">รายการไม่นับคำนวณ</span>
                          <h3 className="text-lg font-bold text-slate-500 truncate">{dashMoney(excludedStats.totalCost)}</h3>
                          <p className="text-[10px] text-slate-500 font-semibold">{fmtNum(excludedStats.totalQty)} ชิ้น • คลิกดู →</p>
                        </div>
                        <div className="flex flex-col items-center gap-1.5 flex-shrink-0">
                          <div className="w-10 h-10 rounded-xl bg-slate-100 flex items-center justify-center text-slate-400">
                            <Layers size={20} />
                          </div>
                          <CardExportButton onExport={() => exportDashCardXLSX('excluded')} className="hover:text-slate-600" />
                        </div>
                      </button>
                    </div>

                    {/* สรุปรวม: ยอดขายก่อน VAT − ค่าแรง − ยอดเบิกของ − ค่าใช้จ่ายอื่นๆ (components/DashboardCostSummary.jsx)
                        มีค่าแรงอยู่ด้วย จึงเปิดให้เฉพาะคนที่มีสิทธิ์เมนู ACC › ต้นทุนใบเบิกสาขา */}
                    {can('foodCost') && (
                      <DashboardCostSummary
                        foodChunk={foodCostChunk.key ? foodCostChunk : { loading: true, error: '', data: null }}
                        start={loadedRange.start}
                        end={loadedRange.end}
                        salesRows={branchCardStats.rows}
                        bills={selectedOutlet ? salesRaw.filter(r => String(r.outletID) === String(selectedOutlet)) : salesRaw}
                        codeOfOutlet={(oid) => OUTLETS[parseInt(oid)] || ''}
                        selectedCode={selectedOutlet ? (OUTLETS[parseInt(selectedOutlet)] || '') : ''}
                        can={can}
                        onOpen={(key) => setActiveTab(key)}
                      />
                    )}

                    {/* CHART PANELS GRID */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                      {/* Chart 1: Daily Sales Trend */}
                      <div className="bg-white border border-slate-100 rounded-2xl p-6 shadow-sm flex flex-col">
                        <div className="flex items-center justify-between mb-6">
                          <div>
                            <h3 className="text-sm font-bold text-slate-800">ยอดขายรายวัน</h3>
                            <p className="text-xs text-slate-400">แนวโน้มรายได้การขายในแต่ละวัน</p>
                          </div>
                          <button 
                            onClick={() => exportChartData('daily')}
                            className="p-2 border border-slate-100 rounded-xl hover:bg-slate-50 text-slate-500 hover:text-slate-800 transition-colors"
                            title="Export to Excel"
                          >
                            <Download size={16} />
                          </button>
                        </div>
                        <div className="h-72 w-full">
                          {dailyChartData.length === 0 ? (
                            <div className="flex items-center justify-center h-full text-slate-400 text-xs">ไม่มีข้อมูลยอดขายรายวัน</div>
                          ) : (
                            <ResponsiveContainer width="100%" height="100%">
                              <AreaChart data={dailyChartData}>
                                <defs>
                                  <linearGradient id="colorSales" x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="5%" stopColor="#4f73ff" stopOpacity={0.2}/>
                                    <stop offset="95%" stopColor="#4f73ff" stopOpacity={0}/>
                                  </linearGradient>
                                </defs>
                                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                                <XAxis dataKey="date" stroke="#94a3b8" fontSize={11} />
                                <YAxis stroke="#94a3b8" fontSize={11} tickFormatter={v => '฿' + v.toLocaleString()} />
                                <Tooltip formatter={v => ['฿' + v.toLocaleString(), 'ยอดขาย']} labelStyle={{ color: '#64748b' }} />
                                <Area type="monotone" dataKey="total" stroke="#4f73ff" strokeWidth={2} fillOpacity={1} fill="url(#colorSales)" />
                              </AreaChart>
                            </ResponsiveContainer>
                          )}
                        </div>
                      </div>

                      {/* Chart 2: Sales by Branch */}
                      <div className="bg-white border border-slate-100 rounded-2xl p-6 shadow-sm flex flex-col">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                          <div>
                            <h3 className="text-sm font-bold text-slate-800">
                              {branchChartMode === 'sales' ? 'ยอดขายตามสาขา' : 'จำนวนลูกค้าตามสาขา'}
                            </h3>
                            <p className="text-xs text-slate-400">
                              {branchChartMode === 'sales' ? 'เปรียบเทียบยอดขายรวมในทุกสาขา' : 'เปรียบเทียบจำนวนลูกค้า (Covers) ในทุกสาขา'}
                            </p>
                          </div>
                          <div className="flex items-center gap-3 self-end sm:self-auto">
                            <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl text-xs">
                              <button
                                onClick={() => setBranchChartMode('sales')}
                                className={`px-3 py-1.5 rounded-lg font-semibold transition-all ${branchChartMode === 'sales' ? 'bg-white text-amber-600 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
                              >
                                ยอดขาย
                              </button>
                              <button
                                onClick={() => setBranchChartMode('covers')}
                                className={`px-3 py-1.5 rounded-lg font-semibold transition-all ${branchChartMode === 'covers' ? 'bg-white text-amber-600 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
                              >
                                จำนวนหัว
                              </button>
                            </div>
                            <button 
                              onClick={() => exportChartData('branch')}
                              className="p-2 border border-slate-100 rounded-xl hover:bg-slate-50 text-slate-500 hover:text-slate-800 transition-colors flex-shrink-0"
                              title="Export to Excel"
                            >
                              <Download size={16} />
                            </button>
                          </div>
                        </div>
                        <div className="h-72 w-full">
                          {branchChartData.length === 0 ? (
                            <div className="flex items-center justify-center h-full text-slate-400 text-xs">
                              {branchChartMode === 'sales' ? 'ไม่มีข้อมูลยอดขายรายสาขา' : 'ไม่มีข้อมูลจำนวนลูกค้าสาขา'}
                            </div>
                          ) : (
                            <ResponsiveContainer width="100%" height="100%">
                              <BarChart data={sortedBranchChartData.slice(0, 10)}>
                                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                                <XAxis dataKey="name" stroke="#94a3b8" fontSize={10} tickFormatter={v => v.split(' · ')[1] || v} />
                                <YAxis 
                                  stroke="#94a3b8" 
                                  fontSize={11} 
                                  tickFormatter={v => branchChartMode === 'sales' ? '฿' + v.toLocaleString() : v.toLocaleString()} 
                                />
                                <Tooltip 
                                  formatter={v => branchChartMode === 'sales' 
                                    ? ['฿' + v.toLocaleString(), 'ยอดขายรวม'] 
                                    : [v.toLocaleString() + ' คน', 'จำนวนลูกค้า (Covers)']
                                  } 
                                />
                                <Bar 
                                  dataKey={branchChartMode === 'sales' ? 'total' : 'covers'} 
                                  fill={branchChartMode === 'sales' ? '#10b981' : '#f59e0b'} 
                                  radius={[4, 4, 0, 0]}
                                >
                                  {sortedBranchChartData.slice(0, 10).map((entry, index) => (
                                    <Cell 
                                      key={`cell-${index}`} 
                                      fill={branchChartMode === 'sales' 
                                        ? (index % 2 === 0 ? '#10b981' : '#34d399') 
                                        : (index % 2 === 0 ? '#f59e0b' : '#fbbf24')
                                      } 
                                    />
                                  ))}
                                </Bar>
                              </BarChart>
                            </ResponsiveContainer>
                          )}
                        </div>
                      </div>

                      {/* Chart 3: Top Selling Menu Items */}
                      <div className="bg-white border border-slate-100 rounded-2xl p-6 shadow-sm flex flex-col">
                        <div className="flex items-center justify-between mb-6">
                          <div>
                            <h3 className="text-sm font-bold text-slate-800">10 อันดับเมนูขายดี</h3>
                            <p className="text-xs text-slate-400">จำนวนยอดปริมาณรายการเมนูยอดฮิต (หน่วย: ชิ้น)</p>
                          </div>
                          <button 
                            onClick={() => exportChartData('menu')}
                            className="p-2 border border-slate-100 rounded-xl hover:bg-slate-50 text-slate-500 hover:text-slate-800 transition-colors"
                            title="Export to Excel"
                          >
                            <Download size={16} />
                          </button>
                        </div>
                        <div className="h-72 w-full">
                          {menuChartData.length === 0 ? (
                            <div className="flex items-center justify-center h-full text-slate-400 text-xs">ไม่มีข้อมูลยอดรายการสินค้า</div>
                          ) : (
                            <ResponsiveContainer width="100%" height="100%">
                              <BarChart data={menuChartData} layout="vertical">
                                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                                <XAxis type="number" stroke="#94a3b8" fontSize={11} />
                                <YAxis dataKey="name" type="category" stroke="#64748b" fontSize={10} width={100} />
                                <Tooltip formatter={v => [v.toLocaleString() + ' ชิ้น', 'จำนวน']} />
                                <Bar dataKey="qty" fill="#f59e0b" radius={[0, 4, 4, 0]} barSize={12} />
                              </BarChart>
                            </ResponsiveContainer>
                          )}
                        </div>
                      </div>

                      {/* Chart 4: Payment Types */}
                      <div className="bg-white border border-slate-100 rounded-2xl p-6 shadow-sm flex flex-col">
                        <div className="flex items-center justify-between mb-6">
                          <div>
                            <h3 className="text-sm font-bold text-slate-800">สัดส่วนประเภทชำระเงิน</h3>
                            <p className="text-xs text-slate-400">วิเคราะห์พฤติกรรมการจ่ายเงินของลูกค้า</p>
                          </div>
                          <button 
                            onClick={() => exportChartData('payment')}
                            className="p-2 border border-slate-100 rounded-xl hover:bg-slate-50 text-slate-500 hover:text-slate-800 transition-colors"
                            title="Export to Excel"
                          >
                            <Download size={16} />
                          </button>
                        </div>
                        <div className="flex flex-col sm:flex-row items-center justify-center h-72 gap-6">
                          {paymentChartData.length === 0 ? (
                            <div className="text-slate-400 text-xs">ไม่มีข้อมูลประเภทชำระ</div>
                          ) : (
                            <>
                              <div className="w-1/2 h-full">
                                <ResponsiveContainer width="100%" height="100%">
                                  <PieChart>
                                    <Pie
                                      data={paymentChartData}
                                      cx="50%"
                                      cy="50%"
                                      innerRadius={60}
                                      outerRadius={80}
                                      paddingAngle={3}
                                      dataKey="value"
                                    >
                                      {paymentChartData.map((entry, index) => (
                                        <Cell key={`cell-${index}`} fill={entry.color} />
                                      ))}
                                    </Pie>
                                    <Tooltip formatter={v => ['฿' + v.toLocaleString(), 'จำนวน']} />
                                  </PieChart>
                                </ResponsiveContainer>
                              </div>
                              <div className="flex flex-col gap-2 w-full sm:w-1/2 text-xs">
                                {paymentChartData.map((entry, i) => (
                                  <div key={i} className="flex items-center justify-between border-b border-slate-50 pb-1">
                                    <div className="flex items-center gap-2">
                                      <span className="w-3 h-3 rounded-full" style={{ backgroundColor: entry.color }} />
                                      <span className="font-semibold text-slate-600">{entry.name}</span>
                                    </div>
                                    <span className="text-slate-800 font-bold">{fmtMoney(entry.value)}</span>
                                  </div>
                                ))}
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* BRANCH COMPARISON PANEL */}
                    <div className="bg-white border border-slate-100 rounded-2xl p-6 shadow-sm">
                      <div className="flex flex-col md:flex-row md:items-center justify-between mb-6 gap-4">
                        <div>
                          <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                            <ArrowRightLeft size={16} className="text-amber-600" />
                            เปรียบเทียบสาขา
                          </h3>
                          <p className="text-xs text-slate-400">เลือกสาขาด้านล่างเพื่อเปรียบเทียบยอดขายรายวันซ้อนทับกัน</p>
                        </div>
                        <button 
                          disabled={compareOutlets.length === 0}
                          onClick={() => exportChartData('compare')}
                          className="self-start md:self-auto flex items-center gap-1.5 px-3 py-1.5 border border-slate-100 hover:bg-slate-50 text-xs font-semibold text-slate-500 hover:text-slate-800 rounded-xl transition-all"
                        >
                          <Download size={14} />
                          <span>Export ผลเปรียบเทียบ</span>
                        </button>
                      </div>

                      {/* Outlet checklist checkboxes */}
                      <div className="flex flex-wrap gap-2 mb-6">
                        {OUTLET_LIST.map(o => {
                          const active = compareOutlets.includes(o.id);
                          return (
                            <button
                              key={o.id}
                              onClick={() => toggleCompareOutlet(o.id)}
                              className={`px-3 py-1.5 text-xs font-semibold rounded-xl border transition-all flex items-center gap-1.5 ${
                                active 
                                  ? 'bg-amber-600 text-white border-amber-600 shadow-md shadow-amber-100' 
                                  : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'
                              }`}
                            >
                              <span>{o.id} · {o.name}</span>
                            </button>
                          );
                        })}
                      </div>

                      {/* Trend compare chart */}
                      <div className="h-80 w-full">
                        {compareOutlets.length === 0 ? (
                          <div className="flex items-center justify-center h-full text-slate-400 text-xs">กรุณาเลือกสาขาอย่างน้อย 1 สาขาเพื่อแสดงกราฟเปรียบเทียบ</div>
                        ) : comparisonChartData.length === 0 ? (
                          <div className="flex items-center justify-center h-full text-slate-400 text-xs">ไม่มีข้อมูลการขายในสาขาที่เลือก</div>
                        ) : (
                          <ResponsiveContainer width="100%" height="100%">
                            <LineChart data={comparisonChartData}>
                              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                              <XAxis dataKey="date" stroke="#94a3b8" fontSize={11} />
                              <YAxis stroke="#94a3b8" fontSize={11} tickFormatter={v => '฿' + v.toLocaleString()} />
                              <Tooltip formatter={v => ['฿' + v.toLocaleString(), 'ยอดบิลรวม']} />
                              <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '10px' }} />
                              {compareOutlets.map((oid, idx) => (
                                <Line
                                  key={oid}
                                  type="monotone"
                                  dataKey={outletLabel(oid)}
                                  stroke={getCompareBranchColor(idx)}
                                  strokeWidth={2}
                                  dot={{ r: 3 }}
                                />
                              ))}
                            </LineChart>
                          </ResponsiveContainer>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}

            {/* TAB 2: SALES REPORT VIEW */}
            {activeTab === 'sales' && (
              <div className="flex flex-col gap-6">
                {loaded && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-5">
                    <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-sm flex items-center gap-4">
                      <div className="w-12 h-12 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center flex-shrink-0">
                        <DollarSign size={22} />
                      </div>
                      <div>
                        <span className="text-xs text-slate-400 font-semibold block">ยอดขายรวม VAT</span>
                        <span className="text-xl font-bold text-slate-800 mt-0.5 block">{fmtMoney(salesTabStats.totalRevenue)} บาท</span>
                      </div>
                    </div>
                    <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-sm flex items-center gap-4">
                      <div className="w-12 h-12 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center flex-shrink-0">
                        <DollarSign size={22} />
                      </div>
                      <div>
                        <span className="text-xs text-slate-400 font-semibold block">ยอดขายก่อน VAT</span>
                        <span className="text-xl font-bold text-slate-800 mt-0.5 block">{fmtMoney(salesTabStats.totalBeforeVat)} บาท</span>
                      </div>
                    </div>
                    <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-sm flex items-center gap-4">
                      <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center flex-shrink-0">
                        <Receipt size={22} />
                      </div>
                      <div>
                        <span className="text-xs text-slate-400 font-semibold block">ภาษีมูลค่าเพิ่ม (VAT) รวม</span>
                        <span className="text-xl font-bold text-slate-800 mt-0.5 block">{fmtMoney(salesTabStats.totalVat)} บาท</span>
                      </div>
                    </div>
                    <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-sm flex items-center gap-4">
                      <div className="w-12 h-12 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center flex-shrink-0">
                        <Layers size={22} />
                      </div>
                      <div>
                        <span className="text-xs text-slate-400 font-semibold block">ต้นทุนรวมทั้งหมด</span>
                        <span className="text-xl font-bold text-slate-800 mt-0.5 block">{fmtMoney(salesTabStats.totalCost)} บาท</span>
                      </div>
                    </div>
                    <div className={`bg-white border border-slate-100 rounded-2xl p-5 shadow-sm flex items-center gap-4 border-l-4 ${salesTabStats.totalProfit >= 0 ? 'border-l-emerald-500' : 'border-l-rose-500'}`}>
                      <div className={`w-12 h-12 rounded-xl flex items-center justify-center flex-shrink-0 ${salesTabStats.totalProfit >= 0 ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600'}`}>
                        <TrendingUp size={22} />
                      </div>
                      <div>
                        <span className="text-xs text-slate-400 font-semibold block">ผลกำไร / ขาดทุนสุทธิ</span>
                        <span className={`text-xl font-bold mt-0.5 block ${salesTabStats.totalProfit >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                          {fmtMoney(salesTabStats.totalProfit)} บาท
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                <div className="bg-white border border-slate-100 rounded-2xl shadow-sm overflow-hidden flex flex-col">
                  <div className="p-6 border-b border-slate-100 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                    <div>
                      <h3 className="text-sm font-bold text-slate-800">ตารางรายการขาย</h3>
                      <p className="text-xs text-slate-400 mt-0.5">
                        {loaded ? `พบบันทึกธุรกรรมบิล ${filteredSales.length.toLocaleString('th-TH')} รายการ` : 'รอผลลัพธ์การโหลดข้อมูล'}
                        {loaded && (() => {
                          const n = filteredSales.filter(r => r.billVoided).length;
                          return n > 0 ? <span className="text-rose-600 font-semibold"> · รวมบิลที่ยกเลิก {n.toLocaleString('th-TH')} บิล (ขีดฆ่า ไม่นับยอด)</span> : null;
                        })()}
                      </p>
                      {humlaiVoidNote && (
                        <p className="text-[11px] text-amber-700 mt-1">⚠️ ดึงบิล HumLai ที่ยกเลิกไม่ได้ ({humlaiVoidNote}) — ตารางยังแสดงยอดขายตามปกติ</p>
                      )}
                    </div>
                    {loaded && (
                      <div className="relative w-full sm:w-64">
                        <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input 
                          type="text" 
                          placeholder="ค้นหาบิลด่วน..." 
                          value={salesSearch}
                          onChange={e => { setSalesSearch(e.target.value); setSalesPage(1); }}
                          className="w-full pl-10 pr-4 py-2 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-amber-500"
                        />
                      </div>
                    )}
                  </div>

                  {!loaded ? (
                    <div className="flex flex-col items-center justify-center py-20 text-slate-400">
                      <TrendingUp size={48} className="text-slate-300 mb-4 stroke-[1.5]" />
                      <p className="text-sm">กรุณากดปุ่ม &quot;ค้นหาข้อมูล&quot; ด้านบน เพื่อแสดงผลรายการขาย</p>
                    </div>
                  ) : (
                    <>
                      <div className="overflow-auto max-h-[70vh] min-h-[480px] w-full">
                        <table className="lock-table w-full text-left text-xs border-collapse">
                          <thead>
                            <tr className="bg-slate-50 border-b border-slate-100 text-slate-500 font-bold">
                              <th className="px-4 py-3 text-slate-600">ตัวช่วย</th>
                              {SALES_COLUMNS.map(c => {
                                const isSorted = salesSort.col === c.key;
                                return (
                                  <th 
                                    key={c.key} 
                                    onClick={() => setSalesSort({ col: c.key, asc: salesSort.col === c.key ? !salesSort.asc : true })}
                                    className="px-4 py-3 text-slate-600 cursor-pointer hover:bg-slate-100 hover:text-amber-600 transition-colors whitespace-nowrap"
                                  >
                                    <div className="flex items-center gap-1">
                                      <span>{c.label}</span>
                                      {isSorted && (<span>{salesSort.asc ? '▲' : '▼'}</span>)}
                                    </div>
                                  </th>
                                );
                              })}
                            </tr>
                            <tr className="bg-slate-50/50 border-b border-slate-100">
                              <th className="px-4 py-1.5" />
                              {SALES_COLUMNS.map(c => (
                                <th key={c.key} className="px-2 py-1.5">
                                  <ExcelFilterDropdown
                                    columnKey={c.key}
                                    label={c.label}
                                    value={salesColF[c.key] || []}
                                    onChange={val => {
                                      setSalesColF(prev => ({ ...prev, [c.key]: val }));
                                      setSalesPage(1);
                                    }}
                                    dataset={salesTableRows}
                                    getValFn={getColFilterValue}
                                  />
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 text-slate-700">
                            {filteredSales.length === 0 ? (
                              <tr>
                                <td colSpan={SALES_COLUMNS.length + 1} className="py-20 text-center text-slate-400">
                                  <div className="flex flex-col items-center justify-center">
                                    <HelpCircle size={48} className="text-slate-300 mb-4 stroke-[1.5]" />
                                    <p className="text-sm">ไม่พบข้อมูลตามเงื่อนไขที่ระบุ</p>
                                  </div>
                                </td>
                              </tr>
                            ) : (
                              filteredSales.slice((salesPage - 1) * PAGE_SIZE, salesPage * PAGE_SIZE).map((row, i) => (
                                <tr key={i} className={`transition-colors ${row.billVoided ? 'bill-voided bg-rose-50/70 hover:bg-rose-100/70 text-slate-400' : row.voidCount > 0 ? 'bg-rose-50 hover:bg-rose-100/70' : 'hover:bg-slate-50/50'}`}>
                                  <td className={`px-4 py-2.5 ${row.voidCount > 0 ? 'border-l-4 border-rose-500' : ''}`}>
                                    <button
                                      onClick={() => openDetail(row)}
                                      className="flex items-center gap-1 px-2.5 py-1 border border-amber-200 hover:bg-amber-50 text-amber-700 font-semibold rounded-lg text-[10px] transition-colors"
                                    >
                                      <Eye size={12} />
                                      <span>ดูบิล</span>
                                    </button>
                                  </td>
                                  <td className="px-4 py-2.5 whitespace-nowrap">{dateFromRow(row)}</td>
                                  <td className="px-4 py-2.5 whitespace-nowrap font-mono">{row.checkID}</td>
                                  <td className="px-4 py-2.5 whitespace-nowrap font-semibold">{outletLabel(row.outletID)}</td>
                                  <td className="px-4 py-2.5 whitespace-nowrap text-center font-mono text-slate-600">{row.tableID ?? '-'}</td>
                                  <td className="px-4 py-2.5 whitespace-nowrap text-slate-600">{row.cashierName || '-'}</td>
                                  <td className="px-4 py-2.5 whitespace-nowrap text-slate-600">{row.waiterName || '-'}</td>
                                  <td className="px-4 py-2.5 whitespace-nowrap text-right font-mono text-emerald-600 font-semibold">{fmtMoney(row.amount)}</td>
                                  <td className="px-4 py-2.5 whitespace-nowrap text-right font-mono text-slate-600 font-semibold">{fmtMoney(row.beforeVat)}</td>
                                  <td className="px-4 py-2.5 whitespace-nowrap text-right font-mono text-slate-500">{fmtMoney(row.vat)}</td>
                                  <td className="px-4 py-2.5 whitespace-nowrap text-right font-mono text-amber-600 font-bold">{fmtMoney(row.billTotal)}</td>
                                  <td className="px-4 py-2.5 whitespace-nowrap text-right font-mono text-rose-600 font-semibold">{fmtMoney(row.billCost)}</td>
                                  <td className="px-4 py-2.5 whitespace-nowrap">
                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                      String(row.paidType).toLowerCase().includes('cash') || String(row.paidType).includes('สด')
                                        ? 'bg-emerald-50 text-emerald-700'
                                        : String(row.paidType).toLowerCase().includes('credit') || String(row.paidType).includes('บัตร')
                                        ? 'bg-amber-50 text-amber-700'
                                        : 'bg-amber-50 text-amber-700'
                                    }`}>
                                      {row.paidType || '-'}
                                    </span>
                                  </td>
                                  <td className="px-4 py-2.5 whitespace-nowrap font-mono text-slate-700">{row.memberTel || '-'}</td>
                                  <td className="px-4 py-2.5 whitespace-nowrap text-right font-mono">{fmtNum(row.cover)}</td>
                                  <td className="px-4 py-2.5 whitespace-nowrap text-right font-mono">{fmtNum(row.coverAd)}</td>
                                  <td className="px-4 py-2.5 whitespace-nowrap text-right font-mono">{fmtNum(row.coverAll)}</td>
                                  <td className="px-4 py-2.5 whitespace-nowrap text-slate-500">{row.startTime || '-'}</td>
                                  <td className="px-4 py-2.5 whitespace-nowrap text-slate-500">{row.date || '-'}</td>
                                  <td className="px-4 py-2.5 max-w-[200px] truncate text-slate-500" title={row.checkDesc}>{row.checkDesc || '-'}</td>
                                  <td className="px-4 py-2.5 whitespace-nowrap font-mono text-slate-400">{row.orderID || '-'}</td>
                                  <td className="px-4 py-2.5 whitespace-nowrap">
                                    {row.billVoided ? (
                                      <div className="flex flex-col gap-0.5 no-strike">
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-600 text-white w-fit">
                                          <XCircle size={11} />
                                          <span>ยกเลิกทั้งบิล · ไม่นับยอด</span>
                                        </span>
                                        {row.voidReason && <span className="text-[10px] text-rose-700 font-medium max-w-[260px] whitespace-normal">{row.voidReason}</span>}
                                        <span className="text-[10px] text-slate-500">{[row.voidedBy && `โดย ${row.voidedBy}`, row.voidTime].filter(Boolean).join(' · ')}</span>
                                      </div>
                                    ) : row.voidCount > 0 ? (
                                      <div className="flex flex-col gap-0.5">
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700 w-fit">
                                          <XCircle size={11} />
                                          <span>Void ({row.voidCount})</span>
                                        </span>
                                        {row.voidTypes && <span className="text-[10px] text-rose-600 font-medium">{row.voidTypes}</span>}
                                      </div>
                                    ) : (
                                      <span className="text-slate-300">-</span>
                                    )}
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                      {/* Pagination */}
                      <div className="px-6 py-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                        <span>
                          แสดง {filteredSales.length === 0 ? 0 : (salesPage - 1) * PAGE_SIZE + 1}–{Math.min(salesPage * PAGE_SIZE, filteredSales.length)} จาก {filteredSales.length.toLocaleString('th-TH')} บิล
                        </span>
                        <div className="flex gap-1.5">
                          <button 
                            disabled={salesPage === 1}
                            onClick={() => setSalesPage(p => p - 1)}
                            className="p-1.5 border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40"
                          >
                            <ChevronLeft size={16} />
                          </button>
                          <span className="flex items-center px-3 font-semibold text-slate-700">หน้า {filteredSales.length === 0 ? 0 : salesPage} จาก {Math.ceil(filteredSales.length / PAGE_SIZE)}</span>
                          <button 
                            disabled={salesPage >= Math.ceil(filteredSales.length / PAGE_SIZE)}
                            onClick={() => setSalesPage(p => p + 1)}
                            className="p-1.5 border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40"
                          >
                            <ChevronRight size={16} />
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* TAB 3: DETAILS REPORT VIEW */}
            {activeTab === 'details' && (
              <div className="bg-white border border-slate-100 rounded-2xl shadow-sm overflow-hidden flex flex-col">
                <div className="p-6 border-b border-slate-100 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                  <div>
                    <h3 className="text-sm font-bold text-slate-800">ตารางรายละเอียดสินค้า</h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {loaded
                        ? `พบบันทึกสินค้า ${filteredDetails.length.toLocaleString('th-TH')} รายการ · ขาย ${detailKindSummary.sale.rows.toLocaleString('th-TH')} · เตรียม ${detailKindSummary.prep.rows.toLocaleString('th-TH')} · ทิ้ง ${detailKindSummary.waste.rows.toLocaleString('th-TH')}`
                        : 'รอผลลัพธ์การโหลดข้อมูล'}
                    </p>
                  </div>
                  {loaded && (
                    <div className="relative w-full sm:w-64">
                      <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input 
                        type="text" 
                        placeholder="ค้นหาชื่ออาหาร หรือ รหัสสินค้า..." 
                        value={detailSearch}
                        onChange={e => { setDetailSearch(e.target.value); setDetailPage(1); }}
                        className="w-full pl-10 pr-4 py-2 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-amber-500"
                      />
                    </div>
                  )}
                </div>

                {!loaded ? (
                  <div className="flex flex-col items-center justify-center py-20 text-slate-400">
                    <Layers size={48} className="text-slate-300 mb-4 stroke-[1.5]" />
                    <p className="text-sm">กรุณากดปุ่ม &quot;ค้นหาข้อมูล&quot; ด้านบน เพื่อแสดงผลรายละเอียดสินค้า</p>
                  </div>
                ) : (
                  <>
                    {/* สรุป ขาย / เตรียม / ทิ้ง + ตัวกรองประเภทและช่วงเวลา */}
                    <div className="px-6 pt-4 pb-3 border-b border-slate-100 space-y-3">
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        {[
                          { k: 'sale', icon: '🛒', label: 'ขาย', note: 'ทุกโต๊ะ ยกเว้นเตรียม/ทิ้ง', bar: 'border-t-amber-600', big: 'text-amber-700',
                            value: detailKindSummary.sale.gross, rowLabel: 'ต้นทุนรวม', rowVal: fmtMoney(detailKindSummary.sale.cost) },
                          { k: 'prep', icon: '🔪', label: 'เตรียม', note: 'โต๊ะ 500 · HumLai: บันทึกการเตรียม', bar: 'border-t-emerald-600', big: 'text-emerald-700',
                            value: detailKindSummary.prep.cost, rowLabel: 'ต้นทุน ต่อยอดขาย',
                            rowVal: detailKindSummary.sale.gross > 0 ? `${((detailKindSummary.prep.cost / detailKindSummary.sale.gross) * 100).toFixed(1)}%` : '–' },
                          { k: 'waste', icon: '🗑️', label: 'ทิ้ง', note: 'โต๊ะ 600 · HumLai: บันทึกการทิ้ง', bar: 'border-t-red-600', big: 'text-red-700',
                            value: detailKindSummary.waste.cost, rowLabel: 'ทิ้ง ต่อ เตรียม (ต้นทุน)',
                            rowVal: detailKindSummary.prep.cost > 0 ? `${((detailKindSummary.waste.cost / detailKindSummary.prep.cost) * 100).toFixed(1)}%` : '–' },
                        ].map(t => (
                          <div key={t.k} className={`border border-slate-200 border-t-4 ${t.bar} rounded-xl px-4 py-3`}>
                            <div className="flex items-center justify-between">
                              <span className="text-sm font-bold text-slate-800">{t.icon} {t.label}</span>
                              <span className="text-[11px] font-semibold text-slate-500">{t.note}</span>
                            </div>
                            <div className={`mt-1 text-xl font-bold font-mono ${t.big}`}>{fmtMoney(t.value)}</div>
                            <div className="flex justify-between text-xs text-slate-500 mt-1">
                              <span>บรรทัด / จำนวน</span>
                              <b className="font-mono text-slate-700">{detailKindSummary[t.k].lines.toLocaleString('th-TH')} / {fmtNum(detailKindSummary[t.k].qty)}</b>
                            </div>
                            <div className="flex justify-between text-xs text-slate-500">
                              <span>{t.rowLabel}</span>
                              <b className="font-mono text-slate-700">{t.rowVal}</b>
                            </div>
                          </div>
                        ))}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {[
                          { k: 'all', label: 'ทั้งหมด', n: detailScoped.length },
                          { k: 'sale', label: '🛒 ขาย', n: detailKindSummary.sale.rows },
                          { k: 'prep', label: '🔪 เตรียม', n: detailKindSummary.prep.rows },
                          { k: 'waste', label: '🗑️ ทิ้ง', n: detailKindSummary.waste.rows },
                        ].map(b => (
                          <button
                            key={b.k}
                            type="button"
                            data-testid={`detail-kind-${b.k}`}
                            onClick={() => { setDetailKindSel(b.k); setDetailPage(1); }}
                            className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-colors ${detailKindSel === b.k ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}
                          >
                            {b.label} <span className="opacity-60 ml-0.5">{b.n.toLocaleString('th-TH')}</span>
                          </button>
                        ))}
                        <div className="flex items-center gap-1.5 ml-auto text-xs text-slate-600">
                          <span className="font-semibold">ช่วงเวลา</span>
                          <input type="time" data-testid="detail-time-from" value={detailTimeFrom}
                            onChange={e => { setDetailTimeFrom(e.target.value); setDetailPage(1); }}
                            className="border border-slate-200 rounded-lg px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-amber-500" />
                          <span>ถึง</span>
                          <input type="time" data-testid="detail-time-to" value={detailTimeTo}
                            onChange={e => { setDetailTimeTo(e.target.value); setDetailPage(1); }}
                            className="border border-slate-200 rounded-lg px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-amber-500" />
                          {(detailTimeFrom || detailTimeTo) && (
                            <button type="button" onClick={() => { setDetailTimeFrom(''); setDetailTimeTo(''); setDetailPage(1); }}
                              className="px-2 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-500">ล้าง</button>
                          )}
                        </div>
                      </div>
                      <div className="text-[11px] text-slate-400">
                        ช่วงเวลาดูจากเวลาสั่งของแต่ละรายการ (บันทึกหลังบ้าน = เวลาที่บันทึก) ทุกวันในช่วงวันที่ที่เลือก · ข้ามเที่ยงคืนได้ เช่น 22:00 ถึง 02:00 · การ์ดสรุปไม่นับรายการที่ยกเลิก
                      </div>
                      {humlaiLogNote && (
                        <div className="text-[11px] text-amber-700 bg-amber-50 border border-amber-100 rounded-lg px-3 py-1.5">
                          ⚠️ ดึงบันทึกการเตรียม/ทิ้งของสาขา HumLai ไม่ได้ ({humlaiLogNote}) — ตารางยังแสดงยอดขายตามปกติ
                        </div>
                      )}
                    </div>
                    <div className="overflow-auto max-h-[70vh] min-h-[480px] w-full">
                      <table className="lock-table w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-100 text-slate-500 font-bold">
                            {DETAIL_COLUMNS.map(c => {
                              const isSorted = detailSort.col === c.key;
                              return (
                                <th 
                                  key={c.key} 
                                  onClick={() => setDetailSort({ col: c.key, asc: detailSort.col === c.key ? !detailSort.asc : true })}
                                  className="px-4 py-3 text-slate-600 cursor-pointer hover:bg-slate-100 hover:text-amber-600 transition-colors whitespace-nowrap"
                                >
                                  <div className="flex items-center gap-1">
                                    <span>{c.label}</span>
                                    {isSorted && (<span>{detailSort.asc ? '▲' : '▼'}</span>)}
                                  </div>
                                </th>
                              );
                            })}
                          </tr>
                          <tr className="bg-slate-50/50 border-b border-slate-100">
                            {DETAIL_COLUMNS.map(c => (
                              <th key={c.key} className="px-2 py-1.5">
                                <ExcelFilterDropdown
                                  columnKey={c.key}
                                  label={c.label}
                                  value={detailColF[c.key] || []}
                                  onChange={val => {
                                    setDetailColF(prev => ({ ...prev, [c.key]: val }));
                                    setDetailPage(1);
                                  }}
                                  dataset={detailsWithCost}
                                  getValFn={getColFilterValue}
                                />
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-slate-700">
                          {filteredDetails.length === 0 ? (
                            <tr>
                              <td colSpan={DETAIL_COLUMNS.length} className="py-20 text-center text-slate-400">
                                <div className="flex flex-col items-center justify-center">
                                  <HelpCircle size={48} className="text-slate-300 mb-4 stroke-[1.5]" />
                                  <p className="text-sm">ไม่พบข้อมูลตามเงื่อนไขที่ระบุ</p>
                                </div>
                              </td>
                            </tr>
                          ) : (
                            filteredDetails.slice((detailPage - 1) * PAGE_SIZE, detailPage * PAGE_SIZE).map((row, i) => {
                              const isVoided = row.void;
                              const isExcluded = isExcludedTable(row.tableID ?? row.TableID) || isExcludedItem(row.itemCode);
                              return (
                                <tr key={i} className={`hover:bg-slate-50/50 transition-colors ${isVoided ? 'row-void bg-rose-50/20' : row._kindKey === 'prep' ? 'bg-emerald-50/60' : row._kindKey === 'waste' ? 'bg-red-50/60' : isExcluded ? 'bg-amber-50/40' : ''}`}>
                                  <td className="px-4 py-2.5 whitespace-nowrap">{row.prtOrdTime ? row.prtOrdTime.slice(0, 10) : '-'}</td>
                                  <td className="px-4 py-2.5 whitespace-nowrap font-mono">{row.chkCheckID || '-'}</td>
                                  <td className="px-4 py-2.5 whitespace-nowrap font-mono text-center text-slate-500">{row.outletID ?? '-'}</td>
                                  <td className="px-4 py-2.5 whitespace-nowrap font-semibold">{outletName(row.outletID)}</td>
                                  <td className="px-4 py-2.5 whitespace-nowrap font-mono text-slate-500">{row.itemCode || '-'}</td>
                                  <td className="px-4 py-2.5 whitespace-nowrap font-semibold text-slate-800">
                                    {row.nameThai || '-'}
                                    {isExcluded && <span className="ml-2 text-[9px] font-bold text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded">ไม่นับ</span>}
                                    {row.kitchenLog && <span className="ml-2 text-[9px] font-bold text-sky-700 bg-sky-100 px-1.5 py-0.5 rounded" title={row.logNote || undefined}>บันทึกหลังบ้าน</span>}
                                  </td>
                                  <td className="px-4 py-2.5 whitespace-nowrap">
                                    {row.menuGroup
                                      ? <span className="inline-block px-2 py-0.5 bg-indigo-50 text-indigo-700 rounded-full text-[11px] font-medium">{row.menuGroup}</span>
                                      : <span className="text-slate-300">-</span>}
                                  </td>
                                  <td className="px-4 py-2.5 whitespace-nowrap text-right font-mono font-semibold">{fmtNum(row.quantity)}</td>
                                  <td className="px-4 py-2.5 whitespace-nowrap text-right font-mono text-slate-500">{fmtMoney(row.unitPrice)}</td>
                                  <td className="px-4 py-2.5 whitespace-nowrap text-right font-mono text-emerald-600 font-bold">{fmtMoney(row.grossPrice)}</td>
                                  <td className="px-4 py-2.5 whitespace-nowrap text-right font-mono text-rose-500">{fmtMoney(row.unitCost)}</td>
                                  <td className="px-4 py-2.5 whitespace-nowrap text-right font-mono text-rose-600 font-bold">{fmtMoney(row.lineCost)}</td>
                                  <td className="px-4 py-2.5 whitespace-nowrap text-right font-mono text-slate-400">{fmtMoney(row.tax)}</td>
                                  <td className={`px-4 py-2.5 whitespace-nowrap text-center font-mono ${row._kindKey === 'prep' ? 'text-emerald-700 font-bold' : row._kindKey === 'waste' ? 'text-red-700 font-bold' : ''}`}>{row.tableID || '-'}</td>
                                  <td className="px-4 py-2.5 whitespace-nowrap text-slate-400">{row.prtOrdTime || '-'}</td>
                                  <td className="px-4 py-2.5 whitespace-nowrap">
                                    {isVoided ? (
                                      <div className={`flex flex-col gap-0.5 ${row.billVoided ? 'no-strike' : ''}`}>
                                        <span className="flex items-center gap-1 text-rose-600 font-semibold">
                                          <XCircle size={14} />
                                          <span>{row.billVoided ? 'ยกเลิกทั้งบิล' : 'ยกเลิก'}</span>
                                        </span>
                                        {row.billVoided && row.voidType && (
                                          <span className="text-[10px] text-rose-700 max-w-[260px] whitespace-normal">{row.voidType}</span>
                                        )}
                                      </div>
                                    ) : (
                                      <span className="flex items-center gap-1 text-emerald-600 font-semibold">
                                        <CheckCircle size={14} />
                                        <span>ปกติ</span>
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-4 py-2.5 whitespace-nowrap text-slate-400">{row.voidTime || '-'}</td>
                                  <td className="px-4 py-2.5 whitespace-nowrap font-mono text-slate-400">{row.orderID || '-'}</td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                        <tfoot>
                          <tr className="bg-amber-50/50 border-t-2 border-amber-500 font-bold text-slate-800">
                            <td className="px-4 py-3">ยอดรวมทั้งหมด</td>
                            <td colSpan={6} />
                            <td className="px-4 py-3 text-right font-mono">
                              {fmtNum(filteredDetails.reduce((s, r) => s + (parseFloat(r.quantity) || 0), 0))}
                            </td>
                            <td />
                            <td className="px-4 py-3 text-right font-mono text-amber-700">
                              {fmtMoney(filteredDetails.reduce((s, r) => s + (parseFloat(r.grossPrice) || 0), 0))}
                            </td>
                            <td />
                            <td className="px-4 py-3 text-right font-mono text-rose-700">
                              {fmtMoney(filteredDetails.reduce((s, r) => s + (r.lineCost || 0), 0))}
                            </td>
                            <td colSpan={6} />
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                    {/* Pagination */}
                    <div className="px-6 py-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                      <span>
                        แสดง {filteredDetails.length === 0 ? 0 : (detailPage - 1) * PAGE_SIZE + 1}–{Math.min(detailPage * PAGE_SIZE, filteredDetails.length)} จาก {filteredDetails.length.toLocaleString('th-TH')} รายการสินค้า
                      </span>
                      <div className="flex gap-1.5">
                        <button 
                          disabled={detailPage === 1}
                          onClick={() => setDetailPage(p => p - 1)}
                          className="p-1.5 border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40"
                        >
                          <ChevronLeft size={16} />
                        </button>
                        <span className="flex items-center px-3 font-semibold text-slate-700">หน้า {filteredDetails.length === 0 ? 0 : detailPage} จาก {Math.ceil(filteredDetails.length / PAGE_SIZE)}</span>
                        <button 
                          disabled={detailPage >= Math.ceil(filteredDetails.length / PAGE_SIZE)}
                          onClick={() => setDetailPage(p => p + 1)}
                          className="p-1.5 border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40"
                        >
                          <ChevronRight size={16} />
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* TAB 4: DAILY SALES REPORT VIEW */}
            {activeTab === 'dailySale' && (
              <div className="bg-white border border-slate-100 rounded-2xl shadow-sm overflow-hidden flex flex-col">
                <div className="p-6 border-b border-slate-100 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                  <div>
                    <h3 className="text-sm font-bold text-slate-800">ตารางรายงานยอดรายวันทุกสาขา</h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {loaded ? `พบบันทึกยอดขายรายวัน ${filteredDailyReport.length.toLocaleString('th-TH')} รายการ` : 'รอผลลัพธ์การโหลดข้อมูล'}
                    </p>
                  </div>
                  {loaded && (
                    <div className="relative w-full sm:w-64">
                      <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input 
                        type="text" 
                        placeholder="ค้นหาวันที่หรือสาขา..." 
                        value={dailySearch}
                        onChange={e => { setDailySearch(e.target.value); setDailyPage(1); }}
                        className="w-full pl-10 pr-4 py-2 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-amber-500"
                      />
                    </div>
                  )}
                </div>

                {loaded && dailyDiffRows.length > 0 && (
                  <div className="mx-6 mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3">
                    <div className="flex items-start gap-2">
                      <AlertTriangle size={16} className="text-rose-500 mt-0.5 flex-shrink-0" />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-bold text-rose-700">
                          ⚠ พบ {dailyDiffRows.length} วัน/สาขา ที่ Total Sales ไม่ตรงกับ Gross Sales
                        </p>
                        <p className="text-[11px] text-rose-500 mb-2">กดที่รายการเพื่อดูสาเหตุ (บิลที่ทำให้ยอดไม่ตรง)</p>
                        <div className="flex flex-wrap gap-1.5">
                          {dailyDiffRows.map((d, i) => (
                            <button
                              key={i}
                              onClick={() => openTotalSalesDiff(d.date, d.outletID, d.gross, d.total)}
                              title="กดดูสาเหตุ"
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-rose-200 text-rose-700 text-[11px] font-medium hover:bg-rose-100 transition-colors"
                            >
                              <span className="font-mono">{d.date}</span>
                              <span className="text-rose-300">•</span>
                              <span className="font-semibold">{OUTLETS[d.outletID] || d.outletID}</span>
                              <span className="text-rose-300">•</span>
                              <span className="font-mono">ต่าง {fmtMoney(d.diff)}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {loaded && dailyVoidSummary.length > 0 && (
                  <div className="mx-6 mt-4 rounded-xl border border-orange-200 bg-orange-50 px-4 py-3">
                    <div className="flex items-start gap-2">
                      <AlertTriangle size={16} className="text-orange-500 mt-0.5 flex-shrink-0" />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-bold text-orange-700">
                          🗑 แจ้งเตือน Void รายวัน — พบ {dailyVoidSummary.reduce((s, d) => s + d.bills, 0)} บิล ({dailyVoidSummary.reduce((s, d) => s + d.items, 0)} รายการ) ใน {dailyVoidSummary.length} วัน
                        </p>
                        <p className="text-[11px] text-orange-500 mb-2">กดที่สาขาเพื่อดูบิลที่มีรายการ Void ของวันนั้น</p>
                        <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                          {dailyVoidSummary.map(d => (
                            <div key={d.date} className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-[11px] font-semibold text-slate-600 w-20 flex-shrink-0">{d.date}</span>
                              <span className="text-[11px] text-orange-600 font-bold whitespace-nowrap">{d.items} รายการ / {d.bills} บิล</span>
                              <div className="flex flex-wrap gap-1">
                                {d.branches.map(b => (
                                  <button
                                    key={b.outletID}
                                    onClick={() => handleDailyCellClick(d.date, b.outletID, 'บิลที่มีรายการ Void', r => r.voidCount > 0)}
                                    title="กดดูบิลที่มีรายการ Void ของสาขานี้"
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white border border-orange-200 text-orange-700 text-[10px] font-medium hover:bg-orange-100 transition-colors"
                                  >
                                    <span className="font-semibold">{OUTLETS[b.outletID] || b.outletID}</span>
                                    <span className="text-orange-300">•</span>
                                    <span className="font-mono">{b.bills} บิล ({b.items})</span>
                                  </button>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {!loaded ? (
                  <div className="flex flex-col items-center justify-center py-20 text-slate-400">
                    <Receipt size={48} className="text-slate-300 mb-4 stroke-[1.5]" />
                    <p className="text-sm">กรุณากดปุ่ม &quot;ค้นหาข้อมูล&quot; ด้านบน เพื่อแสดงรายงานยอดรายวัน</p>
                  </div>
                ) : (
                  <>
                    <div className="overflow-auto max-h-[70vh] min-h-[480px] w-full">
                      <table className="lock-table w-full text-left text-[11px] border-collapse">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-100 text-slate-500 font-bold">
                            {DAILY_COLUMNS.map(c => {
                              const isSorted = dailySort.col === c.key;
                              return (
                                <th 
                                  key={c.key} 
                                  onClick={() => setDailySort({ col: c.key, asc: dailySort.col === c.key ? !dailySort.asc : true })}
                                  className="px-3 py-2.5 text-slate-600 cursor-pointer hover:bg-slate-100 hover:text-amber-600 transition-colors whitespace-nowrap"
                                >
                                  <div className="flex items-center gap-0.5">
                                    <span>{c.label}</span>
                                    {isSorted && (<span>{dailySort.asc ? '▲' : '▼'}</span>)}
                                  </div>
                                </th>
                              );
                            })}
                          </tr>
                          <tr className="bg-slate-50/50 border-b border-slate-100">
                            {DAILY_COLUMNS.map(c => (
                              <th key={c.key} className="px-1.5 py-1">
                                <ExcelFilterDropdown
                                  columnKey={c.key}
                                  label={c.label}
                                  value={dailyColF[c.key] || []}
                                  onChange={val => {
                                    setDailyColF(prev => ({ ...prev, [c.key]: val }));
                                    setDailyPage(1);
                                  }}
                                  dataset={dailyReportData}
                                  getValFn={getDailyColFilterValue}
                                />
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-slate-700 font-medium">
                          {filteredDailyReport.length === 0 ? (
                            <tr>
                              <td colSpan={DAILY_COLUMNS.length} className="py-20 text-center text-slate-400">
                                <div className="flex flex-col items-center justify-center">
                                  <HelpCircle size={48} className="text-slate-300 mb-4 stroke-[1.5]" />
                                  <p className="text-sm">ไม่พบข้อมูลตามเงื่อนไขที่ระบุ</p>
                                </div>
                              </td>
                            </tr>
                          ) : (
                            filteredDailyReport.slice((dailyPage - 1) * PAGE_SIZE, dailyPage * PAGE_SIZE).map((row, i) => (
                              <tr key={i} className="hover:bg-slate-50/50 transition-colors">
                                <td className="px-3 py-2 whitespace-nowrap">{row.date}</td>
                                <td className="px-3 py-2 whitespace-nowrap font-mono">{row.outletID}</td>
                                <td className="px-3 py-2 whitespace-nowrap text-slate-900 font-semibold">{row.name}</td>
                                <td 
                                  onClick={() => handleDailyCellClick(row.date, row.outletID, 'ยอดขาย Dine-In', r => tableOrderType(r.tableID ?? r.TableID) === 'dineIn')}
                                  className="px-3 py-2 whitespace-nowrap text-right font-mono cursor-pointer text-amber-600 hover:text-amber-800 hover:underline font-bold transition-all"
                                >
                                  {fmtMoney(row.dineIn)}
                                </td>
                                <td 
                                  onClick={() => handleDailyCellClick(row.date, row.outletID, 'ยอดขาย Take-Home', r => tableOrderType(r.tableID ?? r.TableID) === 'takeHome')}
                                  className="px-3 py-2 whitespace-nowrap text-right font-mono cursor-pointer text-amber-600 hover:text-amber-800 hover:underline font-bold transition-all"
                                >
                                  {fmtMoney(row.takeHome)}
                                </td>
                                <td 
                                  onClick={() => handleDailyCellClick(row.date, row.outletID, 'ยอดขาย Delivery', r => tableOrderType(r.tableID ?? r.TableID) === 'delivery')}
                                  className="px-3 py-2 whitespace-nowrap text-right font-mono cursor-pointer text-amber-600 hover:text-amber-800 hover:underline font-bold transition-all"
                                >
                                  {fmtMoney(row.delivery)}
                                </td>

                                <td className="px-3 py-2 whitespace-nowrap text-right font-mono">{fmtMoney(row.serviceChg)}</td>
                                <td className="px-3 py-2 whitespace-nowrap text-right font-mono text-emerald-600 font-semibold">{fmtMoney(row.netSales)}</td>
                                <td className="px-3 py-2 whitespace-nowrap text-right font-mono text-slate-500">{fmtMoney(row.vat)}</td>
                                <td className="px-3 py-2 whitespace-nowrap text-right font-mono text-amber-600 font-bold">{fmtMoney(row.grossSales)}</td>
                                {['cash','credit','qrCredit','qr','oc','grab','robinhood','shopee','lineMan','voucher','alipay','wechat','copay','catering'].map(k => (
                                  <td key={k} className="px-3 py-2 whitespace-nowrap text-right font-mono">
                                    <button onClick={() => handleDailyCellClick(row.date, row.outletID, PAYMENT_CELLS[k].label, PAYMENT_CELLS[k].fn)} className="hover:underline cursor-pointer">{fmtMoney(row[k])}</button>
                                  </td>
                                ))}
                                <td className="px-3 py-2 whitespace-nowrap text-right font-mono text-amber-700 font-bold">
                                  {Math.abs((row.grossSales || 0) - (row.totalSales || 0)) > 0.01 ? (
                                    <button
                                      onClick={() => openTotalSalesDiff(row.date, row.outletID, row.grossSales, row.totalSales)}
                                      title="Total Sales ไม่เท่ากับ Gross Sales — กดเพื่อดูสาเหตุ"
                                      className="inline-flex items-center gap-1 text-rose-600 hover:underline cursor-pointer"
                                    >
                                      <AlertTriangle size={12} className="text-rose-500" />
                                      {fmtMoney(row.totalSales)}
                                    </button>
                                  ) : (
                                    <button onClick={() => handleDailyCellClick(row.date, row.outletID, PAYMENT_CELLS.totalSales.label, PAYMENT_CELLS.totalSales.fn)} className="hover:underline cursor-pointer">{fmtMoney(row.totalSales)}</button>
                                  )}
                                </td>
                                <td className="px-3 py-2 whitespace-nowrap text-right font-mono font-semibold text-slate-700">{fmtNum(row.billCount)}</td>
                                <td className="px-3 py-2 whitespace-nowrap text-right font-mono font-semibold text-slate-700">{fmtNum(row.totalCovers)}</td>
                                
                                <td 
                                  onClick={() => handleDailyCellClick(row.date, row.outletID, 'จำนวนบิล Take-Home', r => tableOrderType(r.tableID ?? r.TableID) === 'takeHome')}
                                  className="px-3 py-2 whitespace-nowrap text-right font-mono cursor-pointer text-slate-700 hover:text-slate-900 hover:underline font-semibold transition-all"
                                >
                                  {fmtNum(row.takeHomeBills)}
                                </td>
                                <td 
                                  onClick={() => handleDailyCellClick(row.date, row.outletID, 'ต้นทุน Take-Home', r => tableOrderType(r.tableID ?? r.TableID) === 'takeHome')}
                                  className="px-3 py-2 whitespace-nowrap text-right font-mono cursor-pointer text-rose-600 hover:text-rose-800 hover:underline font-semibold transition-all"
                                >
                                  {fmtMoney(row.takeHomeCost)}
                                </td>
                                <td 
                                  onClick={() => handleDailyCellClick(row.date, row.outletID, 'จำนวนบิล Delivery', r => tableOrderType(r.tableID ?? r.TableID) === 'delivery')}
                                  className="px-3 py-2 whitespace-nowrap text-right font-mono cursor-pointer text-slate-700 hover:text-slate-900 hover:underline font-semibold transition-all"
                                >
                                  {fmtNum(row.deliveryBills)}
                                </td>
                                <td 
                                  onClick={() => handleDailyCellClick(row.date, row.outletID, 'ต้นทุน Delivery', r => tableOrderType(r.tableID ?? r.TableID) === 'delivery')}
                                  className="px-3 py-2 whitespace-nowrap text-right font-mono cursor-pointer text-rose-600 hover:text-rose-800 hover:underline font-semibold transition-all"
                                >
                                  {fmtMoney(row.deliveryCost)}
                                </td>

                                {/* Buffet columns */}
                                <td className="px-3 py-2 whitespace-nowrap text-right font-mono font-semibold text-slate-700">{fmtNum(row.buffet259Qty)}</td>
                                <td className="px-3 py-2 whitespace-nowrap text-right font-mono font-semibold text-emerald-600">{fmtMoney(row.buffet259Amt)}</td>
                                <td className="px-3 py-2 whitespace-nowrap text-right font-mono font-semibold text-slate-700">{fmtNum(row.buffet359Qty)}</td>
                                <td className="px-3 py-2 whitespace-nowrap text-right font-mono font-semibold text-emerald-600">{fmtMoney(row.buffet359Amt)}</td>
                                <td className="px-3 py-2 whitespace-nowrap text-right font-mono font-semibold text-slate-700">{fmtNum(row.kid159Qty)}</td>
                                <td className="px-3 py-2 whitespace-nowrap text-right font-mono font-semibold text-emerald-600">{fmtMoney(row.kid159Amt)}</td>
                                <td className="px-3 py-2 whitespace-nowrap text-right font-mono font-semibold text-slate-700">{fmtNum(row.kid109Qty)}</td>
                                <td className="px-3 py-2 whitespace-nowrap text-right font-mono font-semibold text-emerald-600">{fmtMoney(row.kid109Amt)}</td>
                                <td className="px-3 py-2 whitespace-nowrap text-right font-mono font-semibold text-slate-700">{fmtNum(row.kidFreeQty)}</td>
                                <td className="px-3 py-2 whitespace-nowrap text-right font-mono font-semibold text-slate-700">{fmtNum(row.elderFreeQty)}</td>

                                <td className="px-3 py-2 whitespace-nowrap text-right font-mono font-semibold text-rose-600">
                                  <button onClick={() => setDailyCostModal({ open: true, type: 'cost', date: row.date, outletID: row.outletID })} className="hover:underline cursor-pointer">{fmtMoney(row.totalCost)}</button>
                                </td>
                                <td className="px-3 py-2 whitespace-nowrap text-right font-mono font-semibold text-orange-500">
                                  <button onClick={() => setDailyCostModal({ open: true, type: 'prep', date: row.date, outletID: row.outletID })} className="hover:underline cursor-pointer">{fmtMoney(row.prepCost)}</button>
                                </td>
                                <td className="px-3 py-2 whitespace-nowrap text-right font-mono font-semibold text-slate-700">{row.costPct.toFixed(2)}%</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                        <tfoot>
                          <tr className="bg-amber-50/50 border-t-2 border-amber-500 font-bold text-slate-800">
                            <td className="px-3 py-2.5">ยอดรวมทั้งหมด</td>
                            <td colSpan={2} />
                            <td className="px-3 py-2.5 text-right font-mono">{fmtMoney(filteredDailyReport.reduce((s, r) => s + r.dineIn, 0))}</td>
                            <td className="px-3 py-2.5 text-right font-mono">{fmtMoney(filteredDailyReport.reduce((s, r) => s + r.takeHome, 0))}</td>
                            <td className="px-3 py-2.5 text-right font-mono">{fmtMoney(filteredDailyReport.reduce((s, r) => s + r.delivery, 0))}</td>
                            
                            <td className="px-3 py-2.5 text-right font-mono">{fmtMoney(filteredDailyReport.reduce((s, r) => s + r.serviceChg, 0))}</td>
                            <td className="px-3 py-2.5 text-right font-mono text-emerald-700">{fmtMoney(filteredDailyReport.reduce((s, r) => s + r.netSales, 0))}</td>
                            <td className="px-3 py-2.5 text-right font-mono text-slate-600">{fmtMoney(filteredDailyReport.reduce((s, r) => s + r.vat, 0))}</td>
                            <td className="px-3 py-2.5 text-right font-mono text-amber-700">{fmtMoney(filteredDailyReport.reduce((s, r) => s + r.grossSales, 0))}</td>
                            <td className="px-3 py-2.5 text-right font-mono">{fmtMoney(filteredDailyReport.reduce((s, r) => s + r.cash, 0))}</td>
                            <td className="px-3 py-2.5 text-right font-mono">{fmtMoney(filteredDailyReport.reduce((s, r) => s + r.credit, 0))}</td>
                            <td className="px-3 py-2.5 text-right font-mono">{fmtMoney(filteredDailyReport.reduce((s, r) => s + r.qrCredit, 0))}</td>
                            <td className="px-3 py-2.5 text-right font-mono">{fmtMoney(filteredDailyReport.reduce((s, r) => s + r.qr, 0))}</td>
                            <td className="px-3 py-2.5 text-right font-mono">{fmtMoney(filteredDailyReport.reduce((s, r) => s + r.oc, 0))}</td>
                            <td className="px-3 py-2.5 text-right font-mono">{fmtMoney(filteredDailyReport.reduce((s, r) => s + r.grab, 0))}</td>
                            <td className="px-3 py-2.5 text-right font-mono">{fmtMoney(filteredDailyReport.reduce((s, r) => s + r.robinhood, 0))}</td>
                            <td className="px-3 py-2.5 text-right font-mono">{fmtMoney(filteredDailyReport.reduce((s, r) => s + r.shopee, 0))}</td>
                            <td className="px-3 py-2.5 text-right font-mono">{fmtMoney(filteredDailyReport.reduce((s, r) => s + r.lineMan, 0))}</td>
                            <td className="px-3 py-2.5 text-right font-mono">{fmtMoney(filteredDailyReport.reduce((s, r) => s + r.voucher, 0))}</td>
                            <td className="px-3 py-2.5 text-right font-mono">{fmtMoney(filteredDailyReport.reduce((s, r) => s + r.alipay, 0))}</td>
                            <td className="px-3 py-2.5 text-right font-mono">{fmtMoney(filteredDailyReport.reduce((s, r) => s + r.wechat, 0))}</td>
                            <td className="px-3 py-2.5 text-right font-mono">{fmtMoney(filteredDailyReport.reduce((s, r) => s + r.copay, 0))}</td>
                            <td className="px-3 py-2.5 text-right font-mono">{fmtMoney(filteredDailyReport.reduce((s, r) => s + r.catering, 0))}</td>
                            <td className="px-3 py-2.5 text-right font-mono text-amber-800 font-bold">{fmtMoney(filteredDailyReport.reduce((s, r) => s + r.totalSales, 0))}</td>
                            <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-800">{fmtNum(filteredDailyReport.reduce((s, r) => s + r.billCount, 0))}</td>
                            <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-800">{fmtNum(filteredDailyReport.reduce((s, r) => s + r.totalCovers, 0))}</td>
                            
                            {/* Moved columns totals */}
                            <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-800">{fmtNum(filteredDailyReport.reduce((s, r) => s + r.takeHomeBills, 0))}</td>
                            <td className="px-3 py-2.5 text-right font-mono font-semibold text-rose-700">{fmtMoney(filteredDailyReport.reduce((s, r) => s + r.takeHomeCost, 0))}</td>
                            <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-800">{fmtNum(filteredDailyReport.reduce((s, r) => s + r.deliveryBills, 0))}</td>
                            <td className="px-3 py-2.5 text-right font-mono font-semibold text-rose-700">{fmtMoney(filteredDailyReport.reduce((s, r) => s + r.deliveryCost, 0))}</td>

                            {/* Buffet totals */}
                            <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-800">{fmtNum(filteredDailyReport.reduce((s, r) => s + r.buffet259Qty, 0))}</td>
                            <td className="px-3 py-2.5 text-right font-mono font-bold text-emerald-700">{fmtMoney(filteredDailyReport.reduce((s, r) => s + r.buffet259Amt, 0))}</td>
                            <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-800">{fmtNum(filteredDailyReport.reduce((s, r) => s + r.buffet359Qty, 0))}</td>
                            <td className="px-3 py-2.5 text-right font-mono font-bold text-emerald-700">{fmtMoney(filteredDailyReport.reduce((s, r) => s + r.buffet359Amt, 0))}</td>
                            <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-800">{fmtNum(filteredDailyReport.reduce((s, r) => s + r.kid159Qty, 0))}</td>
                            <td className="px-3 py-2.5 text-right font-mono font-bold text-emerald-700">{fmtMoney(filteredDailyReport.reduce((s, r) => s + r.kid159Amt, 0))}</td>
                            <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-800">{fmtNum(filteredDailyReport.reduce((s, r) => s + r.kid109Qty, 0))}</td>
                            <td className="px-3 py-2.5 text-right font-mono font-bold text-emerald-700">{fmtMoney(filteredDailyReport.reduce((s, r) => s + r.kid109Amt, 0))}</td>
                            <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-800">{fmtNum(filteredDailyReport.reduce((s, r) => s + r.kidFreeQty, 0))}</td>
                            <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-800">{fmtNum(filteredDailyReport.reduce((s, r) => s + r.elderFreeQty, 0))}</td>

                            <td className="px-3 py-2.5 text-right font-mono font-bold text-rose-800">{fmtMoney(filteredDailyReport.reduce((s, r) => s + r.totalCost, 0))}</td>
                            <td className="px-3 py-2.5 text-right font-mono font-bold text-orange-600">{fmtMoney(filteredDailyReport.reduce((s, r) => s + r.prepCost, 0))}</td>
                            <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-800">
                              {(() => {
                                const totSales = filteredDailyReport.reduce((s, r) => s + r.netSales, 0);
                                const totCost = filteredDailyReport.reduce((s, r) => s + r.totalCost, 0);
                                const totPct = totSales > 0 ? (totCost / totSales) * 100 : 0;
                                return `${totPct.toFixed(2)}%`;
                              })()}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                    {/* Pagination */}
                    <div className="px-6 py-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                      <span>
                        แสดง {filteredDailyReport.length === 0 ? 0 : (dailyPage - 1) * PAGE_SIZE + 1}–{Math.min(dailyPage * PAGE_SIZE, filteredDailyReport.length)} จาก {filteredDailyReport.length.toLocaleString('th-TH')} รายการ
                      </span>
                      <div className="flex gap-1.5">
                        <button 
                          disabled={dailyPage === 1}
                          onClick={() => setDailyPage(p => p - 1)}
                          className="p-1.5 border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40"
                        >
                          <ChevronLeft size={16} />
                        </button>
                        <span className="flex items-center px-3 font-semibold text-slate-700">หน้า {filteredDailyReport.length === 0 ? 0 : dailyPage} จาก {Math.ceil(filteredDailyReport.length / PAGE_SIZE)}</span>
                        <button 
                          disabled={dailyPage >= Math.ceil(filteredDailyReport.length / PAGE_SIZE)}
                          onClick={() => setDailyPage(p => p + 1)}
                          className="p-1.5 border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40"
                        >
                          <ChevronRight size={16} />
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}
            {/* TAB 5: ITEM SEARCH */}
            {!loading && activeTab === 'itemSearch' && (
              <div className="space-y-4">
                {!loaded ? (
                  <div className="flex flex-col items-center justify-center py-20 bg-white border border-slate-100 rounded-2xl shadow-sm text-slate-400">
                    <Search size={48} className="text-slate-300 mb-4 stroke-[1.5]" />
                    <p className="text-sm">กรุณากดปุ่ม &quot;ค้นหาข้อมูล&quot; ด้านบน เพื่อโหลดข้อมูลก่อน</p>
                  </div>
                ) : (
                  <>
                    <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-sm">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div>
                          <h2 className="text-sm font-bold text-slate-800">ค้นหาตามรายการอาหาร / ไอเทม</h2>
                          <p className="text-xs text-slate-400 mt-0.5">พบ {filteredItemSummary.length.toLocaleString('th-TH')} รายการ | กดแถวใดเพื่อดูรายละเอียดแยกตามสาขา</p>
                          {/* สวิตช์รวมโต๊ะ 600 (ของเสีย/เศษ) — เปิดแล้วตัวเลขจะไม่ตรงกับแดชบอร์ดที่ตัดโต๊ะ 600 ออก */}
                          <label className="mt-2 inline-flex items-center gap-2 cursor-pointer select-none">
                            <input type="checkbox" checked={includeT600} onChange={e => setIncludeT600(e.target.checked)}
                              className="w-3.5 h-3.5 accent-rose-500 cursor-pointer" />
                            <span className={`text-[11px] font-semibold ${includeT600 ? 'text-rose-600' : 'text-slate-400'}`}>
                              รวมโต๊ะ 600 (ของเสีย/เศษ)
                            </span>
                            {includeT600 && (
                              <span className="text-[10px] text-rose-500 bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded-full">
                                ตัวเลขจะไม่ตรงกับแดชบอร์ด
                              </span>
                            )}
                          </label>
                        </div>
                        <div className="relative">
                          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                          <input
                            type="text"
                            placeholder="ค้นหาชื่อ / รหัสไอเทม..."
                            value={itemSearch}
                            onChange={e => { setItemSearch(e.target.value); setSelectedItem(null); }}
                            className="pl-9 pr-4 py-2 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-amber-500 w-full sm:w-64"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="bg-white border border-slate-100 rounded-2xl shadow-sm overflow-hidden">
                      <div className="overflow-auto max-h-[70vh] min-h-[480px]">
                        <table className="lock-table-dark w-full text-xs">
                          <thead className="bg-slate-900 text-white sticky top-0 z-10">
                            <tr>
                              {ITEM_COLUMNS.map(col => (
                                <th
                                  key={col.key}
                                  onClick={() => setItemSearchSort(s => ({ col: col.key, asc: s.col === col.key ? !s.asc : false }))}
                                  className="px-4 py-3 text-left font-semibold cursor-pointer hover:bg-slate-800 whitespace-nowrap select-none"
                                >
                                  <div className="flex items-center gap-1">
                                    {col.label}
                                    {itemSearchSort.col === col.key ? (itemSearchSort.asc ? ' ▲' : ' ▼') : <span className="opacity-30"> ▼</span>}
                                  </div>
                                </th>
                              ))}
                            </tr>
                            <tr className="bg-slate-800/80 border-t border-slate-700">
                              {ITEM_COLUMNS.map(col => (
                                <th key={col.key} className="px-2 py-1.5 font-normal">
                                  <ExcelFilterDropdown
                                    columnKey={col.key}
                                    label={col.label}
                                    value={itemColF[col.key] || []}
                                    onChange={val => setItemColF(prev => ({ ...prev, [col.key]: val }))}
                                    dataset={itemSummaryData}
                                    getValFn={getItemColFilterValue}
                                  />
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {filteredItemSummary.map((item, i) => (
                              <tr
                                key={item.itemCode}
                                onClick={() => setSelectedItem(selectedItem?.itemCode === item.itemCode ? null : item)}
                                className={`cursor-pointer transition-colors hover:bg-amber-50 ${selectedItem?.itemCode === item.itemCode ? 'bg-amber-100 font-semibold' : i % 2 === 0 ? 'bg-white' : 'bg-slate-50/50'}`}
                              >
                                <td className="px-4 py-2.5 font-mono text-slate-500">{item.itemCode}</td>
                                <td className="px-4 py-2.5 text-slate-800 font-medium max-w-[220px] truncate">
                                  {item.nameThai}
                                  {item.t600Qty > 0 && (
                                    <span title={`มาจากโต๊ะ 600 (ของเสีย) ${fmtNum(item.t600Qty)} หน่วย`}
                                      className="ml-1.5 text-[9px] font-bold text-rose-700 bg-rose-100 px-1.5 py-0.5 rounded whitespace-nowrap">
                                      เสีย {fmtNum(item.t600Qty)}
                                    </span>
                                  )}
                                </td>
                                <td className="px-4 py-2.5 whitespace-nowrap">
                                  {item.menuGroup
                                    ? <span className="inline-block px-2 py-0.5 bg-indigo-50 text-indigo-700 rounded-full text-[11px] font-medium">{item.menuGroup}</span>
                                    : <span className="text-slate-300">-</span>}
                                </td>
                                <td className="px-4 py-2.5 text-slate-400 max-w-[160px] truncate">{item.nameEng}</td>
                                <td className="px-4 py-2.5 text-right font-mono font-bold text-slate-800">{fmtNum(item.totalQty)}</td>
                                <td className="px-4 py-2.5 text-right font-mono text-amber-600">{fmtMoney(item.totalGross)}</td>
                                <td className="px-4 py-2.5 text-right font-mono text-rose-600">{fmtMoney(item.totalCost)}</td>
                                <td className={`px-4 py-2.5 text-right font-mono font-bold ${item.profit >= 0 ? 'text-emerald-600' : 'text-rose-700'}`}>{item.profit >= 0 ? '+' : ''}{fmtMoney(item.profit)}</td>
                              </tr>
                            ))}
                          </tbody>
                          <tfoot>
                            <tr className="bg-amber-50/60 border-t-2 border-amber-500 font-bold text-slate-800">
                              <td className="px-4 py-3" colSpan={3}>รวมทั้งหมด</td>
                              <td className="px-4 py-3 text-right font-mono">{fmtNum(filteredItemSummary.reduce((s, r) => s + r.totalQty, 0))}</td>
                              <td className="px-4 py-3 text-right font-mono text-amber-700">{fmtMoney(filteredItemSummary.reduce((s, r) => s + r.totalGross, 0))}</td>
                              <td className="px-4 py-3 text-right font-mono text-rose-700">{fmtMoney(filteredItemSummary.reduce((s, r) => s + r.totalCost, 0))}</td>
                              <td className="px-4 py-3 text-right font-mono text-emerald-700">{fmtMoney(filteredItemSummary.reduce((s, r) => s + r.profit, 0))}</td>
                            </tr>
                          </tfoot>
                        </table>
                      </div>
                    </div>


                  </>
                )}
              </div>
            )}
          </>
        )}


            </>
            )}
          </div>
        </main>
      </div>

      {/* เปลี่ยนรหัสผ่านของตัวเอง (ปุ่มท้ายแถบข้าง) */}
      {showChangePwd && <ChangePasswordModal onClose={() => setShowChangePwd(false)} />}

      {/* จำนวนบิลแยกตามสาขา + บิลที่มีเลขที่สมาชิก */}
      {/* ยอดใบเบิกจริงรายสาขา (กดจากการ์ดตอนดูทุกสาขา) → กดสาขาเพื่อดูใบเบิกทีละใบ */}
      {withdrawModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in" onClick={() => setWithdrawModalOpen(false)}>
          <div className="bg-white rounded-2xl w-full max-w-2xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden animate-scale-up" onClick={e => e.stopPropagation()}>
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between flex-shrink-0">
              <div>
                <h3 className="text-base font-bold flex items-center gap-2"><ClipboardList size={18} className="text-pink-400" /><span>ยอดใบเบิกจริง — แยกสาขา</span></h3>
                <p className="text-xs text-slate-400 mt-1">{loadedRange.start} ถึง {loadedRange.end} • กดสาขาเพื่อดูใบเบิกทีละใบ</p>
              </div>
              <button className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-all" onClick={() => setWithdrawModalOpen(false)}><X size={20} /></button>
            </div>
            <div className="flex-1 overflow-y-auto p-6">
              <div className="overflow-auto border border-slate-100 rounded-xl">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                      <th className="px-4 py-3">สาขา</th>
                      <th className="px-4 py-3 text-right">ยอดขายก่อน VAT</th>
                      <th className="px-4 py-3 text-right text-pink-600">ยอดใบเบิก</th>
                      <th className="px-4 py-3 text-right">% ของยอดขาย</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {[...branchCardStats.rows].filter(r => r.withdraw).sort((a, b) => b.withdraw - a.withdraw).map(r => (
                      <tr key={r.outletID} className="hover:bg-pink-50/50 cursor-pointer"
                        onClick={() => setWithdrawDrill({ code: (withdrawByOutlet[String(r.outletID)]?.code || r.name || '').toLowerCase(), outletId: String(r.outletID) })}>
                        <td className="px-4 py-2.5 font-semibold">{outletLabel(r.outletID)}</td>
                        <td className="px-4 py-2.5 text-right font-mono">{fmtMoney(r.beforeVat)}</td>
                        <td className="px-4 py-2.5 text-right font-mono text-pink-600 font-bold underline decoration-dotted underline-offset-4">{fmtMoney(r.withdraw)}</td>
                        <td className="px-4 py-2.5 text-right font-mono">{r.beforeVat > 0 ? `${r.withdrawPct.toFixed(1)}%` : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-pink-50 border-t-2 border-pink-500 font-bold">
                      <td className="px-4 py-3">รวมทั้งหมด</td>
                      <td className="px-4 py-3 text-right font-mono">{fmtMoney(branchCardStats.total.beforeVat)}</td>
                      <td className="px-4 py-3 text-right font-mono text-pink-700">{fmtMoney(branchCardStats.total.withdraw)}</td>
                      <td className="px-4 py-3 text-right font-mono">{(branchCardStats.total.withdrawPct || 0).toFixed(1)}%</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
      {withdrawDrill && (
        <CostDrillModal
          kind="food"
          code={withdrawDrill.code}
          outletId={withdrawDrill.outletId}
          start={loadedRange.start}
          end={loadedRange.end}
          onClose={() => setWithdrawDrill(null)}
        />
      )}

      {billsModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in" onClick={() => setBillsModalOpen(false)}>
          <div className="bg-white rounded-2xl w-full max-w-3xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden animate-scale-up" onClick={e => e.stopPropagation()}>
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between flex-shrink-0">
              <div>
                <h3 className="text-base font-bold flex items-center gap-2">
                  <Receipt size={18} className="text-amber-400" />
                  <span>จำนวนบิลแยกตามสาขา</span>
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  {selectedOutlet ? `สาขา ${outletLabel(selectedOutlet)}` : 'ทุกสาขา'} • {fmtNum(stats.count)} บิล •
                  {' '}บิลสมาชิก {fmtNum(stats.memberCount)} บิล
                  {stats.count > 0 && ` (${(stats.memberCount / stats.count * 100).toFixed(1)}%)`}
                </p>
              </div>
              <div className="flex items-center gap-1 flex-shrink-0">
                <button
                  onClick={() => exportDashModalXLSX('bills')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-300 hover:text-white hover:bg-slate-800 transition-all"
                  title="ส่งออก Excel (แยกสาขา)"
                >
                  <Download size={14} /> ส่งออก Excel
                </button>
                <button className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-all" onClick={() => setBillsModalOpen(false)}>
                  <X size={20} />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-6">
              {billBranchBreakdown.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 text-slate-400">
                  <HelpCircle size={48} className="text-slate-300 mb-4 stroke-[1.5]" />
                  <p className="text-sm">ไม่มีบิลในช่วงที่เลือก</p>
                </div>
              ) : (
                <div className="overflow-auto max-h-[55vh] border border-slate-100 rounded-xl">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="text-slate-500 font-bold">
                        <th className="px-4 py-3 text-slate-600 sticky top-0 bg-slate-50 z-20 border-b border-slate-200">สาขา</th>
                        <th className="px-4 py-3 text-slate-600 text-right sticky top-0 bg-slate-50 z-20 border-b border-slate-200">จำนวนบิล</th>
                        <th className="px-4 py-3 text-violet-600 text-right sticky top-0 bg-slate-50 z-20 border-b border-slate-200">บิลมีเลขที่สมาชิก</th>
                        <th className="px-4 py-3 text-violet-600 text-right sticky top-0 bg-slate-50 z-20 border-b border-slate-200">% สมาชิก</th>
                        <th className="px-4 py-3 text-slate-600 text-right sticky top-0 bg-slate-50 z-20 border-b border-slate-200">ยอดขาย (รวม VAT)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-slate-700">
                      {billBranchBreakdown.map(b => (
                        <tr key={b.outletID} className="hover:bg-slate-50/50">
                          <td className="px-4 py-2.5 font-semibold text-slate-800 whitespace-nowrap">{outletLabel(b.outletID)}</td>
                          <td className="px-4 py-2.5 text-right font-mono font-bold">{fmtNum(b.bills)}</td>
                          <td className="px-4 py-2.5 text-right font-mono text-violet-600 font-bold">{fmtNum(b.memberBills)}</td>
                          <td className="px-4 py-2.5 text-right font-mono text-violet-500">{b.memberPct.toFixed(1)}%</td>
                          <td className="px-4 py-2.5 text-right font-mono text-slate-500">{fmtMoney(b.gross)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-slate-100 border-t-2 border-slate-400 font-bold text-slate-800 sticky bottom-0">
                        <td className="px-4 py-3">รวมทั้งหมด</td>
                        <td className="px-4 py-3 text-right font-mono">{fmtNum(stats.count)}</td>
                        <td className="px-4 py-3 text-right font-mono text-violet-700">{fmtNum(stats.memberCount)}</td>
                        <td className="px-4 py-3 text-right font-mono text-violet-700">
                          {stats.count > 0 ? `${(stats.memberCount / stats.count * 100).toFixed(1)}%` : '-'}
                        </td>
                        <td className="px-4 py-3 text-right font-mono">{fmtMoney(stats.sumBill)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
              <p className="text-[11px] text-slate-400 mt-3">
                บิลสมาชิก = บิลที่มีเลขที่สมาชิก (MemberTel) บันทึกไว้ใน POS · ตัวเลขนี้ตัดโต๊ะ 600 และบิลยอดเหมาออกแล้ว เท่ากับที่ใช้คำนวณในแดชบอร์ด
              </p>
            </div>
          </div>
        </div>
      )}

      {/* BILL DETAILS MODAL */}
      {excludedModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in" onClick={() => setExcludedModalOpen(false)}>
          <div className="bg-white rounded-2xl w-full max-w-3xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden animate-scale-up" onClick={e => e.stopPropagation()}>
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between flex-shrink-0">
              <div>
                <h3 className="text-base font-bold flex items-center gap-2">
                  <Layers size={18} className="text-slate-400" />
                  <span>รายการที่ไม่นำมาคำนวณ (โต๊ะ 600 + ไอเทมเตรียม)</span>
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  {selectedOutlet ? `สาขา ${outletLabel(selectedOutlet)}` : 'ทุกสาขา'} • {excludedStats.lines.toLocaleString('th-TH')} รายการ • {fmtNum(excludedStats.totalQty)} ชิ้น
                </p>
              </div>
              <div className="flex items-center gap-1 flex-shrink-0">
                <button
                  onClick={() => exportDashModalXLSX('excluded', { name: 'รายไอเทมที่ไม่นับ', aoa: itemDetailAoa(excludedBreakdown, 'จำนวน', true) })}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-300 hover:text-white hover:bg-slate-800 transition-all"
                  title="ส่งออก Excel (แยกสาขา)"
                >
                  <Download size={14} /> ส่งออก Excel
                </button>
                <button className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-all" onClick={() => setExcludedModalOpen(false)}>
                  <X size={20} />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-6">
              {excludedBreakdown.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 text-slate-400">
                  <HelpCircle size={48} className="text-slate-300 mb-4 stroke-[1.5]" />
                  <p className="text-sm">ไม่มีรายการที่ถูกตัดออกในช่วงที่เลือก</p>
                </div>
              ) : (
                <div className="overflow-auto max-h-[55vh] border border-slate-100 rounded-xl">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="text-slate-500 font-bold">
                        <th className="px-4 py-3 text-slate-600 sticky top-0 bg-slate-50 z-20 border-b border-slate-200">เหตุผล</th>
                        <th className="px-4 py-3 text-slate-600 sticky top-0 bg-slate-50 z-20 border-b border-slate-200">รหัสไอเทม</th>
                        <th className="px-4 py-3 text-slate-600 sticky top-0 bg-slate-50 z-20 border-b border-slate-200">ชื่อรายการ</th>
                        <th className="px-4 py-3 text-slate-600 text-right sticky top-0 bg-slate-50 z-20 border-b border-slate-200">จำนวน</th>
                        <th className="px-4 py-3 text-slate-600 text-right sticky top-0 bg-slate-50 z-20 border-b border-slate-200">ต้นทุน/หน่วย</th>
                        <th className="px-4 py-3 text-rose-600 text-right sticky top-0 bg-slate-50 z-20 border-b border-slate-200">ต้นทุนรวม</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-slate-700">
                      {excludedBreakdown.map((c, i) => (
                        <tr key={i} className="hover:bg-slate-50/50">
                          <td className="px-4 py-2.5 font-semibold text-slate-600 whitespace-nowrap">{c.reason}</td>
                          <td className="px-4 py-2.5 font-mono text-slate-500">{c.itemCode}</td>
                          <td className="px-4 py-2.5 font-semibold text-slate-800">{c.name}</td>
                          <td className="px-4 py-2.5 text-right font-mono">{fmtNum(c.qty)}</td>
                          <td className="px-4 py-2.5 text-right font-mono text-slate-500">{fmtMoney(c.unitCost)}</td>
                          <td className="px-4 py-2.5 text-right font-mono text-rose-600 font-bold">{fmtMoney(c.totalCost)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-slate-100 border-t-2 border-slate-400 font-bold text-slate-800 sticky bottom-0">
                        <td className="px-4 py-3" colSpan={3}>รวมทั้งหมด</td>
                        <td className="px-4 py-3 text-right font-mono">{fmtNum(excludedStats.totalQty)}</td>
                        <td />
                        <td className="px-4 py-3 text-right font-mono text-rose-700">{fmtMoney(excludedStats.totalCost)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {dailyCostModal.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in" onClick={() => setDailyCostModal(m => ({ ...m, open: false }))}>
          <div className="bg-white rounded-2xl w-full max-w-3xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden animate-scale-up" onClick={e => e.stopPropagation()}>
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between flex-shrink-0">
              <div>
                <h3 className="text-base font-bold flex items-center gap-2">
                  <Layers size={18} className={dailyCostModal.type === 'prep' ? 'text-orange-400' : 'text-rose-400'} />
                  <span>{dailyCostModal.type === 'prep' ? 'ต้นทุนโต๊ะเตรียม(กก)' : 'ต้นทุนรวม'}</span>
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  {dailyCostModal.date} • {outletLabel(dailyCostModal.outletID)} • {dailyCostDetail.rows.length} รายการ
                </p>
              </div>
              <button className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-all" onClick={() => setDailyCostModal(m => ({ ...m, open: false }))}>
                <X size={20} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-6">
              {dailyCostDetail.rows.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 text-slate-400">
                  <HelpCircle size={48} className="text-slate-300 mb-4 stroke-[1.5]" />
                  <p className="text-sm">ไม่มีรายการในวันนี้</p>
                </div>
              ) : (
                <div className="overflow-auto max-h-[55vh] border border-slate-100 rounded-xl">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="text-slate-500 font-bold">
                        <th className="px-4 py-3 text-slate-600 sticky top-0 bg-slate-50 z-20 border-b border-slate-200">รหัสไอเทม</th>
                        <th className="px-4 py-3 text-slate-600 sticky top-0 bg-slate-50 z-20 border-b border-slate-200">ชื่อรายการ</th>
                        <th className="px-4 py-3 text-slate-600 text-right sticky top-0 bg-slate-50 z-20 border-b border-slate-200">จำนวน</th>
                        <th className="px-4 py-3 text-slate-600 text-right sticky top-0 bg-slate-50 z-20 border-b border-slate-200">ต้นทุน/หน่วย</th>
                        <th className={`px-4 py-3 text-right sticky top-0 bg-slate-50 z-20 border-b border-slate-200 ${dailyCostModal.type === 'prep' ? 'text-orange-600' : 'text-rose-600'}`}>ต้นทุนรวม</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-slate-700">
                      {dailyCostDetail.rows.map((c, i) => (
                        <tr key={i} className="hover:bg-slate-50/50">
                          <td className="px-4 py-2.5 font-mono text-slate-500">{c.itemCode}</td>
                          <td className="px-4 py-2.5 font-semibold text-slate-800">{c.name}</td>
                          <td className="px-4 py-2.5 text-right font-mono">{fmtNum(c.qty)}</td>
                          <td className="px-4 py-2.5 text-right font-mono text-slate-500">{fmtMoney(c.unitCost)}</td>
                          <td className={`px-4 py-2.5 text-right font-mono font-bold ${dailyCostModal.type === 'prep' ? 'text-orange-600' : 'text-rose-600'}`}>{fmtMoney(c.totalCost)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className={`border-t-2 font-bold text-slate-800 sticky bottom-0 ${dailyCostModal.type === 'prep' ? 'bg-orange-50 border-orange-500' : 'bg-rose-50 border-rose-500'}`}>
                        <td className="px-4 py-3" colSpan={2}>รวมทั้งหมด</td>
                        <td className="px-4 py-3 text-right font-mono">{fmtNum(dailyCostDetail.totalQty)}</td>
                        <td />
                        <td className={`px-4 py-3 text-right font-mono ${dailyCostModal.type === 'prep' ? 'text-orange-700' : 'text-rose-700'}`}>{fmtMoney(dailyCostDetail.totalCost)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {prepModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in" onClick={() => setPrepModalOpen(false)}>
          <div className="bg-white rounded-2xl w-full max-w-3xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden animate-scale-up" onClick={e => e.stopPropagation()}>
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between flex-shrink-0">
              <div>
                <h3 className="text-base font-bold flex items-center gap-2">
                  <Layers size={18} className="text-orange-400" />
                  <span>ต้นทุนโต๊ะเตรียม(กก)</span>
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  {selectedOutlet ? `สาขา ${outletLabel(selectedOutlet)}` : 'ทุกสาขา'} • {prepStats.lines.toLocaleString('th-TH')} รายการ • {fmtNum(prepStats.totalQty)} กก.{prepStats.humlaiLogs > 0 && ` + บันทึกการเตรียม HumLai ${fmtNum(prepStats.humlaiLogs)} ครั้ง (หน่วยตามรายการ)`}
                </p>
              </div>
              <div className="flex items-center gap-1 flex-shrink-0">
                <button
                  onClick={() => exportDashModalXLSX('prep', { name: 'รายไอเทมโต๊ะเตรียม', aoa: itemDetailAoa(prepBreakdown, 'จำนวน (กก.)') })}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-300 hover:text-white hover:bg-slate-800 transition-all"
                  title="ส่งออก Excel (แยกสาขา)"
                >
                  <Download size={14} /> ส่งออก Excel
                </button>
                <button className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-all" onClick={() => setPrepModalOpen(false)}>
                  <X size={20} />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-6">
              {prepBreakdown.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 text-slate-400">
                  <HelpCircle size={48} className="text-slate-300 mb-4 stroke-[1.5]" />
                  <p className="text-sm">ไม่มีรายการวัตถุดิบโต๊ะเตรียม(กก) หรือบันทึกการเตรียมของ HumLai ในช่วงที่เลือก</p>
                </div>
              ) : (
                <div className="overflow-auto max-h-[55vh] border border-slate-100 rounded-xl">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="text-slate-500 font-bold">
                        <th className="px-4 py-3 text-slate-600 sticky top-0 bg-slate-50 z-20 border-b border-slate-200">รหัสไอเทม</th>
                        <th className="px-4 py-3 text-slate-600 sticky top-0 bg-slate-50 z-20 border-b border-slate-200">ชื่อรายการ</th>
                        <th className="px-4 py-3 text-slate-600 text-right sticky top-0 bg-slate-50 z-20 border-b border-slate-200">จำนวน (กก.)</th>
                        <th className="px-4 py-3 text-slate-600 text-right sticky top-0 bg-slate-50 z-20 border-b border-slate-200">ต้นทุน/หน่วย</th>
                        <th className="px-4 py-3 text-orange-600 text-right sticky top-0 bg-slate-50 z-20 border-b border-slate-200">ต้นทุนรวม</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-slate-700">
                      {prepBreakdown.map((c, i) => (
                        <tr key={i} className="hover:bg-slate-50/50">
                          <td className="px-4 py-2.5 font-mono text-slate-500">{c.itemCode}</td>
                          <td className="px-4 py-2.5 font-semibold text-slate-800">
                            {c.name}
                            {c.humlai && <span className="ml-2 text-[10px] font-normal text-slate-400">{fmtNum(c.logs)} บันทึก</span>}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono">{fmtNum(c.qty)}</td>
                          <td className="px-4 py-2.5 text-right font-mono text-slate-500">{fmtMoney(c.unitCost)}</td>
                          <td className={`px-4 py-2.5 text-right font-mono font-bold ${c.humlai && c.totalCost === 0 ? 'text-slate-300' : 'text-orange-600'}`} title={c.humlai && c.totalCost === 0 ? 'ยังไม่มีต้นทุนของรหัสนี้ใน QC/RD' : undefined}>{fmtMoney(c.totalCost)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-orange-50 border-t-2 border-orange-500 font-bold text-slate-800 sticky bottom-0">
                        <td className="px-4 py-3" colSpan={2}>รวมทั้งหมด{prepStats.humlaiLogs > 0 && <span className="ml-1 text-[10px] font-normal text-slate-500">(จำนวนรวมเฉพาะ กก. — บันทึก HumLai หน่วยตามรายการ)</span>}</td>
                        <td className="px-4 py-3 text-right font-mono">{fmtNum(prepStats.totalQty)}</td>
                        <td />
                        <td className="px-4 py-3 text-right font-mono text-orange-700">{fmtMoney(prepStats.totalCost)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {costModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in" onClick={() => setCostModalOpen(false)}>
          <div className="bg-white rounded-2xl w-full max-w-3xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden animate-scale-up" onClick={e => e.stopPropagation()}>
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between flex-shrink-0">
              <div>
                <h3 className="text-base font-bold flex items-center gap-2">
                  <Layers size={18} className="text-rose-400" />
                  <span>รายละเอียดต้นทุน</span>
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  {selectedOutlet ? `สาขา ${outletLabel(selectedOutlet)}` : 'ทุกสาขา'} • {costBreakdown.length.toLocaleString('th-TH')} รายการที่มีต้นทุน
                </p>
              </div>
              <div className="flex items-center gap-1 flex-shrink-0">
                <button
                  onClick={() => exportDashModalXLSX('cost', { name: 'รายไอเทมต้นทุน', aoa: itemDetailAoa(costBreakdown) })}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-300 hover:text-white hover:bg-slate-800 transition-all"
                  title="ส่งออก Excel (แยกสาขา)"
                >
                  <Download size={14} /> ส่งออก Excel
                </button>
                <button className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-all" onClick={() => setCostModalOpen(false)}>
                  <X size={20} />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-6">
              {costBreakdown.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 text-slate-400">
                  <HelpCircle size={48} className="text-slate-300 mb-4 stroke-[1.5]" />
                  <p className="text-sm">ไม่มีข้อมูลต้นทุน</p>
                </div>
              ) : (
                <div className="overflow-auto max-h-[55vh] border border-slate-100 rounded-xl">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="text-slate-500 font-bold">
                        <th className="px-4 py-3 text-slate-600 sticky top-0 bg-slate-50 z-20 border-b border-slate-200">รหัสไอเทม</th>
                        <th className="px-4 py-3 text-slate-600 sticky top-0 bg-slate-50 z-20 border-b border-slate-200">ชื่อรายการ</th>
                        <th className="px-4 py-3 text-slate-600 text-right sticky top-0 bg-slate-50 z-20 border-b border-slate-200">จำนวน</th>
                        <th className="px-4 py-3 text-slate-600 text-right sticky top-0 bg-slate-50 z-20 border-b border-slate-200">ต้นทุน/หน่วย</th>
                        <th className="px-4 py-3 text-rose-600 text-right sticky top-0 bg-slate-50 z-20 border-b border-slate-200">ต้นทุนรวม</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-slate-700">
                      {costBreakdown.map((c, i) => (
                        <tr key={i} className="hover:bg-slate-50/50">
                          <td className="px-4 py-2.5 font-mono text-slate-500">{c.itemCode}</td>
                          <td className="px-4 py-2.5 font-semibold text-slate-800">{c.name}</td>
                          <td className="px-4 py-2.5 text-right font-mono">{fmtNum(c.qty)}</td>
                          <td className="px-4 py-2.5 text-right font-mono text-slate-500">{fmtMoney(c.unitCost)}</td>
                          <td className="px-4 py-2.5 text-right font-mono text-rose-600 font-bold">{fmtMoney(c.totalCost)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-rose-50 border-t-2 border-rose-500 font-bold text-slate-800 sticky bottom-0">
                        <td className="px-4 py-3" colSpan={2}>ต้นทุนรวมทั้งหมด</td>
                        <td className="px-4 py-3 text-right font-mono">{fmtNum(costBreakdown.reduce((s, c) => s + c.qty, 0))}</td>
                        <td />
                        <td className="px-4 py-3 text-right font-mono text-rose-700">{fmtMoney(stats.sumCost)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {modal.open && (
        // z-[60] สูงกว่า modal อื่น (z-50) เสมอ — กันซ้อนอยู่หลัง เวลาเปิดจาก modal อื่น
        // (เช่น "รายการบิลแยกตามประเภท") เพราะ modal นี้อาจถูกเปิดซ้อนจากหลายจุดในหน้า
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in" onClick={() => setModal(m => ({ ...m, open: false }))}>
          <div className="bg-white rounded-2xl w-full max-w-4xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden animate-scale-up" onClick={e => e.stopPropagation()}>
            {/* Modal Header */}
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between flex-shrink-0">
              <div>
                <h3 className="text-base font-bold flex items-center gap-2">
                  <ShoppingBag size={18} className="text-amber-400" />
                  <span>รายละเอียดรายการในบิล</span>
                </h3>
                <p className="text-xs text-slate-400 mt-1">เลขที่บิล Check ID: <span className="font-mono font-bold text-white bg-slate-800 px-2 py-0.5 rounded">{modal.checkID}</span></p>
              </div>
              <button className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-all" onClick={() => setModal(m => ({ ...m, open: false }))}>
                <X size={20} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-6">
              {modal.loading ? (
                <div className="flex flex-col items-center justify-center py-20 text-slate-400">
                  <div className="animate-spin rounded-full h-8 w-8 border-4 border-amber-500 border-t-transparent mb-4" />
                  <p className="text-sm">กำลังโหลดรายละเอียดบิล…</p>
                </div>
              ) : modal.error ? (
                <div className="p-4 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-sm flex items-center gap-2">
                  <XCircle size={18} />
                  <span>{modal.error}</span>
                </div>
              ) : modal.rows.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 text-slate-400">
                  <HelpCircle size={48} className="text-slate-300 mb-4 stroke-[1.5]" />
                  <p className="text-sm">ไม่พบรายละเอียดรายการในบิลเลขที่นี้</p>
                </div>
              ) : (
                <div className="overflow-auto max-h-[50vh] border border-slate-100 rounded-xl">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="text-slate-500 font-bold">
                        <th className="px-4 py-3 text-slate-600 sticky top-0 bg-slate-50 z-20 border-b border-slate-200">รหัสรายการ</th>
                        <th className="px-4 py-3 text-slate-600 sticky top-0 bg-slate-50 z-20 border-b border-slate-200">ชื่อรายการอาหาร</th>
                        <th className="px-4 py-3 text-slate-600 text-right sticky top-0 bg-slate-50 z-20 border-b border-slate-200">จำนวน</th>
                        <th className="px-4 py-3 text-slate-600 text-right sticky top-0 bg-slate-50 z-20 border-b border-slate-200">ราคาต่อหน่วย</th>
                        <th className="px-4 py-3 text-slate-600 text-right sticky top-0 bg-slate-50 z-20 border-b border-slate-200">ราคาก่อน Vat</th>
                        <th className="px-4 py-3 text-slate-600 text-right sticky top-0 bg-slate-50 z-20 border-b border-slate-200">ภาษี (Vat)</th>
                        <th className="px-4 py-3 text-slate-600 text-right sticky top-0 bg-slate-50 z-20 border-b border-slate-200">ราคารวม</th>
                        <th className="px-4 py-3 text-slate-600 text-right text-rose-600 sticky top-0 bg-slate-50 z-20 border-b border-slate-200">ต้นทุนรวม</th>
                        <th className="px-4 py-3 text-slate-600 text-right text-rose-600 sticky top-0 bg-slate-50 z-20 border-b border-slate-200">ต้นทุนต่อหน่วย</th>
                        <th className="px-4 py-3 text-slate-600 text-center sticky top-0 bg-slate-50 z-20 border-b border-slate-200">โต๊ะ</th>
                        <th className="px-4 py-3 text-slate-600 sticky top-0 bg-slate-50 z-20 border-b border-slate-200">เวลาที่สั่ง</th>
                        <th className="px-4 py-3 text-slate-600 sticky top-0 bg-slate-50 z-20 border-b border-slate-200">Void</th>
                        <th className="px-4 py-3 text-slate-600 sticky top-0 bg-slate-50 z-20 border-b border-slate-200 whitespace-nowrap">VoidTime</th>
                        <th className="px-4 py-3 text-slate-600 sticky top-0 bg-slate-50 z-20 border-b border-slate-200">VoidType</th>
                        <th className="px-4 py-3 text-slate-600 sticky top-0 bg-slate-50 z-20 border-b border-slate-200">เลขออเดอร์</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-slate-700">
                      {modal.rows.map((r, i) => {
                        const isVoided = r.void;
                        const qty = parseFloat(r.quantity) || 0;
                        const unitCost = costMap[r.itemCode] ?? 0;
                        const totalCost = unitCost * qty;
                        const lineVat = parseFloat(r.tax || 0);
                        const lineGross = parseFloat(r.grossPrice || 0);
                        const lineTotal = lineGross + lineVat;
                        return (
                          <tr key={i} className={`hover:bg-slate-50/50 transition-colors ${isVoided ? 'row-void bg-rose-50/10' : ''}`}>
                            <td className="px-4 py-2.5 font-mono text-slate-500">{r.itemCode || '-'}</td>
                            <td className="px-4 py-2.5 font-semibold text-slate-800">{r.nameThai || '-'}</td>
                            <td className="px-4 py-2.5 text-right font-mono">{fmtNum(r.quantity)}</td>
                            <td className="px-4 py-2.5 text-right font-mono text-slate-500">{fmtMoney(r.unitPrice)}</td>
                            <td className="px-4 py-2.5 text-right font-mono text-emerald-600 font-semibold">{fmtMoney(lineGross)}</td>
                            <td className="px-4 py-2.5 text-right font-mono text-slate-400">{fmtMoney(lineVat)}</td>
                            <td className="px-4 py-2.5 text-right font-mono text-amber-600 font-bold">{fmtMoney(lineTotal)}</td>
                            <td className="px-4 py-2.5 text-right font-mono text-rose-600 font-semibold">{fmtMoney(totalCost)}</td>
                            <td className="px-4 py-2.5 text-right font-mono text-rose-500/80">{fmtMoney(unitCost)}</td>
                            <td className="px-4 py-2.5 text-center font-mono">{r.tableID || '-'}</td>
                            <td className="px-4 py-2.5 text-slate-400 whitespace-nowrap">{r.prtOrdTime || '-'}</td>
                            <td className="px-4 py-2.5">
                              {isVoided ? (
                                <span className="flex items-center gap-1 text-rose-600 font-semibold">
                                  <XCircle size={12} />
                                  <span>ยกเลิก</span>
                                </span>
                              ) : (
                                <span className="flex items-center gap-1 text-emerald-600 font-semibold">
                                  <CheckCircle size={12} />
                                  <span>ปกติ</span>
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-2.5 text-slate-400 whitespace-nowrap font-mono">{r.voidTime || '-'}</td>
                            <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap">{r.voidType || '-'}</td>
                            <td className="px-4 py-2.5 font-mono text-slate-400">{r.orderID || '-'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      {(() => {
                        const totalQty = modal.rows.reduce((s, r) => s + (r.billVoided ? 0 : parseFloat(r.quantity) || 0), 0);
                        // บิล HumLai ที่ยกเลิกทั้งบิล (billVoided) — แถวรวมเป็น 0 รายการยังแสดงขีดฆ่าให้เห็น
                        const totalGross = modal.rows.reduce((s, r) => s + (r.billVoided ? 0 : parseFloat(r.grossPrice) || 0), 0);
                        const totalVat = modal.rows.reduce((s, r) => s + (r.billVoided ? 0 : parseFloat(r.tax) || 0), 0);
                        const totalCombined = totalGross + totalVat;
                        const totalCost = modal.rows.reduce((sum, r) => {
                          if (r.void) return sum;
                          const qty = parseFloat(r.quantity) || 0;
                          const unitCost = costMap[r.itemCode] ?? 0;
                          return sum + (unitCost * qty);
                        }, 0);
                        const profit = totalGross - totalCost;

                        return (
                          <>
                            {/* Total row */}
                            <tr className="bg-amber-50/50 border-t-2 border-amber-500 font-bold text-slate-800">
                              <td className="px-4 py-3" colSpan={2}>ยอดรวมทั้งหมด</td>
                              <td className="px-4 py-3 text-right font-mono">{fmtNum(totalQty)}</td>
                              <td />
                              <td className="px-4 py-3 text-right font-mono text-emerald-700">{fmtMoney(totalGross)}</td>
                              <td className="px-4 py-3 text-right font-mono text-slate-500">{fmtMoney(totalVat)}</td>
                              <td className="px-4 py-3 text-right font-mono text-amber-700">{fmtMoney(totalCombined)}</td>
                              <td className="px-4 py-3 text-right font-mono text-rose-700">{fmtMoney(totalCost)}</td>
                              <td />
                              <td colSpan={6} />
                            </tr>
                            {/* Profit row */}
                            <tr className="bg-emerald-50 border-t border-emerald-200 font-bold text-slate-800">
                              <td className="px-4 py-3 text-slate-700" colSpan={2}>กำไร / ขาดทุนสุทธิ (ของบิลนี้)</td>
                              <td colSpan={2} />
                              <td className="px-4 py-3 text-right font-mono text-emerald-700">{fmtMoney(totalGross)}</td>
                              <td />
                              <td />
                              <td className="px-4 py-3 text-right font-mono text-rose-700">{fmtMoney(totalCost)}</td>
                              <td className="px-4 py-3 text-right font-mono font-bold" colSpan={2}>
                                <span className={profit >= 0 ? 'text-emerald-600' : 'text-rose-600'}>
                                  {profit >= 0 ? '+' : ''}{fmtMoney(profit)}
                                </span>
                              </td>
                              <td colSpan={5} />
                            </tr>
                          </>
                        );
                      })()}
                    </tfoot>
                  </table>
                </div>
              )}

              {/* ยอดตามประเภทการชำระเงิน (ของบิลนี้) */}
              {!modal.loading && !modal.error && modal.rows.length > 0 && (() => {
                const billSale = salesRaw.find(s => String(s.checkID) === String(modal.checkID));
                const payments = billPaymentBreakdown(billSale);
                if (!payments.length) return null;
                const totalPaid = payments.reduce((s, p) => s + p.amount, 0);
                return (
                  <div className="mt-5 border border-slate-200 rounded-xl overflow-hidden">
                    <div className="px-4 py-2.5 bg-slate-100 border-b border-slate-200 flex items-center gap-2">
                      <CreditCard size={15} className="text-slate-500" />
                      <span className="text-xs font-bold text-slate-700">ยอดตามประเภทการชำระเงิน</span>
                    </div>
                    <table className="w-full text-xs">
                      <tbody className="divide-y divide-slate-100">
                        {payments.map((p, i) => (
                          <tr key={i} className="text-slate-700">
                            <td className="px-4 py-2 font-medium">{p.label}</td>
                            <td className="px-4 py-2 text-right font-mono font-semibold text-slate-800">{fmtMoney(p.amount)}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="bg-amber-50/60 border-t-2 border-amber-400 font-bold text-slate-800">
                          <td className="px-4 py-2.5">รวมยอดชำระ</td>
                          <td className="px-4 py-2.5 text-right font-mono text-amber-700">{fmtMoney(totalPaid)}</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                );
              })()}
            </div>

            {/* Modal Footer */}
            <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex flex-col md:flex-row items-center justify-between gap-4 flex-shrink-0">
              <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 text-xs w-full md:w-auto">
                <span className="text-slate-400 font-medium">พบทั้งหมด {!modal.loading && !modal.error ? modal.rows.length : 0} รายการอาหาร</span>
                {!modal.loading && !modal.error && modal.rows.length > 0 && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 bg-white px-3.5 py-2 rounded-xl border border-slate-200/80 shadow-sm text-[11px]">
                    <span className="text-slate-500 font-bold">สรุปบิลนี้:</span>
                    <span className="text-emerald-600 font-bold">รายรับ: {fmtMoney(modal.rows.reduce((sum, r) => sum + (r.void ? 0 : parseFloat(r.grossPrice) || 0), 0))}</span>
                    <span className="text-slate-300">|</span>
                    <span className="text-rose-600 font-bold">ต้นทุน: {fmtMoney(modal.rows.reduce((sum, r) => {
                      if (r.void) return sum;
                      const qty = parseFloat(r.quantity) || 0;
                      const unitCost = costMap[r.itemCode] ?? 0;
                      return sum + (unitCost * qty);
                    }, 0))}</span>
                    <span className="text-slate-300">|</span>
                    {(() => {
                      const sales = modal.rows.reduce((sum, r) => sum + (r.void ? 0 : parseFloat(r.grossPrice) || 0), 0);
                      const cost = modal.rows.reduce((sum, r) => {
                        if (r.void) return sum;
                        const qty = parseFloat(r.quantity) || 0;
                        const unitCost = costMap[r.itemCode] ?? 0;
                        return sum + (unitCost * qty);
                      }, 0);
                      const profit = sales - cost;
                      return (
                        <span className={`font-bold ${profit >= 0 ? 'text-amber-600' : 'text-rose-600'}`}>
                          กำไร/ขาดทุน: {profit >= 0 ? '+' : ''}{fmtMoney(profit)}
                        </span>
                      );
                    })()}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-2 self-end md:self-auto">
                <button
                  onClick={exportBillXLSX}
                  disabled={modal.loading || !!modal.error || modal.rows.length === 0}
                  className="border border-emerald-200 hover:bg-emerald-50 disabled:bg-slate-50 disabled:border-slate-100 disabled:text-slate-400 text-emerald-700 font-semibold text-xs px-4 py-2 rounded-xl transition-all flex items-center gap-2"
                >
                  <Download size={14} />
                  <span>Export Excel</span>
                </button>
                <button
                  onClick={() => setModal(m => ({ ...m, open: false }))}
                  className="bg-slate-800 hover:bg-slate-900 text-white font-semibold text-xs px-5 py-2 rounded-xl transition-all"
                >
                  ปิดหน้าต่าง
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ITEM BRANCH BREAKDOWN MODAL */}
      {selectedItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in" onClick={() => setSelectedItem(null)}>
          <div className="bg-white rounded-2xl w-full max-w-4xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden animate-scale-up" onClick={e => e.stopPropagation()}>
            {/* Modal Header */}
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between flex-shrink-0">
              <div>
                <h3 className="text-base font-bold flex items-center gap-2">
                  <Building2 size={18} className="text-amber-400" />
                  <span>จำนวนการใช้งานแยกตามสาขา</span>
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  รายการอาหาร: <span className="font-semibold text-white bg-slate-800 px-2 py-0.5 rounded mr-2">{selectedItem.nameThai}</span>
                  รหัสไอเทม: <span className="font-mono font-bold text-white bg-slate-800 px-2 py-0.5 rounded">{selectedItem.itemCode}</span>
                </p>
              </div>
              <button className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-all" onClick={() => setSelectedItem(null)}>
                <X size={20} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-6">
              <div className="overflow-auto border border-slate-100 rounded-xl">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200">
                      <th className="px-5 py-3 text-slate-600 sticky top-0 bg-slate-50 z-10 border-b border-slate-200 font-bold">สาขา</th>
                      <th className="px-5 py-3 text-slate-600 text-right sticky top-0 bg-slate-50 z-10 border-b border-slate-200 font-bold">จำนวน (ชิ้น)</th>
                      <th className="px-5 py-3 text-slate-600 text-right sticky top-0 bg-slate-50 z-10 border-b border-slate-200 font-bold">มูลค่ารวม</th>
                      <th className="px-5 py-3 text-slate-600 text-right text-rose-600 sticky top-0 bg-slate-50 z-10 border-b border-slate-200 font-bold">ต้นทุน</th>
                      <th className="px-5 py-3 text-slate-600 text-right sticky top-0 bg-slate-50 z-10 border-b border-slate-200 font-bold">กำไร</th>
                      <th className="px-5 py-3 text-slate-600 sticky top-0 bg-slate-50 z-10 border-b border-slate-200 font-bold">สัดส่วน (%)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {(() => {
                      const totalAllQty = itemBranchData.reduce((s, b) => s + b.totalQty, 0);
                      return itemBranchData.map((branch, i) => (
                        <tr key={branch.outletID} className={`hover:bg-slate-50/50 transition-colors ${i % 2 === 0 ? 'bg-white' : 'bg-slate-50/50'}`}>
                          <td className="px-5 py-3 font-semibold text-slate-800">{branch.name}</td>
                          <td className="px-5 py-3 text-right font-mono font-bold text-amber-700">{fmtNum(branch.totalQty)}</td>
                          <td className="px-5 py-3 text-right font-mono text-slate-700">{fmtMoney(branch.totalGross)}</td>
                          <td className="px-5 py-3 text-right font-mono text-rose-600">{fmtMoney(branch.totalCost)}</td>
                          <td className={`px-5 py-3 text-right font-mono font-bold ${branch.profit >= 0 ? 'text-emerald-600' : 'text-rose-700'}`}>
                            {branch.profit >= 0 ? '+' : ''}{fmtMoney(branch.profit)}
                          </td>
                          <td className="px-5 py-3 whitespace-nowrap">
                            <div className="flex items-center gap-2 min-w-[120px]">
                              <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                                <div className="h-full bg-amber-500 rounded-full transition-all" style={{ width: `${(branch.totalQty / (itemBranchData[0]?.totalQty || 1)) * 100}%` }} />
                              </div>
                              <span className="text-slate-500 font-mono w-10 text-right">
                                {totalAllQty > 0 ? ((branch.totalQty / totalAllQty) * 100).toFixed(1) : '0.0'}%
                              </span>
                            </div>
                          </td>
                        </tr>
                      ));
                    })()}
                  </tbody>
                  <tfoot>
                    <tr className="bg-amber-50/60 border-t-2 border-amber-500 font-bold text-slate-800">
                      <td className="px-5 py-3">รวมทั้งหมด</td>
                      <td className="px-5 py-3 text-right font-mono text-amber-700">{fmtNum(itemBranchData.reduce((s, b) => s + b.totalQty, 0))}</td>
                      <td className="px-5 py-3 text-right font-mono">{fmtMoney(itemBranchData.reduce((s, b) => s + b.totalGross, 0))}</td>
                      <td className="px-5 py-3 text-right font-mono text-rose-700">{fmtMoney(itemBranchData.reduce((s, b) => s + b.totalCost, 0))}</td>
                      <td className="px-5 py-3 text-right font-mono text-emerald-700">{fmtMoney(itemBranchData.reduce((s, b) => s + b.profit, 0))}</td>
                      <td className="px-5 py-3 text-slate-500 text-xs">100%</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex items-center justify-between flex-shrink-0">
              <span className="text-xs text-slate-400 font-medium">ทั้งหมด {itemBranchData.length} สาขาที่มีการใช้งาน</span>
              <button 
                onClick={() => setSelectedItem(null)}
                className="bg-slate-800 hover:bg-slate-900 text-white font-semibold text-xs px-5 py-2 rounded-xl transition-all"
              >
                ปิดหน้าต่าง
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DAILY BILLS LIST MODAL */}
      {showDailyBillsModal.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in" onClick={() => setShowDailyBillsModal(prev => ({ ...prev, open: false }))}>
          <div className="bg-white rounded-2xl w-full max-w-4xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden animate-scale-up" onClick={e => e.stopPropagation()}>
            {/* Modal Header */}
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between flex-shrink-0">
              <div>
                <h3 className="text-base font-bold flex items-center gap-2">
                  <ShoppingBag size={18} className="text-amber-400" />
                  <span>รายการบิลแยกตามประเภท</span>
                </h3>
                <p className="text-xs text-slate-400 mt-1">{showDailyBillsModal.title}</p>
              </div>
              <button className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-all" onClick={() => setShowDailyBillsModal(prev => ({ ...prev, open: false }))}>
                <X size={20} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-6">
              <div className="overflow-auto border border-slate-100 rounded-xl">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200">
                      <th className="px-5 py-3 text-slate-600 font-bold w-20">ตัวช่วย</th>
                      <th className="px-5 py-3 text-slate-600 font-bold">เวลา</th>
                      <th className="px-5 py-3 text-slate-600 font-bold">Check ID</th>
                      <th className="px-5 py-3 text-slate-600 font-bold text-right">ยอดรวมบิล (Gross)</th>
                      <th className="px-5 py-3 text-slate-600 font-bold text-right text-rose-600">ต้นทุนรวม</th>
                      <th className="px-5 py-3 text-slate-600 font-bold">ประเภทชำระ</th>
                      <th className="px-5 py-3 text-slate-600 font-bold">เลขที่สมาชิก</th>
                      <th className="px-5 py-3 text-slate-600 font-bold">Void</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {showDailyBillsModal.bills.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="px-5 py-8 text-center text-slate-400">ไม่พบรายการบิล</td>
                      </tr>
                    ) : (
                      showDailyBillsModal.bills.map((row, i) => (
                        <tr key={i} className={`transition-colors ${row.voidCount > 0 ? 'bg-rose-50 hover:bg-rose-100/70' : (i % 2 === 0 ? 'bg-white hover:bg-slate-50/50' : 'bg-slate-50/50 hover:bg-slate-100/50')}`}>
                          <td className="px-5 py-2.5">
                            <button
                              onClick={() => {
                                openDetail(row);
                              }}
                              className="flex items-center gap-1 px-2.5 py-1 border border-amber-200 hover:bg-amber-50 text-amber-700 font-semibold rounded-lg text-[10px] transition-colors"
                            >
                              <Eye size={12} />
                              <span>ดูบิล</span>
                            </button>
                          </td>
                          <td className="px-5 py-2.5 whitespace-nowrap">{row.startTime || row.postTime || '-'}</td>
                          <td className="px-5 py-2.5 font-mono whitespace-nowrap font-semibold text-slate-900">{row.checkID}</td>
                          <td className="px-5 py-2.5 text-right font-mono font-bold text-amber-700">{fmtMoney(row.billTotal)}</td>
                          <td className="px-5 py-2.5 text-right font-mono text-rose-600 font-bold">{fmtMoney(row.billCost)}</td>
                          <td className="px-5 py-2.5 whitespace-nowrap">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              String(row.paidType).toLowerCase().includes('cash') || String(row.paidType).includes('สด')
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-amber-50 text-amber-700'
                            }`}>
                              {row.paidType || '-'}
                            </span>
                          </td>
                          <td className="px-5 py-2.5 font-mono text-slate-600">{row.memberTel || '-'}</td>
                          <td className="px-5 py-2.5 whitespace-nowrap">
                            {row.voidCount > 0 ? (
                              <div className="flex flex-col gap-0.5">
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700 w-fit">
                                  <XCircle size={11} />
                                  <span>Void ({row.voidCount})</span>
                                </span>
                                {row.voidTypes && <span className="text-[10px] text-rose-600 font-medium">{row.voidTypes}</span>}
                              </div>
                            ) : <span className="text-slate-300">-</span>}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                  <tfoot>
                    <tr className="bg-amber-50/60 border-t-2 border-amber-500 font-bold text-slate-800">
                      <td className="px-5 py-3" colSpan={3}>รวมทั้งหมด</td>
                      <td className="px-5 py-3 text-right font-mono text-amber-700">{fmtMoney(showDailyBillsModal.bills.reduce((s, b) => s + (parseFloat(b.billTotal) || 0), 0))}</td>
                      <td className="px-5 py-3 text-right font-mono text-rose-700">{fmtMoney(showDailyBillsModal.bills.reduce((s, b) => s + (parseFloat(b.billCost) || 0), 0))}</td>
                      <td colSpan={3} />
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex items-center justify-between flex-shrink-0">
              <span className="text-xs text-slate-400 font-medium">ทั้งหมด {showDailyBillsModal.bills.length} บิล</span>
              <button 
                onClick={() => setShowDailyBillsModal(prev => ({ ...prev, open: false }))}
                className="bg-slate-800 hover:bg-slate-900 text-white font-semibold text-xs px-5 py-2 rounded-xl transition-all"
              >
                ปิดหน้าต่าง
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: สาเหตุที่ Total Sales != Gross Sales */}
      {showTotalDiffModal.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in" onClick={() => setShowTotalDiffModal(prev => ({ ...prev, open: false }))}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[85vh] flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
            {/* Header */}
            <div className="px-6 py-4 bg-gradient-to-r from-rose-600 to-rose-500 text-white flex items-start justify-between flex-shrink-0">
              <div>
                <div className="flex items-center gap-2">
                  <AlertTriangle size={18} />
                  <h3 className="text-base font-bold">สาเหตุที่ Total Sales ไม่เท่ากับ Gross Sales</h3>
                </div>
                <p className="text-xs text-rose-100 mt-1">สาขา {outletLabel(showTotalDiffModal.outletID)} • วันที่ {showTotalDiffModal.date}</p>
              </div>
              <button className="text-rose-100 hover:text-white p-1 rounded-lg hover:bg-rose-700/40 transition-all" onClick={() => setShowTotalDiffModal(prev => ({ ...prev, open: false }))}>
                <X size={18} />
              </button>
            </div>

            {/* Summary */}
            <div className="px-6 py-4 grid grid-cols-3 gap-3 border-b border-slate-100 flex-shrink-0">
              <div className="bg-amber-50 rounded-xl px-4 py-3">
                <p className="text-[10px] text-amber-700 font-semibold">Gross Sales</p>
                <p className="text-sm font-bold font-mono text-amber-800">{fmtMoney(showTotalDiffModal.gross)}</p>
              </div>
              <div className="bg-slate-50 rounded-xl px-4 py-3">
                <p className="text-[10px] text-slate-500 font-semibold">Total Sales</p>
                <p className="text-sm font-bold font-mono text-slate-700">{fmtMoney(showTotalDiffModal.total)}</p>
              </div>
              <div className="bg-rose-50 rounded-xl px-4 py-3">
                <p className="text-[10px] text-rose-600 font-semibold">ส่วนต่าง (Gross − Total)</p>
                <p className="text-sm font-bold font-mono text-rose-700">{fmtMoney(showTotalDiffModal.diff)}</p>
              </div>
            </div>

            {/* Issues */}
            <div className="overflow-auto px-2 py-2">
              {showTotalDiffModal.issues.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 text-slate-400">
                  <HelpCircle size={40} className="mb-3 stroke-[1.5]" />
                  <p className="text-sm">ไม่พบบิลที่ผิดปกติแบบรายใบ — ส่วนต่างอาจมาจากการปัดเศษ/ภาษี</p>
                </div>
              ) : (
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-slate-400 border-b border-slate-100">
                      <th className="px-3 py-2 text-left font-semibold">เลขที่บิล</th>
                      <th className="px-3 py-2 text-center font-semibold">โต๊ะ</th>
                      <th className="px-3 py-2 text-left font-semibold">ช่องทาง</th>
                      <th className="px-3 py-2 text-right font-semibold">ยอดบิล</th>
                      <th className="px-3 py-2 text-right font-semibold">ยอดที่นับ</th>
                      <th className="px-3 py-2 text-left font-semibold">สาเหตุ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-50">
                    {showTotalDiffModal.issues.map((it, i) => (
                      <tr key={i} className="hover:bg-rose-50/40">
                        <td className="px-3 py-2 font-mono text-slate-700">{it.r.checkID}</td>
                        <td className="px-3 py-2 text-center font-mono text-slate-500">{it.r.tableID ?? '-'}</td>
                        <td className="px-3 py-2 text-slate-600">{it.r.paidType || '-'}</td>
                        <td className="px-3 py-2 text-right font-mono text-amber-700">{fmtMoney(it.bt)}</td>
                        <td className="px-3 py-2 text-right font-mono text-slate-600">{fmtMoney(it.counted)}</td>
                        <td className="px-3 py-2 text-rose-600">{it.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            {/* Footer */}
            <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex items-center justify-between flex-shrink-0 mt-auto">
              <span className="text-xs text-slate-400 font-medium">พบ {showTotalDiffModal.issues.length} บิลที่เกี่ยวข้อง</span>
              <button
                onClick={() => setShowTotalDiffModal(prev => ({ ...prev, open: false }))}
                className="bg-slate-800 hover:bg-slate-900 text-white font-semibold text-xs px-5 py-2 rounded-xl transition-all"
              >
                ปิดหน้าต่าง
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
