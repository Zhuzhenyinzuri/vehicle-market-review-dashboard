import fs from 'fs';

const aliases = {
  asin:['ASIN','asin','父ASIN','子ASIN','ASIN编号'], brand:['品牌','Brand','brand'],
  vehicle_level:['二级车型','三级车型','车型','Vehicle Level','Vehicle'], category_name:['三级品类','品类','Category','category_name'],
  market_units:['市场销量','Market Units','market_units','市场销售量'], market_sales:['市场销售额','Market Sales','market_sales','市场销售额($)'],
  km_units:['KM销量','KM Units','km_units','销量','订单量'], km_sales:['KM销售额','KM Sales','km_sales','销售额'],
  units:['销量','Units','units','订单量'], sales:['销售额','Sales','sales'], net_sales:['净销售额','Net Sales','net_sales'],
  traffic:['流量','Sessions','Traffic','traffic'], conversion_rate:['转化率','Conversion Rate','conversion_rate'], ad_spend:['广告花费','广告费用','Ad Spend','ad_spend'],
  refund_amount:['退款额','退款金额','Refund Amount','refund_amount'], profit:['利润','Profit','profit'], sales_budget:['销售预算','月度销售预算','Sales Budget'], profit_target:['利润目标','Profit Target'],
  keyword:['搜索词','关键词','Keyword','keyword'], search_volume:['搜索量','Search Volume','search_volume'], trend_90d:['近90天趋势','90天趋势','trend_90d'], trend_180d:['近180天趋势','180天趋势','trend_180d'],
  complaint_text:['客诉内容','客诉原文','Complaint','complaint_text'], complaint_date:['客诉日期','Complaint Date','complaint_date'], rating:['星级','Rating','rating']
};
const required = {market:['asin','market_units','market_sales'], traffic:['traffic','conversion_rate'], rates:['units','sales','net_sales','ad_spend','refund_amount','profit'], budget:['sales_budget','profit_target'], category:['category_name','market_units','market_sales','km_units','km_sales'], vehicleShare:['vehicle_level','market_units','market_sales','km_units','km_sales'], aba:['keyword','search_volume'], opportunity:['keyword','search_volume'], sales:['asin'], complaints:['complaint_text']};
const norm = s => String(s||'').trim().toLowerCase().replace(/[ _\-（）()$]/g,'');
const find = (keys, list) => keys.find(k => list.some(a => norm(k)===norm(a))) || null;
for (const file of ['data-upload-final.html','data-upload-v9.html']) {
  let s=fs.readFileSync(file,'utf8');
  const bootstrap=`const aliases=${JSON.stringify(aliases)};const required=${JSON.stringify(required)};const norm=s=>String(s||'').trim().toLowerCase().replace(/[ _\\-（）()$]/g,'');const find=(keys,list)=>keys.find(k=>list.some(a=>norm(k)===norm(a)))||null;`;
  if(!s.includes('const aliases=')) s=s.replace('<script>const db=', '<script>'+bootstrap+'const db=');
  const old="const rows=XLSX.utils.sheet_to_json(ws,{defval:null});files[k]=f;previews[k]=rows;$('st-'+k).textContent=`已读取 ${rows.length} 行`;const keys=Object.keys(rows[0]||{});$('pv-'+k).innerHTML=`<table><tr>${keys.map(x=>`<th>${x}</th>`).join('')}</tr>${rows.slice(0,5).map(r=>`<tr>${keys.map(x=>`<td>${r[x]??''}</td>`).join('')}</tr>`).join('')}</table>`}async function load";
  const replacement="const rows=XLSX.utils.sheet_to_json(ws,{defval:null});const keys=Object.keys(rows[0]||{});const mapping={};Object.entries(aliases).forEach(([canonical,list])=>{const hit=find(keys,list);if(hit)mapping[canonical]=hit});rows.forEach(r=>Object.entries(mapping).forEach(([canonical,source])=>{if(r[canonical]==null)r[canonical]=r[source]}));files[k]=f;previews[k]=rows;const missing=(required[k]||[]).filter(x=>!mapping[x]);$('st-'+k).textContent=`已读取 ${rows.length} 行${missing.length?'｜缺少：'+missing.join('、'): '｜字段已映射'}`;const mapText=Object.keys(mapping).length?`<div style=\"padding:6px;background:#f0fdf4;color:#166534\">已识别：${Object.keys(mapping).join('、')}</div>`:'';const missText=missing.length?`<div style=\"padding:6px;background:#fff1f2;color:#be123c\">缺少关键字段：${missing.join('、')}</div>`:'';$('pv-'+k).innerHTML=mapText+missText+`<table><tr>${keys.map(x=>`<th>${x}</th>`).join('')}</tr>${rows.slice(0,5).map(r=>`<tr>${keys.map(x=>`<td>${r[x]??''}</td>`).join('')}</tr>`).join('')}</table>`}async function load";
  if(!s.includes(old)) { fs.writeFileSync(file,s); continue; }
  s=s.replace(old,replacement);
  s=s.replace("submitAll.onclick=async()=>{result.textContent='提交中...';", "submitAll.onclick=async()=>{const invalid=Object.keys(previews).some(k=>!previews[k]?.length);if(invalid){result.textContent='请先预览需要上传的文件';return}result.textContent='提交中...';");
  fs.writeFileSync(file,s);
}
