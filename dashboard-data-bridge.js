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
  const monthOf = row => text(row?.data_month).slice(0, 7);
  const rowsAtMonth = (rows, month) => rows.filter(row => !month || monthOf(row) === month);
  const latestMonth = groups => groups.flat().map(monthOf).filter(Boolean).sort().at(-1) || '';
  const sum = (rows, field) => rows.reduce((total, row) => total + number(row[field]), 0);
  const uniqueCount = (rows, field) => new Set(rows.map(row => text(row[field])).filter(Boolean)).size;
  const headingSection = (root, title) => [...root.querySelectorAll('h2')]
    .find(heading => text(heading.textContent) === title)?.closest('.card');

  async function fetchTable(table, query) {
    const loadPage = async offset => {
      const separator = query ? '&' : '';
      const response = await fetch(config.url + '/rest/v1/' + table + '?' + query + separator + 'limit=1000&offset=' + offset, {
        headers: { apikey: config.publishableKey, Authorization: 'Bearer ' + config.publishableKey }
      });
      if (!response.ok) throw new Error(table + ': ' + response.status);
      const rows = await response.json();
      const range = response.headers.get('content-range') || '';
      const totalMatch = range.match(/\/(\d+)$/);
      return { rows, total: totalMatch ? Number(totalMatch[1]) : null };
    };
    const first = await loadPage(0);
    const total = first.total ?? first.rows.length;
    const offsets = [];
    for (let offset = 1000; offset < total; offset += 1000) offsets.push(offset);
    const pages = await Promise.all(offsets.map(loadPage));
    return [first, ...pages].flatMap(page => page.rows);
  }

  async function currentVehicle() {
    const title = text(document.getElementById('vehicleTitle')?.textContent);
    if (!title || title === '车型名称') return null;
    const models = await fetchTable('vehicle_models', 'select=id,name&is_active=eq.true');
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

  function aggregateKm(rows, month) {
    const current = rowsAtMonth(rows, month);
    return {
      sales: sum(current, 'sales'),
      units: sum(current, 'units'),
      traffic: sum(current, 'traffic'),
      adSpend: sum(current, 'ad_spend'),
      refundAmount: sum(current, 'refund_amount'),
      profit: sum(current, 'profit'),
      rows: current
    };
  }

  function renderOverview(data) {
    const market = aggregateMarket(data.market, data.month);
    const km = aggregateKm(data.km, data.month);
    if (!market.rows.length && !km.rows.length) return;

    const salesShare = market.sales ? km.sales / market.sales : null;
    const unitShare = market.units ? km.units / market.units : null;
    const values = [
      money(market.sales),
      money(km.sales),
      salesShare == null ? '待补充' : salesShare > 1 ? '待复核' : percent(salesShare),
      unitShare == null ? '待补充' : unitShare > 1 ? '待复核' : percent(unitShare)
    ];
    document.querySelectorAll('#tab-overview .kpi .value').forEach((element, index) => {
      if (values[index] !== undefined) element.textContent = values[index];
    });

    const compare = [
      money(market.sales), money(km.sales),
      market.units ? count(market.units) : '待补充', km.units ? count(km.units) : '待补充',
      market.units ? money(market.sales / market.units) : '待补充',
      km.units ? money(km.sales / km.units) : '待补充',
      count(market.asinCount), count(km.rows.length)
    ];
    document.querySelectorAll('#tab-overview .compare .placeholder').forEach((element, index) => {
      if (compare[index] !== undefined) element.textContent = compare[index];
    });

    const conclusions = document.querySelectorAll('#tab-overview .conclusion');
    const shareText = salesShare == null ? '份额待补充' : salesShare > 1 ? 'KM销售汇总超过市场汇总，请复核2B文件是否包含合计行或跨月份数据' : `KM销售额市占 ${percent(salesShare)}`;
    if (conclusions[0]) conclusions[0].lastChild.textContent = `本月市场销售额 ${money(market.sales)}，KM销售额 ${money(km.sales)}，${shareText}。`;
    if (conclusions[1]) conclusions[1].lastChild.textContent = km.sales
      ? `优先复核广告费率 ${percent(km.adSpend / km.sales)} 和退款率 ${percent(km.refundAmount / km.sales)}，再结合品类覆盖判断增长机会。`
      : 'KM销售数据尚未形成有效汇总，请检查 2B 数据范围。';

    const trend = document.querySelector('#tab-overview .trend');
    if (trend) trend.textContent = `已接入 ${new Set(data.market.map(monthOf).concat(data.km.map(monthOf)).filter(Boolean)).size} 个月的数据，当前月份为 ${data.month || '未识别'}。`;
    renderSubmodels(data, market, km);
  }

  function renderSubmodels(data, market, km) {
    const section = headingSection(document.getElementById('tab-overview'), '3. 子车型 / 年款');
    const body = section?.querySelector('tbody');
    if (!body) return;
    const sourceRows = market.rows.filter(row => row.vehicle_level || row.model_year);
    if (!sourceRows.length) {
      body.innerHTML = '<tr><td colspan="7" class="placeholder">当前市场数据未保存子车型/年款字段</td><td><span class="status">待补充字段</span></td></tr>';
      return;
    }
    const groups = new Map();
    sourceRows.forEach(row => {
      const key = text(row.vehicle_level || row.model_year) || '未分类';
      const current = groups.get(key) || { name: key, market_sales: 0, market_units: 0 };
      current.market_sales += number(row.market_sales);
      current.market_units += number(row.market_units);
      groups.set(key, current);
    });
    body.innerHTML = [...groups.values()].sort((a, b) => b.market_sales - a.market_sales).slice(0, 20)
      .map(row => `<tr><td>${escapeHtml(row.name)}</td><td>${money(row.market_sales)}</td><td>—</td><td>—</td><td>—</td><td>—</td><td>—</td><td><span class="status">市场数据</span></td></tr>`).join('');
  }

  function renderBudget(data) {
    const section = headingSection(document.getElementById('tab-overview'), '3. 预算达成与经营质量');
    const body = section?.querySelector('tbody');
    const budgetRows = rowsAtMonth(data.budget, data.month);
    const km = aggregateKm(data.km, data.month);
    if (!body || !budgetRows.length) {
      if (body) body.innerHTML = '<tr><td colspan="11" class="placeholder">当前月份未上传预算数据</td></tr>';
      return;
    }
    const total = budgetRows.find(row => text(row.sku) === '合计') || budgetRows.find(row => text(row.target_level) === 'vehicle') || budgetRows[0];
    const salesBudget = number(total.sales_budget);
    const profitTarget = number(total.profit_target);
    const values = [
      salesBudget ? percent(km.sales / salesBudget) : '待补充',
      salesBudget ? percent(km.sales / salesBudget) : '待补充',
      profitTarget ? percent(km.profit / profitTarget) : '待补充',
      profitTarget ? percent(km.profit / profitTarget) : '待补充',
      km.sales ? percent(km.profit / km.sales) : '待补充', '—',
      km.sales ? percent(km.adSpend / km.sales) : '待补充', '—',
      km.sales ? percent(km.refundAmount / km.sales) : '待补充', '—'
    ];
    const row = body.querySelector('tr') || body.insertRow();
    row.innerHTML = values.map(value => `<td>${escapeHtml(value)}</td>`).join('') + '<td><span class="status">已接入</span></td>';
  }

  function renderCategories(data) {
    const rows = rowsAtMonth(data.category, data.month);
    const target = document.getElementById('categoryRows');
    if (!target) return;
    if (!rows.length) {
      target.innerHTML = '<tr><td colspan="9" class="placeholder">未上传 4A 三级品类市场规模与市占数据</td></tr>';
      return;
    }
    const groups = new Map();
    rows.forEach(row => {
      const key = text(row.category_name) || '未分类';
      const current = groups.get(key) || { name: key, market_sales: 0, km_sales: 0, km_units: 0 };
      current.market_sales += number(row.market_sales);
      current.km_sales += number(row.km_sales);
      current.km_units += number(row.km_units);
      groups.set(key, current);
    });
    target.innerHTML = [...groups.values()].sort((a, b) => b.km_sales - a.km_sales).slice(0, 30)
      .map(row => `<tr><td>${escapeHtml(row.name)}</td><td>${money(row.market_sales)}</td><td>—</td><td>${money(row.km_sales)}</td><td>${row.market_sales ? percent(row.km_sales / row.market_sales) : '待补充'}</td><td>—</td><td>${count(row.km_units)}</td><td>待补充</td><td><span class="status">已接入</span></td></tr>`).join('');
  }

  function renderSearch(data) {
    const opportunities = rowsAtMonth(data.opportunity, data.month);
    const aba = rowsAtMonth(data.aba, data.month);
    const rows = opportunities.length ? opportunities : aba;
    if (!rows.length) return;
    const keywordGrid = document.querySelectorAll('#tab-search .keyword-grid .small .placeholder');
    const keywordCount = new Set(rows.map(row => text(row.keyword)).filter(Boolean)).size;
    const searchVolume = rows.reduce((total, row) => total + number(row.search_volume), 0);
    const growthCount = opportunities.filter(row => number(row.search_volume_growth) > 0).length;
    [count(keywordCount), count(searchVolume), count(growthCount), count(rows.filter(row => !text(row.opportunity_level)).length)]
      .forEach((value, index) => { if (keywordGrid[index]) keywordGrid[index].textContent = value; });
    const table = document.querySelector('#tab-search table.table');
    const body = table?.tBodies[0];
    if (!body) return;
    body.innerHTML = rows.slice().sort((a, b) => number(b.search_volume) - number(a.search_volume)).slice(0, 40)
      .map(row => `<tr><td>${escapeHtml(row.keyword)}</td><td>${count(row.search_volume || row.search_frequency_rank)}</td><td>${escapeHtml(row.trend_90d || row.trend_180d || '—')}</td><td>—</td><td>—</td><td>${row.click_share == null ? '—' : percent(row.click_share)}</td><td>${row.conversion_share == null ? '—' : percent(row.conversion_share)}</td><td>待补充</td><td>${escapeHtml(row.opportunity_level || '待判断')}</td></tr>`).join('');
  }

  function renderOpportunity(data) {
    const rows = rowsAtMonth(data.opportunity, data.month);
    const target = document.getElementById('detectorRows');
    if (!target) return;
    if (!rows.length) {
      target.innerHTML = '<tr><td colspan="8" class="placeholder">未上传 5B 商机探测器数据</td></tr>';
      return;
    }
    target.innerHTML = rows.slice().sort((a, b) => number(b.search_volume) - number(a.search_volume)).slice(0, 60)
      .map(row => `<tr><td>${escapeHtml(document.getElementById('vehicleTitle')?.textContent || '')}</td><td>${escapeHtml(row.vehicle_level || '未分类')}</td><td>${escapeHtml(row.keyword)}</td><td>${count(row.search_volume)}</td><td>${escapeHtml(row.trend_90d || '—')}</td><td>${escapeHtml(row.trend_180d || '—')}</td><td>${row.keyword_type === '品牌词' ? '是' : '否'}</td><td>${escapeHtml(row.opportunity_level || '待判断')}</td></tr>`).join('');
  }

  function renderFbt(data) {
    const rows = rowsAtMonth(data.fbt, data.month).filter(row => text(row.record_type) !== 'FBT年度目标');
    if (!rows.length) return;
    const purchase = rows.find(row => row.metric_type === 'association_rate');
    const coverage = rows.find(row => row.metric_type === 'coverage_rate');
    const values = [
      purchase?.purchase_rate == null ? '待补充' : percent(purchase.purchase_rate),
      count(purchase?.main_order_count || 0),
      '未上传关联销售额',
      count(coverage?.related_item_count || 0)
    ];
    document.querySelectorAll('#tab-association .kpi .value').forEach((element, index) => {
      if (values[index] !== undefined) element.textContent = values[index];
    });
    const body = document.querySelector('#tab-association table.table')?.tBodies[0];
    if (!body) return;
    body.innerHTML = rows.map(row => `<tr><td>汇总</td><td>${escapeHtml(row.metric_type === 'coverage_rate' ? 'FBT覆盖率' : '关联购买率')}</td><td>—</td><td>${count(row.purchase_count || row.related_item_count || 0)}</td><td>${percent(row.purchase_rate)}</td><td>—</td><td><span class="status">已接入</span></td></tr>`).join('');
  }

  function renderCompetition(data) {
    const body = document.querySelector('#tab-competition table.table')?.tBodies[0];
    if (!body) return;
    const km = aggregateKm(data.km, data.month);
    const market = aggregateMarket(data.market, data.month);
    body.innerHTML = `<tr><td>2B汇总</td><td>${count(market.asinCount)}个ASIN</td><td>—</td><td>—</td><td>${money(km.sales)}</td><td>—</td><td>${km.traffic ? percent(km.units / km.traffic) : '待补充'}</td><td>${km.sales ? percent(km.adSpend / km.sales) : '待补充'}</td><td>${money(km.profit)}</td><td>—</td><td><span class="status">已接入</span></td></tr>`;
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

  async function load() {
    if (state.loading) return;
    state.loading = true;
    try {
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
      const key = vehicle.id + ':' + month + ':' + data.market.length + ':' + data.km.length;
      if (state.lastKey === key) return;
      state.lastKey = key;
      data.month = month;
      renderOverview(data);
      renderBudget(data);
      renderCategories(data);
      renderSearch(data);
      renderOpportunity(data);
      renderFbt(data);
      renderCompetition(data);
      renderActions(data);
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
  });
  const title = document.getElementById('vehicleTitle');
  if (title) new MutationObserver(schedule).observe(title, { childList: true, subtree: true, characterData: true });
  window.addEventListener('load', schedule);
  schedule();
})();
