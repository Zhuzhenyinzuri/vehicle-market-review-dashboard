import fs from 'fs';
for (const f of ['data-upload-final.html','data-upload-v9.html']) {
  let s=fs.readFileSync(f,'utf8');
  s=s.replace("['budget','3. 预算和利润目标','月度销售预算、利润目标、年度预算和年度利润目标']", "['budgetVehicle','3A. 车型月度预算与年度目标','年份、月份、车型销售目标、利润目标、年度预算目标'],['budgetSku','3B. SKU月度预算目标','年份、月份、预算SKU、销售目标、利润目标、销量目标、目标广告费率、目标退款率']");
  const old="if(previews.rates?.length||previews.traffic?.length)";
  const insert="if(previews.budgetVehicle?.length){const rows=previews.budgetVehicle.map(r=>({vehicle_id:vehicleId,data_month:ym,sales_budget:Number(r.sales_target||r['销售额（含税）']||r['销售预算']||0),profit_target:Number(r.profit_target||r['盈利能力额']||r['利润目标']||0),target_level:'vehicle',submitted_by:u.email}));const x=await db.from('budget_targets').insert(rows);if(x.error)throw x.error;done++}if(previews.budgetSku?.length){const rows=previews.budgetSku.map(r=>({vehicle_id:vehicleId,data_month:ym,sku:r.sku||r['预算SKU']||r['SKU']||null,sales_budget:Number(r.sales_target||r['销售额（含税）']||0),profit_target:Number(r.profit_target||r['盈利能力额']||0),units_target:Number(r.units_target||r['销量']||0),ad_rate_target:Number(r.ad_rate_target||r['站内广告费率']||0),refund_rate_target:Number(r.refund_rate_target||r['退款率']||0),target_level:'sku',submitted_by:u.email}));const x=await db.from('budget_targets').insert(rows);if(x.error)throw x.error;done++}if(previews.rates?.length||previews.traffic?.length)";
  s=s.replace(old,insert);
  fs.writeFileSync(f,s);
}
