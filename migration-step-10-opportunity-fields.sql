-- 第10步：扩展商机探测器字段，支持总览汇总和三级车型明细
alter table public.opportunity_data add column if not exists search_volume_growth numeric default 0;
alter table public.opportunity_data add column if not exists impressions numeric default 0;
alter table public.opportunity_data add column if not exists clicks numeric default 0;
alter table public.opportunity_data add column if not exists click_share numeric default 0;
alter table public.opportunity_data add column if not exists ctr numeric default 0;
alter table public.opportunity_data add column if not exists purchases numeric default 0;
alter table public.opportunity_data add column if not exists purchase_rate numeric default 0;
alter table public.opportunity_data add column if not exists search_conversion_rate numeric default 0;
alter table public.opportunity_data add column if not exists keyword_scope text default 'detail';
