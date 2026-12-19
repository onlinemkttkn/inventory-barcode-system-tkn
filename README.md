# TKN Inventory Barcode

[ลดเวลาเปิดหน้าและโหลดข้อมูล รุ่น 5.50.0](PERFORMANCE-20261219.md)

[POS Event บนมือถือ/iPad และพิมพ์บิล รุ่น 5.49.1](EVENT-TOUCH-PRINT-20261218.md)

[POS มือถือและ iPad รุ่น 5.48.0](POS-TOUCH-20261218.md)

[Event archive and history recovery 5.47.0](EVENT-HISTORY-20261218.md)

[Event cashier PIN 5.46.0](EVENT-CASHIER-20261218.md)

[POS mode selection and shared Event navigation 5.45.1](POS-MODES-20261218.md)

[Full page and workflow audit 5.44.0](FULL-PAGE-AUDIT-20261217.md)

[Inventory workbench audit](INVENTORY-WORKBENCH-AUDIT-20261217.md)

[Receiving workflow audit and guide](RECEIVING-WORKFLOW-20261217.md)

คู่มือเมนูและหน้าทำงานบนคอมพิวเตอร์ มือถือ และแท็บเล็ต: [UI-GUIDE-20261217.md](UI-GUIDE-20261217.md)

ระบบสินค้า บาร์โค้ด สต็อกสาขา POS สมาชิก จัดซื้อ และรายงาน

โมดูลขายนอกสถานที่ รองรับหลาย Event พร้อมกัน รุ่น 5.42.0 อ่านวิธีเตรียมเครื่อง ขายออฟไลน์ และคืนสต็อกที่ [EVENT-POS-20261216.md](EVENT-POS-20261216.md)

การแก้หน้าทับกันและผลตรวจทุกหน้า รุ่น 5.34.2 อยู่ใน [LAYOUT-AUDIT-20261216.md](LAYOUT-AUDIT-20261216.md)

มาตรฐาน QR ต้นทุนแฝง และฉลากสินค้าร่วมกันรุ่น 5.34.0 อยู่ใน [PRODUCT-LABEL-STANDARD-20261215.md](PRODUCT-LABEL-STANDARD-20261215.md)

ขอบเขต **ทุกสาขา** และยอดสต็อกรวมรุ่น 5.33.0 อยู่ใน [ALL-BRANCH-20261214.md](ALL-BRANCH-20261214.md)

สำหรับการเริ่มจาก Supabase ใหม่ ให้อ่าน [INSTALL-CLEAN.md](INSTALL-CLEAN.md)
รัน migration ใน `supabase/migrations/` ตามลำดับชื่อไฟล์ หรือใช้ Supabase CLI db push
ผลตรวจระบบและ UI มือถือรุ่น 5.33.2 อยู่ใน [READINESS-AUDIT-20261214.md](READINESS-AUDIT-20261214.md) ผลตรวจรอบก่อนอยู่ใน [READINESS-AUDIT-20261213.md](READINESS-AUDIT-20261213.md) และรายละเอียดชุดไฟล์อยู่ใน [CLEANUP-20261213.md](CLEANUP-20261213.md)
การใช้มือถือรุ่น 5.32.0 และผลทดสอบอยู่ใน [MOBILE-UI-20261214.md](MOBILE-UI-20261214.md)
การสร้าง แก้รหัสผ่าน และลบบัญชีรุ่น 5.32.2 อยู่ใน [USER-MANAGEMENT-20261214.md](USER-MANAGEMENT-20261214.md)
การแก้ความเสถียรและขั้นตอนเชื่อมเครื่องพิมพ์อยู่ใน [STABILITY-20261213.md](STABILITY-20261213.md)

เชื่อมต่อ Supabase `unkmxnrutpknbkbvtrhe` ในบัญชี `onlinetkn.mkt@gmail.com` แล้ว
เว็บใช้งาน: https://onlinemkttkn.github.io/inventory-barcode-system-tkn/
Owner ต้องกำหนดรหัสผ่านและ PIN ผ่านลิงก์เริ่มใช้งานส่วนตัวก่อนเปิดกะขาย

## เปิดในเครื่อง

```powershell
npm ci
npm start
```

เปิด http://127.0.0.1:5500/ หลังตั้งค่าโปรเจกต์ใหม่ใน `js/supabase-settings.js`
หากยังไม่ตั้งค่า หน้าเข้าสู่ระบบจะแจ้งสถานะและปิดปุ่มเข้าสู่ระบบ

## ตรวจสอบ

```powershell
npm run check
npm run test:database
npx playwright install chromium
npm run test:browser
```

การทดสอบฐานข้อมูลใช้ PostgreSQL ผ่าน PGlite และจำลอง Supabase Auth
การทดสอบเบราว์เซอร์ใช้ Chromium กับ HTTP จำลอง ผลไม่ใช่การรับรองว่าบัญชีคลาวด์หรืออุปกรณ์จริงพร้อมใช้งาน

## สร้างชุดอัปโหลด

```powershell
npm run build
```

อัปโหลดเฉพาะไฟล์ใน `dist/clean-inventory/` โดยคงโครงสร้างโฟลเดอร์
Build จะรวมเฉพาะหน้าเว็บและไฟล์ที่ถูกเรียกใช้จริง พร้อมฟอนต์ Sarabun และอัปเดตรายการแคช PWA ไม่รวม SQL เครื่องมือพัฒนา ข้อมูลตัวอย่าง หรือไฟล์รุ่นเก่า

`node_modules/`, `dist/` และ `test-results/` สร้างใหม่ได้และไม่ต้องนำไปเก็บในชุดซอร์ส เมื่อต้องการรันทดสอบให้ใช้ `npm ci` ก่อน
เครื่องมือพิมพ์ปัจจุบันอยู่ใน `hardware-service/` และ PowerShell Bridge สำรองอยู่ใน `printer-bridge/`
