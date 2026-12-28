import fs from 'fs';
for (const f of ['data-upload-final.html','data-upload-v9.html']) {
  let s=fs.readFileSync(f,'utf8');
  s=s.replace(/,\['category','4A\. 三级品类市场规模与市占','三级品类市场\/KM销售额、销量、市占和排名'\]/g,'');
  s=s.replace(/,\['vehicleShare','4B\. 三级车型市场规模与市占','三级车型市场\/KM销售额、销量、市占和排名'\]/g,'');
  fs.writeFileSync(f,s);
}
