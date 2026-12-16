begin;
create table public.pos_event_access_managers(
 event_id uuid not null references public.pos_events(id),user_id uuid not null references auth.users(id),
 is_active boolean not null default true,granted_by uuid not null references auth.users(id),granted_at timestamptz not null default now(),
 revoked_by uuid references auth.users(id),revoked_at timestamptz,primary key(event_id,user_id)
);
alter table public.pos_event_access_managers enable row level security;
create index pos_event_active_managers_user_idx on public.pos_event_access_managers(user_id,event_id) where is_active;
revoke all on public.pos_event_access_managers from public,anon,authenticated;

create function public.event_account_active_v3(p_user_id uuid default auth.uid()) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles p where p.id=p_user_id and p.is_active and p.archived_at is null and not p.deletion_pending
 and exists(select 1 from public.app_user_roles u join public.app_roles r on r.id=u.role_id where u.user_id=p.id and u.is_active and r.is_active))
$$;
create function public.event_has_delegation_v3(p_event_id uuid default null,p_user_id uuid default auth.uid()) returns boolean language sql stable security definer set search_path='' as $$
 select public.event_account_active_v3(p_user_id) and exists(select 1 from public.pos_event_access_managers g where g.user_id=p_user_id and g.is_active and (p_event_id is null or g.event_id=p_event_id))
$$;
create function public.event_access_capabilities_v3(p_event_id uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('can_assign',s.stock_manager or public.event_has_delegation_v3(e.id),
 'can_delegate',s.stock_manager and public.user_has_permission('user.manage'),
 'can_restrict_accounts',s.stock_manager and public.user_has_permission('user.manage'),
 'stock_manager',s.stock_manager)
 from public.pos_events e cross join lateral(select public.event_account_active_v3() and public.user_has_permission('inventory.transfer')
 and (public.is_admin() or exists(select 1 from public.profiles p where p.id=auth.uid() and (p.branch_id is null or p.branch_id=e.source_branch_id))) stock_manager) s where e.id=p_event_id
$$;

-- A delegated coordinator gains one Event navigation capability, not ERP rights.
alter function public.current_access_context() rename to event_access_context_base_v3;
revoke all on function public.event_access_context_base_v3() from public,anon,authenticated;
create function public.current_access_context() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;delegated boolean;
begin
 result:=public.event_access_context_base_v3();delegated:=public.event_has_delegation_v3();
 if result is null then return null; end if;
 if delegated then
  result:=result||jsonb_build_object('permissions',(result->'permissions')||jsonb_build_array('event.access.assign'));
  if not(result->'permissions' ? 'dashboard.view') and not(result->'permissions' ? 'pos.use') then result:=result||jsonb_build_object('landing_page','./event-pos.html?choose=1');end if;
 end if;
 return result||jsonb_build_object('event_assignment_manager',delegated);
end $$;
revoke all on function public.current_access_context() from public,anon;
grant execute on function public.current_access_context() to authenticated;

-- Event access stays scoped to the assigned event. Stock administration continues
-- to require the existing inventory permission and branch scope.
do $$ declare f record;body text;definition text;
begin
 for f in select p.oid,p.proname,p.prosrc from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('event_access_v1','event_catalog_v1','event_snapshot_v1') loop
  body:=f.prosrc;definition:=pg_get_functiondef(f.oid);
  if f.proname='event_access_v1' then
   body:=replace(body,'elsif not(e.cashier_id=auth.uid() and public.event_use_allowed_v2()) and not(', 'elsif not(e.cashier_id=auth.uid() and public.event_use_allowed_v2()) and not public.event_has_delegation_v3(e.id) and not(');
  elsif f.proname='event_catalog_v1' then
   body:=replace(body,'if not public.event_use_allowed_v2() and not public.user_has_permission(''inventory.transfer'') then','if not public.event_use_allowed_v2() and not public.user_has_permission(''inventory.transfer'') and not public.event_has_delegation_v3() then');
   body:=replace(body,'where (e.cashier_id=auth.uid() and public.event_use_allowed_v2()) or (','where public.event_has_delegation_v3(e.id) or (e.cashier_id=auth.uid() and public.event_use_allowed_v2()) or (');
  else body:=replace(body,'jsonb_build_object(''event_only'',','jsonb_build_object(''access'',public.event_access_capabilities_v3(e.id),''event_only'',');end if;
  if body=f.prosrc then raise exception 'EVENT_DELEGATION_INSTALL_FAILED: %',f.proname;end if;
  execute replace(definition,f.prosrc,body);
 end loop;
end $$;

create function public.event_access_catalog_v3(p_event_id uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare e public.pos_events;caps jsonb;
begin
 e:=public.event_access_v1(p_event_id);caps:=public.event_access_capabilities_v3(e.id);
 if not coalesce((caps->>'can_assign')::boolean,false) then raise exception 'EVENT_ASSIGNMENT_PERMISSION_DENIED' using errcode='42501';end if;
 return jsonb_build_object('capabilities',caps,'cashiers',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',coalesce(c.display_name,p.full_name,p.email),'code',c.employee_code,
 'event_only',public.is_event_only_user_v2(p.id),'protected',exists(select 1 from public.app_user_roles u join public.app_roles r on r.id=u.role_id where u.user_id=p.id and u.is_active and r.code in ('owner','admin'))) order by coalesce(c.employee_code,p.full_name,p.email))
 from public.profiles p left join public.cashier_profiles c on c.user_id=p.id where public.event_account_active_v3(p.id) and public.event_use_allowed_v2(p.id)
 and ((caps->>'stock_manager')::boolean or public.is_event_only_user_v2(p.id))),'[]'),
 'manager_candidates',case when (caps->>'can_delegate')::boolean then coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',coalesce(c.display_name,p.full_name,p.email),'code',c.employee_code,'event_only',public.is_event_only_user_v2(p.id)) order by p.email)
 from public.profiles p left join public.cashier_profiles c on c.user_id=p.id where public.event_account_active_v3(p.id) and p.id<>auth.uid() and not exists(select 1 from public.app_user_roles u join public.app_roles r on r.id=u.role_id where u.user_id=p.id and u.is_active and r.code in ('owner','admin'))),'[]') else '[]'::jsonb end,
 'managers',case when (caps->>'can_delegate')::boolean then coalesce((select jsonb_agg(jsonb_build_object('user_id',g.user_id,'name',coalesce(c.display_name,p.full_name,p.email),'code',c.employee_code,'granted_at',g.granted_at) order by g.granted_at)
 from public.pos_event_access_managers g join public.profiles p on p.id=g.user_id left join public.cashier_profiles c on c.user_id=p.id where g.event_id=e.id and g.is_active),'[]') else '[]'::jsonb end);
end $$;

create function public.event_restrict_account_v3(p_user_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare p public.profiles;
begin
 perform public.require_permission('user.manage');
 perform pg_advisory_xact_lock(hashtextextended('tkn-owner-role-assignment',0));
 select * into p from public.profiles where id=p_user_id for update;
 if not found or not public.event_account_active_v3(p_user_id) then raise exception 'EVENT_ACCOUNT_UNAVAILABLE';end if;
 if public.is_event_only_user_v2(p_user_id) then return;end if;
 if p_user_id=auth.uid() or exists(select 1 from public.app_user_roles u join public.app_roles r on r.id=u.role_id where u.user_id=p_user_id and u.is_active and r.code in ('owner','admin')) then raise exception 'EVENT_PROTECTED_ACCOUNT';end if;
 perform public.admin_set_user_role_safe(p_user_id,'event_cashier',p.branch_id,true);
end $$;

create function public.event_assign_seller_v3(p_event_id uuid,p_user_id uuid,p_event_only boolean default false) returns jsonb language plpgsql security definer set search_path='' as $$
declare e public.pos_events;caps jsonb;
begin
 if not public.event_account_active_v3() then raise exception 'EVENT_ASSIGNMENT_PERMISSION_DENIED' using errcode='42501';end if;
 select * into e from public.pos_events where id=p_event_id for update;caps:=public.event_access_capabilities_v3(e.id);
 if not found or not coalesce((caps->>'can_assign')::boolean,false) then raise exception 'EVENT_ASSIGNMENT_PERMISSION_DENIED' using errcode='42501';end if;
 if e.status<>'DRAFT' or exists(select 1 from public.pos_event_terminals where event_id=e.id) then raise exception 'EVENT_ASSIGNMENT_LOCKED';end if;
 perform pg_advisory_xact_lock(hashtextextended('tkn-owner-role-assignment',0));
 perform 1 from public.profiles where id=p_user_id for update;
 if not public.event_account_active_v3(p_user_id) then raise exception 'EVENT_ACCOUNT_UNAVAILABLE';end if;
 if p_event_only and not public.is_event_only_user_v2(p_user_id) then
  if not(caps->>'can_restrict_accounts')::boolean then raise exception 'EVENT_ACCOUNT_MODE_PERMISSION_DENIED' using errcode='42501';end if;
  perform public.event_restrict_account_v3(p_user_id);
 end if;
 if not(caps->>'stock_manager')::boolean and not public.is_event_only_user_v2(p_user_id) then raise exception 'EVENT_ASSIGN_EVENT_ACCOUNT_ONLY';end if;
 if not public.event_use_allowed_v2(p_user_id) then raise exception 'EVENT_CASHIER_REQUIRED';end if;
 update public.pos_events set cashier_id=p_user_id where id=e.id;
 insert into public.app_action_logs(action,entity_type,entity_id,details,created_by) values('EVENT_SELLER_ASSIGNED','EVENT',e.id::text,jsonb_build_object('user_id',p_user_id,'event_only',p_event_only),auth.uid());
 return public.event_snapshot_v1(e.id);
end $$;
create or replace function public.event_assign_cashier_v2(p_event_id uuid,p_user_id uuid) returns jsonb language sql security definer set search_path='' as $$
 select public.event_assign_seller_v3(p_event_id,p_user_id,false)
$$;

create function public.event_set_manager_v3(p_event_id uuid,p_user_id uuid,p_enabled boolean,p_event_only boolean default false) returns jsonb language plpgsql security definer set search_path='' as $$
declare e public.pos_events;caps jsonb;
begin
 if not public.event_account_active_v3() then raise exception 'EVENT_DELEGATION_PERMISSION_DENIED' using errcode='42501';end if;
 select * into e from public.pos_events where id=p_event_id for update;caps:=public.event_access_capabilities_v3(e.id);
 if not found or not coalesce((caps->>'can_delegate')::boolean,false) then raise exception 'EVENT_DELEGATION_PERMISSION_DENIED' using errcode='42501';end if;
 if p_enabled is null or p_user_id is null or (p_enabled and p_user_id=auth.uid()) then raise exception 'EVENT_INVALID_DELEGATE';end if;
 if p_enabled then
  perform pg_advisory_xact_lock(hashtextextended('tkn-owner-role-assignment',0));perform 1 from public.profiles where id=p_user_id for update;
  if not public.event_account_active_v3(p_user_id) or exists(select 1 from public.app_user_roles u join public.app_roles r on r.id=u.role_id where u.user_id=p_user_id and u.is_active and r.code in ('owner','admin')) then raise exception 'EVENT_PROTECTED_ACCOUNT';end if;
  if p_event_only then perform public.event_restrict_account_v3(p_user_id);end if;
  insert into public.pos_event_access_managers(event_id,user_id,granted_by) values(e.id,p_user_id,auth.uid()) on conflict(event_id,user_id) do update set is_active=true,granted_by=auth.uid(),granted_at=now(),revoked_by=null,revoked_at=null;
 else update public.pos_event_access_managers set is_active=false,revoked_by=auth.uid(),revoked_at=now() where event_id=e.id and user_id=p_user_id;end if;
 insert into public.app_action_logs(action,entity_type,entity_id,details,created_by) values(case when p_enabled then 'EVENT_ASSIGNER_GRANTED' else 'EVENT_ASSIGNER_REVOKED' end,'EVENT',e.id::text,jsonb_build_object('user_id',p_user_id,'event_only',p_event_only),auth.uid());
 return public.event_access_catalog_v3(e.id);
end $$;

revoke all on function public.event_account_active_v3(uuid),public.event_has_delegation_v3(uuid,uuid),public.event_access_capabilities_v3(uuid),public.event_restrict_account_v3(uuid) from public,anon,authenticated;
revoke all on function public.event_access_catalog_v3(uuid),public.event_assign_seller_v3(uuid,uuid,boolean),public.event_set_manager_v3(uuid,uuid,boolean,boolean) from public,anon;
grant execute on function public.event_access_catalog_v3(uuid),public.event_assign_seller_v3(uuid,uuid,boolean),public.event_set_manager_v3(uuid,uuid,boolean,boolean) to authenticated;
insert into public.system_migrations(phase,description) values('EVENT_ACCESS_DELEGATION_20261216','In-app event-scoped seller assignment and revocable assignment managers; no delegation of ERP or manager rights by delegates') on conflict do nothing;
notify pgrst,'reload schema';
commit;
