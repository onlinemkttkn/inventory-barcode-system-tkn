-- Foundation missing from the historical upgrade-only package.
-- For a NEW Supabase project. This never drops an existing schema or database.
begin;
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create type public.sale_status as enum ('COMPLETED','VOIDED','PARTIAL_RETURN','RETURNED');

create table public.system_migrations (
  phase text primary key, description text not null, executed_at timestamptz not null default now()
);
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null, full_name text, role text not null default 'staff',
  is_active boolean not null default false, branch_id uuid,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.categories (
  id uuid primary key default gen_random_uuid(), code text not null unique,
  name text not null unique, parent_id uuid references public.categories(id),
  is_active boolean not null default true,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (parent_id is null or parent_id <> id)
);
create table public.units (
  id uuid primary key default gen_random_uuid(), name text not null unique,
  code text not null unique default ('U-'||substr(gen_random_uuid()::text,1,8)),
  is_active boolean not null default true,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.products (
  id uuid primary key default gen_random_uuid(), product_code text not null unique,
  barcode text unique, name text not null,
  category_id uuid references public.categories(id), unit_id uuid references public.units(id),
  quantity numeric(14,3) not null default 0 check(quantity >= 0),
  minimum_stock numeric(14,3) not null default 0 check(minimum_stock >= 0),
  cost_price numeric(14,2) not null default 0 check(cost_price >= 0),
  selling_price numeric(14,2) not null default 0 check(selling_price >= 0),
  is_active boolean not null default true,
  created_by uuid references auth.users(id), updated_by uuid references auth.users(id),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.code_sequences (
  sequence_name text primary key, current_value bigint not null default 0,
  prefix text not null, number_length integer not null default 6,
  updated_at timestamptz not null default now()
);
create table public.stock_documents (
  id uuid primary key default gen_random_uuid(), document_no text not null unique,
  document_type text not null, status text not null default 'POSTED',
  branch_id uuid, reference_no text, notes text,
  source_type text, source_id uuid, source_no text, idempotency_key text unique,
  supplier_name text, requester_name text, department text,
  created_by uuid references auth.users(id), posted_by uuid references auth.users(id), reversed_by uuid references auth.users(id),
  reversed_at timestamptz, reversal_reason text,
  created_at timestamptz not null default now(), posted_at timestamptz default now(),
  updated_at timestamptz not null default now()
);
create table public.stock_movements (
  id uuid primary key default gen_random_uuid(), document_id uuid references public.stock_documents(id),
  product_id uuid not null references public.products(id), branch_id uuid,
  movement_type text not null, quantity_change numeric(14,3) not null,
  quantity_before numeric(14,3) not null default 0, quantity_after numeric(14,3) not null default 0,
  unit_cost numeric(14,2) not null default 0, notes text, line_note text,
  created_by uuid references auth.users(id), created_at timestamptz not null default now()
);
create index stock_movements_document_idx on public.stock_movements(document_id);
create index stock_movements_product_idx on public.stock_movements(product_id, created_at desc);
insert into public.code_sequences(sequence_name,prefix) values ('STOCK_DOCUMENT','ST');
insert into public.categories(code,name) values ('GENERAL','ทั่วไป');
insert into public.units(name) values ('ชิ้น');

create function public.set_updated_at() returns trigger language plpgsql set search_path='' as $$
begin new.updated_at := now(); return new; end $$;
create function public.is_active_user() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles where id=auth.uid() and is_active);
$$;
create function public.is_admin() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles where id=auth.uid() and is_active and role in ('owner','admin'));
$$;
create function public.handle_new_user() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.profiles(id,email,full_name)
 values(new.id,coalesce(new.email,''),coalesce(new.raw_user_meta_data->>'full_name',new.email))
 on conflict(id) do update set email=excluded.email;
 return new;
end $$;
create trigger tkn_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();
create trigger profiles_updated_at before update on public.profiles for each row execute function public.set_updated_at();
create trigger products_updated_at before update on public.products for each row execute function public.set_updated_at();

create function public.generate_next_stock_document_no(p_type text default 'STOCK') returns text
 language plpgsql security definer set search_path='' as $$
declare n bigint;
begin
 if not public.is_active_user() then raise exception 'ACCOUNT_INACTIVE'; end if;
 update public.code_sequences set current_value=current_value+1,updated_at=now()
 where sequence_name='STOCK_DOCUMENT' returning current_value into n;
 return upper(left(p_type,3))||to_char(current_date,'YYYYMMDD')||'-'||lpad(n::text,6,'0');
end $$;
create function public.create_stock_document(p_document_type text,p_items jsonb,p_reference_no text default null,p_notes text default null)
 returns public.stock_documents language plpgsql security definer set search_path='' as $$
begin
 raise exception 'USE_BRANCH_INVENTORY_RPC';
end $$;

create view public.product_list with (security_invoker=true) as
 select p.*,c.name category_name,u.name unit_name,c.code category_code,u.code unit_code,
 case when p.quantity<=0 then 'OUT_OF_STOCK' when p.quantity<=p.minimum_stock then 'LOW_STOCK' else 'IN_STOCK' end stock_status
 from public.products p left join public.categories c on c.id=p.category_id left join public.units u on u.id=p.unit_id;

alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.units enable row level security;
alter table public.products enable row level security;
alter table public.stock_documents enable row level security;
alter table public.stock_movements enable row level security;
alter table public.code_sequences enable row level security;
alter table public.system_migrations enable row level security;
create policy profiles_read on public.profiles for select to authenticated using(id=auth.uid() or public.is_admin());
create policy categories_read on public.categories for select to authenticated using(public.is_active_user());
create policy units_read on public.units for select to authenticated using(public.is_active_user());
create policy products_read on public.products for select to authenticated using(public.is_active_user());
create policy stock_documents_read on public.stock_documents for select to authenticated using(public.is_active_user());
create policy stock_movements_read on public.stock_movements for select to authenticated using(public.is_active_user());
grant usage on schema public to authenticated,anon;
grant select on public.profiles,public.categories,public.units,public.products,public.stock_documents,public.stock_movements,public.product_list to authenticated;
commit;
