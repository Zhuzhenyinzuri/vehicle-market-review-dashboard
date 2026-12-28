-- 第8步：拆分车型总目标与SKU月度目标
alter table public.budget_targets add column if not exists sku text;
alter table public.budget_targets add column if not exists units_target numeric default 0;
alter table public.budget_targets add column if not exists ad_rate_target numeric default 0;
alter table public.budget_targets add column if not exists refund_rate_target numeric default 0;
alter table public.budget_targets add column if not exists target_level text not null default 'vehicle';

create index if not exists budget_targets_vehicle_month_idx on public.budget_targets(vehicle_id, data_month);
create index if not exists budget_targets_sku_month_idx on public.budget_targets(vehicle_id, sku, data_month);
