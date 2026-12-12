begin;
alter table public.profiles add constraint profiles_branch_fk foreign key(branch_id) references public.branches(id);
alter table public.stock_documents add constraint stock_documents_branch_fk foreign key(branch_id) references public.branches(id);
alter table public.stock_movements add constraint stock_movements_branch_fk foreign key(branch_id) references public.branches(id);
alter type public.sale_status add value if not exists 'PARTIAL_RETURN';
alter type public.sale_status add value if not exists 'RETURNED';

create function public.create_branch_stock_document(
 p_branch_id uuid,p_document_type text,p_items jsonb,p_reference_no text default null,p_notes text default null,
 p_source_type text default null,p_source_id uuid default null,p_source_no text default null,p_idempotency_key text default null
) returns public.stock_documents language plpgsql security definer set search_path='' as $$
declare d public.stock_documents; i record; before_qty numeric; after_qty numeric; qty numeric;
begin
 if not public.is_active_user() then raise exception 'ACCOUNT_INACTIVE'; end if;
 if p_document_type not in ('RECEIVE','ISSUE') then raise exception 'INVALID_DOCUMENT_TYPE'; end if;
 if not exists(select 1 from public.branches where id=p_branch_id and is_active) then raise exception 'INVALID_BRANCH'; end if;
 if exists(select 1 from public.profiles where id=auth.uid() and branch_id is not null and branch_id<>p_branch_id and role not in ('owner','admin')) then raise exception 'BRANCH_ACCESS_DENIED'; end if;
 if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items)=0 then raise exception 'ITEMS_REQUIRED'; end if;
 if p_idempotency_key is not null then
   perform pg_advisory_xact_lock(hashtextextended(p_idempotency_key,0));
   select * into d from public.stock_documents where idempotency_key=p_idempotency_key;
   if found then
    if d.branch_id<>p_branch_id or d.document_type<>p_document_type or d.created_by<>auth.uid() then raise exception 'IDEMPOTENCY_KEY_CONFLICT'; end if;
    return d;
   end if;
 end if;
 insert into public.stock_documents(document_no,document_type,branch_id,reference_no,notes,source_type,source_id,source_no,idempotency_key,created_by,posted_by)
 values(public.generate_next_stock_document_no(p_document_type),p_document_type,p_branch_id,p_reference_no,p_notes,p_source_type,p_source_id,p_source_no,p_idempotency_key,auth.uid(),auth.uid()) returning * into d;
 -- Stable product order avoids deadlocks when two documents share products.
 for i in select * from jsonb_to_recordset(p_items) as x(product_id uuid,quantity numeric,unit_cost numeric) order by product_id loop
  qty:=i.quantity;
  if qty is null or qty<=0 or not exists(select 1 from public.products where id=i.product_id and is_active) then raise exception 'INVALID_PRODUCT_OR_QUANTITY'; end if;
  insert into public.branch_inventory(branch_id,product_id,quantity) values(p_branch_id,i.product_id,0) on conflict do nothing;
  select quantity into before_qty from public.branch_inventory where branch_id=p_branch_id and product_id=i.product_id for update;
  after_qty:=before_qty+case when p_document_type='RECEIVE' then qty else -qty end;
  if after_qty<0 then raise exception 'INSUFFICIENT_STOCK'; end if;
  update public.branch_inventory set quantity=after_qty,updated_at=now() where branch_id=p_branch_id and product_id=i.product_id;
  insert into public.stock_movements(document_id,branch_id,product_id,movement_type,quantity_change,quantity_before,quantity_after,unit_cost,created_by)
  values(d.id,p_branch_id,i.product_id,p_document_type,after_qty-before_qty,before_qty,after_qty,coalesce(i.unit_cost,0),auth.uid());
 end loop;
 return d;
end $$;

create table public.stock_boxes (
 id uuid primary key default gen_random_uuid(),box_code text not null unique,
 session_id uuid,branch_id uuid references public.branches(id),status text not null default 'DRAFT' check(status in ('DRAFT','CLOSED')),
 location_text text,created_by uuid references auth.users(id),closed_at timestamptz,created_at timestamptz not null default now()
);
create unique index stock_boxes_code_case_unique on public.stock_boxes(upper(box_code));
create table public.stock_box_items (
 id uuid primary key default gen_random_uuid(),box_id uuid not null references public.stock_boxes(id) on delete cascade,
 product_id uuid not null references public.products(id),sku text not null,quantity numeric(14,3) not null check(quantity>=0),
 created_at timestamptz not null default now(),unique(box_id,sku)
);
create table public.marketplace_receiving_sessions (
 id uuid primary key default gen_random_uuid(),session_code text not null unique,source text,
 status text not null default 'OPEN',created_by uuid references auth.users(id),created_at timestamptz not null default now()
);
alter table public.stock_boxes add constraint stock_boxes_session_fk foreign key(session_id) references public.marketplace_receiving_sessions(id);
create table public.marketplace_receiving_items (
 id uuid primary key default gen_random_uuid(),session_id uuid references public.marketplace_receiving_sessions(id),
 tracking_number text,order_number text,product_id uuid references public.products(id),sku text,product_name text,
 quantity numeric(14,3) default 0,expected_qty numeric(14,3) default 0,actual_qty numeric(14,3) default 0,
 good_qty numeric(14,3) default 0,damaged_qty numeric(14,3) default 0,missing_qty numeric(14,3) default 0,
 source text,status text,condition_status text,unit_cost numeric(14,2) default 0,raw_data jsonb default '{}',notes text,
 created_by uuid references auth.users(id),created_at timestamptz not null default now()
);
create table public.container_audit_log (
 id uuid primary key default gen_random_uuid(),action text not null,reference_code text,detail jsonb not null default '{}',
 user_id uuid references auth.users(id),created_at timestamptz not null default now()
);
create table public.label_print_queue (
 id uuid primary key default gen_random_uuid(),product_id uuid references public.products(id),box_id uuid references public.stock_boxes(id),
 sku text,quantity numeric default 1,status text default 'PENDING',payload jsonb default '{}',created_at timestamptz not null default now()
);

create view public.product_inventory_list with (security_invoker=true) as
 select p.*,c.name category_name,u.name unit_name from public.products p
 left join public.categories c on c.id=p.category_id left join public.units u on u.id=p.unit_id;
create view public.inventory_movement_history_v3_6 with (security_invoker=true) as
 select m.*,d.document_no,d.document_type,d.status,d.reference_no,d.source_type,d.source_id,d.source_no,
 d.supplier_name,d.requester_name,d.department,p.product_code,p.barcode,p.name product_name,
 u.name unit_name,b.name branch_name,b.code branch_code,pr.full_name created_by_name,pr.email created_by_email
 from public.stock_movements m join public.stock_documents d on d.id=m.document_id
 join public.products p on p.id=m.product_id left join public.units u on u.id=p.unit_id
 left join public.branches b on b.id=m.branch_id left join public.profiles pr on pr.id=m.created_by;
commit;
