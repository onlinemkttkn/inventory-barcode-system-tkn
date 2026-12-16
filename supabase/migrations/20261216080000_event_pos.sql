begin;

-- One independently allocated stock location and offline terminal per event.
create table public.pos_events (
 id uuid primary key, code text not null unique, name text not null,
 source_branch_id uuid not null references public.branches(id), branch_id uuid not null unique references public.branches(id),
 cashier_id uuid not null references auth.users(id), status text not null default 'DRAFT' check(status in ('DRAFT','OPEN','COUNTING','CLOSED')),
 starts_on date not null, ends_on date not null, location text not null default '',
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),closed_at timestamptz,
 check(ends_on>=starts_on)
);
create table public.pos_event_stock (
 event_id uuid not null references public.pos_events(id),product_id uuid not null references public.products(id),
 basket text not null,unit_price numeric(12,2) not null check(unit_price>0),allocated integer not null check(allocated>0),
 returned integer not null default 0 check(returned>=0),lost integer not null default 0 check(lost>=0),
 primary key(event_id,product_id)
);
create table public.pos_event_terminals (
 event_id uuid primary key references public.pos_events(id),device_id uuid not null,user_id uuid not null references auth.users(id),
 secret_hash text not null,last_sequence integer not null default 0,opened_at timestamptz not null default now(),finished_at timestamptz
);
create table public.pos_event_bills (
 id uuid primary key,event_id uuid not null references public.pos_events(id),device_id uuid not null,
 sequence integer not null check(sequence>0),receipt_no text not null unique,sale_id uuid not null unique references public.sales(id),
 payload jsonb not null,sold_at timestamptz not null,synced_at timestamptz not null default now(),unique(event_id,sequence)
);
create table public.pos_event_operations (
 id uuid primary key,event_id uuid not null references public.pos_events(id),actor_id uuid not null references auth.users(id),
 payload jsonb not null,result jsonb not null
);
alter table public.pos_events enable row level security;
alter table public.pos_event_stock enable row level security;
alter table public.pos_event_terminals enable row level security;
alter table public.pos_event_bills enable row level security;
alter table public.pos_event_operations enable row level security;
revoke all on public.pos_events,public.pos_event_stock,public.pos_event_terminals,public.pos_event_bills,public.pos_event_operations from public,anon,authenticated;

create function public.event_access_v1(p_event_id uuid,p_manage boolean default false) returns public.pos_events
language plpgsql security definer set search_path='' as $$
declare e public.pos_events;
begin
 select * into e from public.pos_events where id=p_event_id;
 if not found or not public.is_active_user() then raise exception 'EVENT_ACCESS_DENIED' using errcode='42501'; end if;
 if p_manage then
  perform public.require_permission('inventory.transfer');
  if not public.is_admin() and exists(select 1 from public.profiles where id=auth.uid() and branch_id is not null and branch_id<>e.source_branch_id) then raise exception 'EVENT_ACCESS_DENIED' using errcode='42501'; end if;
 elsif not (e.cashier_id=auth.uid() and public.user_has_permission('pos.sell')) and not (
  public.user_has_permission('inventory.transfer') and (public.is_admin() or exists(select 1 from public.profiles where id=auth.uid() and (branch_id is null or branch_id=e.source_branch_id)))) then
  raise exception 'EVENT_ACCESS_DENIED' using errcode='42501';
 end if;
 return e;
end $$;

-- Prevent ordinary POS, stock adjustments and transfers from consuming a terminal's reserved stock.
create function public.protect_event_stock_v1() returns trigger language plpgsql security definer set search_path='' as $$
declare eid uuid;
begin
 select id into eid from public.pos_events where branch_id=coalesce(new.branch_id,old.branch_id);
 if eid is not null and current_setting('tkn.event_write',true) is distinct from eid::text then raise exception 'EVENT_STOCK_RESERVED_USE_EVENT_POS'; end if;
 return coalesce(new,old);
end $$;
create trigger protect_event_stock before insert or update or delete on public.branch_inventory for each row execute function public.protect_event_stock_v1();

create function public.event_catalog_v1() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not public.user_has_permission('pos.sell') and not public.user_has_permission('inventory.transfer') then raise exception 'EVENT_ACCESS_DENIED' using errcode='42501'; end if;
 return jsonb_build_object(
 'events',coalesce((select jsonb_agg(to_jsonb(e)||jsonb_build_object('sales_total',coalesce(s.total,0),'bill_count',coalesce(s.bills,0)) order by e.created_at desc)
 from public.pos_events e left join lateral(select sum(s.net_total) total,count(*) bills from public.pos_event_bills b join public.sales s on s.id=b.sale_id where b.event_id=e.id) s on true
 where (e.cashier_id=auth.uid() and public.user_has_permission('pos.sell')) or (public.user_has_permission('inventory.transfer') and (public.is_admin() or exists(select 1 from public.profiles where id=auth.uid() and (branch_id is null or branch_id=e.source_branch_id))))),'[]'),
 'branches',coalesce((select jsonb_agg(to_jsonb(b) order by b.sort_order,b.name) from public.branches b where b.is_active and not exists(select 1 from public.pos_events e where e.branch_id=b.id) and (public.is_admin() or exists(select 1 from public.profiles where id=auth.uid() and (branch_id is null or branch_id=b.id)))),'[]'),
 'cashiers',case when public.user_has_permission('inventory.transfer') then coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',coalesce(p.full_name,p.email)) order by p.email) from public.profiles p where p.is_active and public.user_has_permission('pos.sell',p.id)),'[]') else '[]'::jsonb end,
 'can_manage',public.user_has_permission('inventory.transfer'));
end $$;

create function public.event_create_v1(p_id uuid,p_name text,p_source_branch_id uuid,p_cashier_id uuid,p_starts_on date,p_ends_on date,p_location text default '') returns jsonb
language plpgsql security definer set search_path='' as $$
declare bid uuid;code text;e public.pos_events;
begin
 perform public.require_permission('inventory.transfer');
 if nullif(btrim(p_name),'') is null or length(p_name)>120 or p_starts_on is null or p_ends_on<p_starts_on or p_ends_on is null then raise exception 'INVALID_EVENT_DETAILS'; end if;
 if not public.is_admin() and exists(select 1 from public.profiles where id=auth.uid() and branch_id is not null and branch_id<>p_source_branch_id) then raise exception 'EVENT_ACCESS_DENIED'; end if;
 if not exists(select 1 from public.branches where id=p_source_branch_id and is_active) or exists(select 1 from public.pos_events where branch_id=p_source_branch_id) then raise exception 'INVALID_EVENT_SOURCE'; end if;
 if not public.user_has_permission('pos.sell',p_cashier_id) then raise exception 'EVENT_CASHIER_REQUIRED'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_id::text,0));
 select * into e from public.pos_events where id=p_id;
 if found then
  if e.created_by<>auth.uid() or e.name<>btrim(p_name) or e.source_branch_id<>p_source_branch_id or e.cashier_id<>p_cashier_id or e.starts_on<>p_starts_on or e.ends_on<>p_ends_on or e.location<>btrim(coalesce(p_location,'')) then raise exception 'EVENT_REQUEST_CONFLICT'; end if;
  return to_jsonb(e);
 end if;
 code:='EV-'||replace(p_id::text,'-','');
 insert into public.branches(code,name,branch_type,sort_order) values(code,'Event · '||btrim(p_name),'BRANCH',100) returning id into bid;
 insert into public.pos_events(id,code,name,source_branch_id,branch_id,cashier_id,starts_on,ends_on,location,created_by)
 values(p_id,code,btrim(p_name),p_source_branch_id,bid,p_cashier_id,p_starts_on,p_ends_on,btrim(coalesce(p_location,'')),auth.uid()) returning * into e;
 return to_jsonb(e);
end $$;

create function public.event_snapshot_v1(p_event_id uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare e public.pos_events;items jsonb;
begin
 e:=public.event_access_v1(p_event_id);
 select coalesce(jsonb_agg(jsonb_build_object('product_id',p.id,'product_code',p.product_code,'barcode',p.barcode,'name',p.name,
 'basket',a.basket,'unit_price',a.unit_price,'allocated',a.allocated,'remaining',coalesce(b.quantity,0),'returned',a.returned,'lost',a.lost) order by a.basket,a.unit_price,p.product_code),'[]') into items
 from public.pos_event_stock a join public.products p on p.id=a.product_id left join public.branch_inventory b on b.product_id=a.product_id and b.branch_id=e.branch_id where a.event_id=e.id;
 return jsonb_build_object('event',to_jsonb(e),'items',items,'server_time',now(),
 'terminal', (select jsonb_build_object('device_id',device_id,'user_id',user_id,'last_sequence',last_sequence,'finished',finished_at is not null) from public.pos_event_terminals where event_id=e.id),
 'summary',(select jsonb_build_object('total',coalesce(sum(s.net_total),0),'bills',count(*),'units',coalesce(sum((select sum((x->>'quantity')::integer) from jsonb_array_elements(b.payload->'items') x)),0)) from public.pos_event_bills b join public.sales s on s.id=b.sale_id where b.event_id=e.id));
end $$;

create function public.event_allocate_v1(p_event_id uuid,p_request_id uuid,p_items jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare e public.pos_events;i record;stock numeric;boxed numeric;tr public.transfer_documents;prior public.pos_event_operations;result jsonb;
begin
 e:=public.event_access_v1(p_event_id,true);
 perform pg_advisory_xact_lock(hashtextextended(p_request_id::text,0));
 select * into prior from public.pos_event_operations where id=p_request_id;
 if found then
  if prior.event_id<>e.id or prior.actor_id<>auth.uid() or prior.payload<>p_items then raise exception 'EVENT_REQUEST_CONFLICT'; end if;
  return prior.result;
 end if;
 select * into e from public.pos_events where id=e.id for update;
 if e.status<>'DRAFT' then raise exception 'EVENT_ALLOCATION_LOCKED'; end if;
 if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 500 then raise exception 'EVENT_ITEMS_REQUIRED'; end if;
 if (select count(distinct x->>'product_id') from jsonb_array_elements(p_items) x)<>jsonb_array_length(p_items) then raise exception 'EVENT_DUPLICATE_PRODUCT'; end if;
 for i in select * from jsonb_to_recordset(p_items) x(product_id uuid,quantity numeric,unit_price numeric,basket text) order by product_id loop
  if i.quantity is null or i.quantity<=0 or i.quantity<>trunc(i.quantity) or i.quantity>1000000 or i.unit_price is null or i.unit_price<=0 or i.unit_price>999999999 or i.unit_price<>round(i.unit_price,2) or nullif(btrim(i.basket),'') is null or length(i.basket)>80 then raise exception 'INVALID_EVENT_ITEM'; end if;
  select quantity into stock from public.branch_inventory where branch_id=e.source_branch_id and product_id=i.product_id for update;
  select coalesce(sum(bi.quantity),0) into boxed from public.tkn_v5261_box_tracking t join public.stock_boxes b on b.id=t.box_id join public.stock_box_items bi on bi.box_id=b.id
  join lateral(select h.workflow_status from public.tkn_box_history h where h.box_id=b.id order by h.revision desc,h.created_at desc limit 1) h on true
  where t.branch_id=e.source_branch_id and t.location_state='WAREHOUSE' and t.active_transfer_id is null and b.status::text='CLOSED' and h.workflow_status='IN_STOCK' and bi.product_id=i.product_id;
  if coalesce(stock,0)-boxed<i.quantity then raise exception 'EVENT_INSUFFICIENT_LOOSE_STOCK'; end if;
  if exists(select 1 from public.pos_event_stock a where a.event_id=e.id and a.product_id=i.product_id and (a.unit_price<>i.unit_price or a.basket<>btrim(i.basket))) then raise exception 'EVENT_PRODUCT_PRICE_OR_BASKET_CONFLICT'; end if;
 end loop;
 perform set_config('tkn.event_write',e.id::text,true);
 tr:=public.create_branch_transfer(e.source_branch_id,e.branch_id,p_items,e.code,'เบิกสต็อกงาน Event');
 perform public.receive_branch_transfer(tr.id);
 insert into public.pos_event_stock(event_id,product_id,basket,unit_price,allocated)
 select e.id,x.product_id,btrim(x.basket),x.unit_price,x.quantity::integer from jsonb_to_recordset(p_items) x(product_id uuid,quantity numeric,unit_price numeric,basket text)
 on conflict(event_id,product_id) do update set allocated=pos_event_stock.allocated+excluded.allocated;
 result:=jsonb_build_object('success',true,'transfer_no',tr.transfer_no);
 insert into public.pos_event_operations values(p_request_id,e.id,auth.uid(),p_items,result);
 perform set_config('tkn.event_write','',true);
 return result;
end $$;

create function public.event_prepare_v1(p_event_id uuid,p_device_id uuid,p_secret text) returns jsonb language plpgsql security definer set search_path='' as $$
declare e public.pos_events;t public.pos_event_terminals;
begin
 e:=public.event_access_v1(p_event_id);
 perform public.require_permission('pos.sell');
 if e.cashier_id<>auth.uid() then raise exception 'EVENT_ASSIGNED_CASHIER_REQUIRED'; end if;
 if p_secret is null or p_secret !~ '^[a-f0-9]{64}$' or p_device_id is null then raise exception 'INVALID_EVENT_DEVICE'; end if;
 select * into e from public.pos_events where id=e.id for update;
 if e.status not in ('DRAFT','OPEN') then raise exception 'EVENT_NOT_OPEN'; end if;
 if not exists(select 1 from public.pos_event_stock where event_id=e.id) then raise exception 'EVENT_STOCK_REQUIRED'; end if;
 select * into t from public.pos_event_terminals where event_id=e.id;
 if found and (t.device_id<>p_device_id or t.user_id<>auth.uid() or t.secret_hash<>encode(extensions.digest(p_secret,'sha256'),'hex')) then raise exception 'EVENT_ALREADY_PREPARED_ON_ANOTHER_DEVICE'; end if;
 insert into public.pos_event_terminals(event_id,device_id,user_id,secret_hash) values(e.id,p_device_id,auth.uid(),encode(extensions.digest(p_secret,'sha256'),'hex')) on conflict do nothing;
 update public.pos_events set status='OPEN' where id=e.id;
 return public.event_snapshot_v1(e.id);
end $$;

create function public.event_sync_bill_v1(p_event_id uuid,p_device_id uuid,p_secret text,p_bill jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare e public.pos_events;t public.pos_event_terminals;b public.pos_event_bills;s public.sales;i record;total numeric;seq integer;bid uuid;stamp timestamptz;receipt text;result jsonb;
begin
 e:=public.event_access_v1(p_event_id);
 perform public.require_permission('pos.sell');
 select * into e from public.pos_events where id=e.id for update;
 select * into t from public.pos_event_terminals where event_id=e.id for update;
 if not found or t.user_id<>auth.uid() or t.device_id<>p_device_id or t.secret_hash<>encode(extensions.digest(coalesce(p_secret,''),'sha256'),'hex') then raise exception 'EVENT_DEVICE_ACCESS_DENIED'; end if;
 bid:=(p_bill->>'id')::uuid;seq:=(p_bill->>'sequence')::integer;
 select * into b from public.pos_event_bills where id=bid;
 if found then
  if b.event_id<>e.id or b.device_id<>p_device_id or b.payload<>p_bill then raise exception 'EVENT_BILL_CONFLICT'; end if;
  return jsonb_build_object('sale_id',b.sale_id,'receipt_no',b.receipt_no,'sequence',b.sequence);
 end if;
 if e.status<>'OPEN' or t.finished_at is not null then raise exception 'EVENT_NOT_OPEN'; end if;
 if seq is null or seq<>t.last_sequence+1 or bid is null or seq>1000000 then raise exception 'EVENT_SEQUENCE_MISMATCH'; end if;
 if jsonb_typeof(p_bill->'items') is distinct from 'array' or jsonb_array_length(p_bill->'items') not between 1 and 500 then raise exception 'EVENT_ITEMS_REQUIRED'; end if;
 if (select count(distinct x->>'product_id') from jsonb_array_elements(p_bill->'items') x)<>jsonb_array_length(p_bill->'items') then raise exception 'EVENT_DUPLICATE_PRODUCT'; end if;
 total:=0;
 for i in select * from jsonb_to_recordset(p_bill->'items') x(product_id uuid,quantity numeric,unit_price numeric) loop
  if i.quantity is null or i.quantity<=0 or i.quantity<>trunc(i.quantity) or i.quantity>1000000 or i.unit_price is null or not exists(select 1 from public.pos_event_stock a where a.event_id=e.id and a.product_id=i.product_id and a.unit_price=i.unit_price) then raise exception 'INVALID_EVENT_SALE_LINE'; end if;
  total:=total+i.quantity*i.unit_price;
 end loop;
 if total<=0 or total>999999999 or (p_bill->>'total')::numeric is distinct from total or (p_bill->>'received')::numeric is null or (p_bill->>'received')::numeric<total or (p_bill->>'received')::numeric>999999999 or (p_bill->>'received')::numeric<>round((p_bill->>'received')::numeric,2) then raise exception 'INVALID_EVENT_PAYMENT'; end if;
 stamp:=(p_bill->>'sold_at')::timestamptz;
 if stamp is null or stamp<t.opened_at-interval '1 day' or stamp>now()+interval '1 day' then raise exception 'INVALID_EVENT_SALE_TIME'; end if;
 receipt:=e.code||'-'||lpad(seq::text,6,'0');
 if p_bill->>'receipt_no' is distinct from receipt then raise exception 'INVALID_EVENT_RECEIPT'; end if;
 perform set_config('tkn.event_write',e.id::text,true);
 perform set_config('tkn.movement_type','EVENT_SALE',true);
 perform set_config('tkn.source_type','EVENT',true);
 perform set_config('tkn.source_no',receipt,true);
 s:=public.create_pos_sale(e.branch_id,p_bill->'items',0,'CASH',(p_bill->>'received')::numeric,null,null,'Event · '||e.name||' · '||receipt);
 update public.sales set sale_no=receipt,created_at=stamp,cashier_user_id=auth.uid(),cashier_display_name=(select coalesce(full_name,email) from public.profiles where id=auth.uid()) where id=s.id;
 insert into public.pos_event_bills(id,event_id,device_id,sequence,receipt_no,sale_id,payload,sold_at) values(bid,e.id,p_device_id,seq,receipt,s.id,p_bill,stamp);
 update public.pos_event_terminals set last_sequence=seq where event_id=e.id;
 perform set_config('tkn.event_write','',true);
 return jsonb_build_object('sale_id',s.id,'receipt_no',receipt,'sequence',seq);
end $$;

create function public.event_finish_v1(p_event_id uuid,p_device_id uuid,p_secret text,p_last_sequence integer) returns jsonb language plpgsql security definer set search_path='' as $$
declare e public.pos_events;t public.pos_event_terminals;
begin
 e:=public.event_access_v1(p_event_id);
 select * into e from public.pos_events where id=e.id for update;
 select * into t from public.pos_event_terminals where event_id=e.id for update;
 if not found or t.user_id<>auth.uid() or t.device_id<>p_device_id or t.secret_hash<>encode(extensions.digest(coalesce(p_secret,''),'sha256'),'hex') then raise exception 'EVENT_DEVICE_ACCESS_DENIED'; end if;
 if t.last_sequence is distinct from p_last_sequence then raise exception 'EVENT_UNSYNCED_BILLS'; end if;
 if e.status not in ('OPEN','COUNTING') then raise exception 'EVENT_NOT_OPEN'; end if;
 update public.pos_event_terminals set finished_at=coalesce(finished_at,now()) where event_id=e.id;
 update public.pos_events set status='COUNTING' where id=e.id;
 return public.event_snapshot_v1(e.id);
end $$;

create function public.event_close_v1(p_event_id uuid,p_counts jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare e public.pos_events;i record;balance numeric;returns jsonb;
begin
 e:=public.event_access_v1(p_event_id,true);
 select * into e from public.pos_events where id=e.id for update;
 if e.status='CLOSED' then return public.event_snapshot_v1(e.id); end if;
 if e.status not in ('DRAFT','COUNTING') then raise exception 'EVENT_FINISH_TERMINAL_FIRST'; end if;
 if jsonb_typeof(p_counts) is distinct from 'array' or jsonb_array_length(p_counts)<>(select count(*) from public.pos_event_stock where event_id=e.id) or (select count(distinct x->>'product_id') from jsonb_array_elements(p_counts) x)<>jsonb_array_length(p_counts) then raise exception 'EVENT_ALL_COUNTS_REQUIRED'; end if;
 perform set_config('tkn.event_write',e.id::text,true);
 perform set_config('tkn.movement_type','EVENT_RETURN',true);
 perform set_config('tkn.source_type','EVENT',true);
 perform set_config('tkn.source_no',e.code,true);
 for i in select * from jsonb_to_recordset(p_counts) x(product_id uuid,returned numeric,lost numeric) order by product_id loop
  if i.returned is null or i.lost is null or i.returned<0 or i.lost<0 or i.returned<>trunc(i.returned) or i.lost<>trunc(i.lost) or not exists(select 1 from public.pos_event_stock where event_id=e.id and product_id=i.product_id) then raise exception 'INVALID_EVENT_COUNT'; end if;
  select quantity into balance from public.branch_inventory where branch_id=e.branch_id and product_id=i.product_id for update;
  if coalesce(balance,0)<>i.returned+i.lost then raise exception 'EVENT_COUNT_MISMATCH'; end if;
  update public.branch_inventory set quantity=0,updated_at=now() where branch_id=e.branch_id and product_id=i.product_id;
  insert into public.branch_inventory(branch_id,product_id,quantity) values(e.source_branch_id,i.product_id,i.returned) on conflict(branch_id,product_id) do update set quantity=branch_inventory.quantity+excluded.quantity,updated_at=now();
  update public.pos_event_stock set returned=i.returned,lost=i.lost where event_id=e.id and product_id=i.product_id;
 end loop;
 update public.pos_events set status='CLOSED',closed_at=now() where id=e.id;
 update public.branches set is_active=false where id=e.branch_id;
 perform public.write_audit_log('CLOSE','EVENT',e.id::text,e.code,jsonb_build_object('counts',p_counts),e.source_branch_id,null);
 perform set_config('tkn.event_write','',true);
 return public.event_snapshot_v1(e.id);
end $$;

-- All access is through checked RPCs. Helpers and terminal hashes are private.
revoke all on function public.event_access_v1(uuid,boolean),public.protect_event_stock_v1() from public,anon,authenticated;
revoke all on function public.event_catalog_v1(),public.event_create_v1(uuid,text,uuid,uuid,date,date,text),public.event_snapshot_v1(uuid),public.event_allocate_v1(uuid,uuid,jsonb),public.event_prepare_v1(uuid,uuid,text),public.event_sync_bill_v1(uuid,uuid,text,jsonb),public.event_finish_v1(uuid,uuid,text,integer),public.event_close_v1(uuid,jsonb) from public,anon;
grant execute on function public.event_catalog_v1(),public.event_create_v1(uuid,text,uuid,uuid,date,date,text),public.event_snapshot_v1(uuid),public.event_allocate_v1(uuid,uuid,jsonb),public.event_prepare_v1(uuid,uuid,text),public.event_sync_bill_v1(uuid,uuid,text,jsonb),public.event_finish_v1(uuid,uuid,text,integer),public.event_close_v1(uuid,jsonb) to authenticated;
insert into public.system_migrations(phase,description) values('EVENT_POS_20261216','Independent event stock, one offline terminal per event, idempotent receipt synchronization and counted returns') on conflict do nothing;
notify pgrst,'reload schema';
commit;
