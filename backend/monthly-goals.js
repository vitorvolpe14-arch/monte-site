"use strict";

/* =====================================================
   META DO MÊS (painel → Visão geral → "Meta do mês")
   Quanto a loja quer faturar em cada mês, somando site e Olist. Fica no kv_store, na chave
   "monthly_goals", como { goals: { "2026-12": 25000 } } (reais, com centavos).
   Sem meta para o mês, o painel mostra o botão "Definir meta".
   ===================================================== */

const MONTHLY_GOALS_KEY = "monthly_goals";
const MONTHLY_GOAL_MAX = 10000000; // R$ 10 milhões: acima disso é engano de digitação
const MONTH_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;

function isGoalMonth(value) {
    const m = MONTH_PATTERN.exec(String(value || ""));
    return !!m && Number(m[1]) >= 2020 && Number(m[1]) <= 2100;
}

// Valor da meta em reais com duas casas, ou null quando não é um valor aceito.
function goalValue(value) {
    const n = typeof value === "string" ? Number(value.replace(/\s/g, "").replace(/^R\$/i, "")) : Number(value);
    if (!Number.isFinite(n) || n <= 0 || n > MONTHLY_GOAL_MAX) return null;
    return Math.round(n * 100) / 100;
}

// O que está guardado, limpo: só meses válidos com valores aceitos.
function normalizeMonthlyGoals(stored) {
    const goals = {};
    const source = stored && typeof stored === "object" && stored.goals && typeof stored.goals === "object" ? stored.goals : {};
    Object.keys(source).sort().forEach(month => {
        const value = goalValue(source[month]);
        if (isGoalMonth(month) && value !== null) goals[month] = value;
    });
    return { goals };
}

// Pedido do painel { month, target } → nova lista de metas, ou { error }.
// target vazio ou null tira a meta do mês.
function applyMonthlyGoal(stored, body) {
    const month = body && body.month;
    if (!isGoalMonth(month)) return { error: "Mês inválido." };
    const raw = body.target;
    const remove = raw === null || raw === undefined || raw === "";
    const value = remove ? null : goalValue(raw);
    if (!remove && value === null) return { error: "Informe a meta em reais, maior que zero." };
    const goals = { ...normalizeMonthlyGoals(stored).goals };
    if (remove) delete goals[month];
    else goals[month] = value;
    return { value: normalizeMonthlyGoals({ goals }) };
}

// Pedido do painel { goals: { "2027-01": 16200, … } } → várias metas de uma vez (Financeiro →
// Projeção do semestre → "Usar como meta de cada mês"). Troca só os meses enviados; os outros ficam.
function applyMonthlyGoals(stored, body) {
    const source = body && body.goals;
    if (!source || typeof source !== "object" || Array.isArray(source)) return { error: "Metas inválidas." };
    const months = Object.keys(source);
    if (!months.length || months.length > 24) return { error: "Envie de 1 a 24 meses." };
    const goals = { ...normalizeMonthlyGoals(stored).goals };
    for (const month of months) {
        const value = goalValue(source[month]);
        if (!isGoalMonth(month) || value === null) return { error: "Mês ou valor inválido: " + String(month).slice(0, 10) + "." };
        goals[month] = value;
    }
    return { value: normalizeMonthlyGoals({ goals }) };
}

module.exports = { MONTHLY_GOALS_KEY, MONTHLY_GOAL_MAX, isGoalMonth, goalValue, normalizeMonthlyGoals, applyMonthlyGoal, applyMonthlyGoals };
