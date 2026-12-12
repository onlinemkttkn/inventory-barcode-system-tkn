-- Run as the project administrator AFTER creating and confirming this user
-- in Supabase Authentication. No password or automatic signup escalation.
begin;
do $$
declare owner_id uuid;
begin
 select id into owner_id from auth.users
 where lower(email)='onlinetkn.mkt@gmail.com' and email_confirmed_at is not null;
 if owner_id is null then raise exception 'Create and confirm onlinetkn.mkt@gmail.com in Authentication first'; end if;
 insert into public.profiles(id,email,full_name,role,is_active)
 values(owner_id,'onlinetkn.mkt@gmail.com','TKN Owner','owner',true)
 on conflict(id) do update set role='owner',is_active=true;
 delete from public.app_user_roles where user_id=owner_id;
 insert into public.app_user_roles(user_id,role_id,is_active)
 select owner_id,id,true from public.app_roles where code='owner';
end $$;
commit;
