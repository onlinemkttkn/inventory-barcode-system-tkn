# ติดตั้ง Inventory Barcode บน Supabase ใหม่

ชุดนี้สำหรับ **โปรเจกต์ Supabase ใหม่ที่มีฐานข้อมูลว่าง** และใช้หน้าเว็บจาก main ที่ commit `cf4ca485f37873b8da7a31482247271f91ec86ac`
คงหน้าเว็บ Branding, PWA และส่วนประกอบรุ่น 5.31 ของ main รวมทั้งฟีเจอร์คลังสินค้าและขายยกกล่อง
ฐานข้อมูลเริ่มต้นมีเพียงสาขา หมวดทั่วไป หน่วยนับ และสิทธิ์มาตรฐาน ไม่มีสินค้า บิล หรือข้อมูลทดสอบ
ไม่ต้องนำ SQL อัปเกรดเก่ามารันทีละไฟล์

โปรเจกต์ใช้งานปัจจุบัน: `unkmxnrutpknbkbvtrhe` ในบัญชี `onlinetkn.mkt@gmail.com` ภูมิภาค Singapore
ติดตั้ง migration และเปิดสิทธิ์ Owner แล้วเมื่อ 12 ธันวาคม 2026 พร้อมปิดการสมัครบัญชีเอง
ผู้ดูแลเปิดลิงก์ส่วนตัวสำหรับเริ่มใช้งาน แล้วกำหนดรหัสผ่านและ PIN ด้วยตนเอง รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร
ลิงก์ใหม่จะเปิดหน้าเว็บโดยตรง กด “ยืนยันลิงก์และตั้งรหัสผ่าน” แล้วกรอกรหัสผ่านใหม่
กดบันทึกรหัสผ่านและรอข้อความว่าทดสอบเข้าสู่ระบบด้วยอีเมลสำเร็จ จากนั้นเข้าใช้งานได้ทันที
การตั้ง PIN ผู้ขายเป็นอีกขั้นตอนหนึ่ง ทำภายหลังได้ และใช้เมื่อเปิดกะขาย
ลิงก์นี้มีอายุจำกัด ห้ามบันทึกลง GitHub หรือเอกสารสาธารณะ
ขั้นตอนด้านล่างใช้สำหรับติดตั้งใหม่เท่านั้น ไม่ต้องรัน migration ซ้ำบนโปรเจกต์ปัจจุบัน

## 1. สร้างและเชื่อมโปรเจกต์

สร้างโปรเจกต์ Supabase ใหม่ในบัญชีที่ต้องการใช้ หรือเชื่อม Supabase กับแชตเพื่อให้ผู้ช่วยดำเนินการ
เลือกภูมิภาคใกล้ประเทศไทย เช่น Singapore และเก็บ Database Password ในที่ส่วนตัว
การแก้ไฟล์ในเครื่องยังไม่สร้างโปรเจกต์บนคลาวด์ และยังไม่อัปเดตเว็บ GitHub Pages

## 2. ติดตั้งฐานข้อมูล

สำหรับโปรเจกต์ใหม่ ใช้ Supabase CLI `db push` หรือรันไฟล์เหล่านี้ใน SQL Editor ตามลำดับ:

```text
supabase/migrations/20261212000100_clean_inventory.sql
supabase/migrations/20261212113255_hosted_reports.sql
supabase/migrations/20261213025801_restore_standard_categories.sql
supabase/migrations/20261213090000_stable_catalog_and_export.sql
supabase/migrations/20261214070000_employee_accounts.sql
supabase/migrations/20261214090000_all_branch_totals.sql
```

ไฟล์แรกสร้างจาก SQL ต้นทาง 49 ชุด และติดตั้งใน transaction เดียว หากคำสั่งใดล้มเหลวจะ rollback ทั้งชุด
ไฟล์ที่สองเพิ่ม API รายงานรุ่นปัจจุบัน รวมส่วนลดสินค้าและช่วงวันที่ตามเวลาไทย
ไฟล์ที่สามคืนหมวดมาตรฐานเดิม 10 หมวด โดยรักษา ID และหมวดทั่วไปเดิมไว้ รวมเป็น 11 รายการ
ไฟล์ที่สี่เพิ่ม API แบ่งหน้าสินค้าและส่งออกครบชุด โดยไม่เปลี่ยนข้อมูลธุรกิจเดิม
ไฟล์ที่ห้าเพิ่มการจัดการบัญชีพนักงานและการลบที่เก็บประวัติเดิมไว้ ต้อง deploy Edge Function ตาม [USER-MANAGEMENT-20261214.md](USER-MANAGEMENT-20261214.md) เพื่อให้สร้างบัญชีและตั้งรหัสผ่านจากหน้าเว็บได้
ก่อนติดตั้งครั้งแรก สามารถแก้ไฟล์ต้นทางตาม `supabase/migration-sources.json` แล้วรัน `npm run build:database`
เมื่อ migration ถูกติดตั้งแล้ว ให้สร้าง migration ใหม่สำหรับการเปลี่ยนแปลง ห้ามแก้ประวัติที่ติดตั้งไปแล้ว
การรันซ้ำบนฐานข้อมูลที่ติดตั้งแล้วจะปฏิเสธและ rollback โดยไม่ล้างข้อมูล

## 3. สร้างบัญชีเจ้าของ

ใน Supabase Authentication สร้างผู้ใช้ `onlinetkn.mkt@gmail.com` ด้วยรหัสผ่านใหม่ที่คุณกำหนดเอง และยืนยันอีเมล
จากนั้นรัน `supabase/bootstrap-owner.sql` ใน SQL Editor เพื่อเปิดบัญชีและกำหนดบทบาท Owner
การสมัครเองหรือแก้ signup metadata จะไม่ทำให้ได้รับสิทธิ์ Owner
ปิด Allow new users to sign up ใน Authentication settings เพื่อใช้เป็นระบบภายในองค์กร

หลังเข้าสู่ระบบ ไปที่หน้าจัดการผู้ใช้ ตั้ง Employee Code และ PIN สำหรับเปิดกะขาย
ระบบไม่สร้าง PIN หรือรหัสผ่านเริ่มต้นให้บัญชีจริง

## 4. ตั้งค่าเว็บ

ใช้ Project URL และ **Publishable Key** ของโปรเจกต์ใหม่:

```powershell
node scripts/configure-supabase.mjs --url https://PROJECT_REF.supabase.co --key YOUR_PUBLISHABLE_KEY
```

คำสั่งตรวจ Auth endpoint ก่อนบันทึก และเขียนเฉพาะค่าที่เปิดเผยได้ลง `js/supabase-settings.js`
ทุกหน้าเว็บใช้ค่าจากไฟล์นี้ร่วมกัน ไม่ต้องแก้ URL หลายจุด
ห้ามใช้ Secret Key, service_role key หรือ Access Token ในไฟล์หน้าเว็บ

## 5. เปิดใช้งานและตรวจการเชื่อมต่อ

```powershell
npm install
npm run check:connection
npm start
```

เปิด `http://127.0.0.1:5500/` แล้วเข้าด้วยบัญชี Owner
การตรวจล็อกอินจริงด้วยสคริปต์ทำได้เมื่อกำหนด `SUPABASE_OWNER_PASSWORD` ใน environment ของเครื่อง
สคริปต์จะไม่พิมพ์รหัสผ่านหรือ session token และจะออกจาก session ทดสอบเมื่อเสร็จ

## ทดสอบก่อนอัปโหลด

```powershell
npx playwright install chromium
npm test
```

- `check`: ตรวจไฟล์อ้างอิง JavaScript การปฏิเสธ secret key และการใช้ Supabase client ตัวเดียว
- `test:database`: ติดตั้ง migration ที่สร้างจริงบน PostgreSQL ผ่าน PGlite และตรวจ workflow กับ RLS โดยจำลอง schema ของ Supabase Auth
- `test:browser`: ใช้ Chromium และจำลอง HTTP ของ Supabase ตรวจ login, logout และหน้าเว็บหลัก

ผลอยู่ใน `test-results/` การทดสอบเหล่านี้ยังไม่แทนการทดสอบ Supabase Auth จริง กล้อง เครื่องพิมพ์ และลิ้นชักเงินบนอุปกรณ์ใช้งาน

ผลตรวจของชุดนี้: ฐานข้อมูล 33 กลุ่ม, หน้าเว็บ Chromium 33 หน้า, 46 ตาราง/วิว, 103 RPC และ 115 SELECT queries
`npm run test:barcodes` ตรวจรหัสร่วมกันและถอด QR/Code128 จากภาพจริง ดูผลความพร้อมล่าสุดใน `READINESS-AUDIT-20261213.md`
ทดสอบ hosted Auth จริง สิทธิ์ Owner, dashboard, Storage upload/delete และ workflow สต็อก/POS/คลังบน Supabase จริงแล้ว
workflow ทดสอบบนคลาวด์ใช้ transaction และ rollback จึงไม่มีสินค้าหรือบิลทดสอบค้างในระบบ

## อัปโหลดเว็บ

```powershell
npm run build
```

อัปโหลดเฉพาะไฟล์ใน `dist/clean-inventory/` ไปยัง GitHub Pages โดยคงโครงสร้างโฟลเดอร์
คำสั่ง build จะปฏิเสธหากยังไม่ได้ตั้งค่า Supabase
อัปโหลดและ refresh หน้าเว็บแล้วตรวจรับสินค้า ขาย คืนสินค้า และปิดกะด้วยบัญชีจริงอีกครั้ง

อ้างอิง: [Supabase database migrations](https://supabase.com/docs/guides/local-development/database-migrations)
