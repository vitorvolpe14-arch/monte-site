"use strict";

/* =====================================================
   PROJEÇÃO DO SEMESTRE (painel → Financeiro → "Projeção do semestre")
   O dono escolhe o semestre (primeiro: janeiro a junho; segundo: julho a dezembro) e diz quanto
   quer faturar em cada um dos 6 meses (o painel divide a meta do semestre e o dono pode trocar
   cada mês; contas em revenue-plan.js, na raiz). Cada semestre tem a sua projeção. Fica no
   kv_store, na chave "revenue_plan", como
   { plans: { "2027-1": { semester: "2027-1", start: "2027-01", half: 180000,
                          quarters: [80000, 100000], base: 15000,
                          months: [{ key: "2027-01", target: 25900 }, …6 meses], updated_at },
              "2027-2": { … } } }
   Valores em reais, com centavos. O semestre e os trimestres são calculados aqui, pela soma dos
   meses.
   ===================================================== */

const { isGoalMonth, goalValue } = require("./monthly-goals.js");

const REVENUE_PLAN_KEY = "revenue_plan";
const PLAN_MONTHS = 6;
const QUARTER = 3;
const MAX_PLANS = 24; // 12 anos de semestres; passando disso, saem os mais antigos
const SEMESTER_RE = /^(\d{4})-([12])$/;
const cents = v => Math.round(Number(v) * 100);
const reais = c => Math.round(c) / 100;

function shiftMonth(key, n) {
    const [y, m] = String(key).split("-").map(Number);
    const d = new Date(Date.UTC(y, m - 1 + n, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
const isSemester = key => {
    const x = SEMESTER_RE.exec(String(key || ""));
    return !!x && Number(x[1]) >= 2000 && Number(x[1]) <= 2100;
};
// "2027-2" → "2027-07".
const semesterStart = key => `${key.slice(0, 4)}-${key.slice(5) === "1" ? "01" : "07"}`;
// "2027-08" → "2027-2".
const semesterOf = month => `${month.slice(0, 4)}-${Number(month.slice(5)) <= 6 ? 1 : 2}`;

// Projeção limpa do semestre, ou null quando o que veio não é uma projeção válida dele.
function cleanPlan(p, semester) {
    if (!p || typeof p !== "object" || !isSemester(semester)) return null;
    const start = semesterStart(semester);
    if (p.start !== start || !isGoalMonth(start)) return null;
    if (!Array.isArray(p.months) || p.months.length !== PLAN_MONTHS) return null;
    const months = [];
    for (let i = 0; i < PLAN_MONTHS; i++) {
        const m = p.months[i];
        const target = goalValue(m && m.target);
        if (!m || m.key !== shiftMonth(start, i) || target === null) return null;
        months.push({ key: m.key, target });
    }
    const sum = list => reais(list.reduce((t, m) => t + cents(m.target), 0));
    const base = Number(p.base);
    return {
        semester,
        start,
        half: sum(months),
        quarters: [sum(months.slice(0, QUARTER)), sum(months.slice(QUARTER))],
        base: Number.isFinite(base) && base > 0 ? Math.round(base * 100) / 100 : 0,
        months,
        updated_at: typeof p.updated_at === "string" ? p.updated_at : null
    };
}

// Só os semestres válidos, em ordem, no máximo MAX_PLANS (os mais recentes).
function cleanPlans(source) {
    const plans = {};
    if (!source || typeof source !== "object" || Array.isArray(source)) return plans;
    Object.keys(source).filter(isSemester).sort().slice(-MAX_PLANS).forEach(k => {
        const plan = cleanPlan(source[k], k);
        if (plan) plans[k] = plan;
    });
    return plans;
}

// O que está guardado → { plans }. A versão anterior guardava uma projeção só ({ plan }): vale
// se começa em janeiro ou julho, como a projeção daquele semestre.
function normalizeRevenuePlan(stored) {
    if (!stored || typeof stored !== "object") return { plans: {} };
    if (stored.plans) return { plans: cleanPlans(stored.plans) };
    const old = stored.plan;
    if (old && typeof old === "object" && isGoalMonth(old.start)) {
        const semester = semesterOf(old.start);
        const plan = cleanPlan(old, semester);
        if (plan) return { plans: { [semester]: plan } };
    }
    return { plans: {} };
}

// Pedido do painel { semester: "2027-1", plan } → o que guardar, ou { error }.
// { semester, plan: null } apaga a projeção daquele semestre; os outros ficam.
function applyRevenuePlan(stored, body, now = new Date()) {
    if (!body || typeof body !== "object" || !("plan" in body)) return { error: "Projeção inválida." };
    if (!isSemester(body.semester)) return { error: "Escolha o semestre da projeção." };
    const plans = { ...normalizeRevenuePlan(stored).plans };
    if (body.plan === null) {
        delete plans[body.semester];
        return { value: { plans } };
    }
    const plan = cleanPlan({ ...body.plan, updated_at: now.toISOString() }, body.semester);
    if (!plan) return { error: "Confira os meses: são os 6 meses do semestre escolhido, cada um com um valor maior que zero." };
    plans[body.semester] = plan;
    return { value: { plans: cleanPlans(plans) } };
}

module.exports = { REVENUE_PLAN_KEY, PLAN_MONTHS, normalizeRevenuePlan, applyRevenuePlan };
