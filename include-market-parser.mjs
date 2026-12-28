import fs from 'fs';
for (const f of ['data-upload-final.html','data-upload-v9.html']) {
  let s=fs.readFileSync(f,'utf8');
  if(!s.includes('upload-market-parser.js')) s=s.replace('<script src="supabase-config.js"></script>','<script src="upload-market-parser.js?v=1"></script><script src="supabase-config.js"></script>');
  const old="const wb=XLSX.read(await f.arrayBuffer(),{type:'array'}),ws=wb.Sheets[wb.SheetNames[0]];const rows=XLSX.utils.sheet_to_json(ws,{defval:null});";
  const neu="const wb=XLSX.read(await f.arrayBuffer(),{type:'array'}),ws=wb.Sheets[wb.SheetNames[0]];const parsed=(k==='market'&&window.parseMarketWorkbook)?window.parseMarketWorkbook(wb,month.value):{rows:XLSX.utils.sheet_to_json(ws,{defval:null}),sheets:[]};const rows=parsed.rows;";
  s=s.replace(old,neu); fs.writeFileSync(f,s);
}
