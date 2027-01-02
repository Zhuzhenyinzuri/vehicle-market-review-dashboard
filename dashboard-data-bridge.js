(() => {
  const config = window.SUPABASE_CONFIG;
  if (!config) return;

  const state = { loading: false, lastKey: '', timer: null, lastData: null, vehicleId: '', trendMetric: 'sales', brandPeriod: 'mom', searchPeriod: 'mom', categoryPeriod: 'mom', categoryVehicleLevel: '', refundCategory: '', submodelDimension: 'vehicle', submodelPeriod: 'mom', detailSubmodel: '', detailCategory: '', loadAttempts: 0 };
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
  const text = value => String(value ?? '').trim();
  const number = value => Number(value) || 0;
  const money = value => '$' + number(value).toLocaleString('en-US', { maximumFractionDigits: 0 });
  const count = value => number(value).toLocaleString('en-US', { maximumFractionDigits: 0 });
  const percent = value => (number(value) * 100).toFixed(1) + '%';
  const monthOf = row => text(row?.data_month).slice(0, 7);
  const rowsAtMonth = (rows, month) => rows.filter(row => !month || monthOf(row) === month);
  const latestMonth = groups => groups.flat().map(monthOf).filter(Boolean).sort().at(-1) || '';
  const sum = (rows, field) => rows.reduce((total, row) => total + number(row[field]), 0);
  const rateNumber = value => {
    const raw = number(value);
    return raw > 1 ? raw / 100 : raw;
  };
  const weightedRate = (rows, rateField, weightField) => {
    const totalWeight = sum(rows, weightField);
    if (!totalWeight) return null;
    const weightedTotal = rows.reduce((total, row) => total + rateNumber(row[rateField]) * number(row[weightField]), 0);
    return weightedTotal / totalWeight;
  };
  const uniqueCount = (rows, field) => new Set(rows.map(row => text(row[field])).filter(Boolean)).size;

  function renderLoadingState(message = '正在读取车型数据，请稍候…') {
    const summary = document.getElementById('marketOverviewSummary');
    if (summary && !state.lastData) summary.textContent = message;
    const brandSummary = document.getElementById('brandCompetitionSummary');
    if (brandSummary && !state.lastData) brandSummary.textContent = message;
    const brandRows = document.getElementById('brandCompetitionRows');
    if (brandRows && !state.lastData) brandRows.innerHTML = '<tr><td colspan="12" class="placeholder">正在读取市场品牌数据…</td></tr>';
    const budgetSection = headingSection(document.getElementById('tab-overview'), '3. 预算达成与经营质量');
    const budgetBody = budgetSection?.querySelector('tbody');
    if (budgetBody && !state.lastData) budgetBody.innerHTML = '<tr><td colspan="11" class="placeholder">正在读取预算与经营数据…</td></tr>';
    const traffic = document.getElementById('trafficSummary');
    if (traffic && !state.lastData) traffic.innerHTML = '<div class="card kpi"><div class="label">流量</div><div class="value">加载中</div><div class="compare"><span class="compare-label">环比：</span><span>正在读取数据…</span></div></div><div class="card kpi"><div class="label">转化率</div><div class="value">加载中</div><div class="compare"><span class="compare-label">环比：</span><span>正在读取数据…</span></div></div><div class="card kpi"><div class="label">广告花费</div><div class="value">加载中</div><div class="compare"><span class="compare-label">环比：</span><span>正在读取数据…</span></div></div><div class="card kpi"><div class="label">广告费率</div><div class="value">加载中</div><div class="compare"><span class="compare-label">环比：</span><span>正在读取数据…</span></div></div>';
  }

  // 2B uploads are append-only in older database versions. Rows written by one
  // upload share the same created_at timestamp, so keep the newest complete
  // batch for each month and ignore stale duplicate batches. If the newest
  // batch is obviously larger than the market total, fall back to the newest
  // batch that is within a reasonable range.
  function latestKmBatchRows(rows, marketRows) {
    const output = [];
    const months = [...new Set(rows.map(monthOf).filter(Boolean))];
    months.forEach(month => {
      const current = rowsAtMonth(rows, month);
      const batches = new Map();
      current.forEach(row => {
        // Older rows may not have created_at. They still belong to one legacy
        // upload batch and must not be split into one batch per row.
        const key = text(row.created_at) || 'legacy';
        const batch = batches.get(key) || [];
        batch.push(row);
        batches.set(key, batch);
      });
      const ordered = [...batches.entries()].sort((a, b) => {
        const aTime = Date.parse(a[0]);
        const bTime = Date.parse(b[0]);
        if (Number.isFinite(aTime) && Number.isFinite(bTime)) return bTime - aTime;
        if (Number.isFinite(aTime)) return -1;
        if (Number.isFinite(bTime)) return 1;
        return String(b[0]).localeCompare(String(a[0]));
      });
      const marketSales = sum(rowsAtMonth(marketRows, month), 'market_sales');
      const selected = ordered.find(([, batch]) => {
        if (!marketSales) return true;
        const sales = sum(batch, 'sales');
        return sales <= marketSales * 1.2;
      }) || ordered[0];
      if (selected) output.push(...selected[1]);
    });
    return output;
  }
  const headingSection = (root, title) => [...root.querySelectorAll('h2')]
    .find(heading => text(heading.textContent) === title)?.closest('.card');
  const yoyValue = (rows, month, field) => {
    if (!month) return null;
    const priorMonth = `${Number(month.slice(0, 4)) - 1}-${month.slice(5, 7)}`;
    const priorRows = rowsAtMonth(rows, priorMonth);
    return priorRows.length ? sum(priorRows, field) : null;
  };

  async function fetchTable(table, query) {
    const pageSize = 1000;
    const maxRows = 20000;
    const loadPage = async offset => {
      const separator = query ? '&' : '';
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const response = await fetch(config.url + '/rest/v1/' + table + '?' + query + separator + 'limit=' + pageSize + '&offset=' + offset, {
          cache: 'no-store',
          headers: {
            apikey: config.publishableKey,
            Authorization: 'Bearer ' + config.publishableKey,
            Prefer: 'count=exact',
            'Cache-Control': 'no-cache',
            Pragma: 'no-cache'
          }
        });
        if (response.ok) {
          const rows = await response.json();
          const range = response.headers.get('content-range') || '';
          const totalMatch = range.match(/\/(\d+)$/);
          return { rows, total: totalMatch ? Number(totalMatch[1]) : null };
        }
        if (attempt === 0) await new Promise(resolve => setTimeout(resolve, 500));
      }
      throw new Error(table + ': page ' + offset + ' failed');
    };
    const first = await loadPage(0);
    const pages = [first];
    const limit = first.total != null ? Math.min(first.total, maxRows) : maxRows;
    for (let offset = pageSize; offset < limit; offset += pageSize) {
      try {
        pages.push(await loadPage(offset));
      } catch (error) {
        // Keep the successfully loaded newest pages. A later page can fail
        // transiently without making the current month disappear.
        console.warn('partial data load', table, offset, error);
        break;
      }
    }
    return pages.flatMap(page => page.rows);
  }

  async function currentVehicle() {
    const title = text(document.getElementById('vehicleTitle')?.textContent);
    if (!title || title === '车型名称') return null;
    const models = await fetchTable('vehicle_models', 'select=id,name&is_active=eq.true');
    const registry = typeof window.getVehicleRegistryModels === 'function' ? window.getVehicleRegistryModels() : [];
    const route = registry.find(item => text(item.name).toLowerCase() === title.toLowerCase());
    if (route?.id) return models.find(model => model.id === route.id) || null;
    return models.find(model => text(model.name).toLowerCase() === title.toLowerCase()) || null;
  }

  function aggregateMarket(rows, month) {
    const current = rowsAtMonth(rows, month);
    return {
      sales: sum(current, 'market_sales'),
      units: sum(current, 'market_units'),
      asinCount: uniqueCount(current, 'asin'),
      rows: current
    };
  }

  function renderBrandTop5(data) {
    const target = document.getElementById('brandTop5Rows');
    if (!target) return;
    let currentRows = rowsAtMonth(data.market, data.month).filter(row => text(row.brand));
    if (!currentRows.length) {
      const fallbackMonth = latestMonth([data.market]);
      currentRows = rowsAtMonth(data.market, fallbackMonth).filter(row => text(row.brand));
    }
    if (!currentRows.length) {
      target.innerHTML = '<tr><td colspan="7" class="placeholder">当前月份市场数据未识别到品牌字段</td></tr>';
      return;
    }
    const priorMonth = data.month ? `${Number(data.month.slice(0, 4)) - (data.month.slice(5, 7) === '01' ? 1 : 0)}-${data.month.slice(5, 7) === '01' ? '12' : String(Number(data.month.slice(5, 7)) - 1).padStart(2, '0')}` : '';
    const priorRows = rowsAtMonth(data.market, priorMonth);
    const group = rows => {
      const map = new Map();
      rows.forEach(row => {
        const brand = text(row.brand) || '未识别品牌';
        const item = map.get(brand) || { brand, sales: 0, units: 0 };
        item.sales += number(row.market_sales);
        item.units += number(row.market_units);
        map.set(brand, item);
      });
      return map;
    };
    const current = [...group(currentRows).values()].sort((a, b) => b.sales - a.sales).slice(0, 5);
    const prior = group(priorRows);
    const totalSales = currentRows.reduce((sumValue, row) => sumValue + number(row.market_sales), 0);
    const totalUnits = currentRows.reduce((sumValue, row) => sumValue + number(row.market_units), 0);
    target.innerHTML = current.map(item => {
      const old = prior.get(item.brand);
      const salesChange = old?.sales > 0 ? percent(item.sales / old.sales - 1) : '—';
      const unitsChange = old?.units > 0 ? percent(item.units / old.units - 1) : '—';
      return `<tr><td><b>${escapeHtml(item.brand)}</b></td><td>${money(item.sales)}</td><td>${totalSales ? percent(item.sales / totalSales) : '—'}</td><td>${salesChange}</td><td>${count(item.units)}</td><td>${totalUnits ? percent(item.units / totalUnits) : '—'}</td><td>${unitsChange}</td></tr>`;
    }).join('');
  }

  const previousMonth = month => {
    if (!month) return '';
    const [year, rawMonth] = month.split('-').map(Number);
    return rawMonth === 1 ? `${year - 1}-12` : `${year}-${String(rawMonth - 1).padStart(2, '0')}`;
  };
  const compareMonth = (month, period) => period === 'yoy'
    ? `${Number(month.slice(0, 4)) - 1}-${month.slice(5, 7)}`
    : previousMonth(month);
  const changeText = (current, prior) => prior > 0 ? `${current / prior - 1 >= 0 ? '+' : ''}${((current / prior - 1) * 100).toFixed(1)}%` : '—';
  const pointChangeText = (current, prior) => `${current - prior >= 0 ? '+' : ''}${((current - prior) * 100).toFixed(1)}个百分点`;
  const changeClass = (delta, favorable = 'up') => {
    if (delta == null || delta === 0) return '';
    const improving = favorable === 'down' ? delta < 0 : delta > 0;
    return improving ? 'positive' : 'negative';
  };
  const changeHtml = (current, prior, favorable = 'up', asPoints = false) => {
    if (current == null || prior == null) return '<span>—</span>';
    const delta = asPoints ? current - prior : prior > 0 ? current / prior - 1 : null;
    if (delta == null) return '<span>—</span>';
    const display = asPoints
      ? `${delta >= 0 ? '+' : ''}${(delta * 100).toFixed(1)}个百分点`
      : `${delta >= 0 ? '+' : ''}${(delta * 100).toFixed(1)}%`;
    return `<span class="${changeClass(delta, favorable)}">${display}</span>`;
  };
  const rankText = (current, prior) => {
    if (!prior) return '—';
    const delta = prior - current;
    if (delta === 0) return '持平';
    return `<span class="${delta > 0 ? 'positive' : 'negative'}">${delta > 0 ? '↑' : '↓'}${Math.abs(delta)}</span>`;
  };

  function renderMarketOverview(data) {
    const market = aggregateMarket(data.market, data.month);
    const km = aggregateKm(data.km, data.month);
    if (!market.rows.length && !km.rows.length) return;
    const mom = previousMonth(data.month);
    const yoy = data.month ? `${Number(data.month.slice(0, 4)) - 1}-${data.month.slice(5, 7)}` : '';
    const marketMom = aggregateMarket(data.market, mom);
    const marketYoy = aggregateMarket(data.market, yoy);
    const kmMom = aggregateKm(data.km, mom);
    const kmYoy = aggregateKm(data.km, yoy);
    const salesShare = market.sales ? km.sales / market.sales : 0;
    const unitsShare = market.units ? km.units / market.units : 0;
    const momSalesShare = marketMom.sales ? kmMom.sales / marketMom.sales : 0;
    const yoySalesShare = marketYoy.sales ? kmYoy.sales / marketYoy.sales : 0;
    const momUnitsShare = marketMom.units ? kmMom.units / marketMom.units : 0;
    const yoyUnitsShare = marketYoy.units ? kmYoy.units / marketYoy.units : 0;
    const summary = document.getElementById('marketOverviewSummary');
    const trendPeriod = data.month ? data.month.replace(/^(\d{4})-(\d{2})$/, '$1年$2月') : '当前月份';
    const trendHtml = (current, prior) => {
      if (current == null || prior == null || prior <= 0) return '<span>—</span>';
      const delta = current / prior - 1;
      if (Math.abs(delta) < 0.0005) return '<span>→0.0%</span>';
      const improving = delta > 0;
      return `<span class="${improving ? 'positive' : 'negative'}">${improving ? '↑' : '↓'}${Math.abs(delta * 100).toFixed(1)}%</span>`;
    };
    if (summary) summary.innerHTML = `<div><b>${escapeHtml(data.month || '当前月份')} · 合计：</b>市场销售额 <strong>${money(market.sales)}</strong>，销量 <strong>${count(market.units)}</strong>；KM销售额 <strong>${money(km.sales)}</strong>，销量 <strong>${count(km.units)}</strong>。KM销售额市占 <strong>${percent(salesShare)}</strong>，销量市占 <strong>${percent(unitsShare)}</strong>。</div><div class="market-trend-line"><b>整体市场 ${trendPeriod}：</b>环比销量${trendHtml(market.units, marketMom.units)}，销售额${trendHtml(market.sales, marketMom.sales)}；同比销量${trendHtml(market.units, marketYoy.units)}，销售额${trendHtml(market.sales, marketYoy.sales)}</div><div class="market-trend-line"><b>KM ${trendPeriod}：</b>环比销量${trendHtml(km.units, kmMom.units)}，销售额${trendHtml(km.sales, kmMom.sales)}；同比销量${trendHtml(km.units, kmYoy.units)}，销售额${trendHtml(km.sales, kmYoy.sales)}</div>`;
    const metrics = {
      'market-sales': { value: money(market.sales), mom: changeHtml(market.sales, marketMom.sales), yoy: changeHtml(market.sales, marketYoy.sales) },
      'market-units': { value: count(market.units), mom: changeHtml(market.units, marketMom.units), yoy: changeHtml(market.units, marketYoy.units) },
      'km-sales': { value: money(km.sales), mom: changeHtml(km.sales, kmMom.sales), yoy: changeHtml(km.sales, kmYoy.sales) },
      'km-units': { value: count(km.units), mom: changeHtml(km.units, kmMom.units), yoy: changeHtml(km.units, kmYoy.units) },
      'sales-share': { value: percent(salesShare), mom: marketMom.sales ? changeHtml(salesShare, momSalesShare, 'up', true) : '<span>—</span>', yoy: marketYoy.sales ? changeHtml(salesShare, yoySalesShare, 'up', true) : '<span>—</span>' },
      'units-share': { value: percent(unitsShare), mom: marketMom.units ? changeHtml(unitsShare, momUnitsShare, 'up', true) : '<span>—</span>', yoy: marketYoy.units ? changeHtml(unitsShare, yoyUnitsShare, 'up', true) : '<span>—</span>' }
    };
    Object.entries(metrics).forEach(([key, values]) => {
      const card = document.querySelector(`[data-kpi="${key}"]`);
      if (!card) return;
      const value = card.querySelector('.metric-value');
      const compare = card.querySelector('.metric-compare');
      if (value) value.textContent = values.value;
      if (compare) compare.innerHTML = `<b>环比</b>：${values.mom} <b>同比</b>：${values.yoy}`;
    });
    renderMarketTrend(data);
  }

  function renderMarketTrend(data) {
    const shell = document.querySelector('#marketTrendCard .chart-shell');
    const svg = shell?.querySelector('svg');
    if (!shell || !svg) return;
    const months = [...new Set(data.market.concat(data.km).map(monthOf).filter(Boolean))].sort().slice(-12);
    const empty = shell.querySelector('.chart-empty');
    if (months.length < 2) {
      if (empty) empty.innerHTML = `<b>趋势数据不足</b><br>当前接入 ${months.length || 0} 个月数据，至少需要 2 个月数据后才能绘制对比图。`;
      return;
    }
    const metric = state.trendMetric || 'sales';
    const metricValue = (rows, month, type) => {
      const current = rowsAtMonth(rows, month);
      if (type === 'units') return sum(current, rows === data.market ? 'market_units' : 'units');
      if (type === 'asp') {
        const sales = sum(current, rows === data.market ? 'market_sales' : 'sales');
        const units = sum(current, rows === data.market ? 'market_units' : 'units');
        return units ? sales / units : 0;
      }
      return sum(current, rows === data.market ? 'market_sales' : 'sales');
    };
    const marketSeries = months.map(month => metricValue(data.market, month, metric));
    const kmSeries = months.map(month => metricValue(data.km, month, metric));
    const formatValue = value => {
      if (metric === 'units') return Math.round(value).toLocaleString('en-US');
      if (metric === 'asp') return '$' + value.toLocaleString('en-US', { maximumFractionDigits: 1 });
      if (value >= 1000000) return '$' + (value / 1000000).toFixed(2) + 'M';
      if (value >= 1000) return '$' + Math.round(value / 1000) + 'K';
      return '$' + Math.round(value).toLocaleString('en-US');
    };
    const metricLabel = metric === 'units' ? '销量' : metric === 'asp' ? '平均价格' : '销售额';
    const title = document.querySelector('#marketTrendCard h2');
    const note = document.querySelector('#marketTrendCard .note');
    if (title) title.textContent = `市场与KEMIMOTO${metricLabel}趋势`;
    if (note) note.textContent = '按月份比较市场与 KEMIMOTO，节点直接标注数值';
    const width = 760;
    const height = 285;
    const left = 82;
    const right = 24;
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
    const marketPoints = marketSeries.map((value, index) => `${xFor(index).toFixed(1)},${yFor(value).toFixed(1)}`).join(' ');
    const kmPoints = kmSeries.map((value, index) => `${xFor(index).toFixed(1)},${yFor(value).toFixed(1)}`).join(' ');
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
    svg.innerHTML = `<line class="chart-axis" x1="${left}" y1="${top}" x2="${left}" y2="${baseline}"/><line class="chart-axis" x1="${left}" y1="${baseline}" x2="${width - right}" y2="${baseline}"/>${grid}<polyline points="${marketPoints}" fill="none" stroke="#3267d6" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/><polyline points="${kmPoints}" fill="none" stroke="#e38a00" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>${labelsAndPoints}`;
    if (empty) empty.remove();
  }

  function renderBrandCompetition(data) {
    const body = document.getElementById('brandCompetitionRows');
    if (!body) return;
    let currentRows = rowsAtMonth(data.market, data.month).filter(row => text(row.brand));
    if (!currentRows.length) {
      const fallbackMonth = latestMonth([data.market]);
      currentRows = rowsAtMonth(data.market, fallbackMonth).filter(row => text(row.brand));
    }
    if (!currentRows.length) {
      body.innerHTML = '<tr><td colspan="12" class="placeholder">当前月份市场数据未识别到品牌字段</td></tr>';
      return;
    }
    const currentGroups = groupBrands(currentRows);
    const previous = compareMonth(data.month, state.brandPeriod || 'mom');
    const previousGroups = groupBrands(rowsAtMonth(data.market, previous));
    const momGroups = groupBrands(rowsAtMonth(data.market, previousMonth(data.month)));
    const yoyGroups = groupBrands(rowsAtMonth(data.market, `${Number(data.month.slice(0, 4)) - 1}-${data.month.slice(5, 7)}`));
    const totalSales = [...currentGroups.values()].reduce((total, row) => total + row.sales, 0);
    const totalUnits = [...currentGroups.values()].reduce((total, row) => total + row.units, 0);
    const rankMap = groups => new Map([...groups.values()].sort((a, b) => b.sales - a.sales).map((row, index) => [row.brand, index + 1]));
    const currentRank = rankMap(currentGroups);
    const momRank = rankMap(momGroups);
    const yoyRank = rankMap(yoyGroups);
    const rows = [...currentGroups.values()].sort((a, b) => b.sales - a.sales).slice(0, 10).map(row => {
      const old = previousGroups.get(row.brand) || { sales: 0, units: 0 };
      const mom = momGroups.get(row.brand) || { sales: 0, units: 0 };
      const yoy = yoyGroups.get(row.brand) || { sales: 0, units: 0 };
      const oldTotalSales = [...previousGroups.values()].reduce((total, item) => total + item.sales, 0);
      const oldTotalUnits = [...previousGroups.values()].reduce((total, item) => total + item.units, 0);
      const baseSalesShare = oldTotalSales ? old.sales / oldTotalSales : 0;
      const baseUnitsShare = oldTotalUnits ? old.units / oldTotalUnits : 0;
      const changeBase = state.brandPeriod === 'yoy' ? yoy : mom;
      const changeTotalSales = state.brandPeriod === 'yoy' ? [...yoyGroups.values()].reduce((total, item) => total + item.sales, 0) : [...momGroups.values()].reduce((total, item) => total + item.sales, 0);
      const changeTotalUnits = state.brandPeriod === 'yoy' ? [...yoyGroups.values()].reduce((total, item) => total + item.units, 0) : [...momGroups.values()].reduce((total, item) => total + item.units, 0);
      const rankMom = rankText(currentRank.get(row.brand), momRank.get(row.brand));
      const rankYoy = rankText(currentRank.get(row.brand), yoyRank.get(row.brand));
      return { ...row, rank: currentRank.get(row.brand), salesShare: totalSales ? row.sales / totalSales : 0, unitsShare: totalUnits ? row.units / totalUnits : 0, shareSalesChange: changeTotalSales ? row.sales / totalSales - changeBase.sales / changeTotalSales : null, shareUnitsChange: changeTotalUnits ? row.units / totalUnits - changeBase.units / changeTotalUnits : null, changeSalesBase: changeBase.sales || null, changeUnitsBase: changeBase.units || null, shareSalesPrior: changeTotalSales ? changeBase.sales / changeTotalSales : null, shareUnitsPrior: changeTotalUnits ? changeBase.units / changeTotalUnits : null, salesChange: changeText(row.sales, changeBase.sales), unitsChange: changeText(row.units, changeBase.units), rankMom, rankYoy, momShareSales: totalSales && [...momGroups.values()].reduce((total, item) => total + item.sales, 0) ? row.sales / totalSales - mom.sales / [...momGroups.values()].reduce((total, item) => total + item.sales, 0) : 0, momShareUnits: totalUnits && [...momGroups.values()].reduce((total, item) => total + item.units, 0) ? row.units / totalUnits - mom.units / [...momGroups.values()].reduce((total, item) => total + item.units, 0) : 0, yoyShareSales: totalSales && [...yoyGroups.values()].reduce((total, item) => total + item.sales, 0) ? row.sales / totalSales - yoy.sales / [...yoyGroups.values()].reduce((total, item) => total + item.sales, 0) : 0, yoyShareUnits: totalUnits && [...yoyGroups.values()].reduce((total, item) => total + item.units, 0) ? row.units / totalUnits - yoy.units / [...yoyGroups.values()].reduce((total, item) => total + item.units, 0) : 0 };
    });
    body.innerHTML = rows.map(row => `<tr><td>${row.rank}</td><td><b>${escapeHtml(row.brand)}</b></td><td>${money(row.sales)}</td><td>${count(row.units)}</td><td>${percent(row.salesShare)}</td><td>${percent(row.unitsShare)}</td><td>${changeHtml(row.salesShare, row.shareSalesPrior, 'up', true)}</td><td>${changeHtml(row.unitsShare, row.shareUnitsPrior, 'up', true)}</td><td>${changeHtml(row.sales, row.changeSalesBase)}</td><td>${changeHtml(row.units, row.changeUnitsBase)}</td><td>${row.rankMom}</td><td>${row.rankYoy}</td></tr>`).join('');
    const km = rows.find(row => text(row.brand).toLowerCase() === 'kemimoto') || rows[0];
    const summary = document.getElementById('brandCompetitionSummary');
    if (summary && km) {
      const periodLabel = state.brandPeriod === 'yoy' ? '同比' : '环比';
      const compareGroups = state.brandPeriod === 'yoy' ? yoyGroups : momGroups;
      const compareTotalSales = [...compareGroups.values()].reduce((total, item) => total + item.sales, 0);
      const brandShareTrend = row => {
        const prior = compareGroups.get(row.brand);
        const priorShare = compareTotalSales ? prior?.sales / compareTotalSales : null;
        if (priorShare == null) return '<span>—</span>';
        const delta = row.salesShare - priorShare;
        const roundedDelta = Math.round(Math.abs(delta * 100));
        if (roundedDelta === 0) return '<span>不变</span>';
        const arrow = delta > 0 ? '↑' : '↓';
        const className = delta > 0 ? 'positive' : 'negative';
        return `<span class="${className}">${arrow}${roundedDelta}%</span>`;
      };
      const topFiveShareSummary = rows.slice(0, 5)
        .map(row => `${escapeHtml(row.brand)}（${Math.round(row.salesShare * 100)}%${brandShareTrend(row)}）`)
        .join(' > ');
      const compareKm = compareGroups.get(km.brand) || {};
      summary.innerHTML = `<b>${escapeHtml(data.month || '当前月份')} · 合计：</b>KEMIMOTO销售额排名第 <strong>${km.rank}</strong>，销售额市占 <strong>${percent(km.salesShare)}</strong>；销量排名第 <strong>${currentRank.get(km.brand)}</strong>，销量市占 <strong>${percent(km.unitsShare)}</strong>。销售额${periodLabel} <strong>${changeText(km.sales, compareKm.sales || 0)}</strong>，销量${periodLabel} <strong>${changeText(km.units, compareKm.units || 0)}</strong>。<div class="brand-share-summary-line"><b>市场头部各品牌销售额市占${periodLabel}情况：</b>${topFiveShareSummary}</div>`;
    }
    const period = state.brandPeriod === 'yoy' ? '同比' : '环比';
    ['brandSalesShareChangeHeading', 'brandUnitsShareChangeHeading', 'brandSalesChangeHeading', 'brandUnitsChangeHeading'].forEach(id => { const heading = document.getElementById(id); if (heading) heading.textContent = heading.textContent.replace(/环比|同比/, period); });
  }

  function groupBrands(rows) {
    const map = new Map();
    rows.forEach(row => {
      const brand = text(row.brand);
      if (!brand) return;
      const item = map.get(brand) || { brand, sales: 0, units: 0 };
      item.sales += number(row.market_sales);
      item.units += number(row.market_units);
      map.set(brand, item);
    });
    return map;
  }

  function aggregateKm(rows, month) {
    const current = rowsAtMonth(rows, month);
    const ordered = current.slice().sort((a, b) => number(b.sales) - number(a.sales));
    const candidate = ordered[0];
    const remainder = ordered.slice(1);
    const remainderSales = sum(remainder, 'sales');
    const remainderUnits = sum(remainder, 'units');
    const salesMatch = remainderSales > 0 && Math.abs(number(candidate?.sales) - remainderSales) / Math.max(number(candidate?.sales), remainderSales) < 0.05;
    const unitsMatch = remainderUnits > 0 && Math.abs(number(candidate?.units) - remainderUnits) / Math.max(number(candidate?.units), remainderUnits) < 0.05;
    const hasAggregateRow = Boolean(candidate && remainder.length >= 10 && salesMatch && unitsMatch);
    const usable = hasAggregateRow ? remainder : current;
    return {
      sales: sum(usable, 'sales'),
      netSales: sum(usable, 'net_sales'),
      units: sum(usable, 'units'),
      traffic: sum(usable, 'traffic'),
      adSpend: sum(usable, 'ad_spend'),
      refundAmount: sum(usable, 'refund_amount'),
      profit: sum(usable, 'profit'),
      conversionRate: weightedRate(usable, 'conversion_rate', 'traffic'),
      rows: usable,
      excludedAggregateRows: hasAggregateRow ? [candidate] : []
    };
  }

  function isAnnualBudgetRow(row) {
    const level = text(row?.target_level).toLowerCase();
    const type = text(row?.record_type).toLowerCase();
    return level === 'annual' || level === 'year' || /annual|year|年度|全年/.test(type + level);
  }

  function latestRow(current, candidate) {
    if (!current) return candidate;
    const currentVersion = number(current.version_no);
    const candidateVersion = number(candidate.version_no);
    if (candidateVersion !== currentVersion) return candidateVersion > currentVersion ? candidate : current;
    const currentTime = Date.parse(current.created_at || '') || 0;
    const candidateTime = Date.parse(candidate.created_at || '') || 0;
    return candidateTime >= currentTime ? candidate : current;
  }

  function dedupeBudgetRows(rows) {
    const grouped = new Map();
    rows.forEach(row => {
      const level = text(row.target_level).toLowerCase() || 'vehicle';
      const sku = text(row.sku).toLowerCase();
      const key = isAnnualBudgetRow(row)
        ? `annual|${level}|${sku}`
        : `${level}|${sku || 'vehicle'}`;
      grouped.set(key, latestRow(grouped.get(key), row));
    });
    return [...grouped.values()];
  }

  function budgetTargetForMonth(rows, month) {
    const current = dedupeBudgetRows(rowsAtMonth(rows, month));
    if (!current.length) return null;
    const annual = current.filter(isAnnualBudgetRow);
    if (annual.length) {
      return {
        sales: sum(annual, 'sales_budget'),
        profit: sum(annual, 'profit_target'),
        rows: annual,
        annual: true
      };
    }
    const total = current.find(row => text(row.sku) === '合计');
    if (total) {
      return {
        sales: number(total.sales_budget),
        profit: number(total.profit_target),
        rows: [total],
        annual: false
      };
    }
    const skuRows = current.filter(row => text(row.target_level).toLowerCase() === 'sku' && text(row.sku));
    if (skuRows.length) {
      return {
        sales: sum(skuRows, 'sales_budget'),
        profit: sum(skuRows, 'profit_target'),
        rows: skuRows,
        annual: false
      };
    }
    const vehicleRows = current.filter(row => text(row.target_level).toLowerCase() === 'vehicle');
    if (vehicleRows.length === 1) {
      return {
        sales: number(vehicleRows[0].sales_budget),
        profit: number(vehicleRows[0].profit_target),
        rows: vehicleRows,
        annual: false
      };
    }
    return null;
  }

  function monthsThrough(month) {
    if (!month) return [];
    const [year, rawMonth] = month.split('-').map(Number);
    return Array.from({ length: rawMonth }, (_, index) => `${year}-${String(index + 1).padStart(2, '0')}`);
  }

  function cumulativeBudgetProgress(data, month, field, targetField) {
    const months = monthsThrough(month);
    if (!months.length) return null;
    const monthlyTargets = months.map(item => budgetTargetForMonth(data.budget, item));
    const annualTarget = monthlyTargets.find(item => item?.annual);
    if (annualTarget) {
      const actual = months.reduce((total, item) => total + number(aggregateKm(data.km, item)[field]), 0);
      return annualTarget[targetField] ? actual / annualTarget[targetField] : null;
    }
    if (monthlyTargets.some(item => !item)) return null;
    const target = monthlyTargets.reduce((total, item) => total + number(item[targetField]), 0);
    const actual = months.reduce((total, item) => total + number(aggregateKm(data.km, item)[field]), 0);
    return target ? actual / target : null;
  }

  function renderOverview(data) {
    const market = aggregateMarket(data.market, data.month);
    const km = aggregateKm(data.km, data.month);
    if (!market.rows.length && !km.rows.length) return;

    const salesShare = market.sales ? km.sales / market.sales : null;
    const unitShare = market.units ? km.units / market.units : null;
    const priorMarketSales = yoyValue(data.market, data.month, 'market_sales');
    const priorMarketUnits = yoyValue(data.market, data.month, 'market_units');
    const priorKmSales = yoyValue(data.km, data.month, 'sales');
    const priorKmUnits = yoyValue(data.km, data.month, 'units');
    const values = [
      money(market.sales),
      priorMarketSales && market.sales ? percent(market.sales / priorMarketSales - 1) : '待补充',
      money(km.sales),
      salesShare == null ? '待补充' : salesShare > 1 ? '待复核' : percent(salesShare)
    ];
    document.querySelectorAll('#tab-overview .kpi .value').forEach((element, index) => {
      if (values[index] !== undefined) element.textContent = values[index];
    });

    const compare = [
      money(market.sales), money(km.sales),
      priorMarketSales && market.sales ? percent(market.sales / priorMarketSales - 1) : '待补充',
      priorKmSales && km.sales ? percent(km.sales / priorKmSales - 1) : '待补充',
      market.units ? count(market.units) : '待补充', km.units ? count(km.units) : '待补充',
      priorMarketUnits && market.units ? percent(market.units / priorMarketUnits - 1) : '待补充',
      priorKmUnits && km.units ? percent(km.units / priorKmUnits - 1) : '待补充',
      market.units ? money(market.sales / market.units) : '待补充',
      km.units ? money(km.sales / km.units) : '待补充'
    ];
    const compareCells = document.querySelectorAll('#tab-overview .compare .placeholder');
    compareCells.forEach((element, index) => {
      if (compare[index] !== undefined) element.textContent = compare[index];
    });
    // 页面初始化脚本在部分旧版本中会遗留一个没有对应维度标签的占位格。
    // 清掉多余格，避免经营总览底部继续显示孤立的“待补充”。
    [...compareCells].slice(compare.length).forEach(element => element.remove());

    const conclusions = document.querySelectorAll('#tab-overview .conclusion');
    const shareText = salesShare == null ? '份额待补充' : salesShare > 1 ? 'KM销售汇总超过市场汇总，请复核2B文件是否包含合计行或跨月份数据' : `KM销售额市占 ${percent(salesShare)}`;
    const aggregateNote = km.excludedAggregateRows.length ? ` 已排除 ${km.excludedAggregateRows.length} 条疑似合计行。` : '';
    if (conclusions[0]) conclusions[0].lastChild.textContent = `本月市场销售额 ${money(market.sales)}，KM销售额 ${money(km.sales)}，${shareText}。${aggregateNote}`;
    if (conclusions[1]) conclusions[1].lastChild.textContent = km.netSales
      ? `优先复核广告费率 ${percent(km.adSpend / km.netSales)} 和退款率 ${percent(km.refundAmount / km.sales)}，再结合品类覆盖判断增长机会。`
      : 'KM销售数据尚未形成有效汇总，请检查 2B 数据范围。';

    renderTrend(data);
    renderFilters(data);
    renderSubmodels(data, market, km);
  }

  function renderTrend(data) {
    const shell = document.querySelector('#tab-overview .chart-shell');
    if (!shell) return;
    const months = [...new Set(data.market.concat(data.km).map(monthOf).filter(Boolean))].sort().slice(-12);
    const empty = shell.querySelector('.chart-empty');
    if (months.length < 2) {
      if (empty) empty.innerHTML = `<b>趋势数据不足</b><br>当前接入 ${months.length || 0} 个月数据，至少需要 2 个月数据后才能绘制趋势。`;
      return;
    }
    const marketSeries = months.map(month => sum(rowsAtMonth(data.market, month), 'market_sales'));
    const kmSeries = months.map(month => sum(rowsAtMonth(data.km, month), 'sales'));
    const shareSeries = months.map((month, index) => marketSeries[index] ? kmSeries[index] / marketSeries[index] : 0);
    const maxSales = Math.max(...marketSeries, ...kmSeries, 1);
    const x = index => 58 + (672 * index / Math.max(months.length - 1, 1));
    const y = value => 242 - (200 * value / maxSales);
    const shareY = value => 242 - (200 * Math.min(Math.max(value, 0), 1));
    const points = (series, yFn) => series.map((value, index) => `${x(index).toFixed(1)},${yFn(value).toFixed(1)}`).join(' ');
    const labels = months.map((month, index) => `<text class="chart-label" x="${x(index).toFixed(1)}" y="263" text-anchor="middle">${month.slice(5)}</text>`).join('');
    const grids = [60, 105, 150, 195].map(gridY => `<line class="chart-grid" x1="58" y1="${gridY}" x2="730" y2="${gridY}"/>`).join('');
    const svg = shell.querySelector('svg');
    svg.setAttribute('aria-label', `12个月市场与KM趋势图，已接入${months.length}个月数据`);
    svg.innerHTML = `<line class="chart-axis" x1="58" y1="24" x2="58" y2="242"/><line class="chart-axis" x1="58" y1="242" x2="730" y2="242"/>${grids}${labels}<polyline points="${points(marketSeries, y)}" fill="none" stroke="#9fb8ee" stroke-width="2.5"/><polyline points="${points(kmSeries, y)}" fill="none" stroke="#3267d6" stroke-width="2.5"/><polyline points="${points(shareSeries, shareY)}" fill="none" stroke="#0b946d" stroke-width="2.5"/>`;
    if (empty) empty.remove();
  }

  function renderFilters(data) {
    // Month navigation follows actual market/KM observations. Future budget
    // targets are not valid detail months and should not appear in the picker.
    const months = [...new Set([...data.market, ...data.km].map(monthOf).filter(Boolean))].sort().reverse();
    const monthSelect = document.getElementById('detailMonthSelect') || document.querySelector('#vehiclePage .controls select');
    if (monthSelect && months.length) {
      monthSelect.innerHTML = months.map(month => `<option value="${month}">${month.slice(0, 4)}年${Number(month.slice(5, 7))}月</option>`).join('');
      monthSelect.value = data.month;
    }
    const currentRows = rowsAtMonth(data.market, data.month);
    const submodels = [...new Set(currentRows.map(row => [text(row.vehicle_level), text(row.model_year)].filter(Boolean).join(' / ')).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-CN'));
    const categories = [...new Set(currentRows.map(row => text(row.category_name)).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-CN'));
    const submodelSelect = document.getElementById('detailSubmodelSelect');
    const categorySelect = document.getElementById('detailCategorySelect');
    if (submodelSelect) {
      const submodelOptions = [...new Set([...submodels, state.detailSubmodel].filter(Boolean))];
      const selected = submodelOptions.includes(state.detailSubmodel) ? state.detailSubmodel : '';
      state.detailSubmodel = selected;
      submodelSelect.innerHTML = '<option value="">全部</option>' + submodelOptions.map(item => `<option value="${escapeHtml(item)}">${escapeHtml(item)}</option>`).join('');
      submodelSelect.value = selected;
    }
    if (categorySelect) {
      const categoryOptions = [...new Set([...categories, state.detailCategory].filter(Boolean))];
      const selected = categoryOptions.includes(state.detailCategory) ? state.detailCategory : '';
      state.detailCategory = selected;
      categorySelect.innerHTML = '<option value="">全部</option>' + categoryOptions.map(item => `<option value="${escapeHtml(item)}">${escapeHtml(item)}</option>`).join('');
      categorySelect.value = selected;
    }
  }

  function renderSubmodels(data, market, km) {
    const section = [...document.querySelectorAll('#tab-overview .card')]
      .find(card => text(card.querySelector('h2')?.textContent).includes('子车型'));
    if (!section) return;
    if (!document.getElementById('submodel-analysis-style')) {
      const style = document.createElement('style');
      style.id = 'submodel-analysis-style';
      style.textContent = `
        .submodel-analysis .head{margin-bottom:14px}.submodel-controls{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.submodel-period-label{font-size:12px;color:#40536b;background:#f4f7fb;border:1px solid #d7e0eb;border-radius:999px;padding:5px 9px;white-space:nowrap}
        .submodel-summary{margin:0 0 12px;border-left:0;border:1px solid #c8dcf6;background:#eef6ff;font-size:15px}.submodel-summary-lines{display:grid;gap:5px}.submodel-summary-line{line-height:1.55}.submodel-summary-line b{color:#173f73}
        .submodel-grid{display:grid;grid-template-columns:1.2fr .8fr;gap:14px;margin-bottom:14px}.submodel-mini{border:1px solid var(--line);border-radius:10px;padding:13px;background:#fbfdff}
        .submodel-mini h3{margin:0 0 10px;font-size:14px;color:#173f73}.submodel-bar-row{display:grid;grid-template-columns:minmax(150px,1.1fr) 1fr 115px;gap:10px;align-items:center;margin:10px 0}
        .submodel-bar-label{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.submodel-bar-track{height:13px;background:#eaf0f6;border-radius:99px;overflow:hidden}.submodel-bar-fill{height:100%;background:linear-gradient(90deg,#9fb8ee,#3267d6);border-radius:99px}.submodel-bar-value{text-align:right;color:#40536b;font-size:12px;font-weight:700}
        .submodel-insight{padding:11px 12px;border-left:4px solid #0b946d;background:#f1fbf7;color:#40536b;line-height:1.6}.submodel-insight.watch{border-left-color:#b87510;background:#fff9ee}.submodel-insight.risk{border-left-color:#d14343;background:#fff5f5}
        .submodel-analysis .table{min-width:1180px}.submodel-analysis .table th,.submodel-analysis .table td{text-align:center}.submodel-analysis .table th:first-child,.submodel-analysis .table td:first-child{text-align:left}.submodel-method{margin-top:9px;color:var(--muted);font-size:11px}
        @media(max-width:1050px){.submodel-grid{grid-template-columns:1fr}}@media(max-width:720px){.submodel-bar-row{grid-template-columns:95px 1fr 80px}.submodel-controls .segmented{width:100%;overflow:auto}}
      `;
      document.head.appendChild(style);
    }
    if (!section.dataset.submodelEnhanced) {
      section.classList.add('submodel-analysis');
      section.innerHTML = `<div class="head"><div><h2>5. 子车型与价格段市场表现</h2><div class="note">按子车型 / 年款和价格段拆解市场规模、KM份额与增长方向，三级品类明细统一在“产品与品类”页面查看</div></div><div class="submodel-controls"><div class="segmented" id="submodelDimension"><button class="active" data-submodel-dimension="vehicle">子车型 / 年款</button><button data-submodel-dimension="price">价格段</button></div><div class="segmented" id="submodelPeriod"><button class="active" data-submodel-period="mom" aria-pressed="true">环比</button><button data-submodel-period="yoy" aria-pressed="false">同比</button></div><span class="submodel-period-label" data-submodel-period-label>当前对比口径：环比</span></div></div><div id="submodelSummary" class="conclusion submodel-summary">待补充</div><div class="submodel-grid"><div class="submodel-mini"><h3>市场销售额结构</h3><div id="submodelBars"></div></div><div class="submodel-mini"><h3>维度判断</h3><div id="submodelInsight" class="submodel-insight">待补充</div></div></div><div class="tablewrap"><table id="submodelTable" class="table"><thead><tr><th>分析维度</th><th>市场销售额</th><th>市场销量</th><th data-submodel-period-heading="market">环比</th><th>KM销售额</th><th data-submodel-period-heading="km">环比</th><th>KM销售额市占</th><th>市占变化</th><th>KM销量</th><th>KM销量市占</th><th>KM覆盖品类数</th><th>经营判断</th></tr></thead><tbody id="submodelRows"></tbody></table></div><div class="submodel-method">市场增长和 KM 增长按当前月份与对比月份计算。市占 = KM销售额 ÷ 市场销售额。绿色表示指标变好，红色表示指标变差，缺少对比月份时显示“—”。三级品类经营明细请在“产品与品类”页面查看。</div>`;
      section.dataset.submodelEnhanced = '1';
      section.querySelectorAll('[data-submodel-dimension]').forEach(button => button.addEventListener('click', () => {
        state.submodelDimension = button.dataset.submodelDimension || 'vehicle';
        section.querySelectorAll('[data-submodel-dimension]').forEach(item => item.classList.toggle('active', item === button));
        if (state.lastData) renderSubmodels(state.lastData, aggregateMarket(state.lastData.market, state.lastData.month), aggregateKm(state.lastData.km, state.lastData.month));
      }));
      section.querySelectorAll('[data-submodel-period]').forEach(button => button.addEventListener('click', () => {
        state.submodelPeriod = button.dataset.submodelPeriod || 'mom';
        section.querySelectorAll('[data-submodel-period]').forEach(item => item.classList.toggle('active', item === button));
        section.querySelectorAll('[data-submodel-period]').forEach(item => item.setAttribute('aria-pressed', item === button ? 'true' : 'false'));
        if (state.lastData) renderSubmodels(state.lastData, aggregateMarket(state.lastData.market, state.lastData.month), aggregateKm(state.lastData.km, state.lastData.month));
      }));
    }
    if (state.submodelDimension === 'product' || state.submodelDimension === 'category') state.submodelDimension = 'vehicle';
    const priceBandFromUnitPrice = value => {
      const price = number(value);
      if (!(price > 0)) return '';
      if (price < 20) return '0-20';
      if (price < 40) return '20-40';
      if (price < 60) return '40-60';
      if (price < 80) return '60-80';
      if (price < 100) return '80-100';
      if (price < 140) return '100-140';
      if (price < 160) return '140-160';
      return '160+';
    };
    const definitions = {
      vehicle: { label: '子车型 / 年款', fields: ['vehicle_level', 'model_year'], fallback: true },
      price: { label: '价格段', fields: ['price_band', 'price_range', 'price_segment'] },
    };
    const definition = definitions[state.submodelDimension] || definitions.vehicle;
    const fieldValue = (row, fields) => fields.map(field => text(row?.[field])).find(Boolean) || '';
    const priceValue = row => fieldValue(row, definition.fields) || (
      state.submodelDimension === 'price'
        ? priceBandFromUnitPrice(number(row?.market_sales) / number(row?.market_units))
        : ''
    );
    const keyOf = row => {
      if (state.submodelDimension === 'vehicle') return [text(row.vehicle_level), text(row.model_year)].filter(Boolean).join(' / ');
      return priceValue(row);
    };
    const currentRows = rowsAtMonth(data.market, data.month).filter(row => {
      const submodel = [text(row.vehicle_level), text(row.model_year)].filter(Boolean).join(' / ');
      return (!state.detailSubmodel || submodel === state.detailSubmodel) && (!state.detailCategory || text(row.category_name) === state.detailCategory);
    });
    const sourceRows = state.submodelDimension === 'vehicle' && !currentRows.some(row => keyOf(row))
      ? rowsAtMonth(data.vehicleShare, data.month)
      : currentRows;
    const usableRows = sourceRows.filter(row => keyOf(row));
    const summary = document.getElementById('submodelSummary');
    const body = document.getElementById('submodelRows');
    const bars = document.getElementById('submodelBars');
    const insight = document.getElementById('submodelInsight');
    if (!body || !summary || !bars || !insight) return;
    if (!usableRows.length) {
      const fieldHint = definition.fields.join('、');
      summary.innerHTML = `<b>${escapeHtml(definition.label)}</b>当前月份没有可用数据。请在市场数据上传中提供字段：${escapeHtml(fieldHint)}，或确保市场销售额和市场销量已填报。`;
      bars.innerHTML = '<div class="placeholder">暂无该维度结构数据</div>';
      insight.className = 'submodel-insight watch';
      insight.textContent = '该维度尚未接入，页面保留空态，不使用其他字段替代。';
      body.innerHTML = `<tr><td colspan="12" class="placeholder">暂无${escapeHtml(definition.label)}数据</td></tr>`;
      return;
    }
    const compareMonthValue = compareMonth(data.month, state.submodelPeriod);
    const aggregateGroups = rows => {
      const groups = new Map();
      rows.forEach(row => {
        const name = keyOf(row);
        if (!name) return;
        const item = groups.get(name) || { name, market_sales: 0, market_units: 0, km_sales: 0, km_units: 0, rows: [] };
        item.market_sales += number(row.market_sales); item.market_units += number(row.market_units);
        item.km_sales += number(row.km_sales); item.km_units += number(row.km_units); item.rows.push(row);
        groups.set(name, item);
      });
      return groups;
    };
    const groups = [...aggregateGroups(usableRows).values()].sort((a, b) => b.market_sales - a.market_sales).slice(0, 30);
    const compareRows = rowsAtMonth(data.market, compareMonthValue).filter(row => {
      const submodel = [text(row.vehicle_level), text(row.model_year)].filter(Boolean).join(' / ');
      return keyOf(row) && (!state.detailSubmodel || submodel === state.detailSubmodel) && (!state.detailCategory || text(row.category_name) === state.detailCategory);
    });
    const compareGroups = aggregateGroups(compareRows);
    const totalMarketSales = sum(usableRows, 'market_sales');
    const top = groups[0];
    const topShare = totalMarketSales > 0 ? top.market_sales / totalMarketSales : 0;
    const topKmShare = top.market_sales > 0 ? top.km_sales / top.market_sales : null;
    const growthValue = (current, previous) => previous > 0 ? current / previous - 1 : null;
    const allGroups = [...aggregateGroups(usableRows).values()].sort((a, b) => b.market_sales - a.market_sales);
    const yoyCompareRows = rowsAtMonth(data.market, data.month ? `${Number(data.month.slice(0, 4)) - 1}-${data.month.slice(5, 7)}` : '').filter(row => keyOf(row));
    const yoyCompareGroups = aggregateGroups(yoyCompareRows);
    const growthRows = compareMap => allGroups
      .map(row => ({ ...row, growth: growthValue(row.market_sales, compareMap.get(row.name)?.market_sales || 0) }))
      .filter(row => row.growth != null);
    const momGrowthRows = growthRows(compareGroups);
    const yoyGrowthRows = growthRows(yoyCompareGroups);
    const topMarketText = allGroups.slice(0, 3).map(row => escapeHtml(row.name)).join(' > ') || '待补充';
    const periodText = state.submodelPeriod === 'yoy' ? '同比' : '环比';
    const periodGrowthRows = state.submodelPeriod === 'yoy' ? yoyGrowthRows : momGrowthRows;
    const periodUpText = periodGrowthRows.filter(row => row.growth > 0).sort((a, b) => b.growth - a.growth).slice(0, 2).map(row => escapeHtml(row.name)).join(' > ') || '待补充';
    const periodDownText = periodGrowthRows.filter(row => row.growth < 0).sort((a, b) => a.growth - b.growth).slice(0, 3).map(row => escapeHtml(row.name)).join(' > ') || '待补充';
    const summaryNoun = state.submodelDimension === 'vehicle' ? '车型' : '价格段';
    summary.innerHTML = `<div class="submodel-summary-lines"><div class="submodel-summary-line"><b>${escapeHtml(data.month || '当前月份')} · ${escapeHtml(definition.label)}：</b>共 ${count(allGroups.length)} 个分组。当前对比口径为 <strong>${periodText}</strong>。销售额最大的分组为 <strong>${escapeHtml(top.name)}</strong>，市场销售额 <strong>${money(top.market_sales)}</strong>，结构占比 <strong>${percent(topShare)}</strong>${topKmShare == null ? '' : `，KM销售额市占 <strong>${percent(topKmShare)}</strong>`}。</div><div class="submodel-summary-line"><b>市场销售额排名前三${summaryNoun}：</b>${topMarketText}</div><div class="submodel-summary-line"><b>市场销售额${periodText}上涨 Top2 ${summaryNoun}：</b>${periodUpText}</div><div class="submodel-summary-line"><b>市场销售额${periodText}下降 Top3 ${summaryNoun}：</b>${periodDownText}</div></div>`;
    const maxSales = Math.max(...groups.slice(0, 8).map(row => row.market_sales), 1);
    bars.innerHTML = groups.slice(0, 8).map(row => `<div class="submodel-bar-row"><div class="submodel-bar-label" title="${escapeHtml(row.name)}">${escapeHtml(row.name)}</div><div class="submodel-bar-track"><div class="submodel-bar-fill" style="width:${Math.max(2, row.market_sales / maxSales * 100).toFixed(1)}%"></div></div><div class="submodel-bar-value">${money(row.market_sales)} · ${totalMarketSales ? percent(row.market_sales / totalMarketSales) : '—'}</div></div>`).join('');
    const growthHtml = value => value == null ? '<span>—</span>' : `<span class="${value >= 0 ? 'positive' : 'negative'}">${value >= 0 ? '+' : ''}${(value * 100).toFixed(1)}%</span>`;
    const pointHtml = value => value == null ? '<span>—</span>' : `<span class="${value >= 0 ? 'positive' : 'negative'}">${value >= 0 ? '+' : ''}${(value * 100).toFixed(1)}个百分点</span>`;
    const judgement = (marketGrowth, shareDelta) => {
      if (marketGrowth == null) return { text: '缺少对比月份', cls: 'watch' };
      if (marketGrowth >= 0.05 && (shareDelta == null || shareDelta < 0)) return { text: '扩张机会', cls: 'positive' };
      if (marketGrowth >= 0.05 && shareDelta >= 0) return { text: '增长领先', cls: 'positive' };
      if (marketGrowth <= -0.05 && shareDelta != null && shareDelta < 0) return { text: '重点风险', cls: 'negative' };
      if (marketGrowth <= -0.05) return { text: '守住份额', cls: 'watch' };
      return { text: '稳定观察', cls: 'watch' };
    };
    let topJudgement = { text: '稳定观察', cls: 'watch' };
    body.innerHTML = groups.map(row => {
      const prior = compareGroups.get(row.name);
      const marketGrowth = growthValue(row.market_sales, prior?.market_sales || 0);
      const kmGrowth = growthValue(row.km_sales, prior?.km_sales || 0);
      const currentShare = row.market_sales > 0 ? row.km_sales / row.market_sales : null;
      const priorShare = prior?.market_sales > 0 ? prior.km_sales / prior.market_sales : null;
      const shareDelta = currentShare != null && priorShare != null ? currentShare - priorShare : null;
      const unitShare = row.market_units > 0 ? row.km_units / row.market_units : null;
      const coverage = uniqueCount(row.rows, 'category_name') || uniqueCount(row.rows, 'category_level');
      const result = judgement(marketGrowth, shareDelta);
      if (row.name === top.name) topJudgement = result;
      return `<tr><td><b>${escapeHtml(row.name)}</b></td><td>${money(row.market_sales)}</td><td>${count(row.market_units)}</td><td>${growthHtml(marketGrowth)}</td><td>${money(row.km_sales)}</td><td>${growthHtml(kmGrowth)}</td><td>${currentShare == null ? '待补充' : percent(currentShare)}</td><td>${pointHtml(shareDelta)}</td><td>${count(row.km_units)}</td><td>${unitShare == null ? '待补充' : percent(unitShare)}</td><td>${coverage ? count(coverage) : '0'}</td><td><span class="status ${result.cls === 'positive' ? 'positive' : result.cls === 'negative' ? 'negative' : ''}">${result.text}</span></td></tr>`;
    }).join('');
    insight.className = `submodel-insight ${topJudgement.cls === 'negative' ? 'risk' : topJudgement.cls === 'watch' ? 'watch' : ''}`;
    insight.innerHTML = `<b>${escapeHtml(top.name)}</b> 当前判断为 <strong>${escapeHtml(topJudgement.text)}</strong>。${periodText}对比依据为市场销售额增长和 KM 销售额市占变化。${topJudgement.text === '扩张机会' ? '建议优先评估产品覆盖、广告投入和 Listing 承接。' : topJudgement.text === '重点风险' ? '建议优先拆解竞品抢占、价格变化和库存影响。' : '建议结合品类覆盖和经营质量持续观察。'}`;
    const periodLabel = section.querySelector('[data-submodel-period-label]');
    if (periodLabel) periodLabel.textContent = `当前对比口径：${periodText}`;
    section.querySelectorAll('[data-submodel-period]').forEach(item => item.setAttribute('aria-pressed', item.dataset.submodelPeriod === state.submodelPeriod ? 'true' : 'false'));
    section.querySelectorAll('[data-submodel-period-heading]').forEach(element => { element.textContent = periodText; });
    const method = section.querySelector('.submodel-method');
    if (method) method.textContent = state.submodelDimension === 'price'
      ? '价格段优先读取上传字段。历史批次缺少价格段字段时，按市场销售额 ÷ 市场销量自动归入 0-20、20-40、40-60、60-80、80-100、100-140、140-160、160+。市场增长和 KM 增长按当前月份与对比月份计算。绿色表示指标变好，红色表示指标变差，缺少对比月份时显示“—”。'
      : '市场增长和 KM 增长按当前月份与对比月份计算。市占 = KM销售额 ÷ 市场销售额。绿色表示指标变好，红色表示指标变差，缺少对比月份时显示“—”。三级品类经营明细请在“产品与品类”页面查看。';
  }

  function renderBudget(data) {
    const section = headingSection(document.getElementById('tab-overview'), '3. 预算达成与经营质量');
    const body = section?.querySelector('tbody');
    const budgetMonth = rowsAtMonth(data.budget, data.month).length ? data.month : latestMonth([data.budget]);
    const budgetRows = rowsAtMonth(data.budget, budgetMonth);
    const km = aggregateKm(data.km, budgetMonth);
    const target = budgetTargetForMonth(data.budget, budgetMonth);
    if (!body || !budgetRows.length || !target) {
      if (body) body.innerHTML = '<tr><td colspan="11" class="placeholder">当前月份未上传预算数据</td></tr>';
      return;
    }
    const salesBudget = number(target.sales);
    const profitTarget = number(target.profit);
    const cumulativeSalesProgress = cumulativeBudgetProgress(data, budgetMonth, 'sales', 'sales');
    const cumulativeProfitProgress = cumulativeBudgetProgress(data, budgetMonth, 'profit', 'profit');
    const budgetMonths = new Set(data.budget.map(monthOf).filter(Boolean));
    const missingBudgetMonths = monthsThrough(budgetMonth).filter(month => !budgetMonths.has(month));
    const missingBudgetLabel = missingBudgetMonths.length
      ? `未上传${missingBudgetMonths.length === 1 ? missingBudgetMonths[0].slice(5) + '月' : '1-' + missingBudgetMonths.at(-1).slice(5) + '月'}预算`
      : '待补充';
    const priorKm = aggregateKm(data.km, previousMonth(budgetMonth));
    const profitRate = km.netSales ? km.profit / km.netSales : null;
    const priorProfitRate = priorKm.netSales ? priorKm.profit / priorKm.netSales : null;
    const adRate = km.netSales ? km.adSpend / km.netSales : null;
    const priorAdRate = priorKm.netSales ? priorKm.adSpend / priorKm.netSales : null;
    const refundRate = km.sales ? km.refundAmount / km.sales : null;
    const priorRefundRate = priorKm.sales ? priorKm.refundAmount / priorKm.sales : null;
    const thresholdCell = (value, target) => value == null ? '<span>待补充</span>' : `<span class="${value >= target ? 'positive' : 'negative'}">${percent(value)}</span>`;
    const cumulativeCell = value => value == null ? `<span title="累计完成率需要从1月到当前月份的预算，或上传年度目标">${escapeHtml(missingBudgetLabel)}</span>` : `<span class="${value >= 1 ? 'positive' : 'negative'}">${percent(value)}</span>`;
    const values = [
      thresholdCell(salesBudget ? km.sales / salesBudget : null, 1),
      cumulativeCell(cumulativeSalesProgress),
      thresholdCell(profitTarget ? km.profit / profitTarget : null, 1),
      cumulativeCell(cumulativeProfitProgress),
      profitRate == null ? '<span>待补充</span>' : `<span>${percent(profitRate)}</span>`,
      changeHtml(profitRate, priorProfitRate, 'up'),
      adRate == null ? '<span>待补充</span>' : `<span>${percent(adRate)}</span>`,
      changeHtml(adRate, priorAdRate, 'down'),
      refundRate == null ? '<span>待补充</span>' : `<span>${percent(refundRate)}</span>`,
      changeHtml(refundRate, priorRefundRate, 'down')
    ];
    const row = body.querySelector('tr') || body.insertRow();
    const cumulativeReady = cumulativeSalesProgress != null && cumulativeProfitProgress != null;
    row.innerHTML = values.map(value => `<td>${value}</td>`).join('') + `<td><span class="status ${cumulativeReady ? 'positive' : 'watch'}">${cumulativeReady ? '已接入' : '累计预算待补充'}</span></td>`;
  }

  function renderCategories(data) {
    const marketRows = rowsAtMonth(data.market, data.month).filter(row => row.category_name);
    const rows = marketRows.length ? marketRows : rowsAtMonth(data.category, data.month).filter(row => row.category_name);
    const filter = document.getElementById('categoryVehicleFilter');
    const levels = [...new Set(rows.map(row => text(row.vehicle_level)).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-CN'));
    if (filter) {
      const selected = levels.includes(state.categoryVehicleLevel) ? state.categoryVehicleLevel : '';
      state.categoryVehicleLevel = selected;
      filter.innerHTML = '<option value="">全部三级车型</option>' + levels.map(level => `<option value="${escapeHtml(level)}">${escapeHtml(level)}</option>`).join('');
      filter.value = selected;
    }
    const filteredRows = rows.filter(row =>
      (!state.categoryVehicleLevel || text(row.vehicle_level) === state.categoryVehicleLevel) &&
      (!state.detailCategory || text(row.category_name) === state.detailCategory)
    );
    const target = document.getElementById('categoryRows');
    const summary = document.getElementById('categorySummary');
    const periodText = state.categoryPeriod === 'yoy' ? '同比' : '环比';
    const periodButtons = document.querySelectorAll('[data-category-period]');
    periodButtons.forEach(button => {
      button.classList.toggle('active', button.dataset.categoryPeriod === state.categoryPeriod);
      button.setAttribute('aria-pressed', button.dataset.categoryPeriod === state.categoryPeriod ? 'true' : 'false');
    });
    const categoryPeriodLabel = document.getElementById('categoryPeriodLabel');
    if (categoryPeriodLabel) categoryPeriodLabel.textContent = `当前对比口径：${periodText}`;
    if (!target) return;
    if (!filteredRows.length) {
      target.innerHTML = '<tr><td colspan="11" class="placeholder">当前月份没有可匹配的三级品类数据</td></tr>';
      if (summary) summary.innerHTML = '<b>品类数据状态：</b>无匹配。当前市场数据已接入，但没有识别到三级品类字段，请检查市场数据中的“三级品类”列。';
      return;
    }
    const priorMonth = compareMonth(data.month, state.categoryPeriod);
    const priorMarketRows = rowsAtMonth(data.market, priorMonth).filter(row => row.category_name && (!state.categoryVehicleLevel || text(row.vehicle_level) === state.categoryVehicleLevel));
    const priorRows = priorMarketRows.length
      ? priorMarketRows
      : rowsAtMonth(data.category, priorMonth).filter(row => row.category_name && (!state.categoryVehicleLevel || text(row.vehicle_level) === state.categoryVehicleLevel));
    const priorByCategory = new Map();
    priorRows.forEach(row => {
      const key = text(row.category_name) || '未分类';
      const current = priorByCategory.get(key) || {
        market_sales: 0,
        km_sales: 0,
        km_data_rows: 0
      };
      current.market_sales += number(row.market_sales);
      current.km_sales += number(row.km_sales);
      if (row.km_sales !== undefined && row.km_sales !== null && text(row.km_sales) !== '') {
        current.km_data_rows += 1;
      }
      priorByCategory.set(key, current);
    });
    const groups = new Map();
    filteredRows.forEach(row => {
      const key = text(row.category_name) || '未分类';
      const current = groups.get(key) || { name: key, market_sales: 0, km_sales: 0, km_ad_spend: 0, km_refund_amount: 0, km_profit: 0, km_net_sales: 0, km_units: 0, asinRows: [] };
      current.market_sales += number(row.market_sales);
      current.km_sales += number(row.km_sales);
      current.km_ad_spend += number(row.km_ad_spend);
      current.km_refund_amount += number(row.km_refund_amount);
      current.km_profit += number(row.km_profit);
      current.km_net_sales += number(row.km_net_sales);
      current.km_units += number(row.km_units);
      if (text(row.asin) && number(row.km_sales) > 0) current.asinRows.push(row.asin);
      groups.set(key, current);
    });
    const rankedGroups = [...groups.values()].sort((a, b) => b.km_sales - a.km_sales).slice(0, 30);
    const marketRankedGroups = [...groups.values()].sort((a, b) => b.market_sales - a.market_sales);
    const top = rankedGroups[0];
    const opportunity = rankedGroups
      .filter(row => row.market_sales > 0 && (row.km_sales / row.market_sales) < 0.05)
      .sort((a, b) => b.market_sales - a.market_sales)[0];
    const currentMarketTotal = marketRankedGroups.reduce((total, row) => total + row.market_sales, 0);
    const compareMarketGroups = new Map();
    priorRows.forEach(row => {
      const key = text(row.category_name) || '未分类';
      const current = compareMarketGroups.get(key) || { market_sales: 0 };
      current.market_sales += number(row.market_sales);
      compareMarketGroups.set(key, current);
    });
    const compareMarketTotal = [...compareMarketGroups.values()].reduce((total, row) => total + row.market_sales, 0);
    const categoryShareTrend = row => {
      const prior = compareMarketGroups.get(row.name);
      const priorShare = compareMarketTotal ? prior?.market_sales / compareMarketTotal : null;
      if (priorShare == null || currentMarketTotal <= 0) return '<span>—</span>';
      const delta = row.market_sales / currentMarketTotal - priorShare;
      const roundedDelta = Math.round(Math.abs(delta * 100));
      if (roundedDelta === 0) return '<span>不变</span>';
      const arrow = delta > 0 ? '↑' : '↓';
      const className = delta > 0 ? 'positive' : 'negative';
      return `<span class="${className}">${arrow}${roundedDelta}%</span>`;
    };
    const topCategorySummary = marketRankedGroups.slice(0, 8)
      .map(row => `${escapeHtml(row.name)}（${currentMarketTotal ? Math.round(row.market_sales / currentMarketTotal * 100) : 0}%${categoryShareTrend(row)}）`)
      .join(' > ') || '待补充';
    if (summary) {
      summary.innerHTML = `<b>${escapeHtml(data.month || '当前月份')} 品类结论：</b>当前对比口径为 <strong>${periodText}</strong>。${top ? `KM销售额最高的是 <strong>${escapeHtml(top.name)}</strong>，KM销售额 ${money(top.km_sales)}。` : ''}<div class="category-share-summary-line"><b>市场头部各品类销售额占比和${periodText}情况：</b>${topCategorySummary}</div>${opportunity ? `当前市场规模较大但KM市占偏低的品类是 <strong>${escapeHtml(opportunity.name)}</strong>，建议优先检查产品覆盖和Listing转化。` : '当前未识别到明显的低市占品类机会。'}`;
    }
    const headers = document.querySelectorAll('#tab-product table.table thead th');
    if (headers.length >= 6) {
      headers[2].textContent = `市场${periodText}`;
      headers[5].textContent = `市占${periodText}变化`;
    }
    target.innerHTML = rankedGroups
      .map(row => {
        const prior = priorByCategory.get(row.name);
        const marketYoy = prior?.market_sales > 0
          ? changeHtml(row.market_sales, prior.market_sales)
          : '<span>—</span>';
        const currentShare = row.market_sales > 0 ? row.km_sales / row.market_sales : null;
        const priorShare = prior?.market_sales > 0 && prior.km_data_rows > 0
          ? prior.km_sales / prior.market_sales
          : null;
        const shareYoy = currentShare != null && priorShare != null
          ? changeHtml(currentShare, priorShare, 'up', true)
          : '<span>—</span>';
        const profitRate = row.km_sales ? percent(row.km_profit / row.km_net_sales) : '待补充';
        const adRate = row.km_net_sales > 0 && row.km_ad_spend > 0 ? percent(row.km_ad_spend / row.km_net_sales) : '待补充';
        const refundRate = row.km_sales ? percent(row.km_refund_amount / row.km_sales) : '待补充';
        const skuCount = new Set(row.asinRows.map(asin => text(asin).toUpperCase())).size;
        return `<tr><td>${escapeHtml(row.name)}</td><td>${money(row.market_sales)}</td><td>${marketYoy}</td><td>${money(row.km_sales)}</td><td>${currentShare != null ? percent(currentShare) : '待补充'}</td><td>${shareYoy}</td><td>${profitRate}</td><td>${adRate}</td><td>${refundRate}</td><td>${count(skuCount)}</td><td><span class="status positive">已接入</span></td></tr>`;
      }).join('');
  }

  function renderProductCoverage(data) {
    const existingCard = document.querySelector('.product-coverage-card');
    if (existingCard) existingCard.remove();
    return;
    const card = headingSection(document.getElementById('tab-product'), '子车型 × 三级品类覆盖与行动');
    const summary = document.getElementById('productCoverageSummary');
    const notice = document.getElementById('productCoverageNotice');
    const wrap = document.getElementById('productCoverageWrap');
    const head = document.querySelector('#productCoverageTable thead');
    const body = document.getElementById('productCoverageRows');
    if (!card || !summary || !notice || !wrap || !head || !body) return;
    const currentMarketRows = rowsAtMonth(data.market, data.month).filter(row => text(row.category_name));
    const currentSource = currentMarketRows.length
      ? currentMarketRows
      : rowsAtMonth(data.category, data.month).filter(row => text(row.category_name));
    const currentRows = currentSource
      .filter(row => !state.categoryVehicleLevel || text(row.vehicle_level) === state.categoryVehicleLevel);
    if (!currentRows.length) {
      summary.innerHTML = '<div><b>观察范围</b><span>待补充</span></div><div><b>优先补齐</b><span>待补充</span></div><div><b>低覆盖机会</b><span>待补充</span></div><div><b>覆盖状态</b><span>无匹配</span></div>';
      notice.innerHTML = '<b>当前月份暂无“子车型 × 三级品类”数据。</b><br>市场数据中需要同时包含 <strong>三级品类、子车型/年款、ASIN、市场销售额和 KM销售额</strong>。当前市场数据已接入，但三级品类字段没有匹配到记录，因此不要求重新上传其他模块。';
      wrap.style.display = 'none';
      return;
    }
    const priorMarketRows = rowsAtMonth(data.market, previousMonth(data.month)).filter(row => text(row.category_name));
    const priorSource = priorMarketRows.length
      ? priorMarketRows
      : rowsAtMonth(data.category, previousMonth(data.month)).filter(row => text(row.category_name));
    const priorRows = priorSource
      .filter(row => !state.categoryVehicleLevel || text(row.vehicle_level) === state.categoryVehicleLevel);
    const submodelName = row => [text(row.vehicle_level), text(row.model_year)].filter(Boolean).join(' / ') || '未分类子车型';
    const categories = [...new Set(currentRows.map(row => text(row.category_name)))].sort((a, b) => a.localeCompare(b, 'zh-CN'));
    const submodels = [...new Set(currentRows.map(submodelName))].sort((a, b) => a.localeCompare(b, 'zh-CN'));
    const marketTotal = sum(currentRows, 'market_sales');
    const grouped = new Map();
    currentRows.forEach(row => {
      const key = `${submodelName(row)}||${text(row.category_name)}`;
      const item = grouped.get(key) || { marketSales: 0, kmSales: 0, asins: new Set() };
      item.marketSales += number(row.market_sales);
      item.kmSales += number(row.km_sales);
      if (text(row.asin) && number(row.km_sales) > 0) item.asins.add(text(row.asin).toUpperCase());
      grouped.set(key, item);
    });
    const priorGrouped = new Map();
    priorRows.forEach(row => {
      const key = `${submodelName(row)}||${text(row.category_name)}`;
      const item = priorGrouped.get(key) || { marketSales: 0 };
      item.marketSales += number(row.market_sales);
      priorGrouped.set(key, item);
    });
    const classify = item => {
      if (!item || item.marketSales <= 0) return { cls: 'none', label: '无市场数据', action: '无需动作' };
      const share = item.kmSales / item.marketSales;
      if (item.kmSales <= 0) return { cls: 'opportunity', label: '高需求未覆盖', action: '评估补品/开发' };
      if (share >= 0.2) return { cls: 'strong', label: '优势覆盖', action: '复制组合' };
      if (share < 0.05) return { cls: 'opportunity', label: '低覆盖机会', action: '检查SKU/Listing' };
      return { cls: 'normal', label: '正常覆盖', action: '持续观察' };
    };
    let uncoveredCount = 0;
    let lowCoverageCount = 0;
    let strongCount = 0;
    const cells = submodels.map(submodel => categories.map(category => {
      const item = grouped.get(`${submodel}||${category}`) || { marketSales: 0, kmSales: 0, asins: new Set() };
      const state = classify(item);
      if (state.label === '高需求未覆盖') uncoveredCount++;
      if (state.label === '低覆盖机会') lowCoverageCount++;
      if (state.cls === 'strong') strongCount++;
      const share = item.marketSales > 0 ? item.kmSales / item.marketSales : null;
      const prior = priorGrouped.get(`${submodel}||${category}`);
      const growth = prior?.marketSales > 0 ? item.marketSales / prior.marketSales - 1 : null;
      const growthText = growth == null ? '环比：—' : `环比：${growth >= 0 ? '+' : ''}${(growth * 100).toFixed(1)}%`;
      const title = `${state.label}｜市场销售额 ${item.marketSales > 0 ? money(item.marketSales) : '—'}｜KM市占 ${share == null ? '—' : percent(share)}｜${growthText}`;
      return `<td class="coverage-cell ${state.cls}" title="${escapeHtml(title)}"><span class="coverage-main">${state.label}</span><span class="coverage-meta">市场：${item.marketSales > 0 ? money(item.marketSales) : '—'}</span><span class="coverage-meta">KM市占：${share == null ? '—' : percent(share)} · SKU：${count(item.asins.size)}</span><span class="coverage-action">${state.action}</span></td>`;
    }).join(''));
    head.innerHTML = `<tr><th>子车型/年款</th>${categories.map(category => `<th>${escapeHtml(category)}</th>`).join('')}</tr>`;
    body.innerHTML = submodels.slice(0, 20).map((submodel, index) => `<tr><td><b>${escapeHtml(submodel)}</b><br><span class="note">市场销售额 ${money(sum(currentRows.filter(row => submodelName(row) === submodel), 'market_sales'))}</span></td>${cells[index]}</tr>`).join('');
    summary.innerHTML = `<div><b>观察范围</b><span>${count(submodels.length)} 个子车型 × ${count(categories.length)} 个三级品类</span></div><div><b>优先补齐</b><span>${count(uncoveredCount)} 个格子</span></div><div><b>低覆盖机会</b><span>${count(lowCoverageCount)} 个格子</span></div><div><b>覆盖状态</b><span>已接入 · 优势 ${count(strongCount)} 个</span></div>`;
    const priority = [...grouped.entries()]
      .map(([key, item]) => ({ key, item, state: classify(item) }))
      .filter(row => row.state.cls === 'opportunity')
      .sort((a, b) => b.item.marketSales - a.item.marketSales)[0];
    const priorityText = priority ? `当前优先动作是“${escapeHtml(priority.state.action)}”——${escapeHtml(priority.key.split('||')[0])}的${escapeHtml(priority.key.split('||')[1])}市场销售额 ${money(priority.item.marketSales)}，KM市占 ${priority.item.marketSales > 0 ? percent(priority.item.kmSales / priority.item.marketSales) : '0.0%'}。` : '当前没有识别到需要优先处理的覆盖缺口。';
    notice.innerHTML = `<b>${escapeHtml(data.month || '当前月份')} 覆盖与行动判断</b><br>${priorityText}<br><span class="coverage-note-muted">市场销售额合计 ${money(marketTotal)}。上方“品类表现”负责看品类经营结果，本矩阵只看子车型维度的覆盖和动作。</span>`;
    wrap.style.display = '';
  }

  function renderTrafficSummary(data) {
    const section = document.getElementById('trafficSummarySection');
    if (!section) return;
    let summary = document.getElementById('trafficSummary');
    if (!summary) {
      summary = document.createElement('div');
      summary.id = 'trafficSummary';
      summary.className = 'kpis';
      section.appendChild(summary);
    }
    const km = aggregateKm(data.km, data.month);
    const priorKm = aggregateKm(data.km, previousMonth(data.month));
    const hasCurrentKm = rowsAtMonth(data.km, data.month).length > 0;
    const hasPriorKm = rowsAtMonth(data.km, previousMonth(data.month)).length > 0;
    const currentCvr = km.conversionRate == null && km.traffic ? km.units / km.traffic : km.conversionRate;
    const priorCvr = priorKm.conversionRate == null && priorKm.traffic ? priorKm.units / priorKm.traffic : priorKm.conversionRate;
    const currentAdRate = km.netSales ? km.adSpend / km.netSales : null;
    const priorAdRate = priorKm.netSales ? priorKm.adSpend / priorKm.netSales : null;
    summary.innerHTML = [
      ['流量', hasCurrentKm ? count(km.traffic) : '待补充', hasCurrentKm ? changeHtml(km.traffic, hasPriorKm ? priorKm.traffic : null, 'up') : '正在读取数据…'],
      ['转化率', hasCurrentKm && currentCvr != null ? percent(currentCvr) : '待补充', hasCurrentKm ? changeHtml(currentCvr, hasPriorKm ? priorCvr : null, 'up') : '正在读取数据…'],
      ['广告花费', hasCurrentKm ? money(km.adSpend) : '待补充', hasCurrentKm ? changeHtml(km.adSpend, hasPriorKm ? priorKm.adSpend : null, 'up') : '正在读取数据…'],
      ['广告费率', hasCurrentKm && currentAdRate != null ? percent(currentAdRate) : '待补充', hasCurrentKm ? changeHtml(currentAdRate, hasPriorKm ? priorAdRate : null, 'down') : '正在读取数据…']
    ].map(([label, value, change]) => `<div class="card kpi"><div class="label">${label}</div><div class="value">${value}</div><div class="compare"><span class="compare-label">环比：</span>${change}</div></div>`).join('');
  }

  function renderSearch(data) {
    if (data.secondaryReady === false) {
      const abaSummary = document.getElementById('abaSummary');
      if (abaSummary) {
        abaSummary.innerHTML = '<div class="aba-summary-grid"><div class="small"><b>搜索词总数</b><strong>加载中</strong></div><div class="small"><b>KM覆盖搜索词</b><strong>加载中</strong></div><div class="small"><b>KM Top1站位</b><strong>加载中</strong></div><div class="small"><b>未进入Top3</b><strong>加载中</strong></div></div><div class="aba-summary-text"><b>搜索排名趋势：</b>正在加载 ABA 搜索词数据，请稍候。</div><div class="aba-summary-text"><b>KM卡位建议：</b>等待搜索词和 Top3 商品数据返回。</div>';
      }
      const top3Body = document.querySelector('#tab-search .search-top3-table tbody');
      if (top3Body) top3Body.innerHTML = '<tr><td colspan="9" class="placeholder">正在加载 ABA 搜索词与 Top3 商品数据…</td></tr>';
      return;
    }
    const opportunities = rowsAtMonth(data.opportunity, data.month);
    const abaRows = rowsAtMonth(data.aba, data.month);
    const km = aggregateKm(data.km, data.month);
    const formatShare = value => {
      if (value === null || value === undefined || value === '') return '—';
      const raw = number(value);
      return (Math.abs(raw) <= 1 ? raw * 100 : raw).toFixed(1) + '%';
    };
    const dedupeByKeyword = rows => {
      const grouped = new Map();
      rows.forEach(row => {
        const key = text(row.keyword).toLowerCase();
        if (!key) return;
        const existing = grouped.get(key);
        if (!existing || (!text(existing.asin_1) && text(row.asin_1))) grouped.set(key, row);
      });
      return [...grouped.values()];
    };
    const aba = dedupeByKeyword(abaRows).sort((a, b) => {
      const aRank = number(a.search_frequency_rank) || Number.MAX_SAFE_INTEGER;
      const bRank = number(b.search_frequency_rank) || Number.MAX_SAFE_INTEGER;
      return aRank - bRank;
    });
    const opportunityRows = dedupeByKeyword(opportunities).sort((a, b) => number(b.search_volume) - number(a.search_volume));
    const abaByKeyword = new Map(aba.map(row => [text(row.keyword).toLowerCase(), row]));
    const abaHistory = new Map();
    data.aba.forEach(row => {
      const key = text(row.keyword).toLowerCase();
      const rank = number(row.search_frequency_rank);
      if (!key || !rank) return;
      const history = abaHistory.get(key) || [];
      history.push({ month: monthOf(row), rank });
      abaHistory.set(key, history);
    });
    abaHistory.forEach(history => history.sort((a, b) => a.month.localeCompare(b.month)));
    const compactRank = value => number(value).toLocaleString('en-US', { maximumFractionDigits: 0 });
    const renderRankTrend = keyword => {
      const history = (abaHistory.get(text(keyword).toLowerCase()) || []).slice(-4);
      if (!history.length) return '<span class="placeholder">—</span>';
      const width = 180;
      const height = 70;
      const left = 8;
      const right = 8;
      const top = 10;
      const bottom = 14;
      const minRank = Math.min(...history.map(item => item.rank));
      const maxRank = Math.max(...history.map(item => item.rank));
      const span = Math.max(maxRank - minRank, 1);
      const x = index => left + (width - left - right) * index / Math.max(history.length - 1, 1);
      const y = rank => top + (height - top - bottom) * ((rank - minRank) / span);
      const points = history.map((item, index) => `${x(index).toFixed(1)},${y(item.rank).toFixed(1)}`).join(' ');
      const dots = history.map((item, index) => `<circle cx="${x(index).toFixed(1)}" cy="${y(item.rank).toFixed(1)}" r="3" fill="#fff" stroke="#3698f2" stroke-width="1.5"/>`).join('');
      const current = history[history.length - 1];
      return `<svg class="rank-trend" viewBox="0 0 ${width} ${height}" role="img" aria-label="搜索词排名趋势"><line class="chart-grid" x1="${left}" y1="${height - bottom}" x2="${width - right}" y2="${height - bottom}"/><polyline points="${points}" fill="none" stroke="#3698f2" stroke-width="2"/>${dots}<text class="chart-label" x="${width - right}" y="${Math.max(top + 9, y(current.rank) - 6).toFixed(1)}" text-anchor="end">${compactRank(current.rank)}</text></svg>`;
    };
    const period = state.searchPeriod === 'yoy' ? 'yoy' : 'mom';
    const periodLabel = period === 'yoy' ? '同比' : '环比';
    const compareMonthValue = compareMonth(data.month, period);
    const priorKm = aggregateKm(data.km, compareMonthValue);
    const currentCvr = km.conversionRate == null && km.traffic ? km.units / km.traffic : km.conversionRate;
    const priorCvr = priorKm.conversionRate == null && priorKm.traffic ? priorKm.units / priorKm.traffic : priorKm.conversionRate;
    const currentAdRate = km.netSales ? km.adSpend / km.netSales : null;
    const priorAdRate = priorKm.netSales ? priorKm.adSpend / priorKm.netSales : null;
    const periodMode = document.getElementById('searchPeriodMode');
    const trafficSection = document.getElementById('trafficSummarySection');
    if (trafficSection && !trafficSection.querySelector('[data-traffic-period-toggle]')) {
      const head = trafficSection.querySelector('.head');
      if (head) {
        const toggle = document.createElement('div');
        toggle.className = 'segmented';
        toggle.dataset.trafficPeriodToggle = 'true';
        toggle.setAttribute('aria-label', '流量与转化对比口径');
        toggle.innerHTML = '<button class="active" data-search-period="mom">环比</button><button data-search-period="yoy">同比</button>';
        head.appendChild(toggle);
      }
    }
    if (periodMode) {
      periodMode.querySelectorAll('[data-search-period]').forEach(button => {
        button.classList.toggle('active', button.dataset.searchPeriod === period);
      });
    }
    let summary = document.getElementById('trafficSummary');
    if (!summary) {
      summary = document.createElement('div');
      summary.id = 'trafficSummary';
      summary.className = 'kpis';
      const trafficSection = document.getElementById('trafficSummarySection');
      if (trafficSection) trafficSection.appendChild(summary);
      else document.getElementById('tab-search')?.prepend(summary);
    }
    renderTrafficSummary(data);

    const keywordGrid = document.querySelectorAll('#tab-search .keyword-grid .small .placeholder');
    const keywordCount = new Set(opportunityRows.map(row => text(row.keyword)).filter(Boolean)).size;
    const searchVolume = opportunityRows.reduce((total, row) => total + number(row.search_volume), 0);
    const growthCount = opportunityRows.filter(row => number(row.search_volume_growth) > 0).length;
    [count(keywordCount), count(searchVolume), count(growthCount), count(opportunityRows.filter(row => !text(row.opportunity_level)).length)]
      .forEach((value, index) => { if (keywordGrid[index]) keywordGrid[index].textContent = value; });

    const opportunityByKeyword = new Map(opportunityRows.map(row => [text(row.keyword).toLowerCase(), row]));
    const priorAbaRows = rowsAtMonth(data.aba, compareMonthValue);
    const priorAbaByKeyword = new Map(dedupeByKeyword(priorAbaRows).map(row => [text(row.keyword).toLowerCase(), row]));
    const rowRank = row => number(row?.search_frequency_rank) || null;
    const kmSlotCount = row => [1, 2, 3].filter(index => /kemimoto/i.test(`${text(row?.[`brand_${index}`])} ${text(row?.[`title_${index}`])}`)).length;
    const rankDelta = row => {
      const current = rowRank(row);
      const prior = rowRank(priorAbaByKeyword.get(text(row?.keyword).toLowerCase()));
      return current && prior ? prior - current : null;
    };
    const slotChangeHtml = row => {
      const prior = priorAbaByKeyword.get(text(row?.keyword).toLowerCase());
      if (!prior) return '<span class="placeholder">待补充</span>';
      const delta = kmSlotCount(row) - kmSlotCount(prior);
      if (!delta) return '<span>持平</span>';
      return `<span class="${delta > 0 ? 'positive' : 'negative'}">${delta > 0 ? '↑ 增加' : '↓ 减少'} ${Math.abs(delta)}个</span>`;
    };
    const formatRankTrend = row => (abaHistory.get(text(row?.keyword).toLowerCase()) || []).length < 2 ? '<span class="placeholder">单月快照</span>' : renderRankTrend(row.keyword);
    const volumeOf = row => number(row?.search_volume) || number(opportunityByKeyword.get(text(row?.keyword).toLowerCase())?.search_volume) || 0;
    const abaSummary = document.getElementById('abaSummary');
    if (abaSummary) {
      const coverageCount = aba.filter(row => kmSlotCount(row) > 0).length;
      const noCoverageCount = aba.filter(row => kmSlotCount(row) === 0).length;
      const topRankRows = aba.slice(0, 3).map(row => `${escapeHtml(text(row.keyword))}（排名${compactRank(rowRank(row))}，KM${kmSlotCount(row)}个Top3坑位）`);
      const worseningCount = aba.filter(row => rankDelta(row) != null && rankDelta(row) < 0).length;
      const improvingCount = aba.filter(row => rankDelta(row) != null && rankDelta(row) > 0).length;
      const partRows = aba.filter(row => /door|windshield|mirror|belt|roof|light|rack|storage|seat|bumper|cover|accessor|挡|门|镜|皮带|车顶|灯|架|箱|座|配件/i.test(text(row.keyword)));
      const seasonalRow = [...(partRows.length ? partRows : aba)].sort((a, b) => {
        const volumeDelta = volumeOf(b) - volumeOf(a);
        return volumeDelta || (rowRank(a) || Number.MAX_SAFE_INTEGER) - (rowRank(b) || Number.MAX_SAFE_INTEGER);
      })[0];
      const seasonalText = seasonalRow
        ? `${escapeHtml(text(seasonalRow.keyword))} 当前搜索排名 ${compactRank(rowRank(seasonalRow))}${rankDelta(seasonalRow) == null ? '，' + escapeHtml(periodLabel) + '趋势待补充' : `，${rankDelta(seasonalRow) > 0 ? '排名上升' : rankDelta(seasonalRow) < 0 ? '排名下降' : '排名持平'}`}`
        : '暂无重点车型配件词';
      const trendText = worseningCount || improvingCount
        ? `车型配件词中有 ${count(worseningCount)} 个排名下降、${count(improvingCount)} 个排名提升，优先关注下降词。`
        : `当前 ABA 仅接入 ${escapeHtml(data.month || '当前月份')} 单月快照，车型配件词的搜索排名${periodLabel}趋势待补充。`;
      const slotText = noCoverageCount
        ? `KM 在 ${count(noCoverageCount)} 个搜索词未进入 Top3，需围绕高搜索量词补充商品卡位、标题关键词和广告承接。`
        : 'KM 已覆盖当前 ABA 搜索词 Top3，继续守住核心词并监控排名变化。';
      abaSummary.innerHTML = `<div class="aba-summary-grid"><div class="small"><b>搜索词总数</b><strong>${count(aba.length)}</strong></div><div class="small"><b>KM覆盖搜索词</b><strong>${count(coverageCount)}</strong></div><div class="small"><b>KM Top1站位</b><strong>${count(aba.filter(row => /kemimoto/i.test(`${text(row.brand_1)} ${text(row.title_1)}`)).length)}</strong></div><div class="small"><b>未进入Top3</b><strong>${count(noCoverageCount)}</strong></div></div><div class="aba-summary-text"><b>搜索排名趋势：</b>${trendText}</div><div class="aba-summary-text"><b>重点车型配件词：</b>${seasonalText}</div><div class="aba-summary-text"><b>KM卡位建议：</b>${slotText}${worseningCount ? ' 排名下降词优先复核标题、关键词和广告承接。' : ''}</div><div class="aba-summary-text"><b>Top关键词：</b>${topRankRows.length ? topRankRows.join(' ＞ ') : '待补充'}</div>`;
    }
    const tables = document.querySelectorAll('#tab-search table.table');
    const top3Body = tables[0]?.tBodies[0];
    if (top3Body) {
      const top3Rows = aba.slice(0, 40);
      top3Body.innerHTML = top3Rows.length ? top3Rows.map(row => {
        const keyword = text(row.keyword);
        const productSource = abaByKeyword.get(keyword.toLowerCase()) || row;
        const products = [1, 2, 3].map(index => ({
          asin: text(productSource[`asin_${index}`]),
          title: text(productSource[`title_${index}`]),
          click: productSource[`click_share_${index}`],
          conversion: productSource[`conversion_share_${index}`],
          brand: text(productSource[`brand_${index}`])
        }));
        const kmSlots = kmSlotCount(row);
        const productCell = product => {
          if (!product.asin && !product.title) return '<span class="placeholder">待补充</span>';
          const isKm = /kemimoto/i.test(`${product.brand} ${product.title}`);
          return `<div class="search-product-cell${isKm ? ' km-product' : ''}"><span class="product-brand-badge">${isKm ? 'KM' : escapeHtml((product.brand || '竞品').slice(0, 2).toUpperCase())}</span><div><b>${escapeHtml(product.title || product.brand || '商品')}</b><span>ASIN：${escapeHtml(product.asin || '—')}　点击：${formatShare(product.click)}　转化：${formatShare(product.conversion)}</span></div></div>`;
        };
        const totalClick = products.reduce((sumValue, product) => sumValue + (Math.abs(number(product.click)) <= 1 ? number(product.click) * 100 : number(product.click)), 0);
        const totalConversion = products.reduce((sumValue, product) => sumValue + (Math.abs(number(product.conversion)) <= 1 ? number(product.conversion) * 100 : number(product.conversion)), 0);
        const rank = rowRank(row);
        return `<tr><td><b>${escapeHtml(keyword)}</b><br><span class="note">KM占Top3 ${kmSlots}个坑位</span></td><td>${rank ? compactRank(rank) : '—'}</td><td>${formatRankTrend(row)}</td><td>${kmSlots}个<br>${slotChangeHtml(row)}</td><td>${totalClick ? totalClick.toFixed(1) + '%' : '—'}</td><td>${totalConversion ? totalConversion.toFixed(1) + '%' : '—'}</td><td>${productCell(products[0])}</td><td>${productCell(products[1])}</td><td>${productCell(products[2])}</td></tr>`;
      }).join('') : '<tr><td colspan="10" class="placeholder">当前月份未上传 ABA 搜索结果与 Top3 商品位数据</td></tr>';
    }

  }

  function renderOpportunity(data) {
    const grouped = new Map();
    rowsAtMonth(data.opportunity, data.month).forEach(row => {
      const key = `${text(row.vehicle_level).toLowerCase()}|${text(row.keyword).toLowerCase()}`;
      if (key !== '|') grouped.set(key, row);
    });
    const rows = [...grouped.values()].sort((a, b) => number(b.search_volume) - number(a.search_volume));
    const summary = document.getElementById('opportunitySummary');
    const growthValue = (row, window) => {
      if (!row) return null;
      const raw = window === 90 ? (row.trend_90d ?? row.search_volume_growth) : row.trend_180d;
      if (raw === null || raw === undefined || raw === '') return null;
      if (typeof raw === 'string' && raw.includes('%')) return Number.parseFloat(raw) / 100;
      const parsed = Number(raw);
      return Number.isFinite(parsed) ? parsed : null;
    };
    const trendText = value => value == null ? '待补充' : `${value >= 0 ? '+' : ''}${(value * 100).toFixed(2)}%`;
    const trendHtml = value => value == null ? '<span class="placeholder">待补充</span>' : `<span class="${changeClass(value)}">${trendText(value)}</span>`;
    const formatShare = value => {
      if (value === null || value === undefined || value === '') return '待补充';
      const raw = number(value);
      return (Math.abs(raw) <= 1 ? raw * 100 : raw).toFixed(1) + '%';
    };
    const yearRows = rows.filter(row => /\b20\d{2}\b/.test(text(row.keyword)));
    const shortGrowthRows = rows.filter(row => growthValue(row, 90) != null && growthValue(row, 90) > 0).sort((a, b) => growthValue(b, 90) - growthValue(a, 90));
    const shortDeclineRows = rows.filter(row => growthValue(row, 90) != null && growthValue(row, 90) < 0).sort((a, b) => growthValue(a, 90) - growthValue(b, 90));
    const longDeclineCount = rows.filter(row => growthValue(row, 180) != null && growthValue(row, 180) < 0).length;
    const trendSentence = rows.length
      ? `近90天有 ${count(shortGrowthRows.length)} 个搜索词增长、${count(shortDeclineRows.length)} 个下降${longDeclineCount ? `，近180天有 ${count(longDeclineCount)} 个搜索词下降` : '，近180天趋势待补充'}。`
      : '当前月份暂无搜索词趋势数据。';
    const topGrowthText = shortGrowthRows.slice(0, 2).map(row => `“${escapeHtml(row.keyword)}” <span class="positive">${trendText(growthValue(row, 90))}</span>${growthValue(row, 180) == null ? '' : `，近180天 <span class="${changeClass(growthValue(row, 180))}">${trendText(growthValue(row, 180))}</span>`}`).join('、');
    const topDeclineText = shortDeclineRows.slice(0, 2).map(row => `“${escapeHtml(row.keyword)}” <span class="negative">${trendText(growthValue(row, 90))}</span>${growthValue(row, 180) == null ? '' : `，近180天 <span class="${changeClass(growthValue(row, 180))}">${trendText(growthValue(row, 180))}</span>`}`).join('、');
    const yearRecovery = yearRows.filter(row => growthValue(row, 90) != null && growthValue(row, 90) > 0).sort((a, b) => growthValue(b, 90) - growthValue(a, 90)).slice(0, 3);
    if (summary) {
      if (!rows.length) {
        summary.innerHTML = '<b>当前月份暂无商机探测数据。</b> 上传后将按搜索量、趋势、关键词类型和 KM 商品覆盖情况，识别优先投入的搜索需求。';
      } else {
        const keywordCount = rows.length;
        const totalVolume = rows.reduce((total, row) => total + number(row.search_volume), 0);
        const brandRows = rows.filter(row => text(row.keyword_type) === '品牌词');
        const top = rows[0];
        const vehicleName = escapeHtml(text(data.vehicleName || '当前车型'));
        summary.innerHTML = `<b>${escapeHtml(data.month || '当前月份')} · 搜索词趋势概括</b><p>1、${vehicleName}相关关键词近90天整体表现分化，${trendSentence}${topGrowthText ? `其中${topGrowthText}。` : ''}</p><p>2、${yearRows.length ? `${vehicleName}相关年份车型词共 ${count(yearRows.length)} 个，${longDeclineCount ? `近180天有 ${count(longDeclineCount)} 个仍处于下降，说明中期搜索需求偏弱。` : '近180天趋势待补充。'}` : '当前数据未识别到年份车型词，建议继续补充车型词趋势。'}</p><p>3、${topDeclineText ? `短期下降较明显的词包括${topDeclineText}，建议优先复核对应配件词的 Listing、广告承接和商品覆盖。` : '当前没有识别到近90天下降词。'}</p><p>4、${yearRecovery.length ? `部分年份车型词短期出现回升，例如${yearRecovery.map(row => `“${escapeHtml(row.keyword)}” <span class="positive">${trendText(growthValue(row, 90))}</span>`).join('、')}，但${longDeclineCount ? '中期趋势仍偏弱，建议持续观察，不宜仅依据短期增幅扩大投入。' : '近180天数据待补充。'}` : `当前共 ${count(keywordCount)} 个搜索词，合计搜索量 ${count(totalVolume)}，品牌词 ${count(brandRows.length)} 个。`}</p>`;
      }
    }
    const renderRows = (target, mode) => {
      if (!target) return;
      const registry = typeof window.getVehicleRegistryModels === 'function'
        ? window.getVehicleRegistryModels()
        : (typeof vehicles !== 'undefined' ? vehicles : []);
      const profiles = [
        { match: ['rzr'], keyword: 'rzr accessories', brands: ['rzr', 'KEMIMOTO'] },
        { match: ['ranger'], keyword: 'ranger accessories', brands: ['ranger', 'KEMIMOTO'] },
        { match: ['general'], keyword: 'general accessories', brands: ['general', 'KEMIMOTO'] },
        { match: ['talon'], keyword: 'talon accessories', brands: ['talon', 'KEMIMOTO'] },
        { match: ['pioneer'], keyword: 'pioneer accessories', brands: ['pioneer', 'KEMIMOTO'] },
        { match: ['uforce'], keyword: 'uforce accessories', brands: ['uforce', 'KEMIMOTO'] },
        { match: ['zforce'], keyword: 'zforce accessories', brands: ['zforce', 'KEMIMOTO'] }
      ];
      const normalize = value => text(value).toLowerCase().replace(/[^a-z0-9]+/g, '');
      const profileFor = model => {
        const normalized = normalize(model?.name || model?.id);
        return profiles.find(item => item.match.some(alias => normalized.includes(alias))) || null;
      };
      const findKeywordRow = (keyword, expectedType) => {
        const exact = rows.filter(row => text(row.keyword).toLowerCase() === keyword.toLowerCase());
        return exact.find(row => !expectedType || !text(row.keyword_type) || text(row.keyword_type) === expectedType) || exact[0] || null;
      };
      const formatKeywordMetric = row => row ? count(row.search_volume) : '<span class="placeholder">待补充</span>';
      const judgmentFor = row => row ? (growthValue(row, 90) > 0 ? '增长机会' : growthValue(row, 90) < 0 ? '需求下降' : '趋势持平') : '待补充';
      const renderRow = (model, keyword, row, label) => {
        const status = row ? '已匹配' : '待补充对应关键词';
        return `<tr data-vehicle-id="${escapeHtml(model.id || '')}" data-name="${escapeHtml(model.name || '').toLowerCase()}"><td><b>${escapeHtml(model.name || '未命名车型')}</b></td><td><b>${escapeHtml(label || keyword)}</b></td><td>${formatKeywordMetric(row)}</td><td>${trendHtml(growthValue(row, 90))}</td><td>${trendHtml(growthValue(row, 180))}</td><td>${status}</td><td><span class="status">${judgmentFor(row)}</span></td></tr>`;
      };
      const secondaryRows = registry.map(model => {
        const profile = profileFor(model);
        const keyword = profile?.keyword || '待补充';
        return renderRow(model, keyword, profile ? findKeywordRow(keyword, '二级车型词') : null, keyword);
      });
      const brandRows = registry.flatMap(model => {
        const profile = profileFor(model);
        const brands = profile?.brands || [];
        return brands.map(brand => renderRow(model, brand, findKeywordRow(brand, '品牌词'), brand));
      });
      const output = mode === 'brand' ? brandRows : secondaryRows;
      target.innerHTML = output.length
        ? output.join('')
        : `<tr><td colspan="7" class="placeholder">未配置${mode === 'brand' ? '品牌' : '二级车型'}关键词</td></tr>`;
    };
    renderRows(document.getElementById('detectorSecondaryRows'), 'secondary');
    renderRows(document.getElementById('detectorBrandRows'), 'brand');
    const abaByKeyword = new Map(rowsAtMonth(data.aba, data.month).map(row => [text(row.keyword).toLowerCase(), row]));
    const valueOr = (value, fallback) => value === null || value === undefined || value === '' ? fallback : value;
    const opportunityProductCell = (abaRow, index) => {
      const asin = text(abaRow?.[`asin_${index}`]);
      const title = text(abaRow?.[`title_${index}`]);
      const brand = text(abaRow?.[`brand_${index}`]);
      if (!asin && !title && !brand) return '<div class="opportunity-product-cell placeholder">待补充</div>';
      const isKm = /kemimoto/i.test(`${brand} ${title}`);
      return `<div class="opportunity-product-cell${isKm ? ' km-product' : ''}"><b>${escapeHtml(title || brand || '商品')}</b><span>${asin ? `ASIN：${escapeHtml(asin)}` : 'ASIN：待补充'}</span>${isKm ? '<em>KM占位</em>' : ''}</div>`;
    };
    const detailTarget = document.getElementById('detailOpportunityRows');
    if (detailTarget) {
      if (!rows.length) {
        detailTarget.innerHTML = '<tr><td colspan="8" class="placeholder">未上传商机探测数据</td></tr>';
      } else {
        detailTarget.innerHTML = rows.slice(0, 60).map(row => {
          const abaRow = abaByKeyword.get(text(row.keyword).toLowerCase());
          const clickShare = valueOr(abaRow?.click_share, row.click_share);
          const conversionShare = valueOr(abaRow?.conversion_share, valueOr(row.conversion_share, row.search_conversion_rate));
          return `<tr><td><b>${escapeHtml(row.keyword)}</b></td><td>${count(row.search_volume)}</td><td>${trendHtml(growthValue(row, 90))}</td><td>${trendHtml(growthValue(row, 180))}</td><td>${formatShare(clickShare)}</td><td>${formatShare(conversionShare)}</td><td>${opportunityProductCell(abaRow, 1)}</td><td>${opportunityProductCell(abaRow, 2)}</td></tr>`;
        }).join('');
      }
    }
    // 总览商机表按车型配置展示。当前详情页只加载当前车型数据，不能把同一批数据套用到全部车型行。
  }
  function renderFbt(data) {
    const vehicleName = text(data.vehicleName || '当前车型');
    const vehicleLabel = escapeHtml(vehicleName);
    const monthLabel = escapeHtml(data.month || '当前月份');
    const actualFbtMonths = [...new Set((data.fbt || [])
      .filter(row => text(row.record_type) !== 'FBT年度目标' && monthOf(row))
      .map(monthOf))].sort();
    const actualFbtMonthCount = actualFbtMonths.length;
    const title = document.getElementById('fbtModuleTitle');
    const scope = document.getElementById('fbtModuleScope');
    const badge = document.getElementById('fbtVehicleBadge');
    const metricTitle = document.getElementById('fbtMetricTitle');
    const mappingTitle = document.getElementById('fbtMappingTitle');
    if (title) title.textContent = `${vehicleName} FBT关联销售效果`;
    if (scope) scope.textContent = `当前车型：${vehicleName}｜数据月份：${data.month || '当前月份'}｜FBT实际月份：${actualFbtMonthCount}/13｜仅统计该车型已映射的 KEMIMOTO ASIN、订单和 FBT 采集结果`;
    if (badge) badge.textContent = `${vehicleName} · ${data.month || '当前月份'} · FBT实际 ${actualFbtMonthCount}/13月`;
    if (metricTitle) metricTitle.textContent = `${vehicleName} FBT购买率与覆盖率汇总`;
    if (mappingTitle) mappingTitle.textContent = `${vehicleName} FBT数据映射与覆盖状态`;
    document.querySelectorAll('[data-fbt-label]').forEach(element => {
      const labels = {
        'purchase-rate': `${vehicleName} FBT关联购买率`,
        'coverage-rate': `${vehicleName} FBT关联覆盖率`,
        'purchase-count': `${vehicleName} 关联购买订单`,
        'coverage-count': `${vehicleName} 已确认FBT覆盖ASIN数`
      };
      element.textContent = labels[element.dataset.fbtLabel] || element.textContent;
    });
    const rows = rowsAtMonth(data.fbt, data.month).filter(row => text(row.record_type) !== 'FBT年度目标');
    const latestByMetric = new Map();
    rows.forEach(row => {
      const key = text(row.metric_type);
      const previous = latestByMetric.get(key);
      if (!previous || text(row.created_at) > text(previous.created_at)) latestByMetric.set(key, row);
    });
    const purchase = latestByMetric.get('association_rate');
    const coverage = latestByMetric.get('coverage_rate');
    const targetRows = (data.fbt || []).filter(row => text(row.record_type) === 'FBT年度目标');
    const targetFor = metric => {
      const year = text(data.month).slice(0, 4);
      return targetRows
        .filter(row => text(row.metric_type) === metric && (!year || monthOf(row).slice(0, 4) === year))
        .sort((a, b) => text(b.created_at).localeCompare(text(a.created_at)))[0] || null;
    };
    const purchaseTarget = targetFor('association_rate');
    const coverageTarget = targetFor('coverage_rate');
    const purchaseRate = purchase?.purchase_rate == null ? null : rateNumber(purchase.purchase_rate);
    const coverageRate = coverage?.purchase_rate == null ? null : rateNumber(coverage.purchase_rate);
    const purchaseTargetRate = purchaseTarget?.purchase_rate == null ? null : rateNumber(purchaseTarget.purchase_rate);
    const coverageTargetRate = coverageTarget?.purchase_rate == null ? null : rateNumber(coverageTarget.purchase_rate);
    const gapText = (actual, target) => {
      if (actual == null || target == null) return '待补充';
      const gap = actual - target;
      return `${gap >= 0 ? '+' : ''}${(gap * 100).toFixed(1)}个百分点`;
    };
    const gapClass = (actual, target) => actual == null || target == null ? '' : actual >= target ? 'positive' : 'negative';
    const conclusion = document.getElementById('fbtConclusion');
    if (conclusion) {
      if (!purchase && !coverage) {
        conclusion.innerHTML = `<b>${vehicleLabel} FBT经营结论</b><p>当前月份暂无 FBT 汇总数据，上传 FBT 采集结果和订单数据后，将判断关联购买是否形成实际销售机会。</p>`;
      } else {
        const purchaseSentence = purchaseRate == null
          ? '关联购买率待补充'
          : `关联购买率为 <strong>${percent(purchaseRate)}</strong>${purchaseTargetRate == null ? '' : `，年度目标 ${percent(purchaseTargetRate)}，目标差距 <span class="${gapClass(purchaseRate, purchaseTargetRate)}">${gapText(purchaseRate, purchaseTargetRate)}</span>`}`;
        const coverageSentence = coverageRate == null
          ? '关联覆盖率待补充'
          : `关联覆盖率为 <strong>${percent(coverageRate)}</strong>${coverageTargetRate == null ? '' : `，年度目标 ${percent(coverageTargetRate)}，目标差距 <span class="${gapClass(coverageRate, coverageTargetRate)}">${gapText(coverageRate, coverageTargetRate)}</span>`}`;
        const action = coverageRate != null && coverageTargetRate != null && coverageRate < coverageTargetRate
          ? '当前优先动作是扩大高销量 ASIN 的 FBT覆盖，并检查详情页关联推荐承接。'
          : purchaseRate != null && purchaseTargetRate != null && purchaseRate < purchaseTargetRate
            ? '当前覆盖已达到目标，但关联购买率仍低于目标，优先检查组合匹配、价格和详情页推荐位置。'
            : coverageRate != null && purchaseRate != null && (coverageTargetRate == null || coverageRate >= coverageTargetRate) && (purchaseTargetRate == null || purchaseRate >= purchaseTargetRate)
              ? '当前 FBT关联链路已形成，建议固化高频组合并复制到相近子车型。'
              : '当前先补齐覆盖率和购买率数据，再判断具体经营动作。';
        conclusion.innerHTML = `<b>${vehicleLabel} FBT经营结论</b><p>${purchaseSentence}。${coverageSentence}。</p><p>${action}</p>`;
      }
    }
    const kpiMeta = document.querySelector('[data-fbt-kpi-meta="purchase-rate"]');
    if (kpiMeta) kpiMeta.innerHTML = `年度目标：${purchaseTargetRate == null ? '待补充' : percent(purchaseTargetRate)}<br>目标差距：<span class="${gapClass(purchaseRate, purchaseTargetRate)}">${gapText(purchaseRate, purchaseTargetRate)}</span>`;
    const coverageMeta = document.querySelector('[data-fbt-kpi-meta="coverage-rate"]');
    if (coverageMeta) coverageMeta.innerHTML = `年度目标：${coverageTargetRate == null ? '待补充' : percent(coverageTargetRate)}<br>目标差距：<span class="${gapClass(coverageRate, coverageTargetRate)}">${gapText(coverageRate, coverageTargetRate)}</span>`;
    const purchaseCountMeta = document.querySelector('[data-fbt-kpi-meta="purchase-count"]');
    if (purchaseCountMeta) purchaseCountMeta.innerHTML = `KM订单总数：${purchase ? count(purchase.main_order_count) : '待补充'}`;
    const coverageCountMeta = document.querySelector('[data-fbt-kpi-meta="coverage-count"]');
    if (coverageCountMeta) coverageCountMeta.innerHTML = coverage
      ? `KM ASIN总数：${count(coverage.main_order_count)}<br>该卡片为已确认有关联的 ASIN 数`
      : 'KM ASIN总数：待补充';
    const trendTarget = document.getElementById('fbtTrendChart');
    if (trendTarget) {
      const trendBadge = trendTarget.closest('.fbt-trend-card')?.querySelector('.period-label');
      if (trendBadge) trendBadge.textContent = `已接入 ${actualFbtMonthCount}/13 个实际月份`;
      const latestMonthMetric = new Map();
      (data.fbt || []).filter(row => text(row.record_type) !== 'FBT年度目标' && monthOf(row)).forEach(row => {
        const key = `${monthOf(row)}|${text(row.metric_type)}`;
        const previous = latestMonthMetric.get(key);
        if (!previous || text(row.created_at) > text(previous.created_at)) latestMonthMetric.set(key, row);
      });
      const trendMonths = [...new Set([...latestMonthMetric.keys()].map(key => key.split('|')[0]))].sort().slice(-13);
      const trendRows = trendMonths.map(month => ({ month, purchase: latestMonthMetric.get(`${month}|association_rate`), coverage: latestMonthMetric.get(`${month}|coverage_rate`) }));
      const values = trendRows.flatMap(row => [row.purchase?.purchase_rate, row.coverage?.purchase_rate]).filter(value => value !== null && value !== undefined).map(rateNumber);
      if (trendRows.length < 2 || !values.length) {
        trendTarget.querySelector('svg').innerHTML = '';
        const empty = trendTarget.querySelector('.chart-empty');
        empty.innerHTML = actualFbtMonthCount === 0
          ? '<b>FBT趋势：暂无月度实际数据</b><br>请按月份上传 6A 关联覆盖率和 6B 关联购买率数据'
          : `<b>FBT趋势：已接入 ${actualFbtMonthCount}/13 个实际月份</b><br>当前只有 ${actualFbtMonths.map(month => `${month.slice(0, 4)}年${Number(month.slice(5, 7))}月`).join('、')}，再补充至少 1 个月后显示趋势`;
        empty.style.display = '';
      } else {
        trendTarget.querySelector('.chart-empty').style.display = 'none';
        const width = 760;
        const height = 285;
        const left = 58;
        const right = 24;
        const top = 22;
        const bottom = 47;
        const maxValue = Math.max(...values, purchaseTargetRate || 0, coverageTargetRate || 0, 0.1);
        const x = index => left + (width - left - right) * index / Math.max(trendRows.length - 1, 1);
        const y = value => top + (height - top - bottom) * (1 - value / maxValue);
        const line = (metric, color) => {
          const points = trendRows.map((row, index) => row[metric] ? `${x(index).toFixed(1)},${y(rateNumber(row[metric].purchase_rate)).toFixed(1)}` : '').filter(Boolean).join(' ');
          const dots = trendRows.map((row, index) => row[metric] ? `<circle cx="${x(index).toFixed(1)}" cy="${y(rateNumber(row[metric].purchase_rate)).toFixed(1)}" r="3" fill="#fff" stroke="${color}" stroke-width="1.7"/><text class="chart-value" fill="${color}" x="${x(index).toFixed(1)}" y="${Math.max(top + 10, y(rateNumber(row[metric].purchase_rate)) - 8).toFixed(1)}" text-anchor="middle">${percent(rateNumber(row[metric].purchase_rate))}</text>` : '').join('');
          return points ? `<polyline points="${points}" fill="none" stroke="${color}" stroke-width="2.5"/>${dots}` : '';
        };
        const grid = [0, 0.25, 0.5, 0.75, 1].map(step => { const value = maxValue * step; const yy = y(value); return `<line class="chart-grid" x1="${left}" y1="${yy.toFixed(1)}" x2="${width - right}" y2="${yy.toFixed(1)}"/><text class="chart-label" x="${left - 8}" y="${(yy + 4).toFixed(1)}" text-anchor="end">${percent(value)}</text>`; }).join('');
        const labels = trendRows.map((row, index) => `<text class="chart-label" x="${x(index).toFixed(1)}" y="${height - 18}" text-anchor="middle">${escapeHtml(row.month.slice(5))}月</text>`).join('');
        const targetLine = purchaseTargetRate == null ? '' : `<line x1="${left}" y1="${y(purchaseTargetRate).toFixed(1)}" x2="${width - right}" y2="${y(purchaseTargetRate).toFixed(1)}" stroke="#b87510" stroke-width="1.5" stroke-dasharray="5 4"/><text class="chart-label" fill="#b87510" x="${width - right}" y="${Math.max(top + 10, y(purchaseTargetRate) - 5).toFixed(1)}" text-anchor="end">目标 ${percent(purchaseTargetRate)}</text>`;
        trendTarget.querySelector('svg').innerHTML = `${grid}<line class="chart-axis" x1="${left}" y1="${top}" x2="${left}" y2="${height - bottom}"/><line class="chart-axis" x1="${left}" y1="${height - bottom}" x2="${width - right}" y2="${height - bottom}"/>${targetLine}${line('purchase', '#3267d6')}${line('coverage', '#0b946d')}${labels}`;
      }
    }
    const parseNoteNumber = (value, pattern) => {
      const match = text(value).match(pattern);
      return match ? Number(match[1]) : null;
    };
    const collected = parseNoteNumber(coverage?.notes, /已采集\s*(\d+)/);
    const orderLines = parseNoteNumber(purchase?.notes, /订单明细\s*(\d+)\s*行/);
    const matchedSkuLines = parseNoteNumber(purchase?.notes, /SKU\s*匹配\s*(\d+)\s*行/);
    const values = [
      purchaseRate == null ? '待补充' : percent(purchaseRate),
      coverageRate == null ? '待补充' : percent(coverageRate),
      count(purchase?.purchase_count || 0),
      count(coverage?.related_item_count || 0)
    ];
    document.querySelectorAll('#tab-association .kpi .value').forEach((element, index) => {
      if (values[index] !== undefined) element.textContent = values[index];
    });

    const body = document.getElementById('fbtMetricRows');
    if (body) {
      const summaryRows = [coverage, purchase].filter(Boolean);
      body.innerHTML = summaryRows.length ? summaryRows.map(row => {
        const isCoverage = row.metric_type === 'coverage_rate';
        const confirmed = isCoverage ? row.related_item_count : row.purchase_count;
        const total = row.main_order_count;
        const label = isCoverage ? `${vehicleName} FBT关联覆盖率` : `${vehicleName} FBT关联购买率`;
        const definition = isCoverage ? `${vehicleName} 已确认有关联的 KEMIMOTO ASIN / ${vehicleName} KEMIMOTO ASIN 总数` : `${vehicleName} 发生关联购买订单 / ${vehicleName} KM订单总数`;
        return `<tr><td>${label}</td><td>${definition}</td><td>${count(confirmed)}</td><td>${count(total)}</td><td>${percent(rateNumber(row.purchase_rate))}</td><td>${escapeHtml(row.notes || '已接入汇总指标')}</td><td><span class="status">已接入</span></td></tr>`;
      }).join('') : '<tr><td colspan="7" class="placeholder">当前月份没有 FBT 汇总数据</td></tr>';
    }

    const mapping = document.getElementById('fbtMappingSummary');
    if (!mapping) return;
    if (!coverage && !purchase) {
      mapping.innerHTML = '<b>待补充</b><span>当前月份没有可复用的 FBT 汇总记录。</span>';
      return;
    }
    const coverageText = coverage
      ? `${vehicleName} 市场数据按品牌 = KEMIMOTO 且包含 ASIN 作为主集合，共 ${count(coverage.main_order_count)} 个 ASIN。FBT采集已核实 ${collected == null ? '—' : count(collected)} 个，确认有关联 ${count(coverage.related_item_count)} 个。这里的 ${count(coverage.related_item_count)} 个是已确认覆盖的下限，不代表 KM 全部 ASIN 数。`
      : '未找到 FBT 覆盖率汇总记录。';
    const purchaseText = purchase
      ? `${vehicleName} KM订单使用平台 SKU 映射到 ASIN 后计算，关联订单 ${count(purchase.purchase_count)} / KM订单 ${count(purchase.main_order_count)}。${orderLines == null ? '' : `订单明细 ${count(orderLines)} 行，SKU匹配 ${count(matchedSkuLines ?? 0)} 行。`}`
      : '未找到 FBT 关联购买率汇总记录。';
    mapping.innerHTML = `<b>${vehicleLabel} · ${monthLabel} 已复用现有上传数据</b><div class="fbt-mapping-list"><div class="fbt-mapping-row"><strong>${vehicleLabel} 市场 ASIN 映射</strong><span>${coverageText}</span></div><div class="fbt-mapping-row"><strong>${vehicleLabel} 订单关联映射</strong><span>${purchaseText}</span></div><div class="fbt-mapping-row"><strong>${vehicleLabel} 明细范围</strong><span>当前数据库保存的是该车型的汇总指标，没有保存主 ASIN、关联 ASIN 和关联 SKU 明细，因此此处不显示跨车型或空排名表。</span></div></div>`;
  }
  function renderCompetition() {
    document.getElementById('refundAnalysis')?.remove();
  }
  function renderRefundAnalysis(data) {
    if (!document.getElementById('refundAnalysisPolish')) {
      const style = document.createElement('style');
      style.id = 'refundAnalysisPolish';
      style.textContent = '.refund-category-filter{margin:10px 0 14px;padding:12px 14px;border:1px solid #d9e4ef;border-radius:10px;background:#f8fbff}.refund-filter-heading{display:flex;justify-content:space-between;gap:12px;align-items:flex-start}.refund-filter-heading b{display:block;color:#173f73;font-size:13px}.refund-filter-heading span{display:block;color:#718096;font-size:11px;margin-top:3px}.refund-filter-current{white-space:nowrap;color:#173f73!important;font-weight:700!important}.refund-filter-controls{display:flex;gap:8px;margin-top:10px}.refund-category-search,.refund-category-select{height:36px;border:1px solid #cbd8e6;border-radius:8px;background:#fff;color:#40536b;padding:0 10px}.refund-category-search{flex:1;min-width:180px}.refund-category-select{min-width:240px}.refund-quick-categories{display:flex;gap:7px;flex-wrap:wrap;margin-top:10px}.refund-quick-categories:not(.is-searching) .segmented-button:nth-child(n+8){display:none}.segmented-button{border:1px solid #cbd8e6;border-radius:999px;padding:6px 11px;background:#fff;color:#40536b;cursor:pointer;font-weight:650}.segmented-button.active{background:#173f73;border-color:#173f73;color:#fff}.refund-detail-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:0 0 14px}.refund-detail-item{padding:10px 12px;border:1px solid #d9e4ef;border-radius:9px;background:#f8fbff;min-width:0}.refund-detail-item span{display:block;color:#718096;font-size:11px}.refund-detail-item b{display:block;margin-top:4px;color:#173f73;font-size:13px;line-height:1.35}@media(max-width:720px){.refund-filter-heading{display:block}.refund-filter-current{margin-top:6px}.refund-filter-controls{display:grid}.refund-category-select{min-width:0}.refund-detail-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}';
      document.head.appendChild(style);
    }
    const marketRows = rowsAtMonth(data.market, data.month).filter(row => number(row.km_sales) > 0);
    const kmRowsCurrent = rowsAtMonth(data.km, data.month);
    const marketEmbeddedSales = sum(marketRows, 'km_sales');
    const marketEmbeddedRefund = sum(marketRows, 'km_refund_amount');
    const useKmSummary = kmRowsCurrent.length > 0 && (marketEmbeddedSales <= 0 || marketEmbeddedRefund <= 0);
    if (!marketRows.length && !kmRowsCurrent.length) return;
    const yoyMonth = compareMonth(data.month, 'yoy');
    const priorMarketRows = rowsAtMonth(data.market, yoyMonth).filter(row => number(row.km_sales) > 0);
    const priorKmRows = rowsAtMonth(data.km, yoyMonth);
    const complaints = rowsAtMonth(data.complaints, data.month);
    const priorComplaints = rowsAtMonth(data.complaints, yoyMonth);
    const categoryName = row => text(row.category_name || row.product_name || row.category || '未分类');
    const normalize = value => text(value).toLowerCase().replace(/\s+/g, '');
    const groupCategory = rows => {
      const groups = new Map();
      rows.forEach(row => {
        const name = categoryName(row);
        const item = groups.get(name) || { name, sales: 0, refund: 0, units: 0, rows: [] };
        item.sales += number(row.km_sales);
        item.refund += number(row.km_refund_amount);
        item.units += number(row.km_units);
        item.rows.push(row);
        groups.set(name, item);
      });
      return groups;
    };
    const currentGroups = groupCategory(marketRows);
    const priorGroups = groupCategory(priorMarketRows);
    const totalOf = groups => [...groups.values()].reduce((total, item) => ({
      sales: total.sales + item.sales,
      refund: total.refund + item.refund,
      units: total.units + item.units
    }), { sales: 0, refund: 0, units: 0 });
    const currentMarketTotal = totalOf(currentGroups);
    const priorMarketTotal = totalOf(priorGroups);
    const currentKmTotal = { sales: sum(kmRowsCurrent, 'sales'), refund: sum(kmRowsCurrent, 'refund_amount'), units: sum(kmRowsCurrent, 'units') };
    const priorKmTotal = { sales: sum(priorKmRows, 'sales'), refund: sum(priorKmRows, 'refund_amount'), units: sum(priorKmRows, 'units') };
    const currentTotal = useKmSummary ? currentKmTotal : currentMarketTotal;
    const priorTotal = useKmSummary ? priorKmTotal : priorMarketTotal;
    const rateOf = item => item && item.sales > 0 && (item.refund > 0 || !useKmSummary) ? item.refund / item.sales : null;
    const refundLabel = row => {
      const raw = text(row.complaint_secondary_label || row.secondary_label || row.complaint_text || row.complaint_type);
      const parts = raw.split('|').map(part => text(part)).filter(Boolean);
      return parts.length > 1 ? parts[parts.length - 1] : (text(row.complaint_type) || raw || '未分类');
    };
    const isRefundComplaint = row => Boolean(row);
    const refundComplaints = complaints.filter(isRefundComplaint);
    const priorRefundComplaints = priorComplaints.filter(isRefundComplaint);
    const groupLabels = rows => {
      const groups = new Map();
      rows.forEach(row => {
        const label = refundLabel(row);
        groups.set(label, (groups.get(label) || 0) + 1);
      });
      return groups;
    };
    const currentLabels = groupLabels(refundComplaints);
    const complaintCategoryMatches = (row, selected) => !selected || normalize(categoryName(row)) === normalize(selected) || normalize(categoryName(row)).includes(normalize(selected)) || normalize(selected).includes(normalize(categoryName(row)));
    const systemSkuByAsin = new Map();
    data.complaints.forEach(row => {
      const asin = text(row.asin).toUpperCase();
      const sku = text(row.system_sku || row.sku || row.platform_sku);
      if (asin && sku && !systemSkuByAsin.has(asin)) systemSkuByAsin.set(asin, sku);
    });
    const displayGroups = useKmSummary ? [] : [...currentGroups.values()].filter(item => item.name !== '未分类');
    const topCategories = displayGroups.sort((a, b) => b.refund - a.refund).slice(0, 3);
    const categoryOptions = displayGroups.sort((a, b) => b.refund - a.refund).map(item => item.name);
    const render = selectedName => {
      const selected = selectedName && currentGroups.has(selectedName) ? currentGroups.get(selectedName) : null;
      const selectedPrior = selected ? priorGroups.get(selected.name) : null;
      const selectedRows = selected ? selected.rows : marketRows;
      const selectedTotal = selected || currentTotal;
      const selectedPriorTotal = selectedPrior || priorTotal;
      const currentRate = rateOf(selectedTotal);
      const priorRate = rateOf(selectedPriorTotal);
      const topReasons = [...currentLabels.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
      const selectedComplaintRows = refundComplaints.filter(row => complaintCategoryMatches(row, selectedName));
      const selectedPriorComplaintRows = priorRefundComplaints.filter(row => complaintCategoryMatches(row, selectedName));
      const labelRows = selectedName
        ? [...groupLabels(selectedComplaintRows).entries()].sort((a, b) => b[1] - a[1]).slice(0, 10)
        : topReasons;
      const selectedPriorLabels = groupLabels(selectedPriorComplaintRows);
      const labelTotal = selectedComplaintRows.length || refundComplaints.length || 1;
      const skuMap = new Map();
      selectedRows.forEach(row => {
        const asin = text(row.asin).toUpperCase();
        const sku = text(row.system_sku || row.sku || row.platform_sku) || systemSkuByAsin.get(asin) || (asin ? `ASIN ${asin}` : '待匹配');
        const item = skuMap.get(sku) || { sku, asin, sales: 0, refund: 0, units: 0, complaintCount: 0, labels: new Map() };
        item.sales += number(row.km_sales);
        item.refund += number(row.km_refund_amount);
        item.units += number(row.km_units);
        selectedComplaintRows.filter(complaint => text(complaint.asin).toUpperCase() === asin).forEach(complaint => {
          const label = refundLabel(complaint);
          item.labels.set(label, (item.labels.get(label) || 0) + 1);
        });
        skuMap.set(sku, item);
      });
      selectedComplaintRows.forEach(complaint => {
        const asin = text(complaint.asin).toUpperCase();
        const sku = text(complaint.system_sku || complaint.sku || complaint.platform_sku) || systemSkuByAsin.get(asin) || (asin ? `ASIN ${asin}` : '待匹配');
        const item = skuMap.get(sku) || { sku, asin, sales: 0, refund: 0, units: 0, complaintCount: 0, labels: new Map() };
        item.complaintCount += 1;
        const label = refundLabel(complaint);
        item.labels.set(label, (item.labels.get(label) || 0) + 1);
        skuMap.set(sku, item);
      });
      const topSkus = [...skuMap.values()]
        .filter(item => item.refund > 0 || item.complaintCount > 0)
        .sort((a, b) => b.refund - a.refund || b.complaintCount - a.complaintCount)
        .slice(0, 10);
      const topReason = labelRows[0]?.[0] || '暂无退款原因';
      const topReasonCount = labelRows[0]?.[1] || 0;
      const topSku = topSkus[0]?.sku || '待匹配';
      const topSkuRefund = topSkus[0]?.refund || 0;
      const topSkuRate = topSkus[0] ? rateOf(topSkus[0]) : null;
      const trendMonths = [...new Set([...data.market, ...data.km].map(monthOf).filter(Boolean))].sort().slice(-13);
      const trendValues = trendMonths.map(month => {
        if (useKmSummary) {
          const monthlyKm = rowsAtMonth(data.km, month);
          const sales = sum(monthlyKm, 'sales');
          return sales > 0 ? sum(monthlyKm, 'refund_amount') / sales : null;
        }
        const groups = groupCategory(rowsAtMonth(data.market, month).filter(row => number(row.km_sales) > 0));
        const item = selectedName ? groups.get(selectedName) : totalOf(groups);
        return rateOf(item || { sales: 0, refund: 0 });
      });
      const trendMax = Math.max(...trendValues.map(value => number(value)), 0.01);
      const trendChart = trendMonths.length ? (() => {
        const width = 760;
        const height = 260;
        const left = 36;
        const right = 10;
        const top = 18;
        const bottom = 54;
        const plotWidth = width - left - right;
        const plotHeight = height - top - bottom;
        const slot = plotWidth / trendMonths.length;
        const barWidth = Math.max(12, Math.min(34, slot * 0.72));
        const bars = trendMonths.map((month, index) => {
          const value = number(trendValues[index]);
          const barHeight = value / trendMax * plotHeight;
          const x = left + index * slot + (slot - barWidth) / 2;
          const y = top + plotHeight - barHeight;
          const fill = month === data.month ? '#2f78bb' : (month < data.month ? '#9db2c5' : '#2f78bb');
          return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barWidth.toFixed(1)}" height="${Math.max(2, barHeight).toFixed(1)}" fill="${fill}"/><text class="refund-chart-value" x="${(x + barWidth / 2).toFixed(1)}" y="${Math.max(12, y - 6).toFixed(1)}" text-anchor="middle">${percent(value)}</text><text class="refund-chart-label" transform="translate(${(x + barWidth / 2).toFixed(1)} ${height - 17}) rotate(-45)" text-anchor="end">${month.slice(2)}</text>`;
        }).join('');
        return `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="退款率月度趋势"><line class="refund-chart-axis" x1="${left}" y1="${top + plotHeight}" x2="${width - right}" y2="${top + plotHeight}"/><line class="refund-chart-axis" x1="${left}" y1="${top}" x2="${left}" y2="${top + plotHeight}"/>${bars}</svg>`;
      })() : '<div class="refund-empty">暂无退款月度数据</div>';
      const categoryCards = topCategories.concat([{ name: '三级品类合计', ...currentTotal }]).map(item => {
        const prior = item.name === '三级品类合计' ? priorTotal : (priorGroups.get(item.name) || { sales: 0, refund: 0 });
        const rate = rateOf(item);
        const priorItemRate = rateOf(prior);
        const delta = rate != null && priorItemRate != null ? pointChangeText(rate, priorItemRate) : '—';
        return `<div class="refund-kpi-card"><div class="refund-kpi-name">${escapeHtml(item.name)}</div><div class="refund-kpi-value">${rate == null ? '待补充' : percent(rate)}</div><div class="refund-kpi-meta">退款 ${money(item.refund)} / 销售额 ${money(item.sales)}　<span>同比 ${escapeHtml(delta)}</span></div></div>`;
      }).join('');
      const reasonTable = labelRows.length ? labelRows.map(([label, value]) => {
        const prior = selectedPriorLabels.get(label) || 0;
        return `<tr><td><b>${escapeHtml(label)}</b></td><td>${count(value)}</td><td>${(value / labelTotal * 100).toFixed(1)}%</td><td class="${value >= prior && prior ? 'negative' : 'positive'}">${prior ? changeText(value, prior) : '新增'}</td></tr>`;
      }).join('') : '<tr><td colspan="4" class="placeholder">暂无可识别的退款原因</td></tr>';
      const skuTable = topSkus.length ? topSkus.map(item => {
        const labelEntries = [...item.labels.entries()].sort((a, b) => b[1] - a[1]);
        const topLabel = labelEntries[0]?.[0] || '暂无客诉原因';
        const complaintCount = labelEntries.reduce((total, [, value]) => total + value, 0);
        const complaintShare = labelTotal > 0 ? `${(complaintCount / labelTotal * 100).toFixed(1)}%` : '0.0%';
        const refundRate = item.sales > 0 && item.refund > 0 ? percent(item.refund / item.sales) : '—';
        const refundAmount = item.refund > 0 ? money(item.refund) : '—';
        return `<tr><td><b>${escapeHtml(item.sku)}</b></td><td>${refundAmount}</td><td>${refundRate}</td><td>${count(item.complaintCount || 0)}</td><td>${escapeHtml(topLabel)}</td><td>${complaintShare}</td></tr>`;
      }).join('') : '<tr><td colspan="6" class="placeholder">暂无可匹配的退款或客诉 SKU</td></tr>';
      const skuTotalRefund = selectedTotal.refund || 1;
      const currentPeriodText = selectedName ? `${selectedName} ${data.month}` : `三级品类合计 ${data.month}`;
      const priorPeriodText = selectedName ? `${selectedName} ${yoyMonth}` : `三级品类合计 ${yoyMonth}`;
      const refundChange = currentRate != null && priorRate != null ? pointChangeText(currentRate, priorRate) : '—';
      const complaintChange = priorRefundComplaints.length ? changeText(selectedComplaintRows.length || refundComplaints.length, selectedPriorComplaintRows.length || priorRefundComplaints.length) : '—';
      const topReasonPrior = selectedPriorLabels.get(topReason) || 0;
      const detail = `<div class="refund-detail-grid"><div class="refund-detail-item"><span>当前三级品类</span><b>${escapeHtml(selectedName || '三级品类合计')}</b></div><div class="refund-detail-item"><span>${escapeHtml(priorPeriodText)}</span><b>${money(selectedPriorTotal.refund)} · ${priorRate == null ? '待补充' : percent(priorRate)}</b></div><div class="refund-detail-item"><span>${escapeHtml(currentPeriodText)}</span><b>${money(selectedTotal.refund)} · ${currentRate == null ? '待补充' : percent(currentRate)}</b></div><div class="refund-detail-item"><span>同比与首要原因</span><b>${escapeHtml(refundChange)} · ${escapeHtml(topReason)} ${topReasonPrior ? changeText(topReasonCount, topReasonPrior) : '新增'}</b></div></div>`;
      const title = `近13个月退款趋势（${escapeHtml(trendMonths[0] || yoyMonth || '—')}—${escapeHtml(data.month || '当前月份')}）`;
      const insight = `退款金额 ${money(selectedTotal.refund)}，退款率 ${currentRate == null ? '待补充' : percent(currentRate)}，同比 ${escapeHtml(refundChange)}；${escapeHtml(topReason)}占退款/售后标签 ${selectedComplaintRows.length ? (topReasonCount / labelTotal * 100).toFixed(1) : '0.0'}%。`;
      const topSkuComplaintCount = topSkus[0]?.complaintCount || 0;
      const trouble = `${escapeHtml(topReason)}是首要退款原因，重点 SKU ${escapeHtml(topSku)}${topSkuRefund > 0 ? ` 退款 ${money(topSkuRefund)}${topSkuRate == null ? '' : `，退款率 ${percent(topSkuRate)}`}` : ` 客诉 ${count(topSkuComplaintCount)} 条`}。`;
      const action = `优先复核退款金额 TOP10 SKU，按退款原因拆分运营可控项与产品问题，检查适配声明、安装说明、质量和 Listing 表达。`;
      const summaryStrip = `<div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:0 0 12px"><div style="padding:10px 12px;border:1px solid #d9e4ef;border-radius:9px;background:#f8fbff"><span style="display:block;color:#718096;font-size:11px">当前退款率</span><b style="display:block;margin-top:4px;color:#173f73;font-size:18px">${currentRate == null ? '待补充' : percent(currentRate)}</b></div><div style="padding:10px 12px;border:1px solid #d9e4ef;border-radius:9px;background:#f8fbff"><span style="display:block;color:#718096;font-size:11px">客诉数量</span><b style="display:block;margin-top:4px;color:#173f73;font-size:18px">${count(refundComplaints.length)}</b></div><div style="padding:10px 12px;border:1px solid #d9e4ef;border-radius:9px;background:#f8fbff"><span style="display:block;color:#718096;font-size:11px">首要原因</span><b style="display:block;margin-top:4px;color:#173f73;font-size:14px">${escapeHtml(topReason)}</b></div><div style="padding:10px 12px;border:1px solid #d9e4ef;border-radius:9px;background:#f8fbff"><span style="display:block;color:#718096;font-size:11px">重点 SKU</span><b style="display:block;margin-top:4px;color:#173f73;font-size:14px">${escapeHtml(topSku)}</b></div></div>`;
      const categorySelectOptions = [`<option value="" ${!selectedName ? 'selected' : ''}>三级品类合计</option>`, ...categoryOptions.map(name => `<option value="${escapeHtml(name)}" ${selectedName === name ? 'selected' : ''}>${escapeHtml(name)}</option>`)].join('');
      const categoryFilter = `<div class="refund-category-filter"><div class="refund-filter-heading"><div><b>三级品类筛选</b><span>搜索或下拉选择品类，查看对应退款与客诉表现</span></div><span class="refund-filter-current">当前：${escapeHtml(selectedName || '三级品类合计')}</span></div><div class="refund-filter-controls"><input id="refundCategorySearch" class="refund-category-search" type="search" placeholder="搜索三级品类" autocomplete="off"><select id="refundCategorySelect" class="refund-category-select" aria-label="选择三级品类">${categorySelectOptions}</select></div><div id="refundQuickCategories" class="refund-quick-categories"><button class="segmented-button${!selectedName ? ' active' : ''}" data-refund-category="">三级品类合计</button>${categoryOptions.map(name => `<button class="segmented-button${selectedName === name ? ' active' : ''}" data-refund-category="${escapeHtml(name)}">${escapeHtml(name)}</button>`).join('')}</div></div>`;
       const sourceNote = useKmSummary ? '退款金额来自 KM 月度汇总，客诉原因来自客诉明细。当前上传数据没有 SKU 级退款金额，因此重点 SKU 按客诉数展示，退款金额以“—”表示。' : '按退款金额排序。客诉占比 = 该 SKU 客诉数 ÷ 当前筛选范围客诉总数。';
       return `<div class="refund-analysis-title"><div><h2>退款与客诉分析</h2><div class="note">退款金额、退款率与客诉标签联动展示，按三级品类筛选定位问题</div></div><div class="refund-analysis-method">口径：退款率 = 退款金额 ÷ KM销售额</div></div>${summaryStrip}<div class="refund-kpi-grid">${categoryCards}</div>${categoryFilter}${detail}<div class="refund-analysis-grid"><div class="card refund-trend-card"><div class="head"><div><h3>${title}</h3><div class="note">退款率，节点直接标注数值</div></div></div><div class="refund-trend-chart">${trendChart}</div></div><div class="card refund-insight-card"><h3>Insight → Trouble → Key Action</h3><div class="refund-insight-block"><b>Insight | ${escapeHtml(data.month || '当前月份')}</b><span>${insight}</span></div><div class="refund-trouble-block"><b>Trouble</b><span>${trouble}</span></div><div class="refund-action-block"><b>Key Action | P0 | 0–30天</b><span>${action}</span></div></div></div><div class="refund-table-grid"><div class="card refund-reason-full"><h3>退款原因 TOP10</h3><div class="tablewrap"><table class="table refund-table"><thead><tr><th>退款原因</th><th>本期数量</th><th>占比</th><th>同比变化</th></tr></thead><tbody>${reasonTable}</tbody></table></div></div><div class="card refund-sku-card"><h3>退款 / 客诉重点 TOP10 SKU</h3><div class="note">${sourceNote}</div><div class="tablewrap"><table class="table refund-table"><thead><tr><th>系统SKU / ASIN</th><th>退款金额</th><th>退款率</th><th>客诉数</th><th>最高退款问题原因</th><th>客诉占比</th></tr></thead><tbody>${skuTable}</tbody></table></div></div></div>`;
    };
    let panel = document.getElementById('refundRateAnalysis');
    if (!panel) {
      panel = document.createElement('div');
      panel.id = 'refundRateAnalysis';
      panel.className = 'refund-analysis';
      document.getElementById('tab-competition')?.prepend(panel);
    }
    const selectedName = state.refundCategory || '';
    panel.innerHTML = render(selectedName);
  }

  function renderActions(data) {
    const opportunities = rowsAtMonth(data.opportunity, data.month).sort((a, b) => number(b.search_volume) - number(a.search_volume));
    const complaints = rowsAtMonth(data.complaints, data.month);
    const cards = document.querySelectorAll('#tab-actions .items .card');
    if (cards[0] && opportunities[0]) {
      cards[0].querySelectorAll('.item')[0]?.querySelector('b')?.replaceChildren(document.createTextNode('机会：' + (opportunities[0].keyword || '待补充')));
      cards[0].querySelectorAll('.item')[0]?.querySelector('span')?.replaceChildren(document.createTextNode('搜索量 ' + count(opportunities[0].search_volume) + '，' + (opportunities[0].opportunity_level || '待判断')));
    }
    if (cards[1] && complaints[0]) {
      cards[1].querySelectorAll('.item')[0]?.querySelector('b')?.replaceChildren(document.createTextNode('风险：' + (complaints[0].complaint_type || '客诉')));
      cards[1].querySelectorAll('.item')[0]?.querySelector('span')?.replaceChildren(document.createTextNode(complaints[0].complaint_text || '待补充'));
    }

    const actionRows = document.getElementById('actionFollowupRows');
    if (!actionRows) return;
    const trendValue = row => {
      const raw = row?.trend_90d ?? row?.search_volume_growth;
      if (raw === null || raw === undefined || raw === '') return null;
      if (typeof raw === 'string' && raw.includes('%')) return Number.parseFloat(raw) / 100;
      const parsed = Number(raw);
      return Number.isFinite(parsed) ? parsed : null;
    };
    const trendLabel = value => value == null ? '趋势待补充' : `近90天${value >= 0 ? '增长' : '下降'}${Math.abs(value * 100).toFixed(2)}%`;
    const actionRowsData = [];
    const topOpportunity = opportunities[0];
    if (topOpportunity) {
      const trend = trendValue(topOpportunity);
      const isGrowth = trend == null || trend >= 0;
      actionRowsData.push({
        priority: isGrowth ? 'P1' : 'P0',
        source: '商机探测器',
        issue: `搜索词机会：${text(topOpportunity.keyword) || '待补充'}`,
        evidence: `搜索量 ${count(topOpportunity.search_volume)}，${trendLabel(trend)}。`,
        action: isGrowth
          ? '评估对应产品覆盖，补齐标题/关键词和广告承接，形成商品卡位。'
          : '复核需求收缩原因，降低低效投入并保留必要的核心词卡位。',
        owner: '车型负责人',
        deadline: '下月复盘前',
        target: isGrowth ? '搜索排名与转化改善' : '控制投入并稳定核心词排名',
        status: '未开始',
        review: '待复盘'
      });
    }
    const topComplaint = complaints[0];
    if (topComplaint) {
      actionRowsData.push({
        priority: 'P0',
        source: '客诉与退款',
        issue: `重点风险：${text(topComplaint.complaint_type) || '客诉问题'}`,
        evidence: text(topComplaint.complaint_text) || '当前月份存在客诉记录。',
        action: '按客诉二级标签拆解问题，优先核查适配、安装说明、质量和 Listing 表达。',
        owner: '车型负责人',
        deadline: '下月复盘前',
        target: '重点原因占比下降',
        status: '未开始',
        review: '待复盘'
      });
    }
    actionRows.innerHTML = actionRowsData.length
      ? actionRowsData.map(item => `<tr><td><span class="status">${escapeHtml(item.priority)}</span></td><td>${escapeHtml(item.source)}</td><td><b>${escapeHtml(item.issue)}</b></td><td>${escapeHtml(item.evidence)}</td><td>${escapeHtml(item.action)}</td><td>${escapeHtml(item.owner)}</td><td>${escapeHtml(item.deadline)}</td><td>${escapeHtml(item.target)}</td><td><span class="status">${escapeHtml(item.status)}</span></td><td class="placeholder">${escapeHtml(item.review)}</td></tr>`).join('')
      : `<tr><td colspan="10" class="placeholder">当前月份暂无可自动生成的机会或风险行动。</td></tr>`;
  }

  async function load() {
    if (state.loading) return;
    state.loading = true;
    renderLoadingState();
    try {
      const vehicle = await currentVehicle();
      if (!vehicle) {
        if (document.getElementById('vehicleTitle')) setTimeout(schedule, 500);
        return;
      }
      if (state.vehicleId && state.vehicleId !== vehicle.id) {
        state.vehicleId = vehicle.id;
        state.lastData = null;
        state.lastKey = '';
        window.location.reload();
        return;
      }
      state.vehicleId = vehicle.id;
      const pendingFocus = window.__vehicleFocus;
      if (pendingFocus && (pendingFocus.vehicleId === vehicle.id || text(pendingFocus.vehicleName).toLowerCase() === text(vehicle.name).toLowerCase())) {
        state.detailSubmodel = text(pendingFocus.submodel);
        state.detailCategory = text(pendingFocus.category);
        window.__vehicleFocus = null;
      }
      const coreSets = await Promise.allSettled([
        fetchTable('market_data', 'select=*&vehicle_id=eq.' + vehicle.id + '&order=data_month.desc,id.asc'),
        fetchTable('km_monthly_data', 'select=*&vehicle_id=eq.' + vehicle.id + '&order=data_month.desc,id.asc'),
        fetchTable('budget_targets', 'select=*&vehicle_id=eq.' + vehicle.id + '&order=data_month.desc,id.asc')
      ]);
      const coreGet = index => coreSets[index].status === 'fulfilled' ? coreSets[index].value : [];
      const marketRows = coreGet(0);
      const kmRows = latestKmBatchRows(coreGet(1), marketRows);
      const coreFailed = coreSets.some(result => result.status === 'rejected');
      if (coreFailed || !marketRows.length || !kmRows.length) {
        if (state.loadAttempts < 3) {
          state.loadAttempts += 1;
          state.loading = false;
          renderLoadingState(`数据读取遇到短暂延迟，正在重试（${state.loadAttempts}/3）…`);
          state.timer = setTimeout(load, 1800);
          return;
        }
      }
      const data = { vehicleName: vehicle.name, market: marketRows, km: kmRows, budget: coreGet(2), category: [], vehicleShare: [], aba: [], opportunity: [], fbt: [], complaints: [], secondaryReady: false };
      state.loadAttempts = 0;
      const coreMonth = latestMonth([data.market, data.km]);
      data.month = coreMonth;
      state.lastData = data;
      renderOverview(data);
      renderMarketOverview(data);
      renderBrandCompetition(data);
      renderBudget(data);
      renderTrafficSummary(data);
      renderCategories(data);
      renderProductCoverage(data);
      renderSearch(data);

      const secondarySets = await Promise.allSettled([
        fetchTable('budget_targets', 'select=*&vehicle_id=eq.' + vehicle.id + '&order=data_month.desc,id.asc'),
        fetchTable('category_share', 'select=*&vehicle_id=eq.' + vehicle.id + '&order=data_month.desc,id.asc'),
        fetchTable('vehicle_share', 'select=*&vehicle_id=eq.' + vehicle.id + '&order=data_month.desc,id.asc'),
        fetchTable('aba_data', 'select=*&vehicle_id=eq.' + vehicle.id + '&order=data_month.desc,id.asc'),
        fetchTable('opportunity_data', 'select=*&vehicle_id=eq.' + vehicle.id + '&order=data_month.desc,id.asc'),
        fetchTable('fbt_bundle_data', 'select=*&vehicle_id=eq.' + vehicle.id + '&order=data_month.desc,id.asc'),
        fetchTable('customer_complaints', 'select=*&vehicle_id=eq.' + vehicle.id + '&order=data_month.desc,id.asc')
      ]);
      const secondaryFailed = secondarySets.some(result => result.status === 'rejected');
      const secondaryGet = index => secondarySets[index].status === 'fulfilled' ? secondarySets[index].value : [];
      const budgetSecondary = secondaryGet(0);
      if (budgetSecondary.length) data.budget = budgetSecondary;
      data.category = secondaryGet(1);
      data.vehicleShare = secondaryGet(2);
      data.aba = secondaryGet(3);
      data.opportunity = secondaryGet(4);
      data.fbt = secondaryGet(5);
      data.complaints = secondaryGet(6);
      data.secondaryReady = !secondaryFailed;
      if (secondaryFailed && state.loadAttempts < 3) {
        state.loadAttempts += 1;
        state.lastData = data;
        renderSearch(data);
        state.loading = false;
        state.timer = setTimeout(load, 1800);
        return;
      }
      state.loadAttempts = 0;
      // The dashboard month must follow actual market/KM data. Budget targets,
      // annual goals, or other future-dated uploads must not move the whole
      // detail page to a month that has no actual market rows.
      const month = latestMonth([data.market, data.km]);
      const key = vehicle.id + ':' + month + ':' + data.market.length + ':' + data.km.length;
      if (state.lastKey === key) return;
      state.lastKey = key;
      data.month = month;
      state.lastData = data;
      renderOverview(data);
      renderMarketOverview(data);
      renderBrandCompetition(data);
      renderBudget(data);
      renderTrafficSummary(data);
      renderCategories(data);
      renderProductCoverage(data);
      renderSearch(data);
      renderOpportunity(data);
      renderFbt(data);
      renderCompetition(data);
      renderRefundAnalysis(data);
      renderActions(data);
      if (state.detailSubmodel || state.detailCategory) {
        const target = state.detailSubmodel
          ? [...document.querySelectorAll('#tab-overview .card')].find(card => text(card.querySelector('h2')?.textContent).includes('子车型'))
          : headingSection(document.getElementById('tab-product'), '品类表现');
        if (target) setTimeout(() => target.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
      }
    } catch (error) {
      console.error('dashboard data bridge', error);
    } finally {
      state.loading = false;
    }
  }

  function schedule() {
    clearTimeout(state.timer);
    state.timer = setTimeout(() => load(), 300);
  }

  document.addEventListener('click', event => {
    if (event.target.closest('[data-open]')) schedule();
    const trendButton = event.target.closest('[data-trend-metric]');
    if (trendButton) {
      state.trendMetric = trendButton.dataset.trendMetric || 'sales';
      document.querySelectorAll('[data-trend-metric]').forEach(button => button.classList.toggle('active', button === trendButton));
      if (state.lastData) renderMarketTrend(state.lastData);
    }
    const searchPeriodButton = event.target.closest('[data-search-period]');
    if (searchPeriodButton) {
      state.searchPeriod = searchPeriodButton.dataset.searchPeriod || 'mom';
      document.querySelectorAll('[data-search-period]').forEach(button => button.classList.toggle('active', button === searchPeriodButton));
      if (state.lastData) renderSearch(state.lastData);
    }
    const brandButton = event.target.closest('[data-brand-period]');
    if (brandButton) {
      state.brandPeriod = brandButton.dataset.brandPeriod || 'mom';
      document.querySelectorAll('[data-brand-period]').forEach(button => button.classList.toggle('active', button === brandButton));
      if (state.lastData) renderBrandCompetition(state.lastData);
    }
    const categoryPeriodButton = event.target.closest('[data-category-period]');
    if (categoryPeriodButton) {
      state.categoryPeriod = categoryPeriodButton.dataset.categoryPeriod || 'mom';
      document.querySelectorAll('[data-category-period]').forEach(button => {
        button.classList.toggle('active', button === categoryPeriodButton);
        button.setAttribute('aria-pressed', button === categoryPeriodButton ? 'true' : 'false');
      });
      if (state.lastData) renderCategories(state.lastData);
    }
    const refundCategoryButton = event.target.closest('[data-refund-category]');
    if (refundCategoryButton) {
      state.refundCategory = refundCategoryButton.dataset.refundCategory || '';
      if (state.lastData) renderRefundAnalysis(state.lastData);
    }
    const refundCategorySelect = event.target.closest('#refundCategorySelect');
    if (refundCategorySelect) {
      state.refundCategory = refundCategorySelect.value || '';
      if (state.lastData) renderRefundAnalysis(state.lastData);
    }
  });
  document.addEventListener('input', event => {
    if (event.target?.id !== 'refundCategorySearch') return;
    const query = text(event.target.value).toLowerCase().trim();
    document.getElementById('refundQuickCategories')?.classList.toggle('is-searching', Boolean(query));
    document.querySelectorAll('#refundQuickCategories [data-refund-category]').forEach(button => {
      const label = text(button.textContent).toLowerCase();
      button.style.display = !query || label.includes(query) ? '' : 'none';
    });
  });
  document.addEventListener('change', event => {
    if (event.target?.id === 'detailMonthSelect') {
      if (state.lastData) {
        state.lastData.month = event.target.value || state.lastData.month;
        state.detailSubmodel = '';
        state.detailCategory = '';
        renderFilters(state.lastData);
        renderOverview(state.lastData);
        renderMarketOverview(state.lastData);
        renderBrandCompetition(state.lastData);
        renderBudget(state.lastData);
        renderCategories(state.lastData);
        renderProductCoverage(state.lastData);
        renderSearch(state.lastData);
        renderOpportunity(state.lastData);
        renderFbt(state.lastData);
        renderCompetition(state.lastData);
        renderRefundAnalysis(state.lastData);
        renderActions(state.lastData);
      }
      return;
    }
    if (event.target?.id === 'detailSubmodelSelect') {
      state.detailSubmodel = event.target.value || '';
      if (state.lastData) {
        renderSubmodels(state.lastData, aggregateMarket(state.lastData.market, state.lastData.month), aggregateKm(state.lastData.km, state.lastData.month));
        renderProductCoverage(state.lastData);
      }
      return;
    }
    if (event.target?.id === 'detailCategorySelect') {
      state.detailCategory = event.target.value || '';
      if (state.lastData) {
        renderSubmodels(state.lastData, aggregateMarket(state.lastData.market, state.lastData.month), aggregateKm(state.lastData.km, state.lastData.month));
        renderCategories(state.lastData);
        renderProductCoverage(state.lastData);
      }
      return;
    }
    if (event.target?.id === 'refundCategorySelect') {
      state.refundCategory = event.target.value || '';
      if (state.lastData) renderRefundAnalysis(state.lastData);
      return;
    }
    if (event.target?.id !== 'categoryVehicleFilter') return;
    state.categoryVehicleLevel = event.target.value || '';
    if (state.lastData) {
      renderCategories(state.lastData);
      renderProductCoverage(state.lastData);
    }
  });
  const title = document.getElementById('vehicleTitle');
  if (title) new MutationObserver(schedule).observe(title, { childList: true, subtree: true, characterData: true });
  window.addEventListener('load', () => { schedule(); setTimeout(schedule, 1200); });
  schedule();
})();



