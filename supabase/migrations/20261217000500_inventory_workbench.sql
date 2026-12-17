-- Paged inventory tools. Existing stock APIs stay compatible.
create or replace function public.inventory_adjustment_page_v1(p_branch_id uuid,p_search text default '',p_page integer default 1,p_page_size integer default 50)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r jsonb; n integer:=greatest(1,coalesce(p_page,1)); s integer:=least(100,greatest(1,coalesce(p_page_size,50)));
begin
 perform public.require_permission('inventory.view');
 if not exists(select 1 from public.branches where id=p_branch_id and is_active) then raise exception 'ACTIVE_BRANCH_REQUIRED'; end if;
 with filtered as materialized (
  select p.id product_id,p.product_code,p.barcode,p.name product_name,p_branch_id branch_id,
   coalesce(i.quantity,0) quantity,coalesce(i.minimum_stock,0) minimum_stock
  from public.products p left join public.branch_inventory i on i.product_id=p.id and i.branch_id=p_branch_id
  where p.is_active and (nullif(btrim(p_search),'') is null or position(lower(btrim(p_search)) in lower(concat_ws(' ',p.product_code,p.barcode,p.name,p.source_barcode,p.base_sku)))>0)
 ), paged as (select * from filtered order by product_name,product_code,product_id limit s offset (n::bigint-1)*s)
 select jsonb_build_object('items',coalesce((select jsonb_agg(to_jsonb(x) order by product_name,product_code,product_id) from paged x),'[]'),
  'total',(select count(*) from filtered),'page',n,'page_size',s) into r;
 return r;
end $$;

create or replace function public.inventory_adjust_stock_v1(p_branch_id uuid,p_product_id uuid,p_expected_quantity numeric,p_expected_minimum numeric,p_quantity numeric,p_minimum_stock numeric,p_reason text,p_idempotency_key text)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare r public.branch_inventory;k public.operation_keys;request jsonb;result jsonb;
begin
 perform public.require_permission('inventory.adjust');
 if p_quantity is null or p_minimum_stock is null or p_expected_quantity is null or p_expected_minimum is null
  or p_quantity::text in ('NaN','Infinity','-Infinity') or p_minimum_stock::text in ('NaN','Infinity','-Infinity')
  or p_expected_quantity::text in ('NaN','Infinity','-Infinity') or p_expected_minimum::text in ('NaN','Infinity','-Infinity')
  or least(p_quantity,p_minimum_stock,p_expected_quantity,p_expected_minimum)<0
  or trunc(p_quantity,3)<>p_quantity or trunc(p_minimum_stock,3)<>p_minimum_stock then raise exception 'INVALID_STOCK_QUANTITY'; end if;
 if char_length(btrim(coalesce(p_reason,'')))<5 or nullif(btrim(p_idempotency_key),'') is null or char_length(p_idempotency_key)>200 then raise exception 'REASON_AND_KEY_REQUIRED'; end if;
 request:=jsonb_build_object('branch',p_branch_id,'product',p_product_id,'expected',p_expected_quantity,'expected_minimum',p_expected_minimum,'quantity',p_quantity,'minimum',p_minimum_stock,'reason',btrim(p_reason));
 perform pg_advisory_xact_lock(hashtextextended(p_idempotency_key,0));
 select * into k from public.operation_keys where key=p_idempotency_key;
 if found then
  if k.user_id<>auth.uid() or k.operation<>'ADJUST_V543' or k.result->'request' is distinct from request then raise exception 'IDEMPOTENCY_KEY_CONFLICT'; end if;
  return k.result||jsonb_build_object('replayed',true);
 end if;
 if not exists(select 1 from public.branches where id=p_branch_id and is_active) then raise exception 'ACTIVE_BRANCH_REQUIRED'; end if;
 if not exists(select 1 from public.products where id=p_product_id and is_active) then raise exception 'ACTIVE_PRODUCT_REQUIRED'; end if;
 insert into public.branch_inventory(branch_id,product_id,quantity) values(p_branch_id,p_product_id,0) on conflict do nothing;
 select * into r from public.branch_inventory where branch_id=p_branch_id and product_id=p_product_id for update;
 if r.quantity is distinct from p_expected_quantity or r.minimum_stock is distinct from p_expected_minimum then raise exception 'STOCK_CHANGED_REFRESH_REQUIRED'; end if;
 r:=public.set_branch_product_stock(p_branch_id,p_product_id,p_quantity,p_minimum_stock,btrim(p_reason));
 result:=jsonb_build_object('request',request,'inventory',to_jsonb(r),'replayed',false);
 insert into public.operation_keys(key,user_id,operation,result) values(p_idempotency_key,auth.uid(),'ADJUST_V543',result);
 return result;
end $$;

create or replace function public.inventory_transfer_page_v1(p_destination_branch_id uuid,p_search text default '',p_page integer default 1,p_page_size integer default 50)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r jsonb;n integer:=greatest(1,coalesce(p_page,1));s integer:=least(100,greatest(1,coalesce(p_page_size,50)));
begin
 perform public.require_permission('inventory.transfer');
 if not exists(select 1 from public.branches where id=p_destination_branch_id and is_active) then raise exception 'ACTIVE_BRANCH_REQUIRED'; end if;
 with filtered as materialized (
  select d.*,b.name source_branch_name,c.name destination_branch_name,
   (select count(*) from public.transfer_items i where i.transfer_id=d.id) total_lines,
   (select coalesce(sum(quantity_sent),0) from public.transfer_items i where i.transfer_id=d.id) total_quantity
  from public.transfer_documents d join public.branches b on b.id=d.source_branch_id join public.branches c on c.id=d.destination_branch_id
  where d.status='IN_TRANSIT' and d.destination_branch_id=p_destination_branch_id
   and (nullif(btrim(p_search),'') is null or position(lower(btrim(p_search)) in lower(concat_ws(' ',d.transfer_no,d.reference_no,b.name,d.notes)))>0)
 ), paged as (select * from filtered order by sent_at desc,id limit s offset (n::bigint-1)*s)
 select jsonb_build_object('items',coalesce((select jsonb_agg(to_jsonb(x) order by sent_at desc,id) from paged x),'[]'),
  'total',(select count(*) from filtered),'page',n,'page_size',s) into r;return r;
end $$;

create or replace function public.inventory_transfer_detail_v1(p_transfer_id uuid,p_destination_branch_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare d public.transfer_documents; r jsonb;
begin
 perform public.require_permission('inventory.transfer');
 select * into d from public.transfer_documents where id=p_transfer_id;
 if not found then raise exception 'TRANSFER_NOT_FOUND'; end if;
 if d.destination_branch_id is distinct from p_destination_branch_id then raise exception 'DESTINATION_BRANCH_MISMATCH'; end if;
 select jsonb_build_object('document',to_jsonb(d)||jsonb_build_object('source_branch_name',b.name,'destination_branch_name',c.name),
  'items',coalesce((select jsonb_agg(jsonb_build_object('product_id',i.product_id,'product_code',p.product_code,'barcode',p.barcode,'product_name',p.name,'quantity_sent',i.quantity_sent,'quantity_received',i.quantity_received) order by p.product_code,p.id)
   from public.transfer_items i join public.products p on p.id=i.product_id where i.transfer_id=d.id),'[]')) into r
 from public.branches b,public.branches c where b.id=d.source_branch_id and c.id=d.destination_branch_id;return r;
end $$;

create or replace function public.inventory_receive_transfer_v1(p_transfer_id uuid,p_destination_branch_id uuid)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare d public.transfer_documents;
begin
 perform public.require_permission('inventory.transfer');
 select * into d from public.transfer_documents where id=p_transfer_id for update;
 if not found then raise exception 'TRANSFER_NOT_FOUND'; end if;
 if d.destination_branch_id is distinct from p_destination_branch_id then raise exception 'DESTINATION_BRANCH_MISMATCH'; end if;
 if d.status='RECEIVED' then return jsonb_build_object('document',to_jsonb(d),'already_received',true); end if;
 if not exists(select 1 from public.branches where id=d.destination_branch_id and is_active) then raise exception 'ACTIVE_BRANCH_REQUIRED'; end if;
 d:=public.receive_branch_transfer(p_transfer_id);
 return jsonb_build_object('document',to_jsonb(d),'already_received',false);
end $$;

create or replace function public.inventory_hub_queue_v1(p_branch_id uuid default null,p_search text default '',p_page integer default 1,p_page_size integer default 20)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r jsonb;n integer:=greatest(1,coalesce(p_page,1));s integer:=least(100,greatest(1,coalesce(p_page_size,20)));
begin
 perform public.require_permission('inventory.view');
 if p_branch_id is not null and not exists(select 1 from public.branches where id=p_branch_id and is_active) then raise exception 'ACTIVE_BRANCH_REQUIRED'; end if;
 with filtered as materialized (
  select h.id history_id,h.box_id,h.box_code,h.closed_at,h.branch_id,b.name branch_name,h.sku_count,h.total_quantity,h.location_text,h.category_text
  from public.tkn_box_history h left join public.branches b on b.id=h.branch_id
  where h.workflow_status='WAITING_STOCK' and (p_branch_id is null or h.branch_id=p_branch_id)
   and (nullif(btrim(p_search),'') is null or position(lower(btrim(p_search)) in lower(concat_ws(' ',h.box_code,h.category_text,h.location_text,b.name)))>0)
 ), paged as (select * from filtered order by closed_at,history_id limit s offset (n::bigint-1)*s)
 select jsonb_build_object('items',coalesce((select jsonb_agg(to_jsonb(x) order by closed_at,history_id) from paged x),'[]'),
  'total',(select count(*) from filtered),'total_quantity',(select coalesce(sum(total_quantity),0) from filtered),
  'page',n,'page_size',s) into r;return r;
end $$;

revoke all on function public.inventory_adjustment_page_v1(uuid,text,integer,integer),public.inventory_adjust_stock_v1(uuid,uuid,numeric,numeric,numeric,numeric,text,text),public.inventory_transfer_page_v1(uuid,text,integer,integer),public.inventory_transfer_detail_v1(uuid,uuid),public.inventory_receive_transfer_v1(uuid,uuid),public.inventory_hub_queue_v1(uuid,text,integer,integer) from public,anon;
grant execute on function public.inventory_adjustment_page_v1(uuid,text,integer,integer),public.inventory_adjust_stock_v1(uuid,uuid,numeric,numeric,numeric,numeric,text,text),public.inventory_transfer_page_v1(uuid,text,integer,integer),public.inventory_transfer_detail_v1(uuid,uuid),public.inventory_receive_transfer_v1(uuid,uuid),public.inventory_hub_queue_v1(uuid,text,integer,integer) to authenticated;
