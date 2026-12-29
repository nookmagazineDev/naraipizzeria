// ════════════════════════════════════════════════════════════
//  แพลนสั่งของ · ปิดรอบสิ้นเดือน · ค่าใช้จ่ายอื่นๆ · พนักงาน บน SQL Server
//  ฐานข้อมูล InventoryNarai (ตัวเดียวกับ QC/RD และหน้านับสต๊อก)
//  โครงตารางอยู่ใน docs/schema-sheets.sql
//
//  ไฟล์นี้คือฝั่ง "เปิดเป็น endpoint" ของข้อมูลที่ย้ายออกจาก Google Sheets รอบที่สอง
//  ทุก action ที่หน้าเว็บเคยยิงไป Apps Script มีครบที่นี่ ชื่อและรูปแบบ payload เหมือนเดิม
//    saveOtherExpense · bulkImport · deleteExpenseByMonth · saveEmployee
//
//  endpoint
//    GET  /sheets/ping                     เช็กว่าต่อฐานได้ไหม + ตารางครบไหม + เขียนได้ไหม
//    GET  /sheets/plan                     แพลนสั่งของทั้งหมด
//    GET  /sheets/closing?branch=crm       ยอดยกมาล่าสุดของสาขานั้น
//    GET  /sheets/expense-ref              รหัสค่าใช้จ่าย (ประเภท/สาขา/รหัส)
//    GET  /sheets/expense                  ค่าใช้จ่ายที่บันทึกแล้วทั้งหมด
//    GET  /sheets/employee                 รายชื่อพนักงาน
//    GET  /sheets/branch                   ทะเบียนสาขา (dbo.hr_branch)
//    GET  /sheets/branch-alias             รหัสพ้องสาขา (dbo.hr_branch_alias)
//    GET  /sheets/order-shop               ร้านของระบบเบิกของ (dbo.order_shop) อ่านอย่างเดียว
//    GET  /sheets/branch-user              login ของสาขา (narai_hr.dbo.hr_user — คนละฐาน)
//    GET  /sheets/stock-items?branch=crm   หน้านับสต๊อก: ยอดนับ/ยอดยกมา/ใบเบิกล่าสุดของสาขานั้น
//    GET  /sheets/stock-total?endDate=     ยอดคงเหลือรวมทุกสาขา (ไม่ระบุวัน = ล่าสุด)
//    GET  /sheets/food-cost?start=&end=&branch=&aliases=  สต๊อกยกมา/คงเหลือ + รายจ่าย Supplier ทุกสาขา (หน้าต้นทุนใบเบิกสาขา)
//    GET  /sheets/month-end-summary        สรุปรายสาขา: ปิดยอดรอบล่าสุดถึงวันไหน กี่รายการ มูลค่าเท่าไหร่
//    GET  /sheets/month-end?month=&branch=&limit= แถวปิดรอบเดือนจาก dbo.stock_month_end (ไม่ระบุเดือน = เดือนล่าสุด)
//    GET  /sheets/month-end-months         เดือนที่มีข้อมูลปิดรอบ ('YYYY-MM' ใหม่ก่อน)
//    GET  /sheets/uniform-branch?limit=    ยูนิฟอร์มของสาขา (dbo.UniformBranch) ครบทุกคอลัมน์ ใหม่ก่อน
//    GET  /sheets/uniform-request?limit=   ใบขอเบิกยูนิฟอร์มของสาขา (dbo.stock_request เฉพาะไอเทมยูนิฟอร์ม)
//    GET  /sheets/plan-cancelled           ใบเบิกที่สาขากดยกเลิก (dbo.store_cancelled_doc) หน้าแพลนสินค้าใช้ตัดออก
//    GET  /sheets/plan-done                วันที่ส่งที่แพลนไปแล้ว (dbo.plan_done_date)
//    GET  /sheets/plan-item                ทะเบียนไอเทมหมวดแพลน (dbo.plan_item)
//    GET  /sheets/scan-edit?start=&end=    เวลาสแกนนิ้วที่แก้ด้วยมือ (แถวล่าสุดของแต่ละช่อง)
//    GET  /sheets/scan-edit-history?date=&emp=   ประวัติการแก้ของคนหนึ่งในวันหนึ่ง
//    GET  /sheets/chicken-plan-setting?outlet=   ค่าตั้งแพลนเตรียมข้าวมันไก่ (dbo.chicken_plan_setting)
//    GET  /sheets/purchase?view=...         ใบสั่งซื้อ PO/บริษัทผู้ขาย/ราคาซื้อ (dbo.po_*) — ต้องมี x-api-key แม้แค่อ่าน
//    GET  /sheets/store-po?view=...         ใบ PO ที่เปิดแล้ว/ใบรับของ ให้เว็บสโตร์ (narai-storefct) — กุญแจ x-store-key
//    POST /sheets/store-po { action, ... }  saveReceipt · voidReceipt · setPoStoreQty · saveStockCount (กุญแจเดียวกัน ทำได้แค่นี้)
//    POST /sheets/save   { action, ... }   เขียน (ต้องมี header x-api-key)
//                                          action: saveOtherExpense · bulkImport ·
//                                          deleteExpenseByMonth · saveEmployee · saveScanEdit ·
//                                          saveBranch · deleteBranch · setUniformRequestStatus ·
//                                          saveChickenPlanSettings · savePlanItems · deletePlanItem ·
//                                          createPlanItemTable · savePlanDone · removePlanDone ·
//                                          savePo · stepPo · savePoVendor · importPoVendors ·
//                                          savePoItemSources · savePoSetting · checkReceipt ·
//                                          savePoPlace · stepPoPlace
//
//  ⚠️ เขียนได้ต้องตั้ง env SHEETS_WRITE_KEY (หรือใช้ QCRD_WRITE_KEY เดิมก็ได้) บนเครื่องโฮสต์
//     แล้วตั้งค่าเดียวกันบน Vercel — ไม่ตั้ง = ปิดการเขียนไว้ (อ่านได้อย่างเดียว)
//     API ตัวนี้เปิดออกเน็ตผ่าน tunnel ถ้าปล่อยให้เขียนได้โดยไม่มีกุญแจ ใครก็แก้ข้อมูลได้
//
//  ใช้ pool ตัวเดียวกับ /qcrd/* (require('./qcrd-db')) เพราะเป็นฐานเดียวกันเป๊ะ
//  ไม่ต้องต่อซ้ำสองครั้ง และไม่ต้องตั้ง env ชุดที่สองให้สับสน
// ════════════════════════════════════════════════════════════
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const express = require('express');
const { q, withTx } = require('./qcrd-db');
const { humlaiQuery } = require('./humlai-db'); // ยอดนับสต๊อกของสาขา HumLai (lib/humlaiStockSql.mjs)

// ตรรกะทั้งหมด (คิดจำนวน/ผลรวมค่าใช้จ่าย, คัดยอดปิดรอบล่าสุด, แก้เฉพาะฟิลด์ที่ส่งมา)
// อยู่ใน lib/sheetsSql.mjs เพื่อให้ฝั่ง Vercel ที่ต่อ SQL ตรงใช้ตรรกะชุดเดียวกันเป๊ะ
// โหลดแบบ dynamic import เพราะไฟล์นั้นเป็น ESM ส่วนไฟล์นี้เป็น CommonJS
let corePromise = null;
function getCore() {
  if (!corePromise) {
    corePromise = import('../lib/sheetsSql.mjs')
      .then(m => m.createSheets({ q }))
      .catch(err => { corePromise = null; throw err; });
  }
  return corePromise;
}

// ทะเบียนสาขา (dbo.hr_branch) อยู่ฐานเดียวกัน — ตรรกะอยู่ใน lib/branchSql.mjs
// หน้า HR > จัดการสาขา อ่าน/เขียนผ่านทางนี้เมื่อ Vercel ต่อ SQL ตรงไม่ติด (ซึ่งเป็นปกติที่ร้าน)
let branchPromise = null;
function getBranches() {
  if (!branchPromise) {
    branchPromise = import('../lib/branchSql.mjs')
      .then(m => m.createBranches({ q }))
      .catch(err => { branchPromise = null; throw err; });
  }
  return branchPromise;
}

// login ของสาขา (narai_hr.dbo.hr_user) — คนละฐาน แต่อยู่บนอินสแตนซ์เดียวกับ InventoryNarai
// จึงใช้คอนเนกชันเดิมยิงด้วยชื่อสามท่อนได้ ต้องให้สิทธิ์ข้ามฐานก่อน (docs/grant-hr-user.sql)
// หน้า HR > login สาขา ของแดชบอร์ดออฟฟิศอ่าน/เขียนผ่านทางนี้ — Vercel ต่อฐานนั้นตรงไม่ได้
let branchUserPromise = null;
function getBranchUsers() {
  if (!branchUserPromise) {
    branchUserPromise = import('../lib/branchUserSql.mjs')
      .then(m => m.createBranchUsers({ q }))
      .catch(err => { branchUserPromise = null; throw err; });
  }
  return branchUserPromise;
}

// หน้านับสต๊อกและขอเบิก (dbo.stock_count/stock_balance/stock_request) — ตรรกะอยู่ใน lib/stockCountSql.mjs
// ฝั่งสาขาย้ายไปอ่าน-เขียนบน SQL หมดแล้ว หน้าออฟฟิศจึงต้องอ่านที่เดียวกัน ไม่ใช่ชีทที่หยุดอัปเดตไปแล้ว
let stockPromise = null;
function getStockCount() {
  if (!stockPromise) {
    stockPromise = import('../lib/stockCountSql.mjs')
      .then(m => m.createStockCount({ q, hq: humlaiQuery }))
      .catch(err => { stockPromise = null; throw err; });
  }
  return stockPromise;
}

// ต้นทุนใบเบิกสาขา — ส่วนสต๊อกยกมา/คงเหลือ + รายจ่าย Supplier ของทุกสาขา (lib/foodCostSql.mjs)
let foodCostPromise = null;
function getFoodCost() {
  if (!foodCostPromise) {
    foodCostPromise = import('../lib/foodCostSql.mjs')
      .then(m => m.createFoodCost({ q, hq: humlaiQuery }))
      .catch(err => { foodCostPromise = null; throw err; });
  }
  return foodCostPromise;
}

// ข้อมูลปิดรอบเดือน (dbo.stock_month_end) อยู่ฐานเดียวกัน — ตรรกะอยู่ใน lib/monthEndSql.mjs
// ตารางนี้ไม่ได้สร้างจากรีโปนี้ ตัวอ่านจึงจับคู่ชื่อคอลัมน์เอาเองตอนรันครั้งแรก (ดูหัวไฟล์นั้น)
let monthEndPromise = null;
function getMonthEnd() {
  if (!monthEndPromise) {
    monthEndPromise = import('../lib/monthEndSql.mjs')
      .then(m => m.createMonthEnd({ q }))
      .catch(err => { monthEndPromise = null; throw err; });
  }
  return monthEndPromise;
}

// ยูนิฟอร์มของสาขา (dbo.UniformBranch) อยู่ฐานเดียวกัน — ตรรกะอยู่ใน lib/uniformSql.mjs
// ตารางนี้ไม่ได้สร้างจากรีโปนี้ ตัวอ่านจับคู่ชื่อคอลัมน์เอาเองตอนรัน (ดูหัวไฟล์นั้น)
let uniformPromise = null;
function getUniform() {
  if (!uniformPromise) {
    uniformPromise = import('../lib/uniformSql.mjs')
      .then(m => m.createUniform({ q }))
      .catch(err => { uniformPromise = null; throw err; });
  }
  return uniformPromise;
}

// เวลาสแกนนิ้วที่แก้ด้วยมือ (dbo.attendance_edit) อยู่ฐานเดียวกัน — ตรรกะอยู่ใน lib/scanEditSql.mjs
// แยกไฟล์กันเพราะคนละเรื่องกับชีท แต่ใช้ pool/กุญแจเขียนชุดเดียวกันที่นี่
let scanEditPromise = null;
// ใบเบิกที่สาขากดยกเลิก (dbo.store_cancelled_doc) — หน้าแพลนสินค้าใช้ตัดออก ดู lib/planCancelledSql.mjs
let planCancelledPromise = null;
function getPlanCancelled() {
  if (!planCancelledPromise) {
    planCancelledPromise = import('../lib/planCancelledSql.mjs')
      .then(m => m.createPlanCancelled({ q }))
      .catch(err => { planCancelledPromise = null; throw err; });
  }
  return planCancelledPromise;
}

// ค่าตั้งแพลนเตรียมข้าวมันไก่ (dbo.chicken_plan_setting) — ดู lib/chickenPlanSql.mjs
let chickenPlanPromise = null;
function getChickenPlan() {
  if (!chickenPlanPromise) {
    chickenPlanPromise = import('../lib/chickenPlanSql.mjs')
      .then(m => m.createChickenPlan({ q }))
      .catch(err => { chickenPlanPromise = null; throw err; });
  }
  return chickenPlanPromise;
}

// วันที่ส่งที่แพลนไปแล้ว (dbo.plan_done_date) — หน้า จัดซื้อ › แพลนสินค้า ดู lib/planDoneSql.mjs
let planDonePromise = null;
function getPlanDone() {
  if (!planDonePromise) {
    planDonePromise = import('../lib/planDoneSql.mjs')
      .then(m => m.createPlanDone({ q }))
      .catch(err => { planDonePromise = null; throw err; });
  }
  return planDonePromise;
}

// ใบสั่งซื้อ PO · บริษัทผู้ขาย · ราคาซื้อ (dbo.po_*) — หน้า จัดซื้อ › ใบสั่งซื้อ (PO) ดู lib/purchaseSql.mjs
let purchasePromise = null;
function getPurchase() {
  if (!purchasePromise) {
    purchasePromise = import('../lib/purchaseSql.mjs')
      .then(m => m.createPurchase({ q, withTx }))
      .catch(err => { purchasePromise = null; throw err; });
  }
  return purchasePromise;
}

/**
 * กุญแจของเว็บสโตร์ — แยกจาก SHEETS_WRITE_KEY เพราะตัวนั้นแก้ได้ทุกอย่างรวมทั้งเปิดใบ PO
 * env STORE_PO_KEY ถ้าตั้งไว้ · ไม่ตั้ง = สุ่มให้ครั้งเดียวแล้วเก็บในไฟล์ store-po.key ข้างไฟล์นี้ (ไม่ขึ้น git)
 * เอาค่าในไฟล์นั้นไปใส่ STORE_PO_KEY ใน .env ของ narai-storefct
 */
function storePoKey() {
  if (str(process.env.STORE_PO_KEY)) return str(process.env.STORE_PO_KEY);
  const file = path.join(__dirname, 'store-po.key');
  try {
    if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
    const key = crypto.randomBytes(24).toString('hex');
    fs.writeFileSync(file, `${key}\n`, { mode: 0o600 });
    console.log(`🔑 สร้างกุญแจให้เว็บสโตร์แล้วที่ ${file} — คัดลอกไปใส่ STORE_PO_KEY ใน .env ของ narai-storefct`);
    return key;
  } catch (err) {
    console.error('store-po: อ่าน/สร้างไฟล์กุญแจไม่ได้:', err.message);
    return '';
  }
}
const sameKey = (a, b) => {
  const h = (v) => crypto.createHash('sha256').update(v).digest();
  return crypto.timingSafeEqual(h(a), h(b));
};

// ทะเบียนไอเทมหมวดแพลน (dbo.plan_item) — หน้า จัดซื้อ › แพลนสินค้า ดู lib/planItemSql.mjs
let planItemPromise = null;
function getPlanItems() {
  if (!planItemPromise) {
    planItemPromise = import('../lib/planItemSql.mjs')
      .then(m => m.createPlanItems({ q }))
      .catch(err => { planItemPromise = null; throw err; });
  }
  return planItemPromise;
}

function getScanEdits() {
  if (!scanEditPromise) {
    scanEditPromise = import('../lib/scanEditSql.mjs')
      .then(m => m.createScanEdits({ q }))
      .catch(err => { scanEditPromise = null; throw err; });
  }
  return scanEditPromise;
}

const str = v => (v === null || v === undefined ? '' : String(v).trim());

function mountSheets(app) {
  const WRITE_KEY = process.env.SHEETS_WRITE_KEY || process.env.QCRD_WRITE_KEY || '';

  const send = (res, promise, label) =>
    promise
      .then(data => res.json({ status: 'success', data }))
      .catch(err => {
        console.error(`sheets ${label} error:`, err.message);
        res.status(err.badRequest ? 400 : 500).json({ status: 'error', message: err.message });
      });

  app.get('/sheets/ping', async (req, res) => {
    try {
      // นับทีเดียวทุกตาราง — ตารางไหนยังไม่ได้สร้างจะเห็นเป็น error ทันทีว่าตัวไหนขาด
      // ชื่อ alias ต้องใส่วงเล็บเหลี่ยม: PLAN เป็นคำสงวนของ T-SQL ถ้าเขียน AS plan เฉย ๆ
      // จะพังตั้งแต่ตอน parse ("Incorrect syntax near the keyword 'AS'") ก่อนถึงตารางเสียอีก
      const r = await q(`
        SELECT (SELECT COUNT(*) FROM dbo.stock_plan)     AS [plan],
               (SELECT COUNT(*) FROM dbo.stock_closing)  AS [closing],
               (SELECT COUNT(*) FROM dbo.expense_ref)    AS [expenseRef],
               (SELECT COUNT(*) FROM dbo.expense_entry)  AS [expense]`);
      // พนักงานอยู่ฐาน narai_hr (คนละฐาน) นับแยก — ไม่มีสิทธิ์ข้ามฐานก็ยังเห็นตารางอื่นครบ
      const { HR_EMPLOYEE_TABLE } = await import('../lib/sheetsSql.mjs');
      let employee;
      let employeeError;
      try {
        employee = (await q(`SELECT COUNT(*) AS n FROM ${HR_EMPLOYEE_TABLE}`))[0]?.n;
      } catch (err) {
        employeeError = err.message;
      }
      res.json({
        status: 'success',
        rows: { ...(r[0] || {}), employee },
        employeeTable: HR_EMPLOYEE_TABLE,
        employeeError,
        writeEnabled: Boolean(WRITE_KEY),
      });
    } catch (e) {
      res.status(500).json({
        status: 'error',
        message: e.message,
        hint: /Invalid object name/i.test(e.message)
          ? 'ยังไม่ได้สร้างตาราง — รัน docs\\schema-sheets.sql ที่เครื่องนี้ก่อน ' +
            '(หรือใช้ scripts\\migrate-sheets.ps1 ซึ่งสร้างให้ในตัว)'
          : undefined,
      });
    }
  });

  const read = (name, arg) => (req, res) => send(res, getCore().then(c => c[name](arg ? arg(req) : undefined)), name);
  app.get('/sheets/plan', read('readPlan'));
  app.get('/sheets/closing', read('readClosing', req => str(req.query.branch).toLowerCase()));
  app.get('/sheets/expense-ref', read('readExpenseRefs'));
  app.get('/sheets/expense', read('readExpenses'));
  app.get('/sheets/employee', read('readEmployees'));

  // หน้านับสต๊อกและขอเบิก — ยอดนับ/ยอดยกมา/ใบเบิกล่าสุดของสาขา (ชุดเดียวกับที่หน้าสาขาเห็น)
  app.get('/sheets/stock-items', (req, res) =>
    send(res, getStockCount().then(c => c.readStockItems(str(req.query.branch).toLowerCase())), 'readStockItems'));

  // ยอดคงเหลือรวมทุกสาขา — หน้า "ดูยอดรวมทุกสาขา" (ไม่ระบุ endDate = ล่าสุด)
  app.get('/sheets/stock-total', (req, res) =>
    send(res, getStockCount().then(c => c.readStockTotal(str(req.query.endDate))), 'readStockTotal'));

  // ต้นทุนใบเบิกสาขา — สต๊อกยกมา/คงเหลือ + รายจ่าย Supplier ทุกสาขา (aliases = JSON รหัสพ้อง -> รหัสจริง)
  app.get('/sheets/food-cost', (req, res) => {
    let aliasTo = {};
    try { aliasTo = JSON.parse(str(req.query.aliases) || '{}') || {}; } catch { aliasTo = {}; }
    send(res, getFoodCost().then(c => c.readStockAndSup({
      start: str(req.query.start), end: str(req.query.end),
      branch: str(req.query.branch).toLowerCase(), aliasTo,
    })), 'readFoodCost');
  });

  // ทะเบียนสาขา — dropdown เลือกสาขาทุกหน้าและตารางแมป outletID ฝั่ง API กินข้อมูลชุดนี้
  app.get('/sheets/branch', (req, res) =>
    send(res, getBranches().then(c => c.readBranches()), 'readBranches'));

  // ร้านของระบบเบิกของ (dbo.order_shop) — อ่านอย่างเดียว หน้า QC/RD วัตถุดิบเอาไปเติมปุ่มสาขา
  app.get('/sheets/order-shop', (req, res) =>
    send(res, getBranches().then(c => c.readOrderShops()), 'readOrderShops'));

  // รหัสพ้อง (dbo.hr_branch_alias) — ตารางเดียวกับที่ตัวแปลรหัสสาขาฝั่ง API ใช้
  // ฝั่งเขียนไม่ต้องมีเส้นแยก /sheets/save ส่งต่อไปที่ branches.actions ให้อยู่แล้ว
  app.get('/sheets/branch-alias', (req, res) =>
    send(res, getBranches().then(c => c.readAliases()), 'readAliases'));

  // login ของสาขา — ไม่เคยคืน password_hash ออกไป (ดู rowToUser ใน lib/branchUserSql.mjs)
  app.get('/sheets/branch-user', (req, res) =>
    send(res, getBranchUsers().then(c => c.readBranchUsers()), 'readBranchUsers'));

  // ข้อมูลปิดรอบเดือน — หน้า "ดูข้อมูลปิดรอบเดือน" (STOCK) ดูอย่างเดียว ไม่มีฝั่งเขียน
  app.get('/sheets/month-end-summary', (req, res) =>
    send(res, getMonthEnd().then(c => c.readMonthEndSummary()), 'readMonthEndSummary'));

  app.get('/sheets/month-end', (req, res) => send(res, getMonthEnd().then(c => c.readMonthEnd({
    month: str(req.query.month), branch: str(req.query.branch),
    limit: Number(str(req.query.limit)) || undefined,
  })), 'readMonthEnd'));

  app.get('/sheets/month-end-months', (req, res) =>
    send(res, getMonthEnd().then(c => c.readMonthEndMonths()), 'readMonthEndMonths'));

  // ยูนิฟอร์มของสาขา — หน้า HR → ยูนิฟอร์ม (ดูอย่างเดียว ไม่มีฝั่งเขียน)
  app.get('/sheets/uniform-branch', (req, res) => send(res, getUniform().then(c => c.readUniformBranch({
    limit: Number(str(req.query.limit)) || undefined,
  })), 'readUniformBranch'));

  app.get('/sheets/uniform-request', (req, res) => send(res, getUniform().then(c => c.readUniformRequests({
    limit: Number(str(req.query.limit)) || undefined,
  })), 'readUniformRequests'));

  // เวลาสแกนที่แก้ด้วยมือ — ช่วงวันที่เดียวกับที่หน้า "ดูสแกนหน้า" ดึงเวลาสแกนมา
  app.get('/sheets/plan-cancelled', (req, res) =>
    send(res, getPlanCancelled().then(c => c.readCancelledDocs()), 'plan-cancelled'));
  app.get('/sheets/plan-done', (req, res) =>
    send(res, getPlanDone().then(c => c.readPlanDone()), 'readPlanDone'));
  app.get('/sheets/plan-item', (req, res) =>
    send(res, getPlanItems().then(c => c.readPlanItems()), 'readPlanItems'));
  app.get('/sheets/scan-edit', (req, res) => send(res, getScanEdits().then(c => c.readScanEdits({
    start: str(req.query.start), end: str(req.query.end), branch: str(req.query.branch),
  })), 'readScanEdits'));

  // ประวัติการแก้ของคนหนึ่งในวันหนึ่ง (ทุกครั้งที่กดบันทึก)
  app.get('/sheets/scan-edit-history', (req, res) => send(res, getScanEdits().then(c => c.readScanEditHistory({
    date: str(req.query.date), empCode: str(req.query.emp),
  })), 'readScanEditHistory'));

  app.get('/sheets/chicken-plan-setting', (req, res) =>
    send(res, getChickenPlan().then(c => c.readChickenPlanSettings({ outlet: str(req.query.outlet) })), 'readChickenPlanSettings'));

  const needKey = (req, res, next) => {
    if (!WRITE_KEY) {
      return res.status(503).json({
        status: 'error',
        message: 'ยังไม่ได้ตั้ง env SHEETS_WRITE_KEY (หรือ QCRD_WRITE_KEY) บนเครื่องโฮสต์ — โหมดนี้ดูข้อมูลได้อย่างเดียว',
      });
    }
    if (str(req.get('x-api-key')) !== WRITE_KEY) {
      return res.status(401).json({ status: 'error', message: 'x-api-key ไม่ถูกต้อง' });
    }
    return next();
  };

  // ใบสั่งซื้อ PO — มีราคาซื้อและบัญชีธนาคารของผู้ขาย จึงต้องมีกุญแจแม้แค่อ่าน (เส้นอ่านอื่นเปิดลอย)
  app.get('/sheets/purchase', needKey, (req, res) =>
    send(res, getPurchase().then(c => c.readPurchase(req.query)), 'readPurchase'));

  // เว็บสโตร์: ดูใบ PO ที่เปิดแล้ว รับของ ยกเลิกใบรับ แก้ยอดในช่องของสโตร์ และสต๊อกคลังกลาง
  const STORE_KEY = storePoKey();
  const needStoreKey = (req, res, next) => {
    if (!STORE_KEY) return res.status(503).json({ status: 'error', message: 'เครื่องออฟฟิศยังไม่มีกุญแจของเว็บสโตร์ — ตั้ง env STORE_PO_KEY ให้ NaraiAPI' });
    if (!sameKey(str(req.get('x-store-key')), STORE_KEY)) return res.status(401).json({ status: 'error', message: 'STORE_PO_KEY ของเว็บสโตร์ไม่ตรงกับเครื่องออฟฟิศ' });
    return next();
  };
  app.get('/sheets/store-po', needStoreKey, (req, res) =>
    send(res, getPurchase().then(c => c.readStorePo(req.query)), 'readStorePo'));
  app.post('/sheets/store-po', needStoreKey, express.json({ limit: '1mb' }), (req, res) => {
    const body = req.body || {};
    const action = str(body.action);
    return send(res, getPurchase().then((c) => {
      if (!Object.prototype.hasOwnProperty.call(c.storeActions, action)) {
        throw Object.assign(new Error(`unknown action: ${action}`), { badRequest: true });
      }
      return c.storeActions[action](body);
    }), `store ${action}`);
  });

  app.post('/sheets/save', needKey, express.json({ limit: '2mb' }), (req, res) => {
    const body = req.body || {};
    const action = str(body.action);
    return send(res, Promise.all([getCore(), getScanEdits(), getBranches(), getBranchUsers(), getUniform(), getChickenPlan(), getPlanItems(), getPlanDone(), getPurchase()])
      .then(([core, scanEdits, branches, branchUsers, uniform, chickenPlan, planItems, planDone, purchase]) => {
      const fn = core.actions[action] || scanEdits.actions[action]
        || branches.actions[action] || branchUsers.actions[action] || uniform.actions[action]
        || chickenPlan.actions[action] || planItems.actions[action] || planDone.actions[action]
        || purchase.actions[action];
      if (!fn) throw Object.assign(new Error(`unknown action: ${action}`), { badRequest: true });
      return fn(body);
    }), action);
  });
}

module.exports = { mountSheets };
