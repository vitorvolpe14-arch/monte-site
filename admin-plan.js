/* =====================================================
   PROJEÇÃO DO ANO NO PAINEL — aba Financeiro.
   · O dono diz quanto quer faturar nos 6 primeiros meses e em 12 meses, a partir de um mês; o
     painel monta a projeção mês a mês (contas em revenue-plan.js) e guarda no servidor
     (/api/admin/revenue-plan). A projeção fica como foi salva: não muda sozinha quando o mês vira.
   · Acompanhamento: o realizado de cada mês é o faturamento da Visão geral (site + Olist +
     InfinitePay, dashSales("all")). Barras de progresso dos 6 meses e do ano, quanto falta por
     mês, gráfico de colunas (cinza = projeção, lima = realizado) e a tabela mês a mês.
   · "Usar como meta de cada mês": copia a projeção para a Meta do mês da Visão geral, do mês de
     hoje em diante.
   Usa as funções do admin.js ($, api, money, moneyHtml, esc, setHTML, dashSales, parseMoneyInput,
   niceStep, axisMoney, monthlyGoals, renderDashboardGoal, goalSales) e do admin-charts.js
   (bindChart, chartWidths).
===================================================== */
let planData = null, planLoaded = false, planLoading = false, planError = "", planEditing = false, planGoalsBusy = false, planGoalsMessage = "";

const planKeyDate = key => { const p = RevenuePlan.parseKey(key); return new Date(p.y, p.m, 1); };
const planMonthName = key => planKeyDate(key).toLocaleDateString("pt-BR", { month: "long" });
const planMonthShort = key => planMonthName(key).slice(0, 3);
const planMonthLong = key => `${planMonthName(key)} de ${RevenuePlan.parseKey(key).y}`;
const planCap = t => t.charAt(0).toUpperCase() + t.slice(1);
function planRange(from, to) {
    const a = RevenuePlan.parseKey(from), b = RevenuePlan.parseKey(to);
    return a.y === b.y ? `${planMonthShort(from)} a ${planMonthShort(to)} de ${b.y}` : `${planMonthShort(from)} de ${a.y} a ${planMonthShort(to)} de ${b.y}`;
}
const planPct = v => (v * 100).toLocaleString("pt-BR", { maximumFractionDigits: v > 0 && v < 0.1 ? 1 : 0 }) + "%";
function planGrowth(g) {
    if (Math.abs(g) < 0.0005) return "igual todo mês";
    const t = Math.abs(g * 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    return `${g > 0 ? "+" : "−"}${t}% ao mês`;
}
const planNowKey = () => RevenuePlan.keyOf(new Date());
const planTotals = () => RevenuePlan.monthlyTotals(typeof dashSales === "function" ? dashSales("all") : []);
const planInput = v => Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

async function loadPlan() {
    planLoading = true;
    try { const d = await api("/api/admin/revenue-plan"); planData = d.plan || null; planError = ""; }
    catch (e) { planError = e.message; }
    planLoading = false;
    planLoaded = true;
    renderPlan();
}

function planVisible() {
    const s = $("financeSection");
    return !!s && !s.classList.contains("hidden");
}

/* ---------- Tela ---------- */
function renderPlan() {
    const body = $("planBody");
    if (!body || !window.RevenuePlan) return;
    if (!planLoaded && !planLoading && planVisible()) loadPlan();
    const edit = $("planEdit"), form = $("planForm"), hint = $("planHint");
    const chartWrap = $("planChartWrap"), table = $("planTable"), goalsRow = $("planGoalsRow");
    const hideExtras = () => { if (chartWrap) chartWrap.hidden = true; if (table) table.hidden = true; if (goalsRow) goalsRow.hidden = true; };
    if (form) form.hidden = !planEditing;
    if (edit) {
        edit.hidden = planEditing || !planLoaded || !!planError;
        edit.textContent = planData ? "Alterar projeção" : "Fazer projeção";
        edit.classList.toggle("secondary", !!planData);
    }
    if (planEditing) updatePlanPreview();
    if (!planLoaded) { hideExtras(); if (hint) hint.textContent = ""; setHTML(body, '<p class="field-help">Carregando a projeção…</p>'); return; }
    if (planError) { hideExtras(); if (hint) hint.textContent = ""; setHTML(body, `<p class="error">Não foi possível carregar a projeção: ${esc(planError)}</p><button type="button" class="secondary small-button" data-click="retryPlan">Tentar de novo</button>`); return; }
    if (!planData) {
        hideExtras();
        if (hint) hint.textContent = "";
        setHTML(body, planEditing ? "" : '<div class="goal-empty"><p><strong>Sem projeção.</strong> Diga quanto quer faturar em 6 meses e em 1 ano, e veja quanto precisa vender em cada mês.</p></div>');
        return;
    }

    const plan = planData, now = new Date(), t = RevenuePlan.track(plan, planTotals(), now);
    const first = plan.months[0].key, last = plan.months[plan.months.length - 1].key;
    if (hint) hint.textContent = `${planCap(planRange(first, last))}${plan.base ? ` · ponto de partida ${money(plan.base)} por mês` : ""}`;

    const target = (label, range, s) => {
        const fill = Math.min(100, s.percent * 100), mark = s.target ? Math.min(100, s.expected / s.target * 100) : 0;
        const under = !s.started
            ? `<span class="goal-pct">começa em ${esc(planMonthName(s.from))}</span><span class="goal-left">${moneyHtml(s.perMonth)} por mês, em média</span>`
            : s.reached
                ? `<span class="goal-pct">${esc(planPct(s.percent))} da meta</span><span class="goal-badge">Meta batida</span>`
                : `<span class="goal-pct">${esc(planPct(s.percent))} da meta</span><span class="goal-left">faltam ${moneyHtml(s.remaining)}</span>`;
        return `<div class="plan-target"><div class="plan-target-head"><span class="goal-stat-label">${esc(label)}</span><small>${esc(range)}</small></div>
<div class="goal-figure"><strong class="goal-actual">${moneyHtml(s.actual)}</strong><span class="goal-target">meta ${moneyHtml(s.target)}</span></div>
<div class="goal-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(fill)}" aria-label="${esc(`${planPct(s.percent)} da meta de ${label.toLowerCase()}`)}"><i class="goal-bar-fill" data-w="${fill.toFixed(2)}"></i>${s.started && !s.done ? `<b class="goal-bar-mark" data-left="${mark.toFixed(2)}" title="Onde a projeção pedia estar agora"></b>` : ""}</div>
<div class="goal-under">${under}</div></div>`;
    };
    const targets = [];
    if (t.half) targets.push(target("6 primeiros meses", planRange(t.half.from, t.half.to), t.half));
    targets.push(target(t.half ? "Ano" : "Ano (12 meses)", planRange(t.year.from, t.year.to), t.year));

    // Crescimento pedido pela projeção.
    const g = plan.months.length ? growthOf(plan) : [];
    const growth = `<div class="goal-stat"><span class="goal-stat-label">Crescimento</span><strong class="goal-stat-value">${esc(planGrowth(g[0] || 0))}</strong><small>${g.length > 1 ? `nos 6 primeiros meses · depois ${esc(planGrowth(g[1]))}` : "nos 12 meses"}</small></div>`;
    // Mês de hoje (ou o primeiro, antes de começar).
    let month;
    if (t.current) {
        const c = t.current, ahead = c.actual >= c.expected;
        month = `<div class="goal-stat"><span class="goal-stat-label">${esc(planCap(planMonthName(c.key)))}</span><strong class="goal-stat-value">${moneyHtml(c.actual)} <span class="goal-unit">de ${moneyHtml(c.target)}</span></strong><small>${c.forecast !== null ? `previsão ${moneyHtml(c.forecast)} · ` : ""}<span class="goal-tag ${ahead ? "up" : "down"}">${ahead ? "à frente" : "atrás"}</span> ${moneyHtml(Math.abs(c.actual - c.expected))} do ritmo</small></div>`;
    } else if (!t.started) {
        month = `<div class="goal-stat"><span class="goal-stat-label">Primeiro mês</span><strong class="goal-stat-value">${moneyHtml(plan.months[0].target)}</strong><small>${esc(planMonthLong(first))}</small></div>`;
    } else {
        month = `<div class="goal-stat"><span class="goal-stat-label">Projeção encerrada</span><strong class="goal-stat-value ${t.year.reached ? "up" : ""}">${esc(planPct(t.year.percent))}</strong><small>da meta do ano</small></div>`;
    }
    // Quanto falta por mês para o ano.
    const y = t.year;
    const need = y.reached
        ? `<div class="goal-stat"><span class="goal-stat-label">Para bater o ano</span><strong class="goal-stat-value up">Meta batida</strong><small>${moneyHtml(y.actual - y.target)} acima da meta</small></div>`
        : y.done
            ? `<div class="goal-stat"><span class="goal-stat-label">Para bater o ano</span><strong class="goal-stat-value down">Faltou ${moneyHtml(y.remaining)}</strong><small>em ${esc(planRange(y.from, y.to))}</small></div>`
            : `<div class="goal-stat"><span class="goal-stat-label">Para bater o ano</span><strong class="goal-stat-value">${moneyHtml(y.perMonth)} <span class="goal-unit">por mês</span></strong><small>${y.monthsLeft === 1 ? "só neste mês" : `nos ${y.monthsLeft} meses que faltam${t.current ? ", contando este" : ""}`}</small></div>`;

    setHTML(body, `<div class="plan-targets${targets.length === 1 ? " is-single" : ""}">${targets.join("")}</div><div class="goal-stats">${growth}${month}${need}</div>`);
    body.querySelectorAll("[data-w]").forEach(el => { el.style.width = Math.max(0, Math.min(100, Number(el.dataset.w))) + "%"; });
    body.querySelectorAll("[data-left]").forEach(el => { el.style.left = Number(el.dataset.left) + "%"; });

    if (chartWrap) chartWrap.hidden = false;
    const chart = $("planChart");
    if (chart) { chart._plan = t; renderPlanChart(); }
    const chartHint = $("planChartHint");
    if (chartHint) {
        const best = t.rows.reduce((b, r) => (r.state !== "future" && r.actual > (b ? b.actual : 0) ? r : b), null);
        chartHint.textContent = !t.started
            ? `De ${money(plan.months[0].target)} em ${planMonthName(first)} a ${money(plan.months[plan.months.length - 1].target)} em ${planMonthName(last)}.`
            : best ? `Melhor mês até agora: ${planMonthName(best.key)}, ${money(best.actual)}.` : "Ainda sem vendas na projeção.";
    }
    if (table) { table.hidden = false; renderPlanTable(t); }
    renderPlanGoals(t);
}

// Crescimento de cada fase, pelos próprios valores (a projeção salva não guarda as taxas).
function growthOf(plan) {
    const m = plan.months.map(x => x.target);
    const rate = (a, b, n) => (a > 0 && b > 0 ? Math.pow(b / a, 1 / n) - 1 : 0);
    // Do 1º ao 5º mês de cada fase (o último acerta os centavos da soma).
    if (plan.half) return [rate(m[0], m[4], 4), rate(m[6], m[10], 4)];
    return [rate(m[0], m[10], 10)];
}

function renderPlanTable(t) {
    const box = $("planTable");
    if (!box) return;
    const diffCell = r => {
        if (r.state === "future") return '<td data-label="Diferença" class="is-muted">—</td>';
        if (r.state === "current") return `<td data-label="Diferença" class="is-muted">${r.forecast !== null ? `previsão ${esc(money(r.forecast))}` : "em andamento"}</td>`;
        return `<td data-label="Diferença" class="${r.diff >= 0 ? "is-up" : "is-down"}">${r.diff >= 0 ? "+" : "−"} ${esc(money(Math.abs(r.diff)))}</td>`;
    };
    const row = r => `<tr class="plan-row is-${r.state}"><td data-label="Mês">${esc(planCap(planMonthName(r.key)))} <small>${RevenuePlan.parseKey(r.key).y}</small>${r.state === "current" ? ' <span class="plan-now">este mês</span>' : ""}</td><td data-label="Projeção">${esc(money(r.target))}</td><td data-label="Realizado">${r.state === "future" ? "—" : esc(money(r.actual)) + (r.state === "current" ? " <small>até agora</small>" : "")}</td>${diffCell(r)}<td data-label="Acumulado da projeção">${esc(money(r.cumTarget))}</td><td data-label="Acumulado realizado">${r.cumActual === null ? "—" : esc(money(r.cumActual))}</td></tr>`;
    const subtotal = (label, s) => {
        const closed = s.done;
        const diff = closed ? `<td data-label="Diferença" class="${s.actual >= s.target ? "is-up" : "is-down"}">${s.actual >= s.target ? "+" : "−"} ${esc(money(Math.abs(s.actual - s.target)))}</td>` : `<td data-label="Diferença" class="is-muted">${s.started ? `${esc(planPct(s.percent))} da meta` : "—"}</td>`;
        return `<tr class="plan-subtotal"><td data-label="Período">${esc(label)}</td><td data-label="Projeção">${esc(money(s.target))}</td><td data-label="Realizado">${s.started ? esc(money(s.actual)) : "—"}</td>${diff}<td data-label="Acumulado da projeção"></td><td data-label="Acumulado realizado"></td></tr>`;
    };
    let rows = "";
    t.rows.forEach((r, i) => {
        rows += row(r);
        if (i === 5 && t.half) rows += subtotal("6 primeiros meses", t.half);
    });
    rows += subtotal("Ano", t.year);
    setHTML(box, `<table class="table plan-table"><thead><tr><th>MÊS</th><th>PROJEÇÃO</th><th>REALIZADO</th><th>DIFERENÇA</th><th>ACUMULADO DA PROJEÇÃO</th><th>ACUMULADO REALIZADO</th></tr></thead><tbody>${rows}</tbody></table>`);
}

/* ---------- Gráfico: colunas da projeção (cinza) com o realizado (lima) por dentro ---------- */
function renderPlanChart() {
    const box = $("planChart"), t = box && box._plan;
    if (!t) return;
    const rows = t.rows;
    box.setAttribute("aria-label", `Gráfico de colunas da projeção mês a mês: ${rows.map(r => `${planMonthName(r.key)} ${money(r.target)}${r.state === "future" ? "" : `, realizado ${money(r.actual)}`}`).join("; ")}.`);
    const W = Math.round(box.clientWidth);
    if (!W) { box._pending = true; box._geo = null; return; }
    box._pending = false; box._width = W;
    const wide = W >= 520, H = wide ? 250 : 220, padL = wide ? 52 : 40, padR = 10, padT = 26, padB = 28;
    const plotW = W - padL - padR, plotH = H - padT - padB, base = padT + plotH;
    const max = Math.max(0, ...rows.map(r => Math.max(r.target, r.actual))), step = niceStep(max || 1000, 4), top = Math.max(step, Math.ceil((max || 1) / step) * step);
    const y = v => base - (v / top) * plotH, slot = plotW / Math.max(1, rows.length);
    const planW = Math.max(6, Math.min(30, slot * 0.7)), actW = Math.max(3, Math.round(planW * 0.5));
    const bar = (cx, w, v, cls, i) => {
        const x = cx - w / 2, yy = y(v), h = base - yy, rr = Math.min(4, w / 2, h);
        return `<path class="${cls}" data-i="${i}" d="M${x.toFixed(1)} ${base} V${(yy + rr).toFixed(1)} Q${x.toFixed(1)} ${yy.toFixed(1)} ${(x + rr).toFixed(1)} ${yy.toFixed(1)} H${(x + w - rr).toFixed(1)} Q${(x + w).toFixed(1)} ${yy.toFixed(1)} ${(x + w).toFixed(1)} ${(yy + rr).toFixed(1)} V${base} Z"/>`;
    };
    let grid = "";
    for (let v = 0; v <= top + 0.001; v += step) {
        const gy = y(v).toFixed(1);
        grid += `<line x1="${padL}" x2="${W - padR}" y1="${gy}" y2="${gy}" class="dc-grid${v === 0 ? " dc-base" : ""}"/><text x="${padL - 8}" y="${(+gy + 4).toFixed(1)}" text-anchor="end" class="dc-tick">${axisMoney(v)}</text>`;
    }
    const every = slot < 30 ? 2 : 1;
    let plans = "", actuals = "", labels = "";
    rows.forEach((r, i) => {
        const cx = padL + slot * i + slot / 2;
        if (r.target > 0) plans += bar(cx, planW, r.target, "plan-bar", i);
        if (r.state !== "future" && r.actual > 0) actuals += bar(cx, actW, r.actual, "plan-actual" + (r.state === "current" ? " is-current" : ""), i);
        if ((rows.length - 1 - i) % every === 0) labels += `<text x="${cx.toFixed(1)}" y="${H - 8}" text-anchor="middle" class="dc-tick${r.state === "current" ? " plan-tick-now" : ""}">${esc(planMonthShort(r.key))}</text>`;
    });
    // Divisa dos 6 primeiros meses.
    const split = t.half && rows.length > 6 ? `<line class="plan-split" x1="${(padL + slot * 6).toFixed(1)}" x2="${(padL + slot * 6).toFixed(1)}" y1="${padT - 14}" y2="${base}"/><text class="plan-split-label" x="${(padL + slot * 6 - 6).toFixed(1)}" y="${padT - 16}" text-anchor="end">6 meses</text>` : "";
    setHTML(box, `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true"><g>${grid}</g>${split}<line class="dc-cross" x1="0" x2="0" y1="${padT}" y2="${base}" visibility="hidden"/><g>${plans}</g><g>${actuals}</g><g>${labels}</g></svg><div class="dc-tip pace-tip" hidden><span class="dc-tip-date"></span><span class="pace-row is-cur"><i></i><strong></strong><small></small></span><span class="pace-row is-prev"><i></i><strong></strong><small></small></span><span class="dc-tip-count"></span></div>`);
    box._geo = { padL, slot, padT, base, W };
    if (box._active != null) showPlanTip(box, Math.min(box._active, rows.length - 1));
}
function showPlanTip(box, i) {
    const t = box._plan, g = box._geo;
    if (!t || !g || i < 0 || i >= t.rows.length) return;
    box._active = i;
    const r = t.rows[i], tip = box.querySelector(".dc-tip"), cross = box.querySelector(".dc-cross");
    if (!tip) return;
    box.querySelectorAll(".plan-bar,.plan-actual").forEach(el => el.classList.toggle("is-active", Number(el.dataset.i) === i));
    const cx = g.padL + g.slot * i + g.slot / 2;
    if (cross) { cross.setAttribute("x1", cx); cross.setAttribute("x2", cx); cross.setAttribute("visibility", "visible"); }
    tip.querySelector(".dc-tip-date").textContent = planCap(planMonthLong(r.key));
    const cur = tip.querySelector(".pace-row.is-cur"), pl = tip.querySelector(".pace-row.is-prev");
    cur.hidden = r.state === "future";
    cur.querySelector("strong").textContent = money(r.actual);
    cur.querySelector("small").textContent = r.state === "current" ? "realizado até agora" : "realizado";
    pl.querySelector("strong").textContent = money(r.target);
    pl.querySelector("small").textContent = "projeção";
    const count = tip.querySelector(".dc-tip-count");
    count.textContent = r.state === "past" ? `${r.diff >= 0 ? "acima" : "abaixo"} da projeção: ${money(Math.abs(r.diff))}`
        : r.state === "current" ? (r.forecast !== null ? `previsão do mês: ${money(r.forecast)}` : "mês em andamento")
            : "ainda não chegou";
    tip.hidden = false;
    const w = tip.offsetWidth, left = cx + 14 + w <= g.W ? cx + 14 : Math.max(0, cx - 14 - w);
    tip.style.left = left + "px";
    tip.style.top = Math.max(0, g.padT - 6) + "px";
}

/* ---------- Usar como meta de cada mês (Visão geral → Meta do mês) ---------- */
function planGoalsPending() {
    if (!planData) return [];
    const nowKey = planNowKey(), goals = typeof monthlyGoals === "object" && monthlyGoals ? monthlyGoals : {};
    return planData.months.filter(m => m.key >= nowKey && Math.round(Number(goals[m.key] || 0) * 100) !== Math.round(m.target * 100));
}
function renderPlanGoals(t) {
    const row = $("planGoalsRow"), button = $("planToGoals"), status = $("planGoalsStatus");
    if (!row) return;
    const open = planData ? planData.months.filter(m => m.key >= planNowKey()) : [];
    row.hidden = !planData || t.ended || !open.length;
    if (row.hidden) return;
    const pending = planGoalsPending();
    if (button) { button.hidden = !pending.length; button.disabled = planGoalsBusy; }
    if (status) status.textContent = planGoalsMessage || (pending.length ? `A Meta do mês da Visão geral passa a seguir a projeção, de ${planMonthName(open[0].key)} em diante.` : "A Meta do mês da Visão geral já segue a projeção.");
}
async function usePlanAsGoals() {
    const pending = planGoalsPending();
    if (!pending.length || planGoalsBusy) return;
    const goals = typeof monthlyGoals === "object" && monthlyGoals ? monthlyGoals : {};
    const replacing = pending.filter(m => Number(goals[m.key] || 0) > 0);
    if (replacing.length && !window.confirm(`Trocar a meta já definida de ${replacing.length === 1 ? planMonthName(replacing[0].key) : `${replacing.length} meses`} pela projeção?`)) return;
    planGoalsBusy = true; planGoalsMessage = "Salvando as metas…"; renderPlan();
    try {
        const d = await api("/api/admin/monthly-goals", { method: "PUT", body: JSON.stringify({ goals: Object.fromEntries(pending.map(m => [m.key, m.target])) }) });
        monthlyGoals = d.goals || {};
        planGoalsMessage = `Pronto: ${pending.length === 1 ? "a meta de " + planMonthName(pending[0].key) : pending.length + " metas do mês"} ${pending.length === 1 ? "segue" : "seguem"} a projeção.`;
        if (typeof renderDashboardGoal === "function") renderDashboardGoal(goalSales);
    } catch (e) {
        planGoalsMessage = "Não foi possível salvar as metas: " + e.message;
    } finally {
        planGoalsBusy = false;
        renderPlan();
    }
}

/* ---------- Formulário ---------- */
function fillPlanStart(selected) {
    const sel = $("planStart");
    if (!sel) return;
    const nowKey = planNowKey(), keys = [];
    for (let i = -2; i <= 12; i++) keys.push(RevenuePlan.shiftKey(nowKey, i));
    if (selected && !keys.includes(selected)) keys.push(selected);
    keys.sort();
    sel.replaceChildren(...keys.map(k => { const o = document.createElement("option"); o.value = k; o.textContent = planCap(planMonthLong(k)); o.selected = k === selected; return o; }));
}
function readPlanForm() {
    const start = $("planStart").value;
    const halfText = $("planHalf").value.trim(), yearText = $("planYear").value.trim();
    const half = halfText ? parseMoneyInput(halfText) : null, year = parseMoneyInput(yearText);
    const base = RevenuePlan.baseFrom(planTotals(), start, planNowKey());
    return { start, halfText, yearText, half, year, base };
}
function updatePlanPreview() {
    const box = $("planPreview");
    if (!box || !$("planStart")) return;
    const f = readPlanForm();
    const baseText = f.base.value
        ? `Ponto de partida: ${money(f.base.value)} por mês (média de ${f.base.months.map(planMonthShort).join(", ").replace(/, ([^,]*)$/, " e $1")}).`
        : "Sem vendas nos últimos meses para servir de ponto de partida: os 6 primeiros meses ficam iguais.";
    if (!f.yearText || !(f.year > 0) || (f.halfText && !(f.half > 0))) { box.textContent = baseText; return; }
    const plan = RevenuePlan.buildPlan({ start: f.start, half: f.half, year: f.year, base: f.base.value });
    if (plan.error) { box.textContent = `${baseText} ${plan.error}`; return; }
    const m = plan.months, end = plan.months.length - 1;
    let text = `${baseText} A projeção vai de ${money(m[0].target)} em ${planMonthShort(m[0].key)} a ${money(m[end].target)} em ${planMonthShort(m[end].key)}`;
    text += plan.growth.length > 1 ? `: ${planGrowth(plan.growth[0])} nos 6 primeiros meses e ${planGrowth(plan.growth[1])} depois.` : `: ${planGrowth(plan.growth[0])}.`;
    if (f.base.value && plan.growth[0] < -0.0005) text += ` A meta ${plan.half ? "dos 6 meses" : "do ano"} é menor do que a loja já fatura hoje.`;
    box.textContent = text;
}
function openPlanForm() {
    planEditing = true;
    const now = planNowKey();
    fillPlanStart(planData ? planData.start : RevenuePlan.shiftKey(now, 1));
    $("planHalf").value = planData && planData.half ? planInput(planData.half) : "";
    $("planYear").value = planData ? planInput(planData.year) : "";
    const remove = $("planRemove"), err = $("planError");
    if (remove) remove.hidden = !planData;
    if (err) err.textContent = "";
    renderPlan();
    $("planHalf").focus();
}
function closePlanForm() {
    planEditing = false;
    renderPlan();
    const edit = $("planEdit");
    if (edit && !edit.hidden) edit.focus();
}
async function putPlan(plan) {
    const err = $("planError"), save = $("planSave"), remove = $("planRemove");
    if (err) err.textContent = "";
    [save, remove].forEach(b => { if (b) b.disabled = true; });
    try {
        const d = await api("/api/admin/revenue-plan", { method: "PUT", body: JSON.stringify({ plan }) });
        planData = d.plan || null;
        planGoalsMessage = "";
        closePlanForm();
    } catch (e) {
        if (err) err.textContent = e.message;
    } finally {
        [save, remove].forEach(b => { if (b) b.disabled = false; });
    }
}
function savePlan(e) {
    e.preventDefault();
    const f = readPlanForm(), err = $("planError");
    if (!(f.year > 0)) { err.textContent = "Digite a meta do ano em reais, por exemplo 210.000,00."; return; }
    if (f.halfText && !(f.half > 0)) { err.textContent = "Digite a meta dos 6 primeiros meses em reais, ou deixe em branco."; return; }
    const plan = RevenuePlan.buildPlan({ start: f.start, half: f.half, year: f.year, base: f.base.value });
    if (plan.error) { err.textContent = plan.error; return; }
    putPlan({ start: plan.start, half: plan.half, year: plan.year, base: plan.base, months: plan.months });
}

(function () {
    const on = (id, ev, fn) => { const el = $(id); if (el) el.addEventListener(ev, fn); };
    on("planEdit", "click", openPlanForm);
    on("planCancel", "click", closePlanForm);
    on("planForm", "submit", savePlan);
    on("planForm", "input", updatePlanPreview);
    on("planStart", "change", updatePlanPreview);
    on("planRemove", "click", () => { if (window.confirm("Apagar a projeção do ano? As metas do mês já salvas continuam.")) putPlan(null); });
    on("planToGoals", "click", usePlanAsGoals);
    const chart = $("planChart");
    if (chart && typeof bindChart === "function") bindChart(chart, { show: i => showPlanTip(chart, i), count: () => (chart._plan ? chart._plan.rows.length : 0), start: () => { const t = chart._plan; const c = t ? t.rows.findIndex(r => r.state === "current") : -1; return c >= 0 ? c : 0; }, rerender: renderPlanChart });
    if (window.registerClickActions) window.registerClickActions({ retryPlan: () => { planLoaded = false; planError = ""; renderPlan(); loadPlan(); } });
})();
window.renderPlan = renderPlan;
