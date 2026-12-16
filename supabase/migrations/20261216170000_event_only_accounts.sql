begin;

insert into public.app_roles(code,name_th,is_system,is_active,sort_order,landing_page)
values('event_cashier','พนักงาน Event เท่านั้น',true,true,45,'./event-pos.html?choose=1')
on conflict(code) do update set name_th=excluded.name_th,landing_page=excluded.landing_page;
insert into public.app_permissions(code,module,name_th) values('event.pos.use','Event POS','ขายเฉพาะงาน Event ที่ได้รับมอบหมาย') on conflict(code) do nothing;
insert into public.app_role_permissions(role_id,permission_id)
select r.id,p.id from public.app_roles r cross join public.app_permissions p where r.code='event_cashier' and p.code='event.pos.use' on conflict do nothing;

create function public.is_event_only_user_v2(p_user_id uuid default auth.uid()) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.app_user_roles u join public.app_roles r on r.id=u.role_id where u.user_id=p_user_id and u.is_active and r.code='event_cashier')
$$;
create function public.event_internal_scope_v2() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.pos_events e join public.pos_event_terminals t on t.event_id=e.id
 where e.id::text=current_setting('tkn.event_write',true) and e.cashier_id=auth.uid() and t.user_id=auth.uid() and e.status='OPEN' and t.finished_at is null)
$$;
create or replace function public.is_active_user() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active and p.archived_at is null and not p.deletion_pending)
 and (not public.is_event_only_user_v2() or public.event_internal_scope_v2())
$$;
create or replace function public.is_admin() returns boolean language sql stable security definer set search_path='' as $$
 select not public.is_event_only_user_v2() and exists(select 1 from public.profiles p join public.app_user_roles u on u.user_id=p.id join public.app_roles r on r.id=u.role_id
 where p.id=auth.uid() and p.is_active and u.is_active and r.is_active and r.code in ('owner','admin'))
$$;
create or replace function public.current_profile_role() returns text language sql stable security definer set search_path='' as $$
 select case when public.is_event_only_user_v2() then 'event_cashier' else coalesce((select r.code from public.profiles p join public.app_user_roles u on u.user_id=p.id join public.app_roles r on r.id=u.role_id
 where p.id=auth.uid() and p.is_active and u.is_active and r.is_active order by r.sort_order,r.code limit 1),'staff') end
$$;
create or replace function public.user_has_permission(requested_permission text,requested_user uuid default auth.uid()) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles p where p.id=requested_user and p.is_active and p.archived_at is null and not p.deletion_pending)
 and ((public.is_event_only_user_v2(requested_user) and requested_user=auth.uid() and requested_permission='pos.sell' and public.event_internal_scope_v2())
 or ((not public.is_event_only_user_v2(requested_user) or requested_permission='event.pos.use') and exists(
 select 1 from public.app_user_roles u join public.app_roles r on r.id=u.role_id join public.app_role_permissions rp on rp.role_id=r.id join public.app_permissions p on p.id=rp.permission_id
 where u.user_id=requested_user and u.is_active and r.is_active and p.code=requested_permission)))
$$;
create or replace function public.current_access_context() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('user_id',p.id,'email',p.email,'full_name',p.full_name,
 'role',case when public.is_event_only_user_v2() then 'event_cashier' else r.code end,
 'role_name_th',case when public.is_event_only_user_v2() then 'พนักงาน Event เท่านั้น' else r.name_th end,
 'event_only',public.is_event_only_user_v2(),'branch_id',p.branch_id,'is_active',p.is_active and coalesce(r.is_active,false),
 'landing_page',case when public.is_event_only_user_v2() then './event-pos.html?choose=1' else coalesce(r.landing_page,'./dashboard.html') end,
 'permissions',coalesce((select jsonb_agg(distinct ap.code order by ap.code) from public.app_permissions ap where public.user_has_permission(ap.code,p.id)),'[]'))
 from public.profiles p left join lateral(select ar.* from public.app_user_roles u join public.app_roles ar on ar.id=u.role_id
 where u.user_id=p.id and u.is_active and ar.is_active order by ar.sort_order,ar.code limit 1) r on true where p.id=auth.uid()
$$;

create function public.event_use_allowed_v2(p_user_id uuid default auth.uid()) returns boolean language sql stable security definer set search_path='' as $$
 select public.user_has_permission('pos.sell',p_user_id) or public.user_has_permission('event.pos.use',p_user_id)
$$;
create function public.event_require_use_v2() returns void language plpgsql stable security definer set search_path='' as $$
begin
 if not public.event_use_allowed_v2() then raise exception 'EVENT_ACCESS_DENIED' using errcode='42501'; end if;
end $$;
create or replace function public.event_access_v1(p_event_id uuid,p_manage boolean default false) returns public.pos_events
language plpgsql security definer set search_path='' as $$
declare e public.pos_events;
begin
 select * into e from public.pos_events where id=p_event_id;
 if not found or not exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active and p.archived_at is null and not p.deletion_pending) then raise exception 'EVENT_ACCESS_DENIED' using errcode='42501'; end if;
 if p_manage then
  perform public.require_permission('inventory.transfer');
  if not public.is_admin() and exists(select 1 from public.profiles where id=auth.uid() and branch_id is not null and branch_id<>e.source_branch_id) then raise exception 'EVENT_ACCESS_DENIED' using errcode='42501'; end if;
 elsif not(e.cashier_id=auth.uid() and public.event_use_allowed_v2()) and not(
  public.user_has_permission('inventory.transfer') and (public.is_admin() or exists(select 1 from public.profiles where id=auth.uid() and (branch_id is null or branch_id=e.source_branch_id)))) then
  raise exception 'EVENT_ACCESS_DENIED' using errcode='42501';
 end if;
 return e;
end $$;
create or replace function public.event_catalog_v1() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not public.event_use_allowed_v2() and not public.user_has_permission('inventory.transfer') then raise exception 'EVENT_ACCESS_DENIED' using errcode='42501'; end if;
 return jsonb_build_object('event_only',public.is_event_only_user_v2(),
 'events',coalesce((select jsonb_agg(to_jsonb(e)||jsonb_build_object('sales_total',coalesce(s.total,0),'bill_count',coalesce(s.bills,0)) order by e.created_at desc)
 from public.pos_events e left join lateral(select sum(s.net_total) total,count(*) bills from public.pos_event_bills b join public.sales s on s.id=b.sale_id where b.event_id=e.id) s on true
 where (e.cashier_id=auth.uid() and public.event_use_allowed_v2()) or (public.user_has_permission('inventory.transfer') and (public.is_admin() or exists(select 1 from public.profiles where id=auth.uid() and (branch_id is null or branch_id=e.source_branch_id))))),'[]'),
 'branches',case when public.is_event_only_user_v2() then '[]'::jsonb else coalesce((select jsonb_agg(to_jsonb(b) order by b.sort_order,b.name) from public.branches b where b.is_active and not exists(select 1 from public.pos_events e where e.branch_id=b.id) and (public.is_admin() or exists(select 1 from public.profiles where id=auth.uid() and (branch_id is null or branch_id=b.id)))),'[]') end,
 'cashiers',case when public.user_has_permission('inventory.transfer') then coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',coalesce(p.full_name,p.email),'event_only',public.is_event_only_user_v2(p.id)) order by p.email) from public.profiles p where p.is_active and public.event_use_allowed_v2(p.id)),'[]') else '[]'::jsonb end,
 'can_manage',public.user_has_permission('inventory.transfer'));
end $$;

-- Keep the tested v1 posting transaction; permit the narrowly scoped event role.
do $$ declare f record;body text;definition text;
begin
 for f in select p.oid,p.proname,p.prosrc from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('event_create_v1','event_prepare_v1','event_sync_bill_v1','event_snapshot_v1','admin_set_user_role_safe','admin_set_role_permissions') loop
  definition:=pg_get_functiondef(f.oid);body:=f.prosrc;
  if f.proname='event_create_v1' then body:=replace(body,'public.user_has_permission(''pos.sell'',p_cashier_id)','public.event_use_allowed_v2(p_cashier_id)');
  elsif f.proname='event_snapshot_v1' then body:=replace(body,'jsonb_build_object(''event'',to_jsonb(e)','jsonb_build_object(''event_only'',public.is_event_only_user_v2(),''event'',to_jsonb(e)');
  elsif f.proname='admin_set_user_role_safe' then body:=regexp_replace(body,'\mbegin\M',E'begin\n if p_role_code=''event_cashier'' and exists(select 1 from public.cashier_shifts where cashier_user_id=p_user_id and status=''OPEN'') then raise exception ''CLOSE_CASHIER_SHIFT_FIRST''; end if;','i');
  elsif f.proname='admin_set_role_permissions' then body:=regexp_replace(body,'\mbegin\M',E'begin\n if p_role_code=''event_cashier'' then raise exception ''EVENT_ROLE_PERMISSIONS_FIXED''; end if;','i');
  else body:=replace(body,'perform public.require_permission(''pos.sell'');','perform public.event_require_use_v2();'); end if;
  execute replace(definition,f.prosrc,body);
 end loop;
end $$;

create function public.event_assign_cashier_v2(p_event_id uuid,p_user_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare e public.pos_events;
begin
 e:=public.event_access_v1(p_event_id,true);
 select * into e from public.pos_events where id=e.id for update;
 if e.status<>'DRAFT' or exists(select 1 from public.pos_event_terminals where event_id=e.id) then raise exception 'EVENT_ASSIGNMENT_LOCKED'; end if;
 if not public.event_use_allowed_v2(p_user_id) then raise exception 'EVENT_CASHIER_REQUIRED'; end if;
 update public.pos_events set cashier_id=p_user_id where id=e.id;
 perform public.write_audit_log('ASSIGN_CASHIER','EVENT',e.id::text,e.code,jsonb_build_object('cashier_id',p_user_id),e.source_branch_id,null);
 return public.event_snapshot_v1(e.id);
end $$;

-- Defend older RPCs as well as modern permission-checked endpoints. Pure immutable
-- helpers and public branding carry no store data. Only a validated event posting
-- transaction may call the shared sale/audit functions for an Event-only account.
create function public.event_general_access_guard_v2() returns void language plpgsql stable security definer set search_path='' as $$
begin
 if public.is_event_only_user_v2() and not public.event_internal_scope_v2() then raise exception 'EVENT_ACCOUNT_ONLY' using errcode='42501'; end if;
end $$;
revoke all on function public.is_event_only_user_v2(uuid),public.event_internal_scope_v2(),public.event_use_allowed_v2(uuid),public.event_require_use_v2() from public,anon,authenticated;
revoke all on function public.event_general_access_guard_v2(),public.event_assign_cashier_v2(uuid,uuid) from public,anon;
grant execute on function public.event_general_access_guard_v2(),public.event_assign_cashier_v2(uuid,uuid) to authenticated;
do $$ declare f record;body text;definition text;
begin
 for f in select p.oid,p.proname,p.prosrc,l.lanname from pg_proc p join pg_namespace n on n.oid=p.pronamespace join pg_language l on l.oid=p.prolang
 where n.nspname='public' and p.prokind='f' and p.prorettype not in ('trigger'::regtype,'event_trigger'::regtype) and p.provolatile<>'i' and l.lanname in ('sql','plpgsql') and has_function_privilege('authenticated',p.oid,'EXECUTE')
 and p.proname not in ('event_catalog_v1','event_snapshot_v1','event_prepare_v1','event_sync_bill_v1','event_finish_v1','current_access_context','user_has_permission','is_active_user','is_admin','current_profile_role','event_general_access_guard_v2','tkn_public_app_settings') loop
  definition:=pg_get_functiondef(f.oid);
  if f.lanname='plpgsql' then body:=regexp_replace(f.prosrc,'\mbegin\M',E'begin\n perform public.event_general_access_guard_v2();','i');
  else body:=E'select public.event_general_access_guard_v2();\n'||f.prosrc; end if;
  if body=f.prosrc then raise exception 'EVENT_RPC_GUARD_INSTALL_FAILED: %',f.proname; end if;
  execute replace(definition,f.prosrc,body);
 end loop;
end $$;
insert into public.system_migrations(phase,description) values('EVENT_ONLY_ACCOUNTS_20261216','Event-only role, assigned event access, retail and legacy RPC isolation, and explicit event selection') on conflict do nothing;
notify pgrst,'reload schema';
commit;
