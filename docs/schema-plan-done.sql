/* วันที่ส่งที่แพลนไปแล้ว (จัดซื้อ → แพลนสินค้า) — ฐาน InventoryNarai
   ปกติไม่ต้องรันเอง ระบบสร้างให้ตอนทำเครื่องหมายครั้งแรก (lib/planDoneSql.mjs)
   รันด้วย sa ครั้งเดียว เฉพาะตอนที่ login ของเว็บไม่มีสิทธิ์สร้างตาราง */
IF OBJECT_ID(N'dbo.plan_done_date', N'U') IS NULL
CREATE TABLE dbo.plan_done_date (
    deliver_date DATE          NOT NULL,
    as_of        VARCHAR(19)   NOT NULL,   -- เวลาที่คีย์ของใบล่าสุดที่เห็นตอนกดแพลน
    done_by      NVARCHAR(100) NULL,
    done_at      DATETIME2(0)  NOT NULL CONSTRAINT DF_plan_done_date_at DEFAULT (SYSDATETIME()),
    CONSTRAINT PK_plan_done_date PRIMARY KEY (deliver_date)
);
GO
