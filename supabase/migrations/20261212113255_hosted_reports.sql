-- Current reports page uses a named candidate list rather than literal rpc() calls.
-- Keep the installed baseline immutable and add the missing reporting API here.
begin;
create function public.get_reports_range_v5_16_1(
 p_start_date date,p_end_date date,p_branch_id uuid default null,p_limit integer default 500
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_start timestamptz;v_end timestamptz;v_result jsonb;
begin
 perform public.require_permission('report.view');
 if p_start_date is null or p_end_date is null or p_end_date<p_start_date or p_end_date-p_start_date>366 then
  raise exception 'INVALID_DATE_RANGE';
 end if;
 v_start:=p_start_date::timestamp at time zone 'Asia/Bangkok';
 v_end:=(p_end_date+1)::timestamp at time zone 'Asia/Bangkok';
 with filtered_sales as (
  select s.* from public.sales s where s.created_at>=v_start and s.created_at<v_end
   and (p_branch_id is null or s.branch_id=p_branch_id)
 ), active_sales as (select * from filtered_sales where status::text<>'VOIDED'),
 selected_sales as (select * from filtered_sales order by created_at desc limit greatest(1,least(coalesce(p_limit,500),1000))),
 summary as (
  select count(*) bill_count,coalesce(sum(net_total),0) gross_revenue,coalesce(avg(net_total),0) average_bill,
   coalesce(sum(net_total) filter(where payment_method::text='CASH'),0) cash_revenue,
   coalesce(sum(net_total) filter(where payment_method::text='QR'),0) qr_revenue,
   coalesce(sum(net_total) filter(where payment_method::text='TRANSFER'),0) transfer_revenue,
   coalesce(sum(net_total) filter(where payment_method::text='CARD'),0) card_revenue,
   coalesce(sum(net_total) filter(where payment_method::text='VOUCHER'),0) voucher_revenue,
   coalesce(sum(net_total) filter(where payment_method::text in('QR','TRANSFER')),0) qr_transfer_revenue,
   coalesce(sum(net_total) filter(where payment_method::text not in('CASH','QR','TRANSFER','CARD','VOUCHER')),0) other_revenue
  from active_sales
 ), void_summary as (
  select count(*) void_count,coalesce(sum(net_total),0) void_amount from filtered_sales where status::text='VOIDED'
 ), return_summary as (
  select count(*) return_count,coalesce(sum(refund_amount),0) return_amount from public.sales_returns
  where created_at>=v_start and created_at<v_end and status::text<>'VOIDED' and (p_branch_id is null or branch_id=p_branch_id)
 ), items as (
  select si.id,si.sale_id,si.product_id,rb.product_code,rb.barcode,rb.product_name,
   rb.sold_quantity,rb.returned_quantity,rb.returnable_quantity,si.unit_price,
   si.line_total line_amount,si.discount_amount discount_total,si.discount_amount item_discount_amount,
   si.discount_amount/nullif(si.quantity,0) discount_per_unit,
   case when si.discount_amount>0 then si.quantity else 0 end discount_quantity,
   si.line_total/nullif(si.quantity,0) effective_unit_price
  from public.sale_items si join selected_sales s on s.id=si.sale_id
  join public.sale_item_return_balance rb on rb.sale_item_id=si.id
 ), trend as (
  select (created_at at time zone 'Asia/Bangkok')::date sale_date,count(*) bill_count,sum(net_total) gross_revenue
  from active_sales group by 1 order by 1
 )
 select jsonb_build_object(
  'period',jsonb_build_object('type','RANGE','start',v_start,'end',v_end),
  'summary',(select to_jsonb(summary) from summary),
  'voids',(select to_jsonb(void_summary) from void_summary),
  'returns',(select to_jsonb(return_summary) from return_summary),
  'bills',coalesce((select jsonb_agg(to_jsonb(s) order by s.created_at desc) from selected_sales s),'[]'),
  'items',coalesce((select jsonb_agg(to_jsonb(i) order by i.sale_id,i.product_name) from items i),'[]'),
  'trend',coalesce((select jsonb_agg(to_jsonb(t) order by t.sale_date) from trend t),'[]')
 ) into v_result;
 return v_result;
end $$;
create function public.get_reports_range_v5_15_1(
 p_start_date date,p_end_date date,p_branch_id uuid default null,p_limit integer default 500
) returns jsonb language sql stable security definer set search_path='' as $$
 select public.get_reports_range_v5_16_1(p_start_date,p_end_date,p_branch_id,p_limit)
$$;
revoke all on function public.get_reports_range_v5_16_1(date,date,uuid,integer) from public,anon;
revoke all on function public.get_reports_range_v5_15_1(date,date,uuid,integer) from public,anon;
grant execute on function public.get_reports_range_v5_16_1(date,date,uuid,integer) to authenticated;
grant execute on function public.get_reports_range_v5_15_1(date,date,uuid,integer) to authenticated;
notify pgrst,'reload schema';
commit;
