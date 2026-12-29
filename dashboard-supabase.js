(function () {
  if (!window.SUPABASE_CONFIG) return;
  const rest = async (table, query) => {
    const r = await fetch(`${SUPABASE_CONFIG.url}/rest/v1/${table}?${query || 'select=*'}`, {headers:{apikey:SUPABASE_CONFIG.publishableKey, Authorization:`Bearer ${SUPABASE_CONFIG.publishableKey}`}});
    if (!r.ok) throw new Error(`${table}: ${r.status}`);
    return r.json();
  };
  const money = n => n == null ? '待补充' : '$' + Number(n).toLocaleString('en-US', {maximumFractionDigits: 0});
  const num = n => n == null ? '待补充' : Number(n).toLocaleString('en-US', {maximumFractionDigits: 0});
  const pct = n => n == null ? '待补充' : (Number(n) * 100).toFixed(1) + '%';
  async function load() {
    const month = new Date(); month.setDate(1);
    const models = await rest('vehicle_models', 'select=id,name,brand&is_active=eq.true&order=name');
    if (!models || !models.length) return;
    const ids = models.map(x => x.id);
    const market = await rest('market_data', 'select=*&order=data_month.desc');
    const km = await rest('km_monthly_data', 'select=*&order=data_month.desc');
    const latest = rows => rows?.[0];
    const byId = (rows, id) => latest(rows?.filter(x => x.vehicle_id === id));
    const stats = models.map(v => { const m=byId(market,v.id), k=byId(km,v.id); return {v,m,k,share:m&&k&&m.market_sales ? k.sales/m.market_sales : null}; });
    const totalMarket=stats.reduce((a,x)=>a+(Number(x.m?.market_sales)||0),0), totalKm=stats.reduce((a,x)=>a+(Number(x.k?.sales)||0),0);
    const kpis=[...document.querySelectorAll('#homePage .metric-card .metric-value')].slice(0,7);
    if(kpis.length){[money(totalMarket),money(totalKm),totalMarket?pct(totalKm/totalMarket):'待补充','待补充','待补充','待补充','待补充'].forEach((x,i)=>{if(kpis[i])kpis[i].textContent=x;});}
    const internalCards=[...document.querySelectorAll('#kmInternal .metric-card .metric-value')];
    if(internalCards.length){
      const k=stats.find(x=>x.k)?.k;
      const ad=k?.sales?pct(k.ad_spend/k.sales):'待补充', ref=k?.sales?pct(k.refund_amount/k.sales):'待补充', pro=k?.sales?pct(k.profit/k.sales):'待补充';
      ['待补充','待补充',pro,ad,ref].forEach((x,i)=>{if(internalCards[i])internalCards[i].textContent=x;});
    }
    const nav=document.getElementById('vehicleNav');
  }
  load().catch(err => { console.error(err); const el=document.querySelector('.sub'); if(el) el.textContent='数据连接失败：'+err.message; });
  window.addEventListener('load', () => setTimeout(() => load().catch(console.error), 700));
})();
