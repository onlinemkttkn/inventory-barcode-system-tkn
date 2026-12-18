-- Reuse cashier_profiles credentials without opening a storefront shift.
create table if not exists public.event_cashier_unlocks(
 user_id uuid primary key references public.profiles(id) on delete cascade,
 failures integer not null default 0 check(failures>=0),locked_until timestamptz,
 verified_event uuid references public.pos_events(id) on delete set null,verified_version text,verified_at timestamptz
);
alter table public.event_cashier_unlocks enable row level security;
revoke all on public.event_cashier_unlocks from public,anon,authenticated;

create or replace function public.event_cashier_profile_v1(p_event_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare e public.pos_events;r jsonb;
begin
 e:=public.event_access_v1(p_event_id);
 select jsonb_build_object('user_id',c.user_id,'employee_code',c.employee_code,'display_name',c.display_name,
  'is_active',c.is_active,'credential_version',encode(extensions.digest(c.pin_hash,'sha256'),'hex')) into r
 from public.cashier_profiles c where c.user_id=e.cashier_id;
 return coalesce(r,jsonb_build_object('user_id',e.cashier_id,'is_active',false));
end $$;
revoke all on function public.event_cashier_profile_v1(uuid) from public,anon;
grant execute on function public.event_cashier_profile_v1(uuid) to authenticated;

create or replace function public.event_cashier_unlock_v1(p_event_id uuid,p_employee_code text,p_pin text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare e public.pos_events;c public.cashier_profiles;a public.event_cashier_unlocks;valid boolean:=false;
begin
 e:=public.event_access_v1(p_event_id);perform public.event_require_use_v2();
 if e.cashier_id<>auth.uid() then raise exception 'EVENT_ASSIGNED_CASHIER_REQUIRED' using errcode='42501';end if;
 if e.status not in ('DRAFT','OPEN') then raise exception 'EVENT_NOT_OPEN';end if;
 perform pg_advisory_xact_lock(hashtextextended('event-pin:'||auth.uid()::text,0));
 insert into public.event_cashier_unlocks(user_id) values(auth.uid()) on conflict do nothing;
 select * into a from public.event_cashier_unlocks where user_id=auth.uid() for update;
 if a.locked_until>now() then return jsonb_build_object('ok',false,'error','CASHIER_PIN_LOCKED','retry_after',ceil(extract(epoch from a.locked_until-now())));end if;
 if a.locked_until is not null then a.failures:=0;end if;
 select * into c from public.cashier_profiles where user_id=auth.uid() and is_active;
 if found and c.employee_code=upper(btrim(p_employee_code)) and char_length(p_pin)>=4 and octet_length(p_pin)<=72 then
  valid:=c.pin_hash=extensions.crypt(p_pin,c.pin_hash);
 end if;
 if not coalesce(valid,false) then
  update public.event_cashier_unlocks set failures=a.failures+1,locked_until=case when a.failures+1>=5 then now()+interval '60 seconds' end,
   verified_event=null,verified_version=null,verified_at=null where user_id=auth.uid();
  return jsonb_build_object('ok',false,'error',case when a.failures+1>=5 then 'CASHIER_PIN_LOCKED' else 'INVALID_CASHIER_PIN' end,'retry_after',case when a.failures+1>=5 then 60 else 0 end);
 end if;
 update public.event_cashier_unlocks set failures=0,locked_until=null,verified_event=e.id,
  verified_version=encode(extensions.digest(c.pin_hash,'sha256'),'hex'),verified_at=now() where user_id=auth.uid();
 return jsonb_build_object('ok',true,'profile',public.event_cashier_profile_v1(e.id)||jsonb_build_object('verified_at',clock_timestamp()));
end $$;
revoke all on function public.event_cashier_unlock_v1(uuid,text,text) from public,anon;
grant execute on function public.event_cashier_unlock_v1(uuid,text,text) to authenticated;

-- Keep original signatures and posting semantics. Queued offline bills can still sync.
do $$ declare f record;body text;
begin
 select p.oid,p.prosrc into f from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='event_snapshot_v1';
 if position('''cashier_profile''' in f.prosrc)=0 then
  body:=replace(f.prosrc,'return jsonb_build_object(','return jsonb_build_object(''cashier_profile'',public.event_cashier_profile_v1(p_event_id),');
  if body=f.prosrc then raise exception 'EVENT_CASHIER_SNAPSHOT_PATCH_FAILED';end if;
  execute replace(pg_get_functiondef(f.oid),f.prosrc,body);
 end if;
 select p.oid,p.prosrc into f from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='event_prepare_v1';
 if position('EVENT_CASHIER_PIN_REQUIRED' in f.prosrc)=0 then
  body:=replace(f.prosrc,'e:=public.event_access_v1(p_event_id);',E'e:=public.event_access_v1(p_event_id);\n if not exists(select 1 from public.event_cashier_unlocks u join public.cashier_profiles c on c.user_id=u.user_id where u.user_id=auth.uid() and u.verified_event=p_event_id and c.is_active and u.verified_version=encode(extensions.digest(c.pin_hash,''sha256''),''hex'') and u.verified_at>now()-interval ''30 minutes'') then raise exception ''EVENT_CASHIER_PIN_REQUIRED'';end if;');
  if body=f.prosrc then raise exception 'EVENT_CASHIER_PREPARE_PATCH_FAILED';end if;
  execute replace(pg_get_functiondef(f.oid),f.prosrc,body);
 end if;
end $$;
notify pgrst,'reload schema';
