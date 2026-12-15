import React, { useState, useEffect, useMemo, useRef } from 'react';
import { apiCall, apiRead } from '../lib/stockApi';
import { isIncludedBranch } from '../lib/excludedBranches';
import { STATUS_INACTIVE } from '../lib/branches';
import { Loader2, Save, Search, AlertCircle, PackageSearch, Eye, FileText, ClipboardList } from 'lucide-react';
import toast from 'react-hot-toast';

const normalizeId = id => String(id ?? '').replace(/\.0+$/, '').replace(/^0+/, '').toLowerCase();

// ยอดนับล่าสุดของ "เดือนก่อน" จากประวัติการนับ (วันที่รูปแบบ dd/MM/yyyy ...)
// ใช้แทนยอดยกมาเดือนที่แล้วเมื่อเดือนนั้นยังไม่มีการปิดยอดสิ้นเดือน — กติกาเดียวกับ
// prevMonthFromHistory ในหน้านับสต๊อกของ Narai-branch (ตัวเลขสองหน้าต้องตรงกัน)
function prevMonthFromHistory(history) {
  const now = new Date();
  let pMonth = now.getMonth(); // 0-based = เดือนก่อนหน้าแบบ 1-based
  let pYear = now.getFullYear();
  if (pMonth === 0) { pMonth = 12; pYear -= 1; }
  const mm = String(pMonth).padStart(2, '0');
  const yyyy = String(pYear);
  let best = null;
  for (const h of history || []) {
    const m = String(h.date || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (!m) continue;
    if (m[2].padStart(2, '0') !== mm || m[3] !== yyyy) continue;
    const key = `${yyyy}-${mm}-${m[1].padStart(2, '0')}`;
    if (!best || key >= best.key) best = { key, qty: h.remaining, date: key };
  }
  return best;
}

export default function StockList() {
  // NARAI OFFICE: โหมดดูอย่างเดียวทุกสาขา (ไม่มี login)
  const user = { branch: 'all' };
  const isAll = true;

  const [loading, setLoading] = useState(false);
  const [isLoadingClosing, setIsLoadingClosing] = useState(false);
  const branchRef = useRef('');        // สาขาที่กำลังโหลดอยู่ ใช้ทิ้งผลลัพธ์ที่มาช้าหลังเปลี่ยนสาขา
  const itemsCacheRef = useRef({});    // { [สาขา]: รายการสินค้าที่เคยโหลด } — สลับสาขากลับมาแล้วขึ้นทันที
  const closingCacheRef = useRef({});  // { [สาขา]: ยอดปิดรอบ } — ใช้ merge ไม่ว่าฝั่งไหนจะมาถึงก่อน
  const [items, setItems] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [branches, setBranches] = useState([]);
  const [selectedBranch, setSelectedBranch] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [filterCategory, setFilterCategory] = useState('');
  const [sortBy, setSortBy] = useState('storageCat');
  const [isSaving, setIsSaving] = useState(false);
  const [isEditingCat, setIsEditingCat] = useState(false);
  const [requestDate, setRequestDate] = useState('');
  const [requesterName, setRequesterName] = useState('');
  const [counterName, setCounterName] = useState('');
  
  const [apiStartDate, setApiStartDate] = useState('');
  const [apiEndDate, setApiEndDate] = useState('');
  const [isFetchingApi, setIsFetchingApi] = useState(false);
  const [selectedUsageDetails, setSelectedUsageDetails] = useState(null);
  const [usageByMenu, setUsageByMenu] = useState({});
  const [expandedMenu, setExpandedMenu] = useState(null);
  const [menuTables, setMenuTables] = useState({}); // { [menuName]: { loading, rows } }
  const apiOutletIdRef = useRef('');   // outletId ของสาขาที่ดึงยอดใช้ล่าสุด — ใช้ตอนกดดูโต๊ะ

  // key ของ menuTables ใช้ชื่อเมนู แต่ยิง API ด้วยรหัส POS (ชื่อซ้ำกันได้ รหัสไม่ซ้ำ)
  const toggleMenuTables = async (menuName, menuCode) => {
    if (expandedMenu === menuName) { setExpandedMenu(null); return; }
    setExpandedMenu(menuName);
    if (menuTables[menuName]) return; // โหลดแล้ว
    setMenuTables(prev => ({ ...prev, [menuName]: { loading: true, rows: [] } }));
    try {
      const qs = `branch=${encodeURIComponent(effectiveBranch)}&outletId=${encodeURIComponent(apiOutletIdRef.current || '')}`
        + `&startDate=${encodeURIComponent(apiStartDate)}&endDate=${encodeURIComponent(apiEndDate)}`
        + `&menu=${encodeURIComponent(menuName)}&menuCode=${encodeURIComponent(menuCode || '')}`;
      const res = await fetch(`/api/usagebytable?${qs}`).then(r => r.json());
      setMenuTables(prev => ({ ...prev, [menuName]: { loading: false, rows: res.status === 'success' ? (res.data || []) : [] } }));
    } catch {
      setMenuTables(prev => ({ ...prev, [menuName]: { loading: false, rows: [] } }));
    }
  };
  const [selectedReceivedDetails, setSelectedReceivedDetails] = useState(null);
  const [withdrawalDocs, setWithdrawalDocs] = useState([]);
  const [showWithdrawalModal, setShowWithdrawalModal] = useState(false);
  const [isLoadingWithdrawals, setIsLoadingWithdrawals] = useState(false);
  const [expandedDoc, setExpandedDoc] = useState(null);
  const [selectedStockHistory, setSelectedStockHistory] = useState(null);
  const [selectedCalcBranches, setSelectedCalcBranches] = useState(null); // ค่าเฉลี่ย/เติมเต็มของไอเทมนั้นทุกสาขา
  const [pendingOrders, setPendingOrders] = useState([]);
  const [showPendingModal, setShowPendingModal] = useState(false);
  const [isLoadingPending, setIsLoadingPending] = useState(false);
  const [isSubmittingOrder, setIsSubmittingOrder] = useState(false);

  // Effective branch used for data loading
  const effectiveBranch = isAll ? selectedBranch : user?.branch;

  useEffect(() => {
    if (isAll) {
      // ตอนเปิดหน้า โหลดแค่รายชื่อสาขาสำหรับ dropdown — ข้อมูลที่เหลือรอเลือกสาขาก่อน
      // ตัดสาขาที่ไม่นับรวม (lib/excludedBranches.js) ออกจาก dropdown
      // + สาขา HumLaiPOS (เช่น UHC) จากทะเบียนสาขา — ไม่มีในชีทสาขาของสต๊อก เพราะนับที่หลังบ้าน HumLai
      //   ยอดนับของสาขานี้ lib/stockCountSql.mjs อ่านจาก HumLaiPOS ให้ (ดู lib/humlaiStockSql.mjs)
      Promise.all([
        apiRead('getBranches').then(res => res.data || []).catch(() => []),
        fetch('/api/branches').then(r => r.json()).then(res => res.data || []).catch(() => []),
      ]).then(([sheetBranches, registry]) => {
        const list = sheetBranches.filter(b => isIncludedBranch(b.name));
        const seen = new Set(list.map(b => String(b.name).toLowerCase()));
        registry
          .filter(r => /^humlai:/i.test(String(r.posDbKey || '')) && r.status !== STATUS_INACTIVE)
          .forEach(r => {
            const name = String(r.code || '').toLowerCase();
            if (!name || seen.has(name) || !isIncludedBranch(name)) return;
            seen.add(name);
            list.push({ name, outletId: r.outletId ?? '' });
          });
        setBranches(list);
      });
    } else {
      loadData(user?.branch);
    }
  }, []);

  // เติม "ยอดยกมาเดือนที่แล้ว" ให้รายการสินค้า — เรียกได้ทั้งตอนรายการมาถึงและตอนยอดปิดรอบมาถึง
  // = ยอดปิดสิ้นเดือนของเดือนก่อน (dbo.stock_month_end) ถ้าเดือนนั้นยังไม่ปิดยอด ใช้ยอดนับล่าสุดของเดือนก่อน
  // ไม่แตะ previousBalance (= ยอดนับก่อนหน้า จาก getStockItems) — เคยเขียนทับช่องนั้นด้วยยอดปิดรอบ
  // ทำให้ทั้งช่องยอดยกมาและ "ยอดคงเหลือจากระบบ" ไม่ตรงกับหน้าสาขา
  const mergeEndding = (list, closing) => list.map(item => {
    const endding = closing[normalizeId(item.productId)];
    const pm = endding ? null : prevMonthFromHistory(item.stockHistory);
    return {
      ...item,
      prevMonthQty: endding ? endding.balance : (pm ? pm.qty : ''),
      prevMonthDate: endding ? endding.date : (pm ? pm.date : ''),
      prevMonthFromClosing: !!endding,
    };
  });

  // fresh = โหลดหลังกดบันทึก ต้องข้ามแคช CDN ไม่งั้นได้ภาพก่อนบันทึกกลับมา (ดู lib/stockApi.js)
  const loadData = async (branch, { fresh = false } = {}) => {
    if (!branch) return;
    branchRef.current = branch;

    // เคยเปิดสาขานี้แล้วให้ขึ้นของเดิมทันที แล้วค่อยรีเฟรชเบื้องหลัง (ไม่ต้องนั่งดู spinner ซ้ำ)
    const cached = itemsCacheRef.current[branch];
    setItems(cached || []);
    setLoading(!cached);
    setIsLoadingClosing(!closingCacheRef.current[branch]);

    // ยอดยกมาเดือนที่แล้ว = ยอดปิดรอบสิ้นเดือนของเดือนก่อน (dbo.stock_month_end ชุดเดียวกับหน้าสาขา)
    // ยิงคู่ไปกับรายการสินค้า แต่ไม่รอ — ตารางขึ้นก่อน แล้วค่อยเติมยอดยกมาเมื่อมาถึง
    // src=me: URL ใหม่ของชุดข้อมูล stock_month_end — คำตอบชุดเก่า (stock_closing) ที่ตัวกลางแคชไว้จะไม่ถูกหยิบมาใช้
    fetch(`/api/stock-closing?branch=${encodeURIComponent(branch)}&src=me${fresh ? `&t=${Date.now()}` : ''}`)
      .then(r => r.json())
      .catch(() => ({ status: 'error', message: 'เชื่อมต่อไม่สำเร็จ' }))
      .then(closingRes => {
        if (closingRes.status === 'success') {
          const closing = closingRes.data || {};
          if (closingRes.warning && branch === branchRef.current) toast.error(closingRes.warning, { duration: 8000 });
          // คำตอบที่ไม่มี meta.source = มาจาก API รุ่นเก่า/แคชเก่า (stock_closing ค้างที่ ส.ค.) — ห้ามเอามาแสดงเงียบ ๆ
          if (closingRes.meta?.source !== 'stock_month_end' && Object.keys(closing).length && branch === branchRef.current) {
            toast.error('ยอดยกมาเดือนที่แล้วได้ข้อมูลชุดเก่ามา (ไม่ใช่ยอดปิดรอบล่าสุด) — กด Ctrl+F5 แล้วลองใหม่', { duration: 8000 });
          }
          closingCacheRef.current[branch] = closing;
          // ถ้ารายการสินค้าขึ้นไปแล้ว เติมยอดยกมาให้ตารางที่แสดงอยู่เลย
          // ถ้ายังไม่ขึ้น ฝั่งรายการสินค้าจะหยิบ closingCacheRef ไป merge เองตอนมาถึง
          if (branch === branchRef.current) {
            setItems(prevItems => {
              const merged = mergeEndding(prevItems, closing);
              if (merged.length) itemsCacheRef.current[branch] = merged;
              return merged;
            });
          }
        } else if (branch === branchRef.current) {
          toast.error('ยอดยกมาเดือนที่แล้ว: ' + (closingRes.message || 'ดึงข้อมูลปิดรอบสิ้นเดือนไม่สำเร็จ'));
        }
        if (branch === branchRef.current) setIsLoadingClosing(false);
      });

    try {
      const itemsRes = await apiRead('getStockItems', { branch }, { fresh });
      if (branch !== branchRef.current) return;   // เปลี่ยนสาขาไปแล้ว ทิ้งผลเก่า
      // อ่านยอดนับจากฐานไม่ได้แล้วถอยไปชีทเก่า — ต้องบอก ไม่งั้นคนอ่านเลขเดือนที่แล้วโดยไม่รู้ตัว
      if (itemsRes.warning) toast.error(itemsRes.warning, { duration: 8000 });

      const merged = mergeEndding(
        itemsRes.data.map(item => ({ ...item, remaining: '', requested: '' })),
        closingCacheRef.current[branch] || {}
      );
      itemsCacheRef.current[branch] = merged;
      setItems(merged);

      // รายชื่อพนักงาน (ผู้นับ/ผู้เบิก) ใช้เฉพาะโหมดสาขา — โหมดดูอย่างเดียวไม่ต้องเสียเวลาเรียก
      if (!isAll) {
        const empRes = await apiRead('getScheduleEmployees', { branch });
        setEmployees(empRes.data);
      }
    } catch (err) {
      if (branch === branchRef.current) toast.error(err.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์');
    } finally {
      // isLoadingClosing ปล่อยให้ฝั่งยอดปิดรอบเคลียร์เอง ช่องยอดยกมาจะได้หมุนจนกว่าเลขจะมาจริง
      if (branch === branchRef.current) setLoading(false);
    }
  };

  const fetchApiData = async () => {
    if (!effectiveBranch || !apiStartDate || !apiEndDate) {
      toast.error('กรุณาเลือกสาขา และระบุช่วงวันที่ให้ครบถ้วน');
      return;
    }
    let currentOutletId = '';
    if (isAll) {
      const foundBranch = branches.find(b => b.name === effectiveBranch);
      if (foundBranch) currentOutletId = foundBranch.outletId;
    } else {
      currentOutletId = user?.outletId || '';
    }

    setIsFetchingApi(true);
    try {
      const qs = `branch=${encodeURIComponent(effectiveBranch)}&outletId=${encodeURIComponent(currentOutletId)}&startDate=${encodeURIComponent(apiStartDate)}&endDate=${encodeURIComponent(apiEndDate)}`;
      apiOutletIdRef.current = currentOutletId;
      const [usageRes, receivedRes] = await Promise.all([
        // ยอดใช้คำนวณสดจาก ยอดขายจริง × สูตร BOM (เดิมอ่านชีท UsageHistory ที่หยุดอัปเดต)
        fetch(`/api/usage-bom?${qs}`).then(r => r.json()),
        fetch(`/api/orderd?${qs}`).then(r => r.json()),
      ]);

      // ยอดใช้แยกตามเมนู มาจากคำตอบเดียวกับยอดใช้รวม → "ขาย" กับ "ปริมาณใช้" ตรงกันเสมอ
      setUsageByMenu(usageRes.status === 'success' ? (usageRes.byMenu || {}) : {});
      setMenuTables({});   // ช่วงวันที่/สาขาเปลี่ยน โต๊ะที่เคยโหลดไว้ใช้ไม่ได้แล้ว

      setItems(prevItems => prevItems.map(item => {
        const normId = String(item.productId).replace(/^0+/, '').toLowerCase();
        return {
          ...item,
          apiUsage: usageRes.status === 'success' ? (usageRes.data[normId] || null) : item.apiUsage,
          apiReceived: receivedRes.status === 'success' ? (receivedRes.data[normId] || null) : item.apiReceived,
        };
      }));

      const msgs = [];
      if (usageRes.status === 'success') msgs.push('ยอดใช้');
      else toast.error('ยอดใช้: ' + (usageRes.message || 'เกิดข้อผิดพลาด'));
      if (receivedRes.status === 'success') msgs.push('ยอดรับเข้า');
      else toast.error('ยอดรับ: ' + (receivedRes.message || 'เกิดข้อผิดพลาด'));
      if (msgs.length > 0) toast.success(`ดึงข้อมูล ${msgs.join(' และ ')} สำเร็จ`);
    } catch (err) {
      toast.error(err.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อ API');
    } finally {
      setIsFetchingApi(false);
    }
  };

  const fetchWithdrawals = async () => {
    if (!effectiveBranch || !apiStartDate || !apiEndDate) {
      toast.error('กรุณาเลือกสาขา และระบุช่วงวันที่ให้ครบถ้วน');
      return;
    }
    let currentOutletId = '';
    if (isAll) {
      const foundBranch = branches.find(b => b.name === effectiveBranch);
      if (foundBranch) currentOutletId = foundBranch.outletId;
    } else {
      currentOutletId = user?.outletId || '';
    }
    setIsLoadingWithdrawals(true);
    try {
      const qs = `branch=${encodeURIComponent(effectiveBranch)}&outletId=${encodeURIComponent(currentOutletId)}&startDate=${encodeURIComponent(apiStartDate)}&endDate=${encodeURIComponent(apiEndDate)}`;
      const res = await fetch(`/api/withdrawals?${qs}`).then(r => r.json());
      if (res.status === 'success') {
        setWithdrawalDocs(res.data || []);
        setExpandedDoc(null);
        setShowWithdrawalModal(true);
        if ((res.data || []).length === 0) toast('ไม่พบใบเบิกในช่วงวันที่ที่เลือก', { icon: 'ℹ️' });
      } else {
        toast.error('ใบเบิก: ' + (res.message || 'เกิดข้อผิดพลาด'));
      }
    } catch (err) {
      toast.error(err.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อ');
    } finally {
      setIsLoadingWithdrawals(false);
    }
  };

  const handleBranchChange = (branch) => {
    branchRef.current = branch;
    setSelectedBranch(branch);
    setItems([]);
    setSearchTerm('');
    // หมวดจัดเก็บที่เลือกไว้เป็นของสาขาเดิม — สาขาใหม่ไม่มีหมวดนั้น (เช่น UHC ยังไม่ได้ตั้งหมวดเลย)
    // ไม่ล้าง = ตารางขึ้น "ไม่พบรายการสินค้า" ทั้งที่โหลดสินค้ามาครบ
    setFilterCategory('');
    if (branch) loadData(branch);
  };

  const handleInputChange = (index, field, value) => {
    const newItems = [...items];
    newItems[index][field] = value;
    setItems(newItems);
  };

  // --- Generate order number: YY + MM + running (0001) ---
  const generateOrderNo = async (outletId) => {
    const now = new Date();
    const yy = String(now.getFullYear()).slice(-2);
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const prefix = `${yy}${mm}`;
    try {
      const res = await fetch(`/api/pending_orders?outletId=${encodeURIComponent(outletId)}`);
      const data = await res.json();
      let maxRun = 0;
      if (data.status === 'success' && Array.isArray(data.all)) {
        data.all.forEach(order => {
          const no = String(order.no || order.No || order.Ord_No || '');
          if (no.startsWith(prefix)) {
            const run = parseInt(no.slice(prefix.length), 10);
            if (!isNaN(run) && run > maxRun) maxRun = run;
          }
        });
      }
      const nextRun = String(maxRun + 1).padStart(4, '0');
      return `${prefix}${nextRun}`;
    } catch {
      return `${prefix}0001`;
    }
  };

  // --- Fetch pending orders ---
  const fetchPendingOrders = async () => {
    const outletId = isAll
      ? (branches.find(b => b.name === effectiveBranch)?.outletId || '')
      : (user?.outletId || '');
    if (!outletId) { toast.error('ไม่พบรหัสสาขา'); return; }
    setIsLoadingPending(true);
    try {
      const res = await fetch(`/api/pending_orders?outletId=${encodeURIComponent(outletId)}`);
      const data = await res.json();
      if (data.status === 'success') {
        setPendingOrders(data.data || []);
        setShowPendingModal(true);
      } else {
        toast.error(data.message || 'ไม่สามารถดึงข้อมูลใบเบิกค้างได้');
      }
    } catch (err) {
      toast.error(err.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อ');
    } finally {
      setIsLoadingPending(false);
    }
  };

  const handleSave = async () => {
    const itemsToSave = items.filter(
      item => (item.remaining !== '' && item.remaining !== null) || (item.requested !== '' && Number(item.requested) > 0)
    );
    if (itemsToSave.length === 0) {
      toast.error('กรุณากรอกข้อมูลคงเหลือหรือยอดขอเบิกอย่างน้อย 1 รายการ');
      return;
    }
    const hasRemaining = itemsToSave.some(item => item.remaining !== '');
    if (hasRemaining && !counterName) {
      toast.error('กรุณาเลือกชื่อพนักงานนับสต๊อก');
      return;
    }
    const hasRequests = itemsToSave.some(item => item.requested !== '' && Number(item.requested) > 0);
    if (hasRequests) {
      if (!requestDate) { toast.error('กรุณาระบุวันที่ต้องการรับสินค้า'); return; }
      if (!requesterName) { toast.error('กรุณาเลือกชื่อผู้เบิก'); return; }
    }

    setIsSaving(true);
    try {
      const payloadItems = itemsToSave.map(item => ({ ...item, requested: item.requested ? Number(item.requested) : 0 }));
      const res = await apiCall('saveStock', {
        branch: effectiveBranch || 'Unknown',
        username: user?.username || 'Unknown',
        counterName,
        requestDate,
        requesterName,
        items: payloadItems
      });
      if (res.status === 'success') {
        toast.success(res.message || 'บันทึกข้อมูลเรียบร้อยแล้ว');

        // --- ส่งใบเบิกไปยัง External API ถ้ามีรายการขอเบิก ---
        if (hasRequests) {
          setIsSubmittingOrder(true);
          try {
            const outletId = isAll
              ? (branches.find(b => b.name === effectiveBranch)?.outletId || '')
              : (user?.outletId || '');
            if (outletId) {
              const orderNo = await generateOrderNo(outletId);
              const orderRes = await fetch(
                `/api/insert_order?outletId=${encodeURIComponent(outletId)}&deldate=${encodeURIComponent(requestDate)}&no=${encodeURIComponent(orderNo)}`
              );
              const orderData = await orderRes.json();
              if (orderData.status === 'success') {
                toast.success(`📋 ส่งใบเบิกสำเร็จ! เลขที่ใบเบิก: ${orderNo}`, { duration: 6000 });
              } else {
                toast.error(`ส่งใบเบิกไม่สำเร็จ: ${orderData.message || 'เกิดข้อผิดพลาด'}`);
              }
            }
          } catch (err) {
            toast.error('ส่งใบเบิกไปยังระบบไม่สำเร็จ: ' + err.message);
          } finally {
            setIsSubmittingOrder(false);
          }
        }

        setItems(items.map(item => ({ ...item, remaining: '', requested: '' })));
        setRequestDate('');
        setRequesterName('');
        setCounterName('');
        loadData(effectiveBranch, { fresh: true });

      } else {
        toast.error(res.message || 'เกิดข้อผิดพลาดในการบันทึกข้อมูล');
      }
    } catch (err) {
      toast.error('เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์');
    } finally {
      setIsSaving(false);
    }
  };

  const handleEditCategory = async (item) => {
    const newCat = window.prompt(`ระบุหมวดจัดเก็บสำหรับ: ${item.name}`, item.storageCat);
    if (newCat !== null && newCat !== item.storageCat) {
      setIsEditingCat(true);
      try {
        const res = await apiCall('updateStorageCategory', {
          productId: item.productId,
          name: item.name,
          branch: effectiveBranch || 'Unknown',
          category: newCat
        });
        if (res.status === 'success') {
          toast.success(res.message || 'อัปเดตหมวดจัดเก็บเรียบร้อยแล้ว');
          loadData(effectiveBranch, { fresh: true });
        } else {
          toast.error(res.message || 'เกิดข้อผิดพลาด');
        }
      } catch (err) {
        toast.error('เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์');
      } finally {
        setIsEditingCat(false);
      }
    }
  };

  const uniqueCategories = useMemo(() => {
    const cats = new Set();
    items.forEach(item => {
      if (item.storageCat) cats.add(String(item.storageCat));
    });
    return Array.from(cats).sort((a, b) => a.localeCompare(b, 'th'));
  }, [items]);

  const sortedAndFilteredItems = useMemo(() => {
    let result = items.filter(item => {
      const itemNameStr = String(item.name || '').toLowerCase();
      const itemCatStr = String(item.storageCat || '');
      
      const matchSearch = itemNameStr.includes(searchTerm.toLowerCase()) ||
                          String(item.productId || '').toLowerCase().includes(searchTerm.toLowerCase());
      const matchCat = filterCategory === '' || itemCatStr === filterCategory;
      return matchSearch && matchCat;
    });

    result.sort((a, b) => {
      // รายการที่มียอดใช้จากระบบ ขึ้นก่อน ที่ยังไม่มีไว้ล่างสุด
      const ua = a.apiUsage && a.apiUsage.total > 0 ? 1 : 0;
      const ub = b.apiUsage && b.apiUsage.total > 0 ? 1 : 0;
      if (ua !== ub) return ub - ua;

      if (sortBy === 'storageCat') {
        const catA = String(a.storageCat || '');
        const catB = String(b.storageCat || '');
        return catA.localeCompare(catB, 'th') || String(a.productId || '').localeCompare(String(b.productId || ''));
      } else if (sortBy === 'productId') {
        return String(a.productId || '').localeCompare(String(b.productId || ''));
      } else if (sortBy === 'name') {
        return String(a.name || '').localeCompare(String(b.name || ''), 'th');
      }
      return 0;
    });

    return result;
  }, [items, searchTerm, filterCategory, sortBy]);

  // ---- Render ----
  const branchLabel = effectiveBranch || (isAll ? 'ยังไม่ได้เลือกสาขา' : user?.branch);

  return (
    <div className="max-w-7xl mx-auto space-y-5">

      {/* Header */}
      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className={`p-3 rounded-xl ${isAll ? 'bg-blue-100 text-blue-600' : 'bg-purple-100 text-purple-600'}`}>
            {isAll ? <Eye className="w-6 h-6" /> : <PackageSearch className="w-6 h-6" />}
          </div>
          <div>
            <h1 className="text-2xl font-bold text-gray-800">
              {isAll ? 'ภาพรวมสต๊อกสินค้า' : 'นับสต๊อกและขอเบิกสินค้า'}
            </h1>
            <p className="text-gray-500 mt-0.5 text-sm">
              {isAll ? 'ดูข้อมูลแบบอ่านอย่างเดียว' : 'จัดการรายการสินค้า'} · สาขา:{' '}
              <span className={`font-semibold ${isAll ? 'text-blue-600' : 'text-purple-600'}`}>{branchLabel}</span>
            </p>
          </div>
        </div>

        {/* Save + Pending Orders buttons — hidden for 'all' */}
        {!isAll && (
          <div className="flex gap-2">
            <button
              onClick={fetchPendingOrders}
              disabled={isLoadingPending}
              className="flex items-center justify-center gap-2 px-4 py-2.5 bg-amber-500 text-white rounded-xl font-medium hover:bg-amber-600 transition-all disabled:opacity-40 disabled:cursor-not-allowed shadow-sm shadow-amber-200"
            >
              {isLoadingPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <ClipboardList className="w-4 h-4" />}
              <span className="text-sm">ใบเบิกค้าง</span>
            </button>
            <button
              onClick={handleSave}
              disabled={isSaving || isSubmittingOrder || !effectiveBranch}
              className="flex items-center justify-center gap-2 px-6 py-2.5 bg-purple-600 text-white rounded-xl font-medium hover:bg-purple-700 transition-all disabled:opacity-40 disabled:cursor-not-allowed shadow-sm shadow-purple-200"
            >
              {(isSaving || isSubmittingOrder) ? <Loader2 className="w-5 h-5 animate-spin" /> : <Save className="w-5 h-5" />}
              <span>{isSubmittingOrder ? 'กำลังส่งใบเบิก...' : isSaving ? 'กำลังบันทึก...' : 'บันทึกข้อมูล'}</span>
            </button>
          </div>
        )}

      </div>

      {/* Branch selector for 'all' users */}
      {isAll && (
        <div className="bg-blue-50 border border-blue-100 rounded-2xl p-4 flex items-center gap-4">
          <label className="text-blue-900 font-medium whitespace-nowrap text-sm">🏪 เลือกสาขา :</label>
          <select
            value={selectedBranch}
            onChange={(e) => handleBranchChange(e.target.value)}
            className="px-4 py-2 border border-blue-200 rounded-xl focus:ring-2 focus:ring-blue-400 outline-none text-gray-700 bg-white min-w-[180px]"
          >
            <option value="">-- เลือกสาขา --</option>
            {branches.map((br, idx) => (
              <option key={idx} value={br.name}>{br.name}</option>
            ))}
          </select>
          {selectedBranch && (
            <span className="ml-auto text-xs text-blue-500 bg-blue-100 px-3 py-1 rounded-full">
              👁 โหมดดูอย่างเดียว
            </span>
          )}
        </div>
      )}

      {/* Requester fields — show only when requests exist and not 'all' */}
      {!isAll && items.some(item => item.requested !== '' && Number(item.requested) > 0) && (
        <div className="bg-purple-50 border border-purple-100 p-4 rounded-xl flex flex-col sm:flex-row items-start sm:items-center gap-6">
          <div className="flex items-center gap-3">
            <label className="text-purple-900 font-medium whitespace-nowrap text-sm">📅 วันที่ต้องการรับสินค้า <span className="text-red-500">*</span> :</label>
            <input type="date" value={requestDate} onChange={(e) => setRequestDate(e.target.value)}
              className="px-4 py-2 border border-purple-200 rounded-lg focus:ring-2 focus:ring-purple-500 outline-none text-gray-700 bg-white" />
          </div>
          <div className="flex items-center gap-3">
            <label className="text-purple-900 font-medium whitespace-nowrap text-sm">👤 ชื่อผู้เบิก <span className="text-red-500">*</span> :</label>
            <select value={requesterName} onChange={(e) => setRequesterName(e.target.value)}
              className="px-4 py-2 border border-purple-200 rounded-lg focus:ring-2 focus:ring-purple-500 outline-none text-gray-700 bg-white min-w-[200px]">
              <option value="">-- เลือกผู้เบิก --</option>
              {employees.map((emp, idx) => <option key={idx} value={emp.name}>{emp.name}</option>)}
            </select>
          </div>
        </div>
      )}

      {/* Only show table section if branch selected (for 'all') or always for branch users */}
      {(!isAll || selectedBranch) && (
        <>
          {/* Search */}
          <div className="flex flex-col md:flex-row gap-4 mb-4">
            <div className="relative flex-1 flex gap-2">
              <div className="relative flex-1">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <Search className="h-5 w-5 text-gray-400" />
                </div>
                <input type="text"
                  className="block w-full pl-10 pr-3 py-3 border border-gray-200 rounded-xl bg-white placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-purple-500 focus:border-purple-500 sm:text-sm"
                  placeholder="ค้นหาด้วยรหัส หรือ ชื่อสินค้า..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)} />
              </div>
              <select 
                value={filterCategory} 
                onChange={(e) => setFilterCategory(e.target.value)}
                className="border border-gray-200 rounded-xl px-3 py-3 bg-white text-sm focus:outline-none focus:ring-1 focus:ring-purple-500 text-gray-700 max-w-[200px]"
              >
                <option value="">ทั้งหมด (ทุกหมวด)</option>
                {uniqueCategories.map((cat, idx) => (
                  <option key={idx} value={cat}>{cat}</option>
                ))}
              </select>
              <select 
                value={sortBy} 
                onChange={(e) => setSortBy(e.target.value)}
                className="border border-gray-200 rounded-xl px-3 py-3 bg-white text-sm focus:outline-none focus:ring-1 focus:ring-purple-500 text-gray-700"
              >
                <option value="storageCat">เรียงตามหมวดจัดเก็บ</option>
                <option value="productId">เรียงตามรหัสสินค้า</option>
                <option value="name">เรียงตามชื่อสินค้า</option>
              </select>
            </div>
            
            {/* Shared Date Picker for Usage + Received */}
            <div className="flex items-center gap-2 bg-gradient-to-r from-emerald-50 to-sky-50 border border-emerald-100 p-2 rounded-xl">
              <span className="text-sm font-medium text-gray-700 ml-2 whitespace-nowrap">วันที่ :</span>
              <input type="date" value={apiStartDate} onChange={(e) => setApiStartDate(e.target.value)}
                className="px-2 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-1 focus:ring-emerald-500" />
              <span className="text-gray-500 text-sm">-</span>
              <input type="date" value={apiEndDate} onChange={(e) => setApiEndDate(e.target.value)}
                className="px-2 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-1 focus:ring-emerald-500" />
              <button
                onClick={fetchApiData}
                disabled={isFetchingApi || !effectiveBranch || !apiStartDate || !apiEndDate}
                className="px-4 py-1.5 bg-emerald-600 text-white text-sm rounded-lg hover:bg-emerald-700 disabled:opacity-50 flex items-center gap-2 transition-colors whitespace-nowrap">
                {isFetchingApi ? <Loader2 className="w-4 h-4 animate-spin" /> : 'ดึงข้อมูลยอดใช้,ยอดรับเข้า'}
              </button>
              <button
                onClick={fetchWithdrawals}
                disabled={isLoadingWithdrawals || !effectiveBranch || !apiStartDate || !apiEndDate}
                className="px-4 py-1.5 bg-sky-600 text-white text-sm rounded-lg hover:bg-sky-700 disabled:opacity-50 flex items-center gap-2 transition-colors whitespace-nowrap">
                {isLoadingWithdrawals ? <Loader2 className="w-4 h-4 animate-spin" /> : <><FileText className="w-4 h-4" /> ใบเบิก</>}
              </button>
            </div>
          </div>

          <div className="bg-white rounded-2xl shadow-sm border border-purple-100 overflow-hidden">
            {/* Counter name row — hidden for 'all' */}
            {!isAll && (
              <div className="p-4 border-b border-purple-100 bg-purple-50/30 flex items-center gap-3 max-w-sm">
                <label className="text-purple-900 font-medium whitespace-nowrap text-sm">👤 พนักงานนับสต๊อก <span className="text-red-500">*</span> :</label>
                <select value={counterName} onChange={(e) => setCounterName(e.target.value)}
                  className="px-4 py-2 border border-purple-200 rounded-lg focus:ring-2 focus:ring-purple-500 outline-none text-gray-700 bg-white w-full text-sm">
                  <option value="">-- เลือกพนักงาน --</option>
                  {employees.map((emp, idx) => <option key={idx} value={emp.name}>{emp.name}</option>)}
                </select>
              </div>
            )}

            <div className="overflow-x-auto">
              {loading ? (
                <div className="flex items-center justify-center py-16">
                  <div className="flex flex-col items-center gap-3 text-purple-600">
                    <Loader2 className="w-8 h-8 animate-spin" />
                    <p className="font-medium text-sm">กำลังโหลดข้อมูล...</p>
                  </div>
                </div>
              ) : (
                <table className="min-w-full divide-y divide-gray-200">
                  <thead className="bg-gray-50/50">
                    <tr>
                      <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase w-28">รหัส</th>
                      <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">ชื่อสินค้า</th>
                      <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase w-28">หมวดจัดเก็บ</th>
                      <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase w-16">หน่วย</th>
                      <th
                        className="px-4 py-3 text-center text-xs font-semibold text-fuchsia-600 uppercase w-32 bg-fuchsia-50/60"
                        title={'ค่าที่สาขาตั้งไว้ในหน้านับสต๊อก (ระบบ Narai-branch) — หน้านี้ดูอย่างเดียว\n'
                          + 'ค่าเฉลี่ยต่อหัว = ยอดเบิก คิดจาก ค่านี้ × จำนวนหัวลูกค้าคาดการณ์ - คงเหลือ\n'
                          + 'เติมเต็ม = ยอดเบิก คิดจาก ค่านี้ - คงเหลือ (ของที่ยอดใช้ไม่ผูกกับจำนวนลูกค้า)\n'
                          + 'คลิกที่ตัวเลขเพื่อเทียบกับสาขาอื่น'}
                      >ค่าเฉลี่ย</th>
                      <th className="px-4 py-3 text-center text-xs font-semibold text-teal-600 uppercase w-32 bg-teal-50/60"
                        title="ยอดปิดรอบสิ้นเดือนของเดือนก่อน (ปิดยอดวันที่ 1–5 นับเป็นของเดือนก่อน) — ถ้าเดือนนั้นยังไม่ปิดยอด ใช้ยอดนับล่าสุดของเดือนก่อน">ยอดยกมาเดือนที่แล้ว</th>
                      <th className="px-4 py-3 text-center text-xs font-semibold text-purple-600 uppercase w-32 bg-purple-50/60"
                        title="ยอดนับครั้งก่อนหน้าครั้งล่าสุด (ไม่เคยนับ = ยอดยกมาที่บันทึกไว้) — ใช้เป็นฐานของยอดคงเหลือจากระบบ">ยอดนับก่อนหน้า</th>
                      <th className="px-4 py-3 text-center text-xs font-semibold text-indigo-600 uppercase w-36 bg-indigo-50/60">คงเหลือล่าสุด</th>
                      <th className="px-4 py-3 text-center text-xs font-semibold text-orange-600 uppercase w-36 bg-orange-50/60">ยอดเบิกล่าสุด</th>
                      {isAll && <th className="px-4 py-3 text-center text-xs font-semibold text-emerald-600 uppercase w-32 bg-emerald-50/60">ยอดใช้จากระบบ</th>}
                      <th className="px-4 py-3 text-center text-xs font-semibold text-sky-600 uppercase w-32 bg-sky-50/60">ยอดรับ</th>
                      {isAll && <th className="px-4 py-3 text-center text-xs font-semibold text-amber-700 uppercase w-36 bg-amber-50/80">ยอดคงเหลือจากระบบ</th>}
                      {!isAll && <th className="px-4 py-3 text-center text-xs font-semibold text-gray-500 uppercase w-32">กรอกคงเหลือ</th>}
                      {!isAll && <th className="px-4 py-3 text-center text-xs font-semibold text-gray-500 uppercase w-32">ขอเบิก</th>}
                    </tr>
                  </thead>
                  <tbody className="bg-white divide-y divide-gray-100">
                    {sortedAndFilteredItems.length === 0 ? (
                      <tr>
                        <td colSpan={12} className="px-6 py-12 text-center text-gray-400">
                          <AlertCircle className="w-8 h-8 mx-auto mb-2" />
                          ไม่พบรายการสินค้า
                        </td>
                      </tr>
                    ) : sortedAndFilteredItems.map((item, index) => {
                      const originalIndex = items.findIndex(i => i.productId === item.productId);
                      return (
                        <tr key={item.productId || index} className="hover:bg-gray-50/50 transition-colors">
                          <td className="px-4 py-3 whitespace-nowrap text-xs font-mono text-gray-600">{item.productId}</td>
                          <td className="px-4 py-3 text-sm text-gray-800 font-medium">{item.name}</td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <div className="flex items-center gap-1.5 group">
                              <span className="text-xs text-gray-500">{item.storageCat || '-'}</span>
                              {!isAll && (
                                <button onClick={() => handleEditCategory(item)} disabled={isEditingCat}
                                  className="text-gray-300 hover:text-purple-500 opacity-0 group-hover:opacity-100 transition-opacity" title="แก้ไขหมวดจัดเก็บ">
                                  <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                                  </svg>
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap text-xs text-gray-500">{item.unit}</td>

                          {/* ค่าเฉลี่ย — ค่าที่สาขาตั้งไว้ในหน้านับสต๊อกของ Narai-branch (ตาราง stock_avg_per_head)
                              สินค้าหนึ่งตัวใช้วิธีคิดยอดเบิกได้แบบเดียว จึงแสดงเลขของโหมดที่เลือกอยู่เป็นตัวหลัก
                              แล้วบอกใต้เลขว่าเป็นค่าเฉลี่ยต่อหัวหรือค่าเติมเต็ม ส่วนเลขของอีกโหมด
                              (ที่ยังเก็บไว้ในฐาน) ต่อท้ายเป็นตัวจาง เผื่อคนดูอยากรู้ว่าสลับไปแล้วจะได้เท่าไหร่
                              กดที่ตัวเลข = เปิดตารางเทียบกับสาขาอื่นที่ตั้งค่าไอเทมตัวเดียวกันไว้ */}
                          <td className="px-4 py-3 text-center bg-fuchsia-50/30">
                            {(() => {
                              const isPar = item.calcMode === 'par';
                              const active = isPar ? item.parQty : item.avgPerHead;
                              const other = isPar ? item.avgPerHead : item.parQty;
                              const has = active !== '' && active !== undefined && active !== null;
                              const hasOther = other !== '' && other !== undefined && other !== null;
                              const branches = (item.calcBranches || []).filter(b => isIncludedBranch(b.branch));
                              const openCompare = () => branches.length > 0 && setSelectedCalcBranches({
                                name: item.name, productId: item.productId, unit: item.unit,
                                branch: effectiveBranch, rows: branches,
                              });
                              // ยังไม่ได้ตั้งค่าเลยสักโหมด = ขึ้นขีดเปล่า ๆ ไม่ต้องบอกว่าโหมดไหน
                              // (โหมดเป็น 'avg' เพราะเป็นค่าตั้งต้นของตาราง ไม่ใช่เพราะมีคนเลือกไว้)
                              // แต่ถ้าสาขาอื่นตั้งไว้ ยังกดดูเทียบได้ — เป็นวิธีรู้ว่าสาขานี้ตกหล่น
                              if (!has && !hasOther) {
                                return (
                                  <div
                                    className={`font-semibold text-sm ${branches.length ? 'text-gray-400 cursor-pointer hover:underline hover:text-fuchsia-700' : 'text-gray-300'}`}
                                    onClick={openCompare}
                                    title={branches.length ? `สาขานี้ยังไม่ได้ตั้ง — มี ${branches.length} สาขาที่ตั้งไว้ คลิกดู` : ''}
                                  >-</div>
                                );
                              }
                              return (
                                <>
                                  <div
                                    className={`font-semibold text-sm ${has ? 'text-fuchsia-700' : 'text-gray-300'}${branches.length ? ' cursor-pointer hover:underline hover:text-fuchsia-900' : ''}`}
                                    onClick={openCompare}
                                    title={branches.length ? 'คลิกเพื่อเทียบกับสาขาอื่น' : ''}
                                  >
                                    {has ? active : '-'}
                                  </div>
                                  {isPar ? (
                                    <div className="mt-0.5 flex flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5">
                                      <span className="inline-block px-1.5 py-0.5 rounded bg-fuchsia-600 text-white text-[9px] font-semibold"
                                        title="ยอดเบิก = ค่าเติมเต็มสตอค - ยอดคงเหลือ (ไม่ใช้จำนวนหัวลูกค้า)">
                                        เติมเต็ม
                                      </span>
                                      {hasOther && <span className="text-[10px] text-gray-400" title="ค่าเฉลี่ยต่อหัวที่เคยตั้งไว้ (ตอนนี้ไม่ได้ใช้)">ต่อหัว {other}</span>}
                                    </div>
                                  ) : (
                                    <div className="text-[10px] text-fuchsia-400 mt-0.5">
                                      ต่อหัว
                                      {hasOther && <span className="ml-1 text-gray-400" title="ค่าเติมเต็มสตอคที่เคยตั้งไว้ (ตอนนี้ไม่ได้ใช้)">· เติมเต็ม {other}</span>}
                                    </div>
                                  )}
                                </>
                              );
                            })()}
                          </td>

                          {/* ยอดยกมาเดือนที่แล้ว = ยอดปิดสิ้นเดือนของเดือนก่อน (หรือยอดนับล่าสุดของเดือนก่อน) */}
                          <td className="px-4 py-3 text-center bg-teal-50/30">
                            <div className="font-semibold text-teal-700 text-sm">
                              {isLoadingClosing
                                ? <Loader2 className="w-3.5 h-3.5 animate-spin mx-auto text-teal-300" />
                                : (item.prevMonthQty !== '' && item.prevMonthQty !== undefined ? item.prevMonthQty : '-')}
                            </div>
                            {!isLoadingClosing && item.prevMonthDate && (
                              <div className="text-[10px] text-gray-400 mt-0.5"
                                title={item.prevMonthFromClosing ? 'วันที่ปิดยอดสิ้นเดือน' : 'เดือนก่อนยังไม่ปิดยอด — ใช้ยอดนับล่าสุดของเดือนก่อน'}>
                                {item.prevMonthFromClosing ? 'ปิดรอบ ' : 'นับ '}{item.prevMonthDate}
                              </div>
                            )}
                          </td>

                          {/* ยอดนับก่อนหน้า (ไม่เคยนับ = ยอดยกมาที่บันทึกไว้) — ฐานของยอดคงเหลือจากระบบ */}
                          <td className="px-4 py-3 text-center bg-purple-50/30">
                            <div className="font-semibold text-purple-700 text-sm">
                              {item.previousBalance !== '' && item.previousBalance !== undefined ? item.previousBalance : '-'}
                            </div>
                            {item.previousBalanceDate && (
                              <div className="text-[10px] text-gray-400 mt-0.5">
                                {String(item.previousBalanceDate || '').split(' ')[0]}
                              </div>
                            )}
                          </td>

                          {/* คงเหลือล่าสุด (from ข้อมูลนับสตอค) */}
                          <td className="px-4 py-3 text-center bg-indigo-50/30">
                            <div
                              className={`font-semibold text-indigo-700 text-sm ${item.stockHistory && item.stockHistory.length > 0 ? 'cursor-pointer hover:underline hover:text-indigo-900' : ''}`}
                              onClick={() => item.stockHistory && item.stockHistory.length > 0 && setSelectedStockHistory({ name: item.name, history: item.stockHistory, highlight: 'last' })}
                              title={item.stockHistory && item.stockHistory.length > 0 ? 'คลิกเพื่อดูประวัติ' : ''}
                            >
                              {item.lastStock !== '' && item.lastStock !== undefined ? item.lastStock : '-'}
                            </div>
                            {item.lastStockDate && (
                              <div className="text-[10px] text-gray-400 mt-0.5" title={`นับโดย: ${item.lastStockCounter || '-'}`}>
                                {String(item.lastStockDate || '').split(' ')[0]}
                                {item.lastStockCounter && <span className="ml-1 text-indigo-400">· {item.lastStockCounter}</span>}
                              </div>
                            )}
                          </td>

                          {/* ยอดเบิกล่าสุด */}
                          <td className="px-4 py-3 text-center bg-orange-50/30">
                            <div className="font-semibold text-orange-600 text-sm">
                              {item.lastRequest !== '' && item.lastRequest !== undefined ? item.lastRequest : '-'}
                            </div>
                            {item.lastRequestDate && (
                              <div className="text-[10px] text-gray-400 mt-0.5" title={`ผู้เบิก: ${item.lastRequester || '-'}`}>
                                {String(item.lastRequestDate || '').split(' ')[0]}
                                {item.lastRequester && <span className="ml-1 text-orange-400">· {item.lastRequester}</span>}
                              </div>
                            )}
                          </td>

                          {/* ยอดใช้จาก API — เฉพาะ isAll */}
                          {isAll && (
                          <td className="px-4 py-3 text-center bg-emerald-50/30">
                            {item.apiUsage && item.apiUsage.total !== undefined ? (
                              <div
                                className="font-semibold text-emerald-600 text-sm cursor-pointer hover:underline hover:text-emerald-800"
                                onClick={() => {
                                  const nid = String(item.productId).replace(/^0+/, '').toLowerCase();
                                  setExpandedMenu(null);
                                  // ปกติยอดแยกเมนูมาจาก /api/usage-bom ชุดเดียวกับยอดรวม → scale = 1
                                  // เหลือไว้กันกรณีข้อมูลคนละรอบ (ผลรวมจะได้เท่ายอดใช้จากระบบเสมอ)
                                  const rawByMenu = usageByMenu[nid] || [];
                                  const estTotal = rawByMenu.reduce((s, r) => s + (Number(r.qty) || 0), 0);
                                  const posTotal = Number(item.apiUsage.total) || 0;
                                  const scale = (posTotal > 0 && estTotal > 0) ? posTotal / estTotal : 1;
                                  const byMenu = rawByMenu.map(r => ({ ...r, qty: Number((Number(r.qty) * scale).toFixed(2)) }));
                                  setSelectedUsageDetails({ name: item.name, details: item.apiUsage.details, byMenu, posTotal, scaled: scale !== 1 });
                                }}
                                title="คลิกเพื่อดูรายละเอียด"
                              >
                                {item.apiUsage.total}
                              </div>
                            ) : (
                              <div className="font-semibold text-emerald-600 text-sm">-</div>
                            )}
                          </td>
                          )}

                          {/* ยอดรับจาก API — ทุกคนเห็นได้ */}
                          <td className="px-4 py-3 text-center bg-sky-50/30">
                            {item.apiReceived && item.apiReceived.total !== undefined ? (
                              <div
                                className="font-semibold text-sky-600 text-sm cursor-pointer hover:underline hover:text-sky-800"
                                onClick={() => setSelectedReceivedDetails({ name: item.name, details: item.apiReceived.details })}
                                title="คลิกเพื่อดูรายละเอียด"
                              >
                                {item.apiReceived.total}
                              </div>
                            ) : (
                              <div className="font-semibold text-sky-600 text-sm">-</div>
                            )}
                          </td>

                          {/* ยอดคงเหลือจากระบบ — เฉพาะ isAll */}
                          {isAll && (
                          <td className="px-4 py-3 text-center bg-amber-50/50 border-l-2 border-amber-200">
                            {(() => {
                              const prevBal = parseFloat(item.previousBalance);
                              const received = item.apiReceived?.total;
                              const usage = item.apiUsage?.total;
                              const hasReceived = received !== undefined && received !== null;
                              const hasUsage = usage !== undefined && usage !== null;
                              if (isNaN(prevBal) && !hasReceived && !hasUsage) {
                                return <div className="font-bold text-amber-700 text-sm">-</div>;
                              }
                              const base = isNaN(prevBal) ? 0 : prevBal;
                              const rec = hasReceived ? received : 0;
                              const use = hasUsage ? usage : 0;
                              const systemBalance = Number((base + rec - use).toFixed(2));
                              const color = systemBalance < 0 ? 'text-red-600' : 'text-amber-800';
                              return (
                                <div className={`font-bold text-sm ${color}`}>
                                  {systemBalance}
                                </div>
                              );
                            })()}
                            <div className="text-[10px] text-amber-400 mt-0.5">ยกมา+รับ-ใช้</div>
                          </td>
                          )}

                          {/* Input fields — hidden for 'all' */}
                          {!isAll && (
                            <td className="px-4 py-3 whitespace-nowrap">
                              <input type="number" min="0" step="any"
                                value={item.remaining}
                                onChange={(e) => handleInputChange(originalIndex, 'remaining', e.target.value)}
                                className="w-full px-3 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-purple-500 outline-none text-center text-sm"
                                placeholder="จำนวน" />
                            </td>
                          )}
                          {!isAll && (
                            <td className="px-4 py-3 whitespace-nowrap">
                              <input type="number" min="0" step="any"
                                value={item.requested}
                                onChange={(e) => handleInputChange(originalIndex, 'requested', e.target.value)}
                                className="w-full px-3 py-2 border border-purple-200 bg-purple-50/30 rounded-lg focus:ring-2 focus:ring-purple-500 outline-none text-center text-sm font-semibold text-purple-700 placeholder:font-normal placeholder:text-gray-400"
                                placeholder="เบิก" />
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </>
      )}

      {/* Prompt to select branch for 'all' */}
      {isAll && !selectedBranch && (
        <div className="flex flex-col items-center justify-center py-20 text-gray-400 gap-3">
          <PackageSearch className="w-12 h-12 text-gray-300" />
          <p className="text-lg font-medium">เลือกสาขาเพื่อดูข้อมูลสต๊อก</p>
          <p className="text-sm">ใช้ตัวเลือกสาขาด้านบนเพื่อดูรายละเอียด</p>
        </div>
      )}

      {/* Usage Details Modal */}
      {selectedUsageDetails && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm transition-opacity" onClick={() => setSelectedUsageDetails(null)}>
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-sm overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="px-5 py-4 border-b bg-emerald-50 flex justify-between items-center">
              <h3 className="font-bold text-emerald-800">รายละเอียดการเบิกใช้</h3>
              <button onClick={() => setSelectedUsageDetails(null)} className="text-emerald-400 hover:text-emerald-700 font-bold text-xl leading-none">&times;</button>
            </div>
            <div className="p-5 max-h-96 overflow-y-auto">
              <p className="text-sm text-gray-700 mb-4 font-semibold border-b pb-3">{selectedUsageDetails.name}</p>
              <table className="w-full text-sm text-left border-collapse">
                <thead className="bg-gray-100 border-b">
                  <tr>
                    <th className="px-4 py-2 font-semibold text-gray-700 rounded-tl-md">วันที่</th>
                    <th className="px-4 py-2 font-semibold text-gray-700 text-right rounded-tr-md">จำนวน</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {Object.entries(selectedUsageDetails.details).sort(([a], [b]) => a.localeCompare(b)).map(([date, qty], idx) => (
                    <tr key={idx} className="hover:bg-emerald-50/50 transition-colors">
                      <td className="px-4 py-3 text-gray-600">{date}</td>
                      <td className="px-4 py-3 text-gray-900 text-right font-bold">{qty}</td>
                    </tr>
                  ))}
                  {Object.keys(selectedUsageDetails.details).length === 0 && (
                    <tr>
                      <td colSpan="2" className="px-4 py-6 text-center text-gray-400">ไม่มีข้อมูลการเบิกใช้</td>
                    </tr>
                  )}
                </tbody>
              </table>

              {/* ยอดใช้แยกตามเมนู */}
              <div className="mt-5 pt-4 border-t">
                {selectedUsageDetails.byMenu && selectedUsageDetails.byMenu.length > 0 ? (
                  <>
                    {/* Method 2: เมนูที่ขายจริง + ปริมาณที่ใช้ */}
                    <p className="text-sm font-semibold text-emerald-800 mb-2">
                      ใช้จากเมนู (ตามยอดขายจริง)
                      <span className="ml-1 text-emerald-500 font-normal">({selectedUsageDetails.byMenu.length} เมนู)</span>
                    </p>
                    <p className="text-[11px] text-gray-400 mb-1">
                      แตะที่ชื่อเมนูเพื่อดูโต๊ะที่ขาย — แต่ละโต๊ะแสดง <span className="font-semibold text-emerald-600">ขาย (จำนวนที่สั่ง)</span> · <span className="font-semibold text-amber-600">ใช้ (กก.)</span>
                      {selectedUsageDetails.scaled && <span className="text-emerald-500"> · ปรับยอดให้รวม = ยอดใช้จากระบบ (POS)</span>}
                    </p>
                    <table className="w-full text-sm text-left border-collapse">
                      <thead className="bg-emerald-50 border-b">
                        <tr>
                          <th className="px-3 py-2 font-semibold text-emerald-800 rounded-tl-md">เมนู</th>
                          <th className="px-3 py-2 font-semibold text-emerald-800 text-right">ขาย</th>
                          <th className="px-3 py-2 font-semibold text-emerald-800 text-right rounded-tr-md">ปริมาณใช้</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {selectedUsageDetails.byMenu.map((row, idx) => {
                          const isOpen = expandedMenu === row.menu;
                          const tbl = menuTables[row.menu];
                          return (
                            <React.Fragment key={idx}>
                              <tr className="hover:bg-emerald-50/50 cursor-pointer" onClick={() => toggleMenuTables(row.menu, row.menuCode)}>
                                <td className="px-3 py-2 text-emerald-700">
                                  <span className="inline-block w-3 text-emerald-400">{isOpen ? '▾' : '▸'}</span> {row.menu}
                                </td>
                                <td className="px-3 py-2 text-right font-semibold text-emerald-700">{row.sold != null ? row.sold : '-'}</td>
                                <td className="px-3 py-2 text-gray-900 text-right font-bold">{row.qty}</td>
                              </tr>
                              {isOpen && (
                                <tr className="bg-gray-50/70">
                                  <td colSpan="3" className="px-3 py-2">
                                    {tbl && tbl.loading && <div className="text-xs text-gray-400">กำลังโหลดโต๊ะ...</div>}
                                    {tbl && !tbl.loading && tbl.rows.length > 0 && (() => {
                                      const sumQty = tbl.rows.reduce((s, t) => s + (Number(t.qty) || 0), 0);
                                      // ใช้ต่อ 1 จาน = ปริมาณใช้ของเมนู ÷ จำนวนที่ขายของเมนู
                                      // (เดิมหารด้วยผลรวมโต๊ะ ถ้าสองค่านี้ไม่ตรงกันตัวเลขต่อโต๊ะจะเพี้ยนทันที)
                                      const sold = Number(row.sold) || 0;
                                      const perUnit = sold > 0 ? Number(row.qty) / sold
                                        : (sumQty > 0 ? Number(row.qty) / sumQty : 0);
                                      const diff = sold > 0 ? Math.abs(sumQty - sold) : 0;
                                      return (
                                        <>
                                        {diff > 0.01 && (
                                          <div className="text-[11px] text-amber-600 mb-1">
                                            ผลรวมโต๊ะ {sumQty.toFixed(2)} ไม่ตรงกับยอดขายของเมนู {sold.toFixed(2)} — อาจมีบิลที่ไม่มีเลขโต๊ะ
                                          </div>
                                        )}
                                        <div className="flex flex-wrap gap-1.5">
                                          {tbl.rows.map((t, i) => {
                                            const kg = perUnit * (Number(t.qty) || 0);
                                            return (
                                              <span key={i} className="text-xs bg-white border border-emerald-200 rounded px-2 py-0.5 text-gray-600">
                                                โต๊ะ {t.table}
                                                <span className="text-gray-400"> · ขาย </span><span className="font-bold text-emerald-700">{t.qty}</span>
                                                <span className="text-gray-400"> · ใช้ </span><span className="font-bold text-amber-600">{kg.toFixed(2)}</span><span className="text-amber-400"> กก.</span>
                                              </span>
                                            );
                                          })}
                                        </div>
                                        </>
                                      );
                                    })()}
                                    {tbl && !tbl.loading && tbl.rows.length === 0 && <div className="text-xs text-gray-400">ไม่พบข้อมูลโต๊ะ</div>}
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr className="border-t-2 border-emerald-200 bg-emerald-50/60">
                          <td className="px-3 py-2 font-bold text-emerald-800">ยอดรวม</td>
                          <td className="px-3 py-2 text-right font-bold text-emerald-800">
                            {selectedUsageDetails.byMenu.reduce((s, r) => s + (Number(r.sold) || 0), 0).toFixed(2)}
                          </td>
                          <td className="px-3 py-2 text-right font-bold text-emerald-800">
                            {(selectedUsageDetails.posTotal != null
                              ? Number(selectedUsageDetails.posTotal)
                              : selectedUsageDetails.byMenu.reduce((s, r) => s + (Number(r.qty) || 0), 0)
                            ).toFixed(2)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </>
                ) : (
                  <>
                    <p className="text-sm font-semibold text-emerald-800 mb-2">ใช้จากเมนู (ตามยอดขายจริง)</p>
                    <p className="text-sm text-gray-400 py-2">ไม่มีเมนูที่ตัดวัตถุดิบนี้ในช่วงวันที่ที่เลือก</p>
                  </>
                )}
              </div>
            </div>
            <div className="px-5 py-3 border-t bg-gray-50 flex justify-end">
              <button 
                onClick={() => setSelectedUsageDetails(null)}
                className="px-5 py-2 bg-white border border-gray-200 shadow-sm text-gray-700 rounded-lg hover:bg-gray-50 hover:text-gray-900 transition-colors text-sm font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              >
                ปิด
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Received Details Modal */}
      {selectedReceivedDetails && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm transition-opacity" onClick={() => setSelectedReceivedDetails(null)}>
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-sm overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="px-5 py-4 border-b bg-sky-50 flex justify-between items-center">
              <h3 className="font-bold text-sky-800">รายละเอียดการรับสินค้า</h3>
              <button onClick={() => setSelectedReceivedDetails(null)} className="text-sky-400 hover:text-sky-700 font-bold text-xl leading-none">&times;</button>
            </div>
            <div className="p-5 max-h-96 overflow-y-auto">
              <p className="text-sm text-gray-700 mb-4 font-semibold border-b pb-3">{selectedReceivedDetails.name}</p>
              <table className="w-full text-sm text-left border-collapse">
                <thead className="bg-gray-100 border-b">
                  <tr>
                    <th className="px-4 py-2 font-semibold text-gray-700">วันที่</th>
                    <th className="px-4 py-2 font-semibold text-gray-700 text-right">จำนวนรับ</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {Object.entries(selectedReceivedDetails.details).sort(([a], [b]) => a.localeCompare(b)).map(([date, qty], idx) => (
                    <tr key={idx} className="hover:bg-sky-50/50 transition-colors">
                      <td className="px-4 py-3 text-gray-600">{date}</td>
                      <td className="px-4 py-3 text-gray-900 text-right font-bold">{qty}</td>
                    </tr>
                  ))}
                  {Object.keys(selectedReceivedDetails.details).length === 0 && (
                    <tr>
                      <td colSpan="2" className="px-4 py-6 text-center text-gray-400">ไม่มีข้อมูลการรับสินค้า</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="px-5 py-3 border-t bg-gray-50 flex justify-end">
              <button
                onClick={() => setSelectedReceivedDetails(null)}
                className="px-5 py-2 bg-white border border-gray-200 shadow-sm text-gray-700 rounded-lg hover:bg-gray-50 hover:text-gray-900 transition-colors text-sm font-medium focus:outline-none focus:ring-2 focus:ring-sky-500/20"
              >
                ปิด
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Stock Count History Modal */}
      {/* เทียบค่าเฉลี่ย/ค่าเติมเต็มของไอเทมเดียวกันทุกสาขา — ข้อมูลติดมากับรายการสินค้าแล้ว ไม่ต้องยิงเพิ่ม
          ประโยชน์หลักคือเห็นว่าสาขาไหนตั้งไว้ต่างจากชาวบ้านมาก หรือสาขาไหนยังไม่ได้ตั้ง */}
      {selectedCalcBranches && (() => {
        const rows = selectedCalcBranches.rows || [];
        const here = String(selectedCalcBranches.branch || '').toLowerCase();
        // ค่าเฉลี่ยต่อหัวเท่านั้นที่เอามาหาค่ากลางได้ ของโหมดเติมเต็มเป็นคนละหน่วยความหมาย
        const avgs = rows.filter(r => r.calcMode !== 'par' && r.avgPerHead !== '').map(r => r.avgPerHead);
        const mean = avgs.length ? avgs.reduce((a, b) => a + b, 0) / avgs.length : null;
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm" onClick={() => setSelectedCalcBranches(null)}>
            <div className="bg-white rounded-2xl shadow-xl w-full max-w-2xl overflow-hidden animate-in zoom-in-95 duration-200" onClick={e => e.stopPropagation()}>
              <div className="flex items-center justify-between p-4 border-b border-fuchsia-100 bg-fuchsia-50/50">
                <h3 className="font-bold text-fuchsia-800">ค่าเฉลี่ยของแต่ละสาขา</h3>
                <button onClick={() => setSelectedCalcBranches(null)} className="text-fuchsia-400 hover:text-fuchsia-700 font-bold text-xl leading-none">&times;</button>
              </div>
              <div className="p-4 max-h-[65vh] overflow-y-auto">
                <p className="text-sm text-gray-700 mb-1 font-semibold">{selectedCalcBranches.name}</p>
                <p className="text-xs text-gray-400 mb-4 border-b pb-3">
                  รหัส {selectedCalcBranches.productId}
                  {selectedCalcBranches.unit && ` · หน่วย ${selectedCalcBranches.unit}`}
                  {mean !== null && <span className="ml-2 text-fuchsia-500">· เฉลี่ยของ {avgs.length} สาขาที่คิดแบบต่อหัว = {Number(mean.toFixed(4))}</span>}
                </p>

                {rows.length === 0 ? (
                  <div className="text-center py-8 text-gray-400 text-sm">ยังไม่มีสาขาไหนตั้งค่าไว้</div>
                ) : (
                  <div className="overflow-x-auto border border-fuchsia-100 rounded-xl">
                    <table className="min-w-full text-sm">
                      <thead>
                        <tr className="bg-fuchsia-50/70">
                          <th className="px-3 py-2 text-left text-xs font-bold text-fuchsia-800 uppercase whitespace-nowrap">สาขา</th>
                          <th className="px-3 py-2 text-center text-xs font-bold text-fuchsia-800 uppercase whitespace-nowrap">วิธีคิด</th>
                          <th className="px-3 py-2 text-right text-xs font-bold text-fuchsia-800 uppercase whitespace-nowrap">ค่าเฉลี่ยต่อหัว</th>
                          <th className="px-3 py-2 text-right text-xs font-bold text-fuchsia-800 uppercase whitespace-nowrap">ค่าเติมเต็ม</th>
                          <th className="px-3 py-2 text-right text-xs font-bold text-fuchsia-800 uppercase whitespace-nowrap" title="ค่าเฉลี่ยต่อหัวของสาขานี้ ต่างจากค่าเฉลี่ยของทุกสาขากี่เปอร์เซ็นต์">ต่างจากค่ากลาง</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {rows.map((r, i) => {
                          const isHere = String(r.branch).toLowerCase() === here;
                          const isPar = r.calcMode === 'par';
                          // เทียบเฉพาะสาขาที่คิดแบบต่อหัวเหมือนกัน ของโหมดเติมเต็มเทียบกันไม่ได้
                          const diff = (!isPar && r.avgPerHead !== '' && mean) ? (r.avgPerHead - mean) / mean * 100 : null;
                          return (
                            <tr key={`${r.branch}-${i}`} className={isHere ? 'bg-fuchsia-50/60' : 'hover:bg-gray-50/50'}>
                              <td className={`px-3 py-2.5 whitespace-nowrap ${isHere ? 'font-bold text-fuchsia-800' : 'text-gray-700'}`}>
                                {String(r.branch).toUpperCase()}
                                {isHere && <span className="ml-1.5 text-[10px] font-normal text-fuchsia-500">(สาขาที่ดูอยู่)</span>}
                              </td>
                              <td className="px-3 py-2.5 text-center">
                                {isPar
                                  ? <span className="inline-block px-1.5 py-0.5 rounded bg-fuchsia-600 text-white text-[10px] font-semibold">เติมเต็ม</span>
                                  : <span className="text-[11px] text-gray-500">ต่อหัว</span>}
                              </td>
                              <td className={`px-3 py-2.5 text-right font-mono ${isPar ? 'text-gray-300' : 'font-semibold text-fuchsia-700'}`}
                                title={isPar ? 'สาขานี้คิดแบบเติมเต็ม ค่านี้จึงไม่ได้ใช้' : ''}>
                                {r.avgPerHead === '' ? '—' : r.avgPerHead}
                              </td>
                              <td className={`px-3 py-2.5 text-right font-mono ${isPar ? 'font-semibold text-fuchsia-700' : 'text-gray-300'}`}
                                title={isPar ? '' : 'สาขานี้คิดแบบต่อหัว ค่านี้จึงไม่ได้ใช้'}>
                                {r.parQty === '' ? '—' : r.parQty}
                              </td>
                              <td className={`px-3 py-2.5 text-right font-mono text-xs ${diff === null ? 'text-gray-300'
                                : Math.abs(diff) >= 30 ? 'font-bold text-red-500' : 'text-gray-400'}`}>
                                {diff === null ? '—' : `${diff > 0 ? '+' : ''}${diff.toFixed(0)}%`}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                <p className="text-[11px] text-gray-400 mt-3 leading-relaxed">
                  ค่าพวกนี้สาขาตั้งเองในหน้านับสต๊อก (ระบบ Narai-branch) หน้านี้ดูอย่างเดียว ·{' '}
                  <span className="text-gray-500">ต่อหัว</span> = ยอดเบิก คิดจาก ค่านี้ × จำนวนหัวลูกค้าคาดการณ์ - คงเหลือ ·{' '}
                  <span className="text-gray-500">เติมเต็ม</span> = ยอดเบิก คิดจาก ค่านี้ - คงเหลือ (ไม่ใช้จำนวนหัวลูกค้า) ·
                  สาขาที่ไม่ได้อยู่ในตารางคือยังไม่เคยตั้งค่าไอเทมตัวนี้ · ช่องแดงคือต่างจากค่ากลางเกิน 30%
                </p>
              </div>
              <div className="p-4 border-t border-gray-100 bg-gray-50 flex justify-end">
                <button
                  className="px-4 py-2 bg-fuchsia-100 text-fuchsia-700 rounded-lg text-sm font-medium hover:bg-fuchsia-200 transition-colors"
                  onClick={() => setSelectedCalcBranches(null)}
                >
                  ปิดหน้าต่าง
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {selectedStockHistory && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm" onClick={() => setSelectedStockHistory(null)}>
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-md overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="px-5 py-4 border-b bg-indigo-50 flex justify-between items-center">
              <h3 className="font-bold text-indigo-800">ประวัติการนับสต็อก</h3>
              <button onClick={() => setSelectedStockHistory(null)} className="text-indigo-400 hover:text-indigo-700 font-bold text-xl leading-none">&times;</button>
            </div>
            <div className="p-5 max-h-96 overflow-y-auto">
              <p className="text-sm text-gray-700 mb-4 font-semibold border-b pb-3">{selectedStockHistory.name}</p>
              <table className="w-full text-sm text-left border-collapse">
                <thead className="bg-gray-100 border-b">
                  <tr>
                    <th className="px-4 py-2 font-semibold text-gray-700">วันที่นับ</th>
                    <th className="px-4 py-2 font-semibold text-gray-700 text-right">ยอดคงเหลือ</th>
                    <th className="px-4 py-2 font-semibold text-gray-700">ผู้นับ</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {[...selectedStockHistory.history].reverse().map((entry, idx) => {
                    const isLatest = idx === 0;
                    return (
                      <tr
                        key={idx}
                        className={`transition-colors ${isLatest ? 'bg-indigo-50 font-semibold' : 'hover:bg-gray-50'}`}
                      >
                        <td className="px-4 py-3 text-gray-700">
                          {entry.date}
                          {isLatest && <span className="ml-2 text-[10px] bg-indigo-500 text-white px-1.5 py-0.5 rounded-full">ล่าสุด</span>}
                        </td>
                        <td className={`px-4 py-3 text-right font-bold ${isLatest ? 'text-indigo-700' : 'text-gray-800'}`}>
                          {entry.remaining}
                        </td>
                        <td className="px-4 py-3 text-gray-500 text-xs">{entry.counter || '-'}</td>
                      </tr>
                    );
                  })}
                  {selectedStockHistory.history.length === 0 && (
                    <tr>
                      <td colSpan="3" className="px-4 py-6 text-center text-gray-400">ไม่มีข้อมูลประวัติ</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="px-5 py-3 border-t bg-gray-50 flex justify-end">
              <button
                onClick={() => setSelectedStockHistory(null)}
                className="px-5 py-2 bg-white border border-gray-200 shadow-sm text-gray-700 rounded-lg hover:bg-gray-50 transition-colors text-sm font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              >
                ปิด
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pending Orders Modal */}
      {showPendingModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm" onClick={() => setShowPendingModal(false)}>
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-2xl overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="px-5 py-4 border-b bg-amber-50 flex justify-between items-center">
              <h3 className="font-bold text-amber-800 flex items-center gap-2">
                <FileText className="w-5 h-5" />
                ใบเบิกที่ยังไม่ได้รับของ
              </h3>
              <button onClick={() => setShowPendingModal(false)} className="text-amber-400 hover:text-amber-700 font-bold text-xl leading-none">&times;</button>
            </div>
            <div className="p-5 max-h-[60vh] overflow-y-auto">
              {pendingOrders.length === 0 ? (
                <div className="text-center py-10 text-gray-400">
                  <ClipboardList className="w-10 h-10 mx-auto mb-3 opacity-40" />
                  <p>ไม่มีใบเบิกค้างในขณะนี้</p>
                </div>
              ) : (
                <table className="w-full text-sm border-collapse">
                  <thead className="bg-amber-50 border-b">
                    <tr>
                      <th className="px-4 py-2 text-left text-amber-800 font-semibold">เลขที่ใบเบิก</th>
                      <th className="px-4 py-2 text-left text-amber-800 font-semibold">วันที่เบิก</th>
                      <th className="px-4 py-2 text-center text-amber-800 font-semibold">สถานะ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {pendingOrders.map((order, idx) => {
                      const no = order.no || order.No || order.Ord_No || '-';
                      const date = order.deldate || order.DelDate || order.Ord_DelDate || order.date || '-';
                      const status = order.status || order.Status || order.Ord_Status || 'รอรับ';
                      return (
                        <tr key={idx} className="hover:bg-amber-50/50 transition-colors">
                          <td className="px-4 py-3 font-mono font-semibold text-amber-700">{no}</td>
                          <td className="px-4 py-3 text-gray-600">{String(date).split('T')[0]}</td>
                          <td className="px-4 py-3 text-center">
                            <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-700">{status}</span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
            <div className="px-5 py-3 border-t bg-gray-50 flex justify-end">
              <button
                onClick={() => setShowPendingModal(false)}
                className="px-5 py-2 bg-white border border-gray-200 shadow-sm text-gray-700 rounded-lg hover:bg-gray-50 transition-colors text-sm font-medium"
              >
                ปิด
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Withdrawal (ใบเบิก) Modal */}
      {showWithdrawalModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm" onClick={() => setShowWithdrawalModal(false)}>
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-3xl overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="px-5 py-4 border-b bg-sky-50 flex justify-between items-center">
              <h3 className="font-bold text-sky-800 flex items-center gap-2">
                <FileText className="w-5 h-5" />
                ใบเบิก · {branchLabel}
                <span className="text-sky-500 font-normal text-sm">({withdrawalDocs.length} ใบ · {apiStartDate} ถึง {apiEndDate})</span>
              </h3>
              <button onClick={() => setShowWithdrawalModal(false)} className="text-sky-400 hover:text-sky-700 font-bold text-xl leading-none">&times;</button>
            </div>
            <div className="p-5 max-h-[65vh] overflow-y-auto">
              {withdrawalDocs.length === 0 ? (
                <div className="text-center py-10 text-gray-400">
                  <FileText className="w-10 h-10 mx-auto mb-3 opacity-40" />
                  <p>ไม่พบใบเบิกในช่วงวันที่ที่เลือก</p>
                </div>
              ) : (
                <table className="w-full text-sm border-collapse">
                  <thead className="bg-sky-50 border-b">
                    <tr>
                      <th className="px-4 py-2 text-left text-sky-800 font-semibold">เลขที่ใบเบิก</th>
                      <th className="px-4 py-2 text-left text-sky-800 font-semibold">วันที่</th>
                      <th className="px-4 py-2 text-right text-sky-800 font-semibold">จำนวนรายการ</th>
                      <th className="px-4 py-2 text-right text-sky-800 font-semibold">ยอดรวม (จำนวน)</th>
                      <th className="px-4 py-2 text-right text-sky-800 font-semibold">มูลค่า (บาท)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {withdrawalDocs.map((doc) => {
                      const key = doc.invNo || `DOC-${doc.docNo}`;
                      const isOpen = expandedDoc === key;
                      return (
                        <React.Fragment key={key}>
                          <tr className="hover:bg-sky-50/50 cursor-pointer transition-colors" onClick={() => setExpandedDoc(isOpen ? null : key)}>
                            <td className="px-4 py-3 font-mono font-semibold text-sky-700">
                              <span className="inline-block w-3 text-sky-400">{isOpen ? '▾' : '▸'}</span> {doc.invNo || `(${doc.docNo})`}
                            </td>
                            <td className="px-4 py-3 text-gray-600">{doc.docDate}</td>
                            <td className="px-4 py-3 text-right text-gray-700">{doc.itemCount}</td>
                            <td className="px-4 py-3 text-right font-semibold text-gray-800">{doc.totalQty}</td>
                            <td className="px-4 py-3 text-right font-semibold text-gray-800">{doc.totalAmt.toLocaleString('th-TH', { minimumFractionDigits: 2 })}</td>
                          </tr>
                          {isOpen && (
                            <tr className="bg-gray-50/70">
                              <td colSpan="5" className="px-4 py-3">
                                <table className="w-full text-xs border-collapse">
                                  <thead className="bg-white border-b">
                                    <tr>
                                      <th className="px-3 py-2 text-left text-gray-500 font-semibold">รหัส</th>
                                      <th className="px-3 py-2 text-left text-gray-500 font-semibold">ชื่อสินค้า</th>
                                      <th className="px-3 py-2 text-right text-gray-500 font-semibold">จำนวน</th>
                                      <th className="px-3 py-2 text-left text-gray-500 font-semibold">หน่วย</th>
                                      <th className="px-3 py-2 text-right text-gray-500 font-semibold">ราคา/หน่วย</th>
                                      <th className="px-3 py-2 text-right text-gray-500 font-semibold">มูลค่า</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y">
                                    {doc.items.map((it, i) => (
                                      <tr key={i} className="hover:bg-sky-50/40">
                                        <td className="px-3 py-2 font-mono text-gray-500">{it.itemCode}</td>
                                        <td className="px-3 py-2 text-gray-800">{it.itemName}</td>
                                        <td className="px-3 py-2 text-right font-semibold text-sky-700">{it.qty}</td>
                                        <td className="px-3 py-2 text-gray-500">{it.unit}</td>
                                        <td className="px-3 py-2 text-right text-gray-600">{it.unitPrice}</td>
                                        <td className="px-3 py-2 text-right text-gray-700">{it.amount.toLocaleString('th-TH', { minimumFractionDigits: 2 })}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
            <div className="px-5 py-3 border-t bg-gray-50 flex justify-end">
              <button onClick={() => setShowWithdrawalModal(false)} className="px-5 py-2 bg-white border border-gray-200 shadow-sm text-gray-700 rounded-lg hover:bg-gray-50 transition-colors text-sm font-medium">ปิด</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
