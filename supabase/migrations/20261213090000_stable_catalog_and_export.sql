begin;

create or replace function public.catalog_products_page_v1(
  p_search text default '', p_category_id uuid default null,
  p_stock_state text default '', p_is_active boolean default null,
  p_sort text default 'updated', p_page integer default 1, p_page_size integer default 50
) returns jsonb language plpgsql stable security invoker set search_path='' as $$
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
    select * from public.product_management_list_v5250
  ), filtered as materialized (
    select p.* from base p
    where (nullif(btrim(coalesce(p_search,'')),'') is null
      or position(lower(btrim(p_search)) in lower(concat_ws(' ',p.name,p.product_code,p.barcode,p.source_barcode,p.base_sku)))>0)
      and (p_category_id is null or p.category_id=p_category_id)
      and (p_is_active is null or p.is_active=p_is_active)
      and (coalesce(p_stock_state,'')=''
        or (p_stock_state='out' and p.total_branch_quantity<=0)
        or (p_stock_state='low' and p.total_branch_quantity>0 and p.minimum_stock>0 and p.total_branch_quantity<=p.minimum_stock)
        or (p_stock_state='ready' and p.total_branch_quantity>0 and (p.minimum_stock<=0 or p.total_branch_quantity>p.minimum_stock)))
  ), paged as (
    select * from filtered
    order by
      case when p_sort='name' then name end asc nulls last,
      case when p_sort='stock' then total_branch_quantity end asc nulls last,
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
      'low',count(*) filter(where total_branch_quantity>0 and minimum_stock>0 and total_branch_quantity<=minimum_stock),
      'out',count(*) filter(where total_branch_quantity<=0)) from base)
  ) into v_result;
  return v_result;
end $$;

create or replace function public.export_products_page_v1(
  p_after_code text default null, p_limit integer default 500, p_snapshot_at timestamptz default null
) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  v_size integer:=least(500,greatest(1,coalesce(p_limit,500)));
  v_snapshot timestamptz:=coalesce(p_snapshot_at,statement_timestamp());
  v_result jsonb;
begin
  perform public.require_permission('report.export');
  if v_snapshot>statement_timestamp()+interval '1 minute' then raise exception 'INVALID_EXPORT_SNAPSHOT'; end if;
  with base as materialized (
    select * from public.product_management_list_v5250 where created_at<=v_snapshot
  ), paged as materialized (
    select * from base where p_after_code is null or product_code>p_after_code
    order by product_code limit v_size
  )
  select jsonb_build_object(
    'items',coalesce((select jsonb_agg(to_jsonb(p)||jsonb_build_object('product_name',p.name,'total_quantity',p.total_branch_quantity) order by p.product_code) from paged p),'[]'::jsonb),
    'total',(select count(*) from base), 'snapshot_at',v_snapshot,
    'next_cursor',(select product_code from paged order by product_code desc limit 1),
    'has_more',(select count(*) from base where p_after_code is null or product_code>p_after_code)>v_size
  ) into v_result;
  return v_result;
end $$;

revoke all on function public.catalog_products_page_v1(text,uuid,text,boolean,text,integer,integer) from public,anon;
revoke all on function public.export_products_page_v1(text,integer,timestamptz) from public,anon;
grant execute on function public.catalog_products_page_v1(text,uuid,text,boolean,text,integer,integer) to authenticated;
grant execute on function public.export_products_page_v1(text,integer,timestamptz) to authenticated;
commit;
