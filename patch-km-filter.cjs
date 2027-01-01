const fs=require('fs');
const p='data-upload-v9.html';
let s=fs.readFileSync(p,'utf8');
const old="const monthRows=[...rateMap.values()].filter(row=>row.month===x.month);const rows=monthRows.map(row=>{const tr=trafficMap.get(x.month+'|'+row.asin)?.traffic||0;return{vehicle_id:vehicleId,data_month:dataMonth,units:row.units,sales:row.sales,net_sales:row.net_sales,traffic:tr,conversion_rate:tr?row.units/tr:0,ad_spend:row.ad_spend,refund_amount:row.refund_amount,profit:row.profit,submitted_by:u.email}});";
const neu="const monthRows=[...rateMap.values()].filter(row=>row.month===x.month&&marketByAsin.has(row.asin));const rows=monthRows.map(row=>{const tr=trafficMap.get(x.month+'|'+row.asin)?.traffic||0;return{vehicle_id:vehicleId,data_month:dataMonth,units:row.units,sales:row.sales,net_sales:row.net_sales,traffic:tr,conversion_rate:tr?row.units/tr:0,ad_spend:row.ad_spend,refund_amount:row.refund_amount,profit:row.profit,submitted_by:u.email}});";
if(!s.includes(old)) throw new Error('upload mapping anchor missing');
s=s.replace(old,neu);
fs.writeFileSync(p,s);
console.log('patched',s.includes('month===x.month&&marketByAsin.has(row.asin)'));
