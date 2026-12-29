import fs from 'fs';
for (const f of ['data-upload-final.html','data-upload-v9.html']) {
  let s=fs.readFileSync(f,'utf8');
  if(!s.includes('upload-market-parser.js')) s=s.replace('<script src="supabase-config.js"></script>','<script src="upload-market-parser.js?v=2"></script><script src="supabase-config.js"></script>');
  const old="const rows=XLSX.utils.sheet_to_json(ws,{defval:null});const keys=Object.keys(rows[0]||{});";
  const neu="const parsed=k==='market'&&window.parseMarketWorkbook?window.parseMarketWorkbook(wb,month.value):null;const rows=parsed?.rows?.length?parsed.rows:XLSX.utils.sheet_to_json(ws,{defval:null});const keys=Object.keys(rows[0]||{});";
  s=s.replace(old,neu); fs.writeFileSync(f,s);
}
