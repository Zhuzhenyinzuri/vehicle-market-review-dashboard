-- 第5步：先创建客诉原始表，再创建前台汇总视图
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

alter table public.customer_complaints enable row level security;
grant usage on schema public to anon, authenticated;
grant select on public.customer_complaints to anon, authenticated;
grant insert, update on public.customer_complaints to authenticated;

drop policy if exists "public users can view complaints" on public.customer_complaints;
create policy "public users can view complaints"
on public.customer_complaints for select to anon using (true);

drop policy if exists "authenticated users can view complaints" on public.customer_complaints;
create policy "authenticated users can view complaints"
on public.customer_complaints for select to authenticated using (true);

drop policy if exists "authenticated users can insert complaints" on public.customer_complaints;
create policy "authenticated users can insert complaints"
on public.customer_complaints for insert to authenticated with check (true);

-- 客诉前台汇总视图
create or replace view public.vehicle_complaint_summary as
select
  vehicle_id,
  data_month,
  count(*) as complaint_count,
  count(*) filter (where severity = '高') as high_severity_count,
  count(*) filter (where responsibility = '运营端') as operation_count,
  count(*) filter (where responsibility = '产品端') as product_count,
  count(*) filter (where responsibility = '供应链端') as supply_chain_count,
  count(*) filter (where responsibility = '物流端') as logistics_count,
  count(*) filter (where status = '待处理') as pending_count
from public.customer_complaints
group by vehicle_id, data_month;

grant select on public.vehicle_complaint_summary to anon, authenticated;

create or replace view public.vehicle_complaint_type_summary as
select
  vehicle_id,
  data_month,
  complaint_type,
  count(*) as complaint_count
from public.customer_complaints
group by vehicle_id, data_month, complaint_type;

grant select on public.vehicle_complaint_type_summary to anon, authenticated;
