import fs from 'fs';
let s = fs.readFileSync('index.html', 'utf8');
s = s.replace(/marketCard\.querySelector\('\.kpis'\)\.className='metric-grid-7';marketCard\.querySelector\('\.kpis'\)\.innerHTML=.*?\.join\(''\);/, "if(marketCard?.querySelector('.kpis')){marketCard.querySelector('.kpis').className='metric-grid-7';}");
fs.writeFileSync('index.html', s);
