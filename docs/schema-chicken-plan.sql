-- ════════════════════════════════════════════════════════════
--  ค่าตั้งของ QC/RD › แพลนเตรียมข้าวมันไก่ (ใช้ร่วมกันทุกเครื่อง) — ดู lib/chickenPlanSql.mjs
--
--  ปกติไม่ต้องรันเอง: ระบบสร้างตารางให้ตอนบันทึกครั้งแรก
--  รันไฟล์นี้ด้วย sa (SSMS) เฉพาะเมื่อหน้าเว็บขึ้นว่าไม่มีสิทธิ์สร้างตาราง — รันซ้ำได้ ไม่ทับข้อมูลเดิม
-- ════════════════════════════════════════════════════════════
USE InventoryNarai;
GO

IF OBJECT_ID(N'dbo.chicken_plan_setting', N'U') IS NULL
CREATE TABLE dbo.chicken_plan_setting (
    scope      NVARCHAR(40)  NOT NULL,   -- 'settings' = สูตร (ทุกสาขาใช้ร่วมกัน) · 'excluded:<outletId>' = วันที่ตัดออก
    item       NVARCHAR(80)  NOT NULL,   -- ช่องที่แก้ เช่น menus.hainan.boiled · หรือวันที่ YYYY-MM-DD
    value      DECIMAL(18,4) NOT NULL,   -- เก็บเฉพาะช่องที่ต่างจากค่าตั้งต้นใน lib/chickenPlan.js
    updated_by NVARCHAR(100) NULL,
    updated_at DATETIME2(0)  NOT NULL CONSTRAINT DF_chicken_plan_setting_updated DEFAULT (SYSDATETIME()),
    CONSTRAINT PK_chicken_plan_setting PRIMARY KEY (scope, item)
);
GO
