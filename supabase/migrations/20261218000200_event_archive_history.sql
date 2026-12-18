begin;

alter table public.pos_events
 add column archived_at timestamptz,
 add column archived_by uuid references auth.users(id) on delete set null,
 add constraint pos_events_archive_closed_check check(archived_at is null or status='CLOSED');
create index pos_events_archive_idx on public.pos_events(archived_at,closed_at) where status='CLOSED';

-- Archiving changes visibility only. Closed status, bills, terminal and returned
-- inventory remain intact. Repeated requests do not repeat stock operations.
create function public.event_set_archived_v1(p_event_id uuid,p_archived boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare e public.pos_events;
begin
 e:=public.event_access_v1(p_event_id,true);
 select * into e from public.pos_events where id=e.id for update;
 if p_archived is null then raise exception 'INVALID_EVENT_ARCHIVE_REQUEST';end if;
 if e.status<>'CLOSED' then raise exception 'EVENT_CLOSE_BEFORE_ARCHIVE';end if;
 if (e.archived_at is not null)=p_archived then return public.event_snapshot_v1(e.id);end if;
 update public.pos_events set archived_at=case when p_archived then clock_timestamp() else null end,
 archived_by=case when p_archived then auth.uid() else null end where id=e.id;
 insert into public.app_action_logs(action,entity_type,entity_id,details,created_by)
 values(case when p_archived then 'EVENT_ARCHIVED' else 'EVENT_RESTORED' end,'EVENT',e.id::text,
 jsonb_build_object('closed_at',e.closed_at,'status','CLOSED'),auth.uid());
 return public.event_snapshot_v1(e.id);
end $$;

-- Cursor pagination keeps every confirmed bill available on another device.
-- No terminal secrets or PIN credentials are included in the history response.
create function public.event_bill_history_v1(p_event_id uuid,p_before_sequence integer default null,p_limit integer default 50) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare e public.pos_events;result jsonb;
begin
 e:=public.event_access_v1(p_event_id);
 if p_limit is null or p_limit<1 or p_limit>500 or p_before_sequence<1 then raise exception 'INVALID_EVENT_HISTORY_PAGE';end if;
 with candidates as (
  select b.id,b.event_id,b.device_id,b.sequence,b.receipt_no,b.sale_id,b.payload,b.sold_at,b.synced_at,
   coalesce(s.cashier_display_name,'') cashier,e.name event_name
  from public.pos_event_bills b join public.sales s on s.id=b.sale_id
  where b.event_id=e.id and (p_before_sequence is null or b.sequence<p_before_sequence)
  order by b.sequence desc limit p_limit+1
 ), page as (select * from candidates order by sequence desc limit p_limit)
 select jsonb_build_object('event_id',e.id,'bills',coalesce((select jsonb_agg(to_jsonb(p)||jsonb_build_object('status','SYNCED') order by p.sequence desc) from page p),'[]'::jsonb),
  'next_before',case when (select count(*) from candidates)>p_limit then (select min(sequence) from page) else null end)
 into result;
 return result;
end $$;

revoke all on function public.event_set_archived_v1(uuid,boolean),public.event_bill_history_v1(uuid,integer,integer) from public,anon;
grant execute on function public.event_set_archived_v1(uuid,boolean),public.event_bill_history_v1(uuid,integer,integer) to authenticated;
insert into public.system_migrations(phase,description) values('EVENT_ARCHIVE_HISTORY_20261218','Archive and restore closed Event history without changing inventory, with scoped paginated server bills') on conflict do nothing;
notify pgrst,'reload schema';
commit;
