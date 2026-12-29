window.parseMarketWorkbook = function (wb, selectedMonth) {
  const normalize = value => String(value ?? '')
    .replace(/^\uFEFF/, '')
    .replace(/[\s_$（）()\[\]{}:：\-]/g, '')
    .toLowerCase();
  const findColumn = (keys, aliases) => {
    const wanted = aliases.map(normalize);
    return keys.find(key => wanted.includes(normalize(key))) || null;
  };
  const pick = (row, aliases) => {
    const key = findColumn(Object.keys(row || {}), aliases);
    return key ? row[key] : null;
  };
  const toNumber = value => {
    if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
    const raw = String(value ?? '').trim();
    if (!raw) return 0;
    const negative = /^\(.*\)$/.test(raw);
    const cleaned = raw.replace(/[($,，\s]/g, '').replace(/\)$/g, '').replace(/%$/g, '');
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? (negative ? -parsed : parsed) : 0;
  };
  const asinAliases = ['ASIN', 'asin', '$ASIN', '父ASIN', '子ASIN', 'ASIN编号'];
  const pickAsin = row => {
    const exact = Object.keys(row || {}).find(key => String(key).trim() === 'ASIN');
    return exact ? row[exact] : pick(row, asinAliases);
  };
  const brandAliases = ['品牌', 'Brand', 'brand', '品牌名称'];
  const read = name => name ? XLSX.utils.sheet_to_json(wb.Sheets[name], { defval: null }) : [];
  const salesSheet = wb.SheetNames.find(name => name.includes('市场销售额'));
  const unitsSheet = wb.SheetNames.find(name => name.includes('市场销量'));
  const fallbackSheet = wb.SheetNames.find(name => {
    const rows = read(name);
    const keys = Object.keys(rows[0] || {});
    return findColumn(keys, asinAliases) && findColumn(keys, brandAliases);
  });
  const sales = read(salesSheet || fallbackSheet);
  const units = read(unitsSheet);
  const monthColumn = (row, type) => {
    const keys = Object.keys(row || {});
    const monthKeys = keys.filter(key => String(key).replace(/\s/g, '').includes(selectedMonth));
    return monthKeys.find(key => type === 'sales' ? String(key).includes('$') : !String(key).includes('$'))
      || monthKeys[0]
      || null;
  };
  const map = new Map();
  const mergeRow = (row, type) => {
    const asin = String(pickAsin(row) ?? '').trim();
    if (!asin) return;
    const current = map.get(asin) || { asin, brand: null, market_sales: 0, market_units: 0 };
    const brand = pick(row, brandAliases);
    if (brand != null && String(brand).trim()) current.brand = String(brand).trim();
    const vehicleLevel = pick(row, ['二级车型', '三级车型', '车型', 'Vehicle Level', 'Vehicle']);
    const category = pick(row, ['三级品类', '品类', 'Category', 'category_name']);
    if (vehicleLevel != null && current.vehicle_level == null) current.vehicle_level = vehicleLevel;
    if (category != null && current.category_name == null) current.category_name = category;
    const monthKey = monthColumn(row, type);
    if (monthKey) current[type === 'sales' ? 'market_sales' : 'market_units'] = toNumber(row[monthKey]);
    map.set(asin, current);
  };
  sales.forEach(row => mergeRow(row, 'sales'));
  units.forEach(row => mergeRow(row, 'units'));
  return {
    rows: [...map.values()],
    sheets: [salesSheet || fallbackSheet, unitsSheet].filter(Boolean)
  };
};
