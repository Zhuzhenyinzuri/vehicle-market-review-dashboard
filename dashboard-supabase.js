(function () {
  const config = window.SUPABASE_CONFIG;
  if (!config) return;
  const headers = { apikey: config.publishableKey, Authorization: `Bearer ${config.publishableKey}` };
  const text = value => String(value ?? '').trim();
  const number = value => Number(value) || 0;
  const money = value => '$' + number(value).toLocaleString('en-US', { maximumFractionDigits: 0 });
  const count = value => number(value).toLocaleString('en-US', { maximumFractionDigits: 0 });
  const pct = value => `${(number(value) * 100).toFixed(1)}%`;
  const VEHICLE_ORDER = ['polaris rzr', 'polaris ranger', 'polaris general', 'honda talon', 'honda pioneer', 'cfmoto uforce', 'cfmoto zforce'];
  const vehicleOrder = model => {
    const index = VEHICLE_ORDER.indexOf(text(model?.name).toLowerCase());
    return index === -1 ? VEHICLE_ORDER.length : index;
  };
  const routeIdFor = model => {
    const routes = typeof vehicles !== 'undefined' && Array.isArray(vehicles) ? vehicles : [];
    const route = routes.find(item => text(item.name).toLowerCase() === text(model?.name).toLowerCase());
    return route?.id || model?.id;
  };
  const monthOf = row => text(row?.data_month).slice(0, 7);
  const escapeHtml = value => text(value).replace(/[&<>'"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[char]));

  async function fetchAll(table, query) {
    const pageSize = 1000;
    const rows = [];
    for (let offset = 0; ; offset += pageSize) {
      const response = await fetch(`${config.url}/rest/v1/${table}?${query}&limit=${pageSize}&offset=${offset}`, { headers });
      if (!response.ok) throw new Error(`${table}: ${response.status}`);
      const page = await response.json();
      rows.push(...page);
      if (page.length < pageSize) return rows;
    }
  }

  async function fetchLatestMonth(table) {
    const response = await fetch(`${config.url}/rest/v1/${table}?select=data_month&order=data_month.desc&limit=1`, { headers });
    if (!response.ok) throw new Error(`${table}: ${response.status}`);
    const rows = await response.json();
    return monthOf(rows[0]);
  }

  function shiftMonth(month, offset) {
    const [year, monthNumber] = text(month).split('-').map(Number);
    if (!year || !monthNumber) return '';
    const date = new Date(Date.UTC(year, monthNumber - 1 + offset, 1));
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
  }

  function aggregate(rows, month, fieldMap) {
    const grouped = new Map();
    rows.filter(row => monthOf(row) === month).forEach(row => {
      const id = row.vehicle_id;
      const current = grouped.get(id) || { sales: 0, netSales: 0, units: 0, traffic: 0, adSpend: 0, refundAmount: 0, profit: 0, rows: 0 };
      current.sales += number(row[fieldMap.sales]);
      current.netSales += number(row[fieldMap.netSales]);
      current.units += number(row[fieldMap.units]);
      current.traffic += number(row[fieldMap.traffic]);
      current.adSpend += number(row[fieldMap.adSpend]);
      current.refundAmount += number(row[fieldMap.refundAmount]);
      current.profit += number(row[fieldMap.profit]);
      current.rows += 1;
      grouped.set(id, current);
    });
    return grouped;
  }

  function sumRows(rows, field) {
    return rows.reduce((sum, row) => sum + number(row[field]), 0);
  }

  function relevantBudgetRows(rows) {
    const vehicleRows = rows.filter(row => text(row.target_level).toLowerCase() === 'vehicle');
    return vehicleRows.length ? vehicleRows : rows;
  }

  function budgetTotals(rows, vehicleId, month, ytd) {
    const year = month.slice(0, 4);
    const matched = rows.filter(row => row.vehicle_id === vehicleId && (ytd
      ? monthOf(row).startsWith(year) && monthOf(row) <= month
      : monthOf(row) === month));
    const usable = relevantBudgetRows(matched);
    return { sales: sumRows(usable, 'sales_budget'), profit: sumRows(usable, 'profit_target') };
  }

  function rateChange(current, previous) {
    return previous > 0 ? pct(current / previous - 1) : '—';
  }

  let portfolioTrendMetric = 'sales';
  let portfolioTrendData = null;

  function renderPortfolioTrend(marketRows, kmRows) {
    const shell = document.querySelector('#marketCompetition .chart-shell');
    const svg = shell?.querySelector('svg');
    if (!shell || !svg) return;
    portfolioTrendData = { marketRows, kmRows };
    const months = [...new Set([...marketRows, ...kmRows].map(monthOf).filter(Boolean))].sort().slice(-12);
    const empty = shell.querySelector('.chart-empty');
    if (months.length < 2) {
      if (empty) empty.innerHTML = `<b>趋势数据不足</b><br>当前接入 ${months.length || 0} 个月数据，至少需要 2 个月数据后才能绘制对比图。`;
      return;
    }
    const metric = portfolioTrendMetric;
    const metricValue = (rows, month, source) => {
      const current = rows.filter(row => monthOf(row) === month);
      const salesField = source === 'market' ? 'market_sales' : 'sales';
      const unitsField = source === 'market' ? 'market_units' : 'units';
      if (metric === 'units') return current.reduce((total, row) => total + number(row[unitsField]), 0);
      const sales = current.reduce((total, row) => total + number(row[salesField]), 0);
      if (metric === 'asp') {
        const units = current.reduce((total, row) => total + number(row[unitsField]), 0);
        return units ? sales / units : 0;
      }
      return sales;
    };
    const marketSeries = months.map(month => metricValue(marketRows, month, 'market'));
    const kmSeries = months.map(month => metricValue(kmRows, month, 'km'));
    const formatValue = value => {
      if (metric === 'units') return Math.round(value).toLocaleString('en-US');
      if (metric === 'asp') return '$' + value.toLocaleString('en-US', { maximumFractionDigits: 1 });
      if (value >= 1000000) return '$' + (value / 1000000).toFixed(2) + 'M';
      if (value >= 1000) return '$' + Math.round(value / 1000) + 'K';
      return '$' + Math.round(value).toLocaleString('en-US');
    };
    const metricLabel = metric === 'units' ? '销量' : metric === 'asp' ? '客单价' : '销售额';
    const title = document.getElementById('portfolioTrendTitle');
    const note = document.getElementById('portfolioTrendNote');
    if (title) title.textContent = `市场与KEMIMOTO${metricLabel}趋势`;
    if (note) note.textContent = '按月份比较市场与 KEMIMOTO，节点直接标注数值';
    const width = 760;
    const height = 285;
    const left = 48;
    const right = 12;
    const top = 18;
    const bottom = 45;
    const plotWidth = width - left - right;
    const plotHeight = height - top - bottom;
    const baseline = top + plotHeight;
    const allValues = marketSeries.concat(kmSeries);
    const rawMin = Math.min(...allValues);
    const rawMax = Math.max(...allValues);
    const span = Math.max(rawMax - rawMin, 1);
    const scaleMin = Math.max(0, rawMin - span * 0.08);
    const scaleMax = rawMax + span * 0.08;
    const yFor = value => top + (1 - (value - scaleMin) / (scaleMax - scaleMin)) * plotHeight;
    const grid = [0, 0.25, 0.5, 0.75, 1].map(ratio => {
      const y = baseline - ratio * plotHeight;
      const value = scaleMin + (scaleMax - scaleMin) * ratio;
      return `<line class="chart-grid" x1="${left}" y1="${y.toFixed(1)}" x2="${(width - right).toFixed(1)}" y2="${y.toFixed(1)}"/><text class="chart-label" x="${left - 7}" y="${(y + 4).toFixed(1)}" text-anchor="end">${formatValue(value)}</text>`;
    }).join('');
    const xFor = index => left + index * plotWidth / Math.max(months.length - 1, 1);
    const points = series => series.map((value, index) => `${xFor(index).toFixed(1)},${yFor(value).toFixed(1)}`).join(' ');
    const labelY = value => Math.max(top + 11, Math.min(baseline - 5, yFor(value) - 8));
    const labelsAndPoints = months.map((month, index) => {
      const x = xFor(index);
      const marketY = yFor(marketSeries[index]);
      const kmY = yFor(kmSeries[index]);
      const monthLabel = `<text class="chart-label" x="${x.toFixed(1)}" y="${height - 18}" text-anchor="middle">${month.slice(2)}</text>`;
      return `${monthLabel}<circle cx="${x.toFixed(1)}" cy="${marketY.toFixed(1)}" r="3.4" fill="#3267d6"/><circle cx="${x.toFixed(1)}" cy="${kmY.toFixed(1)}" r="3.4" fill="#e38a00"/><text class="chart-value" x="${(x - 1).toFixed(1)}" y="${labelY(marketSeries[index]).toFixed(1)}" text-anchor="middle" fill="#3267d6">${formatValue(marketSeries[index])}</text><text class="chart-value" x="${(x + 1).toFixed(1)}" y="${labelY(kmSeries[index]).toFixed(1)}" text-anchor="middle" fill="#e38a00">${formatValue(kmSeries[index])}</text>`;
    }).join('');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-label', `市场与KEMIMOTO${metricLabel}趋势图，已接入${months.length}个月数据`);
    svg.innerHTML = `<line class="chart-axis" x1="${left}" y1="${top}" x2="${left}" y2="${baseline}"/><line class="chart-axis" x1="${left}" y1="${baseline}" x2="${width - right}" y2="${baseline}"/>${grid}<polyline points="${points(marketSeries)}" fill="none" stroke="#3267d6" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/><polyline points="${points(kmSeries)}" fill="none" stroke="#e38a00" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>${labelsAndPoints}`;
    if (empty) empty.remove();
  }

  function renderMarketTable(stats) {
    const body = document.getElementById('overviewMarketRows');
    if (!body) return;
    body.innerHTML = stats.map(({ model, market: m, km: k }) => {
      const salesShare = m.sales > 0 ? k.sales / m.sales : null;
      const unitShare = m.units > 0 ? k.units / m.units : null;
      const status = m.rows || k.rows ? '已接入' : '待补充';
      return `<tr data-open="${routeIdFor(model)}" data-name="${escapeHtml(model.name).toLowerCase()}"><td><b>${escapeHtml(model.name)}</b></td><td>${m.rows ? money(m.sales) : '待补充'}</td><td>${m.rows ? count(m.units) : '待补充'}</td><td>${k.rows ? money(k.sales) : '待补充'}</td><td>${k.rows ? count(k.units) : '待补充'}</td><td>${salesShare == null ? '待补充' : pct(salesShare)}</td><td>${unitShare == null ? '待补充' : pct(unitShare)}</td><td>${k.units ? money(k.sales / k.units) : '待补充'}</td><td><span class="status">${status}</span></td></tr>`;
    }).join('');
  }

  function renderQualityTable(stats, allKm, budgets, month, previousMonth) {
    const body = document.getElementById('overviewQualityRows');
    if (!body) return;
    const year = month.slice(0, 4);
    body.innerHTML = stats.map(({ model, km: current }) => {
      const previous = allKm.filter(row => row.vehicle_id === model.id && monthOf(row) === previousMonth);
      const previousSales = sumRows(previous, 'sales');
      const previousNetSales = sumRows(previous, 'net_sales');
      const previousProfit = sumRows(previous, 'profit');
      const previousAd = sumRows(previous, 'ad_spend');
      const previousRefund = sumRows(previous, 'refund_amount');
      const monthBudget = budgetTotals(budgets, model.id, month, false);
      const ytdBudget = budgetTotals(budgets, model.id, month, true);
      const ytdKm = allKm.filter(row => row.vehicle_id === model.id && monthOf(row).startsWith(year) && monthOf(row) <= month);
      const currentProfitRate = current.netSales ? current.profit / current.netSales : null;
      const previousProfitRate = previousNetSales ? previousProfit / previousNetSales : 0;
      const currentAdRate = current.netSales ? current.adSpend / current.netSales : null;
      const previousAdRate = previousNetSales ? previousAd / previousNetSales : 0;
      const currentRefundRate = current.sales ? current.refundAmount / current.sales : null;
      const previousRefundRate = previousSales ? previousRefund / previousSales : 0;
      const salesCompletion = monthBudget.sales ? pct(current.sales / monthBudget.sales) : '待补充';
      const salesYtdCompletion = ytdBudget.sales ? pct(sumRows(ytdKm, 'sales') / ytdBudget.sales) : '待补充';
      const profitCompletion = monthBudget.profit ? pct(current.profit / monthBudget.profit) : '待补充';
      const profitYtdCompletion = ytdBudget.profit ? pct(sumRows(ytdKm, 'profit') / ytdBudget.profit) : '待补充';
      const judgment = current.rows ? (currentProfitRate != null && currentProfitRate < 0 ? '利润为负' : '已接入') : '待补充';
      return `<tr data-open="${routeIdFor(model)}" data-name="${escapeHtml(model.name).toLowerCase()}"><td><b>${escapeHtml(model.name)}</b></td><td>${salesCompletion}</td><td>${salesYtdCompletion}</td><td>${profitCompletion}</td><td>${profitYtdCompletion}</td><td>${currentProfitRate == null ? '待补充' : pct(currentProfitRate)}</td><td>${currentProfitRate == null ? '—' : rateChange(currentProfitRate, previousProfitRate)}</td><td>${currentAdRate == null ? '待补充' : pct(currentAdRate)}</td><td>${currentAdRate == null ? '—' : rateChange(currentAdRate, previousAdRate)}</td><td>${currentRefundRate == null ? '待补充' : pct(currentRefundRate)}</td><td>${currentRefundRate == null ? '—' : rateChange(currentRefundRate, previousRefundRate)}</td><td><span class="status">${judgment}</span></td></tr>`;
    }).join('');
  }

  function renderVehicleCategoryShare(models, marketRows, month) {
    const body = document.getElementById('vehicleCategoryShareRows');
    if (!body) return;
    const currentRows = marketRows.filter(row => monthOf(row) === month);
    const groupBy = (rows, keyOf) => {
      const groups = new Map();
      rows.forEach(row => {
        const key = keyOf(row);
        if (!key) return;
        const item = groups.get(key) || { name: key, marketSales: 0, kmSales: 0 };
        item.marketSales += number(row.market_sales);
        item.kmSales += number(row.km_sales);
        groups.set(key, item);
      });
      return [...groups.values()];
    };
    const rankGroups = groups => groups.sort((a, b) => (b.kmSales - a.kmSales) || (b.marketSales - a.marketSales));
    const submodelName = row => [text(row.vehicle_level), text(row.model_year)].filter(Boolean).join(' / ');
    body.innerHTML = models.map(model => {
      const rows = currentRows.filter(row => row.vehicle_id === model.id);
      const submodels = rankGroups(groupBy(rows, submodelName));
      const categories = rankGroups(groupBy(rows, row => text(row.category_name) || text(row.category_level)));
      const topSubmodel = submodels[0];
      const topCategory = categories[0];
      const topSales = topSubmodel?.kmSales || topSubmodel?.marketSales || 0;
      const topMarketSales = topSubmodel?.marketSales || 0;
      const share = topMarketSales > 0 && topSubmodel?.kmSales > 0 ? topSubmodel.kmSales / topMarketSales : null;
      const status = topSubmodel || topCategory ? '已接入' : '待补充';
      const routeId = routeIdFor(model);
      const link = (label, focus) => label
        ? `<button type="button" class="table-link" data-open="${routeId}" data-focus-vehicle-name="${escapeHtml(model.name)}" data-focus-${focus}="${escapeHtml(label)}">${escapeHtml(label)}</button>`
        : '<span class="placeholder">待补充</span>';
      return `<tr data-open="${routeId}" data-name="${escapeHtml(model.name).toLowerCase()}" data-vehicle-id="${model.id}"><td><b>${escapeHtml(model.name)}</b></td><td>${link(topSubmodel?.name, 'submodel')}</td><td>${link(topCategory?.name, 'category')}</td><td>${topSales ? money(topSales) : '待补充'}</td><td>${share == null ? '待补充' : pct(share)}</td><td><span class="status">${status}</span></td></tr>`;
    }).join('');
  }

  document.addEventListener('click', event => {
    const open = event.target.closest('[data-open]');
    if (open && (open.dataset.focusSubmodel || open.dataset.focusCategory)) {
      window.__vehicleFocus = {
        vehicleId: open.dataset.open,
        vehicleName: open.dataset.focusVehicleName || open.closest('tr')?.dataset.name || '',
        submodel: open.dataset.focusSubmodel || '',
        category: open.dataset.focusCategory || ''
      };
    }
    const button = event.target.closest('[data-portfolio-trend-metric]');
    if (!button) return;
    portfolioTrendMetric = button.dataset.portfolioTrendMetric || 'sales';
    document.querySelectorAll('[data-portfolio-trend-metric]').forEach(item => item.classList.toggle('active', item === button));
    if (portfolioTrendData) renderPortfolioTrend(portfolioTrendData.marketRows, portfolioTrendData.kmRows);
  });
  async function load() {
    const latestResults = await Promise.allSettled([
      fetchLatestMonth('market_data'),
      fetchLatestMonth('km_monthly_data'),
      fetchLatestMonth('budget_targets')
    ]);
    const latestMonths = latestResults
      .filter(result => result.status === 'fulfilled' && result.value)
      .map(result => result.value)
      .sort();
    const latestMonth = latestMonths[latestMonths.length - 1] || '';
    const startMonth = shiftMonth(latestMonth, -12);
    const monthFilter = startMonth ? `&data_month=gte.${startMonth}-01` : '';
    const results = await Promise.allSettled([
      fetchAll('vehicle_models', 'select=id,name,brand&is_active=eq.true&order=name'),
      fetchAll('market_data', `select=vehicle_id,data_month,market_sales,market_units,km_sales,km_units,vehicle_level,model_year,category_level,category_name,brand,asin${monthFilter}`),
      fetchAll('km_monthly_data', `select=vehicle_id,data_month,sales,units,traffic,ad_spend,refund_amount,profit${monthFilter}`),
      fetchAll('budget_targets', `select=vehicle_id,data_month,sales_budget,profit_target,target_level,sku${monthFilter}`)
    ]);
    const get = index => results[index].status === 'fulfilled' ? results[index].value : [];
    const dbModels = get(0).slice().sort((a, b) => vehicleOrder(a) - vehicleOrder(b));
    if (dbModels.length && typeof window.setVehicleRegistry === 'function') window.setVehicleRegistry(dbModels);
    const models = typeof window.getVehicleRegistryModels === 'function'
      ? window.getVehicleRegistryModels()
      : dbModels;
    const market = get(1);
    const km = get(2);
    const budgets = get(3);
    const months = [...new Set([...market, ...km, ...budgets].map(monthOf).filter(Boolean))].sort().reverse();
    const month = months[0];
    if (!month || !models.length) return;
    const previousMonth = months.find(value => value < month) || '';
    const marketById = aggregate(market, month, { sales: 'market_sales', netSales: '', units: 'market_units', traffic: '', adSpend: '', refundAmount: '', profit: '' });
    const kmById = aggregate(km, month, { sales: 'sales', netSales: 'net_sales', units: 'units', traffic: 'traffic', adSpend: 'ad_spend', refundAmount: 'refund_amount', profit: 'profit' });
    const stats = models.map(model => ({
      model,
      market: marketById.get(model.id) || { sales: 0, units: 0, rows: 0 },
      km: kmById.get(model.id) || { sales: 0, units: 0, rows: 0, traffic: 0, adSpend: 0, refundAmount: 0, profit: 0 }
    }));
    const totalMarket = stats.reduce((sum, row) => sum + row.market.sales, 0);
    const totalKm = stats.reduce((sum, row) => sum + row.km.sales, 0);
    const totalMarketUnits = stats.reduce((sum, row) => sum + row.market.units, 0);
    const totalKmUnits = stats.reduce((sum, row) => sum + row.km.units, 0);
    const previousMarket = aggregate(market, previousMonth, { sales: 'market_sales', netSales: '', units: 'market_units', traffic: '', adSpend: '', refundAmount: '', profit: '' });
    const previousKm = aggregate(km, previousMonth, { sales: 'sales', netSales: 'net_sales', units: 'units', traffic: 'traffic', adSpend: 'ad_spend', refundAmount: 'refund_amount', profit: 'profit' });
    const previousMarketSales = [...previousMarket.values()].reduce((sum, row) => sum + row.sales, 0);
    const previousMarketUnits = [...previousMarket.values()].reduce((sum, row) => sum + row.units, 0);
    const previousKmSales = [...previousKm.values()].reduce((sum, row) => sum + row.sales, 0);
    const previousKmUnits = [...previousKm.values()].reduce((sum, row) => sum + row.units, 0);
    const currentSalesShare = totalMarket ? totalKm / totalMarket : 0;
    const previousSalesShare = previousMarketSales ? previousKmSales / previousMarketSales : 0;
    const currentUnitShare = totalMarketUnits ? totalKmUnits / totalMarketUnits : 0;
    const previousUnitShare = previousMarketUnits ? previousKmUnits / previousMarketUnits : 0;
    const currentAsp = totalKmUnits ? totalKm / totalKmUnits : 0;
    const previousAsp = previousKmUnits ? previousKmSales / previousKmUnits : 0;
    const values = [
      money(totalMarket), count(totalMarketUnits), money(totalKm), count(totalKmUnits),
      totalMarket ? pct(totalKm / totalMarket) : '待补充',
      totalMarketUnits ? pct(totalKmUnits / totalMarketUnits) : '待补充',
      totalKmUnits ? money(totalKm / totalKmUnits) : '待补充'
    ];
    document.querySelectorAll('#homePage .metric-card .metric-value').forEach((element, index) => {
      if (values[index] !== undefined) element.textContent = values[index];
    });
    const changes = [
      rateChange(totalMarket, previousMarketSales),
      rateChange(totalMarketUnits, previousMarketUnits),
      rateChange(totalKm, previousKmSales),
      rateChange(totalKmUnits, previousKmUnits),
      rateChange(currentSalesShare, previousSalesShare),
      rateChange(currentUnitShare, previousUnitShare),
      rateChange(currentAsp, previousAsp)
    ];
    document.querySelectorAll('#homePage .metric-card .metric-compare').forEach((element, index) => {
      if (changes[index] !== undefined) element.textContent = `环比：${changes[index]}`;
    });
    const monthSelect = document.querySelector('#homePage .controls select');
    if (monthSelect && months.length) {
      monthSelect.innerHTML = months.map(value => `<option value="${value}">${value.slice(0, 4)}年${Number(value.slice(5, 7))}月</option>`).join('');
      monthSelect.value = month;
    }
    renderMarketTable(stats);
    renderQualityTable(stats, km, budgets, month, previousMonth);
    renderVehicleCategoryShare(models, market, month);
    renderPortfolioTrend(market, km);
    const homeSub = document.querySelector('#homePage .top .sub');
    if (homeSub) homeSub.textContent = `当前已接入 ${stats.filter(row => row.market.rows || row.km.rows).length} 个车型的市场与KM经营数据，点击车型可进入详情页。`;

    const totalTraffic = stats.reduce((sum, row) => sum + row.km.traffic, 0);
    const totalAdSpend = stats.reduce((sum, row) => sum + row.km.adSpend, 0);
    const totalRefund = stats.reduce((sum, row) => sum + row.km.refundAmount, 0);
    const totalProfit = stats.reduce((sum, row) => sum + row.km.profit, 0);
    const internalValues = [
      budgets.length ? '已接入' : '待补充',
      budgets.length ? '已接入' : '待补充',
      totalKm ? pct(totalProfit / totalKm) : '待补充',
      totalKm ? pct(totalAdSpend / totalKm) : '待补充',
      totalKm ? pct(totalRefund / totalKm) : '待补充'
    ];
    document.querySelectorAll('#kmInternal .metric-card .metric-value').forEach((element, index) => {
      if (internalValues[index] !== undefined) element.textContent = internalValues[index];
    });
    console.info('[dashboard] overview updated', { month, models: models.length, marketRows: market.length, kmRows: km.length });
  }

  load().catch(error => console.error('[dashboard] overview load failed', error));
  window.addEventListener('load', () => setTimeout(() => load().catch(error => console.error('[dashboard] overview reload failed', error)), 700));
})();
