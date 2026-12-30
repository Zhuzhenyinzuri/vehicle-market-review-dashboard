alter table public.market_data add column if not exists sku text;
alter table public.customer_complaints add column if not exists complaint_primary_label text;
alter table public.customer_complaints add column if not exists complaint_secondary_label text;
create index if not exists market_data_vehicle_month_sku_idx on public.market_data(vehicle_id, data_month, sku);
create index if not exists complaints_vehicle_month_sku_idx on public.customer_complaints(vehicle_id, data_month, sku);