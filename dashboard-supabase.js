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

  function aggregate(rows, month, fieldMap) {
    const grouped = new Map();
    rows.filter(row => monthOf(row) === month).forEach(row => {
      const id = row.vehicle_id;
      const current = grouped.get(id) || { sales: 0, units: 0, traffic: 0, adSpend: 0, refundAmount: 0, profit: 0, rows: 0 };
      current.sales += number(row[fieldMap.sales]);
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

  function renderPortfolioTrend(marketRows, kmRows) {
    const shell = document.querySelector('#marketCompetition .chart-shell');
    if (!shell) return;
    const months = [...new Set([...marketRows, ...kmRows].map(monthOf).filter(Boolean))].sort().slice(-12);
    if (months.length < 2) return;
    const sumAt = (rows, month, field) => rows
      .filter(row => monthOf(row) === month)
      .reduce((total, row) => total + number(row[field]), 0);
    const marketSeries = months.map(month => sumAt(marketRows, month, 'market_sales'));
    const kmSeries = months.map(month => sumAt(kmRows, month, 'sales'));
    const shareSeries = months.map((month, index) => marketSeries[index] ? kmSeries[index] / marketSeries[index] : 0);
    const maxSales = Math.max(...marketSeries, ...kmSeries, 1);
    const x = index => 58 + (672 * index / Math.max(months.length - 1, 1));
    const y = value => 242 - (200 * value / maxSales);
    const shareY = value => 242 - (200 * Math.min(Math.max(value, 0), 1));
    const points = (series, yFn) => series.map((value, index) => `${x(index).toFixed(1)},${yFn(value).toFixed(1)}`).join(' ');
    const labels = months.map((month, index) => `<text class="chart-label" x="${x(index).toFixed(1)}" y="263" text-anchor="middle">${month.slice(5)}</text>`).join('');
    const grids = [60, 105, 150, 195].map(gridY => `<line class="chart-grid" x1="58" y1="${gridY}" x2="730" y2="${gridY}"/>`).join('');
    const svg = shell.querySelector('svg');
    svg.setAttribute('aria-label', `总览近${months.length}个月市场与KM趋势图`);
    svg.innerHTML = `<line class="chart-axis" x1="58" y1="24" x2="58" y2="242"/><line class="chart-axis" x1="58" y1="242" x2="730" y2="242"/>${grids}${labels}<polyline points="${points(marketSeries, y)}" fill="none" stroke="#9fb8ee" stroke-width="2.5"/><polyline points="${points(kmSeries, y)}" fill="none" stroke="#3267d6" stroke-width="2.5"/><polyline points="${points(shareSeries, shareY)}" fill="none" stroke="#0b946d" stroke-width="2.5"/>`;
    shell.querySelector('.chart-empty')?.remove();
  }

  function renderMarketTable(stats) {
    const body = document.getElementById('overviewMarketRows');
    if (!body) return;
    body.innerHTML = stats.map(({ model, market: m, km: k }) => {
      const salesShare = m.sales > 0 ? k.sales / m.sales : null;
      const unitShare = m.units > 0 ? k.units / m.units : null;
      const status = m.rows || k.rows ? '已接入' : '待补充';
      return `<tr data-open="${model.id}" data-name="${escapeHtml(model.name).toLowerCase()}"><td><b>${escapeHtml(model.name)}</b></td><td>${m.rows ? money(m.sales) : '待补充'}</td><td>${m.rows ? count(m.units) : '待补充'}</td><td>${k.rows ? money(k.sales) : '待补充'}</td><td>${k.rows ? count(k.units) : '待补充'}</td><td>${salesShare == null ? '待补充' : pct(salesShare)}</td><td>${unitShare == null ? '待补充' : pct(unitShare)}</td><td>${k.units ? money(k.sales / k.units) : '待补充'}</td><td><span class="status">${status}</span></td></tr>`;
    }).join('');
  }

  function renderQualityTable(stats, allKm, budgets, month, previousMonth) {
    const body = document.getElementById('overviewQualityRows');
    if (!body) return;
    const year = month.slice(0, 4);
    body.innerHTML = stats.map(({ model, km: current }) => {
      const previous = allKm.filter(row => row.vehicle_id === model.id && monthOf(row) === previousMonth);
      const previousSales = sumRows(previous, 'sales');
      const previousProfit = sumRows(previous, 'profit');
      const previousAd = sumRows(previous, 'ad_spend');
      const previousRefund = sumRows(previous, 'refund_amount');
      const monthBudget = budgetTotals(budgets, model.id, month, false);
      const ytdBudget = budgetTotals(budgets, model.id, month, true);
      const ytdKm = allKm.filter(row => row.vehicle_id === model.id && monthOf(row).startsWith(year) && monthOf(row) <= month);
      const currentProfitRate = current.sales ? current.profit / current.sales : null;
      const previousProfitRate = previousSales ? previousProfit / previousSales : 0;
      const currentAdRate = current.sales ? current.adSpend / current.sales : null;
      const previousAdRate = previousSales ? previousAd / previousSales : 0;
      const currentRefundRate = current.sales ? current.refundAmount / current.sales : null;
      const previousRefundRate = previousSales ? previousRefund / previousSales : 0;
      const salesCompletion = monthBudget.sales ? pct(current.sales / monthBudget.sales) : '待补充';
      const salesYtdCompletion = ytdBudget.sales ? pct(sumRows(ytdKm, 'sales') / ytdBudget.sales) : '待补充';
      const profitCompletion = monthBudget.profit ? pct(current.profit / monthBudget.profit) : '待补充';
      const profitYtdCompletion = ytdBudget.profit ? pct(sumRows(ytdKm, 'profit') / ytdBudget.profit) : '待补充';
      const judgment = current.rows ? (currentProfitRate != null && currentProfitRate < 0 ? '利润为负' : '已接入') : '待补充';
      return `<tr data-open="${model.id}" data-name="${escapeHtml(model.name).toLowerCase()}"><td><b>${escapeHtml(model.name)}</b></td><td>${salesCompletion}</td><td>${salesYtdCompletion}</td><td>${profitCompletion}</td><td>${profitYtdCompletion}</td><td>${currentProfitRate == null ? '待补充' : pct(currentProfitRate)}</td><td>${currentProfitRate == null ? '—' : rateChange(currentProfitRate, previousProfitRate)}</td><td>${currentAdRate == null ? '待补充' : pct(currentAdRate)}</td><td>${currentAdRate == null ? '—' : rateChange(currentAdRate, previousAdRate)}</td><td>${currentRefundRate == null ? '待补充' : pct(currentRefundRate)}</td><td>${currentRefundRate == null ? '—' : rateChange(currentRefundRate, previousRefundRate)}</td><td><span class="status">${judgment}</span></td></tr>`;
    }).join('');
  }

  async function load() {
    const results = await Promise.allSettled([
      fetchAll('vehicle_models', 'select=id,name,brand&is_active=eq.true&order=name'),
      fetchAll('market_data', 'select=vehicle_id,data_month,market_sales,market_units'),
      fetchAll('km_monthly_data', 'select=vehicle_id,data_month,sales,units,traffic,ad_spend,refund_amount,profit'),
      fetchAll('budget_targets', 'select=vehicle_id,data_month,sales_budget,profit_target,target_level,sku')
    ]);
    const get = index => results[index].status === 'fulfilled' ? results[index].value : [];
    const models = get(0).slice().sort((a, b) => vehicleOrder(a) - vehicleOrder(b));
    const market = get(1);
    const km = get(2);
    const budgets = get(3);
    const months = [...new Set([...market, ...km, ...budgets].map(monthOf).filter(Boolean))].sort().reverse();
    const month = months[0];
    if (!month || !models.length) return;
    const previousMonth = months.find(value => value < month) || '';
    const marketById = aggregate(market, month, { sales: 'market_sales', units: 'market_units', traffic: '', adSpend: '', refundAmount: '', profit: '' });
    const kmById = aggregate(km, month, { sales: 'sales', units: 'units', traffic: 'traffic', adSpend: 'ad_spend', refundAmount: 'refund_amount', profit: 'profit' });
    const stats = models.map(model => ({
      model,
      market: marketById.get(model.id) || { sales: 0, units: 0, rows: 0 },
      km: kmById.get(model.id) || { sales: 0, units: 0, rows: 0, traffic: 0, adSpend: 0, refundAmount: 0, profit: 0 }
    }));
    const totalMarket = stats.reduce((sum, row) => sum + row.market.sales, 0);
    const totalKm = stats.reduce((sum, row) => sum + row.km.sales, 0);
    const totalMarketUnits = stats.reduce((sum, row) => sum + row.market.units, 0);
    const totalKmUnits = stats.reduce((sum, row) => sum + row.km.units, 0);
    const previousMarket = aggregate(market, previousMonth, { sales: 'market_sales', units: 'market_units', traffic: '', adSpend: '', refundAmount: '', profit: '' });
    const previousKm = aggregate(km, previousMonth, { sales: 'sales', units: 'units', traffic: 'traffic', adSpend: 'ad_spend', refundAmount: 'refund_amount', profit: 'profit' });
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
