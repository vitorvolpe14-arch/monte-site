// Contas da aba Relatório (report-calc.js).
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const R = require("../report-calc.js");

test("partes da rosca: as maiores, o resto em Outras, na ordem fixa", () => {
    const rows = [
        { label: "Cartão de crédito", value: 500, count: 3 }, { label: "Pix", value: 300, count: 4 },
        { label: "Dinheiro", value: 50, count: 1 }, { label: "Pix", value: 100, count: 1 },
        { label: "Boleto", value: 20, count: 1 }, { label: "Transferência", value: 10, count: 1 },
        { label: "Cartão de débito", value: 80, count: 2 }, { label: "Cheque", value: 5, count: 1 }
    ];
    const s = R.shares(rows, { max: 5, order: ["Pix", "Cartão de crédito", "Cartão de débito", "Dinheiro"] });
    assert.equal(s.total, 1065);
    assert.deepEqual(s.parts.map(p => p.label), ["Pix", "Cartão de crédito", "Cartão de débito", "Dinheiro", "Boleto", "Outras"]);
    assert.equal(s.parts[0].value, 400);
    assert.equal(s.parts[0].count, 5);
    const other = s.parts[5];
    assert.ok(other.other);
    assert.equal(other.value, 15);
    assert.deepEqual(other.members.sort(), ["Cheque", "Transferência"]);
    assert.ok(Math.abs(s.parts.reduce((t, p) => t + p.share, 0) - 1) < 1e-9);
    // Uma parte a mais que o limite fica com o próprio nome, mas hachurada (só há 5 cores).
    const six = R.shares(rows.slice(0, 7), { max: 5 });
    assert.equal(six.parts.length, 6);
    assert.equal(six.parts.filter(p => p.other).length, 1);
    assert.equal(six.parts[5].label, "Transferência");
    assert.deepEqual(six.parts[5].members, []);
    assert.equal(R.shares(rows.slice(0, 6), { max: 5 }).parts.some(p => p.other), false);
    assert.deepEqual(R.shares([], {}), { total: 0, parts: [] });
});

test("para onde foi o faturamento e destino do lucro", () => {
    const r = { revenue: 1000, cogs: 400, fees: 50, freight: 30, saleCost: 20, opex: 120, profit: 380, cash: 780, withdrawnByKind: { reinvestimento: 150, guardado: 100 } };
    const split = R.revenueSplit(r);
    assert.equal(split.total, 1000);
    assert.equal(split.loss, 0);
    // Custo por venda tem parte própria, entre o frete e os custos operacionais.
    assert.deepEqual(split.parts.map(p => [p.key, p.value]), [["profit", 380], ["cogs", 400], ["fees", 50], ["freight", 30], ["salecost", 20], ["opex", 120]]);
    // As cores de sempre ficam onde estavam; o custo por venda usa o cinza.
    assert.deepEqual(split.parts.map(p => p.cls), ["rp-s1", "rp-s2", "rp-s3", "rp-s4", "rp-gray", "rp-s5"]);
    // Sem custo por venda, a parte fica zerada (a rosca não mostra fatia vazia).
    assert.equal(R.revenueSplit({ ...r, saleCost: undefined, profit: 400 }).parts.find(p => p.key === "salecost").value, 0);
    const loss = R.revenueSplit({ ...r, opex: 700, profit: -200 });
    assert.equal(loss.loss, 200);
    assert.equal(loss.parts[0].value, 0);
    // Destino do dinheiro do mês (sem o custo das bolsas: elas saem do reinvestimento).
    const dest = R.profitDestination(r);
    assert.deepEqual(dest.parts.map(p => [p.key, p.label, p.value]), [["reinvest", "Reinvestimento", 150], ["saved", "Guardado", 100], ["personal", "Pessoal", 0], ["left", "Sobra do mês", 530]]);
    assert.equal(dest.over, 0);
    const personal = R.profitDestination({ ...r, withdrawnByKind: { reinvestimento: 150, guardado: 100, pessoal: 120 } });
    assert.deepEqual(personal.parts.map(p => p.value), [150, 100, 120, 410]);
    // Reposição maior que o reinvestimento: o que faltou sai do que fica na loja.
    const short = R.profitDestination(r, 45);
    assert.deepEqual(short.parts.map(p => [p.key, p.value]), [["reinvest", 150], ["saved", 100], ["personal", 0], ["short", 45], ["left", 485]]);
    // Saldo real da loja conferido: a sobra é ele, e a estimativa pelas vendas e a reposição além do reinvestimento saem.
    const real = R.profitDestination(r, 45, 863.22);
    assert.deepEqual(real.parts.map(p => [p.key, p.value]), [["reinvest", 150], ["saved", 100], ["personal", 0], ["left", 863.22]]);
    assert.equal(real.total, 1113.22);
    assert.equal(real.over, 0);
    assert.equal(R.profitDestination(r, 0, -40).over, 40, "saldo negativo: saiu a mais");
    assert.equal(R.profitDestination(r, 0, -40).parts[3].value, 0);
    const over = R.profitDestination({ cash: 200, withdrawnByKind: { reinvestimento: 150, guardado: 100, pessoal: 50 } });
    assert.equal(over.over, 100);
    assert.equal(over.parts[3].value, 0);
});

test("vendas por dia, mais vendidas, variação e meses", () => {
    const sales = [
        { day: "2026-12-01", total: 100, items: [{ product_id: "a", name: "Bag A", qty: 1, total: 100 }] },
        { day: "2026-12-01", total: 250.5, items: [{ product_id: "b", name: "Bag B", qty: 1, total: 250.5 }] },
        { day: "2026-12-03", total: 200, items: [{ product_id: "a", name: "Bag A", qty: 2, total: 200 }] },
        { day: "2026-11-30", total: 999, items: [] }
    ];
    const d = R.daily(sales, "2026-12-01", "2026-12-04");
    assert.deepEqual(d, [
        { day: "2026-12-01", value: 350.5, count: 2 }, { day: "2026-12-02", value: 0, count: 0 },
        { day: "2026-12-03", value: 200, count: 1 }, { day: "2026-12-04", value: 0, count: 0 }
    ]);
    assert.deepEqual(R.topProducts(sales.slice(0, 3)), [{ key: "a", name: "Bag A", qty: 3, value: 300 }, { key: "b", name: "Bag B", qty: 1, value: 250.5 }]);
    assert.equal(R.change(120, 100).toFixed(2), "0.20");
    assert.equal(R.change(50, 0), null);
    assert.deepEqual(R.parseMonth("2026-12"), { y: 2026, m: 11 });
    assert.equal(R.parseMonth("2026-13"), null);
    assert.deepEqual(R.shiftMonth({ y: 2026, m: 0 }, -1), { y: 2025, m: 11 });
    assert.deepEqual(R.shiftMonth({ y: 2026, m: 11 }, 1), { y: 2027, m: 0 });
    assert.equal(R.monthKey({ y: 2026, m: 2 }), "2026-03");
});
