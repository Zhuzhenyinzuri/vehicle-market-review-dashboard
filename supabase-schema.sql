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
  vehicle_level text,
  model_year text,
  category_level text,
  category_name text,
  price_band text,
  market_units numeric not null default 0,
  market_sales numeric not null default 0,
  km_units numeric not null default 0,
  km_sales numeric not null default 0,
  km_ad_spend numeric not null default 0,
  km_refund_amount numeric not null default 0,
  km_profit numeric not null default 0,
  km_net_sales numeric not null default 0,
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
  complaint_secondary_label text,
  complaint_type text,
  responsibility text,
  severity text,
  ai_summary text,
  suggested_action text,
  status text not null default '待处理',
  submitted_by text,
  created_at timestamptz not null default now()
);

create table if not exists public.category_share (
  id uuid primary key default gen_random_uuid(), vehicle_id uuid not null references public.vehicle_models(id) on delete cascade,
  data_month date not null, vehicle_level text, category_level text, category_name text,
  market_units numeric default 0, market_sales numeric default 0, km_units numeric default 0, km_sales numeric default 0,
  submitted_by text, created_at timestamptz not null default now()
);
create table if not exists public.aba_data (
  id uuid primary key default gen_random_uuid(), vehicle_id uuid not null references public.vehicle_models(id) on delete cascade,
  data_month date not null, vehicle_level text, keyword text, search_volume numeric default 0,
  click_share numeric default 0, conversion_share numeric default 0, brand_share numeric default 0,
  trend_90d text, trend_180d text, submitted_by text, created_at timestamptz not null default now()
);
create table if not exists public.opportunity_data (
  id uuid primary key default gen_random_uuid(), vehicle_id uuid not null references public.vehicle_models(id) on delete cascade,
  data_month date not null, vehicle_level text, keyword_type text, keyword text, search_volume numeric default 0,
  trend_90d text, trend_180d text, opportunity_level text, submitted_by text, created_at timestamptz not null default now()
);
create table if not exists public.fbt_bundle_data (
  id uuid primary key default gen_random_uuid(), vehicle_id uuid not null references public.vehicle_models(id) on delete cascade,
  data_month date not null, record_type text, main_asin text, related_asin text, related_sku text,
  fbt_position text, purchase_count numeric default 0, purchase_rate numeric default 0, repeat_rate numeric default 0,
  notes text, submitted_by text, created_at timestamptz not null default now()
);

insert into public.vehicle_models (name, brand) values
  ('Polaris RZR', 'Polaris'),
  ('Polaris Ranger', 'Polaris'),
  ('Polaris General', 'Polaris'),
  ('Honda Talon', 'Honda'),
  ('Polaris XD1500', 'Polaris'),
  ('Uforce', 'CFMOTO'),
  ('CFMOTO UForce', 'CFMOTO'),
  ('Zforce', 'CFMOTO'),
  ('Honda Pioneer', 'Honda'),
  ('CFMOTO ZForce', 'CFMOTO')
on conflict (name) do nothing;

alter table public.vehicle_models enable row level security;
alter table public.market_data enable row level security;
alter table public.km_monthly_data enable row level security;
alter table public.budget_targets enable row level security;
alter table public.data_versions enable row level security;
alter table public.customer_complaints enable row level security;
alter table public.category_share enable row level security;
alter table public.aba_data enable row level security;
alter table public.opportunity_data enable row level security;
alter table public.fbt_bundle_data enable row level security;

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
grant select on public.category_share, public.aba_data, public.opportunity_data, public.fbt_bundle_data to anon, authenticated;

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
create policy "public users can view category share" on public.category_share for select to anon using (true);
create policy "public users can view ABA" on public.aba_data for select to anon using (true);
create policy "public users can view opportunities" on public.opportunity_data for select to anon using (true);
create policy "public users can view FBT data" on public.fbt_bundle_data for select to anon using (true);

grant insert, update on public.customer_complaints to authenticated;
create policy "authenticated users can insert complaints" on public.customer_complaints
  for insert to authenticated with check (true);
create policy "authenticated users can update complaints" on public.customer_complaints
  for update to authenticated using (true) with check (true);
grant insert, update on public.category_share, public.aba_data, public.opportunity_data, public.fbt_bundle_data to authenticated;
create policy "authenticated users can insert category share" on public.category_share for insert to authenticated with check (true);
create policy "authenticated users can insert ABA" on public.aba_data for insert to authenticated with check (true);
create policy "authenticated users can insert opportunities" on public.opportunity_data for insert to authenticated with check (true);
create policy "authenticated users can insert FBT data" on public.fbt_bundle_data for insert to authenticated with check (true);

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
