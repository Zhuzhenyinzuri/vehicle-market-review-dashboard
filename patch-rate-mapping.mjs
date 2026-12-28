import fs from 'fs';
for (const f of ['data-upload-final.html','data-upload-v9.html']) {
  let s=fs.readFileSync(f,'utf8');
  const needle='"conversion_rate":["转化率","Conversion Rate","conversion_rate"]';
  const repl=needle+',"ad_rate":["总费比(%)","总费比","广告费率","广告费比","ad_rate"],"acos":["ACOS(%)","ACOS","acos"],"ad_sales_ratio":["广告占比(%)","广告占比","ad_sales_ratio"]';
  s=s.replace(needle,repl);
  fs.writeFileSync(f,s);
}
