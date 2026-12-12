begin;
create or replace function public.is_admin() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles pr join public.app_user_roles ur on ur.user_id=pr.id join public.app_roles r on r.id=ur.role_id
 where pr.id=auth.uid() and pr.is_active and ur.is_active and r.is_active and r.code in ('owner','admin'));
$$;
create or replace function public.current_profile_role() returns text language sql stable security definer set search_path='' as $$
 select coalesce((select r.code from public.profiles pr join public.app_user_roles ur on ur.user_id=pr.id join public.app_roles r on r.id=ur.role_id
 where pr.id=auth.uid() and pr.is_active and ur.is_active and r.is_active order by r.sort_order,r.code limit 1),'staff');
$$;
create or replace function public.user_has_permission(requested_permission text,requested_user uuid default auth.uid())
 returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles pr join public.app_user_roles ur on ur.user_id=pr.id
 join public.app_roles r on r.id=ur.role_id join public.app_role_permissions rp on rp.role_id=r.id
 join public.app_permissions p on p.id=rp.permission_id
 where pr.id=requested_user and pr.is_active and ur.is_active and r.is_active and p.code=requested_permission);
$$;
create or replace function public.current_access_context() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('user_id',pr.id,'email',pr.email,'full_name',pr.full_name,'role',r.code,'role_name_th',r.name_th,
 'branch_id',pr.branch_id,'is_active',pr.is_active and coalesce(r.is_active,false),'landing_page',coalesce(r.landing_page,'./dashboard.html'),
 'permissions',coalesce((select jsonb_agg(distinct p.code order by p.code) from public.app_user_roles ur
  join public.app_roles ar on ar.id=ur.role_id join public.app_role_permissions rp on rp.role_id=ar.id
  join public.app_permissions p on p.id=rp.permission_id where ur.user_id=pr.id and ur.is_active and ar.is_active and pr.is_active),'[]'))
 from public.profiles pr left join lateral(select ar.* from public.app_user_roles ur join public.app_roles ar on ar.id=ur.role_id
  where ur.user_id=pr.id and ur.is_active and ar.is_active order by ar.sort_order,ar.code limit 1) r on true where pr.id=auth.uid();
$$;

-- Add a server-side permission check to the historical RPC implementations.
-- SQL functions filter their result; PL/pgSQL functions reject before any writes.
do $$
declare entry record;f record;body text;secured text;definition text;
begin
 for entry in select * from jsonb_each_text('{
  "admin_list_users":"user.manage","admin_set_user_role":"user.manage","admin_set_user_role_safe":"user.manage",
  "admin_set_cashier_profile":"user.manage","admin_access_control_catalog":"user.manage","admin_set_role_permissions":"permission.manage",
  "create_pos_sale":"pos.sell","create_pos_sale_safety_v3_5":"pos.sell","verify_cashier_pin":"pos.use",
  "open_cashier_shift":"pos.use","close_cashier_shift":"pos.use","cashier_setup_status":"pos.use",
  "authorize_cash_drawer_reopen_v3_4":"pos.use","void_pos_sale":"pos.void_bill","void_sale_phase_9_2":"pos.void_bill",
  "process_sale_return_phase_9_2":"pos.return_create","create_sales_return":"pos.return_create",
  "search_sales_bills_phase_9_2":"pos.search_bill","get_sale_items_phase_9_2":"pos.search_bill",
  "get_sale_receipt_phase_9_2":"pos.search_bill","log_receipt_reprint_phase_9_2":"pos.reprint_receipt",
  "search_sales_returns_phase_9_2":"pos.search_bill","get_sales_return_receipt_phase_9_2":"pos.search_bill",
  "get_sales_return_report_phase_9_2":"report.view","get_sales_control_dashboard_v2_1":"dashboard.view",
  "get_sales_control_dashboard_range_v3_4":"report.view","get_stock_alert_summary":"inventory.view",
  "create_branch_transfer":"inventory.transfer","receive_branch_transfer":"inventory.transfer",
  "create_stock_count_session":"inventory.count","save_stock_count_item":"inventory.count","complete_stock_count_session":"inventory.count",
  "create_member":"pos.sell","apply_member_to_sale":"pos.sell",
  "create_purchase_order":"purchasing.manage","submit_purchase_order":"purchasing.manage","approve_purchase_order":"purchasing.manage",
  "create_product_admin":"product.manage","update_product_admin":"product.manage","import_product_row":"product.manage",
  "generate_product_barcode":"product.manage","set_branch_product_stock":"inventory.adjust"
 }'::jsonb) loop
  for f in select p.oid,p.prosrc,l.lanname from pg_proc p join pg_namespace n on n.oid=p.pronamespace join pg_language l on l.oid=p.prolang
   where n.nspname='public' and p.proname=entry.key loop
   body:=f.prosrc;definition:=pg_get_functiondef(f.oid);
   if f.lanname='plpgsql' then
    secured:=regexp_replace(body,'(^|\n)([[:space:]]*)begin\M',E'\\1\\2begin\n perform public.require_permission('||quote_literal(entry.value)||');','i');
   elsif f.lanname='sql' then
    secured:='select * from ('||regexp_replace(btrim(body),';[[:space:]]*$','')||') tkn_guarded where public.user_has_permission('||quote_literal(entry.value)||',auth.uid())';
   else continue;
   end if;
   execute replace(definition,body,secured);
  end loop;
 end loop;
end $$;

-- Every application table has RLS, including tables in older patches.
do $$ declare t record;
begin
 for t in select tablename from pg_tables where schemaname='public' loop
  execute format('alter table public.%I enable row level security',t.tablename);
 end loop;
end $$;
create policy role_catalog_read on public.app_roles for select to authenticated using(public.is_active_user());
create policy permission_catalog_read on public.app_permissions for select to authenticated using(public.user_has_permission('user.manage'));
create policy role_permissions_read on public.app_role_permissions for select to authenticated using(public.user_has_permission('user.manage'));
create policy user_roles_read on public.app_user_roles for select to authenticated using(user_id=auth.uid() or public.user_has_permission('user.manage'));
grant select on public.app_roles,public.app_permissions,public.app_role_permissions,public.app_user_roles to authenticated;

do $$ declare t text;
begin
 foreach t in array array['stock_boxes','stock_box_items','marketplace_receiving_sessions','marketplace_receiving_items',
 'label_print_queue','sorting_lots','sorting_lot_items','marketplace_sorting_source_items','sorting_sku_category_rules'] loop
  -- Replace permissive policies from the historical sorting patch.
  declare p record;begin
   for p in select policyname from pg_policies where schemaname='public' and tablename=t loop
    execute format('drop policy %I on public.%I',p.policyname,t);
   end loop;
  end;
  execute format('create policy clean_read on public.%I for select to authenticated using(public.user_has_permission(''inventory.view''))',t);
  execute format('create policy clean_write on public.%I for all to authenticated using(public.user_has_permission(''inventory.receive'') or public.user_has_permission(''product.manage'')) with check(public.user_has_permission(''inventory.receive'') or public.user_has_permission(''product.manage''))',t);
  execute format('grant select,insert,update,delete on public.%I to authenticated',t);
 end loop;
end $$;
create policy container_audit_read on public.container_audit_log for select to authenticated using(public.user_has_permission('audit.view'));
create policy container_audit_insert on public.container_audit_log for insert to authenticated with check(user_id=auth.uid() and public.is_active_user());
grant select,insert on public.container_audit_log to authenticated;
grant select on public.product_inventory_list,public.inventory_movement_history_v3_6 to authenticated;
create policy inventory_changes_read on public.branch_inventory_changes for select to authenticated using(public.user_has_permission('inventory.view'));
grant select on public.branch_inventory_changes to authenticated;

-- Applied last so archived migrations cannot re-enable anonymous RPC access.
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke truncate,references,trigger on all tables in schema public from authenticated;
revoke insert,update,delete on public.profiles,public.products,public.branch_inventory,public.stock_documents,public.stock_movements,
 public.sales,public.sale_items,public.sales_returns,public.sales_return_items,public.app_roles,public.app_permissions,
 public.app_role_permissions,public.app_user_roles,public.operation_keys,public.branch_inventory_changes from authenticated;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke execute on functions from public,anon;
revoke execute on all functions in schema public from public,anon;
grant execute on all functions in schema public to authenticated;
-- Login branding is intentionally public and contains only whitelisted business fields.
grant execute on function public.tkn_public_app_settings() to anon;
revoke execute on function public.handle_new_user(),public.set_updated_at(),public.create_stock_document(text,jsonb,text,text),
 public.create_branch_stock_document(uuid,text,jsonb,text,text,text,uuid,text,text) from authenticated;
revoke execute on function public.receive_inventory(jsonb,text,text,text),public.issue_inventory(jsonb,text,text,text,text) from authenticated;
-- The trigger creates an inactive profile. Owner activation is an explicit,
-- privileged bootstrap step and never depends on user-editable signup metadata.
insert into public.system_migrations(phase,description) values('CLEAN_20261212','Clean installation, current APIs, and server-side access checks');
notify pgrst,'reload schema';
commit;
