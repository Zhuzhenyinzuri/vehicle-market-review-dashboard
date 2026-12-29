(function () {
  const config = window.SUPABASE_CONFIG;
  if (!config) return;
  const headers = { apikey: config.publishableKey, Authorization: `Bearer ${config.publishableKey}` };
  const text = value => String(value ?? '').trim();
  const number = value => Number(value) || 0;
  const money = value => '$' + number(value).toLocaleString('en-US', { maximumFractionDigits: 0 });
  const count = value => number(value).toLocaleString('en-US', { maximumFractionDigits: 0 });
  const pct = value => `${(number(value) * 100).toFixed(1)}%`;
  const monthOf = row => text(row?.data_month).slice(0, 7);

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

  async function load() {
    const [models, market, km] = await Promise.all([
      fetchAll('vehicle_models', 'select=id,name,brand&is_active=eq.true&order=name'),
      fetchAll('market_data', 'select=vehicle_id,data_month,market_sales,market_units'),
      fetchAll('km_monthly_data', 'select=vehicle_id,data_month,sales,units,traffic,ad_spend,refund_amount,profit')
    ]);
    const months = [...new Set([...market, ...km].map(monthOf).filter(Boolean))].sort().reverse();
    const month = months[0];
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
    const values = [
      money(totalMarket), count(totalMarketUnits), money(totalKm), count(totalKmUnits),
      totalMarket ? pct(totalKm / totalMarket) : '待补充',
      totalMarketUnits ? pct(totalKmUnits / totalMarketUnits) : '待补充',
      totalKmUnits ? money(totalKm / totalKmUnits) : '待补充'
    ];
    document.querySelectorAll('#homePage .metric-card .metric-value').forEach((element, index) => {
      if (values[index] !== undefined) element.textContent = values[index];
    });
    const monthSelect = document.querySelector('#homePage .controls select');
    if (monthSelect && months.length) {
      monthSelect.innerHTML = months.map(value => `<option value="${value}">${value.slice(0, 4)}年${Number(value.slice(5, 7))}月</option>`).join('');
      monthSelect.value = month;
    }
    const portfolio = document.getElementById('portfolioRows');
    if (portfolio) {
      portfolio.innerHTML = stats.map(({ model, market: m, km: k }) => {
        const share = m.sales ? k.sales / m.sales : null;
        const judgment = share == null ? '待判断' : share >= 0.3 ? '份额较高' : '继续提升份额';
        return `<tr data-open="${model.id}" data-name="${text(model.name).toLowerCase()}"><td><b>${text(model.name)}</b></td><td>${money(m.sales)}</td><td>待补充</td><td>${money(k.sales)}</td><td>${share == null ? '待补充' : pct(share)}</td><td>待补充</td><td>待补充</td><td>${k.sales ? '已接入' : '待补充'}</td><td><span class="status">${judgment}</span></td></tr>`;
      }).join('');
    }
    const internal = [...document.querySelectorAll('#kmInternal .metric-card .metric-value')];
    const firstKm = stats.find(row => row.km.sales > 0)?.km;
    if (firstKm && internal.length) {
      [
        '待补充', '待补充',
        firstKm.sales ? pct(firstKm.profit / firstKm.sales) : '待补充',
        firstKm.sales ? pct(firstKm.adSpend / firstKm.sales) : '待补充',
        firstKm.sales ? pct(firstKm.refundAmount / firstKm.sales) : '待补充'
      ].forEach((value, index) => { if (internal[index]) internal[index].textContent = value; });
    }
  }

  load().catch(error => console.error(error));
  window.addEventListener('load', () => setTimeout(() => load().catch(console.error), 700));
})();
