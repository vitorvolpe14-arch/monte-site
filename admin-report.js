/* =====================================================
   RELATÓRIO DO MÊS NO PAINEL — aba Relatório.
   · As vendas são as da Visão geral (site + Olist + InfinitePay) e o lucro é o do Lucro real:
     os números batem com o resto do painel. Contas em report-calc.js e profit-calc.js.
   · Resumo do mês no alto: se o mês foi bom ou ruim (faturamento e lucro contra o mês anterior,
     margem e meta), onde o dinheiro mais foi gasto e o panorama (vendas, destaques, pontos de
     atenção). O texto sai de ReportCalc.monthSummary; vai para o PDF também.
   · Roscas com legenda detalhada (valor, % e vendas); colunas por dia e dos últimos 6 meses
     (admin-charts.js); barras das mais vendidas; tabelas de reposições, custos e retiradas.
   · Cores das roscas (validadas para daltonismo e contraste): --rp-1…--rp-5 no admin-axis.css;
     "Outras" e "Ainda sem destino" vão hachurados. Cada parte tem nome e valor escritos.
   · No último dia do mês chega o aviso (celular e e-mail) com /admin#relatorio=AAAA-MM.
   · "Salvar em PDF": o painel monta o PDF (report-pdf.js, com a pdf-lib carregada só na aba
     Relatório) com os mesmos números da tela, guardados em rpPdf a cada desenho. No celular abre
     o menu de compartilhar (Salvar em Arquivos, WhatsApp, Imprimir); no computador, baixa o
     arquivo. A impressão do navegador não serve: no app instalado no iPhone ela não faz nada.
     O Ctrl+P do computador continua imprimindo só o relatório (CSS de impressão).
   Usa as funções do admin.js ($, money, moneyHtml, esc, setHTML, fmtInt, plural, dashSales,
   monthlyGoals), do admin-costs.js (costsData, profitSales, restocksForCost, withdrawalLabel) e do
   admin-charts.js.
===================================================== */
let reportMonth = null; // { y, m }
let reportUid = 0;
// O que o PDF precisa de cada parte do relatório (preenchido a cada renderReport).
let rpPdf = {};
let reportPdfBusy = false, reportPdfFile = null, reportPdfLib = null;

const REPORT_ORDER = {
    channel: ["Site", "Olist · loja (PDV)", "Olist · pedido de venda", "InfinitePay · sem venda registrada"],
    payment: ["Pix", "Cartão de crédito", "Cartão de débito", "Cartão (crédito ou débito)", "Dinheiro", "Boleto", "Transferência", "Não informado"]
};

const rpMonthName = mo => new Date(mo.y, mo.m, 1).toLocaleDateString("pt-BR", { month: "long" });
const rpPct = v => (v * 100).toLocaleString("pt-BR", { maximumFractionDigits: v > 0 && v < 0.1 ? 1 : 0 }) + "%";
const rpShort = v => Math.abs(v) >= 10000 ? "R$ " + (v / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " mil" : money(v);

function openReport(key) {
    const m = window.ReportCalc && ReportCalc.parseMonth(key);
    if (m) { reportMonth = m; reportPdfReset(); }
    if (typeof showSection === "function") showSection("report");
}
window.openReport = openReport;

function reportVisible() {
    const s = $("reportSection");
    return !!s && !s.classList.contains("hidden");
}

/* ---------- Rosca ----------
   parts: [{ label, value, share, cls, sub }] — cls: rp-s1…rp-s5, rp-gray ou rp-hatch. */
function rpArc(cx, cy, R, r, a0, a1) {
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const pt = (rad, ang) => `${(cx + rad * Math.cos(ang)).toFixed(2)} ${(cy + rad * Math.sin(ang)).toFixed(2)}`;
    return `M${pt(R, a0)} A${R} ${R} 0 ${large} 1 ${pt(R, a1)} L${pt(r, a1)} A${r} ${r} 0 ${large} 0 ${pt(r, a0)} Z`;
}
function rpDonutHtml({ parts, center, centerSub, label, empty, valueHtml = v => moneyHtml(v) }) {
    const shown = parts.filter(p => p.value > 0);
    if (!shown.length) return `<p class="field-help report-empty">${esc(empty || "Nada no mês.")}</p>`;
    const uid = "rpHatch" + (++reportUid);
    const S = 176, c = S / 2, R = 84, r = 58;
    let a = -Math.PI / 2, segs = "";
    shown.forEach(p => {
        const i = parts.indexOf(p);
        const fill = p.cls === "rp-hatch" ? ` fill="url(#${uid})"` : "";
        if (p.share >= 0.9999) {
            segs += `<path class="rp-seg ${p.cls}" data-i="${i}" fill-rule="evenodd"${fill} d="M${c - R} ${c} a${R} ${R} 0 1 0 ${2 * R} 0 a${R} ${R} 0 1 0 ${-2 * R} 0 Z M${c - r} ${c} a${r} ${r} 0 1 1 ${2 * r} 0 a${r} ${r} 0 1 1 ${-2 * r} 0 Z"/>`;
            return;
        }
        const b = a + p.share * Math.PI * 2;
        segs += `<path class="rp-seg ${p.cls}" data-i="${i}"${fill} d="${rpArc(c, c, R, r, a, b)}"/>`;
        a = b;
    });
    const legend = parts.map((p, i) => `<li><button type="button" class="rp-leg" data-i="${i}"${p.value > 0 ? "" : " disabled"}><span class="rp-sw ${p.cls}"></span><span class="rp-leg-name">${esc(p.label)}${p.sub ? `<small>${esc(p.sub)}</small>` : ""}</span><b class="rp-leg-val">${valueHtml(p.value)}</b><span class="rp-leg-pct">${esc(rpPct(p.share))}</span></button></li>`).join("");
    return `<div class="rp-donut">
<div class="rp-ring"><svg viewBox="0 0 ${S} ${S}" role="img" aria-label="${esc(label)}"><defs><pattern id="${uid}" patternUnits="userSpaceOnUse" width="6" height="6" patternTransform="rotate(45)"><rect width="6" height="6" class="rp-hatch-bg"/><rect width="2" height="6" class="rp-hatch-ink"/></pattern></defs><g>${segs}</g><text x="${c}" y="${c - 2}" text-anchor="middle" class="rp-center-value">${esc(center)}</text><text x="${c}" y="${c + 17}" text-anchor="middle" class="rp-center-sub">${esc(centerSub)}</text></svg></div>
<ul class="rp-legend">${legend}</ul></div>`;
}
// Passar o mouse, tocar ou focar uma parte (na rosca ou na legenda) mostra o valor dela no centro.
function rpBindDonut(box, parts, center, centerSub, short = rpShort) {
    const wrap = box.querySelector(".rp-donut");
    if (!wrap) return;
    const value = wrap.querySelector(".rp-center-value"), sub = wrap.querySelector(".rp-center-sub");
    const set = i => {
        const p = i === null ? null : parts[i];
        if (p && !(p.value > 0)) return;
        if (p) wrap.dataset.active = String(i); else delete wrap.dataset.active;
        wrap.querySelectorAll("[data-i]").forEach(el => el.classList.toggle("is-active", p !== null && Number(el.dataset.i) === i));
        value.textContent = p ? short(p.value) : center;
        sub.textContent = p ? `${rpPct(p.share)} · ${p.label.length > 18 ? p.label.slice(0, 17) + "…" : p.label}` : centerSub;
    };
    wrap.querySelectorAll("[data-i]").forEach(el => {
        const i = Number(el.dataset.i);
        el.addEventListener("pointerenter", () => set(i));
        el.addEventListener("focus", () => set(i));
        el.addEventListener("click", () => set(wrap.dataset.active === String(i) ? null : i));
    });
    wrap.addEventListener("pointerleave", e => { if (e.pointerType !== "touch") set(null); });
    wrap.addEventListener("focusout", e => { if (!wrap.contains(e.relatedTarget)) set(null); });
}
const RP_PDF_COLORS = { "rp-s1": "s1", "rp-s2": "s2", "rp-s3": "s3", "rp-s4": "s4", "rp-s5": "s5", "rp-gray": "gray", "rp-hatch": "hatch" };
function rpDonut(id, opts) {
    const box = $(id);
    if (!box) return;
    const valueText = opts.valueText || money;
    rpPdf[id] = {
        type: "donut", center: opts.center, centerSub: opts.centerSub, empty: opts.empty,
        parts: opts.parts.map(p => ({ label: p.label, sub: p.sub || "", share: p.value > 0 ? p.share : 0, pct: rpPct(p.share), valueText: valueText(p.value), color: RP_PDF_COLORS[p.cls] || "gray" }))
    };
    setHTML(box, rpDonutHtml(opts));
    rpBindDonut(box, opts.parts, opts.center, opts.centerSub, opts.short);
}
const rpSlot = (parts, cap = 5) => parts.map((p, i) => ({ ...p, cls: p.other ? "rp-hatch" : "rp-s" + Math.min(cap, i + 1) }));

// Relatório de Vendas da InfinitePay no mês (ipReport, do admin.js): nos dias que ele cobre, o
// faturamento, as taxas e o líquido são os da conta; nos outros, as taxas são estimadas.
function rpIpStatus(range, name, Name, isCurrent) {
    const box = $("reportIpStatus");
    if (!box || typeof ipReport === "undefined" || ipImporting) return;
    let text;
    if (!ipReport.loaded) text = "Carregando o relatório da InfinitePay…";
    else if (ipReport.error) text = "Relatório da InfinitePay: " + ipReport.error;
    else {
        const last = isCurrent ? Math.min(new Date().getDate(), Number(range.to.slice(8))) : Number(range.to.slice(8));
        const days = Array.from({ length: last }, (_, i) => `${range.key}-${String(i + 1).padStart(2, "0")}`);
        const isCovered = d => ipReport.coverage.some(c => d >= c.from && d <= c.to);
        const covered = days.filter(isCovered);
        const gap = days.findIndex(d => !isCovered(d));
        if (!covered.length) text = `${Name} ainda não tem o Relatório de Vendas da InfinitePay: as taxas e o líquido são estimados. Envie o PDF que você baixa no app da InfinitePay para os valores baterem com a sua conta.`;
        else if (gap < 0) text = `Valores de ${name} conferidos com o Relatório de Vendas da InfinitePay${isCurrent ? ` até ${ymdBr(days[days.length - 1])}` : ""}: faturamento, taxas e líquido iguais aos da sua conta.${isCurrent ? " Para os dias seguintes, envie um relatório novo (pode ser só dos últimos dias)." : ""}`;
        else if (gap > 0 && covered.length === gap) text = `Conferido com o Relatório de Vendas da InfinitePay até ${ymdBr(days[gap - 1])}. Depois disso, as taxas são estimadas: envie um relatório novo (pode ser só dos últimos dias).`;
        else text = `O Relatório de Vendas da InfinitePay cobre ${fmtInt(covered.length)} de ${fmtInt(days.length)} dias de ${name}; nos outros, as taxas são estimadas. Envie o relatório com os dias que faltam.`;
    }
    box.textContent = (ipImportMessage ? ipImportMessage + " " : "") + text;
    box.classList.toggle("is-error", !!ipReport.error || ipImportFailed);
}

/* ---------- Tela ---------- */
function renderReport() {
    if (!reportVisible() || !window.ProfitCalc || !window.ReportCalc) return;
    rpLoadPdfLib().catch(() => {});
    const now = new Date();
    const current = { y: now.getFullYear(), m: now.getMonth() };
    if (!reportMonth) reportMonth = current;
    const mo = reportMonth, isCurrent = mo.y === current.y && mo.m === current.m;
    const name = rpMonthName(mo), Name = name.charAt(0).toUpperCase() + name.slice(1);
    $("reportTitle").textContent = `Relatório de ${name} de ${mo.y}`;
    $("reportMonthLabel").textContent = `${Name} de ${mo.y}`;
    $("reportNext").disabled = isCurrent;
    const status = $("reportStatus");
    rpIpStatus(ProfitCalc.monthRange(mo.y, mo.m), name, Name, isCurrent);
    if (!costsData.loaded) { setHTML(status, '<p class="field-help">Carregando os custos…</p>'); return; }

    const range = ProfitCalc.monthRange(mo.y, mo.m);
    const prevMo = ReportCalc.shiftMonth(mo, -1), prevRange = ProfitCalc.monthRange(prevMo.y, prevMo.m);
    // Mês em andamento: compara com o mês anterior até o mesmo dia.
    const prevTo = isCurrent ? `${prevRange.key}-${String(Math.min(now.getDate(), Number(prevRange.to.slice(8)))).padStart(2, "0")}` : prevRange.to;
    const sales = (typeof dashSales === "function" ? dashSales("all") : []).map(s => ({ ...s, day: ProfitCalc.dayKey(s.time) }));
    const inMonth = sales.filter(s => s.day >= range.from && s.day <= range.to);
    const psales = profitSales();
    const restocks = restocksForCost();
    const resolver = ProfitCalc.costResolver({ productCosts: costsData.productCosts, restocks });
    const profitOf = (from, to) => ProfitCalc.profitReport({ sales: psales, operatingCosts: costsData.operating, restocks, withdrawals: costsData.withdrawals, resolver, saleCostRates: costsData.saleCost, from, to });
    const r = profitOf(range.from, range.to), p = profitOf(prevRange.from, prevTo);

    rpPdf = {};
    const notes = [], pdfNotes = [];
    if (costsData.error) {
        notes.push(`<p class="profit-note is-alert">Os custos não carregaram (${esc(costsData.error)}): o lucro real e as reposições ficam sem conta até atualizar a página.</p>`);
        pdfNotes.push({ alert: true, text: `Os custos não carregaram (${costsData.error}): o lucro real e as reposições ficam sem conta.` });
    }
    if (r.missing.length) {
        const n = r.missing.reduce((t, x) => t + x.qty, 0);
        notes.push(`<p class="profit-note is-alert"><strong>${fmtInt(n)} ${plural(n, "peça vendida está", "peças vendidas estão")} sem preço de custo</strong>: o lucro real fica maior do que é até cadastrar em Produtos.</p>`);
        pdfNotes.push({ alert: true, text: `${fmtInt(n)} ${plural(n, "peça vendida está", "peças vendidas estão")} sem preço de custo: o lucro real fica maior do que é até cadastrar em Produtos.` });
    }
    if (isCurrent) {
        const t = `O mês ainda não acabou: números até hoje (${now.toLocaleDateString("pt-BR")}). A comparação é com ${rpMonthName(prevMo)} até o mesmo dia.`;
        notes.push(`<p class="profit-note">${esc(t)}</p>`);
        pdfNotes.push({ text: t });
    }
    rpPdf.notes = pdfNotes;
    setHTML(status, notes.length ? `<div class="profit-notes report-notes">${notes.join("")}</div>` : "");

    renderReportKpis(r, p, prevMo, mo);

    // Para onde foi o faturamento
    const split = ReportCalc.revenueSplit(r);
    const splitSub = x => x.key === "cogs" && r.pieces ? `${fmtInt(r.pieces)} ${plural(r.pieces, "peça", "peças")}`
        : x.key === "salecost" ? (r.saleCostSet ? `${fmtInt(r.sales)} ${plural(r.sales, "venda", "vendas")}${r.saleCostUnit !== null ? ` × ${money(r.saleCostUnit)}` : ""}` : r.sales ? "não definido" : "")
        : x.key === "opex" && r.opexCount ? `${fmtInt(r.opexCount)} ${plural(r.opexCount, "lançamento", "lançamentos")}` : "";
    const splitParts = split.parts.map(x => ({ ...x, sub: splitSub(x) }));
    rpDonut("rpSplit", {
        parts: splitParts, center: rpShort(r.revenue), centerSub: "faturamento",
        label: `Para onde foi o faturamento de ${name}: ` + splitParts.filter(x => x.value > 0).map(x => `${x.label} ${money(x.value)}`).join(", "),
        empty: `Sem vendas em ${name}.`
    });
    const splitHint = $("rpSplitHint");
    if (splitHint) splitHint.textContent = split.loss
        ? `Os custos passaram do faturamento: prejuízo de ${money(split.loss)} no mês.`
        : "";

    // Faturamento por dia
    const days = ReportCalc.daily(inMonth, range.from, isCurrent ? ProfitCalc.dayKey(now) : range.to);
    const daily = $("rpDaily");
    if (daily) {
        daily._report = days;
        renderReportDaily();
        rpPdf.rpDaily = { type: "columns", items: days.map(d => ({ label: String(new Date(d.day + "T12:00:00").getDate()), value: d.value })), empty: "Sem vendas no mês." };
        const best = days.reduce((b, d) => (d.value > (b ? b.value : 0) ? d : b), null);
        const hint = $("rpDailyHint");
        if (hint) hint.textContent = best ? `Melhor dia: ${new Date(best.day + "T12:00:00").toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "2-digit" })}, ${money(best.value)}.` : "Sem vendas no mês.";
        setHTML($("rpDailyTable"), `<table class="table"><thead><tr><th>Dia</th><th>Vendas</th><th>Faturamento</th></tr></thead><tbody>${days.filter(d => d.count).map(d => `<tr><td>${esc(new Date(d.day + "T12:00:00").toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" }))}</td><td>${fmtInt(d.count)}</td><td>${esc(money(d.value))}</td></tr>`).join("") || "<tr><td colspan='3'>Sem vendas no mês.</td></tr>"}</tbody></table>`);
    }

    // Canais, pagamento e entrega
    const channel = ReportCalc.shares(inMonth.map(s => ({ label: s.channel, value: s.total, count: 1 })), { order: REPORT_ORDER.channel });
    const salesSub = n => `${fmtInt(n)} ${plural(n, "venda", "vendas")}`;
    const withSub = parts => parts.map(x => ({ ...x, sub: x.other && x.members.length ? `${salesSub(x.count)} · ${x.members.join(", ")}` : salesSub(x.count) }));
    const chParts = withSub(rpSlot(channel.parts));
    rpDonut("rpChannels", { parts: chParts, center: rpShort(channel.total), centerSub: salesSub(inMonth.length), label: `Canais de venda em ${name}`, empty: `Sem vendas em ${name}.` });
    const pay = ReportCalc.shares(inMonth.map(s => ({ label: s.payment, value: s.total, count: 1 })), { order: REPORT_ORDER.payment });
    const payParts = withSub(rpSlot(pay.parts));
    rpDonut("rpPayments", { parts: payParts, center: rpShort(pay.total), centerSub: salesSub(inMonth.length), label: `Formas de pagamento em ${name}`, empty: `Sem vendas em ${name}.` });
    // Entrega: pelo número de vendas (o valor da venda não diz nada sobre a entrega).
    const ship = ReportCalc.shares(inMonth.map(s => ({ label: s.shipping, value: 1, count: 1 })), {});
    const shipParts = rpSlot(ship.parts).map(x => ({ ...x, sub: x.other && x.members.length ? x.members.join(", ") : "" }));
    rpDonut("rpShipping", {
        parts: shipParts, center: fmtInt(inMonth.length), centerSub: plural(inMonth.length, "venda", "vendas"),
        label: `Entrega em ${name}`, empty: `Sem vendas em ${name}.`,
        valueHtml: v => esc(salesSub(v)), valueText: v => salesSub(v), short: v => fmtInt(v)
    });

    // Destino do dinheiro do mês (as reposições saem do reinvestimento)
    const fund = fundOf(range);
    // No mês de hoje, com o saldo da loja conferido, a sobra é a real: o que tem na conta já sem as
    // retiradas (as lançadas para o fim do mês também), a mesma de "Fica na loja" nas Retiradas.
    const bal = isCurrent ? balancesNow().store : null;
    const dest = ReportCalc.profitDestination(r, Math.max(0, -fund.left), bal ? bal.amount : null);
    const destParts = dest.parts.map(x => ({ ...x, cls: x.key === "reinvest" ? "rp-s1" : x.key === "saved" ? "rp-gray" : x.key === "personal" ? "rp-s2" : x.key === "short" ? "rp-s3" : "rp-hatch" }));
    rpDonut("rpDestination", {
        parts: destParts, center: rpShort(bal ? dest.total : Math.max(0, r.cash)), centerSub: "dinheiro do mês",
        label: `Destino do dinheiro de ${name}`,
        empty: r.cash > 0 ? "Nada retirado no mês." : r.withdrawn ? `As retiradas (${money(r.withdrawn)}) passaram do dinheiro de ${name}.` : `Sem dinheiro das vendas em ${name} até agora.`
    });
    if (dest.over && (bal || r.cash > 0)) {
        const box = $("rpDestination");
        if (box) box.insertAdjacentHTML("beforeend", `<p class="field-help is-alert">Saiu ${esc(money(dest.over))} a mais que o dinheiro do mês.</p>`);
        if (rpPdf.rpDestination) rpPdf.rpDestination.after = `Saiu ${money(dest.over)} a mais que o dinheiro do mês.`;
    }

    renderReportGoals(range, name, isCurrent);

    // Mais vendidas
    const top = ReportCalc.topProducts(inMonth, 8);
    const maxTop = top.length ? top[0].value : 0;
    setHTML($("rpTop"), top.length
        ? `<ol class="report-rank">${top.map(t => `<li><div class="rr-head"><span class="rr-name">${esc(t.name)}</span><b class="rr-value">${moneyHtml(t.value)}</b></div><span class="rr-bar"><i data-w="${maxTop ? (t.value / maxTop * 100).toFixed(2) : 0}"></i></span><small class="rr-sub">${fmtInt(t.qty)} ${plural(t.qty, "peça", "peças")} · ${esc(rpPct(r.revenue ? t.value / r.revenue : 0))} do faturamento</small></li>`).join("")}</ol>`
        : `<p class="field-help report-empty">Sem peças vendidas em ${esc(name)}.</p>`);
    chartWidths($("rpTop"));
    rpPdf.rpTop = { type: "rank", empty: `Sem peças vendidas em ${name}.`, items: top.map(t => ({ name: t.name, valueText: money(t.value), share: maxTop ? t.value / maxTop : 0, sub: `${fmtInt(t.qty)} ${plural(t.qty, "peça", "peças")} · ${rpPct(r.revenue ? t.value / r.revenue : 0)} do faturamento` })) };

    // Últimos 6 meses
    const months = [];
    for (let k = 5; k >= 0; k--) {
        const m = ReportCalc.shiftMonth(mo, -k), rg = ProfitCalc.monthRange(m.y, m.m);
        const rep = profitOf(rg.from, rg.to);
        months.push({ mo: m, revenue: rep.revenue, profit: rep.profit, sales: rep.sales });
    }
    const monthsBox = $("rpMonths");
    if (monthsBox) {
        monthsBox._report = months;
        renderReportMonths();
        rpPdf.rpMonths = { type: "columns", allLabels: true, items: months.map((x, i) => ({ label: rpMonthName(x.mo).slice(0, 3), value: x.revenue, muted: i !== months.length - 1 })) };
        const hint = $("rpMonthsHint");
        const prev = months[4];
        const ch = ReportCalc.change(months[5].revenue, prev.revenue);
        if (hint) hint.textContent = ch === null || isCurrent ? "" : `${ch >= 0 ? "+" : "−"}${rpPct(Math.abs(ch))} sobre ${rpMonthName(prev.mo)}.`;
        setHTML($("rpMonthsTable"), `<table class="table"><thead><tr><th>Mês</th><th>Vendas</th><th>Faturamento</th><th>Lucro real</th></tr></thead><tbody>${months.map(x => `<tr><td>${esc(rpMonthName(x.mo))} ${x.mo.y}</td><td>${fmtInt(x.sales)}</td><td>${esc(money(x.revenue))}</td><td>${esc(money(x.profit))}</td></tr>`).join("")}</tbody></table>`);
    }

    // Resumo do mês: veredito e panorama (contas em report-calc.js › monthSummary).
    const inRange = d => d >= range.from && d <= range.to;
    const daysInMonth = Number(range.to.slice(8));
    // Dias corridos até agora, com as horas de hoje: a mesma previsão da Meta do mês na Visão geral.
    const elapsedDays = Math.min(daysInMonth, Math.max(0, (now.getTime() - new Date(mo.y, mo.m, 1).getTime()) / 864e5));
    const bestDay = days.reduce((b, d) => (d.value > (b ? b.value : 0) ? d : b), null);
    const showLeft = !!bal || r.cash > 0;
    const leftPart = dest.parts.find(x => x.key === "left");
    renderReportSummary({
        monthName: name, prevName: rpMonthName(prevMo), isCurrent, day: now.getDate(), daysInMonth,
        forecast: isCurrent && elapsedDays >= 3 ? r.revenue / Math.max(1, elapsedDays) * daysInMonth : null,
        r, p, months,
        goal: typeof monthlyGoals === "object" && monthlyGoals ? Number(monthlyGoals[ReportCalc.monthKey(mo)] || 0) : 0,
        bestDay: bestDay ? { label: new Date(bestDay.day + "T12:00:00").toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "2-digit" }), value: bestDay.value, count: bestDay.count } : null,
        daysWithSales: days.filter(d => d.count).length, daysCount: days.length,
        channels: channel.parts, payments: pay.parts, top,
        opexItems: costsData.operating.filter(o => inRange(o.spent_on)).map(o => ({ label: o.description || ProfitCalc.OPERATING_CATEGORIES[o.category] || "Outros", value: Number(o.amount) || 0, paidFrom: o.paid_from })),
        restock: { total: r.restockBought, count: costsData.restocks.filter(x => x.status === "bought" && inRange(x.purchased_on)).length },
        left: showLeft && leftPart ? leftPart.value : null,
        over: showLeft ? dest.over : 0
    });

    renderReportLists(range, name);
}

// Resumo do mês: se foi bom ou ruim (com os sinais que levaram a isso), onde o dinheiro mais foi
// gasto (barras do maior para o menor, com o mês anterior) e o panorama em blocos.
function renderReportSummary(x) {
    const box = $("rpSummary");
    if (!box) return;
    const s = ReportCalc.monthSummary(x);
    const title = $("rpSummaryTitle"), hint = $("rpSummaryHint");
    if (title) title.textContent = `Resumo de ${x.monthName}`;
    if (hint) hint.textContent = s.verdict === "empty" ? "" : `O veredito olha o faturamento e o lucro real contra ${x.prevName}${x.isCurrent ? " até o mesmo dia" : ""}, a margem e a meta do mês.`;
    const glyph = { good: "▲", bad: "▼", neutral: "" }; // o neutro é uma bolinha desenhada no CSS
    const cls = s.verdict === "good" ? "is-good" : s.verdict === "bad" ? "is-bad" : "is-ok";
    const costRows = list => {
        const max = list.length ? list[0].value : 0;
        return list.map(c => {
            const ch = ReportCalc.change(c.value, c.prev);
            const parts = [];
            if (x.r.revenue > 0) parts.push(`${rpPct(c.share)} do faturamento`);
            if (ch !== null) parts.push(`${ch >= 0 ? "+" : "−"}${rpPct(Math.abs(ch))} vs ${x.prevName} (${money(c.prev)})`);
            else if (c.prev === 0) parts.push(`nada em ${x.prevName}`);
            return { name: c.label, value: c.value, valueText: money(c.value), share: max ? c.value / max : 0, sub: parts.join(" · ") };
        });
    };
    const blocks = s.blocks.map(b => ({ ...b, rows: b.costs ? costRows(b.costs) : [] }));
    setHTML(box, `<div class="rs-head">
        <span class="rs-verdict ${cls}">${esc(s.title)}</span>
        <p class="rs-lead">${esc(s.lead)}</p>
        ${s.signals.length ? `<ul class="rs-signals" aria-label="O que pesou no veredito">${s.signals.map(g => `<li class="is-${g.tone}"><span aria-hidden="true">${glyph[g.tone]}</span>${esc(g.text)}</li>`).join("")}</ul>` : ""}
    </div>
    ${blocks.length ? `<div class="rs-blocks">${blocks.map(b => `<div class="rs-block${b.key === "attention" ? " is-attention" : ""}${b.key === "money" ? " is-money" : ""}"><h3>${esc(b.title)}</h3>${b.rows.length ? `<ol class="report-rank">${b.rows.map(c => `<li><div class="rr-head"><span class="rr-name">${esc(c.name)}</span><b class="rr-value">${moneyHtml(c.value)}</b></div><span class="rr-bar"><i data-w="${(c.share * 100).toFixed(2)}"></i></span>${c.sub ? `<small class="rr-sub">${esc(c.sub)}</small>` : ""}</li>`).join("")}</ol>` : ""}${b.items.length ? `<ul class="rs-items">${b.items.map(t => `<li>${esc(t)}</li>`).join("")}</ul>` : ""}</div>`).join("")}</div>` : ""}`);
    chartWidths(box);
    rpPdf.rpSummary = {
        type: "summary", verdict: s.verdict, verdictText: s.title, lead: s.lead, signals: s.signals,
        blocks: blocks.map(b => ({ title: b.title, attention: b.key === "attention", items: b.items, costs: b.rows.map(c => ({ name: c.name, valueText: c.valueText, share: c.share, sub: c.sub })) }))
    };
}

// Objetivos como estavam no fim do mês: só o que foi guardado até lá e o que ainda estava em aberto.
function renderReportGoals(range, name, isCurrent) {
    const box = $("rpGoals");
    if (!box) return;
    const end = isCurrent ? ProfitCalc.dayKey(new Date()) : range.to;
    const goals = (costsData.goals || []).filter(g => String(g.created_at || "").slice(0, 10) <= end).map(g => (g.done_on && g.done_on > end ? { ...g, done_on: null } : g));
    const wds = (costsData.withdrawals || []).filter(w => w.taken_on <= end);
    const sum = ProfitCalc.goalsSummary(goals, wds, end);
    const inMonth = new Map();
    wds.forEach(w => { if (w.kind === "guardado" && w.goal_id && w.taken_on >= range.from) inMonth.set(String(w.goal_id), (inMonth.get(String(w.goal_id)) || 0) + Number(w.amount || 0)); });
    const hint = $("rpGoalsHint");
    if (hint) hint.textContent = `Guardado ${isCurrent ? "até hoje" : `até o fim de ${name}`}: ${money(sum.saved)}.`;
    rpPdf.rpGoals = {
        type: "rank", empty: `Nenhum objetivo em aberto ${isCurrent ? "agora" : `em ${name}`}.`,
        items: sum.open.map(g => ({ name: g.name, valueText: money(g.saved), share: g.share, sub: `${Math.floor(g.share * 100)}% de ${money(g.target)}${g.reached ? " · alcançado" : ` · faltam ${money(g.left)}`} · guardado em ${name}: ${money(inMonth.get(String(g.id)) || 0)}` }))
    };
    if (!sum.open.length) { setHTML(box, `<p class="field-help report-empty">Nenhum objetivo em aberto ${isCurrent ? "agora" : `em ${esc(name)}`}. Crie em Objetivos, no Financeiro.</p>`); return; }
    setHTML(box, `<ol class="report-rank report-goals">${sum.open.map(g => {
        const month = inMonth.get(String(g.id)) || 0;
        return `<li><div class="rr-head"><span class="rr-name">${esc(g.name)}</span><b class="rr-value">${moneyHtml(g.saved)}</b></div><span class="rr-bar"><i data-w="${(g.share * 100).toFixed(2)}"></i></span><small class="rr-sub">${esc(`${Math.floor(g.share * 100)}% de ${money(g.target)}${g.reached ? " · alcançado" : ` · faltam ${money(g.left)}`} · guardado em ${name}: ${money(month)}`)}</small></li>`;
    }).join("")}</ol>`);
    chartWidths(box);
}

function renderReportKpis(r, p, prevMo, mo) {
    const box = $("reportKpis");
    if (!box) return;
    const prevName = rpMonthName(prevMo);
    const delta = (cur, prev, money_) => {
        const ch = ReportCalc.change(cur, prev);
        if (ch === null) return `<span class="rk-delta">sem base em ${esc(prevName)}</span>`;
        const up = ch >= 0;
        return `<span class="rk-delta ${up ? "is-up" : "is-down"}"><span aria-hidden="true">${up ? "▲" : "▼"}</span> ${esc(rpPct(Math.abs(ch)))} <span class="rk-delta-of">vs ${esc(prevName)}${money_ ? ` (${esc(money_)})` : ""}</span></span>`;
    };
    const ticket = r.sales ? r.revenue / r.sales : 0, prevTicket = p.sales ? p.revenue / p.sales : 0;
    const goal = typeof monthlyGoals === "object" && monthlyGoals ? Number(monthlyGoals[ReportCalc.monthKey(mo)] || 0) : 0;
    const tile = (label, value, sub, extra = "") => `<div class="report-kpi"><span class="rk-label">${esc(label)}</span><strong class="rk-value">${value}</strong>${sub}${extra}</div>`;
    const tiles = [
        tile("Faturamento", moneyHtml(r.revenue), delta(r.revenue, p.revenue, money(p.revenue))),
        tile("Lucro real", moneyHtml(r.profit), `<span class="rk-delta">${r.margin === null ? "sem vendas" : `margem de ${esc(rpPct(r.margin))}`}</span>`),
        tile("Vendas", esc(fmtInt(r.sales)), delta(r.sales, p.sales)),
        tile("Ticket médio", moneyHtml(ticket), delta(ticket, prevTicket)),
        tile("Peças vendidas", esc(fmtInt(r.pieces)), delta(r.pieces, p.pieces)),
        goal
            ? tile("Meta do mês", esc(rpPct(r.revenue / goal)), `<span class="rk-delta">de ${esc(money(goal))}${r.revenue >= goal ? " · batida" : ` · faltam ${esc(money(goal - r.revenue))}`}</span>`, `<span class="rk-meter" role="img" aria-label="${esc(rpPct(r.revenue / goal))} da meta"><i data-w="${Math.min(100, r.revenue / goal * 100).toFixed(2)}"></i></span>`)
            : tile("Meta do mês", "—", '<span class="rk-delta">sem meta: defina na Visão geral</span>')
    ];
    setHTML(box, tiles.join(""));
    chartWidths(box);
    const deltaText = (cur, prev, money_) => {
        const ch = ReportCalc.change(cur, prev);
        if (ch === null) return { sub: `sem base em ${prevName}`, tone: null };
        return { sub: `${ch >= 0 ? "+" : "-"}${rpPct(Math.abs(ch))} vs ${prevName}${money_ ? ` (${money_})` : ""}`, tone: ch >= 0 ? "up" : "down" };
    };
    rpPdf.kpis = [
        { label: "Faturamento", value: money(r.revenue), ...deltaText(r.revenue, p.revenue, money(p.revenue)) },
        { label: "Lucro real", value: money(r.profit), sub: r.margin === null ? "sem vendas" : `margem de ${rpPct(r.margin)}` },
        { label: "Vendas", value: fmtInt(r.sales), ...deltaText(r.sales, p.sales) },
        { label: "Ticket médio", value: money(ticket), ...deltaText(ticket, prevTicket) },
        { label: "Peças vendidas", value: fmtInt(r.pieces), ...deltaText(r.pieces, p.pieces) },
        goal
            ? { label: "Meta do mês", value: rpPct(r.revenue / goal), sub: `de ${money(goal)}${r.revenue >= goal ? " · batida" : ` · faltam ${money(goal - r.revenue)}`}`, meter: Math.min(1, r.revenue / goal) }
            : { label: "Meta do mês", value: "—", sub: "sem meta definida" }
    ];
}

function renderReportDaily() {
    const box = $("rpDaily"), days = box && box._report;
    if (!days) return;
    const fmtDay = d => new Date(d.day + "T12:00:00");
    drawColumns(box, days.map(d => ({
        value: d.value,
        label: String(fmtDay(d).getDate()),
        tip: [fmtDay(d).toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" }), money(d.value), d.count ? `${fmtInt(d.count)} ${plural(d.count, "venda", "vendas")}` : "sem vendas", ""]
    })));
}
function renderReportMonths() {
    const box = $("rpMonths"), months = box && box._report;
    if (!months) return;
    drawColumns(box, months.map((x, i) => ({
        value: x.revenue,
        label: rpMonthName(x.mo).slice(0, 3),
        muted: i !== months.length - 1,
        tip: [`${rpMonthName(x.mo)} de ${x.mo.y}`, money(x.revenue), `${fmtInt(x.sales)} ${plural(x.sales, "venda", "vendas")}`, `lucro real ${money(x.profit)}`]
    })), { allLabels: true });
}

function renderReportLists(range, name) {
    const box = $("rpLists");
    if (!box) return;
    const inRange = d => d >= range.from && d <= range.to;
    const restocks = costsData.restocks.filter(x => inRange(x.purchased_on)).sort((a, b) => (a.purchased_on < b.purchased_on ? -1 : 1));
    const opex = costsData.operating.filter(x => inRange(x.spent_on)).sort((a, b) => (a.spent_on < b.spent_on ? -1 : 1));
    const wds = costsData.withdrawals.filter(x => inRange(x.taken_on)).sort((a, b) => (a.taken_on < b.taken_on ? -1 : 1));
    const sum = (list, f) => list.reduce((t, x) => t + Number(f(x) || 0), 0);
    const block = (title, total, head, rows, empty) => `<div class="report-list"><div class="rl-head"><h3>${esc(title)}</h3><b>${moneyHtml(total)}</b></div>${rows.length ? `<div class="table-wrap"><table class="table report-table"><thead><tr>${head.map(h => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>` : `<p class="field-help">${esc(empty)}</p>`}</div>`;
    const restockRows = restocks.map(x => {
        const s = ProfitCalc.restockSummary(x), st = typeof restockEntry === "function" ? restockEntry(x).state : x.status;
        const label = st === "planned" ? "Pedido feito" : st === "pending" ? "Recebida · entrada pendente" : st === "error" ? "Recebida · com erro" : "Recebida";
        return `<tr><td>${esc(costDayBr(x.purchased_on))}</td><td>${esc(label)}</td><td>${fmtInt(s.pieces)}</td><td>${esc(money(s.total))}</td></tr>`;
    });
    const restockTotal = sum(restocks, x => ProfitCalc.restockSummary(x).total);
    const restockState = x => { const st = typeof restockEntry === "function" ? restockEntry(x).state : x.status; return st === "planned" ? "Pedido feito" : st === "pending" ? "Recebida · entrada pendente" : st === "error" ? "Recebida · com erro" : "Recebida"; };
    const dateCol = { label: "Data", w: 72 }, valueCol = label => ({ label, w: 100, align: "right" });
    rpPdf.rpLists = {
        type: "lists",
        blocks: [
            { title: "Reposições (reinvestimento)", totalText: money(restockTotal), empty: `Nenhuma reposição em ${name}.`, cols: [dateCol, { label: "Situação" }, { label: "Peças", w: 60, align: "right" }, valueCol("Total")], rows: restocks.map(x => { const s = ProfitCalc.restockSummary(x); return [costDayBr(x.purchased_on), restockState(x), fmtInt(s.pieces), money(s.total)]; }) },
            { title: "Custos fixos", totalText: money(sum(opex, x => x.amount)), empty: `Nenhum custo lançado em ${name}.`, cols: [dateCol, { label: "Observação" }, valueCol("Valor")], rows: opex.map(x => [costDayBr(x.spent_on), x.description || ProfitCalc.OPERATING_CATEGORIES[x.category] || "—", money(x.amount)]) },
            { title: "Retiradas", totalText: money(sum(wds, x => x.amount)), empty: `Nenhuma retirada em ${name}.`, cols: [dateCol, { label: "Destino" }, valueCol("Valor")], rows: wds.map(x => [costDayBr(x.taken_on), withdrawalLabel(x) + (x.description ? " · " + x.description : ""), money(x.amount)]) }
        ]
    };
    setHTML(box, [
        block("Reposições (reinvestimento)", restockTotal, ["Data", "Situação", "Peças", "Total"], restockRows, `Nenhuma reposição em ${name}.`),
        block("Custos fixos", sum(opex, x => x.amount), ["Data", "Observação", "Valor"], opex.map(x => `<tr><td>${esc(costDayBr(x.spent_on))}</td><td>${esc(x.description || ProfitCalc.OPERATING_CATEGORIES[x.category] || "—")}</td><td>${esc(money(x.amount))}</td></tr>`), `Nenhum custo lançado em ${name}.`),
        block("Retiradas", sum(wds, x => x.amount), ["Data", "Destino", "Valor"], wds.map(x => `<tr><td>${esc(costDayBr(x.taken_on))}</td><td>${esc(withdrawalLabel(x) + (x.description ? " · " + x.description : ""))}</td><td>${esc(money(x.amount))}</td></tr>`), `Nenhuma retirada em ${name}.`)
    ].join(""));
}

/* ---------- Salvar em PDF ---------- */
// pdf-lib (vendor/): carregada uma vez, ao abrir a aba Relatório, para o PDF sair logo no toque.
function rpLoadPdfLib() {
    if (window.PDFLib) return Promise.resolve(window.PDFLib);
    if (!reportPdfLib) reportPdfLib = new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = "/vendor/pdf-lib-1.17.1.min.js";
        s.onload = () => (window.PDFLib ? resolve(window.PDFLib) : reject(new Error("o gerador de PDF não carregou")));
        s.onerror = () => { reportPdfLib = null; s.remove(); reject(new Error("o gerador de PDF não carregou; confira a internet")); };
        document.head.append(s);
    });
    return reportPdfLib;
}
function reportPdfModel() {
    const mo = reportMonth, now = new Date();
    const text = id => { const el = $(id); return el ? el.textContent.trim() : ""; };
    const section = (id, titleId, hintId) => (rpPdf[id] ? { ...rpPdf[id], title: text(titleId), hint: hintId ? text(hintId) : "" } : null);
    const ip = text("reportIpStatus");
    return {
        brand: "MONTÊ",
        title: text("reportTitle"),
        generated: `Gerado em ${now.toLocaleDateString("pt-BR")} às ${now.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`,
        fileName: `relatorio-monte-${ReportCalc.monthKey(mo)}.pdf`,
        notes: [...(rpPdf.notes || []), ...(ip ? [{ text: ip }] : [])],
        kpis: rpPdf.kpis || [],
        sections: [
            section("rpSummary", "rpSummaryTitle", "rpSummaryHint"),
            section("rpSplit", "rpSplitTitle", "rpSplitHint"),
            section("rpDaily", "rpDailyTitle", "rpDailyHint"),
            section("rpChannels", "rpChannelsTitle"),
            section("rpPayments", "rpPaymentsTitle"),
            section("rpShipping", "rpShippingTitle"),
            section("rpDestination", "rpDestTitle"),
            section("rpGoals", "rpGoalsTitle", "rpGoalsHint"),
            section("rpTop", "rpTopTitle"),
            section("rpMonths", "rpMonthsTitle", "rpMonthsHint"),
            section("rpLists", "rpListsTitle")
        ].filter(Boolean)
    };
}
function reportPdfSay(msg, isError) {
    const el = $("reportPdfStatus");
    if (!el) return;
    el.textContent = msg || "";
    el.classList.toggle("is-error", !!isError);
}
function reportPdfReset() {
    reportPdfFile = null;
    const btn = $("reportPrint");
    if (btn && !reportPdfBusy) btn.textContent = "Salvar em PDF";
    reportPdfSay("");
}
function rpDownloadPdf(file) {
    const url = URL.createObjectURL(file), a = document.createElement("a");
    a.href = url;
    a.download = file.name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
}
// Celular: menu de compartilhar (no iPhone: Salvar em Arquivos, WhatsApp, Imprimir…).
const rpCanSharePdf = file => !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches && navigator.canShare && navigator.share && navigator.canShare({ files: [file] }));
async function saveReportPdf() {
    const btn = $("reportPrint");
    // O PDF já está pronto (o primeiro toque passou do tempo para abrir o menu): compartilha já.
    if (reportPdfFile) {
        const file = reportPdfFile;
        reportPdfReset();
        try { await navigator.share({ files: [file], title: file.name }); }
        catch (e) { if (e.name !== "AbortError") rpDownloadPdf(file); }
        return;
    }
    if (reportPdfBusy) return;
    if (!rpPdf.kpis || !window.ReportPdf) { reportPdfSay("Espere o relatório carregar para salvar o PDF."); return; }
    reportPdfBusy = true;
    if (btn) { btn.disabled = true; btn.textContent = "Gerando o PDF…"; }
    reportPdfSay("");
    try {
        const lib = await rpLoadPdfLib();
        const model = reportPdfModel();
        const bytes = await ReportPdf.build(lib, model);
        const file = new File([bytes], model.fileName, { type: "application/pdf" });
        if (rpCanSharePdf(file)) {
            try { await navigator.share({ files: [file], title: model.title }); }
            catch (e) {
                if (e.name === "NotAllowedError") {
                    reportPdfFile = file;
                    reportPdfSay("O PDF está pronto: toque em “Compartilhar o PDF” para salvar ou enviar.");
                } else if (e.name !== "AbortError") throw e;
            }
        } else {
            rpDownloadPdf(file);
            reportPdfSay(`PDF salvo: ${model.fileName}`);
        }
    } catch (e) {
        reportPdfSay("Não foi possível gerar o PDF: " + (e && e.message ? e.message : e), true);
    } finally {
        reportPdfBusy = false;
        if (btn) { btn.disabled = false; btn.textContent = reportPdfFile ? "Compartilhar o PDF" : "Salvar em PDF"; }
    }
}

(function () {
    const on = (id, ev, fn) => { const el = $(id); if (el) el.addEventListener(ev, fn); };
    on("reportPrev", "click", () => { reportPdfReset(); const n = new Date(); reportMonth = ReportCalc.shiftMonth(reportMonth || { y: n.getFullYear(), m: n.getMonth() }, -1); renderReport(); });
    on("reportNext", "click", () => {
        const n = new Date(), cur = { y: n.getFullYear(), m: n.getMonth() }, mo = reportMonth || cur;
        if (mo.y === cur.y && mo.m === cur.m) return;
        reportPdfReset();
        reportMonth = ReportCalc.shiftMonth(mo, 1);
        renderReport();
    });
    on("reportPrint", "click", saveReportPdf);
    const daily = $("rpDaily"), months = $("rpMonths");
    if (typeof bindChart === "function") {
        bindChart(daily, { show: i => showColumnTip(daily, i), count: () => (daily._items || []).length, rerender: renderReportDaily });
        bindChart(months, { show: i => showColumnTip(months, i), count: () => (months._items || []).length, rerender: renderReportMonths });
    }
})();
