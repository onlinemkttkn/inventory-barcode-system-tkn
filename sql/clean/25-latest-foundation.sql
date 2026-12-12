-- Missing prerequisites for the current GitHub frontend (5.31).
begin;
update public.branches set name='โกดังเก็บสินค้า',branch_type='WAREHOUSE' where code='BR001';
alter table public.stock_boxes add column if not exists location text;
create table public.tkn_box_history (
 id uuid primary key default gen_random_uuid(),box_id uuid not null references public.stock_boxes(id),box_code text not null,
 revision integer not null,workflow_status text not null default 'WAITING_STOCK'
  check(workflow_status in ('WAITING_STOCK','IN_STOCK','REOPENED','CANCELLED')),
 branch_id uuid references public.branches(id),category_text text,zone_code text,location_text text,
 sku_count integer not null default 0,total_quantity numeric not null default 0,
 qr_payload text not null,closed_by uuid references auth.users(id),closed_at timestamptz not null default now(),
 stock_received_by uuid references auth.users(id),stock_received_at timestamptz,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),unique(box_id,revision)
);
create table public.tkn_box_history_items (
 id uuid primary key default gen_random_uuid(),history_id uuid not null references public.tkn_box_history(id),
 product_id uuid not null references public.products(id),sku text not null,barcode text,product_name text not null,
 quantity numeric not null check(quantity>0),cost_price numeric not null default 0,selling_price numeric not null default 0,
 unique(history_id,product_id)
);
create table public.tkn_box_qr_print_history (
 id uuid primary key default gen_random_uuid(),history_id uuid not null references public.tkn_box_history(id),box_code text not null,
 print_type text not null default 'FIRST_PRINT',copies integer not null default 1 check(copies>0),
 print_settings jsonb not null default '{}',printed_by uuid references auth.users(id),printed_at timestamptz not null default now()
);
create table public.tkn_box_stock_intake_ledger (
 id uuid primary key default gen_random_uuid(),history_id uuid not null unique references public.tkn_box_history(id),
 box_id uuid not null references public.stock_boxes(id),box_code text not null,branch_id uuid not null references public.branches(id),
 stock_document_id uuid not null references public.stock_documents(id),stock_document_no text not null,total_quantity numeric not null,
 received_by uuid references auth.users(id),received_at timestamptz not null default now()
);

create function public.find_product_by_barcode(p_barcode text) returns setof public.product_list
 language sql stable security invoker set search_path='' as $$
  select *
  from public.product_list
  where barcode = nullif(trim(p_barcode), '')
  limit 1;
$$;

create function public.tkn_v5283_close_box_to_waiting(p_box_code text,p_branch_id uuid,p_category_text text default null,
 p_zone_code text default null,p_location_text text default null) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare b public.stock_boxes;h public.tkn_box_history;next_revision integer;
begin
 perform public.require_permission('product.manage');
 select * into b from public.stock_boxes where upper(box_code)=upper(btrim(p_box_code)) for update;
 if not found then raise exception 'BOX_NOT_FOUND'; end if;
 select * into h from public.tkn_box_history where box_id=b.id order by revision desc limit 1;
 if found and h.workflow_status in ('WAITING_STOCK','IN_STOCK') then
  return to_jsonb(h)||jsonb_build_object('history_id',h.id,'already_waiting',h.workflow_status='WAITING_STOCK','already_in_stock',h.workflow_status='IN_STOCK');
 end if;
 if not exists(select 1 from public.stock_box_items where box_id=b.id and quantity>0) then raise exception 'BOX_EMPTY'; end if;
 select coalesce(max(revision),0)+1 into next_revision from public.tkn_box_history where box_id=b.id;
 insert into public.tkn_box_history(box_id,box_code,revision,branch_id,category_text,zone_code,location_text,qr_payload,sku_count,total_quantity,closed_by)
 select b.id,b.box_code,next_revision,p_branch_id,p_category_text,p_zone_code,p_location_text,b.box_code,
 count(distinct product_id),sum(quantity),auth.uid() from public.stock_box_items where box_id=b.id and quantity>0 returning * into h;
 insert into public.tkn_box_history_items(history_id,product_id,sku,barcode,product_name,quantity,cost_price,selling_price)
 select h.id,p.id,p.product_code,p.barcode,p.name,sum(i.quantity),p.cost_price,p.selling_price
 from public.stock_box_items i join public.products p on p.id=i.product_id where i.box_id=b.id and i.quantity>0 group by p.id;
 update public.stock_boxes set status='CLOSED',closed_at=h.closed_at,location_text=coalesce(p_location_text,location_text) where id=b.id;
 return to_jsonb(h)||jsonb_build_object('history_id',h.id);
end $$;

create function public.tkn_v5285_receive_stock_intake(p_history_id uuid,p_branch_id uuid,p_scan_code text,p_note text default null)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare h public.tkn_box_history;l public.tkn_box_stock_intake_ledger;d public.stock_documents;items jsonb;
begin
 perform public.require_permission('inventory.receive');
 select * into h from public.tkn_box_history where id=p_history_id for update;
 if not found then raise exception 'HISTORY_NOT_FOUND'; end if;
 if btrim(coalesce(p_scan_code,'')) not in (h.box_code,h.qr_payload) then raise exception 'QR_BOX_MISMATCH'; end if;
 select * into l from public.tkn_box_stock_intake_ledger where history_id=h.id;
 if found then
  if l.branch_id<>p_branch_id then raise exception 'BRANCH_MISMATCH'; end if;
  return to_jsonb(l)||jsonb_build_object('already_received',true,'workflow_status','IN_STOCK');
 end if;
 if h.workflow_status<>'WAITING_STOCK' then raise exception 'BOX_NOT_WAITING_STOCK'; end if;
 select jsonb_agg(jsonb_build_object('product_id',product_id,'quantity',quantity,'unit_cost',cost_price)) into items
 from public.tkn_box_history_items where history_id=h.id;
 d:=public.receive_branch_inventory(p_branch_id,items,null,h.box_code,p_note,'BOX-INTAKE:'||h.id::text);
 update public.tkn_box_history set workflow_status='IN_STOCK',branch_id=p_branch_id,stock_received_by=auth.uid(),stock_received_at=now(),updated_at=now()
 where id=h.id;
 insert into public.tkn_box_stock_intake_ledger(history_id,box_id,box_code,branch_id,stock_document_id,stock_document_no,total_quantity,received_by)
 values(h.id,h.box_id,h.box_code,p_branch_id,d.id,d.document_no,h.total_quantity,auth.uid()) returning * into l;
 return to_jsonb(l)||jsonb_build_object('already_received',false,'workflow_status','IN_STOCK');
end $$;
commit;
