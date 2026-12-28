-- 第9步：扩展ABA Top3商品位字段
alter table public.aba_data add column if not exists search_frequency_rank numeric;
alter table public.aba_data add column if not exists brand_1 text;
alter table public.aba_data add column if not exists brand_2 text;
alter table public.aba_data add column if not exists brand_3 text;
alter table public.aba_data add column if not exists asin_1 text;
alter table public.aba_data add column if not exists asin_2 text;
alter table public.aba_data add column if not exists asin_3 text;
alter table public.aba_data add column if not exists title_1 text;
alter table public.aba_data add column if not exists title_2 text;
alter table public.aba_data add column if not exists title_3 text;
alter table public.aba_data add column if not exists click_share_1 numeric;
alter table public.aba_data add column if not exists click_share_2 numeric;
alter table public.aba_data add column if not exists click_share_3 numeric;
alter table public.aba_data add column if not exists conversion_share_1 numeric;
alter table public.aba_data add column if not exists conversion_share_2 numeric;
alter table public.aba_data add column if not exists conversion_share_3 numeric;
alter table public.aba_data add column if not exists report_date date;
