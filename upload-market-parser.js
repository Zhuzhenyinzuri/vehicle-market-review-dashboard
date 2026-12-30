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
  const monthKey = value => {
    const text = String(value ?? '').trim();
    const match = text.match(/(20\d{2})\s*[-/.年]\s*(\d{1,2})/);
    if (!match) return null;
    return `${match[1]}-${String(match[2]).padStart(2, '0')}`;
  };
  const asinAliases = ['ASIN', 'asin', '$ASIN', '父ASIN', '子ASIN', 'ASIN编号'];
  const pickAsin = row => {
    const exact = Object.keys(row || {}).find(key => String(key).trim() === 'ASIN');
    return exact ? row[exact] : pick(row, asinAliases);
  };
  const brandAliases = ['品牌', 'Brand', 'brand', '品牌名称'];
  const read = name => name ? XLSX.utils.sheet_to_json(wb.Sheets[name], { defval: null }) : [];
  const salesSheet = wb.SheetNames.find(name => name.includes('销售额'));
  const unitsSheet = wb.SheetNames.find(name => name.includes('销量'));
  const fallbackSheet = wb.SheetNames.find(name => {
    const rows = read(name);
    const keys = Object.keys(rows[0] || {});
    return findColumn(keys, asinAliases) && findColumn(keys, brandAliases);
  });
  const sales = read(salesSheet || fallbackSheet);
  const units = read(unitsSheet);
  const monthColumns = (row, type) => Object.keys(row || {})
    .map(key => ({ key, month: monthKey(key) }))
    .filter(item => item.month && (type !== 'sales' || String(item.key).includes('$')) && (type !== 'units' || !String(item.key).includes('$')));
  const monthlyMap = new Map();
  const mergeRow = (row, type) => {
    const asin = String(pickAsin(row) ?? '').trim();
    if (!asin) return;
    const columns = monthColumns(row, type);
    if (!columns.length) return;
    const brand = pick(row, brandAliases);
    const vehicleLevel = pick(row, ['二级车型', '三级车型', '车型', 'Vehicle Level', 'Vehicle']);
    const modelYear = pick(row, ['年款', '年份', 'Model Year', 'model_year']);
    const categoryLevel = pick(row, ['品类层级', 'Category Level', 'category_level']);
    const category = pick(row, ['三级品类', '品类', 'Category', 'category_name']);
    const priceBand = pick(row, ['价格段', '价格区间', '价格带', 'Price Band', 'Price Range', 'price_band', 'price_range', 'price_segment']);
    columns.forEach(({ key, month }) => {
      const mapKey = `${asin}@@${month}`;
      const current = monthlyMap.get(mapKey) || {
        data_month: `${month}-01`, asin, brand: null, market_sales: 0, market_units: 0
      };
      if (brand != null && String(brand).trim()) current.brand = String(brand).trim();
      if (vehicleLevel != null && current.vehicle_level == null) current.vehicle_level = vehicleLevel;
      if (modelYear != null && current.model_year == null) current.model_year = modelYear;
      if (categoryLevel != null && current.category_level == null) current.category_level = categoryLevel;
      if (category != null && current.category_name == null) current.category_name = category;
      if (priceBand != null && current.price_band == null) current.price_band = String(priceBand).trim();
      current[type === 'sales' ? 'market_sales' : 'market_units'] = toNumber(row[key]);
      monthlyMap.set(mapKey, current);
    });
  };
  sales.forEach(row => mergeRow(row, 'sales'));
  units.forEach(row => mergeRow(row, 'units'));
  const monthlyRows = [...monthlyMap.values()];
  const selected = monthKey(selectedMonth) || selectedMonth;
  const rows = monthlyRows
    .filter(row => String(row.data_month).slice(0, 7) === selected)
    .map(row => ({ ...row }));
  return {
    rows,
    monthlyRows,
    months: [...new Set(monthlyRows.map(row => String(row.data_month).slice(0, 7)))].sort(),
    sheets: [salesSheet || fallbackSheet, unitsSheet].filter(Boolean)
  };
};

