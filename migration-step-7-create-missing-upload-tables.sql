-- 第7步：补齐上传页面依赖的业务表
create table if not exists public.category_share (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicle_models(id) on delete cascade,
  data_month date not null,
  vehicle_level text,
  category_level text,
  category_name text,
  market_units numeric default 0,
  market_sales numeric default 0,
  km_units numeric default 0,
  km_sales numeric default 0,
  submitted_by text,
  created_at timestamptz not null default now()
);

create table if not exists public.aba_data (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicle_models(id) on delete cascade,
  data_month date not null,
  vehicle_level text,
  keyword text,
  search_volume numeric default 0,
  click_share numeric default 0,
  conversion_share numeric default 0,
  brand_share numeric default 0,
  trend_90d text,
  trend_180d text,
  submitted_by text,
  created_at timestamptz not null default now()
);

create table if not exists public.opportunity_data (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicle_models(id) on delete cascade,
  data_month date not null,
  vehicle_level text,
  keyword_type text,
  keyword text,
  search_volume numeric default 0,
  trend_90d text,
  trend_180d text,
  opportunity_level text,
  submitted_by text,
  created_at timestamptz not null default now()
);

create table if not exists public.fbt_bundle_data (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicle_models(id) on delete cascade,
  data_month date not null,
  record_type text,
  main_asin text,
  related_asin text,
  related_sku text,
  fbt_position text,
  purchase_count numeric default 0,
  purchase_rate numeric default 0,
  repeat_rate numeric default 0,
  notes text,
  submitted_by text,
  created_at timestamptz not null default now()
);

alter table public.category_share enable row level security;
alter table public.aba_data enable row level security;
alter table public.opportunity_data enable row level security;
alter table public.fbt_bundle_data enable row level security;

grant usage on schema public to anon, authenticated;
grant select on public.category_share, public.aba_data, public.opportunity_data, public.fbt_bundle_data to anon, authenticated;
grant insert, update on public.category_share, public.aba_data, public.opportunity_data, public.fbt_bundle_data to authenticated;

drop policy if exists "public read category share" on public.category_share;
create policy "public read category share" on public.category_share for select to anon, authenticated using (true);
drop policy if exists "public read ABA" on public.aba_data;
create policy "public read ABA" on public.aba_data for select to anon, authenticated using (true);
drop policy if exists "public read opportunities" on public.opportunity_data;
create policy "public read opportunities" on public.opportunity_data for select to anon, authenticated using (true);
drop policy if exists "public read FBT" on public.fbt_bundle_data;
create policy "public read FBT" on public.fbt_bundle_data for select to anon, authenticated using (true);

drop policy if exists "authenticated insert category share" on public.category_share;
create policy "authenticated insert category share" on public.category_share for insert to authenticated with check (true);
drop policy if exists "authenticated insert ABA" on public.aba_data;
create policy "authenticated insert ABA" on public.aba_data for insert to authenticated with check (true);
drop policy if exists "authenticated insert opportunities" on public.opportunity_data;
create policy "authenticated insert opportunities" on public.opportunity_data for insert to authenticated with check (true);
drop policy if exists "authenticated insert FBT" on public.fbt_bundle_data;
create policy "authenticated insert FBT" on public.fbt_bundle_data for insert to authenticated with check (true);
