window.parseMarketWorkbook = function (wb, selectedMonth) {
  const rows = [];
  const sheets = [];
  for (const name of wb.SheetNames) {
    const isSales = name.includes('市场销售额');
    const isUnits = name.includes('市场销量');
    if (!isSales && !isUnits) continue;
    const data = XLSX.utils.sheet_to_json(wb.Sheets[name], { defval: null });
    const keys = Object.keys(data[0] || {});
    const col = keys.find(k => String(k).includes(selectedMonth));
    for (const row of data) rows.push({ ...row, market_sales: isSales ? Number(row[col] || 0) : null, market_units: isUnits ? Number(row[col] || 0) : null, _source_sheet: name, _source_month: col || selectedMonth });
    sheets.push(name);
  }
  return { rows, sheets };
};
