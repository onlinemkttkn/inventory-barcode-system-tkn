begin;
-- Deactivation must not remove the Event-only boundary from an existing JWT.
create or replace function public.is_event_only_user_v2(p_user_id uuid default auth.uid()) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles where id=p_user_id and role='event_cashier')
 or exists(select 1 from public.app_user_roles u join public.app_roles r on r.id=u.role_id where u.user_id=p_user_id and u.is_active and r.code='event_cashier')
$$;
insert into public.system_migrations(phase,description) values('EVENT_ACCOUNT_INACTIVE_GUARD_20261216','Keep restricted RPC access denied after account deactivation') on conflict do nothing;
notify pgrst,'reload schema';
commit;
