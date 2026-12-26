-- Vehicle market review dashboard: initial Supabase schema
create extension if not exists pgcrypto;

create table if not exists public.vehicle_models (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  brand text,
  vehicle_level text,
  owner_email text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.market_data (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicle_models(id) on delete cascade,
  data_month date not null,
  asin text,
  brand text,
  market_units numeric not null default 0,
  market_sales numeric not null default 0,
  km_units numeric not null default 0,
  km_sales numeric not null default 0,
  version_no integer not null default 1,
  submitted_by text,
  created_at timestamptz not null default now()
);

create table if not exists public.km_monthly_data (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicle_models(id) on delete cascade,
  data_month date not null,
  units numeric not null default 0,
  sales numeric not null default 0,
  net_sales numeric not null default 0,
  traffic numeric not null default 0,
  conversion_rate numeric not null default 0,
  ad_spend numeric not null default 0,
  refund_amount numeric not null default 0,
  profit numeric not null default 0,
  version_no integer not null default 1,
  submitted_by text,
  created_at timestamptz not null default now()
);

create table if not exists public.budget_targets (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicle_models(id) on delete cascade,
  data_month date not null,
  sales_budget numeric not null default 0,
  profit_target numeric not null default 0,
  version_no integer not null default 1,
  submitted_by text,
  created_at timestamptz not null default now()
);

create table if not exists public.data_versions (
  id uuid primary key default gen_random_uuid(),
  table_name text not null,
  record_id uuid not null,
  version_no integer not null,
  operation text not null check (operation in ('insert','update','delete','restore')),
  before_data jsonb,
  after_data jsonb,
  submitted_by text,
  created_at timestamptz not null default now()
);

create table if not exists public.customer_complaints (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicle_models(id) on delete cascade,
  data_month date not null,
  complaint_date date,
  asin text,
  sku text,
  product_name text,
  rating numeric,
  complaint_text text,
  complaint_type text,
  responsibility text,
  severity text,
  ai_summary text,
  suggested_action text,
  status text not null default '待处理',
  submitted_by text,
  created_at timestamptz not null default now()
);

insert into public.vehicle_models (name, brand) values
  ('Polaris RZR', 'Polaris'),
  ('Polaris Ranger', 'Polaris'),
  ('Polaris General', 'Polaris'),
  ('Honda Talon', 'Honda'),
  ('Polaris XD1500', 'Polaris'),
  ('Uforce', 'CFMOTO'),
  ('Zforce', 'CFMOTO')
on conflict (name) do nothing;

alter table public.vehicle_models enable row level security;
alter table public.market_data enable row level security;
alter table public.km_monthly_data enable row level security;
alter table public.budget_targets enable row level security;
alter table public.data_versions enable row level security;
alter table public.customer_complaints enable row level security;

create policy "authenticated users can view vehicle models" on public.vehicle_models
  for select to authenticated using (true);
create policy "authenticated users can view market data" on public.market_data
  for select to authenticated using (true);
create policy "authenticated users can view KM data" on public.km_monthly_data
  for select to authenticated using (true);
create policy "authenticated users can view targets" on public.budget_targets
  for select to authenticated using (true);
create policy "authenticated users can view versions" on public.data_versions
  for select to authenticated using (true);

-- The dashboard is publicly viewable on GitHub Pages. Allow anonymous read-only access.
grant usage on schema public to anon, authenticated;
grant select on public.vehicle_models, public.market_data, public.km_monthly_data,
  public.budget_targets, public.data_versions, public.customer_complaints to anon, authenticated;

create policy "public users can view active vehicle models" on public.vehicle_models
  for select to anon using (is_active = true);
create policy "public users can view market data" on public.market_data
  for select to anon using (true);
create policy "public users can view KM data" on public.km_monthly_data
  for select to anon using (true);
create policy "public users can view targets" on public.budget_targets
  for select to anon using (true);
create policy "public users can view versions" on public.data_versions
  for select to anon using (true);
create policy "public users can view complaints" on public.customer_complaints
  for select to anon using (true);

grant insert, update on public.customer_complaints to authenticated;
create policy "authenticated users can insert complaints" on public.customer_complaints
  for insert to authenticated with check (true);
create policy "authenticated users can update complaints" on public.customer_complaints
  for update to authenticated using (true) with check (true);

-- Authenticated users can submit data through data-upload.html.
grant insert, update on public.market_data, public.km_monthly_data, public.budget_targets to authenticated;
create policy "authenticated users can insert market data" on public.market_data
  for insert to authenticated with check (true);
create policy "authenticated users can update market data" on public.market_data
  for update to authenticated using (true) with check (true);
create policy "authenticated users can insert KM data" on public.km_monthly_data
  for insert to authenticated with check (true);
create policy "authenticated users can update KM data" on public.km_monthly_data
  for update to authenticated using (true) with check (true);
create policy "authenticated users can insert targets" on public.budget_targets
  for insert to authenticated with check (true);
create policy "authenticated users can update targets" on public.budget_targets
  for update to authenticated using (true) with check (true);
