"use strict";

/* =====================================================
   PROJEÇÃO DO SEMESTRE (painel → Financeiro → "Projeção do semestre")
   Quanto a loja quer faturar em cada um dos 6 meses do semestre (o painel divide a meta do
   semestre e o dono pode trocar cada mês; contas em revenue-plan.js, na raiz). Fica no kv_store,
   na chave "revenue_plan", como
   { plan: { start: "2027-01", half: 180000, quarters: [80000, 100000], base: 15000,
             months: [{ key: "2027-01", target: 25900 }, …6 meses], updated_at } }
   ou { plan: null } quando o dono apaga a projeção. Valores em reais, com centavos.
   O semestre e os trimestres são calculados aqui, pela soma dos meses.
   ===================================================== */

const { isGoalMonth, goalValue } = require("./monthly-goals.js");

const REVENUE_PLAN_KEY = "revenue_plan";
const PLAN_MONTHS = 6;
const QUARTER = 3;
const cents = v => Math.round(Number(v) * 100);
const reais = c => Math.round(c) / 100;

function shiftMonth(key, n) {
    const [y, m] = String(key).split("-").map(Number);
    const d = new Date(Date.UTC(y, m - 1 + n, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

// Projeção limpa, ou null quando o que veio não é uma projeção válida (inclusive a antiga, de 12 meses).
function cleanPlan(p) {
    if (!p || typeof p !== "object" || !isGoalMonth(p.start)) return null;
    if (!Array.isArray(p.months) || p.months.length !== PLAN_MONTHS) return null;
    const months = [];
    for (let i = 0; i < PLAN_MONTHS; i++) {
        const m = p.months[i];
        const target = goalValue(m && m.target);
        if (!m || m.key !== shiftMonth(p.start, i) || target === null) return null;
        months.push({ key: m.key, target });
    }
    const sum = list => reais(list.reduce((t, m) => t + cents(m.target), 0));
    const base = Number(p.base);
    return {
        start: p.start,
        half: sum(months),
        quarters: [sum(months.slice(0, QUARTER)), sum(months.slice(QUARTER))],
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
    if (!plan) return { error: "Confira os meses: são 6 seguidos, a partir do mês escolhido, cada um com um valor maior que zero." };
    return { value: { plan } };
}

module.exports = { REVENUE_PLAN_KEY, PLAN_MONTHS, normalizeRevenuePlan, applyRevenuePlan };
