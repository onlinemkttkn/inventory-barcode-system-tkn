-- Read-only receiving lookup: original worksheet/box references and tracking aliases.
create or replace function public.tkn_v542_receiving_source(p_lookup text)
returns jsonb language plpgsql stable security definer set search_path=''
as $f$
declare v text:=upper(regexp_replace(btrim(coalesce(p_lookup,'')),'\s+','','g')); r jsonb;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if not public.tkn_v5261_has_permission('product.manage') then raise exception 'PERMISSION_DENIED: product.manage'; end if;
  if v='' then return '[]'::jsonb; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',i.id,'batch_id',b.id,'batch_code',b.batch_code,'branch_code',b.branch_code,'source',b.source,
    'tracking_number',i.tracking_number,'source_sku',i.source_sku,'barcode',i.barcode,
    'mapped_barcode',bm.barcode,'internal_sku',coalesce(i.internal_sku,bm.internal_sku,em.internal_sku),
    'product_id',coalesce(i.product_id,bm.product_id,em.product_id),'product_name',i.product_name,
    'source_product_name',i.raw_data->>'_tkn_source_product_name',
    'source_sheet',i.source_sheet,'line_no',i.line_no,'source_box',i.source_box,
    'file_review',coalesce(i.raw_data->'_tkn_file_review','[]'::jsonb),
    'expected_quantity',i.expected_quantity,'counted_quantity',i.counted_quantity,
    'stock_committed_quantity',i.stock_committed_quantity,'unit_cost',i.unit_cost,'selling_price',i.selling_price,
    'category_th',i.category_th,'subcategory_th',i.subcategory_th,'category_status',i.category_status,
    'validation_flags',i.validation_flags,'item_status',i.item_status
  ) order by b.created_at,i.line_no,i.created_at),'[]'::jsonb) into r
  from public.tkn_marketplace_import_batch_items i
  join public.tkn_marketplace_import_batches b on b.id=i.batch_id
  left join public.tkn_product_barcode_master bm on bm.is_active and i.barcode is not null and bm.barcode=i.barcode
  left join public.tkn_external_product_identifiers em on em.is_active and em.source=b.source and em.identifier_type='SKU' and em.external_id=i.source_sku
  where b.status<>'CANCELLED' and (
    upper(regexp_replace(coalesce(b.batch_code,''),'\s+','','g'))=v
    or upper(regexp_replace(coalesce(i.tracking_number,''),'\s+','','g'))=v
    or upper(regexp_replace(coalesce(i.order_number,''),'\s+','','g'))=v
    or upper(regexp_replace(coalesce(i.source_box,''),'\s+','','g'))=v
    or upper(regexp_replace(coalesce(i.source_sku,''),'\s+','','g'))=v
    or upper(regexp_replace(coalesce(i.barcode,''),'\s+','','g'))=v
    or upper(regexp_replace(coalesce(bm.barcode,''),'\s+','','g'))=v
    or coalesce(i.raw_data->'_tkn_tracking_aliases','[]'::jsonb) ? v
  );
  return r;
end $f$;
revoke all on function public.tkn_v542_receiving_source(text) from public,anon;
grant execute on function public.tkn_v542_receiving_source(text) to authenticated;
