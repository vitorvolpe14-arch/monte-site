"use strict";

/* =====================================================
   PROJEÇÃO DO ANO (painel → Financeiro → "Projeção do ano")
   Quanto a loja quer faturar nos 6 primeiros meses e em 12 meses, e a projeção mês a mês que o
   painel calculou (revenue-plan.js, na raiz). Fica no kv_store, na chave "revenue_plan", como
   { plan: { start: "2027-01", half: 120000, year: 300000, base: 15000,
             months: [{ key: "2027-01", target: 16200 }, …12 meses], updated_at } }
   ou { plan: null } quando o dono apaga a projeção. Valores em reais, com centavos.
   ===================================================== */

const { isGoalMonth, goalValue } = require("./monthly-goals.js");

const REVENUE_PLAN_KEY = "revenue_plan";
const PLAN_MONTHS = 12;
const cents = v => Math.round(Number(v) * 100);

function shiftMonth(key, n) {
    const [y, m] = String(key).split("-").map(Number);
    const d = new Date(Date.UTC(y, m - 1 + n, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

// Projeção limpa, ou null quando o que veio não é uma projeção válida.
function cleanPlan(p) {
    if (!p || typeof p !== "object" || !isGoalMonth(p.start)) return null;
    const year = goalValue(p.year);
    if (year === null) return null;
    const hasHalf = !(p.half === null || p.half === undefined || p.half === "");
    const half = hasHalf ? goalValue(p.half) : null;
    if (hasHalf && half === null) return null;
    if (half !== null && half >= year) return null;
    if (!Array.isArray(p.months) || p.months.length !== PLAN_MONTHS) return null;
    const months = [];
    for (let i = 0; i < PLAN_MONTHS; i++) {
        const m = p.months[i];
        const target = goalValue(m && m.target);
        if (!m || m.key !== shiftMonth(p.start, i) || target === null) return null;
        months.push({ key: m.key, target });
    }
    // Os meses somam as metas (tolerância de 1 centavo por mês, por causa dos arredondamentos).
    const sum = list => list.reduce((t, m) => t + cents(m.target), 0);
    if (Math.abs(sum(months) - cents(year)) > PLAN_MONTHS) return null;
    if (half !== null && Math.abs(sum(months.slice(0, 6)) - cents(half)) > 6) return null;
    const base = Number(p.base);
    return {
        start: p.start,
        half,
        year,
        base: Number.isFinite(base) && base > 0 ? Math.round(base * 100) / 100 : 0,
        months,
        updated_at: typeof p.updated_at === "string" ? p.updated_at : null
    };
}

function normalizeRevenuePlan(stored) {
    return { plan: cleanPlan(stored && typeof stored === "object" ? stored.plan : null) };
}

// Pedido do painel { plan } → o que guardar, ou { error }. { plan: null } apaga a projeção.
function applyRevenuePlan(body, now = new Date()) {
    if (!body || typeof body !== "object" || !("plan" in body)) return { error: "Projeção inválida." };
    if (body.plan === null) return { value: { plan: null } };
    const plan = cleanPlan({ ...body.plan, updated_at: now.toISOString() });
    if (!plan) return { error: "Confira as metas: o ano precisa ser maior que os 6 primeiros meses, e os meses precisam somar as metas." };
    return { value: { plan } };
}

module.exports = { REVENUE_PLAN_KEY, PLAN_MONTHS, normalizeRevenuePlan, applyRevenuePlan };
