-- Restore the product categories used by the existing sorting and box catalog.
-- Preserve every existing category ID and any custom categories.
begin;
insert into public.categories(code,name,is_active)
values
 ('IT','ไอทีและอิเล็กทรอนิกส์',true),
 ('AUDIO','ออดิโอ',true),
 ('SHO','รองเท้า',true),
 ('JEW','เครื่องประดับ',true),
 ('HOM','ของใช้ในบ้าน',true),
 ('TOY','ของเล่นและโมเดล',true),
 ('FAS','เสื้อผ้า',true),
 ('BAG','กระเป๋า',true),
 ('BEA','เครื่องสำอาง',true),
 ('GEN','อื่น ๆ',true)
on conflict do nothing;
update public.categories set is_active=true
where name in ('ไอทีและอิเล็กทรอนิกส์','ออดิโอ','รองเท้า','เครื่องประดับ','ของใช้ในบ้าน','ของเล่นและโมเดล','เสื้อผ้า','กระเป๋า','เครื่องสำอาง','อื่น ๆ')
 and not is_active;
do $$
begin
 if (select count(*) from public.categories where is_active and name in
  ('ไอทีและอิเล็กทรอนิกส์','ออดิโอ','รองเท้า','เครื่องประดับ','ของใช้ในบ้าน','ของเล่นและโมเดล','เสื้อผ้า','กระเป๋า','เครื่องสำอาง','อื่น ๆ'))<>10 then
  raise exception 'STANDARD_CATEGORY_CODE_CONFLICT: resolve catalog conflicts without replacing existing IDs';
 end if;
end $$;
commit;
