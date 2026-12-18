// Testes das contas da meta do mês da Visão geral (goal-pace.js).
// Rodar: node --test scripts/*.test.mjs
process.env.TZ = "America/Sao_Paulo";
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const G = require("../goal-pace.js");

const at = (y, m, d, h = 12, min = 0) => new Date(y, m - 1, d, h, min);
const sale = (d, total, h = 12) => ({ time: at(2026, 12, d, h).getTime(), total });

test("mês: chave, início, fim e dias", () => {
    const m = G.monthInfo(at(2026, 12, 18, 16, 12));
    assert.equal(m.key, "2026-12");
    assert.equal(m.days, 31);
    assert.equal(m.start, at(2026, 12, 1, 0).getTime());
    assert.equal(m.end, at(2027, 1, 1, 0).getTime());
    assert.equal(G.monthInfo(at(2028, 2, 10)).days, 29);
});

test("vendido, acumulado por dia e porcentagem da meta", () => {
    const now = at(2026, 12, 5, 18);
    const p = G.goalProgress([sale(1, 100), sale(1, 50.5), sale(3, 200), sale(5, 49.5)], 1000, now);
    assert.equal(p.actual, 400);
    assert.deepEqual(p.daily, [150.5, 0, 200, 0, 49.5]);
    assert.deepEqual(p.cumulative, [150.5, 150.5, 350.5, 350.5, 400]);
    assert.equal(p.percent, 40);
    assert.equal(p.reached, false);
});

test("só as vendas do mês atual entram", () => {
    const now = at(2026, 12, 5, 18);
    const p = G.goalProgress([{ time: at(2026, 11, 30).getTime(), total: 999 }, { time: at(2027, 1, 1, 0, 0).getTime(), total: 999 }, sale(2, 10)], 100, now);
    assert.equal(p.actual, 10);
});

test("ritmo da meta: esperado até agora, à frente ou atrás", () => {
    // 31 dias, meta de R$ 31.000: R$ 1.000 por dia. Dia 18 às 12h: 17,5 dias corridos.
    const now = at(2026, 12, 18, 12);
    const p = G.goalProgress([sale(2, 20000)], 31000, now);
    assert.equal(p.elapsed, 17.5);
    assert.equal(p.expected, 17500);
    assert.equal(p.diff, 2500);
    const q = G.goalProgress([sale(2, 15000)], 31000, now);
    assert.equal(q.diff, -2500);
});

test("quanto falta por dia, contando hoje", () => {
    const now = at(2026, 12, 18, 16, 12);
    const p = G.goalProgress([sale(10, 17559.39)], 25000, now);
    assert.equal(p.remaining, 7440.61);
    assert.equal(p.daysLeft, 14);
    assert.equal(p.perDay, 531.48); // arredonda para cima: 531,4721...
});

test("previsão: o ritmo de até agora levado ao mês inteiro", () => {
    const now = at(2026, 12, 11, 0, 0); // 10 dias corridos
    const p = G.goalProgress([sale(5, 10000)], 40000, now);
    assert.equal(p.projection, 31000);
    assert.equal(p.hasProjection, true);
    const early = G.goalProgress([sale(1, 500)], 40000, at(2026, 12, 2, 10));
    assert.equal(early.hasProjection, false);
});

test("meta batida: nada falta", () => {
    const p = G.goalProgress([sale(3, 30000)], 25000, at(2026, 12, 20));
    assert.equal(p.reached, true);
    assert.equal(p.remaining, 0);
    assert.equal(p.perDay, 0);
    assert.equal(p.percent, 120);
});

test("último dia do mês: falta tudo hoje", () => {
    const p = G.goalProgress([sale(3, 1000)], 2000, at(2026, 12, 31, 9));
    assert.equal(p.daysLeft, 1);
    assert.equal(p.perDay, 1000);
});

test("meta até um dia", () => {
    assert.equal(G.goalUntilDay(31000, 18, 31), 18000);
    assert.equal(G.goalUntilDay(31000, 40, 31), 31000);
    assert.equal(G.goalUntilDay(25000, 1, 31), 806.45);
});
