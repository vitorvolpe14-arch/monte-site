/* =====================================================
   PROJEÇÃO DO SEMESTRE NO PAINEL — aba Financeiro.
   · O dono escolhe o semestre (primeiro: janeiro a junho; segundo: julho a dezembro) e o ano, e
     diz quanto quer faturar nele; o painel divide o semestre em dois trimestres e em meses
     (contas em revenue-plan.js) e o dono pode trocar o valor de qualquer mês: os trimestres e o
     semestre são a soma dos meses. Cada semestre tem a sua projeção, guardada no servidor
     (/api/admin/revenue-plan) como foi salva: não muda sozinha quando o mês vira.
   · No formulário, mudar a meta do semestre divide de novo os meses; mudar um mês atualiza a meta
     do semestre (a soma).
   · Acompanhamento: o realizado de cada mês é o faturamento da Visão geral (site + Olist +
     InfinitePay, dashSales("all")). Barras de progresso do semestre e de cada trimestre, quanto
     falta por mês, gráfico de colunas (cinza = projeção, lima = realizado) e a tabela mês a mês,
     escondida até o dono tocar em "Ver tabela mês a mês".
   · "Usar como meta de cada mês": copia a projeção para a Meta do mês da Visão geral, do mês de
     hoje em diante.
   Usa as funções do admin.js ($, api, money, moneyHtml, esc, setHTML, dashSales, parseMoneyInput,
   niceStep, axisMoney, monthlyGoals, renderDashboardGoal, goalSales) e do admin-charts.js
   (bindChart).
===================================================== */
// planAll: as projeções de cada semestre ({ "2027-1": plano }); planSel: o semestre escolhido;
// planData: a projeção dele (ou null).
let planAll = {}, planSel = null;
let planTableOpen = false;
let planData = null, planLoaded = false, planLoading = false, planError = "", planEditing = false, planGoalsBusy = false, planGoalsMessage = "";

const PLAN_QUARTER_NAMES = ["Primeiro trimestre", "Segundo trimestre"];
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
// "2027-1" → "primeiro semestre de 2027".
function planSemName(sel) {
    const p = RevenuePlan.parseSemester(sel);
    return p ? `${p.h === 1 ? "primeiro" : "segundo"} semestre de ${p.y}` : "semestre";
}
const planSync = () => { planData = (planSel && planAll[planSel]) || null; };
// Semestre que abre: o de hoje, se tem projeção; senão o próximo, se tem; senão o de hoje (ou o
// próximo, no último mês do semestre, quando já é hora de planejar o seguinte).
function planDefaultSemester() {
    const nowKey = planNowKey(), cur = RevenuePlan.semesterOf(nowKey), next = RevenuePlan.shiftSemester(cur, 1);
    if (planAll[cur]) return cur;
    if (planAll[next]) return next;
    return nowKey === RevenuePlan.shiftKey(RevenuePlan.semesterStart(cur), RevenuePlan.PLAN_MONTHS - 1) ? next : cur;
}
// Anos que dá para escolher: do ano passado a daqui a 2 anos, mais os que já têm projeção.
function planYearBounds() {
    const y = new Date().getFullYear(), years = Object.keys(planAll).map(k => Number(k.slice(0, 4)));
    return { min: Math.min(y - 1, ...years), max: Math.max(y + 2, ...years) };
}
const planTotals = () => RevenuePlan.monthlyTotals(typeof dashSales === "function" ? dashSales("all") : []);
const planInput = v => Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

async function loadPlan() {
    planLoading = true;
    try {
        const d = await api("/api/admin/revenue-plan");
        planAll = d.plans && typeof d.plans === "object" ? d.plans : {};
        if (!planSel) planSel = planDefaultSemester();
        planSync();
        planError = "";
    }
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
    const chartWrap = $("planChartWrap"), table = $("planTable"), tableRow = $("planTableRow"), goalsRow = $("planGoalsRow");
    const hideExtras = () => { [chartWrap, table, tableRow, goalsRow].forEach(el => { if (el) el.hidden = true; }); };
    if (form) form.hidden = !planEditing;
    renderPlanPicker();
    if (edit) {
        edit.hidden = planEditing || !planLoaded || !!planError;
        edit.textContent = planData ? "Alterar projeção" : "Fazer projeção";
        edit.classList.toggle("secondary", !!planData);
    }
    if (!planLoaded) { hideExtras(); if (hint) hint.textContent = ""; setHTML(body, '<p class="field-help">Carregando a projeção…</p>'); return; }
    if (planError) { hideExtras(); if (hint) hint.textContent = ""; setHTML(body, `<p class="error">Não foi possível carregar a projeção: ${esc(planError)}</p><button type="button" class="secondary small-button" data-click="retryPlan">Tentar de novo</button>`); return; }
    if (!planData) {
        hideExtras();
        const start = RevenuePlan.semesterStart(planSel);
        if (hint) hint.textContent = start ? planCap(planRange(start, RevenuePlan.shiftKey(start, RevenuePlan.PLAN_MONTHS - 1))) : "";
        setHTML(body, planEditing ? "" : `<div class="goal-empty"><p><strong>Sem projeção para o ${esc(planSemName(planSel))}.</strong> Diga quanto quer faturar nele e veja quanto precisa vender em cada trimestre e em cada mês.</p></div>`);
        return;
    }

    const plan = planData, now = new Date(), t = RevenuePlan.track(plan, planTotals(), now);
    const first = plan.months[0].key, last = plan.months[plan.months.length - 1].key;
    if (hint) hint.textContent = `${planCap(planRange(first, last))}${plan.base ? ` · ponto de partida ${money(plan.base)} por mês` : ""}`;

    const target = (label, s, cls) => {
        const fill = Math.min(100, s.percent * 100), mark = s.target ? Math.min(100, s.expected / s.target * 100) : 0;
        const under = !s.started
            ? `<span class="goal-pct">começa em ${esc(planMonthName(s.from))}</span><span class="goal-left">${moneyHtml(s.perMonth)} por mês, em média</span>`
            : s.reached
                ? `<span class="goal-pct">${esc(planPct(s.percent))} da meta</span><span class="goal-badge">Meta batida</span>`
                : s.done
                    ? `<span class="goal-pct">${esc(planPct(s.percent))} da meta</span><span class="goal-left">faltou ${moneyHtml(s.remaining)}</span>`
                    : `<span class="goal-pct">${esc(planPct(s.percent))} da meta</span><span class="goal-left">faltam ${moneyHtml(s.remaining)}</span>`;
        return `<div class="plan-target ${cls}"><div class="plan-target-head"><span class="goal-stat-label">${esc(label)}</span><small>${esc(planRange(s.from, s.to))}</small></div>
<div class="goal-figure"><strong class="goal-actual">${moneyHtml(s.actual)}</strong><span class="goal-target">meta ${moneyHtml(s.target)}</span></div>
<div class="goal-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(fill)}" aria-label="${esc(`${planPct(s.percent)} da meta do ${label.toLowerCase()}`)}"><i class="goal-bar-fill" data-w="${fill.toFixed(2)}"></i>${s.started && !s.done ? `<b class="goal-bar-mark" data-left="${mark.toFixed(2)}" title="Onde a projeção pedia estar agora"></b>` : ""}</div>
<div class="goal-under">${under}</div></div>`;
    };
    const targets = target("Semestre", t.half, "is-half") + `<div class="plan-quarter-targets">${t.quarters.map((q, i) => target(PLAN_QUARTER_NAMES[i], q, "is-quarter")).join("")}</div>`;

    // Crescimento médio pedido pela projeção, do primeiro ao último mês.
    const g = RevenuePlan.averageGrowth(plan.months.map(m => m.target));
    const growth = `<div class="goal-stat"><span class="goal-stat-label">Crescimento</span><strong class="goal-stat-value">${esc(planGrowth(g))}</strong><small>de ${esc(planMonthShort(first))} a ${esc(planMonthShort(last))}, em média</small></div>`;
    // Mês de hoje (ou o primeiro, antes de começar).
    let month;
    if (t.current) {
        const c = t.current, ahead = c.actual >= c.expected;
        month = `<div class="goal-stat"><span class="goal-stat-label">${esc(planCap(planMonthName(c.key)))}</span><strong class="goal-stat-value">${moneyHtml(c.actual)} <span class="goal-unit">de ${moneyHtml(c.target)}</span></strong><small>${c.forecast !== null ? `previsão ${moneyHtml(c.forecast)} · ` : ""}<span class="goal-tag ${ahead ? "up" : "down"}">${ahead ? "à frente" : "atrás"}</span> ${moneyHtml(Math.abs(c.actual - c.expected))} do ritmo</small></div>`;
    } else if (!t.started) {
        month = `<div class="goal-stat"><span class="goal-stat-label">Primeiro mês</span><strong class="goal-stat-value">${moneyHtml(plan.months[0].target)}</strong><small>${esc(planMonthLong(first))}</small></div>`;
    } else {
        month = `<div class="goal-stat"><span class="goal-stat-label">Projeção encerrada</span><strong class="goal-stat-value ${t.half.reached ? "up" : ""}">${esc(planPct(t.half.percent))}</strong><small>da meta do semestre</small></div>`;
    }
    // Quanto falta por mês para o semestre.
    const h = t.half;
    const need = h.reached
        ? `<div class="goal-stat"><span class="goal-stat-label">Para bater o semestre</span><strong class="goal-stat-value up">Meta batida</strong><small>${moneyHtml(h.actual - h.target)} acima da meta</small></div>`
        : h.done
            ? `<div class="goal-stat"><span class="goal-stat-label">Para bater o semestre</span><strong class="goal-stat-value down">Faltou ${moneyHtml(h.remaining)}</strong><small>em ${esc(planRange(h.from, h.to))}</small></div>`
            : `<div class="goal-stat"><span class="goal-stat-label">Para bater o semestre</span><strong class="goal-stat-value">${moneyHtml(h.perMonth)} <span class="goal-unit">por mês</span></strong><small>${h.monthsLeft === 1 ? "só neste mês" : `nos ${h.monthsLeft} meses que faltam${t.current ? ", contando este" : ""}`}</small></div>`;

    setHTML(body, `<div class="plan-targets">${targets}</div><div class="goal-stats">${growth}${month}${need}</div>`);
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
    // Tabela mês a mês: só quando o dono pede (botão "Ver tabela mês a mês").
    if (tableRow) tableRow.hidden = false;
    const toggle = $("planTableToggle");
    if (toggle) {
        toggle.textContent = planTableOpen ? "Esconder tabela" : "Ver tabela mês a mês";
        toggle.setAttribute("aria-expanded", planTableOpen ? "true" : "false");
    }
    if (table) { table.hidden = !planTableOpen; if (planTableOpen) renderPlanTable(t); }
    renderPlanGoals(t);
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
    const subtotal = (label, s, cls = "") => {
        const diff = s.done
            ? `<td data-label="Diferença" class="${s.actual >= s.target ? "is-up" : "is-down"}">${s.actual >= s.target ? "+" : "−"} ${esc(money(Math.abs(s.actual - s.target)))}</td>`
            : `<td data-label="Diferença" class="is-muted">${s.started ? `${esc(planPct(s.percent))} da meta` : "—"}</td>`;
        return `<tr class="plan-subtotal ${cls}"><td data-label="Período">${esc(label)}</td><td data-label="Projeção">${esc(money(s.target))}</td><td data-label="Realizado">${s.started ? esc(money(s.actual)) : "—"}</td>${diff}<td data-label="Acumulado da projeção"></td><td data-label="Acumulado realizado"></td></tr>`;
    };
    let rows = "";
    t.rows.forEach((r, i) => {
        rows += row(r);
        const q = Math.floor(i / RevenuePlan.QUARTER);
        if ((i + 1) % RevenuePlan.QUARTER === 0 && t.quarters[q]) rows += subtotal(PLAN_QUARTER_NAMES[q], t.quarters[q]);
    });
    rows += subtotal("Semestre", t.half, "is-total");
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
    const wide = W >= 520, H = wide ? 250 : 220, padL = wide ? 52 : 40, padR = 10, padT = 30, padB = 28;
    const plotW = W - padL - padR, plotH = H - padT - padB, base = padT + plotH;
    const max = Math.max(0, ...rows.map(r => Math.max(r.target, r.actual))), step = niceStep(max || 1000, 4), top = Math.max(step, Math.ceil((max || 1) / step) * step);
    const y = v => base - (v / top) * plotH, slot = plotW / Math.max(1, rows.length);
    const planW = Math.max(6, Math.min(40, slot * 0.6)), actW = Math.max(3, Math.round(planW * 0.5));
    const bar = (cx, w, v, cls, i) => {
        const x = cx - w / 2, yy = y(v), h = base - yy, rr = Math.min(4, w / 2, h);
        return `<path class="${cls}" data-i="${i}" d="M${x.toFixed(1)} ${base} V${(yy + rr).toFixed(1)} Q${x.toFixed(1)} ${yy.toFixed(1)} ${(x + rr).toFixed(1)} ${yy.toFixed(1)} H${(x + w - rr).toFixed(1)} Q${(x + w).toFixed(1)} ${yy.toFixed(1)} ${(x + w).toFixed(1)} ${(yy + rr).toFixed(1)} V${base} Z"/>`;
    };
    let grid = "";
    for (let v = 0; v <= top + 0.001; v += step) {
        const gy = y(v).toFixed(1);
        grid += `<line x1="${padL}" x2="${W - padR}" y1="${gy}" y2="${gy}" class="dc-grid${v === 0 ? " dc-base" : ""}"/><text x="${padL - 8}" y="${(+gy + 4).toFixed(1)}" text-anchor="end" class="dc-tick">${axisMoney(v)}</text>`;
    }
    let plans = "", actuals = "", labels = "";
    rows.forEach((r, i) => {
        const cx = padL + slot * i + slot / 2;
        if (r.target > 0) plans += bar(cx, planW, r.target, "plan-bar", i);
        if (r.state !== "future" && r.actual > 0) actuals += bar(cx, actW, r.actual, "plan-actual" + (r.state === "current" ? " is-current" : ""), i);
        labels += `<text x="${cx.toFixed(1)}" y="${H - 8}" text-anchor="middle" class="dc-tick${r.state === "current" ? " plan-tick-now" : ""}">${esc(planMonthShort(r.key))}</text>`;
    });
    // Divisa dos trimestres, com o nome de cada um em cima.
    const Q = RevenuePlan.QUARTER, sx = padL + slot * Q;
    const split = rows.length > Q
        ? `<line class="plan-split" x1="${sx.toFixed(1)}" x2="${sx.toFixed(1)}" y1="${padT - 18}" y2="${base}"/>` + PLAN_QUARTER_NAMES.map((name, q) => `<text class="plan-split-label" x="${(padL + slot * Q * (q + 0.5)).toFixed(1)}" y="${padT - 14}" text-anchor="middle">${esc(name)}</text>`).join("")
        : "";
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
    tip.querySelector(".dc-tip-date").textContent = `${planCap(planMonthLong(r.key))} · ${PLAN_QUARTER_NAMES[Math.floor(i / RevenuePlan.QUARTER)]}`;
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

/* ---------- Escolha do semestre: primeiro ou segundo, e o ano ---------- */
function renderPlanPicker() {
    const picker = document.querySelector(".plan-picker");
    if (!picker) return;
    picker.hidden = !planLoaded || !!planError || !planSel;
    if (picker.hidden) return;
    const p = RevenuePlan.parseSemester(planSel), bounds = planYearBounds();
    picker.querySelectorAll("[data-half]").forEach(b => {
        const key = `${p.y}-${b.dataset.half}`, on = key === planSel, has = !!planAll[key];
        b.classList.toggle("active", on);
        b.classList.toggle("has-plan", has);
        b.setAttribute("aria-pressed", on ? "true" : "false");
        b.title = has ? `Com projeção: ${money(planAll[key].half)}` : "Sem projeção";
    });
    const label = $("planYearLabel"), prev = $("planYearPrev"), next = $("planYearNext");
    if (label) label.textContent = String(p.y);
    if (prev) prev.disabled = p.y <= bounds.min;
    if (next) next.disabled = p.y >= bounds.max;
}
function selectPlanSemester(sel) {
    if (!RevenuePlan.parseSemester(sel) || sel === planSel) return;
    planSel = sel;
    planSync();
    planGoalsMessage = "";
    // Com o formulário aberto, ele passa a ser do semestre escolhido.
    if (planEditing) openPlanForm(true);
    else renderPlan();
}
function stepPlanYear(n) {
    const p = RevenuePlan.parseSemester(planSel), bounds = planYearBounds();
    if (!p) return;
    const y = Math.min(bounds.max, Math.max(bounds.min, p.y + n));
    selectPlanSemester(`${y}-${p.h}`);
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

/* ---------- Formulário: meta do semestre e os 6 meses ---------- */
// Os campos dos meses, em dois grupos (um por trimestre), com a soma de cada um.
function buildPlanMonthFields() {
    const box = $("planMonths");
    if (!box || box.querySelector("[data-m]")) return;
    const el = (tag, cls, text) => { const x = document.createElement(tag); if (cls) x.className = cls; if (text) x.textContent = text; return x; };
    const groups = PLAN_QUARTER_NAMES.map((name, q) => {
        const group = el("div", "plan-quarter");
        const head = el("div", "plan-quarter-head");
        const title = el("div", "plan-quarter-title");
        const range = el("small");
        range.dataset.range = String(q);
        title.append(el("span", "", name), range);
        head.append(title);
        const sum = el("b", "plan-quarter-sum");
        sum.dataset.q = String(q);
        head.append(sum);
        const row = el("div", "plan-month-row");
        for (let k = 0; k < RevenuePlan.QUARTER; k++) {
            const i = q * RevenuePlan.QUARTER + k;
            const label = el("label", "plan-month");
            const name_ = el("span", "plan-month-name");
            name_.dataset.name = String(i);
            const input = el("input");
            input.dataset.m = String(i);
            input.inputMode = "decimal";
            input.placeholder = "0,00";
            label.append(name_, input);
            row.append(label);
        }
        group.append(head, row);
        return group;
    });
    const total = el("div", "plan-quarter-total");
    total.append(el("span", "", "Semestre"), el("b", "plan-half-sum"));
    box.replaceChildren(...groups, total);
}
const planMonthInputs = () => [...document.querySelectorAll("#planMonths input[data-m]")].sort((a, b) => Number(a.dataset.m) - Number(b.dataset.m));
function planMonthValues() { return planMonthInputs().map(i => (i.value.trim() ? parseMoneyInput(i.value) : NaN)); }
// Nomes dos meses do semestre escolhido e as somas de cada trimestre e do semestre.
function updatePlanMonthLabels() {
    const start = RevenuePlan.semesterStart(planSel);
    if (!start) return;
    const Q = RevenuePlan.QUARTER;
    document.querySelectorAll("#planMonths [data-name]").forEach(s => {
        const key = RevenuePlan.shiftKey(start, Number(s.dataset.name));
        s.textContent = planCap(planMonthName(key));
        s.title = planCap(planMonthLong(key));
    });
    document.querySelectorAll("#planMonths [data-range]").forEach(s => { const q = Number(s.dataset.range); s.textContent = planRange(RevenuePlan.shiftKey(start, q * Q), RevenuePlan.shiftKey(start, q * Q + Q - 1)); });
    const v = planMonthValues(), ok = x => x > 0;
    const sum = list => list.every(ok) ? money(list.reduce((t, x) => t + Math.round(x * 100), 0) / 100) : "—";
    document.querySelectorAll("#planMonths [data-q]").forEach(b => { const q = Number(b.dataset.q); b.textContent = sum(v.slice(q * Q, (q + 1) * Q)); });
    const half = document.querySelector("#planMonths .plan-half-sum");
    if (half) half.textContent = sum(v);
}
function readPlanForm() {
    const start = RevenuePlan.semesterStart(planSel);
    const halfText = $("planHalf").value.trim();
    const half = halfText ? parseMoneyInput(halfText) : NaN;
    const base = RevenuePlan.baseFrom(planTotals(), start, planNowKey());
    return { start, halfText, half, base };
}
// Meta do semestre mudou (ou o semestre, numa projeção nova): divide de novo os 6 meses.
// Meta que não dá para dividir (muito abaixo do que a loja já fatura): os meses ficam em branco.
let planSplitError = "";
function distributePlan() {
    const f = readPlanForm();
    planSplitError = "";
    if (f.half > 0) {
        const plan = RevenuePlan.buildPlan({ start: f.start, half: f.half, base: f.base.value });
        planSplitError = plan.error || "";
        planMonthInputs().forEach((input, i) => { input.value = plan.error ? "" : planInput(plan.months[i].target); });
    }
    updatePlanPreview();
}
// Um mês mudou: a meta do semestre passa a ser a soma dos meses.
function onPlanMonthInput() {
    const v = planMonthValues();
    planSplitError = "";
    if (v.every(x => x > 0)) $("planHalf").value = planInput(v.reduce((t, x) => t + Math.round(x * 100), 0) / 100);
    updatePlanPreview();
}
function updatePlanPreview() {
    const box = $("planPreview");
    if (!box || !$("planHalf") || !planSel) return;
    updatePlanMonthLabels();
    const f = readPlanForm(), v = planMonthValues();
    const baseText = f.base.value
        ? `Ponto de partida: ${money(f.base.value)} por mês (média de ${f.base.months.map(planMonthShort).join(", ").replace(/, ([^,]*)$/, " e $1")}).`
        : "Sem vendas nos últimos meses para servir de ponto de partida: a divisão automática deixa os meses iguais.";
    if (!v.every(x => x > 0)) { box.textContent = planSplitError ? `${planSplitError} ${baseText}` : baseText; return; }
    let text = `${baseText} Crescimento: ${planGrowth(RevenuePlan.averageGrowth(v))}, em média.`;
    const total = v.reduce((t, x) => t + x, 0);
    if (f.base.value && total < f.base.value * RevenuePlan.PLAN_MONTHS) text += " A meta do semestre é menor do que a loja já fatura hoje.";
    box.textContent = text;
}
// keepHalf: trocou de semestre com o formulário aberto; num semestre sem projeção, a meta digitada
// fica e os meses são divididos de novo.
function openPlanForm(keepHalf) {
    const typed = keepHalf === true && planEditing ? $("planHalf").value : "";
    planEditing = true;
    buildPlanMonthFields();
    const label = $("planHalfLabel");
    if (label) label.textContent = `Meta do ${planSemName(planSel)} (R$)`;
    $("planHalf").value = planData ? planInput(planData.half) : typed;
    planSplitError = "";
    // Projeção salva: os meses como estão (com as trocas feitas à mão). Nova: em branco até a meta.
    planMonthInputs().forEach((input, i) => { input.value = planData && planData.months[i] ? planInput(planData.months[i].target) : ""; });
    const remove = $("planRemove"), err = $("planError");
    if (remove) remove.hidden = !planData;
    if (err) err.textContent = "";
    if (!planData && typed) distributePlan(); else updatePlanPreview();
    renderPlan();
    if (keepHalf !== true) $("planHalf").focus();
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
        const d = await api("/api/admin/revenue-plan", { method: "PUT", body: JSON.stringify({ semester: planSel, plan }) });
        planAll = d.plans && typeof d.plans === "object" ? d.plans : {};
        planSync();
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
    const f = readPlanForm(), err = $("planError"), v = planMonthValues();
    if (!v.some(x => x > 0)) {
        if (!(f.half > 0)) { err.textContent = "Digite a meta do semestre em reais, por exemplo 180.000,00."; $("planHalf").focus(); return; }
        if (planSplitError) { err.textContent = planSplitError; $("planHalf").focus(); return; }
    }
    const plan = RevenuePlan.planFromMonths({ start: f.start, values: v, base: f.base.value });
    if (plan.error) {
        err.textContent = plan.month !== undefined ? `${planCap(planMonthName(RevenuePlan.shiftKey(f.start, plan.month)))}: ${plan.error.toLowerCase()}` : plan.error;
        const bad = planMonthInputs()[plan.month];
        if (bad) bad.focus();
        return;
    }
    putPlan({ start: plan.start, base: plan.base, months: plan.months });
}

(function () {
    const on = (id, ev, fn) => { const el = $(id); if (el) el.addEventListener(ev, fn); };
    on("planEdit", "click", () => openPlanForm());
    on("planCancel", "click", closePlanForm);
    on("planForm", "submit", savePlan);
    on("planHalf", "input", distributePlan);
    document.querySelectorAll(".plan-semesters [data-half]").forEach(b => b.addEventListener("click", () => {
        const p = RevenuePlan.parseSemester(planSel);
        if (p) selectPlanSemester(`${p.y}-${b.dataset.half}`);
    }));
    on("planYearPrev", "click", () => stepPlanYear(-1));
    on("planYearNext", "click", () => stepPlanYear(1));
    on("planMonths", "input", e => { if (e.target && e.target.dataset && e.target.dataset.m !== undefined) onPlanMonthInput(); });
    on("planRemove", "click", () => { if (window.confirm(`Apagar a projeção do ${planSemName(planSel)}? As metas do mês já salvas continuam.`)) putPlan(null); });
    on("planToGoals", "click", usePlanAsGoals);
    on("planTableToggle", "click", () => { planTableOpen = !planTableOpen; renderPlan(); });
    const chart = $("planChart");
    if (chart && typeof bindChart === "function") bindChart(chart, { show: i => showPlanTip(chart, i), count: () => (chart._plan ? chart._plan.rows.length : 0), start: () => { const t = chart._plan; const c = t ? t.rows.findIndex(r => r.state === "current") : -1; return c >= 0 ? c : 0; }, rerender: renderPlanChart });
    if (window.registerClickActions) window.registerClickActions({ retryPlan: () => { planLoaded = false; planError = ""; renderPlan(); loadPlan(); } });
})();
window.renderPlan = renderPlan;
