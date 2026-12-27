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
    const title=document.getElementById('vehicleTitle')?.textContent?.toLowerCase();
    const detail=stats.find(x=>title && x.v.name.toLowerCase()===title);
    if(detail){
      const vals=[money(detail.m?.market_sales),detail.m&&detail.k&&detail.m.market_sales?pct(detail.k.sales/detail.m.market_sales):'待补充',money(detail.k?.sales),detail.share==null?'待补充':pct(detail.share)];
      document.querySelectorAll('#tab-overview .kpi .value').forEach((el,i)=>{if(vals[i])el.textContent=vals[i];});
      const compare=[money(detail.m?.market_sales),money(detail.k?.sales),num(detail.m?.market_units),num(detail.k?.units),detail.m?.market_sales&&detail.m?.market_units?money(detail.m.market_sales/detail.m.market_units):'待补充'];
      document.querySelectorAll('#tab-overview .compare .placeholder').forEach((el,i)=>{if(compare[i])el.textContent=compare[i];});
    }
    document.querySelectorAll('#marketCompetition tbody tr[data-open]').forEach(row=>{const s=stats.find(x=>x.v.name===row.querySelector('b')?.textContent);if(!s)return;const vals=[money(s.m?.market_sales),num(s.m?.market_units),money(s.k?.sales),num(s.k?.units),pct(s.share),pct(s.share),s.k?.units&&s.k?.sales?money(s.k.sales/s.k.units):'待补充'];[...row.cells].slice(1,8).forEach((c,i)=>c.textContent=vals[i]);});
    document.querySelectorAll('#kmInternal tbody tr[data-open]').forEach(row=>{const s=stats.find(x=>x.v.name===row.querySelector('b')?.textContent);if(!s)return;const rate=s.k?.sales?s.k.ad_spend/s.k.sales:null, refund=s.k?.sales?s.k.refund_amount/s.k.sales:null, profit=s.k?.sales?s.k.profit/s.k.sales:null;const vals=['待补充','待补充',pct(profit),pct(rate),pct(refund),pct(profit),pct(rate),pct(refund),'待补充'];[...row.cells].slice(1,11).forEach((c,i)=>c.textContent=vals[i]);});
    document.addEventListener('click', e => {
      const target = e.target.closest('[data-open]');
      if (!target) return;
      const name = target.dataset.name || target.querySelector('b')?.textContent?.toLowerCase();
      const s = stats.find(x => x.v.name.toLowerCase() === name);
      if (!s) return;
      setTimeout(() => {
        const cards = document.querySelectorAll('#tab-overview .kpi .value');
        [money(s.m?.market_sales), money(s.k?.sales), s.share == null ? '待补充' : pct(s.share), '待补充'].forEach((v,i)=>{if(cards[i])cards[i].textContent=v;});
        const cells = document.querySelectorAll('#tab-overview .compare .placeholder');
        [money(s.m?.market_sales), money(s.k?.sales), num(s.m?.market_units), num(s.k?.units), s.m?.market_sales&&s.m?.market_units?money(s.m.market_sales/s.m.market_units):'待补充'].forEach((v,i)=>{if(cells[i])cells[i].textContent=v;});
      }, 0);
    }, {once:false});
    const nav=document.getElementById('vehicleNav');
  }
  load().catch(err => { console.error(err); const el=document.querySelector('.sub'); if(el) el.textContent='数据连接失败：'+err.message; });
  window.addEventListener('load', () => setTimeout(() => load().catch(console.error), 700));
})();
