# TKN Inventory Barcode

ระบบสินค้า บาร์โค้ด สต็อกสาขา POS สมาชิก จัดซื้อ และรายงาน

สำหรับการเริ่มจาก Supabase ใหม่ ให้อ่าน [INSTALL-CLEAN.md](INSTALL-CLEAN.md)
รัน migration ที่รวมแล้วใน `supabase/migrations/` เพียงไฟล์เดียว
คู่มือเก่าใน `docs/` เป็นประวัติการอัปเกรด ไม่ใช่ขั้นตอนติดตั้งจากฐานข้อมูลว่าง

## เปิดในเครื่อง

```powershell
npm install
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
