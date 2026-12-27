-- 第1步：新增4B三级车型市场规模与市占表
create table if not exists public.vehicle_share (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicle_models(id) on delete cascade,
  data_month date not null,
  vehicle_level text,
  vehicle_name text,
  model_year text,
  market_units numeric not null default 0,
  market_sales numeric not null default 0,
  km_units numeric not null default 0,
  km_sales numeric not null default 0,
  submitted_by text,
  version_no integer not null default 1,
  created_at timestamptz not null default now()
);

alter table public.vehicle_share enable row level security;

grant usage on schema public to anon, authenticated;
grant select on public.vehicle_share to anon, authenticated;
grant insert, update on public.vehicle_share to authenticated;

drop policy if exists "public users can view vehicle share" on public.vehicle_share;
create policy "public users can view vehicle share"
on public.vehicle_share
for select to anon
using (true);

drop policy if exists "authenticated users can view vehicle share" on public.vehicle_share;
create policy "authenticated users can view vehicle share"
on public.vehicle_share
for select to authenticated
using (true);

drop policy if exists "authenticated users can insert vehicle share" on public.vehicle_share;
create policy "authenticated users can insert vehicle share"
on public.vehicle_share
for insert to authenticated
with check (true);

drop policy if exists "authenticated users can update vehicle share" on public.vehicle_share;
create policy "authenticated users can update vehicle share"
on public.vehicle_share
for update to authenticated
using (true)
with check (true);
