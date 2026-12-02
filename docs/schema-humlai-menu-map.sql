-- ════════════════════════════════════════════════════════════
--  ตารางจับคู่เมนู HumLaiPOS → เมนูเดิมของ QC/RD (qcrd_menu)  — ดู docs/humlai-sales.md
--
--  เป็นแค่ตารางลิงก์ ไม่ได้สร้างเมนูใหม่ใน qcrd_menu
--  ยอดขายของเมนูที่ยังไม่ผูก ยังนับเข้ายอดสาขาครบ (itemCode = 'HL:<id>') แค่ไม่มีต้นทุน/ยอดใช้วัตถุดิบ
--
--  รันที่เครื่องออฟฟิศด้วย sa (SSMS) — รันซ้ำได้ ไม่ทับคู่ที่ผูกไว้แล้ว
-- ════════════════════════════════════════════════════════════
USE InventoryNarai;
GO

IF OBJECT_ID(N'dbo.humlai_menu_map', N'U') IS NULL
CREATE TABLE dbo.humlai_menu_map (
    hl_menu_id   NVARCHAR(60)  NOT NULL PRIMARY KEY,   -- HumLaiPOS.dbo.Menu.id (เช่น HL00014)
    hl_menu_name NVARCHAR(300) NULL,                   -- ชื่อตอนผูก (ไว้ดูเฉย ๆ ชื่อจริงอ่านจากต้นทาง)
    menu_code    NVARCHAR(50)  NULL,                   -- qcrd_menu.menu_code · NULL = ตั้งใจยังไม่ผูก
    match_type   NVARCHAR(20)  NULL,                   -- auto-name = ชื่อตรงกันพอดี · manual = คนเลือก
    note         NVARCHAR(500) NULL,
    updated_at   DATETIME2(0)  NOT NULL DEFAULT SYSDATETIME()
);
GO

-- ── ผูกอัตโนมัติ: ชื่อเมนูตรงกันพอดี (ตัดช่องว่างหัวท้าย) กับเมนูรหัส HM เพียงตัวเดียว ──
--    ชื่อที่มี HM ซ้ำกันหลายตัว หรือไม่มีเลย จะไม่ถูกผูก — ต้องเลือกเอง (ด้านล่าง)
;WITH hm AS (
    SELECT LTRIM(RTRIM(menu_name)) AS nm, MIN(menu_code) AS menu_code, COUNT(*) AS n
    FROM dbo.qcrd_menu
    WHERE menu_code LIKE 'HM%'
    GROUP BY LTRIM(RTRIM(menu_name))
)
INSERT INTO dbo.humlai_menu_map (hl_menu_id, hl_menu_name, menu_code, match_type, note)
SELECT m.id, m.name, hm.menu_code, N'auto-name', N'ชื่อตรงกันพอดี'
FROM HumLaiPOS.dbo.Menu m
JOIN hm ON hm.nm = LTRIM(RTRIM(m.name)) COLLATE DATABASE_DEFAULT AND hm.n = 1
WHERE NOT EXISTS (SELECT 1 FROM dbo.humlai_menu_map x WHERE x.hl_menu_id = m.id COLLATE DATABASE_DEFAULT);
GO

-- ── ผูกเอง: เปลี่ยน HL…/HM… ให้ตรงแล้วรันทีละบรรทัด ──
-- ตัวอย่าง "ข้าวมันไก่หำไหล" (HL00014) มีเมนูเดิมชื่อ "ชุดข้าวมันไก่หำไหล" สองตัว HM000001 / HM000009
-- MERGE dbo.humlai_menu_map AS t USING (SELECT N'HL00014' AS id) s ON t.hl_menu_id = s.id
--   WHEN MATCHED THEN UPDATE SET menu_code = N'HM000001', match_type = N'manual', updated_at = SYSDATETIME()
--   WHEN NOT MATCHED THEN INSERT (hl_menu_id, menu_code, match_type) VALUES (s.id, N'HM000001', N'manual');

-- ── ตรวจผล: เมนู HumLai ทุกตัว + ผูกกับอะไร ──
SELECT m.id, m.name, mm.menu_code, q.menu_name AS mapped_name, mm.match_type
FROM HumLaiPOS.dbo.Menu m
LEFT JOIN dbo.humlai_menu_map mm ON mm.hl_menu_id = m.id COLLATE DATABASE_DEFAULT
LEFT JOIN dbo.qcrd_menu q ON q.menu_code = mm.menu_code
ORDER BY CASE WHEN mm.menu_code IS NULL THEN 0 ELSE 1 END, m.Seq;
GO

-- ── สิทธิ์: login ที่ host-server ใช้ต้องอ่าน HumLaiPOS ได้ (ถ้ายังไม่ได้ให้) ──
-- DECLARE @login SYSNAME = N'narai_app';
-- USE HumLaiPOS; IF DATABASE_PRINCIPAL_ID(N'narai_app') IS NULL CREATE USER [narai_app] FOR LOGIN [narai_app];
--                ALTER ROLE db_datareader ADD MEMBER [narai_app];
