import fs from 'fs';
for (const file of ['data-upload-final.html','data-upload-v9.html']) {
  let s=fs.readFileSync(file,'utf8');
  s=s.replace('"ad_sales_ratio":["广告占比(%)","广告占比","ad_sales_ratio"]', '"ad_sales_ratio":["广告占比(%)","广告占比","ad_sales_ratio"],"profit_rate":["盈利能力率","利润率","profit_rate"],"aov":["客单价","平均售价","aov"],"net_units":["净销量","net_units"],"sales_cost":["销售成本","sales_cost"],"sales_cost_rate":["销售成本率","sales_cost_rate"],"gross_profit":["销售毛利润","gross_profit"],"gross_profit_rate":["销售毛利润率","gross_profit_rate"],"system_sku":["系统SKU","system_sku"]');
  s=s.replace("const wb=XLSX.read(await f.arrayBuffer(),{type:'array'}),ws=wb.Sheets[wb.SheetNames[0]];const rows=XLSX.utils.sheet_to_json(ws,{defval:null});", "const wb=XLSX.read(await f.arrayBuffer(),{type:'array'}),rateSheet=k==='rates'?wb.SheetNames.find(n=>n.includes('全维度1')&&!n.includes('过滤条件')):null,ws=wb.Sheets[rateSheet||wb.SheetNames[0]];const rows=XLSX.utils.sheet_to_json(ws,{defval:null});");
  fs.writeFileSync(file,s);
}
