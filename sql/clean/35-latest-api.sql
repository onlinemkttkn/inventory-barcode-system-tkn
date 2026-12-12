begin;
alter table public.sales add column if not exists payment_channel text;
-- Supabase Storage exists on hosted projects. Keep the SQL testable without it.
do $$
begin
 if to_regclass('storage.buckets') is not null and to_regclass('storage.objects') is not null then
  execute $sql$insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
   values('tkn-branding','tkn-branding',true,5242880,array['image/png','image/jpeg','image/webp'])
   on conflict(id) do nothing$sql$;
  execute $sql$create policy tkn_clean_branding_admin on storage.objects for all to authenticated
   using(bucket_id='tkn-branding' and public.is_admin())
   with check(bucket_id='tkn-branding' and public.is_admin())$sql$;
 end if;
end $$;
create function public.tkn_v5283_box_history_detail(p_history_id uuid) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
declare h public.tkn_box_history;r jsonb;
begin
 perform public.require_permission('inventory.view');
 select * into h from public.tkn_box_history where id=p_history_id;
 if not found then raise exception 'HISTORY_NOT_FOUND'; end if;
 select jsonb_build_object('history',to_jsonb(h)||jsonb_build_object('branch_name',(select name from public.branches where id=h.branch_id)),
  'items',coalesce((select jsonb_agg(to_jsonb(i) order by sku) from public.tkn_box_history_items i where history_id=h.id),'[]'),
  'prints',coalesce((select jsonb_agg(to_jsonb(p) order by printed_at desc) from public.tkn_box_qr_print_history p where history_id=h.id),'[]'),
  'intake',(select to_jsonb(l) from public.tkn_box_stock_intake_ledger l where history_id=h.id),
  'already_received',exists(select 1 from public.tkn_box_stock_intake_ledger where history_id=h.id),'blockers','[]'::jsonb) into r;
 return r;
end $$;
create function public.tkn_v5285_stock_intake_lookup(p_box_code text) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
declare h uuid;
begin
 perform public.require_permission('inventory.view');
 select id into h from public.tkn_box_history where box_code=btrim(p_box_code) or qr_payload=btrim(p_box_code) order by revision desc limit 1;
 if h is null then raise exception 'BOX_NOT_FOUND'; end if;
 return public.tkn_v5283_box_history_detail(h);
end $$;
create function public.tkn_v5283_list_box_history(p_search text default null,p_limit integer default 200) returns setof jsonb
 language plpgsql stable security definer set search_path='' as $$
begin
 perform public.require_permission('inventory.view');
 return query select to_jsonb(h)||jsonb_build_object('branch_name',b.name)
 from public.tkn_box_history h left join public.branches b on b.id=h.branch_id
 where p_search is null or h.box_code ilike '%'||p_search||'%' or h.category_text ilike '%'||p_search||'%'
 order by h.closed_at desc limit greatest(1,least(p_limit,500));
end $$;
create function public.tkn_v5285_list_stock_intake_queue(p_search text default null,p_limit integer default 250) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
begin perform public.require_permission('inventory.receive');return public.tkn_v5284_list_waiting_box_queue(p_search,p_limit);end $$;
create function public.tkn_v5285_recent_stock_intakes(p_limit integer default 100) returns setof jsonb
 language plpgsql stable security definer set search_path='' as $$
begin
 perform public.require_permission('inventory.view');
 return query select to_jsonb(l)||jsonb_build_object('branch_name',b.name) from public.tkn_box_stock_intake_ledger l
 join public.branches b on b.id=l.branch_id order by l.received_at desc limit greatest(1,least(p_limit,500));
end $$;
create function public.tkn_v5283_reopen_box(p_box_code text) returns jsonb language plpgsql security definer set search_path='' as $$
declare b public.stock_boxes;h public.tkn_box_history;
begin
 perform public.require_permission('product.manage');
 select * into b from public.stock_boxes where box_code=btrim(p_box_code) for update;
 if not found then raise exception 'BOX_NOT_FOUND'; end if;
 select * into h from public.tkn_box_history where box_id=b.id order by revision desc limit 1 for update;
 if h.workflow_status='IN_STOCK' or exists(select 1 from public.tkn_box_stock_intake_ledger where history_id=h.id) then raise exception 'CANNOT_REOPEN_STOCKED_BOX'; end if;
 update public.tkn_box_history set workflow_status='REOPENED',updated_at=now() where id=h.id;
 update public.stock_boxes set status='DRAFT',closed_at=null where id=b.id;
 return jsonb_build_object('box_id',b.id,'box_code',b.box_code,'status','DRAFT','workflow_status','REOPENED');
end $$;
create function public.tkn_v5283_log_box_print(p_box_code text,p_copies integer default 1,p_print_settings jsonb default '{}') returns jsonb
 language plpgsql security definer set search_path='' as $$
declare h public.tkn_box_history;p public.tkn_box_qr_print_history;
begin
 perform public.require_permission('inventory.view');
 select * into h from public.tkn_box_history where box_code=btrim(p_box_code) order by revision desc limit 1;
 if not found then raise exception 'BOX_NOT_FOUND'; end if;
 if p_copies<1 or p_copies>100 then raise exception 'INVALID_COPIES'; end if;
 insert into public.tkn_box_qr_print_history(history_id,box_code,print_type,copies,print_settings,printed_by)
 values(h.id,h.box_code,case when exists(select 1 from public.tkn_box_qr_print_history where history_id=h.id) then 'REPRINT' else 'FIRST_PRINT' end,p_copies,p_print_settings,auth.uid()) returning * into p;
 return to_jsonb(p);
end $$;

create table public.tkn_clean_box_qr_reservations (
 id uuid primary key default gen_random_uuid(),batch_id uuid not null,box_id uuid not null unique references public.stock_boxes(id),
 box_code text not null unique,category_code text not null,category_text text,zone_code text not null,
 status text not null default 'RESERVED' check(status in ('RESERVED','CLAIMED')),created_by uuid not null references auth.users(id),
 claimed_by uuid references auth.users(id),created_at timestamptz not null default now(),claimed_at timestamptz
);
create table public.tkn_clean_box_qr_batch_prints (
 id uuid primary key default gen_random_uuid(),batch_id uuid not null,copies integer not null,
 print_settings jsonb not null default '{}',printed_by uuid references auth.users(id),printed_at timestamptz not null default now()
);
create function public.tkn_v5310_reserve_box_qr_batch(p_category_code text,p_category_text text,p_zone_code text,p_count integer)
 returns setof jsonb language plpgsql security definer set search_path='' as $$
declare batch uuid:=gen_random_uuid();box uuid;code text;next_no integer;prefix text;row_count integer:=0;
begin
 perform public.require_permission('product.manage');
 if upper(p_category_code)!~'^[A-Z]{2,3}$' or upper(p_zone_code)!~'^[A-Z]$' or p_count<1 or p_count>99 then raise exception 'INVALID_RESERVATION'; end if;
 prefix:='TKN-B-'||upper(p_category_code)||'-'||upper(p_zone_code);
 perform pg_advisory_xact_lock(hashtextextended(prefix,0));
 for next_no in 1..99 loop
  code:=prefix||lpad(next_no::text,2,'0');
  if exists(select 1 from public.stock_boxes where upper(box_code)=code) then continue; end if;
  insert into public.stock_boxes(box_code,created_by) values(code,auth.uid()) returning id into box;
  insert into public.tkn_clean_box_qr_reservations(batch_id,box_id,box_code,category_code,category_text,zone_code,created_by)
  values(batch,box,code,upper(p_category_code),p_category_text,upper(p_zone_code),auth.uid());
  return next jsonb_build_object('batch_id',batch,'box_id',box,'box_code',code,'category_code',upper(p_category_code),'category_text',p_category_text,'zone_code',upper(p_zone_code),'qr_payload',code);
  row_count:=row_count+1;if row_count=p_count then return;end if;
 end loop;
 raise exception 'BOX_CODE_CAPACITY_EXCEEDED';
end $$;
create function public.tkn_v5310_claim_reserved_box_qr(p_box_code text) returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.tkn_clean_box_qr_reservations;
begin
 perform public.require_permission('product.manage');
 select * into r from public.tkn_clean_box_qr_reservations where box_code=upper(btrim(p_box_code)) for update;
 if not found then raise exception 'RESERVATION_NOT_FOUND'; end if;
 if r.status='CLAIMED' and r.claimed_by<>auth.uid() then raise exception 'BOX_ALREADY_CLAIMED'; end if;
 if exists(select 1 from public.stock_boxes where id=r.box_id and status<>'DRAFT') then raise exception 'BOX_NOT_DRAFT'; end if;
 update public.tkn_clean_box_qr_reservations set status='CLAIMED',claimed_by=auth.uid(),claimed_at=coalesce(claimed_at,now()) where id=r.id returning * into r;
 return to_jsonb(r);
end $$;
create function public.tkn_v5310_log_box_qr_batch_print(p_batch_id uuid,p_copies integer default 1,p_print_settings jsonb default '{}') returns jsonb
 language plpgsql security definer set search_path='' as $$
begin
 perform public.require_permission('product.manage');
 if p_copies<1 or p_copies>100 or not exists(select 1 from public.tkn_clean_box_qr_reservations where batch_id=p_batch_id) then raise exception 'INVALID_BATCH_PRINT'; end if;
 insert into public.tkn_clean_box_qr_batch_prints(batch_id,copies,print_settings,printed_by) values(p_batch_id,p_copies,p_print_settings,auth.uid());
 return jsonb_build_object('success',true);
end $$;

create table public.tkn_clean_system_settings(id boolean primary key default true check(id),settings jsonb not null default '{}',updated_at timestamptz not null default now());
insert into public.tkn_clean_system_settings(id,settings) values(true,'{"company_name":"เถ้าแก่น้อย ชลบุรี","company_legal_name":"บริษัท เถ้าแก่น้อย ชลบุรี จำกัด","company_short_name":"เถ้าแก่น้อย ชลบุรี","app_name":"ระบบบริหารร้านเถ้าแก่น้อย ชลบุรี","app_short_name":"เถ้าแก่น้อย ชลบุรี","theme_color":"#c8101e","logo_url":"./assets/tkn-company-logo.png","receipt_footer":"ขอบคุณที่ใช้บริการ"}');
create function public.tkn_public_app_settings() returns jsonb language sql stable security definer set search_path='' as $$
 select settings from public.tkn_clean_system_settings where id;
$$;
create function public.tkn_admin_get_system_settings() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin perform public.require_permission('user.manage');return public.tkn_public_app_settings();end $$;
create function public.tkn_admin_save_system_settings(p_settings jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare filtered jsonb;
begin
 perform public.require_permission('user.manage');
 select coalesce(jsonb_object_agg(key,value),'{}') into filtered from jsonb_each(p_settings)
 where key=any(array['company_name','company_legal_name','company_short_name','tax_id','phone','email','address','receipt_footer','app_name','app_short_name','theme_color','logo_url','install_message']);
 if coalesce(filtered->>'theme_color','#c8101e')!~'^#[0-9a-fA-F]{6}$' then raise exception 'INVALID_THEME_COLOR'; end if;
 update public.tkn_clean_system_settings set settings=settings||filtered,updated_at=now() where id;
 return public.tkn_public_app_settings();
end $$;
create function public.tkn_v5310_user_labels(p_user_ids uuid[]) returns setof jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform public.require_permission('inventory.view');
 return query select jsonb_build_object('user_id',id,'label',coalesce(full_name,email)) from public.profiles where id=any(p_user_ids);
end $$;

create function public.tkn_v5282_finalize_universal_batch_fast(p_batch_id uuid,p_expected_lines integer,p_expected_quantity numeric,p_validation_summary jsonb default '{}')
 returns jsonb language plpgsql security definer set search_path='' as $$
declare r jsonb;
begin
 perform public.require_permission('product.manage');
 r:=public.tkn_v5281_finalize_universal_batch(p_batch_id);
 if (r->>'items')::integer<>p_expected_lines or (r->>'expected_quantity')::numeric<>p_expected_quantity then raise exception 'IMPORT_TOTALS_MISMATCH'; end if;
 return r;
end $$;
create function public.get_cashier_shift_close_review_v5_31_29(p_shift_id uuid) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
declare s public.cashier_shifts;result jsonb;held integer;drafts integer;blockers jsonb:='[]';
begin
 perform public.require_permission('pos.use');
 select * into s from public.cashier_shifts where id=p_shift_id;
 if not found or (s.cashier_user_id<>auth.uid() and not public.is_admin()) then raise exception 'SHIFT_ACCESS_DENIED'; end if;
 select count(*) into held from public.pos_held_bills where cashier_shift_id=s.id and status='HELD';
 select count(*) into drafts from public.tkn_v5261_box_sale_drafts where created_by=s.cashier_user_id and status='DRAFT' and lock_expires_at>now();
 if held>0 then blockers:=blockers||jsonb_build_array('มีบิลพักที่ยังไม่เรียกคืน');end if;
 if drafts>0 then blockers:=blockers||jsonb_build_array('มีร่างขายยกกล่องที่ยังไม่ปิด');end if;
 select jsonb_build_object('shift_id',s.id,'gross_sales',coalesce(sum(net_total) filter(where status::text<>'VOIDED'),0),
  'sale_bill_count',count(*) filter(where status::text<>'VOIDED'),'void_bill_count',count(*) filter(where status::text='VOIDED'),
  'void_amount',coalesce(sum(net_total) filter(where status::text='VOIDED'),0),'held_bill_count',held,'box_draft_count',drafts,'blockers',blockers,'blocker_count',jsonb_array_length(blockers)) into result
 from public.sales where cashier_shift_id=s.id;
 return result||(select jsonb_build_object('refund_cash_amount',coalesce(sum(r.refund_amount) filter(where r.refund_method::text='CASH'),0),
  'refund_transfer_amount',coalesce(sum(r.refund_amount) filter(where r.refund_method::text='TRANSFER'),0),
  'refund_qr_amount',coalesce(sum(r.refund_amount) filter(where r.refund_method::text='QR'),0),
  'refund_card_amount',coalesce(sum(r.refund_amount) filter(where r.refund_method::text='CARD'),0),
  'return_count',count(*),'return_amount',coalesce(sum(r.refund_amount),0),'return_quantity',coalesce(sum((select sum(quantity) from public.sales_return_items where return_id=r.id)),0))
  from public.sales_returns r join public.sales sl on sl.id=r.sale_id where sl.cashier_shift_id=s.id and r.status::text<>'VOIDED');
end $$;
commit;
