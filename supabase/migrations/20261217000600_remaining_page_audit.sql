-- Complete, permission-checked lists for business pages. Searches run before paging.
-- Only newly registered member permissions receive compatibility defaults.
with added as (
 insert into public.app_permissions(code,module,name_th) values
 ('member.view','member','ดูสมาชิก'),('member.create','member','สมัครสมาชิก'),('member.apply','member','ผูกสมาชิกกับบิล'),
 ('member.history','member','ดูประวัติคะแนนสมาชิก'),('member.all_branches','member','ดูแลสมาชิกทุกสาขา')
 on conflict(code) do nothing returning id,code
)
insert into public.app_role_permissions(role_id,permission_id)
select r.id,a.id from public.app_roles r cross join added a
where r.code in ('owner','admin') or (a.code<>'member.all_branches' and exists(
 select 1 from public.app_role_permissions rp join public.app_permissions p on p.id=rp.permission_id
 where rp.role_id=r.id and p.code='pos.sell') and r.code<>'event_cashier') on conflict do nothing;

-- Append scope columns without replacing existing history columns or rows.
create or replace view public.member_point_history with (security_invoker=true) as
select t.id,t.member_id,m.member_no,m.full_name,m.phone,t.sale_id,s.sale_no,t.transaction_type,t.points_change,
 t.points_before,t.points_after,t.description,t.created_at,p.full_name created_by_name,p.email created_by_email,
 coalesce(s.branch_id,m.branch_id) branch_id,b.name branch_name
from public.member_point_transactions t join public.members m on m.id=t.member_id
left join public.sales s on s.id=t.sale_id left join public.profiles p on p.id=t.created_by
left join public.branches b on b.id=coalesce(s.branch_id,m.branch_id);
create or replace function public.business_records_page_v1(p_kind text,p_search text default '',p_branch_id uuid default null,p_status text default '',p_entity text default '',p_action text default '',p_date_from date default null,p_date_to date default null,p_page integer default 1,p_page_size integer default 50)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r jsonb;n integer:=greatest(1,coalesce(p_page,1));s integer:=least(100,greatest(1,coalesce(p_page_size,50)));b uuid:=p_branch_id;
begin
 perform public.event_general_access_guard_v2();
 if not public.is_active_user() then raise exception 'ACCOUNT_INACTIVE'; end if;
 if p_date_from>p_date_to then raise exception 'INVALID_DATE_RANGE'; end if;
 if p_kind='sales' then
  if not public.user_has_permission('bill.view') then perform public.require_permission('pos.search_bill'); end if;
  with f as materialized(select * from public.sale_list x where (b is null or x.branch_id=b)
    and (nullif(p_status,'') is null or x.status::text=p_status)
    and (nullif(btrim(p_search),'') is null or position(lower(btrim(p_search)) in lower(concat_ws(' ',x.sale_no,x.customer_name,x.customer_phone,x.created_by_name,x.created_by_email,x.branch_name)))>0)),
   p as(select * from f order by created_at desc,id limit s offset (n::bigint-1)*s)
  select jsonb_build_object('items',coalesce((select jsonb_agg(to_jsonb(x) order by created_at desc,id) from p x),'[]'),'total',(select count(*) from f)) into r;
 elsif p_kind='suppliers' then
  perform public.require_permission('purchasing.manage');
  with f as materialized(select * from public.supplier_list x where nullif(btrim(p_search),'') is null or position(lower(btrim(p_search)) in lower(concat_ws(' ',x.supplier_code,x.supplier_name,x.contact_name,x.phone,x.email)))>0),
   p as(select * from f order by supplier_name,id limit s offset (n::bigint-1)*s)
  select jsonb_build_object('items',coalesce((select jsonb_agg(to_jsonb(x) order by supplier_name,id) from p x),'[]'),'total',(select count(*) from f)) into r;
 elsif p_kind='audit' then
  perform public.require_permission('audit.view');
  with f as materialized(select * from public.audit_log_list x where (nullif(p_entity,'') is null or x.entity_type=p_entity) and (nullif(p_action,'') is null or x.action_type=p_action)
    and (p_date_from is null or x.created_at>=(p_date_from::timestamp at time zone 'Asia/Bangkok'))
    and (p_date_to is null or x.created_at<((p_date_to+1)::timestamp at time zone 'Asia/Bangkok'))
    and (nullif(btrim(p_search),'') is null or position(lower(btrim(p_search)) in lower(concat_ws(' ',x.action_type,x.entity_type,x.action_label,x.user_name,x.user_email,x.branch_name,x.details::text)))>0)),
   p as(select * from f order by created_at desc,id limit s offset (n::bigint-1)*s)
  select jsonb_build_object('items',coalesce((select jsonb_agg(to_jsonb(x) order by created_at desc,id) from p x),'[]'),'total',(select count(*) from f)) into r;
 elsif p_kind in ('member_history','members') then
  perform public.require_permission(case when p_kind='members' then 'member.view' else 'member.history' end);
  if not public.user_has_permission('member.all_branches') then
   select branch_id into b from public.profiles where id=auth.uid();
   if b is null then raise exception 'BRANCH_REQUIRED'; end if;
   if p_branch_id is not null and p_branch_id<>b then raise exception 'BRANCH_SCOPE_DENIED'; end if;
  end if;
  if p_kind='members' then
   with f as materialized(select * from public.member_list x where (b is null or x.branch_id=b)
     and (nullif(btrim(p_search),'') is null or position(lower(btrim(p_search)) in lower(concat_ws(' ',x.phone,x.full_name,x.member_no)))>0)),
    p as(select * from f order by updated_at desc,id limit s offset (n::bigint-1)*s)
   select jsonb_build_object('items',coalesce((select jsonb_agg(to_jsonb(x) order by updated_at desc,id) from p x),'[]'),'total',(select count(*) from f)) into r;
  else
   with f as materialized(select * from public.member_point_history x where (b is null or x.branch_id=b)
    and (nullif(btrim(p_search),'') is null or position(lower(btrim(p_search)) in lower(concat_ws(' ',x.phone,x.full_name,x.member_no,x.sale_no,x.description)))>0)),
   p as(select * from f order by created_at desc,id limit s offset (n::bigint-1)*s)
   select jsonb_build_object('items',coalesce((select jsonb_agg(to_jsonb(x) order by created_at desc,id) from p x),'[]'),'total',(select count(*) from f)) into r;
  end if;
 else raise exception 'INVALID_RECORD_KIND'; end if;
 return r||jsonb_build_object('page',n,'page_size',s);
end $$;
revoke all on function public.business_records_page_v1(text,text,uuid,text,text,text,date,date,integer,integer) from public,anon;
grant execute on function public.business_records_page_v1(text,text,uuid,text,text,text,date,date,integer,integer) to authenticated;

create or replace function public.create_supplier_safe_v1(p_payload jsonb,p_idempotency_key text)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare k public.operation_keys;r public.suppliers;request jsonb;terms integer;
begin
 perform public.require_permission('purchasing.manage');
 if char_length(btrim(coalesce(p_idempotency_key,'')))<10 or char_length(p_idempotency_key)>200 then raise exception 'INVALID_REQUEST_KEY'; end if;
 if nullif(btrim(p_payload->>'supplier_code'),'') is null or nullif(btrim(p_payload->>'supplier_name'),'') is null then raise exception 'SUPPLIER_CODE_AND_NAME_REQUIRED'; end if;
 terms:=coalesce(nullif(p_payload->>'payment_terms_days','')::integer,0);
 if terms<0 or terms>3650 then raise exception 'INVALID_PAYMENT_TERMS'; end if;
 request:=jsonb_build_object('supplier_code',btrim(p_payload->>'supplier_code'),'supplier_name',btrim(p_payload->>'supplier_name'),
  'contact_name',nullif(btrim(p_payload->>'contact_name'),''),'phone',nullif(btrim(p_payload->>'phone'),''),'email',nullif(btrim(p_payload->>'email'),''),
  'tax_id',nullif(btrim(p_payload->>'tax_id'),''),'payment_terms_days',terms,'address',nullif(btrim(p_payload->>'address'),''),'notes',nullif(btrim(p_payload->>'notes'),''));
 perform pg_advisory_xact_lock(hashtextextended(p_idempotency_key,0));
 select * into k from public.operation_keys where key=p_idempotency_key;
 if found then
  if k.user_id<>auth.uid() or k.operation<>'CREATE_SUPPLIER_V544' or k.result->'request' is distinct from request then raise exception 'IDEMPOTENCY_KEY_CONFLICT'; end if;
  return k.result||jsonb_build_object('replayed',true);
 end if;
 insert into public.suppliers(supplier_code,supplier_name,contact_name,phone,email,tax_id,payment_terms_days,address,notes)
 values(request->>'supplier_code',request->>'supplier_name',request->>'contact_name',request->>'phone',request->>'email',request->>'tax_id',terms,request->>'address',request->>'notes') returning * into r;
 request:=jsonb_build_object('request',request,'supplier',to_jsonb(r),'replayed',false);
 insert into public.operation_keys(key,user_id,operation,result) values(p_idempotency_key,auth.uid(),'CREATE_SUPPLIER_V544',request);
 return request;
end $$;
revoke all on function public.create_supplier_safe_v1(jsonb,text) from public,anon;
grant execute on function public.create_supplier_safe_v1(jsonb,text) to authenticated;

create or replace function public.update_product_prices_safe_v1(p_product_id uuid,p_expected_cost numeric,p_expected_price numeric,p_cost_price numeric,p_selling_price numeric)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare r public.products;
begin
 perform public.require_permission('product.manage');
 if p_cost_price is null or p_selling_price is null or p_cost_price<0 or p_selling_price<0
  or p_cost_price::text in ('NaN','Infinity','-Infinity') or p_selling_price::text in ('NaN','Infinity','-Infinity') then raise exception 'INVALID_PRICE'; end if;
 select * into r from public.products where id=p_product_id for update;
 if not found then raise exception 'PRODUCT_NOT_FOUND'; end if;
 if r.cost_price=p_cost_price and r.selling_price=p_selling_price then return to_jsonb(r); end if;
 if r.cost_price is distinct from p_expected_cost or r.selling_price is distinct from p_expected_price then raise exception 'PRICE_CHANGED_REFRESH_REQUIRED'; end if;
 update public.products set cost_price=p_cost_price,selling_price=p_selling_price,updated_at=now() where id=p_product_id returning * into r;
 return to_jsonb(r);
end $$;
revoke all on function public.update_product_prices_safe_v1(uuid,numeric,numeric,numeric,numeric) from public,anon;
grant execute on function public.update_product_prices_safe_v1(uuid,numeric,numeric,numeric,numeric) to authenticated;

-- Retain the existing registration API and add the permissions its page uses.
do $$
declare f record;body text;
begin
 for f in select p.oid,p.prosrc from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='create_member' loop
  if position('require_permission(''member.create'')' in f.prosrc)=0 then
   body:=regexp_replace(f.prosrc,'(^|\n)([[:space:]]*)begin\M',E'\\1\\2begin\n perform public.require_permission(''member.create'');\n if not public.user_has_permission(''member.all_branches'') and (p_branch_id is null or p_branch_id is distinct from (select branch_id from public.profiles where id=auth.uid())) then raise exception ''BRANCH_SCOPE_DENIED''; end if;');
   execute replace(pg_get_functiondef(f.oid),f.prosrc,body);
  end if;
 end loop;
end $$;

create or replace function public.apply_member_to_sale_by_lookup(p_sale_no text,p_phone text,p_points_to_redeem numeric default 0)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare s public.sales;m public.members;r public.sales;own_branch uuid;
begin
 perform public.require_permission('member.apply');
 if coalesce(p_points_to_redeem,0)<0 or p_points_to_redeem::text in ('NaN','Infinity','-Infinity') then raise exception 'INVALID_POINTS'; end if;
 select * into s from public.sales where sale_no=btrim(p_sale_no) for update;
 select * into m from public.members where phone=regexp_replace(p_phone,'\D','','g') and is_active;
 if s.id is null or m.id is null then raise exception 'SALE_OR_MEMBER_NOT_FOUND'; end if;
 if not public.user_has_permission('member.all_branches') then
  select branch_id into own_branch from public.profiles where id=auth.uid();
  if own_branch is null or s.branch_id is distinct from own_branch or m.branch_id is distinct from own_branch then raise exception 'BRANCH_SCOPE_DENIED'; end if;
 end if;
 if s.member_id=m.id then
  if coalesce((to_jsonb(s)->>'points_redeemed')::numeric,0)<>coalesce(p_points_to_redeem,0) then raise exception 'MEMBER_REQUEST_CONFLICT'; end if;
  r:=s;
 else r:=public.apply_member_to_sale(s.id,m.id,p_points_to_redeem); end if;
 select * into m from public.members where id=m.id;
 return to_jsonb(r)||jsonb_build_object('member_no',m.member_no,'member_name',m.full_name,'points_balance',m.points_balance);
end $$;

-- Member grants are independent from the ability to sell. Keep direct legacy
-- entry points inside the same branch scope as the member pages.
do $$
declare f record;body text;
begin
 for f in select p.oid,p.proname,p.prosrc from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname in ('create_member','apply_member_to_sale') loop
  body:=replace(f.prosrc,'public.require_permission(''pos.sell'')','public.require_permission('''||case when f.proname='create_member' then 'member.create' else 'member.apply' end||''')');
  if f.proname='apply_member_to_sale' and position('MEMBER_BRANCH_SCOPE' in body)=0 then
   body:=regexp_replace(body,'(^|\n)([[:space:]]*)begin\M',E'\\1\\2begin\n perform public.require_permission(''member.apply'');\n -- MEMBER_BRANCH_SCOPE\n if not public.user_has_permission(''member.all_branches'') and ((select branch_id from public.profiles where id=auth.uid()) is null or (select branch_id from public.sales where id=p_sale_id) is distinct from (select branch_id from public.profiles where id=auth.uid()) or (select branch_id from public.members where id=p_member_id) is distinct from (select branch_id from public.profiles where id=auth.uid())) then raise exception ''BRANCH_SCOPE_DENIED''; end if;');
  end if;
  if body<>f.prosrc then execute replace(pg_get_functiondef(f.oid),f.prosrc,body); end if;
 end loop;
end $$;
