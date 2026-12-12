-- APIs required by the current frontend, missing from the archived patches.
begin;

-- Rebuild after all product-lot columns have been installed.
drop view public.product_inventory_list;
create view public.product_inventory_list with(security_invoker=true) as
 select p.*,c.name category_name,u.name unit_name,b.name brand_name from public.products p
 left join public.categories c on c.id=p.category_id left join public.units u on u.id=p.unit_id left join public.brands b on b.id=p.brand_id;

create table public.branch_inventory_changes (
 id uuid primary key default gen_random_uuid(),branch_id uuid not null references public.branches(id),product_id uuid not null references public.products(id),
 quantity_before numeric(14,3) not null,quantity_change numeric(14,3) not null,quantity_after numeric(14,3) not null,
 movement_type text not null,source_type text,source_id uuid,source_no text,reference_no text,notes text,
 created_by uuid references auth.users(id),created_at timestamptz not null default now()
);
create index inventory_changes_branch_date_idx on public.branch_inventory_changes(branch_id,created_at desc);
create function public.record_branch_inventory_change() returns trigger language plpgsql security definer set search_path='' as $$
declare before_qty numeric;delta numeric;
begin
 before_qty:=case when tg_op='INSERT' then 0 else old.quantity end;delta:=new.quantity-before_qty;
 update public.products set quantity=(select coalesce(sum(quantity),0) from public.branch_inventory where product_id=new.product_id) where id=new.product_id;
 if delta<>0 then
  insert into public.branch_inventory_changes(branch_id,product_id,quantity_before,quantity_change,quantity_after,movement_type,source_type,source_no,created_by)
  values(new.branch_id,new.product_id,before_qty,delta,new.quantity,
   coalesce(nullif(current_setting('tkn.movement_type',true),''),case when delta>0 then 'ADJUST_IN' else 'ADJUST_OUT' end),
   coalesce(nullif(current_setting('tkn.source_type',true),''),'DATABASE_CHANGE'),nullif(current_setting('tkn.source_no',true),''),auth.uid());
 end if;return new;
end $$;
create trigger record_branch_inventory_change after insert or update of quantity on public.branch_inventory
 for each row execute function public.record_branch_inventory_change();
drop view public.inventory_movement_history_v3_6;
create view public.inventory_movement_history_v3_6 with(security_invoker=true) as
 select m.*,p.product_code,p.barcode,p.name product_name,u.name unit_name,b.code branch_code,b.name branch_name,
 pr.full_name actor_name,pr.email actor_email from public.branch_inventory_changes m join public.products p on p.id=m.product_id
 left join public.units u on u.id=p.unit_id join public.branches b on b.id=m.branch_id left join public.profiles pr on pr.id=m.created_by;

create function public.require_permission(p_permission text) returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.is_active_user() or not public.user_has_permission(p_permission,auth.uid()) then
  raise exception 'PERMISSION_DENIED: %',p_permission using errcode='42501';
 end if;
end $$;
create function public.admin_access_control_catalog() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform public.require_permission('user.manage');
 return jsonb_build_object('roles',(select jsonb_agg(to_jsonb(r) order by sort_order) from public.app_roles r),
  'permissions',(select jsonb_agg(to_jsonb(p) order by module,code) from public.app_permissions p),
  'role_permissions',(select jsonb_agg(to_jsonb(rp)) from public.app_role_permissions rp),
  'branches',(select jsonb_agg(to_jsonb(b) order by sort_order) from public.branches b where is_active));
end $$;

drop function public.admin_list_users();
create function public.admin_list_users() returns setof jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform public.require_permission('user.manage');
 return query select jsonb_build_object('user_id',pr.id,'email',pr.email,'full_name',pr.full_name,'role_code',coalesce(r.code,'staff'),
  'role_name_th',r.name_th,'branch_id',pr.branch_id,'is_active',pr.is_active,'last_sign_in_at',u.last_sign_in_at,
  'employee_code',cp.employee_code,'cashier_display_name',cp.display_name,'cashier_branch_id',cp.branch_id,
  'max_discount_percent',cp.max_discount_percent,'can_open_drawer',cp.can_open_drawer,'cashier_is_active',coalesce(cp.is_active,false))
 from public.profiles pr join auth.users u on u.id=pr.id left join public.cashier_profiles cp on cp.user_id=pr.id
 left join lateral(select ar.* from public.app_user_roles ur join public.app_roles ar on ar.id=ur.role_id
  where ur.user_id=pr.id and ur.is_active order by ar.sort_order,ar.code limit 1) r on true order by pr.email;
end $$;
create or replace function public.admin_set_user_role_safe(p_user_id uuid,p_role_code text,p_branch_id uuid default null,p_is_active boolean default true)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare role_id uuid;actor_role text;target_role text;
begin
 perform public.require_permission('user.manage');
 perform pg_advisory_xact_lock(hashtextextended('tkn-owner-role-assignment',0));
 select id into role_id from public.app_roles where code=p_role_code and is_active;
 if role_id is null or not exists(select 1 from public.profiles where id=p_user_id) then raise exception 'USER_OR_ROLE_NOT_FOUND'; end if;
 if p_branch_id is not null and not exists(select 1 from public.branches where id=p_branch_id and is_active) then raise exception 'INVALID_BRANCH'; end if;
 actor_role:=public.current_access_context()->>'role';
 select r.code into target_role from public.app_user_roles ur join public.app_roles r on r.id=ur.role_id
 where ur.user_id=p_user_id and ur.is_active order by r.sort_order limit 1;
 if actor_role<>'owner' and (p_role_code in ('owner','admin') or target_role in ('owner','admin')) then raise exception 'OWNER_REQUIRED'; end if;
 if target_role='owner' and (p_role_code<>'owner' or p_is_active is not true) and
  (select count(*) from public.app_user_roles ur join public.app_roles r on r.id=ur.role_id join public.profiles pr on pr.id=ur.user_id
   where r.code='owner' and ur.is_active and pr.is_active)<=1 then raise exception 'LAST_OWNER_REQUIRED'; end if;
 delete from public.app_user_roles where user_id=p_user_id;
 insert into public.app_user_roles(user_id,role_id,is_active) values(p_user_id,role_id,p_is_active);
 update public.profiles set role=p_role_code,branch_id=p_branch_id,is_active=p_is_active where id=p_user_id;
 if not p_is_active then update public.cashier_profiles set is_active=false where user_id=p_user_id; end if;
 insert into public.app_action_logs(action,entity_type,entity_id,details,created_by)
 values('USER_ROLE_SET','USER',p_user_id::text,jsonb_build_object('role',p_role_code,'active',p_is_active,'branch_id',p_branch_id),auth.uid());
 return jsonb_build_object('success',true,'user_id',p_user_id,'role',p_role_code);
end $$;
create or replace function public.admin_set_user_role(p_user_id uuid,p_role_code text,p_branch_id uuid default null,p_is_active boolean default true)
 returns jsonb language plpgsql security definer set search_path='' as $$
begin return public.admin_set_user_role_safe(p_user_id,p_role_code,p_branch_id,p_is_active);end $$;

create function public.upsert_category_master_v5_2(p_category_id uuid,p_code text,p_name text,p_parent_id uuid default null)
 returns public.categories language plpgsql security definer set search_path='' as $$
declare r public.categories;
begin
 perform public.require_permission('product.manage');
 if nullif(btrim(p_code),'') is null or nullif(btrim(p_name),'') is null then raise exception 'CODE_AND_NAME_REQUIRED'; end if;
 if p_category_id is not null and p_parent_id is not null and exists(
  with recursive children as(select id from public.categories where id=p_category_id
   union select c.id from public.categories c join children ch on c.parent_id=ch.id)
  select 1 from children where id=p_parent_id) then raise exception 'CATEGORY_CYCLE'; end if;
 insert into public.categories(id,code,name,parent_id) values(coalesce(p_category_id,gen_random_uuid()),btrim(p_code),btrim(p_name),p_parent_id)
 on conflict(id) do update set code=excluded.code,name=excluded.name,parent_id=excluded.parent_id,updated_at=now() returning * into r;
 return r;
end $$;
create function public.upsert_unit_master_v5_2(p_unit_id uuid,p_name text) returns public.units language plpgsql security definer set search_path='' as $$
declare r public.units;
begin
 perform public.require_permission('product.manage');
 if nullif(btrim(p_name),'') is null then raise exception 'NAME_REQUIRED'; end if;
 insert into public.units(id,name) values(coalesce(p_unit_id,gen_random_uuid()),btrim(p_name))
 on conflict(id) do update set name=excluded.name,updated_at=now() returning * into r; return r;
end $$;
create function public.upsert_brand_master_v5_2(p_brand_id uuid,p_code text,p_name text) returns public.brands language plpgsql security definer set search_path='' as $$
declare r public.brands;
begin
 perform public.require_permission('product.manage');
 if nullif(btrim(p_code),'') is null or nullif(btrim(p_name),'') is null then raise exception 'CODE_AND_NAME_REQUIRED'; end if;
 insert into public.brands(id,code,name) values(coalesce(p_brand_id,gen_random_uuid()),btrim(p_code),btrim(p_name))
 on conflict(id) do update set code=excluded.code,name=excluded.name,updated_at=now() returning * into r; return r;
end $$;

create table public.operation_keys (
 key text primary key,user_id uuid not null references auth.users(id),operation text not null,result jsonb,
 created_at timestamptz not null default now()
);
create function public.set_branch_product_stock_safe(p_branch_id uuid,p_product_id uuid,p_expected_quantity numeric,p_quantity numeric,
 p_minimum_stock numeric,p_reason text,p_idempotency_key text) returns public.branch_inventory
 language plpgsql security definer set search_path='' as $$
declare r public.branch_inventory;k public.operation_keys;
begin
 perform public.require_permission('inventory.adjust');
 if nullif(btrim(p_reason),'') is null or nullif(btrim(p_idempotency_key),'') is null then raise exception 'REASON_AND_KEY_REQUIRED'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_idempotency_key,0));
 select * into k from public.operation_keys where key=p_idempotency_key;
 if found then
  if k.user_id<>auth.uid() or k.operation<>p_branch_id::text||':'||p_product_id::text then raise exception 'IDEMPOTENCY_KEY_CONFLICT'; end if;
  select * into r from jsonb_populate_record(null::public.branch_inventory,k.result); return r;
 end if;
 insert into public.branch_inventory(branch_id,product_id,quantity) values(p_branch_id,p_product_id,0) on conflict do nothing;
 select * into r from public.branch_inventory where branch_id=p_branch_id and product_id=p_product_id for update;
 if r.quantity is distinct from p_expected_quantity then raise exception 'STOCK_CHANGED_REFRESH_REQUIRED'; end if;
 r:=public.set_branch_product_stock(p_branch_id,p_product_id,p_quantity,p_minimum_stock,p_reason);
 insert into public.operation_keys(key,user_id,operation,result) values(p_idempotency_key,auth.uid(),p_branch_id::text||':'||p_product_id::text,to_jsonb(r));
 return r;
end $$;

create function public.cancel_stock_count_session(p_session_id uuid,p_reason text) returns public.stock_count_sessions
 language plpgsql security definer set search_path='' as $$
declare r public.stock_count_sessions;
begin
 perform public.require_permission('inventory.count');
 if nullif(btrim(p_reason),'') is null then raise exception 'REASON_REQUIRED'; end if;
 select * into r from public.stock_count_sessions where id=p_session_id for update;
 if not found or r.status::text not in ('DRAFT','COUNTING') then raise exception 'COUNT_NOT_DRAFT'; end if;
 update public.stock_count_sessions set status='CANCELLED',notes=concat_ws(E'\n',notes,p_reason),updated_at=now() where id=r.id returning * into r;
 return r;
end $$;

alter table public.sales add column if not exists cashier_shift_id uuid references public.cashier_shifts(id);
alter table public.sales add column if not exists cashier_user_id uuid references auth.users(id);
alter table public.sales add column if not exists cashier_employee_code text;
alter table public.sales add column if not exists cashier_display_name text;
alter table public.sales add column if not exists vat_rate numeric(5,2) not null default 7;
alter table public.sales add column if not exists vat_included boolean not null default true;
alter table public.sales add column if not exists vat_base_amount numeric(14,2) not null default 0;
alter table public.sales add column if not exists vat_amount numeric(14,2) not null default 0;
alter table public.sales add column if not exists sales_channel text not null default 'POS';
alter table public.pos_held_bills add column if not exists cashier_shift_id uuid references public.cashier_shifts(id);
alter table public.pos_held_bills add column if not exists title text;
alter table public.pos_held_bills add column if not exists device_id text;

create function public.create_pos_sale_safety_v3_5(p_branch_id uuid,p_items jsonb,p_discount_amount numeric,p_payment_method text,
 p_received_amount numeric,p_customer_name text,p_customer_phone text,p_notes text,p_cashier_shift_id uuid,p_vat_rate numeric default 7)
 returns public.sales language plpgsql security definer set search_path='' as $$
declare r public.sales;s public.cashier_shifts;
begin
 perform public.require_permission('pos.sell');
 select * into s from public.cashier_shifts where id=p_cashier_shift_id and status='OPEN' for update;
 if not found or s.branch_id<>p_branch_id or (s.cashier_user_id<>auth.uid() and not public.is_admin()) then raise exception 'VALID_CASHIER_SHIFT_REQUIRED'; end if;
 if p_vat_rate is null or p_vat_rate<0 or p_vat_rate>100 then raise exception 'INVALID_VAT_RATE'; end if;
 if exists(select 1 from jsonb_array_elements(p_items) x where (x->>'quantity')::numeric<=0 or (x->>'unit_price')::numeric<0
  or coalesce((x->>'discount_amount')::numeric,0)<0 or coalesce((x->>'discount_amount')::numeric,0)>(x->>'quantity')::numeric*(x->>'unit_price')::numeric) then raise exception 'INVALID_SALE_LINE'; end if;
 r:=public.create_pos_sale(p_branch_id,p_items,p_discount_amount,p_payment_method,p_received_amount,p_customer_name,p_customer_phone,p_notes);
 update public.sales set cashier_shift_id=s.id,cashier_user_id=s.cashier_user_id,cashier_employee_code=s.employee_code,
 cashier_display_name=(select display_name from public.cashier_profiles where user_id=s.cashier_user_id),
 vat_rate=p_vat_rate,vat_amount=round(net_total*p_vat_rate/(100+p_vat_rate),2),vat_base_amount=net_total-round(net_total*p_vat_rate/(100+p_vat_rate),2) where id=r.id returning * into r;
 return r;
end $$;
create function public.hold_pos_bill_v3_5(p_branch_id uuid,p_cashier_shift_id uuid,p_device_id text,p_title text,p_payload jsonb)
 returns public.pos_held_bills language plpgsql security definer set search_path='' as $$
declare r public.pos_held_bills;
begin
 perform public.require_permission('pos.use');
 if not exists(select 1 from public.cashier_shifts where id=p_cashier_shift_id and branch_id=p_branch_id and status='OPEN' and (cashier_user_id=auth.uid() or public.is_admin())) then raise exception 'VALID_CASHIER_SHIFT_REQUIRED'; end if;
 insert into public.pos_held_bills(branch_id,cashier_user_id,cashier_shift_id,hold_no,payload,title,device_id)
 values(p_branch_id,auth.uid(),p_cashier_shift_id,'H-'||gen_random_uuid()::text,p_payload,p_title,p_device_id) returning * into r; return r;
end $$;
create function public.list_pos_held_bills_v3_5(p_branch_id uuid) returns setof public.pos_held_bills
 language plpgsql stable security definer set search_path='' as $$
begin
 perform public.require_permission('pos.use');
 return query select * from public.pos_held_bills where branch_id=p_branch_id and status='HELD' and (cashier_user_id=auth.uid() or public.is_admin()) order by created_at;
end $$;
create function public.restore_pos_held_bill_v3_5(p_held_bill_id uuid) returns public.pos_held_bills
 language plpgsql security definer set search_path='' as $$
declare r public.pos_held_bills;
begin
 perform public.require_permission('pos.use');
 update public.pos_held_bills set status='RESTORED',restored_at=now()
 where id=p_held_bill_id and status='HELD' and (cashier_user_id=auth.uid() or public.is_admin()) returning * into r;
 if not found then raise exception 'HELD_BILL_UNAVAILABLE'; end if; return r;
end $$;
create function public.close_cashier_shift_stable_v3_6(p_shift_id uuid,p_closing_cash_count numeric,p_notes text default null)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare s public.cashier_shifts;sales_cash numeric;refunds numeric;expected numeric;
begin
 perform public.require_permission('pos.use');
 select * into s from public.cashier_shifts where id=p_shift_id and status='OPEN' for update;
 if not found or (s.cashier_user_id<>auth.uid() and not public.is_admin()) then raise exception 'SHIFT_ACCESS_DENIED'; end if;
 if p_closing_cash_count is null or p_closing_cash_count<0 then raise exception 'INVALID_CASH_COUNT'; end if;
 select coalesce(sum(net_total),0) into sales_cash from public.sales where cashier_shift_id=s.id and status::text<>'VOIDED' and payment_method::text='CASH';
 select coalesce(sum(r.refund_amount),0) into refunds from public.sales_returns r join public.sales sl on sl.id=r.sale_id
 where sl.cashier_shift_id=s.id and r.status::text<>'VOIDED' and r.refund_method::text='CASH' and r.created_at>=s.opened_at;
 expected:=s.opening_float+sales_cash-refunds;
 update public.cashier_shifts set status='CLOSED',closed_at=now(),closed_by=auth.uid(),closing_cash_count=p_closing_cash_count,
 expected_cash=expected,cash_difference=p_closing_cash_count-expected,notes=p_notes where id=s.id;
 return jsonb_build_object('success',true,'expected_cash',expected,'closing_cash_count',p_closing_cash_count,'difference',p_closing_cash_count-expected);
end $$;
create or replace function public.close_cashier_shift(p_shift_id uuid,p_closing_cash_count numeric,p_notes text default null)
 returns jsonb language plpgsql security definer set search_path='' as $$
begin return public.close_cashier_shift_stable_v3_6(p_shift_id,p_closing_cash_count,p_notes);end $$;

alter table public.sales_returns add column if not exists refund_status text not null default 'PENDING';
alter table public.sales_returns add column if not exists transfer_reference text;
alter table public.sales_returns add column if not exists drawer_status text;
alter table public.sales_returns add column if not exists drawer_last_error text;
alter table public.sales_returns add column if not exists hardware_job_key text;
create function public.set_sales_return_refund_state_v3_6_2(p_return_id uuid,p_refund_status text default null,p_transfer_reference text default null,
 p_drawer_status text default null,p_drawer_last_error text default null,p_hardware_job_key text default null)
 returns public.sales_returns language plpgsql security definer set search_path='' as $$
declare r public.sales_returns;
begin
 perform public.require_permission('pos.return_create');
 update public.sales_returns set refund_status=coalesce(p_refund_status,refund_status),transfer_reference=coalesce(p_transfer_reference,transfer_reference),
 drawer_status=coalesce(p_drawer_status,drawer_status),drawer_last_error=p_drawer_last_error,hardware_job_key=coalesce(p_hardware_job_key,hardware_job_key),updated_at=now()
 where id=p_return_id returning * into r;
 if not found then raise exception 'RETURN_NOT_FOUND'; end if; return r;
end $$;
create function public.search_sales_returns_refund_status_v3_6_4(p_keyword text default null,p_date_from date default null,p_date_to date default null,
 p_refund_method text default null,p_refund_status text default null,p_limit integer default 300)
 returns setof jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform public.require_permission('pos.search_bill');
 return query select to_jsonb(x)||jsonb_build_object('refund_status',r.refund_status,'transfer_reference',r.transfer_reference,'drawer_status',r.drawer_status,'drawer_last_error',r.drawer_last_error)
 from public.search_sales_returns_phase_9_2(p_keyword,p_date_from,p_date_to,p_refund_method,null,p_limit) x
 join public.sales_returns r on r.id=x.return_id where p_refund_status is null or r.refund_status=p_refund_status;
end $$;
create function public.confirm_transfer_refund_v3_6_4(p_return_id uuid,p_transfer_reference text) returns public.sales_returns
 language plpgsql security definer set search_path='' as $$
declare r public.sales_returns;
begin
 perform public.require_permission('pos.return_create');
 if nullif(btrim(p_transfer_reference),'') is null then raise exception 'TRANSFER_REFERENCE_REQUIRED'; end if;
 select * into r from public.sales_returns where id=p_return_id for update;
 if not found or r.refund_method::text<>'TRANSFER' then raise exception 'TRANSFER_REFUND_REQUIRED'; end if;
 return public.set_sales_return_refund_state_v3_6_2(p_return_id,'REFUNDED',p_transfer_reference);
end $$;

create function public.apply_member_to_sale_by_lookup(p_sale_no text,p_phone text,p_points_to_redeem numeric default 0) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare s uuid;m uuid;
begin
 perform public.require_permission('pos.sell');
 select id into s from public.sales where sale_no=p_sale_no;
 select id into m from public.members where phone=p_phone and is_active;
 if s is null or m is null then raise exception 'SALE_OR_MEMBER_NOT_FOUND'; end if;
 return to_jsonb(public.apply_member_to_sale(s,m,p_points_to_redeem));
end $$;
create function public.export_products_secure_v5_6_0() returns setof jsonb
 language plpgsql stable security definer set search_path='' as $$
begin
 perform public.require_permission('report.export');
 return query select to_jsonb(p)||jsonb_build_object('product_name',p.name,'total_quantity',p.total_branch_quantity) from public.product_management_list_v5250 p order by product_code;
end $$;

create function public.manual_import_product_v5_15(
 p_product_code text,p_name text,p_barcode text,p_category_code text,p_unit_name text,p_brand_code text,
 p_cost_price numeric,p_selling_price numeric,p_vat_rate numeric,p_cost_includes_vat boolean,p_markup_percent numeric,
 p_raw_selling_price numeric,p_round_to_ending_zero boolean,p_branch_code text,p_quantity numeric,p_supplier_name text,
 p_reference_no text,p_condition_status text,p_notes text,p_update_selling_price boolean,p_idempotency_key text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare p public.products;b uuid;d public.stock_documents;k public.operation_keys;result jsonb;
begin
 perform public.require_permission('product.manage');perform public.require_permission('inventory.receive');
 if p_quantity is null or p_quantity<0 or nullif(btrim(p_idempotency_key),'') is null then raise exception 'INVALID_QUANTITY_OR_KEY'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_idempotency_key,0));
 select * into k from public.operation_keys where key=p_idempotency_key;
 if found then
  if k.user_id<>auth.uid() or k.operation<>'IMPORT:'||p_product_code then raise exception 'IDEMPOTENCY_KEY_CONFLICT'; end if;
  return k.result;
 end if;
 select id into b from public.branches where upper(code)=upper(p_branch_code) and is_active;
 if b is null then raise exception 'INVALID_BRANCH'; end if;
 select * into p from public.products where product_code=btrim(p_product_code) for update;
 if not found then
  p:=public.import_product_row(p_product_code,p_name,p_barcode,p_category_code,p_unit_name,p_brand_code,p_cost_price,p_selling_price,0,p_vat_rate,null,0,p_notes);
 elsif p_update_selling_price then
  update public.products set selling_price=p_selling_price,updated_by=auth.uid() where id=p.id returning * into p;
 end if;
 if p_quantity>0 then
  d:=public.receive_branch_inventory(b,jsonb_build_array(jsonb_build_object('product_id',p.id,'quantity',p_quantity,'unit_cost',p_cost_price)),p_supplier_name,p_reference_no,
   concat_ws(' | ',p_condition_status,p_notes),'IMPORT:'||p_idempotency_key);
 end if;
 result:=jsonb_build_object('product_id',p.id,'product_code',p.product_code,'document_id',d.id,'quantity',p_quantity);
 insert into public.operation_keys(key,user_id,operation,result) values(p_idempotency_key,auth.uid(),'IMPORT:'||p_product_code,result);
 return result;
end $$;

create function public.get_dashboard_range_v5_13(p_start_date date,p_end_date date,p_branch_id uuid default null,p_limit integer default 10)
 returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r jsonb;v_start timestamptz;v_end timestamptz;
begin
 perform public.require_permission('dashboard.view');
 if p_start_date is null or p_end_date is null or p_end_date<p_start_date or p_end_date-p_start_date>366 then raise exception 'INVALID_DATE_RANGE'; end if;
 v_start:=p_start_date::timestamp at time zone 'Asia/Bangkok';v_end:=(p_end_date+1)::timestamp at time zone 'Asia/Bangkok';
 select jsonb_build_object(
  'summary',jsonb_build_object('total_products',(select count(*) from public.products where is_active),
   'total_categories',(select count(*) from public.categories),
   'out_of_stock_count',(select count(*) from public.branch_inventory where quantity<=0 and (p_branch_id is null or branch_id=p_branch_id)),
   'low_stock_count',(select count(*) from public.branch_inventory where quantity>0 and quantity<=minimum_stock and (p_branch_id is null or branch_id=p_branch_id)),
   'sales_range',(select coalesce(sum(net_total),0) from public.sales where status::text<>'VOIDED' and created_at>=v_start and created_at<v_end and (p_branch_id is null or branch_id=p_branch_id)),
   'bills_range',(select count(*) from public.sales where status::text<>'VOIDED' and created_at>=v_start and created_at<v_end and (p_branch_id is null or branch_id=p_branch_id)),
   'returns_range',(select coalesce(sum(refund_amount),0) from public.sales_returns where status::text<>'VOIDED' and created_at>=v_start and created_at<v_end and (p_branch_id is null or branch_id=p_branch_id)),
   'pending_transfers',(select count(*) from public.transfer_documents where status='IN_TRANSIT' and (p_branch_id is null or destination_branch_id=p_branch_id)),
   'stock_cost_value',(select coalesce(sum(bi.quantity*p.cost_price),0) from public.branch_inventory bi join public.products p on p.id=bi.product_id where p_branch_id is null or bi.branch_id=p_branch_id),
   'stock_sale_value',(select coalesce(sum(bi.quantity*p.selling_price),0) from public.branch_inventory bi join public.products p on p.id=bi.product_id where p_branch_id is null or bi.branch_id=p_branch_id)),
  'recent_inventory',coalesce((select jsonb_agg(to_jsonb(x)) from(select * from public.branch_inventory_list where p_branch_id is null or branch_id=p_branch_id order by product_name limit least(greatest(p_limit,1),100)) x),'[]'),
  'recent_sales',coalesce((select jsonb_agg(to_jsonb(x)) from(select s.*,b.code branch_code from public.sales s join public.branches b on b.id=s.branch_id where s.created_at>=v_start and s.created_at<v_end and (p_branch_id is null or s.branch_id=p_branch_id) order by s.created_at desc limit least(greatest(p_limit,1),100)) x),'[]'),
  'top_products',coalesce((select jsonb_agg(to_jsonb(x)) from(select p.product_code,p.name product_name,sum(i.quantity) total_quantity,sum(i.line_total) total_sales
   from public.sale_items i join public.sales s on s.id=i.sale_id join public.products p on p.id=i.product_id where s.status::text<>'VOIDED' and s.created_at>=v_start and s.created_at<v_end and (p_branch_id is null or s.branch_id=p_branch_id)
   group by p.id order by sum(i.quantity) desc limit least(greatest(p_limit,1),100)) x),'[]'),
  'daily_sales',coalesce((select jsonb_agg(to_jsonb(x)) from(select (created_at at time zone 'Asia/Bangkok')::date sale_date,sum(net_total) total_sales,count(*) total_bills
   from public.sales where status::text<>'VOIDED' and created_at>=v_start and created_at<v_end and (p_branch_id is null or branch_id=p_branch_id) group by 1 order by 1) x),'[]'),
  'operations',jsonb_build_object('receiving_sessions',(select count(*) from public.marketplace_receiving_sessions),
   'receiving_actual_qty',(select coalesce(sum(actual_qty),0) from public.marketplace_receiving_items),
   'receiving_good_qty',(select coalesce(sum(good_qty),0) from public.marketplace_receiving_items),
   'closed_boxes',(select count(*) from public.stock_boxes where status='CLOSED'),
   'boxed_quantity',(select coalesce(sum(quantity),0) from public.stock_box_items))
 ) into r;return r;
end $$;
commit;
