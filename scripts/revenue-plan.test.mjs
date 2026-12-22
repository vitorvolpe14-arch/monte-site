// Testes da projeção do semestre (revenue-plan.js) e do que o servidor guarda (backend/revenue-plan.js).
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

test("semestres: primeiro (jan a jun) e segundo (jul a dez)", () => {
    assert.equal(P.semesterOf("2027-01"), "2027-1");
    assert.equal(P.semesterOf("2027-06"), "2027-1");
    assert.equal(P.semesterOf("2027-07"), "2027-2");
    assert.equal(P.semesterOf("2027-12"), "2027-2");
    assert.equal(P.semesterStart("2027-1"), "2027-01");
    assert.equal(P.semesterStart("2027-2"), "2027-07");
    assert.equal(P.semesterStart("2027-3"), null);
    assert.equal(P.shiftSemester("2026-2", 1), "2027-1");
    assert.equal(P.shiftSemester("2027-1", -1), "2026-2");
    assert.equal(P.shiftSemester("2027-1", 3), "2028-2");
    assert.deepEqual(P.parseSemester("2027-2"), { y: 2027, h: 2 });
    assert.equal(P.parseSemester("2027-07"), null);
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

test("divisão automática: os 6 meses somam a meta do semestre, crescendo a partir da base", () => {
    const plan = P.buildPlan({ start: "2027-01", half: 90000, base: 12000 });
    assert.equal(plan.months.length, 6);
    assert.equal(plan.months[0].key, "2027-01");
    assert.equal(plan.months[5].key, "2027-06");
    assert.equal(sum(plan.months), 90000);
    assert.equal(plan.half, 90000);
    assert.equal(plan.base, 12000);
    // Trimestres: soma dos 3 primeiros e dos 3 últimos meses.
    assert.equal(plan.quarters.length, 2);
    assert.equal(plan.quarters[0], sum(plan.months.slice(0, 3)));
    assert.equal(plan.quarters[1], sum(plan.months.slice(3)));
    assert.equal(plan.quarters[0] + plan.quarters[1], 90000);
    // Cresce todo mês, a partir do ponto de partida, na mesma porcentagem.
    plan.months.forEach((m, i) => assert.ok(m.target > (i ? plan.months[i - 1].target : 12000), `${m.key} cresce`));
    assert.ok(Math.abs(plan.months[2].target / plan.months[1].target - (1 + plan.growth)) < 0.01);
    // Reais inteiros (o último mês acerta a soma).
    plan.months.forEach(m => assert.equal(m.target, Math.round(m.target)));
});

test("sem vendas para servir de base: o mesmo valor todo mês", () => {
    const plan = P.buildPlan({ start: "2027-01", half: 60000, base: 0 });
    plan.months.forEach(m => assert.equal(m.target, 10000));
    assert.deepEqual(plan.quarters, [30000, 30000]);
    assert.ok(Math.abs(plan.growth) < 1e-9);
});

test("divisão automática: metas impossíveis voltam com o motivo", () => {
    assert.match(P.buildPlan({ start: "2027-01", base: 1000 }).error, /semestre/);
    assert.match(P.buildPlan({ start: "2027-13", half: 5000 }).error, /mês/);
    assert.match(P.buildPlan({ start: "2027-01", half: 1, base: 10000 }).error, /muito abaixo/);
});

test("meses escolhidos à mão: os trimestres e o semestre são a soma", () => {
    const plan = P.planFromMonths({ start: "2026-11", values: [10000, 12000.5, 15000, 9000, 11000, 20000], base: 8000.4 });
    assert.equal(plan.error, undefined);
    assert.deepEqual(plan.months.map(m => m.key), ["2026-11", "2026-12", "2027-01", "2027-02", "2027-03", "2027-04"]);
    assert.equal(plan.months[1].target, 12000.5);
    assert.deepEqual(plan.quarters, [37000.5, 40000]);
    assert.equal(plan.half, 77000.5);
    assert.equal(plan.base, 8000.4);
    // Pode cair de um mês para outro: vale o que o dono escolheu.
    assert.ok(plan.months[3].target < plan.months[2].target);
    // Mês zerado ou em branco: diz qual.
    const bad = P.planFromMonths({ start: "2027-01", values: [1000, 1000, NaN, 1000, 1000, 1000] });
    assert.equal(bad.month, 2);
    assert.match(bad.error, /maior que zero/);
    assert.equal(P.planFromMonths({ start: "2027-01", values: [1000, 0, 1000, 1000, 1000, 1000] }).month, 1);
    assert.ok(P.planFromMonths({ start: "2027-01", values: [1000, 1000] }).error);
    assert.ok(P.planFromMonths({ start: "x", values: [1, 1, 1, 1, 1, 1] }).error);
});

test("crescimento médio do primeiro ao último mês", () => {
    assert.ok(Math.abs(P.averageGrowth([10000, 11000, 12100]) - 0.1) < 1e-9);
    assert.equal(P.averageGrowth([5000, 5000, 5000]), 0);
    assert.ok(P.averageGrowth([10000, 9000, 8100]) < 0);
    assert.equal(P.averageGrowth([0, 100]), 0);
    assert.equal(P.averageGrowth([100]), 0);
});

test("acompanhamento: realizado, mês em andamento e quanto falta no semestre e em cada trimestre", () => {
    const plan = P.planFromMonths({ start: "2027-01", values: [10000, 10000, 10000, 12000, 12000, 12000] });
    const now = new Date(2027, 2, 16, 12); // 16/03, meio do dia: 15,5 dias de 31
    const totals = { "2027-01": 12000, "2027-02": 8000, "2027-03": 5000, "2027-04": 99999 };
    const t = P.track(plan, totals, now);
    assert.equal(t.started, true);
    assert.equal(t.ended, false);
    assert.deepEqual(t.rows.map(r => r.state), ["past", "past", "current", "future", "future", "future"]);
    assert.equal(t.rows[0].diff, 2000);
    assert.equal(t.rows[1].diff, -2000);
    assert.equal(t.rows[3].actual, 0, "mês que ainda não chegou não tem realizado");
    assert.equal(t.rows[3].cumActual, null);
    assert.equal(t.rows[2].cumActual, 25000);
    assert.equal(t.rows[2].cumTarget, 30000);
    assert.equal(t.current.key, "2027-03");
    assert.equal(t.current.expected, 5000); // 10.000 × 15,5/31
    assert.equal(t.current.forecast, 10000); // 5.000 em 15,5 dias → 10.000 em 31
    // 1º trimestre: janeiro a março, em andamento.
    const [q1, q2] = t.quarters;
    assert.equal(q1.from, "2027-01");
    assert.equal(q1.to, "2027-03");
    assert.equal(q1.target, 30000);
    assert.equal(q1.actual, 25000);
    assert.equal(q1.expected, 25000);
    assert.equal(q1.remaining, 5000);
    assert.equal(q1.monthsLeft, 1);
    assert.equal(q1.perMonth, 5000);
    assert.equal(q1.started, true);
    assert.equal(q1.done, false);
    // 2º trimestre: abril a junho, ainda não começou.
    assert.equal(q2.from, "2027-04");
    assert.equal(q2.target, 36000);
    assert.equal(q2.actual, 0);
    assert.equal(q2.started, false);
    assert.equal(q2.perMonth, 12000);
    // Semestre.
    assert.equal(t.half.target, 66000);
    assert.equal(t.half.actual, 25000);
    assert.equal(t.half.diff, 0);
    assert.equal(t.half.remaining, 41000);
    assert.equal(t.half.monthsLeft, 4); // março a junho
    assert.equal(t.half.perMonth, 10250);
    assert.equal(t.half.reached, false);
});

test("acompanhamento antes de começar e depois de acabar", () => {
    const plan = P.buildPlan({ start: "2027-01", half: 60000, base: 0 });
    const before = P.track(plan, { "2026-12": 9000 }, new Date(2026, 11, 19));
    assert.equal(before.started, false);
    assert.equal(before.current, null);
    assert.equal(before.half.actual, 0);
    assert.equal(before.half.perMonth, 10000);
    assert.equal(before.quarters[0].started, false);
    const totals = Object.fromEntries(plan.months.map(m => [m.key, m.target + 1]));
    const after = P.track(plan, totals, new Date(2027, 7, 1));
    assert.equal(after.ended, true);
    assert.equal(after.half.done, true);
    assert.equal(after.half.reached, true);
    assert.equal(after.half.perMonth, 0);
    assert.ok(after.quarters.every(q => q.done && q.reached));
});

test("servidor: uma projeção por semestre, com os trimestres e o semestre calculados", () => {
    const plan = P.planFromMonths({ start: "2027-01", values: [10000, 11000, 12000, 13000, 14000, 15000.5], base: 9000 });
    const now = new Date("2026-12-19T15:00:00Z");
    // O servidor não confia nas somas que vêm do painel.
    const ok = S.applyRevenuePlan(null, { semester: "2027-1", plan: { start: plan.start, base: plan.base, months: plan.months, half: 1, quarters: [1, 1] } }, now);
    assert.equal(ok.error, undefined);
    const first = ok.value.plans["2027-1"];
    assert.equal(first.semester, "2027-1");
    assert.equal(first.start, "2027-01");
    assert.equal(first.months.length, 6);
    assert.equal(first.half, 75000.5);
    assert.deepEqual(first.quarters, [33000, 42000.5]);
    assert.equal(first.base, 9000);
    assert.equal(first.updated_at, "2026-12-19T15:00:00.000Z");
    assert.deepEqual(S.normalizeRevenuePlan(ok.value), ok.value);
    // O segundo semestre fica ao lado do primeiro.
    const second = P.buildPlan({ start: "2027-07", half: 120000, base: 0 });
    const both = S.applyRevenuePlan(ok.value, { semester: "2027-2", plan: second }, now);
    assert.deepEqual(Object.keys(both.value.plans), ["2027-1", "2027-2"]);
    assert.equal(both.value.plans["2027-2"].half, 120000);
    assert.equal(both.value.plans["2027-1"].half, 75000.5);
    // Apagar um semestre não mexe no outro.
    const removed = S.applyRevenuePlan(both.value, { semester: "2027-1", plan: null });
    assert.deepEqual(Object.keys(removed.value.plans), ["2027-2"]);
    // Os meses têm de ser os do semestre escolhido.
    assert.match(S.applyRevenuePlan(null, { semester: "2027-2", plan }).error, /semestre escolhido/);
    assert.match(S.applyRevenuePlan(null, { semester: "2027-3", plan }).error, /semestre/);
    assert.match(S.applyRevenuePlan(null, { plan }).error, /semestre/);
    const bad = months => S.applyRevenuePlan(null, { semester: "2027-1", plan: { ...plan, months } }).error;
    assert.ok(bad(plan.months.map((m, i) => (i === 3 ? { ...m, key: "2027-09" } : m))));
    assert.ok(bad(plan.months.slice(0, 5)));
    assert.ok(bad([...plan.months, { key: "2027-07", target: 1000 }]));
    assert.ok(bad(plan.months.map((m, i) => (i === 2 ? { ...m, target: 0 } : m))));
    assert.ok(S.applyRevenuePlan(null, {}).error);
    assert.deepEqual(S.normalizeRevenuePlan(null), { plans: {} });
    assert.deepEqual(S.normalizeRevenuePlan({ plans: { "2027-1": { start: "lixo" }, lixo: first } }), { plans: {} });
});

test("servidor: a projeção da versão anterior vira a do semestre, se começa em janeiro ou julho", () => {
    const jan = P.planFromMonths({ start: "2027-01", values: [1, 2, 3, 4, 5, 6] });
    assert.deepEqual(Object.keys(S.normalizeRevenuePlan({ plan: jan }).plans), ["2027-1"]);
    const jul = P.planFromMonths({ start: "2026-07", values: [1, 2, 3, 4, 5, 6] });
    assert.equal(S.normalizeRevenuePlan({ plan: jul }).plans["2026-2"].half, 21);
    const mar = P.planFromMonths({ start: "2027-03", values: [1, 2, 3, 4, 5, 6] });
    assert.deepEqual(S.normalizeRevenuePlan({ plan: mar }), { plans: {} });
    // E a de 12 meses não vale.
    const old = P.buildPlan({ start: "2027-01", half: 60000, base: 0 }).months;
    const twelve = [...old, ...old.map((m, i) => ({ key: P.shiftKey("2027-07", i), target: m.target }))];
    assert.deepEqual(S.normalizeRevenuePlan({ plan: { start: "2027-01", half: 60000, year: 120000, months: twelve } }), { plans: {} });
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
    for (const id of ["planBody", "planMonths", "planChart", "planTable", "profitBody", "restockList", "saleCostForm", "opexForm", "withdrawForm", "goalsList"]) {
        assert.ok(finance.includes(`id="${id}"`), `${id} no Financeiro`);
        assert.ok(!dashboard.includes(`id="${id}"`), `${id} fora da Visão geral`);
    }
    assert.ok(dashboard.includes('id="dashGoal"'), "a Meta do mês continua na Visão geral");
    assert.ok(finance.includes("Projeção do semestre"), "projeção semestral");
    assert.ok(finance.includes('data-half="1"') && finance.includes('data-half="2"'), "escolha do primeiro e do segundo semestre");
    assert.ok(!html.includes('id="planStart"'), "o semestre substitui o mês de começo");
    assert.match(finance, /id="planTableToggle"[^>]*aria-controls="planTable"/, "botão para ver a tabela mês a mês");
    assert.match(finance, /id="planTable"[^>]*hidden/, "a tabela começa escondida");
    assert.ok(!html.includes('id="planYear"'), "sem a meta do ano");
    const scripts = [...html.matchAll(/<script src="([^"?]+)/g)].map(m => m[1]);
    assert.ok(scripts.indexOf("revenue-plan.js") > -1 && scripts.indexOf("revenue-plan.js") < scripts.indexOf("admin-plan.js"), "revenue-plan.js antes do admin-plan.js");
});
