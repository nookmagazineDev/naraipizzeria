// เดิมเป็น Edge Function — Vercel Edge runtime มี hard timeout ราว ~25 วินาที
// ซึ่งไม่พอกับข้อมูลรายการระดับไอเทม (มากกว่ายอดบิลหลายเท่า) เวลาดึงทุกสาขา
// พร้อมกันในช่วงกว้าง ทำให้ได้หน้า error ของแพลตฟอร์ม ("An error occurred...")
// แทน JSON แล้วฝั่งเว็บ parse ไม่ออก → เปลี่ยนเป็น Node.js serverless function
// ธรรมดา (เหมือน API อื่นในโปรเจกต์) เพื่อใช้ maxDuration ที่นานกว่า Edge ได้มาก
export const config = { maxDuration: 60 };

import { explainHostError, explainUpstreamError } from '../../lib/directRoute';
import { fetchHumlai, mergeHumlai } from '../../lib/humlaiMerge';

const STORE_API_BASE = process.env.STORE_API_BASE || 'https://api.khanoykorshabu.com';

export default async function handler(req, res) {
  const { start, end, outlet } = req.query;
  if (!start || !end) {
    return res.status(400).json({ error: 'start and end required' });
  }

  try {
    let url = `${STORE_API_BASE}/ctranbetweendate?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`;
    if (outlet) url += `&outlet=${encodeURIComponent(outlet)}`;
    // รายการขายของสาขาที่ใช้ HumLaiPOS (เช่น UHC) — ยิงคู่ขนาน ล้มเองได้โดยไม่ลากยอดหลักไปด้วย
    const humlai = fetchHumlai(STORE_API_BASE, 'ctran', { start, end, outlet });
    const upstream = await fetch(url, {
      cache: 'no-store',
      signal: AbortSignal.timeout(55000),
      headers: { 'ngrok-skip-browser-warning': 'true' },
    });
    // host-server ส่งสาเหตุจริงมาใน body — ต้องอ่านมาบอกต่อ ไม่งั้นหน้าเว็บเห็นแค่เลขสถานะ
    if (!upstream.ok) throw await explainUpstreamError(upstream, { base: STORE_API_BASE });
    const data = await upstream.json();
    return res.status(200).json(mergeHumlai(data, await humlai));
  } catch (err) {
    // แปล error ให้บอกได้ว่าต้องไปดูตรงไหนต่อ — ของเดิมคืนข้อความดิบอย่าง
    // "The operation was aborted due to timeout" ซึ่งอ่านแล้วเดาไม่ถูกว่าใครไม่ตอบ
    // err.explained = แปลมาจาก body ของ host API แล้ว (ดู explainUpstreamError) ห้ามแปลซ้ำ
    const explained = err?.explained
      ? err
      : explainHostError(err, { base: STORE_API_BASE, timeoutMs: 55000 });
    console.error('Detail API proxy error:', explained.message);
    return res.status(502).json({ error: explained.message });
  }
}
