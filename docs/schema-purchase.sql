/* ใบสั่งซื้อ ใบรับของ ยอดนับคลังกลาง และสถานที่จัดส่ง (จัดซื้อ → ใบสั่งซื้อ PO) — ฐาน InventoryNarai
   ปกติไม่ต้องรันเอง ระบบสร้างให้ตอนบันทึกครั้งแรก (lib/purchaseSql.mjs, lib/receiptSql.mjs, lib/warehouseSql.mjs, lib/placeSql.mjs — แก้โครงตารางต้องแก้ทั้งสองที่)
   รันด้วย sa ครั้งเดียว เฉพาะตอนที่ login ของเว็บไม่มีสิทธิ์สร้างตาราง (รันซ้ำได้ ของเดิมไม่หาย) */
IF OBJECT_ID(N'dbo.po_vendor', N'U') IS NULL
CREATE TABLE dbo.po_vendor (
  vendor_id   INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_po_vendor PRIMARY KEY,
  code        VARCHAR(10)   NOT NULL CONSTRAINT UQ_po_vendor_code UNIQUE,
  name        NVARCHAR(200) NOT NULL,
  tax_id      VARCHAR(20)   NULL,
  branch      NVARCHAR(100) NULL,
  address     NVARCHAR(500) NULL,
  contact     NVARCHAR(100) NULL,
  phone       NVARCHAR(100) NULL,
  email       NVARCHAR(200) NULL,
  credit_days INT           NOT NULL DEFAULT (0),
  lead_days   INT           NOT NULL DEFAULT (0),
  vat         VARCHAR(4)    NOT NULL DEFAULT ('ex'),
  bank        NVARCHAR(300) NULL,
  note        NVARCHAR(500) NULL,
  active      BIT           NOT NULL DEFAULT (1),
  ver         INT           NOT NULL DEFAULT (1)
);
GO

IF OBJECT_ID(N'dbo.po_item_source', N'U') IS NULL
CREATE TABLE dbo.po_item_source (
  item_key   NVARCHAR(50)  NOT NULL,
  vendor_id  INT           NOT NULL,
  item_code  NVARCHAR(50)  NOT NULL,
  unit       NVARCHAR(50)  NOT NULL,
  conv       DECIMAL(18,4) NOT NULL DEFAULT (1),
  price      DECIMAL(18,4) NOT NULL DEFAULT (0),
  moq        DECIMAL(18,4) NOT NULL DEFAULT (1),
  vcode      NVARCHAR(50)  NULL,
  is_main    BIT           NOT NULL DEFAULT (0),
  updated_at DATETIME2(0)  NOT NULL DEFAULT (SYSDATETIME()),
  CONSTRAINT PK_po_item_source PRIMARY KEY (item_key, vendor_id)
);
GO

IF OBJECT_ID(N'dbo.po_order', N'U') IS NULL
CREATE TABLE dbo.po_order (
  po_id          INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_po_order PRIMARY KEY,
  po_no          VARCHAR(20)   NOT NULL CONSTRAINT UQ_po_order_no UNIQUE,
  req_id         VARCHAR(40)   NOT NULL CONSTRAINT UQ_po_order_req UNIQUE,
  rev            INT           NOT NULL DEFAULT (0),
  po_date        DATE          NOT NULL,
  due_date       DATE          NOT NULL,
  vendor_id      INT           NOT NULL,
  vendor_name    NVARCHAR(200) NOT NULL,
  vendor_tax_id  VARCHAR(20)   NULL,
  vendor_branch  NVARCHAR(100) NULL,
  vendor_address NVARCHAR(500) NULL,
  vendor_contact NVARCHAR(100) NULL,
  vendor_phone   NVARCHAR(100) NULL,
  ship_to        NVARCHAR(100) NOT NULL,
  credit_days    INT           NOT NULL DEFAULT (0),
  vat            VARCHAR(4)    NOT NULL DEFAULT ('ex'),
  disc           DECIMAL(18,4) NOT NULL DEFAULT (0),
  note           NVARCHAR(500) NULL,
  status         VARCHAR(12)   NOT NULL DEFAULT ('draft'),
  closed         BIT           NOT NULL DEFAULT (0),
  sub_total      DECIMAL(18,2) NOT NULL DEFAULT (0),
  vat_amount     DECIMAL(18,2) NOT NULL DEFAULT (0),
  net_total      DECIMAL(18,2) NOT NULL DEFAULT (0),
  ver            INT           NOT NULL DEFAULT (1),
  created_by     NVARCHAR(100) NULL,
  approved_by    NVARCHAR(100) NULL,
  approved_at    DATETIME2(0)  NULL,
  INDEX IX_po_order_date (po_date),
  INDEX IX_po_order_vendor (vendor_id, po_date)
);
GO

IF OBJECT_ID(N'dbo.po_order_line', N'U') IS NULL
CREATE TABLE dbo.po_order_line (
  po_id      INT           NOT NULL,
  seq        INT           NOT NULL,
  item_key   NVARCHAR(50)  NOT NULL,
  item_code  NVARCHAR(50)  NOT NULL,
  item_name  NVARCHAR(300) NOT NULL,
  stock_unit NVARCHAR(50)  NULL,
  unit       NVARCHAR(50)  NOT NULL,
  conv       DECIMAL(18,4) NOT NULL DEFAULT (1),
  vcode      NVARCHAR(50)  NULL,
  qty        DECIMAL(18,4) NOT NULL DEFAULT (0),
  price      DECIMAL(18,4) NOT NULL DEFAULT (0),
  disc       DECIMAL(18,4) NOT NULL DEFAULT (0),
  store_qty  DECIMAL(18,4) NULL,
  ask_qty    DECIMAL(18,4) NULL,
  CONSTRAINT PK_po_order_line PRIMARY KEY (po_id, seq),
  INDEX IX_po_order_line_item (item_key)
);
GO

IF OBJECT_ID(N'dbo.po_log', N'U') IS NULL
CREATE TABLE dbo.po_log (
  log_id BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_po_log PRIMARY KEY,
  kind   VARCHAR(10)    NOT NULL,
  ref    NVARCHAR(50)   NOT NULL,
  at     DATETIME2(0)   NOT NULL DEFAULT (SYSDATETIME()),
  by_who NVARCHAR(100)  NULL,
  act    NVARCHAR(100)  NOT NULL,
  detail NVARCHAR(MAX)  NULL,
  INDEX IX_po_log_ref (kind, ref)
);
GO

IF OBJECT_ID(N'dbo.po_setting', N'U') IS NULL
CREATE TABLE dbo.po_setting (
  k VARCHAR(30)   NOT NULL CONSTRAINT PK_po_setting PRIMARY KEY,
  v NVARCHAR(500) NULL
);
GO

IF OBJECT_ID(N'dbo.po_receipt', N'U') IS NULL
CREATE TABLE dbo.po_receipt (
  gr_id       INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_po_receipt PRIMARY KEY,
  gr_no       VARCHAR(20)   NOT NULL CONSTRAINT UQ_po_receipt_no UNIQUE,
  req_id      VARCHAR(40)   NOT NULL CONSTRAINT UQ_po_receipt_req UNIQUE,
  kind        VARCHAR(10)   NOT NULL,
  po_id       INT           NULL,
  gr_date     DATE          NOT NULL,
  vendor_id   INT           NULL,
  vendor_name NVARCHAR(200) NOT NULL,
  dest        NVARCHAR(100) NOT NULL,
  inv_no      NVARCHAR(50)  NULL,
  inv_total   DECIMAL(18,2) NULL,
  vat         VARCHAR(4)    NOT NULL DEFAULT ('none'),
  disc        DECIMAL(18,4) NOT NULL DEFAULT (0),
  why         NVARCHAR(200) NULL,
  note        NVARCHAR(500) NULL,
  status      VARCHAR(10)   NOT NULL,
  net_total   DECIMAL(18,2) NOT NULL DEFAULT (0),
  ver         INT           NOT NULL DEFAULT (1),
  created_by  NVARCHAR(100) NULL,
  checked_by  NVARCHAR(100) NULL,
  INDEX IX_po_receipt_date (gr_date),
  INDEX IX_po_receipt_po (po_id),
  INDEX IX_po_receipt_vendor (vendor_id, gr_date)
);
GO

IF OBJECT_ID(N'dbo.po_receipt_line', N'U') IS NULL
CREATE TABLE dbo.po_receipt_line (
  gr_id      INT           NOT NULL,
  seq        INT           NOT NULL,
  item_key   NVARCHAR(50)  NOT NULL,
  item_code  NVARCHAR(50)  NOT NULL,
  item_name  NVARCHAR(300) NOT NULL,
  stock_unit NVARCHAR(50)  NULL,
  unit       NVARCHAR(50)  NOT NULL,
  conv       DECIMAL(18,4) NOT NULL DEFAULT (1),
  qty        DECIMAL(18,4) NOT NULL,
  price      DECIMAL(18,4) NOT NULL DEFAULT (0),
  disc       DECIMAL(18,4) NOT NULL DEFAULT (0),
  in_po      BIT           NOT NULL DEFAULT (0),
  ord_qty    DECIMAL(18,4) NULL,
  store_qty  DECIMAL(18,4) NULL,
  rem_qty    DECIMAL(18,4) NULL,
  po_price   DECIMAL(18,4) NULL,
  why        NVARCHAR(200) NULL,
  CONSTRAINT PK_po_receipt_line PRIMARY KEY (gr_id, seq),
  INDEX IX_po_receipt_line_item (item_key)
);
GO

IF OBJECT_ID(N'dbo.po_stock_count', N'U') IS NULL
CREATE TABLE dbo.po_stock_count (
  count_id   INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_po_stock_count PRIMARY KEY,
  item_key   NVARCHAR(50)  NOT NULL,
  item_code  NVARCHAR(50)  NOT NULL,
  item_name  NVARCHAR(300) NOT NULL,
  unit       NVARCHAR(50)  NULL,
  count_date DATE          NOT NULL,
  qty        DECIMAL(18,4) NOT NULL,
  note       NVARCHAR(500) NULL,
  by_who     NVARCHAR(100) NULL,
  at         DATETIME2(0)  NOT NULL DEFAULT (SYSDATETIME()),
  INDEX IX_po_stock_count_item (item_key, count_date DESC, count_id DESC)
);
GO

IF COL_LENGTH(N'dbo.po_order', N'ship_address') IS NULL
ALTER TABLE dbo.po_order ADD ship_address NVARCHAR(500) NULL, ship_stock VARCHAR(2) NULL;
GO

IF COL_LENGTH(N'dbo.po_receipt', N'stock') IS NULL
ALTER TABLE dbo.po_receipt ADD stock VARCHAR(2) NULL;
GO

IF OBJECT_ID(N'dbo.po_place', N'U') IS NULL
CREATE TABLE dbo.po_place (
  place_id   INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_po_place PRIMARY KEY,
  name       NVARCHAR(60)  NOT NULL,
  address    NVARCHAR(300) NULL,
  contact    NVARCHAR(100) NULL,
  stock      VARCHAR(2)    NOT NULL DEFAULT ('no'),
  is_default BIT           NOT NULL DEFAULT (0),
  active     BIT           NOT NULL DEFAULT (1),
  ver        INT           NOT NULL DEFAULT (1)
);
GO
