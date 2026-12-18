/* =====================================================
   GRÁFICOS DO PAINEL — Analytics e o "Ritmo das vendas" da Visão geral
   Mesmo estilo do "Faturamento por dia": colunas finas (até 24px, ponta
   arredondada), linhas de 2px, grade clara, um eixo só, dica ao passar o
   mouse, tocar ou usar as setas, e "Ver em tabela" com os mesmos números.
   Preto = o que importa; cinza (#8f8f8a) = comparação ou contexto.
   As contas ficam em chart-data.js. Larguras e posições vão por JS
   (a CSP do painel não aceita style="" no HTML).
   Usa as funções de admin.js (money, fmtInt, esc, niceStep...).
===================================================== */
const CHART_MUTED = "#8f8f8a";
function chartTouch(){return !!(window.matchMedia&&window.matchMedia("(hover: none)").matches)}
function chartHow(){return chartTouch()?"Toque no gráfico":"Passe o mouse ou use as setas do teclado"}
function chartWidths(box){box.querySelectorAll("[data-w]").forEach(el=>{el.style.width=Math.max(0,Math.min(100,Number(el.dataset.w)))+"%"})}

/* ---------- Colunas (visitas por dia e por dia da semana) ----------
   items: [{value, label, tip:[título, valor, linha, linha], muted}] */
function drawColumns(box,items,{allLabels=false}={}){
  box._items=items;
  const W=Math.round(box.clientWidth);
  if(!W){box._pending=true;box._geo=null;return false}
  box._pending=false;box._width=W;
  const H=W<520?220:260,padL=W<520?36:46,padR=10,padT=26,padB=28,plotW=W-padL-padR,plotH=H-padT-padB,base=padT+plotH;
  const max=Math.max(0,...items.map(it=>it.value)),step=Math.max(1,Math.ceil(niceStep(max||10,4))),top=Math.max(step,Math.ceil((max||1)/step)*step);
  const y=v=>base-(v/top)*plotH,slot=plotW/Math.max(1,items.length),barW=Math.max(2,Math.min(24,slot*0.62));
  let grid="";for(let v=0;v<=top+0.001;v+=step){const gy=y(v).toFixed(1);grid+=`<line x1="${padL}" x2="${W-padR}" y1="${gy}" y2="${gy}" class="dc-grid${v===0?" dc-base":""}"/><text x="${padL-8}" y="${(+gy+4).toFixed(1)}" text-anchor="end" class="dc-tick">${axisInt(v)}</text>`}
  const every=allLabels?1:Math.max(1,Math.ceil(items.length/(W<520?4:8)));
  let bars="",labels="",maxIdx=-1;
  items.forEach((it,i)=>{
    const cx=padL+slot*i+slot/2,x=cx-barW/2;
    if(it.value>0){const yy=y(it.value),h=base-yy,rr=Math.min(4,barW/2,h);bars+=`<path class="dc-bar${it.muted?" is-muted":""}" data-i="${i}" d="M${x.toFixed(1)} ${base} V${(yy+rr).toFixed(1)} Q${x.toFixed(1)} ${yy.toFixed(1)} ${(x+rr).toFixed(1)} ${yy.toFixed(1)} H${(x+barW-rr).toFixed(1)} Q${(x+barW).toFixed(1)} ${yy.toFixed(1)} ${(x+barW).toFixed(1)} ${(yy+rr).toFixed(1)} V${base} Z"/>`;if(maxIdx<0||it.value>items[maxIdx].value)maxIdx=i}
    if((items.length-1-i)%every===0)labels+=`<text x="${cx.toFixed(1)}" y="${H-8}" text-anchor="middle" class="dc-tick">${esc(it.label)}</text>`;
  });
  let peak="";
  if(maxIdx>=0){const cx=padL+slot*maxIdx+slot/2,tx=Math.min(W-padR-4,Math.max(padL+4,cx)),anchor=tx===cx?"middle":(tx<cx?"end":"start");peak=`<text x="${tx.toFixed(1)}" y="${(y(items[maxIdx].value)-8).toFixed(1)}" text-anchor="${anchor}" class="dc-peak">${esc(fmtInt(Math.round(items[maxIdx].value)))}</text>`}
  setHTML(box,`<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true"><g>${grid}</g><line class="dc-cross" x1="0" x2="0" y1="${padT}" y2="${base}" visibility="hidden"/><g>${bars}</g>${peak}<g>${labels}</g></svg><div class="dc-tip" hidden><span class="dc-tip-date"></span><strong class="dc-tip-value"></strong><span class="dc-tip-count"></span><span class="dc-tip-split"></span></div>`);
  box._geo={padL,slot,padT,base,W};
  if(box._active!=null)showColumnTip(box,Math.min(box._active,items.length-1));
  return true;
}
function showColumnTip(box,i){
  const items=box._items,g=box._geo;if(!items||!g||i<0||i>=items.length)return;
  box._active=i;const it=items[i],tip=box.querySelector(".dc-tip"),cross=box.querySelector(".dc-cross");if(!tip)return;
  box.querySelectorAll(".dc-bar").forEach(el=>el.classList.toggle("is-active",Number(el.dataset.i)===i));
  const cx=g.padL+g.slot*i+g.slot/2;
  if(cross){cross.setAttribute("x1",cx);cross.setAttribute("x2",cx);cross.setAttribute("visibility","visible")}
  [".dc-tip-date",".dc-tip-value",".dc-tip-count",".dc-tip-split"].forEach((sel,k)=>{const el=tip.querySelector(sel),text=(it.tip&&it.tip[k])||"";el.textContent=text;el.hidden=!text});
  tip.hidden=false;
  const w=tip.offsetWidth,left=cx+14+w<=g.W?cx+14:Math.max(0,cx-14-w);
  tip.style.left=left+"px";tip.style.top=Math.max(0,g.padT-6)+"px";
}
// Mouse, toque e teclado; o gráfico acompanha a largura da tela (e aparece certo quando a aba é aberta).
function bindChart(box,{show,count,start,rerender,indexAt}){
  if(!box)return;
  const at=indexAt||(e=>{const g=box._geo,n=count();if(!g||!n)return -1;const x=e.clientX-box.getBoundingClientRect().left;return Math.max(0,Math.min(n-1,Math.floor((x-g.padL)/g.slot)))});
  box.addEventListener("pointermove",e=>{const i=at(e);if(i>=0)show(i)});
  // O toque também dá foco ao gráfico: o foco não troca o dia tocado pelo último dia.
  box.addEventListener("pointerdown",e=>{box._pointerFocus=true;const i=at(e);if(i>=0)show(i)});
  box.addEventListener("pointerleave",e=>{if(e.pointerType!=="touch"&&document.activeElement!==box)hideChartTip(box)});
  document.addEventListener("pointerdown",e=>{if(box._active!=null&&!box.contains(e.target))hideChartTip(box)});
  box.addEventListener("focus",()=>{if(box._pointerFocus){box._pointerFocus=false;return}const n=count();if(box._geo&&n)show(start?start():n-1)});
  box.addEventListener("blur",()=>hideChartTip(box));
  box.addEventListener("keydown",e=>{const n=count();if(!n||!box._geo)return;let i=box._active??n-1;if(e.key==="ArrowLeft")i--;else if(e.key==="ArrowRight")i++;else if(e.key==="Home")i=0;else if(e.key==="End")i=n-1;else if(e.key==="Escape"){hideChartTip(box);return}else return;e.preventDefault();show(Math.max(0,Math.min(n-1,i)))});
  if(window.ResizeObserver){let frame=0;new ResizeObserver(()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{const w=Math.round(box.clientWidth);if(w&&(box._pending||w!==box._width))rerender()})}).observe(box)}
}
function axisInt(v){return v>=10000?(v/1000).toLocaleString("pt-BR",{maximumFractionDigits:1})+" mil":fmtInt(v)}
function chartDay(d){return new Date(d.date+"T12:00:00")}
function chartDayLabel(d){return chartDay(d).toLocaleDateString("pt-BR",{weekday:"short",day:"2-digit",month:"2-digit"})}

/* ---------- Analytics: visitas por dia ----------
   Uma coluna por dia; período longo em tela estreita (e 90 dias no computador):
   cada coluna é uma semana, com a média por dia (a escala continua a mesma). */
function renderVisitsChart(series,anon){
  const box=$("analyticsChart");if(!box)return;
  box._series=series;box._anon=anon;
  const days=window.ChartData.days(series),hasAnon=days.some(d=>d.anon),total=days.reduce((n,d)=>n+d.shown,0),avg=days.length?total/days.length:0;
  const hint=$("analyticsChartHint"),table=$("analyticsVisitsTable");
  box.setAttribute("aria-label",`Gráfico de colunas das visitas por dia: média de ${fmtInt(Math.round(avg))} por dia em ${days.length} ${plural(days.length,"dia","dias")}.`);
  if(!total){box._geo=null;box._items=null;setHTML(box,'<p class="rank-empty">Sem visitas registradas no período.</p>');if(hint)hint.textContent="Nenhuma visita registrada no período.";if(table)setHTML(table,'<p class="field-help">Sem visitas registradas no período.</p>');return}
  const W=Math.round(box.clientWidth),plotW=W-(W<520?36:46)-10,weekly=W>0&&plotW/days.length<7;
  const bins=weekly?window.ChartData.weeks(days):days.map(d=>({...d,first:d,last:d,daily:d.shown,week:false}));
  const orders=b=>b.purchases?`${fmtInt(b.purchases)} ${plural(b.purchases,"pedido pago","pedidos pagos")} · ${money(b.revenue)}`:"nenhum pedido pago";
  // Preto: todas as visitas (contagem anônima). Cinza: dias antes dela, só quem aceitou as estatísticas.
  const items=bins.map(b=>{
    const date=b.week?`${shortDate(chartDay(b.first))} – ${shortDate(chartDay(b.last))}`:chartDayLabel(b);
    const tip=b.anon
      ?[date,b.week?`média de ${fmtInt(Math.round(b.daily))} visitas por dia`:`${fmtInt(b.visits)} ${plural(b.visits,"visita","visitas")}`,`${fmtInt(b.anonPageViews)} ${plural(b.anonPageViews,"página vista","páginas vistas")} · ${fmtInt(b.visitors)} ${plural(b.visitors,"aceitou","aceitaram")} as estatísticas`,orders(b)]
      :[date,b.week?`média de ${fmtInt(Math.round(b.daily))} por dia`:`${fmtInt(b.visitors)} ${plural(b.visitors,"visitante","visitantes")}`,hasAnon?"só quem aceitou as estatísticas (antes da contagem de todas as visitas)":`${fmtInt(b.pageViews)} ${plural(b.pageViews,"página vista","páginas vistas")}`,orders(b)];
    return {value:b.daily,label:shortDate(chartDay(b.first)),muted:hasAnon&&!b.anon,tip};
  });
  const since=anon&&anon.since?shortDate(chartDay({date:anon.since})):"";
  if(hint)hint.textContent=(hasAnon
    ?`Todas as visitas de cada dia, contadas de forma anônima (sem cookies) · média de ${fmtInt(Math.round(avg))} por dia.${days.some(d=>!d.anon)?` Em cinza, os dias antes de ${since}: só quem aceitou as estatísticas.`:""}`
    :`Visitantes únicos em cada dia (só quem aceitou as estatísticas) · média de ${fmtInt(Math.round(avg))} por dia.`)+` ${chartHow()} para ver o dia, com os pedidos e o faturamento.${weekly?" Aqui cada coluna é uma semana (média por dia).":""}`;
  drawColumns(box,items);
  // Tabela: o mesmo conteúdo, sem precisar passar o mouse (do dia mais recente ao mais antigo).
  if(table)setHTML(table,`<table class="table"><thead><tr><th>DIA</th>${hasAnon?"<th>VISITAS</th>":""}<th>${hasAnon?"ACEITARAM AS ESTATÍSTICAS":"VISITANTES"}</th><th>PÁGINAS VISTAS</th><th>PEDIDOS PAGOS</th><th>CONVERSÃO</th><th>FATURAMENTO</th></tr></thead><tbody>${days.slice().reverse().map(d=>`<tr><td>${esc(chartDayLabel(d))}</td>${hasAnon?`<td>${d.anon?fmtInt(d.visits):"—"}</td>`:""}<td>${fmtInt(d.visitors)}</td><td>${fmtInt(d.anon?d.anonPageViews:d.pageViews)}</td><td>${fmtInt(d.purchases)}</td><td>${pct(d.conversion)}</td><td>${money(d.revenue)}</td></tr>`).join("")}</tbody></table>`);
}

/* ---------- Analytics: visitas por dia da semana ----------
   Média de visitantes de cada dia da semana; o dia com mais movimento em preto, o resto em cinza. */
const WEEKDAY_NAMES={0:["Dom","domingo"],1:["Seg","segunda-feira"],2:["Ter","terça-feira"],3:["Qua","quarta-feira"],4:["Qui","quinta-feira"],5:["Sex","sexta-feira"],6:["Sáb","sábado"]};
function renderWeekdayChart(series){
  const box=$("analyticsWeekChart");if(!box)return;
  box._series=series;
  // Com a contagem anônima, só os dias que ela já cobre (todas as visitas); antes dela, quem aceitou.
  const all=window.ChartData.days(series),hasAnon=all.some(d=>d.anon),days=hasAnon?all.filter(d=>d.anon):all;
  const w=window.ChartData.weekdays(days),hint=$("analyticsWeekHint"),table=$("analyticsWeekTable");
  let best=-1;w.forEach((x,i)=>{if(x.n&&x.avg>0&&(best<0||x.avg>w[best].avg))best=i});
  if(best<0){box._geo=null;box._items=null;setHTML(box,'<p class="rank-empty">Sem visitas registradas no período.</p>');if(hint)hint.textContent="Nenhuma visita registrada no período.";if(table)setHTML(table,"");return}
  const name=x=>WEEKDAY_NAMES[x.weekday][1];
  box.setAttribute("aria-label",`Gráfico de colunas da média de visitantes por dia da semana. Mais movimento: ${name(w[best])}, média de ${fmtInt(Math.round(w[best].avg))}.`);
  if(hint)hint.textContent=(days.length<14?(hasAnon?`A contagem de todas as visitas começou há ${days.length} ${plural(days.length,"dia","dias")}: a comparação fica melhor com 2 semanas ou mais. `:"Escolha 30 dias ou mais para comparar melhor os dias da semana. "):"")+`Média de ${hasAnon?"visitas":"visitantes"} em cada dia da semana. Mais movimento: ${name(w[best])} (média de ${fmtInt(Math.round(w[best].avg))} por dia), um bom dia para postar novidades e mandar SMS.`;
  drawColumns(box,w.map((x,i)=>({value:x.avg,label:WEEKDAY_NAMES[x.weekday][0],muted:i!==best,tip:x.n
    ?[name(x),`média de ${fmtInt(Math.round(x.avg))} ${hasAnon?plural(Math.round(x.avg),"visita","visitas"):plural(Math.round(x.avg),"visitante","visitantes")}`,`${x.n} ${plural(x.n,"dia","dias")} no período · ${fmtInt(x.visitors)} no total`,`conversão de ${pct(x.conversion)}`]
    :[name(x),"sem dias no período","",""]})),{allLabels:true});
  if(table)setHTML(table,`<table class="table"><thead><tr><th>DIA DA SEMANA</th><th>DIAS NO PERÍODO</th><th>${hasAnon?"MÉDIA DE VISITAS":"MÉDIA DE VISITANTES"}</th><th>CONVERSÃO</th></tr></thead><tbody>${w.map(x=>`<tr><td>${esc(name(x))}</td><td>${fmtInt(x.n)}</td><td>${fmtInt(Math.round(x.avg))}</td><td>${pct(x.conversion)}</td></tr>`).join("")}</tbody></table>`);
}

/* ---------- Analytics: funil de compra ----------
   Barras do tamanho de cada etapa (a primeira é 100%), com o número e quanto passou da etapa anterior. */
function renderFunnel(d,anon){
  const box=$("analyticsFunnel");if(!box)return;
  // Com a contagem anônima: todas as visitas, quem pôs peça na sacola e quem começou o pagamento
  // (no máximo uma vez por visita) e os pedidos pagos nos mesmos dias. Sem ela: só quem aceitou.
  const since=anon&&anon.from&&anon.from>(anon.periodFrom||"")?` desde ${shortDate(chartDay({date:anon.from}))}`:"";
  const steps=window.ChartData.funnel(anon
    ?[{label:"Visitaram o site",value:anon.visits},{label:"Puseram peça na sacola",value:anon.cart},{label:"Começaram o pagamento",value:anon.checkout},{label:"Pagaram",value:anon.paidOrders}]
    :[{label:"Visitaram o site",value:d.visitors},{label:"Puseram no carrinho",value:d.addToCart},{label:"Começaram o checkout",value:d.checkoutStarted},{label:"Pagaram",value:d.paidOrders}]);
  if(!steps[0].value){setHTML(box,'<p class="rank-empty">Sem visitas registradas no período.</p>');return}
  const first=anon?`todas as visitas${since}, sem cookies`:"visitantes únicos que aceitaram as estatísticas";
  setHTML(box,steps.map((s,i)=>`<div class="rank-row funnel-step"><div class="rank-body"><div class="rank-top"><span class="rank-name">${esc(s.label)}</span><strong class="rank-value">${fmtInt(s.value)}</strong></div><div class="rank-track"><i data-w="${s.value?Math.max(0.6,s.ofFirst).toFixed(2):0}"></i></div><small class="rank-sub">${i===0?esc(first):i===1?`${esc(pct(s.ofFirst))} das visitas`:`${esc(pct(s.ofPrev))} da etapa anterior · ${esc(pct(s.ofFirst))} das visitas`}</small></div></div>`).join(""));
  chartWidths(box);
}

/* ---------- Analytics: abandono de carrinho ----------
   Uma barra só: a parte preta são os carrinhos que não viraram compra. */
function renderCartMeter(d){
  const box=$("analyticsCarts");if(!box)return;
  const active=Number(d.activeCarts||0),converted=Number(d.convertedCarts||0),all=active+converted;
  if(!all){setHTML(box,'<p class="rank-empty">Nenhum carrinho no período.</p>');return}
  const rate=active/all*100;
  setHTML(box,`<div class="meter-figure"><strong>${esc(pct(rate))}</strong><span>dos carrinhos não viraram compra</span></div><div class="meter" role="img" aria-label="${esc(`${pct(rate)} dos carrinhos abandonados: ${active} de ${all}`)}"><i data-w="${rate.toFixed(2)}"></i></div><ul class="meter-legend"><li><i class="meter-key is-fill" aria-hidden="true"></i><span><strong>${fmtInt(active)}</strong> ${plural(active,"carrinho parado","carrinhos parados")}, com <strong>${esc(money(d.abandonedValue))}</strong> em peças</span></li><li><i class="meter-key" aria-hidden="true"></i><span><strong>${fmtInt(converted)}</strong> ${plural(converted,"virou compra","viraram compra")}</span></li></ul>`);
  chartWidths(box);
}

/* ---------- Números do Analytics com a tendência do período ----------
   Linha cinza do período inteiro; o ponto preto é o dia mais recente. */
function sparkHtml(values){
  if(!values||values.length<2)return "";
  const W=120,H=32,max=Math.max(...values),min=Math.min(0,...values),y=v=>H-2-((v-min)/((max-min)||1))*(H-4);
  const d=values.map((v,i)=>(i?"L":"M")+(i*W/(values.length-1)).toFixed(2)+" "+y(v).toFixed(2)).join(" ");
  return `<div class="spark" aria-hidden="true"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><path d="${d}" vector-effect="non-scaling-stroke"/></svg><i data-top="${(y(values[values.length-1])/H*100).toFixed(2)}"></i></div>`;
}
function renderAnalyticsKpis(d,series,anon){
  const box=$("analyticsKpis");if(!box)return;
  const days=window.ChartData.days(series),col=k=>days.map(x=>x[k]);
  const tile=(label,value,sub,values)=>`<div class="kpi kpi-spark"><span class="kpi-label">${esc(label)}</span><strong class="kpi-value">${esc(value)}</strong><small class="kpi-sub">${esc(sub)}</small>${sparkHtml(values)}</div>`;
  const orders=Number(d.orders)>=Number(d.paidOrders)&&Number(d.orders)>0?`de ${fmtInt(d.orders)} ${plural(Number(d.orders),"pedido criado","pedidos criados")} no site`:"no período";
  let first,last;
  if(anon){
    // Visitas e conversão com a contagem anônima (todas as visitas); desde quando, se começou no meio do período.
    const since=anon.from&&anon.from>(anon.periodFrom||"")?` desde ${shortDate(chartDay({date:anon.from}))}`:"";
    first=tile("Visitas",fmtInt(anon.visits),`todas as visitas${since}, sem cookies · ${fmtInt(anon.pageViews)} páginas vistas`,col("shown"));
    last=tile("Conversão",pct(anon.visits?anon.paidOrders/anon.visits*100:0),`das visitas viraram pedido pago${since}`,col("conversion"));
  }else{
    const perVisitor=d.visitors?(Number(d.pageViews||0)/d.visitors).toLocaleString("pt-BR",{maximumFractionDigits:1}):"0";
    first=tile("Visitantes únicos",fmtInt(d.visitors),`${fmtInt(d.pageViews)} páginas vistas · ${perVisitor} por visitante`,col("visitors"));
    last=tile("Conversão",pct(d.conversionRate),"das visitas viraram pedido pago",col("conversion"));
  }
  setHTML(box,first+tile("Pedidos pagos",fmtInt(d.paidOrders),orders,col("purchases"))+tile("Faturamento bruto",money(d.grossRevenue),`ticket médio ${money(d.ticketAverage)}`,col("revenue"))+last);
  box.querySelectorAll(".spark i[data-top]").forEach(el=>{el.style.top=el.dataset.top+"%"});
}

/* ---------- Analytics: de onde vêm as visitas (contagem anônima) ----------
   Barras por origem (maior primeiro) e a divisão celular × computador. */
const SOURCE_LABELS={instagram:"Instagram",facebook:"Facebook",google:"Google",whatsapp:"WhatsApp",sms:"SMS",tiktok:"TikTok",email:"E-mail",youtube:"YouTube",pinterest:"Pinterest",x:"X (Twitter)",buscador:"Outros buscadores",outros:"Outros sites",campanha:"Outras campanhas",direto:"Direto"};
function renderSources(anon){
  const box=$("analyticsSources"),panel=$("analyticsSourcesPanel");if(!box||!panel)return;
  panel.hidden=!anon;if(!anon)return;
  const list=(anon.sources||[]).filter(x=>x.visits>0),total=list.reduce((n,x)=>n+x.visits,0);
  if(!total){setHTML(box,'<p class="rank-empty">Nenhuma visita contada no período ainda.</p>');return}
  const max=list[0].visits,dev=anon.devices||{},devTotal=(dev.mobile||0)+(dev.desktop||0),mobile=devTotal?dev.mobile/devTotal*100:0;
  setHTML(box,`<div class="rank-list">${list.slice(0,7).map(x=>`<div class="rank-row"><div class="rank-body"><div class="rank-top"><span class="rank-name">${esc(SOURCE_LABELS[x.source]||"Outros")}</span><strong class="rank-value">${fmtInt(x.visits)}</strong></div><div class="rank-track"><i data-w="${(x.visits/max*100).toFixed(1)}"></i></div><small class="rank-sub">${esc(pct(x.visits/total*100))} das visitas</small></div></div>`).join("")}</div>`+
    (devTotal?`<div class="device-split"><div class="meter" role="img" aria-label="${esc(`${pct(mobile)} das visitas pelo celular`)}"><i data-w="${mobile.toFixed(2)}"></i></div><ul class="meter-legend"><li><i class="meter-key is-fill" aria-hidden="true"></i><span><strong>${esc(pct(mobile))}</strong> pelo celular</span></li><li><i class="meter-key" aria-hidden="true"></i><span><strong>${esc(pct(100-mobile))}</strong> pelo computador</span></li></ul></div>`:""));
  chartWidths(box);
}

/* ---------- Visão geral: ritmo das vendas ----------
   Faturamento somado dia a dia no período (preto) e no mesmo período do mês anterior (cinza),
   no mesmo eixo: dá para ver se a loja está à frente ou atrás do mês passado. */
function renderPaceChart(cur,prev,r){
  const box=$("dashPaceChart");if(!box)return;
  box._args=[cur,prev,r];
  const n=Math.max(1,r.days),pn=Math.max(1,Math.ceil((r.prevEnd-r.prevStart)/DAY_MS));
  const a=window.ChartData.cumulative(cur,r.start,n),b=window.ChartData.cumulative(prev,r.prevStart,pn),N=Math.max(n,pn);
  const dayAt=(start,i)=>new Date(new Date(start).getFullYear(),new Date(start).getMonth(),new Date(start).getDate()+i);
  // Líquido acumulado: o mesmo cálculo do "líquido" dos cartões (periodNet, em admin.js): o que as
  // vendas do faturamento renderam na InfinitePay. O do último dia é igual ao do cartão de Faturamento.
  if(!box._net||box._net.cur!==cur||box._net.prev!==prev||box._net.r!==r){
    const netOf=(start,count,limit)=>typeof periodNet==="function"?Array.from({length:count},(_,i)=>periodNet(start,Math.min(dayAt(start,i+1).getTime()-1,limit))):null;
    box._net={cur,prev,r,a:netOf(r.start,n,r.end),b:netOf(r.prevStart,pn,r.prevEnd-1)};
  }
  const an=box._net.a,bn=box._net.b;
  box._pace={a,b,n,pn,N,r,dayAt,an,bn};
  // Compara com o fim do período anterior (como o cartão de Faturamento): 01/11 a 30/11 contra
  // 01/10 a 31/10 inteiro, não só até 30/10.
  const nowV=a[n-1],k=pn-1,thenV=b[k];
  const netText=x=>x?`líquido ${x.approx?"≈ ":""}${money(x.net)}`:"";
  const legend=$("dashPaceLegend");
  if(legend)setHTML(legend,`<span class="lg"><i class="lg-line"></i>${esc(r.days===1?"Hoje":"Este período")}</span><span class="lg"><i class="lg-line is-prev"></i>${esc(r.prevLabel)}</span>`);
  const hint=$("dashPaceHint");
  if(hint){const diff=thenV?(nowV-thenV)/thenV*100:0,dir=!thenV?(nowV?"up":"flat"):window.DashCompare.trend(nowV,thenV);
    const pctText=Math.abs(diff).toLocaleString("pt-BR",{maximumFractionDigits:Math.abs(diff)<10?1:0})+"%";
    const nowNet=an&&an[n-1]?` (${netText(an[n-1])})`:"",thenNet=bn&&bn[k]?`; ${netText(bn[k])}`:"";
    const prevName=r.prevLabel,vs=!thenV?`; em ${prevName} não houve vendas`:dir==="flat"?`, igual a ${prevName} (${money(thenV)}${thenNet})`:`, ${pctText} ${dir==="up"?"acima de":"abaixo de"} ${prevName} (${money(thenV)}${thenNet})`;
    hint.textContent=!nowV&&!thenV?"Faturamento somado dia a dia. Nenhuma venda nos dois períodos.":`Faturamento somado dia a dia: ${money(nowV)} até ${shortDate(r.end)}${nowNet}${vs}. ${chartHow()} para ver cada dia.`}
  box.setAttribute("aria-label",`Gráfico de linhas do faturamento acumulado: ${money(nowV)} neste período e ${money(thenV)} em ${r.prevLabel}.`);
  const W=Math.round(box.clientWidth);
  if(!W){box._pending=true;box._geo=null;return}
  box._pending=false;box._width=W;
  const wide=W>=520,H=wide?250:220,padL=wide?52:40,padR=wide?92:14,padT=24,padB=28,plotW=W-padL-padR,plotH=H-padT-padB,base=padT+plotH;
  const max=Math.max(0,...a,...b),step=niceStep(max||1000,4),top=Math.max(step,Math.ceil((max||1)/step)*step);
  const x=i=>padL+(N===1?plotW/2:i*plotW/(N-1)),y=v=>base-(v/top)*plotH;
  let grid="";for(let v=0;v<=top+0.001;v+=step){const gy=y(v).toFixed(1);grid+=`<line x1="${padL}" x2="${W-padR}" y1="${gy}" y2="${gy}" class="dc-grid${v===0?" dc-base":""}"/><text x="${padL-8}" y="${(+gy+4).toFixed(1)}" text-anchor="end" class="dc-tick">${axisMoney(v)}</text>`}
  const path=list=>list.map((v,i)=>(i?"L":"M")+x(i).toFixed(1)+" "+y(v).toFixed(1)).join(" ");
  const area=`${path(a)} L${x(n-1).toFixed(1)} ${base} L${x(0).toFixed(1)} ${base} Z`;
  const every=Math.max(1,Math.ceil(N/(W<520?4:7)));
  let labels="";for(let i=0;i<N;i++)if((N-1-i)%every===0)labels+=`<text x="${x(i).toFixed(1)}" y="${H-8}" text-anchor="middle" class="dc-tick">${esc(shortDate(dayAt(i<n?r.start:r.prevStart,i)))}</text>`;
  // Rótulo no fim de cada linha, à direita do ponto. Colados (ou tela estreita): só o do período atual,
  // e o outro valor fica na legenda do texto acima, na dica e na tabela.
  const ya=y(nowV),yb=y(b[pn-1]),close=Math.abs(ya-yb)<15&&Math.abs(x(n-1)-x(pn-1))<60;
  const ends=wide
    ?`<text x="${(x(n-1)+10).toFixed(1)}" y="${(ya+4).toFixed(1)}" class="pc-label is-cur">${esc(money(nowV))}</text>`+(close?"":`<text x="${(x(pn-1)+10).toFixed(1)}" y="${(yb+4).toFixed(1)}" class="pc-label is-prev">${esc(money(b[pn-1]))}</text>`)
    :`<text x="${(x(n-1)-6).toFixed(1)}" y="${(ya-10).toFixed(1)}" text-anchor="end" class="pc-label is-cur">${esc(money(nowV))}</text>`;
  setHTML(box,`<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true"><g>${grid}</g><line class="dc-cross" x1="0" x2="0" y1="${padT}" y2="${base}" visibility="hidden"/><path class="pc-area" d="${area}"/><path class="pc-line is-prev" d="${path(b)}"/><path class="pc-line is-cur" d="${path(a)}"/><circle class="pc-dot is-prev" cx="${x(pn-1).toFixed(1)}" cy="${yb.toFixed(1)}" r="4"/><circle class="pc-dot is-cur" cx="${x(n-1).toFixed(1)}" cy="${ya.toFixed(1)}" r="4"/><circle class="pc-hover is-prev" r="4" visibility="hidden"/><circle class="pc-hover is-cur" r="4" visibility="hidden"/>${ends}<g>${labels}</g></svg><div class="dc-tip pace-tip" hidden><span class="dc-tip-date"></span><span class="pace-row is-cur"><i></i><strong></strong><small></small><small class="pace-net"></small></span><span class="pace-row is-prev"><i></i><strong></strong><small></small><small class="pace-net"></small></span></div>`);
  box._geo={padL,padT,base,W,x,y,plotW};
  // Tabela: o acumulado de cada dia nos dois períodos.
  const table=$("dashPaceTable");
  if(table){const net=(list,i)=>list&&list[i]?esc((list[i].approx?"≈ ":"")+money(list[i].net)):"—";let rows="";
    for(let i=N-1;i>=0;i--)rows+=`<tr><td data-label="Este período">${i<n?esc(shortDate(dayAt(r.start,i))):"—"}</td><td data-label="Bruto">${i<n?money(a[i]):"—"}</td><td data-label="Líquido">${i<n?net(an,i):"—"}</td><td data-label="Mês anterior">${i<pn?esc(shortDate(dayAt(r.prevStart,i))):"—"}</td><td data-label="Bruto">${i<pn?money(b[i]):"—"}</td><td data-label="Líquido">${i<pn?net(bn,i):"—"}</td></tr>`;
    setHTML(table,`<table class="table pace-table"><thead><tr><th colspan="3">ESTE PERÍODO (ACUMULADO)</th><th colspan="3" class="pace-prev-head">MÊS ANTERIOR (ACUMULADO)</th></tr><tr><th>DATA</th><th>BRUTO</th><th>LÍQUIDO</th><th class="pace-prev-head">DATA</th><th>BRUTO</th><th>LÍQUIDO</th></tr></thead><tbody>${rows}</tbody></table>`)}
  if(box._active!=null)showPaceTip(box,Math.min(box._active,N-1));
}
function showPaceTip(box,i){
  const p=box._pace,g=box._geo;if(!p||!g||i<0||i>=p.N)return;
  box._active=i;const tip=box.querySelector(".dc-tip"),cross=box.querySelector(".dc-cross");if(!tip)return;
  const cx=g.x(i);
  if(cross){cross.setAttribute("x1",cx);cross.setAttribute("x2",cx);cross.setAttribute("visibility","visible")}
  [["is-cur",p.a,p.n,p.r.start,p.an],["is-prev",p.b,p.pn,p.r.prevStart,p.bn]].forEach(([cls,list,len,start,nets])=>{
    const dot=box.querySelector(".pc-hover."+cls),row=tip.querySelector(".pace-row."+cls),has=i<len;
    if(dot){dot.setAttribute("cx",cx);dot.setAttribute("cy",has?g.y(list[i]):0);dot.setAttribute("visibility",has?"visible":"hidden")}
    row.hidden=!has;
    if(has){row.querySelector("strong").textContent=money(list[i]);row.querySelector("small").textContent=cls==="is-cur"?"acumulado neste período":"mês anterior, até "+shortDate(p.dayAt(start,i));
      const netEl=row.querySelector(".pace-net"),x=nets&&nets[i];netEl.hidden=!x;if(x)netEl.textContent=`líquido ${x.approx?"≈ ":""}${money(x.net)}`}
  });
  tip.querySelector(".dc-tip-date").textContent=i<p.n?p.dayAt(p.r.start,i).toLocaleDateString("pt-BR",{weekday:"short",day:"2-digit",month:"2-digit"}):`${shortDate(p.dayAt(p.r.prevStart,i))} do mês anterior`;
  tip.hidden=false;
  const w=tip.offsetWidth,left=cx+14+w<=g.W?cx+14:Math.max(0,cx-14-w);
  tip.style.left=left+"px";tip.style.top=Math.max(0,g.padT-6)+"px";
}

/* ---------- Visão geral: meta do mês ----------
   Faturamento somado dia a dia (verde), a reta do ritmo da meta (cinza tracejado, de zero no dia 1º
   até a meta no fim do mês), a linha da meta e, a partir do 4º dia, a previsão (verde tracejado):
   o ritmo de até agora levado até o fim do mês. O eixo x é o mês inteiro; hoje fica na hora de agora. */
function renderGoalChart(p){
  const box=$("dashGoalChart");if(!box)return;
  box._goal=p;
  const hint=$("dashGoalChartHint");
  if(hint)hint.textContent=`Verde: o que a loja já faturou, somado dia a dia. Cinza tracejado: o ritmo para bater a meta${p.hasProjection?"; verde tracejado: onde o mês fecha se continuar assim":""}. ${chartHow()} para ver cada dia.`;
  box.setAttribute("aria-label",`Gráfico da meta do mês: ${money(p.actual)} faturados de ${money(p.goal)}; o ritmo da meta pedia ${money(p.expected)} até agora.${p.hasProjection?` Previsão do mês: ${money(p.projection)}.`:""}`);
  const W=Math.round(box.clientWidth);
  if(!W){box._pending=true;box._geo=null;return}
  box._pending=false;box._width=W;
  const wide=W>=520,H=wide?240:210,padL=wide?52:40,padR=wide?64:12,padT=22,padB=28,plotW=W-padL-padR,plotH=H-padT-padB,base=padT+plotH;
  const max=Math.max(p.goal,p.actual,p.hasProjection?p.projection:0)*1.04,step=niceStep(max||1000,4),top=Math.max(step,Math.ceil((max||1)/step)*step);
  const x=d=>padL+Math.max(0,Math.min(p.days,d))/p.days*plotW,y=v=>base-(v/top)*plotH;
  let grid="";for(let v=0;v<=top+0.001;v+=step){const gy=y(v).toFixed(1);grid+=`<line x1="${padL}" x2="${W-padR}" y1="${gy}" y2="${gy}" class="dc-grid${v===0?" dc-base":""}"/><text x="${padL-8}" y="${(+gy+4).toFixed(1)}" text-anchor="end" class="dc-tick">${axisMoney(v)}</text>`}
  // Pontos do vendido: fim de cada dia até ontem e, hoje, a hora de agora.
  const pts=[[0,0]];p.cumulative.forEach((v,i)=>pts.push([i<p.today-1?i+1:p.elapsed,v]));
  box._points=pts.slice(1);
  const line=pts.map(([d,v],i)=>(i?"L":"M")+x(d).toFixed(1)+" "+y(v).toFixed(1)).join(" ");
  const last=pts[pts.length-1],lx=x(last[0]),ly=y(last[1]);
  const area=`${line} L${lx.toFixed(1)} ${base} L${x(0).toFixed(1)} ${base} Z`;
  const gy=y(p.goal);
  const goalLabel=wide?`<text x="${(W-padR+8).toFixed(1)}" y="${(gy+4).toFixed(1)}" class="gc-goal-label">meta</text>`:`<text x="${(padL+4).toFixed(1)}" y="${(gy-6).toFixed(1)}" class="gc-goal-label">meta ${esc(axisMoney(p.goal))}</text>`;
  const proj=p.hasProjection?`<path class="gc-proj" d="M${lx.toFixed(1)} ${ly.toFixed(1)} L${x(p.days).toFixed(1)} ${y(p.projection).toFixed(1)}"/><circle class="gc-proj-dot" cx="${x(p.days).toFixed(1)}" cy="${y(p.projection).toFixed(1)}" r="3.5"/>`:"";
  // Dias no eixo: 1º, 8, 15, 22, 29 (no celular, de 10 em 10).
  const month=new Date(p.month+"-01T12:00:00"),every=wide?7:10;
  let labels="";for(let d=1;d<=p.days;d+=every)labels+=`<text x="${x(d-0.5).toFixed(1)}" y="${H-8}" text-anchor="middle" class="dc-tick">${esc(shortDate(new Date(month.getFullYear(),month.getMonth(),d)))}</text>`;
  setHTML(box,`<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true"><g>${grid}</g><line class="gc-goal" x1="${padL}" x2="${W-padR}" y1="${gy.toFixed(1)}" y2="${gy.toFixed(1)}"/>${goalLabel}<path class="gc-pace" d="M${x(0).toFixed(1)} ${base} L${x(p.days).toFixed(1)} ${gy.toFixed(1)}"/><line class="dc-cross" x1="0" x2="0" y1="${padT}" y2="${base}" visibility="hidden"/><path class="gc-area" d="${area}"/>${proj}<path class="gc-line" d="${line}"/><circle class="gc-dot" cx="${lx.toFixed(1)}" cy="${ly.toFixed(1)}" r="4.5"/><circle class="gc-hover" r="4.5" visibility="hidden"/><circle class="gc-hover is-pace" r="3.5" visibility="hidden"/><g>${labels}</g></svg><div class="dc-tip pace-tip" hidden><span class="dc-tip-date"></span><span class="pace-row is-cur"><i></i><strong></strong><small></small></span><span class="pace-row is-pace"><i></i><strong></strong><small></small></span><span class="dc-tip-count"></span></div>`);
  box._geo={padL,padT,base,W,x,y,plotW};
  // Tabela: cada dia do mês até hoje, do mais recente ao mais antigo.
  const table=$("dashGoalTable");
  if(table){let rows="";for(let i=p.today-1;i>=0;i--){const day=new Date(month.getFullYear(),month.getMonth(),i+1),meta=i===p.today-1?p.expected:window.GoalPace.goalUntilDay(p.goal,i+1,p.days),diff=p.cumulative[i]-meta;
      rows+=`<tr><td data-label="Dia">${esc(i===p.today-1?"Hoje, até agora":day.toLocaleDateString("pt-BR",{weekday:"short",day:"2-digit",month:"2-digit"}))}</td><td data-label="Vendido no dia">${money(p.daily[i])}</td><td data-label="Acumulado">${money(p.cumulative[i])}</td><td data-label="Ritmo da meta">${money(meta)}</td><td data-label="Diferença" class="${diff>=0?"is-up":"is-down"}">${diff>=0?"+":"−"} ${money(Math.abs(diff))}</td></tr>`}
    setHTML(table,`<table class="table goal-table"><thead><tr><th>DIA</th><th>VENDIDO NO DIA</th><th>ACUMULADO</th><th>RITMO DA META</th><th>DIFERENÇA</th></tr></thead><tbody>${rows}</tbody></table>`)}
  if(box._active!=null)showGoalTip(box,Math.min(box._active,p.today-1));
}
function showGoalTip(box,i){
  const p=box._goal,g=box._geo,pts=box._points;if(!p||!g||!pts||i<0||i>=pts.length)return;
  box._active=i;const tip=box.querySelector(".dc-tip"),cross=box.querySelector(".dc-cross");if(!tip)return;
  const isToday=i===p.today-1,[d,v]=pts[i],cx=g.x(d),meta=isToday?p.expected:window.GoalPace.goalUntilDay(p.goal,i+1,p.days),diff=v-meta;
  if(cross){cross.setAttribute("x1",cx);cross.setAttribute("x2",cx);cross.setAttribute("visibility","visible")}
  const dot=box.querySelector(".gc-hover:not(.is-pace)"),paceDot=box.querySelector(".gc-hover.is-pace");
  if(dot){dot.setAttribute("cx",cx);dot.setAttribute("cy",g.y(v));dot.setAttribute("visibility","visible")}
  if(paceDot){paceDot.setAttribute("cx",cx);paceDot.setAttribute("cy",g.y(meta));paceDot.setAttribute("visibility","visible")}
  const month=new Date(p.month+"-01T12:00:00"),day=new Date(month.getFullYear(),month.getMonth(),i+1);
  tip.querySelector(".dc-tip-date").textContent=isToday?"Hoje, até agora":day.toLocaleDateString("pt-BR",{weekday:"short",day:"2-digit",month:"2-digit"});
  const cur=tip.querySelector(".pace-row.is-cur"),pace=tip.querySelector(".pace-row.is-pace");
  cur.querySelector("strong").textContent=money(v);cur.querySelector("small").textContent="faturado até "+(isToday?"agora":"o fim do dia");
  pace.querySelector("strong").textContent=money(meta);pace.querySelector("small").textContent="ritmo da meta";
  tip.querySelector(".dc-tip-count").textContent=`${diff>=0?"à frente":"atrás"} ${money(Math.abs(diff))} · vendido no dia ${money(p.daily[i])}`;
  tip.hidden=false;
  const w=tip.offsetWidth,left=cx+14+w<=g.W?cx+14:Math.max(0,cx-14-w);
  tip.style.left=left+"px";tip.style.top=Math.max(0,g.padT-6)+"px";
}

(function(){
  const visits=$("analyticsChart"),week=$("analyticsWeekChart"),pace=$("dashPaceChart");
  bindChart(visits,{show:i=>showColumnTip(visits,i),count:()=>(visits._items||[]).length,rerender:()=>{if(visits._series)renderVisitsChart(visits._series,visits._anon)}});
  bindChart(week,{show:i=>showColumnTip(week,i),count:()=>(week._items||[]).length,start:()=>Math.max(0,(week._items||[]).findIndex(it=>!it.muted)),rerender:()=>{if(week._series)renderWeekdayChart(week._series)}});
  const goal=$("dashGoalChart");
  bindChart(goal,{show:i=>showGoalTip(goal,i),count:()=>(goal._points||[]).length,rerender:()=>{if(goal._goal)renderGoalChart(goal._goal)},
    indexAt:e=>{const g=goal._geo,pts=goal._points;if(!g||!pts||!pts.length)return -1;const xx=e.clientX-goal.getBoundingClientRect().left;let best=0;pts.forEach(([d],k)=>{if(Math.abs(g.x(d)-xx)<Math.abs(g.x(pts[best][0])-xx))best=k});return best}});
  bindChart(pace,{show:i=>showPaceTip(pace,i),count:()=>pace._pace?pace._pace.N:0,start:()=>pace._pace?pace._pace.n-1:0,rerender:()=>{if(pace._args)renderPaceChart(...pace._args)},
    indexAt:e=>{const g=pace._geo,p=pace._pace;if(!g||!p)return -1;const xx=e.clientX-pace.getBoundingClientRect().left;return p.N===1?0:Math.max(0,Math.min(p.N-1,Math.round((xx-g.padL)/(g.plotW/(p.N-1)))))}});
})();
