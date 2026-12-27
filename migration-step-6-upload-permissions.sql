-- 第6步：开放已登录用户的数据上传权限
grant usage on schema public to authenticated;

grant insert, update on public.market_data, public.km_monthly_data,
  public.budget_targets, public.category_share, public.aba_data,
  public.opportunity_data, public.fbt_bundle_data, public.customer_complaints
to authenticated;

drop policy if exists "authenticated users can upload market data" on public.market_data;
create policy "authenticated users can upload market data"
on public.market_data for insert to authenticated with check (true);

drop policy if exists "authenticated users can upload KM data" on public.km_monthly_data;
create policy "authenticated users can upload KM data"
on public.km_monthly_data for insert to authenticated with check (true);

drop policy if exists "authenticated users can upload targets" on public.budget_targets;
create policy "authenticated users can upload targets"
on public.budget_targets for insert to authenticated with check (true);

drop policy if exists "authenticated users can upload category share" on public.category_share;
create policy "authenticated users can upload category share"
on public.category_share for insert to authenticated with check (true);

drop policy if exists "authenticated users can upload ABA" on public.aba_data;
create policy "authenticated users can upload ABA"
on public.aba_data for insert to authenticated with check (true);

drop policy if exists "authenticated users can upload opportunities" on public.opportunity_data;
create policy "authenticated users can upload opportunities"
on public.opportunity_data for insert to authenticated with check (true);

drop policy if exists "authenticated users can upload FBT data" on public.fbt_bundle_data;
create policy "authenticated users can upload FBT data"
on public.fbt_bundle_data for insert to authenticated with check (true);

drop policy if exists "authenticated users can upload complaints" on public.customer_complaints;
create policy "authenticated users can upload complaints"
on public.customer_complaints for insert to authenticated with check (true);
