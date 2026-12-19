// Testes da projeção do ano (revenue-plan.js) e do que o servidor guarda (backend/revenue-plan.js).
// Rodar: node --test scripts/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const P = require("../revenue-plan.js");
const S = require("../backend/revenue-plan.js");
const G = require("../backend/monthly-goals.js");

const sum = list => Math.round(list.reduce((t, m) => t + m.target * 100, 0)) / 100;

test("meses: chave, deslocamento e virada de ano", () => {
    assert.equal(P.shiftKey("2026-12", 1), "2027-01");
    assert.equal(P.shiftKey("2027-01", -1), "2026-12");
    assert.equal(P.shiftKey("2027-01", 11), "2027-12");
    assert.equal(P.shiftKey("x", 1), null);
    assert.equal(P.keyOf(new Date(2026, 11, 19)), "2026-12");
});

test("faturamento de cada mês a partir das vendas", () => {
    const t = new Date(2026, 10, 3).getTime();
    const totals = P.monthlyTotals([{ time: t, total: 100.1 }, { time: t, total: 0.2 }, { time: new Date(2026, 11, 1).getTime(), total: 50 }, { time: NaN, total: 9 }]);
    assert.deepEqual(totals, { "2026-11": 100.3, "2026-12": 50 });
});

test("ponto de partida: média dos 3 últimos meses fechados com venda, antes do começo ou de hoje", () => {
    const totals = { "2026-08": 9000, "2026-09": 10000, "2026-10": 12000, "2026-11": 14000, "2026-12": 3000 };
    // Começa em janeiro, hoje é dezembro (ainda aberto): setembro a novembro.
    assert.deepEqual(P.baseFrom(totals, "2027-01", "2026-12"), { value: 12000, months: ["2026-09", "2026-10", "2026-11"] });
    // Projeção que já começou em outubro: julho a setembro (julho sem venda não conta).
    assert.deepEqual(P.baseFrom(totals, "2026-10", "2026-12"), { value: 9500, months: ["2026-08", "2026-09"] });
    assert.deepEqual(P.baseFrom({}, "2027-01", "2026-12"), { value: 0, months: [] });
});

test("fator de crescimento: os meses somam o total", () => {
    const r = P.growthFactor(1000, 6, 7000);
    let s = 0, v = 1000;
    for (let i = 0; i < 6; i++) { v *= r; s += v; }
    assert.ok(Math.abs(s - 7000) < 0.01);
    assert.ok(Math.abs(P.growthFactor(1000, 6, 6000) - 1) < 1e-9, "6 meses de 1.000 = sem crescimento");
    assert.ok(P.growthFactor(1000, 6, 3000) < 1, "meta abaixo do que já vende: cai");
    assert.equal(P.growthFactor(0, 6, 3000), null);
});

test("projeção em duas fases: 6 meses somam a meta do semestre e 12 somam a do ano", () => {
    const plan = P.buildPlan({ start: "2027-01", half: 90000, year: 210000, base: 12000 });
    assert.equal(plan.months.length, 12);
    assert.equal(plan.months[0].key, "2027-01");
    assert.equal(plan.months[11].key, "2027-12");
    assert.equal(sum(plan.months.slice(0, 6)), 90000);
    assert.equal(sum(plan.months), 210000);
    assert.equal(plan.growth.length, 2);
    // Cresce todo mês, a partir do ponto de partida.
    plan.months.forEach((m, i) => assert.ok(m.target > (i ? plan.months[i - 1].target : 12000), `${m.key} cresce`));
    // Reais inteiros (o último de cada fase acerta a soma).
    plan.months.forEach((m, i) => { if (i !== 5 && i !== 11) assert.equal(m.target, Math.round(m.target)); });
    assert.equal(plan.half, 90000);
    assert.equal(plan.year, 210000);
    assert.equal(plan.base, 12000);
});

test("sem a meta dos 6 meses: uma taxa só para os 12 meses", () => {
    const plan = P.buildPlan({ start: "2027-03", year: 200000, base: 10000 });
    assert.equal(plan.half, null);
    assert.equal(plan.growth.length, 1);
    assert.equal(sum(plan.months), 200000);
    const r = plan.growth[0] + 1;
    assert.ok(Math.abs(plan.months[3].target / plan.months[2].target - r) < 0.01);
});

test("sem vendas para servir de base: a primeira fase fica igual todo mês", () => {
    const plan = P.buildPlan({ start: "2027-01", half: 60000, year: 180000, base: 0 });
    plan.months.slice(0, 6).forEach(m => assert.equal(m.target, 10000));
    assert.ok(Math.abs(plan.growth[0]) < 1e-9);
    assert.equal(sum(plan.months), 180000);
    assert.ok(plan.months[6].target > 10000);
});

test("metas impossíveis voltam com o motivo", () => {
    assert.match(P.buildPlan({ start: "2027-01", half: 100000, year: 90000, base: 1000 }).error, /maior que a dos 6/);
    assert.match(P.buildPlan({ start: "2027-01", half: 50000, base: 1000 }).error, /ano/);
    assert.match(P.buildPlan({ start: "2027-13", year: 5000 }).error, /mês/);
    assert.match(P.buildPlan({ start: "2027-01", half: 100, year: 200, base: 10000 }).error, /muito abaixo/);
});

test("acompanhamento: realizado, diferença, mês em andamento e quanto falta por mês", () => {
    const plan = P.buildPlan({ start: "2027-01", half: 60000, year: 180000, base: 0 }); // 10.000 por mês no 1º semestre
    const now = new Date(2027, 2, 16, 12); // 16/03, meio do dia: 15,5 dias de 31
    const totals = { "2027-01": 12000, "2027-02": 8000, "2027-03": 5000, "2027-04": 99999 };
    const t = P.track(plan, totals, now);
    assert.equal(t.started, true);
    assert.equal(t.ended, false);
    assert.deepEqual(t.rows.slice(0, 4).map(r => r.state), ["past", "past", "current", "future"]);
    assert.equal(t.rows[0].diff, 2000);
    assert.equal(t.rows[1].diff, -2000);
    assert.equal(t.rows[3].actual, 0, "mês que ainda não chegou não tem realizado");
    assert.equal(t.rows[3].cumActual, null);
    assert.equal(t.rows[2].cumActual, 25000);
    assert.equal(t.rows[2].cumTarget, 30000);
    assert.equal(t.current.key, "2027-03");
    assert.equal(t.current.expected, 5000); // 10.000 × 15,5/31
    assert.equal(t.current.forecast, 10000); // 5.000 em 15,5 dias → 10.000 em 31
    assert.equal(t.half.actual, 25000);
    assert.equal(t.half.expected, 25000);
    assert.equal(t.half.diff, 0);
    assert.equal(t.half.remaining, 35000);
    assert.equal(t.half.monthsLeft, 4); // março a junho
    assert.equal(t.half.perMonth, 8750);
    assert.equal(t.year.target, 180000);
    assert.equal(t.year.monthsLeft, 10);
    assert.equal(t.year.reached, false);
});

test("acompanhamento antes de começar e depois de acabar", () => {
    const plan = P.buildPlan({ start: "2027-01", half: 60000, year: 180000, base: 0 });
    const before = P.track(plan, { "2026-12": 9000 }, new Date(2026, 11, 19));
    assert.equal(before.started, false);
    assert.equal(before.current, null);
    assert.equal(before.year.actual, 0);
    assert.equal(before.year.perMonth, 15000);
    const totals = Object.fromEntries(plan.months.map(m => [m.key, m.target + 1]));
    const after = P.track(plan, totals, new Date(2028, 1, 1));
    assert.equal(after.ended, true);
    assert.equal(after.year.done, true);
    assert.equal(after.year.reached, true);
    assert.equal(after.year.perMonth, 0);
});

test("servidor: guarda a projeção que soma as metas e recusa o resto", () => {
    const plan = P.buildPlan({ start: "2027-01", half: 90000, year: 210000, base: 12000 });
    const now = new Date("2026-12-19T15:00:00Z");
    const ok = S.applyRevenuePlan({ plan }, now);
    assert.equal(ok.error, undefined);
    assert.equal(ok.value.plan.start, "2027-01");
    assert.equal(ok.value.plan.months.length, 12);
    assert.equal(ok.value.plan.updated_at, "2026-12-19T15:00:00.000Z");
    assert.deepEqual(S.normalizeRevenuePlan(ok.value), ok.value);
    // Sem a meta dos 6 meses também vale.
    assert.equal(S.applyRevenuePlan({ plan: P.buildPlan({ start: "2027-01", year: 120000, base: 5000 }) }).error, undefined);
    // Apagar.
    assert.deepEqual(S.applyRevenuePlan({ plan: null }), { value: { plan: null } });
    // Meses que não somam o ano, mês fora de ordem, meses a menos, semestre maior que o ano.
    const bad = (patch, months) => S.applyRevenuePlan({ plan: { ...plan, ...patch, months: months || plan.months } }).error;
    assert.ok(bad({ year: 250000 }));
    assert.ok(bad({}, plan.months.map((m, i) => (i === 3 ? { ...m, key: "2027-09" } : m))));
    assert.ok(bad({}, plan.months.slice(0, 11)));
    assert.ok(bad({ half: 300000 }));
    assert.ok(bad({ start: "2027-02" }));
    assert.ok(S.applyRevenuePlan({}).error);
    assert.deepEqual(S.normalizeRevenuePlan({ plan: { start: "lixo" } }), { plan: null });
    assert.deepEqual(S.normalizeRevenuePlan(null), { plan: null });
});

test("metas do mês: várias de uma vez trocam só os meses enviados", () => {
    const stored = { goals: { "2026-12": 20000, "2027-01": 1000 } };
    const r = G.applyMonthlyGoals(stored, { goals: { "2027-01": 16200, "2027-02": 17000.5 } });
    assert.deepEqual(r.value, { goals: { "2026-12": 20000, "2027-01": 16200, "2027-02": 17000.5 } });
    assert.ok(G.applyMonthlyGoals(stored, { goals: { "2027-13": 100 } }).error);
    assert.ok(G.applyMonthlyGoals(stored, { goals: { "2027-01": 0 } }).error);
    assert.ok(G.applyMonthlyGoals(stored, { goals: {} }).error);
    assert.ok(G.applyMonthlyGoals(stored, { goals: [1] }).error);
});

test("aba Financeiro: projeção, lucro real, custos, retiradas e objetivos ficam nela, fora da Visão geral", async () => {
    const { readFileSync } = await import("node:fs");
    const html = readFileSync(new URL("../admin.html", import.meta.url), "utf8");
    const section = id => { const start = html.indexOf(`<section id="${id}"`); return html.slice(start, html.indexOf("\n    </section>", start)); };
    const finance = section("financeSection"), dashboard = section("dashboardSection");
    assert.match(html, /data-section="finance"/, "botão Financeiro no menu");
    for (const id of ["planBody", "planChart", "planTable", "profitBody", "restockList", "saleCostForm", "opexForm", "withdrawForm", "goalsList"]) {
        assert.ok(finance.includes(`id="${id}"`), `${id} no Financeiro`);
        assert.ok(!dashboard.includes(`id="${id}"`), `${id} fora da Visão geral`);
    }
    assert.ok(dashboard.includes('id="dashGoal"'), "a Meta do mês continua na Visão geral");
    const scripts = [...html.matchAll(/<script src="([^"?]+)/g)].map(m => m[1]);
    assert.ok(scripts.indexOf("revenue-plan.js") > -1 && scripts.indexOf("revenue-plan.js") < scripts.indexOf("admin-plan.js"), "revenue-plan.js antes do admin-plan.js");
});
