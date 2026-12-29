(() => {
  const config = window.SUPABASE_CONFIG;
  if (!config) return;

  const state = { loading: false, lastKey: '', timer: null };
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
  const text = value => String(value ?? '').trim();
  const number = value => Number(value) || 0;
  const money = value => '$' + number(value).toLocaleString('en-US', { maximumFractionDigits: 0 });
  const count = value => number(value).toLocaleString('en-US', { maximumFractionDigits: 0 });
  const percent = value => (number(value) * 100).toFixed(1) + '%';
  const rowsAtMonth = (rows, month) => rows.filter(row => !month || text(row.data_month).slice(0, 7) === month);
  const latestMonth = groups => {
    const months = groups.flat().map(row => text(row?.data_month).slice(0, 7)).filter(Boolean);
    return months.sort().at(-1) || '';
  };
  const latestRow = (rows, month) => rowsAtMonth(rows, month).sort((a, b) => text(b.data_month).localeCompare(text(a.data_month)))[0] || null;

  async function fetchTable(table, query) {
    const response = await fetch(config.url + '/rest/v1/' + table + '?' + query, {
      headers: { apikey: config.publishableKey, Authorization: 'Bearer ' + config.publishableKey }
    });
    if (!response.ok) throw new Error(table + ': ' + response.status);
    return response.json();
  }

  async function currentVehicle() {
    const title = text(document.getElementById('vehicleTitle')?.textContent);
    if (!title) return null;
    const models = await fetchTable('vehicle_models', 'select=id,name&is_active=eq.true');
    return models.find(model => text(model.name).toLowerCase() === title.toLowerCase()) || null;
  }

  function renderOverview(data) {
    const market = latestRow(data.market, data.month);
    const km = latestRow(data.km, data.month);
    if (!market && !km) return;

    const salesShare = market?.market_sales ? number(km?.sales) / number(market.market_sales) : null;
    const unitShare = market?.market_units ? number(km?.units) / number(market.market_units) : null;
    const overviewValues = [
      money(market?.market_sales),
      money(km?.sales),
      salesShare == null ? '待补充' : percent(salesShare),
      unitShare == null ? '待补充' : percent(unitShare)
    ];
    document.querySelectorAll('#tab-overview .kpi .value').forEach((element, index) => {
      if (overviewValues[index] !== undefined) element.textContent = overviewValues[index];
    });

    const compare = [
      money(market?.market_sales),
      money(km?.sales),
      market?.market_units ? money(number(market.market_sales) / number(market.market_units)) : '待补充',
      count(data.market.filter(row => text(row.data_month).slice(0, 7) === data.month).length)
    ];
    document.querySelectorAll('#tab-overview .compare .placeholder').forEach((element, index) => {
      if (compare[index] !== undefined) element.textContent = compare[index];
    });
  }

  function renderBudget(data) {
    const budget = latestRow(data.budget, data.month);
    const km = latestRow(data.km, data.month);
    if (!budget || !km) return;

    const salesAchievement = number(budget.sales_budget) ? number(km.sales) / number(budget.sales_budget) : null;
    const profitAchievement = number(budget.profit_target) ? number(km.profit) / number(budget.profit_target) : null;
    const values = [
      salesAchievement == null ? '待补充' : percent(salesAchievement),
      profitAchievement == null ? '待补充' : percent(profitAchievement),
      km.sales ? percent(number(km.profit) / number(km.sales)) : '待补充',
      km.sales ? percent(number(km.ad_spend) / number(km.sales)) : '待补充',
      km.sales ? percent(number(km.refund_amount) / number(km.sales)) : '待补充'
    ];
    const cards = document.querySelectorAll('#kmInternal .metric-card .metric-value');
    cards.forEach((element, index) => {
      if (values[index] !== undefined) element.textContent = values[index];
    });
    document.querySelectorAll('#homeBudgetRows [data-vehicle]').forEach(row => {
      const name = text(row.dataset.name);
      if (!name || name !== text(document.getElementById('vehicleTitle')?.textContent).toLowerCase()) return;
      row.querySelectorAll('.placeholder').forEach((element, index) => {
        if (values[index] !== undefined) element.textContent = values[index];
      });
    });
  }

  function renderCategories(data) {
    const rows = rowsAtMonth(data.category, data.month);
    const target = document.getElementById('categoryRows');
    if (!target || !rows.length) return;
    const groups = new Map();
    rows.forEach(row => {
      const key = text(row.category_name) || '未分类';
      const current = groups.get(key) || { name: key, market_sales: 0, km_sales: 0, market_units: 0, km_units: 0 };
      current.market_sales += number(row.market_sales);
      current.km_sales += number(row.km_sales);
      current.market_units += number(row.market_units);
      current.km_units += number(row.km_units);
      groups.set(key, current);
    });
    target.innerHTML = [...groups.values()]
      .sort((a, b) => b.km_sales - a.km_sales)
      .slice(0, 30)
      .map(row => '<tr><td>' + escapeHtml(row.name) + '</td><td>' + money(row.market_sales) +
        '</td><td>—</td><td>' + money(row.km_sales) + '</td><td>' +
        (row.market_sales ? percent(row.km_sales / row.market_sales) : '待补充') +
        '</td><td>—</td><td>' + count(row.km_units) +
        '</td><td>待补充</td><td><span class="status">已接入</span></td></tr>').join('');
  }

  function renderSearch(data) {
    const opportunities = rowsAtMonth(data.opportunity, data.month);
    const aba = rowsAtMonth(data.aba, data.month);
    const rows = opportunities.length ? opportunities : aba;
    if (!rows.length) return;

    const keywordGrid = document.querySelectorAll('#tab-search .keyword-grid .small .placeholder');
    const keywordCount = new Set(rows.map(row => text(row.keyword)).filter(Boolean)).size;
    const searchVolume = rows.reduce((sum, row) => sum + number(row.search_volume), 0);
    const growthCount = opportunities.filter(row => number(row.search_volume_growth) > 0).length;
    [count(keywordCount), count(searchVolume), count(growthCount), count(rows.filter(row => !text(row.opportunity_level)).length)]
      .forEach((value, index) => { if (keywordGrid[index]) keywordGrid[index].textContent = value; });

    const table = document.querySelector('#tab-search table.table');
    if (!table) return;
    const body = table.tBodies[0] || table.appendChild(document.createElement('tbody'));
    body.innerHTML = rows.slice().sort((a, b) => number(b.search_volume) - number(a.search_volume)).slice(0, 40)
      .map(row => '<tr><td>' + escapeHtml(row.keyword) + '</td><td>' + count(row.search_volume) +
        '</td><td>' + escapeHtml(row.trend_90d || row.trend_180d || '—') +
        '</td><td>—</td><td>—</td><td>' + (row.click_share == null ? '—' : percent(row.click_share)) +
        '</td><td>' + (row.conversion_share == null ? '—' : percent(row.conversion_share)) +
        '</td><td>待补充</td><td>' + escapeHtml(row.opportunity_level || '待判断') + '</td></tr>').join('');
  }

  function renderOpportunity(data) {
    const rows = rowsAtMonth(data.opportunity, data.month);
    const target = document.getElementById('detectorRows');
    if (!target || !rows.length) return;
    const sorted = rows.slice().sort((a, b) => number(b.search_volume) - number(a.search_volume));
    target.innerHTML = sorted.slice(0, 60).map(row =>
      '<tr><td>' + escapeHtml(document.getElementById('vehicleTitle')?.textContent || '') +
      '</td><td>' + escapeHtml(row.vehicle_level || '未分类') +
      '</td><td>' + escapeHtml(row.keyword) + '</td><td>' + count(row.search_volume) +
      '</td><td>' + escapeHtml(row.trend_90d || '—') + '</td><td>' +
      escapeHtml(row.trend_180d || '—') + '</td><td>' +
      (row.keyword_type === '品牌词' ? '是' : '否') + '</td><td>' +
      escapeHtml(row.opportunity_level || '待判断') + '</td></tr>').join('');
  }

  function renderFbt(data) {
    const rows = rowsAtMonth(data.fbt, data.month);
    const actual = rows.filter(row => text(row.record_type) === '月度FBT实际' || !row.record_type);
    if (!actual.length) return;
    const purchase = actual.find(row => row.metric_type === 'association_rate') || actual[0];
    const coverage = actual.find(row => row.metric_type === 'coverage_rate');
    const values = [
      purchase?.purchase_rate == null ? '待补充' : percent(purchase.purchase_rate),
      count(purchase?.main_order_count || 0),
      '待补充',
      count(coverage?.related_item_count || coverage?.purchase_count || 0)
    ];
    document.querySelectorAll('#tab-association .kpi .value').forEach((element, index) => {
      if (values[index] !== undefined) element.textContent = values[index];
    });
    const table = document.querySelector('#tab-association table.table');
    const body = table?.tBodies[0];
    if (!body) return;
    body.innerHTML = actual.slice().sort((a, b) => number(b.purchase_rate) - number(a.purchase_rate)).slice(0, 50)
      .map(row => '<tr><td>' + escapeHtml(row.main_asin || '—') + '</td><td>' +
        escapeHtml(row.related_sku || row.related_asin || '—') + '</td><td>—</td><td>' +
        count(row.purchase_count) + '</td><td>' + percent(row.purchase_rate) +
        '</td><td>待补充</td><td><span class="status">已接入</span></td></tr>').join('');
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
  }

  function renderHome(data) {
    const rows = rowsAtMonth(data.market, data.month);
    const km = latestRow(data.km, data.month);
    if (!rows.length || !km) return;
    const byVehicle = document.querySelectorAll('#portfolioRows tr[data-open]');
    byVehicle.forEach(row => {
      if (text(row.dataset.name).toLowerCase() !== text(document.getElementById('vehicleTitle')?.textContent).toLowerCase()) return;
      const market = rows.reduce((sum, item) => sum + number(item.market_sales), 0);
      const cells = row.cells;
      if (cells[1]) cells[1].textContent = money(market);
      if (cells[3]) cells[3].textContent = money(km.sales);
      if (cells[4]) cells[4].textContent = market ? percent(km.sales / market) : '待补充';
    });
  }

  async function load() {
    if (state.loading) return;
    state.loading = true;
    const vehicle = await currentVehicle();
    if (!vehicle) return;
    const dataSets = await Promise.allSettled([
      fetchTable('market_data', 'select=*&vehicle_id=eq.' + vehicle.id + '&order=data_month.desc'),
      fetchTable('km_monthly_data', 'select=*&vehicle_id=eq.' + vehicle.id + '&order=data_month.desc'),
      fetchTable('budget_targets', 'select=*&vehicle_id=eq.' + vehicle.id + '&order=data_month.desc'),
      fetchTable('category_share', 'select=*&vehicle_id=eq.' + vehicle.id + '&order=data_month.desc'),
      fetchTable('aba_data', 'select=*&vehicle_id=eq.' + vehicle.id + '&order=data_month.desc'),
      fetchTable('opportunity_data', 'select=*&vehicle_id=eq.' + vehicle.id + '&order=data_month.desc'),
      fetchTable('fbt_bundle_data', 'select=*&vehicle_id=eq.' + vehicle.id + '&order=data_month.desc'),
      fetchTable('customer_complaints', 'select=*&vehicle_id=eq.' + vehicle.id + '&order=data_month.desc')
    ]);
    const get = index => dataSets[index].status === 'fulfilled' ? dataSets[index].value : [];
    const data = { market: get(0), km: get(1), budget: get(2), category: get(3), aba: get(4), opportunity: get(5), fbt: get(6), complaints: get(7) };
    const month = latestMonth([data.market, data.km, data.budget, data.category, data.aba, data.opportunity, data.fbt, data.complaints]);
    const key = vehicle.id + ':' + month;
    if (state.lastKey === key) { state.loading = false; return; }
    state.lastKey = key;
    data.month = month;
    renderOverview(data);
    renderBudget(data);
    renderCategories(data);
    renderSearch(data);
    renderOpportunity(data);
    renderFbt(data);
    renderActions(data);
    renderHome(data);
    state.loading = false;
  }

  function schedule() {
    clearTimeout(state.timer);
    state.timer = setTimeout(() => {
      state.loading = false;
      load().catch(error => { state.loading = false; console.error('dashboard data bridge', error); });
    }, 300);
  }

  document.addEventListener('click', event => {
    if (event.target.closest('[data-open]')) schedule();
  });
  const title = document.getElementById('vehicleTitle');
  if (title) new MutationObserver(schedule).observe(title, { childList: true, subtree: true, characterData: true });
  window.addEventListener('load', schedule);
  schedule();
})();
