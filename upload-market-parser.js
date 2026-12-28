window.parseMarketWorkbook = function (wb, selectedMonth) {
  const salesSheet = wb.SheetNames.find(n => n.includes('市场销售额'));
  const unitsSheet = wb.SheetNames.find(n => n.includes('市场销量'));
  if (!salesSheet && !unitsSheet) return { rows: [], sheets: [] };
  const read = name => name ? XLSX.utils.sheet_to_json(wb.Sheets[name], { defval: null }) : [];
  const sales = read(salesSheet), units = read(unitsSheet);
  const monthCol = (row, type) => {
    const keys = Object.keys(row || {});
    return keys.find(k => String(k).replace(/\s/g, '').includes(selectedMonth) && (type === 'sales' ? String(k).includes('$') : !String(k).includes('$'))) || keys.find(k => String(k).includes(selectedMonth));
  };
  const key = r => String(r.ASIN || r.asin || '').trim();
  const map = new Map();
  for (const r of sales) { const k=key(r); if(k) map.set(k,{...r,market_sales:Number(r[monthCol(r,'sales')]||0),market_units:0}); }
  for (const r of units) { const k=key(r); if(!k) continue; const out=map.get(k)||{...r,market_sales:0,market_units:0}; out.market_units=Number(r[monthCol(r,'units')]||0); out['三级车型']=out['三级车型']||r['三级车型']; out['品类']=out['品类']||r['品类']; map.set(k,out); }
  return { rows:[...map.values()], sheets:[salesSheet,unitsSheet].filter(Boolean) };
};
