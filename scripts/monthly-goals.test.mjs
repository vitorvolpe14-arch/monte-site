// Testes da meta do mês guardada pelo servidor (backend/monthly-goals.js).
// Rodar: node --test scripts/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const G = require("../backend/monthly-goals.js");

test("mês no formato AAAA-MM", () => {
    assert.equal(G.isGoalMonth("2026-12"), true);
    assert.equal(G.isGoalMonth("2026-1"), false);
    assert.equal(G.isGoalMonth("2026-13"), false);
    assert.equal(G.isGoalMonth("2026-00"), false);
    assert.equal(G.isGoalMonth("1999-05"), false);
    assert.equal(G.isGoalMonth(""), false);
    assert.equal(G.isGoalMonth(null), false);
});

test("valor da meta: reais com duas casas, maior que zero e até o limite", () => {
    assert.equal(G.goalValue(25000), 25000);
    assert.equal(G.goalValue("25000.456"), 25000.46);
    assert.equal(G.goalValue("R$ 1500"), 1500);
    assert.equal(G.goalValue(0), null);
    assert.equal(G.goalValue(-10), null);
    assert.equal(G.goalValue("abc"), null);
    assert.equal(G.goalValue(G.MONTHLY_GOAL_MAX + 1), null);
});

test("guardado com lixo: só meses e valores válidos", () => {
    assert.deepEqual(G.normalizeMonthlyGoals(null), { goals: {} });
    assert.deepEqual(G.normalizeMonthlyGoals({ goals: { "2026-12": 20000, "2026-13": 5, "x": 1, "2026-11": -3 } }), { goals: { "2026-12": 20000 } });
});

test("definir, trocar e tirar a meta de um mês", () => {
    let stored = null;
    let r = G.applyMonthlyGoal(stored, { month: "2026-12", target: 25000 });
    assert.deepEqual(r.value, { goals: { "2026-12": 25000 } });
    stored = r.value;
    r = G.applyMonthlyGoal(stored, { month: "2027-01", target: "18000.5" });
    assert.deepEqual(r.value, { goals: { "2026-12": 25000, "2027-01": 18000.5 } });
    stored = r.value;
    r = G.applyMonthlyGoal(stored, { month: "2026-12", target: 30000 });
    assert.equal(r.value.goals["2026-12"], 30000);
    stored = r.value;
    r = G.applyMonthlyGoal(stored, { month: "2026-12", target: null });
    assert.deepEqual(r.value, { goals: { "2027-01": 18000.5 } });
});

test("pedido inválido não muda nada", () => {
    assert.ok(G.applyMonthlyGoal({}, { month: "dezembro", target: 100 }).error);
    assert.ok(G.applyMonthlyGoal({}, { month: "2026-12", target: 0 }).error);
    assert.ok(G.applyMonthlyGoal({}, { month: "2026-12", target: "muito" }).error);
    assert.ok(G.applyMonthlyGoal({}, null).error);
});
