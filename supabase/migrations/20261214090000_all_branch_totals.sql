begin;

create view public.inventory_stock_positions_v1 with (security_invoker=true) as
with transit as (
 select td.destination_branch_id branch_id,ti.product_id,sum(greatest(ti.quantity_sent-ti.quantity_received,0)) quantity
 from public.transfer_documents td join public.transfer_items ti on ti.transfer_id=td.id
 where td.status::text='IN_TRANSIT' group by td.destination_branch_id,ti.product_id
), boxed as (
 select t.branch_id,i.product_id,sum(i.quantity) quantity
 from public.tkn_v5261_box_tracking t join public.stock_boxes b on b.id=t.box_id
 join public.stock_box_items i on i.box_id=b.id
 join lateral(select h.workflow_status from public.tkn_box_history h where h.box_id=b.id order by h.revision desc,h.created_at desc limit 1) h on true
 where t.location_state='WAREHOUSE' and t.active_transfer_id is null and b.status::text='CLOSED' and h.workflow_status='IN_STOCK'
 group by t.branch_id,i.product_id
), keys as (
 select branch_id,product_id from public.branch_inventory union select branch_id,product_id from transit
)
select k.branch_id,b.code branch_code,b.name branch_name,b.is_active branch_is_active,k.product_id,
 coalesce(bi.quantity,0) on_hand_quantity,coalesce(tr.quantity,0) in_transit_quantity,
 coalesce(bi.quantity,0)+coalesce(tr.quantity,0) total_quantity,
 least(coalesce(bi.quantity,0),coalesce(bx.quantity,0)) in_box_quantity,
 greatest(coalesce(bi.quantity,0)-coalesce(bx.quantity,0),0) outside_box_quantity
from keys k join public.branches b on b.id=k.branch_id
left join public.branch_inventory bi on bi.branch_id=k.branch_id and bi.product_id=k.product_id
left join transit tr on tr.branch_id=k.branch_id and tr.product_id=k.product_id
left join boxed bx on bx.branch_id=k.branch_id and bx.product_id=k.product_id
where public.user_has_permission('inventory.view') or public.user_has_permission('dashboard.view') or public.user_has_permission('product.manage') or public.user_has_permission('report.export');

create function public.get_inventory_scope_v1(
 p_branch_id uuid default null,p_category_id uuid default null,p_product_id uuid default null,
 p_search text default '',p_page integer default 1,p_page_size integer default 100,p_stock_state text default ''
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_result jsonb;v_boxes jsonb;v_size integer:=least(500,greatest(1,coalesce(p_page_size,100)));v_page integer:=greatest(1,coalesce(p_page,1));
begin
 if not (public.user_has_permission('inventory.view') or public.user_has_permission('dashboard.view') or public.user_has_permission('product.manage')) then raise exception 'PERMISSION_DENIED'; end if;
 if p_branch_id is not null and not exists(select 1 from public.branches where id=p_branch_id) then raise exception 'INVALID_BRANCH'; end if;
 if coalesce(p_stock_state,'') not in ('','out','low','ready') then raise exception 'INVALID_STOCK_FILTER'; end if;
 with positions as materialized (
  select * from public.inventory_stock_positions_v1 where (p_branch_id is null or branch_id=p_branch_id) and (p_product_id is null or product_id=p_product_id)
 ), stock as (
  select product_id,sum(on_hand_quantity) on_hand_quantity,sum(in_transit_quantity) in_transit_quantity,
   sum(total_quantity) total_quantity,sum(in_box_quantity) in_box_quantity,sum(outside_box_quantity) outside_box_quantity,count(*) branch_count
  from positions group by product_id
 ), filtered as materialized (
  select p.id,p.id product_id,p.product_code,p.barcode,p.name product_name,p.name,p.category_id,p.is_active,p.minimum_stock,p.cost_price,p.selling_price,p.updated_at,
   u.name unit_name,c.name category_name,coalesce(s.on_hand_quantity,0) on_hand_quantity,coalesce(s.in_transit_quantity,0) in_transit_quantity,
   coalesce(s.total_quantity,0) total_quantity,coalesce(s.in_box_quantity,0) in_box_quantity,coalesce(s.outside_box_quantity,0) outside_box_quantity,coalesce(s.branch_count,0) branch_count
  from public.products p left join stock s on s.product_id=p.id left join public.units u on u.id=p.unit_id left join public.categories c on c.id=p.category_id
  where (p_branch_id is null or s.product_id is not null) and (p_category_id is null or p.category_id=p_category_id) and (p_product_id is null or p.id=p_product_id)
   and (nullif(btrim(p_search),'') is null or position(lower(btrim(p_search)) in lower(concat_ws(' ',p.product_code,p.barcode,p.name)))>0)
 ), listed as materialized (
  select * from filtered where coalesce(p_stock_state,'')=''
   or (p_stock_state='out' and total_quantity<=0)
   or (p_stock_state='low' and total_quantity>0 and minimum_stock>0 and total_quantity<=minimum_stock)
   or (p_stock_state='ready' and total_quantity>0 and (minimum_stock<=0 or total_quantity>minimum_stock))
 ), paged as (
  select * from listed order by product_name,id limit v_size offset ((v_page::bigint-1)*v_size)
 )
 select jsonb_build_object(
  'scope',jsonb_build_object('branch_id',p_branch_id,'all_branches',p_branch_id is null,'label',coalesce((select name from public.branches where id=p_branch_id),'ทุกสาขา (รวมทุกที่)')),
  'summary',(select jsonb_build_object('total_products',count(*),'active_products',count(*) filter(where is_active),
   'total_categories',(select count(*) from public.categories where p_category_id is null or id=p_category_id),
   'out_of_stock_count',count(*) filter(where total_quantity<=0),'low_stock_count',count(*) filter(where total_quantity>0 and minimum_stock>0 and total_quantity<=minimum_stock),
   'total_stock_quantity',coalesce(sum(total_quantity),0),'on_hand_quantity',coalesce(sum(on_hand_quantity),0),'in_transit_quantity',coalesce(sum(in_transit_quantity),0),
   'in_box_quantity',coalesce(sum(in_box_quantity),0),'outside_box_quantity',coalesce(sum(outside_box_quantity),0),
   'stock_cost_value',coalesce(sum(total_quantity*cost_price),0),'stock_sale_value',coalesce(sum(total_quantity*selling_price),0)) from filtered),
  'items',coalesce((select jsonb_agg(to_jsonb(p) order by product_name,id) from paged p),'[]'),
  'total',(select count(*) from listed),'page',v_page,'page_size',v_size,
  'positions',case when p_product_id is null then '[]'::jsonb else coalesce((select jsonb_agg(to_jsonb(p) order by branch_name,branch_id) from positions p),'[]') end
 ) into v_result;
 if p_product_id is not null then
  with current_boxes as (
   select b.id box_id,b.box_code,b.location_text,t.branch_id,t.location_state,t.active_transfer_id,i.id item_id,i.quantity,b.closed_at
   from public.stock_boxes b join public.stock_box_items i on i.box_id=b.id join public.tkn_v5261_box_tracking t on t.box_id=b.id
   join lateral(select h.workflow_status from public.tkn_box_history h where h.box_id=b.id order by h.revision desc,h.created_at desc limit 1) h on true
   where i.product_id=p_product_id and i.quantity>0 and b.status::text='CLOSED' and h.workflow_status='IN_STOCK'
  ), warehouse as (
   select c.*,coalesce(pos.on_hand_quantity,0) on_hand,
    coalesce(sum(c.quantity) over(partition by c.branch_id order by c.closed_at desc nulls last,c.box_id,c.item_id rows between unbounded preceding and 1 preceding),0) allocated
   from current_boxes c left join public.inventory_stock_positions_v1 pos on pos.branch_id=c.branch_id and pos.product_id=p_product_id
   where c.location_state='WAREHOUSE' and c.active_transfer_id is null
  ), locations as (
   select w.box_id,w.box_code,w.location_text,w.branch_id,b.name branch_name,w.location_state,greatest(least(w.quantity,w.on_hand-w.allocated),0) quantity
   from warehouse w join public.branches b on b.id=w.branch_id
   union all
   select c.box_id,c.box_code,c.location_text,td.destination_branch_id,b.name,c.location_state,least(c.quantity,greatest(ti.quantity_sent-ti.quantity_received,0))
   from current_boxes c join public.transfer_documents td on td.id=c.active_transfer_id and td.status::text='IN_TRANSIT'
   join public.transfer_items ti on ti.transfer_id=td.id and ti.product_id=p_product_id join public.branches b on b.id=td.destination_branch_id
   where c.location_state='IN_TRANSIT'
  )
  select coalesce(jsonb_agg(to_jsonb(l) order by branch_name,box_code),'[]') into v_boxes from locations l
   where l.quantity>0 and (p_branch_id is null or l.branch_id=p_branch_id);
  v_result:=v_result||jsonb_build_object('boxes',v_boxes);
 end if;
 return v_result;
end $$;

-- Keep the existing financial/date calculations; replace stock totals and samples
-- with the same complete scope used by mobile lookup and the stock list.
alter function public.get_dashboard_range_v5_13(date,date,uuid,integer) rename to dashboard_range_base_v1;
create function public.get_dashboard_scope_v1(p_start_date date,p_end_date date,p_branch_id uuid default null,p_category_id uuid default null,p_limit integer default 10)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;inventory jsonb;recent jsonb;top_items jsonb;v_start timestamptz;v_end timestamptz;
begin
 perform public.require_permission('dashboard.view');
 result:=public.dashboard_range_base_v1(p_start_date,p_end_date,p_branch_id,p_limit);
 inventory:=public.get_inventory_scope_v1(p_branch_id,p_category_id,null,'',1,least(100,greatest(1,p_limit)));
 select coalesce(jsonb_agg(x||jsonb_build_object('branch_code',case when p_branch_id is null then 'ALL' else (select code from public.branches where id=p_branch_id) end,
  'branch_name',inventory->'scope'->>'label','quantity',(x->>'total_quantity')::numeric,
  'stock_status',case when (x->>'total_quantity')::numeric<=0 then 'OUT_OF_STOCK' when (x->>'minimum_stock')::numeric>0 and (x->>'total_quantity')::numeric<=(x->>'minimum_stock')::numeric then 'LOW_STOCK' else 'IN_STOCK' end)),'[]')
 into recent from jsonb_array_elements(inventory->'items') x;
 v_start:=p_start_date::timestamp at time zone 'Asia/Bangkok';v_end:=(p_end_date+1)::timestamp at time zone 'Asia/Bangkok';
 select coalesce(jsonb_agg(to_jsonb(t)),'[]') into top_items from (
  select p.id product_id,p.category_id,p.product_code,p.name product_name,sum(i.quantity) total_quantity,sum(i.line_total) total_sales
  from public.sale_items i join public.sales s on s.id=i.sale_id join public.products p on p.id=i.product_id
  where s.status::text<>'VOIDED' and s.created_at>=v_start and s.created_at<v_end and (p_branch_id is null or s.branch_id=p_branch_id) and (p_category_id is null or p.category_id=p_category_id)
  group by p.id order by sum(i.quantity) desc,p.id limit least(100,greatest(1,p_limit))
 ) t;
 return result||jsonb_build_object('summary',(result->'summary')||(inventory->'summary'),'scope',inventory->'scope','recent_inventory',recent,'top_products',top_items);
end $$;
create function public.get_dashboard_range_v5_13(p_start_date date,p_end_date date,p_branch_id uuid default null,p_limit integer default 10)
returns jsonb language sql stable security definer set search_path='' as $$
 select public.get_dashboard_scope_v1(p_start_date,p_end_date,p_branch_id,null,p_limit)
$$;

-- Catalog and exports retain the separate on-hand field and add total owned stock.
create or replace function public.catalog_products_page_v1(
  p_search text default '', p_category_id uuid default null,
  p_stock_state text default '', p_is_active boolean default null,
  p_sort text default 'updated', p_page integer default 1, p_page_size integer default 50
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v_page integer:=greatest(1,coalesce(p_page,1));
  v_size integer:=least(100,greatest(1,coalesce(p_page_size,50)));
  v_result jsonb;
begin
  perform public.require_permission('product.manage');
  if coalesce(p_stock_state,'') not in ('','ready','low','out') or coalesce(p_sort,'updated') not in ('updated','name','stock','price') then
    raise exception 'INVALID_CATALOG_FILTER';
  end if;
  with base as materialized (
    select p.*,p.total_branch_quantity+coalesce(s.in_transit_quantity,0) total_stock_quantity,coalesce(s.in_transit_quantity,0) in_transit_quantity from public.product_management_list_v5250 p left join (select product_id,sum(in_transit_quantity) in_transit_quantity from public.inventory_stock_positions_v1 group by product_id) s on s.product_id=p.id
  ), filtered as materialized (
    select p.* from base p
    where (nullif(btrim(coalesce(p_search,'')),'') is null
      or position(lower(btrim(p_search)) in lower(concat_ws(' ',p.name,p.product_code,p.barcode,p.source_barcode,p.base_sku)))>0)
      and (p_category_id is null or p.category_id=p_category_id)
      and (p_is_active is null or p.is_active=p_is_active)
      and (coalesce(p_stock_state,'')=''
        or (p_stock_state='out' and p.total_stock_quantity<=0)
        or (p_stock_state='low' and p.total_stock_quantity>0 and p.minimum_stock>0 and p.total_stock_quantity<=p.minimum_stock)
        or (p_stock_state='ready' and p.total_stock_quantity>0 and (p.minimum_stock<=0 or p.total_stock_quantity>p.minimum_stock)))
  ), paged as (
    select * from filtered
    order by
      case when p_sort='name' then name end asc nulls last,
      case when p_sort='stock' then total_stock_quantity end asc nulls last,
      case when p_sort='price' then selling_price end desc nulls last,
      case when coalesce(p_sort,'updated')='updated' then updated_at end desc nulls last,
      id asc
    limit v_size offset ((v_page::bigint-1)*v_size)
  )
  select jsonb_build_object(
    'items',coalesce((select jsonb_agg(to_jsonb(p)) from paged p),'[]'::jsonb),
    'total',(select count(*) from filtered),'page',v_page,'page_size',v_size,
    'summary',(select jsonb_build_object(
      'total',count(*),'active',count(*) filter(where is_active),
      'low',count(*) filter(where total_stock_quantity>0 and minimum_stock>0 and total_stock_quantity<=minimum_stock),
      'out',count(*) filter(where total_stock_quantity<=0)) from base)
  ) into v_result;
  return v_result;
end $$;

create or replace function public.export_products_page_v1(
  p_after_code text default null, p_limit integer default 500, p_snapshot_at timestamptz default null
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v_size integer:=least(500,greatest(1,coalesce(p_limit,500)));
  v_snapshot timestamptz:=coalesce(p_snapshot_at,statement_timestamp());
  v_result jsonb;
begin
  perform public.require_permission('report.export');
  if v_snapshot>statement_timestamp()+interval '1 minute' then raise exception 'INVALID_EXPORT_SNAPSHOT'; end if;
  with base as materialized (
    select p.*,p.total_branch_quantity+coalesce(s.in_transit_quantity,0) total_stock_quantity,coalesce(s.in_transit_quantity,0) in_transit_quantity from public.product_management_list_v5250 p left join (select product_id,sum(in_transit_quantity) in_transit_quantity from public.inventory_stock_positions_v1 group by product_id) s on s.product_id=p.id where p.created_at<=v_snapshot
  ), paged as materialized (
    select * from base where p_after_code is null or product_code>p_after_code
    order by product_code limit v_size
  )
  select jsonb_build_object(
    'items',coalesce((select jsonb_agg(to_jsonb(p)||jsonb_build_object('product_name',p.name,'total_quantity',p.total_stock_quantity) order by p.product_code) from paged p),'[]'::jsonb),
    'total',(select count(*) from base), 'snapshot_at',v_snapshot,
    'next_cursor',(select product_code from paged order by product_code desc limit 1),
    'has_more',(select count(*) from base where p_after_code is null or product_code>p_after_code)>v_size
  ) into v_result;
  return v_result;
end $$;


revoke all on public.inventory_stock_positions_v1 from public,anon,authenticated;
revoke all on function public.dashboard_range_base_v1(date,date,uuid,integer) from public,anon,authenticated;
revoke all on function public.get_inventory_scope_v1(uuid,uuid,uuid,text,integer,integer,text),public.get_dashboard_scope_v1(date,date,uuid,uuid,integer),public.get_dashboard_range_v5_13(date,date,uuid,integer) from public,anon;
grant execute on function public.get_inventory_scope_v1(uuid,uuid,uuid,text,integer,integer,text),public.get_dashboard_scope_v1(date,date,uuid,uuid,integer),public.get_dashboard_range_v5_13(date,date,uuid,integer) to authenticated;
insert into public.system_migrations(phase,description) values('ALL_BRANCH_TOTALS_20261214','Complete stock scopes across branches and transit without counting box allocations twice') on conflict do nothing;
notify pgrst,'reload schema';
commit;
