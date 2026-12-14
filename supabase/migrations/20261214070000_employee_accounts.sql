begin;

alter table public.profiles add column if not exists archived_at timestamptz;
alter table public.profiles add column if not exists deletion_pending boolean not null default false;

create or replace function public.prevent_deleted_account_activation() returns trigger
language plpgsql set search_path='' as $$
begin
 if (old.archived_at is not null or old.deletion_pending) and new.is_active then
  raise exception 'ACCOUNT_DELETION_PENDING';
 end if;
 return new;
end $$;
create trigger profiles_prevent_deleted_activation before update on public.profiles
 for each row execute function public.prevent_deleted_account_activation();

create or replace function public.admin_employee_target_v1(p_user_id uuid,p_action text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare target public.profiles;actor_role text;target_role text;employee_code text;
begin
 perform public.require_permission('user.manage');
 if p_action not in ('update','reset_password','delete','sync_login') then raise exception 'INVALID_ACCOUNT_ACTION'; end if;
 perform pg_advisory_xact_lock(hashtextextended('tkn-owner-role-assignment',0));
 select * into target from public.profiles where id=p_user_id for update;
 if not found then raise exception 'USER_NOT_FOUND'; end if;
 actor_role:=public.current_access_context()->>'role';
 select r.code into target_role from public.app_user_roles ur join public.app_roles r on r.id=ur.role_id
  where ur.user_id=p_user_id order by r.sort_order,r.code limit 1;
 target_role:=coalesce(target_role,target.role);
 if actor_role<>'owner' and target_role in ('owner','admin') then raise exception 'OWNER_REQUIRED'; end if;
 if p_action='delete' then
  if p_user_id=auth.uid() then raise exception 'CANNOT_DELETE_SELF'; end if;
  if target_role='owner' then raise exception 'CANNOT_DELETE_OWNER'; end if;
  if exists(select 1 from public.cashier_shifts where cashier_user_id=p_user_id and status='OPEN') then raise exception 'CLOSE_CASHIER_SHIFT_FIRST'; end if;
 elsif target.archived_at is not null or target.deletion_pending then raise exception 'ACCOUNT_DELETION_PENDING';
 end if;
 select cp.employee_code into employee_code from public.cashier_profiles cp where cp.user_id=p_user_id;
 return jsonb_build_object('user_id',target.id,'email',target.email,'role',target_role,
  'employee_code',employee_code,'archived',target.archived_at is not null,'deletion_pending',target.deletion_pending);
end $$;

create or replace function public.admin_save_employee_v1(
 p_user_id uuid,p_employee_code text,p_display_name text,p_role_code text,p_branch_id uuid,
 p_pin text,p_max_discount_percent numeric,p_can_open_drawer boolean,p_is_active boolean,p_email text
) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform public.admin_employee_target_v1(p_user_id,'update');
 if upper(btrim(coalesce(p_employee_code,''))) !~ '^[A-Z0-9._-]{2,32}$' then raise exception 'INVALID_EMPLOYEE_CODE'; end if;
 if nullif(btrim(p_display_name),'') is null or length(p_display_name)>120 then raise exception 'INVALID_DISPLAY_NAME'; end if;
 if p_pin is not null and p_pin !~ '^[0-9]{4,12}$' then raise exception 'INVALID_CASHIER_PIN'; end if;
 if p_max_discount_percent is null or p_max_discount_percent<0 or p_max_discount_percent>100 then raise exception 'INVALID_MAX_DISCOUNT'; end if;
 if p_is_active is null or p_can_open_drawer is null then raise exception 'INVALID_ACCOUNT_STATE'; end if;
 perform public.admin_set_user_role_safe(p_user_id,p_role_code,p_branch_id,p_is_active);
 perform public.admin_set_cashier_profile(p_user_id,upper(btrim(p_employee_code)),btrim(p_display_name),p_pin,p_branch_id,p_max_discount_percent,p_can_open_drawer,p_is_active);
 update public.profiles set full_name=btrim(p_display_name),email=coalesce(nullif(p_email,''),email) where id=p_user_id;
 return jsonb_build_object('success',true,'user_id',p_user_id,'employee_code',upper(btrim(p_employee_code)));
end $$;

create or replace function public.admin_prepare_employee_delete_v1(p_user_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare target jsonb;
begin
 target:=public.admin_employee_target_v1(p_user_id,'delete');
 if (target->>'archived')::boolean then return target; end if;
 update public.profiles set is_active=false,deletion_pending=true where id=p_user_id;
 update public.app_user_roles set is_active=false where user_id=p_user_id;
 update public.cashier_profiles set is_active=false where user_id=p_user_id;
 return target||jsonb_build_object('deletion_pending',true);
end $$;

create or replace function public.admin_finish_employee_action_v1(p_user_id uuid,p_action text,p_email text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare target jsonb;event text;
begin
 if p_action='deleted' then
  target:=public.admin_employee_target_v1(p_user_id,'delete');
  if (target->>'archived')::boolean then return jsonb_build_object('success',true,'already_deleted',true); end if;
  if not (target->>'deletion_pending')::boolean then raise exception 'DELETE_NOT_PREPARED'; end if;
  update public.profiles set archived_at=now(),deletion_pending=false,is_active=false where id=p_user_id;
  event:='EMPLOYEE_ACCOUNT_DELETED';
 elsif p_action='password_changed' then
  target:=public.admin_employee_target_v1(p_user_id,'reset_password');event:='EMPLOYEE_PASSWORD_CHANGED';
 elsif p_action='login_synced' then
  target:=public.admin_employee_target_v1(p_user_id,'sync_login');
  if lower(coalesce(p_email,''))<>lower(target->>'employee_code')||'@staff.tkn.local' then raise exception 'LOGIN_CODE_MISMATCH'; end if;
  update public.profiles set email=lower(p_email) where id=p_user_id;event:='EMPLOYEE_LOGIN_UPDATED';
 else raise exception 'INVALID_ACCOUNT_ACTION'; end if;
 insert into public.app_action_logs(action,entity_type,entity_id,details,created_by)
 values(event,'USER',p_user_id::text,jsonb_build_object('employee_code',target->>'employee_code'),auth.uid());
 return jsonb_build_object('success',true,'user_id',p_user_id);
end $$;

create or replace function public.admin_list_users() returns setof jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform public.require_permission('user.manage');
 return query select jsonb_build_object('user_id',pr.id,'email',pr.email,'full_name',pr.full_name,'role_code',coalesce(r.code,pr.role,'staff'),
  'role_name_th',r.name_th,'branch_id',pr.branch_id,'is_active',pr.is_active,'last_sign_in_at',u.last_sign_in_at,
  'employee_code',cp.employee_code,'cashier_display_name',cp.display_name,'cashier_branch_id',cp.branch_id,
  'max_discount_percent',cp.max_discount_percent,'can_open_drawer',cp.can_open_drawer,'cashier_is_active',coalesce(cp.is_active,false),'deletion_pending',pr.deletion_pending)
 from public.profiles pr join auth.users u on u.id=pr.id left join public.cashier_profiles cp on cp.user_id=pr.id
 left join lateral(select ar.* from public.app_user_roles ur join public.app_roles ar on ar.id=ur.role_id
  where ur.user_id=pr.id order by ur.is_active desc,ar.sort_order,ar.code limit 1) r on true
 where pr.archived_at is null order by pr.email;
end $$;

-- Cashiers can check stock from the mobile navigation without product/user administration.
insert into public.app_role_permissions(role_id,permission_id)
 select r.id,p.id from public.app_roles r join public.app_permissions p on p.code='inventory.view'
 where r.code='cashier' on conflict do nothing;

revoke all on function public.prevent_deleted_account_activation() from public,anon,authenticated;
revoke all on function public.admin_employee_target_v1(uuid,text),public.admin_save_employee_v1(uuid,text,text,text,uuid,text,numeric,boolean,boolean,text),
 public.admin_prepare_employee_delete_v1(uuid),public.admin_finish_employee_action_v1(uuid,text,text),public.admin_list_users() from public,anon;
grant execute on function public.admin_employee_target_v1(uuid,text),public.admin_save_employee_v1(uuid,text,text,text,uuid,text,numeric,boolean,boolean,text),
 public.admin_prepare_employee_delete_v1(uuid),public.admin_finish_employee_action_v1(uuid,text,text),public.admin_list_users() to authenticated;

insert into public.system_migrations(phase,description) values('EMPLOYEE_ACCOUNTS_20261214','Atomic employee setup, protected account removal and password action audit') on conflict do nothing;
notify pgrst,'reload schema';
commit;
