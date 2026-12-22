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

// Resumo do mês (veredito e panorama)
const brl = v => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v);
const goodMonth = (over = {}) => ({
    monthName: "novembro", prevName: "outubro", isCurrent: false, day: 30, daysInMonth: 30,
    r: { sales: 30, revenue: 15000, pieces: 34, profit: 7000, margin: 7000 / 15000, cogs: 5000, fees: 600, freight: 200, saleCost: 900, opex: 1300, withdrawn: 2000, withdrawnByKind: { pessoal: 1500, guardado: 500, reinvestimento: 0 }, missing: [] },
    p: { sales: 20, revenue: 10000, pieces: 22, profit: 4000, margin: 0.4, cogs: 3500, fees: 400, freight: 100, saleCost: 600, opex: 1400 },
    goal: 14000,
    months: [{ revenue: 8000 }, { revenue: 9000 }, { revenue: 9500 }, { revenue: 9800 }, { revenue: 10000 }, { revenue: 15000 }],
    bestDay: { label: "sexta-feira, 27/11", value: 2100, count: 4 }, daysWithSales: 22, daysCount: 30,
    channels: [{ label: "Site", value: 9000, count: 18, share: 0.6 }, { label: "Olist · loja (PDV)", value: 6000, count: 12, share: 0.4 }],
    payments: [{ label: "Cartão de crédito", value: 5000, count: 9, share: 1 / 3 }, { label: "Pix", value: 10000, count: 21, share: 2 / 3 }],
    top: [{ name: "Bolsa Tiracolo", qty: 6, value: 2400 }, { name: "Bolsa Baú", qty: 4, value: 1800 }, { name: "Bolsa Mini", qty: 5, value: 1000 }],
    opexItems: [{ label: "Contador", value: 500, paidFrom: "loja" }, { label: "Motoboy", value: 120, paidFrom: "loja" }, { label: "Motoboy", value: 80, paidFrom: "loja" }, { label: "Sacola rasgada", value: 600, paidFrom: "reserva" }],
    restock: { total: 4200, count: 2 }, left: 3100, over: 0,
    ...over
});

test("resumo do mês: mês muito bom, com onde o dinheiro mais foi gasto e o panorama", () => {
    const s = R.monthSummary(goodMonth());
    assert.equal(s.verdict, "good");
    assert.equal(s.title, "Mês muito bom");
    assert.deepEqual(s.signals.map(x => x.tone), ["good", "good", "good", "good"]);
    assert.deepEqual(s.signals.map(x => x.text), ["Faturamento +50% vs outubro", "Margem de 47%", "Lucro real +75%", "Meta batida"]);
    assert.ok(s.lead.startsWith(`Novembro faturou ${brl(15000)} em 30 vendas, 50% a mais que outubro`), s.lead);
    assert.ok(s.lead.includes(`O dinheiro foi mais para custo das bolsas vendidas: ${brl(5000)}, 33% do faturamento.`), s.lead);
    // Onde o dinheiro mais foi gasto vem primeiro, do maior para o menor gasto.
    assert.deepEqual(s.blocks.map(b => b.title), ["Onde o dinheiro mais foi gasto", "Vendas", "Destaques"]);
    const money = s.blocks[0];
    assert.deepEqual(money.costs.map(c => c.key), ["cogs", "opex", "salecost", "fees", "freight"]);
    assert.equal(money.costs[1].prev, 1400);
    assert.ok(money.items.includes(`Nos custos fixos, o que mais pesou: Sacola rasgada (${brl(600)}), Contador (${brl(500)}) e Motoboy (${brl(200)}).`), money.items.join("\n"));
    assert.ok(money.items.includes(`Custos fixos pagos com: dinheiro da loja ${brl(700)} e reserva ${brl(600)}.`));
    assert.ok(money.items.includes(`Reposições (pagas com o reinvestimento): ${brl(4200)} em 2 compras.`));
    assert.ok(money.items.includes(`Retiradas: ${brl(2000)} (pessoal ${brl(1500)} e guardado ${brl(500)}).`));
    assert.ok(money.items.includes(`Ficou na loja (sobra do mês): ${brl(3100)}.`));
    const sales = s.blocks[1].items.join("\n");
    assert.match(sales, /ticket médio de R\$\s500,00/);
    assert.match(sales, /Meta de R\$\s14\.000,00 batida: 107%/);
    assert.match(sales, /Foi o melhor faturamento dos últimos 6 meses/);
    assert.match(sales, /Vendeu em 22 de 30 dias; o melhor dia foi sexta-feira, 27\/11/);
    const high = s.blocks[2].items.join("\n");
    assert.match(high, /^Site trouxe 60% do faturamento/);
    assert.match(high, /Pix foi a forma de pagamento que mais rendeu: 67%/);
    assert.match(high, /Bolsa mais vendida: Bolsa Tiracolo, 6 peças/);
    assert.match(high, /As 3 mais vendidas somaram 35% do faturamento/);
});

test("resumo do mês: prejuízo, mês fraco, na média e pontos de atenção", () => {
    const loss = R.monthSummary(goodMonth({ r: { ...goodMonth().r, profit: -300, margin: -0.02, missing: [{ name: "Bolsa", qty: 2 }] } }));
    assert.equal(loss.verdict, "bad");
    assert.equal(loss.title, "Mês no prejuízo");
    assert.ok(loss.lead.includes(`fechou com prejuízo de ${brl(300)}`));
    const att = loss.blocks.find(b => b.key === "attention");
    assert.ok(att.items[0].startsWith("2 peças vendidas estão sem preço de custo"));
    assert.ok(att.items.some(t => t.includes(`prejuízo de ${brl(300)}`)));

    const weak = R.monthSummary(goodMonth({
        r: { ...goodMonth().r, revenue: 7000, sales: 20, profit: 700, margin: 0.1, fees: 600, opex: 2000 },
        goal: 14000, months: [{ revenue: 9000 }, { revenue: 9500 }, { revenue: 7000 }]
    }));
    assert.equal(weak.verdict, "bad");
    assert.equal(weak.title, "Mês fraco");
    const weakAtt = weak.blocks.find(b => b.key === "attention").items.join("\n");
    assert.match(weakAtt, /O faturamento caiu 30% contra outubro/);
    assert.match(weakAtt, /As taxas levaram 8,6% do faturamento/);
    assert.match(weakAtt, /Os custos fixos subiram 43% contra outubro/);
    assert.match(weak.blocks.find(b => b.key === "sales").items.join("\n"), /Ficou em 50% da meta de R\$\s14\.000,00: faltaram R\$\s7\.000,00/);

    const ok = R.monthSummary(goodMonth({ r: { ...goodMonth().r, revenue: 10500, sales: 21, profit: 4100, margin: 0.39 }, goal: 0 }));
    assert.equal(ok.verdict, "ok");
    assert.equal(ok.title, "Mês na média");
    assert.equal(ok.blocks.find(b => b.key === "attention"), undefined, "sem pontos de atenção, o bloco some");
});

test("resumo do mês: mês de hoje (até agora, ritmo da meta) e mês sem vendas", () => {
    const cur = R.monthSummary(goodMonth({ monthName: "dezembro", prevName: "novembro", isCurrent: true, day: 20, daysInMonth: 31, goal: 30000, forecast: 24000 }));
    assert.equal(cur.title, "Mês muito bom até agora");
    assert.ok(cur.lead.startsWith("Dezembro (até o dia 20) faturou"));
    assert.ok(cur.lead.includes("a mais que novembro no mesmo período"));
    assert.ok(cur.lead.endsWith(`No ritmo de até agora, dezembro fecha perto de ${brl(24000)}.`));
    assert.equal(cur.signals[3].text, "Ritmo para 80% da meta");
    assert.equal(cur.signals[3].tone, "neutral");
    const sales = cur.blocks.find(b => b.key === "sales").items.join("\n");
    assert.match(sales, /Contra novembro até o mesmo dia/);
    assert.match(sales, /Faltam R\$\s15\.000,00, R\$\s1\.250,00 por dia nos 12 dias que faltam, contando hoje/);
    assert.match(sales, /No ritmo atual, seria o melhor faturamento dos últimos 6 meses/);
    assert.match(cur.blocks.find(b => b.key === "attention").items.join("\n"), /No ritmo atual, dezembro fecha R\$\s6\.000,00 abaixo da meta/);

    const empty = R.monthSummary({ monthName: "janeiro", prevName: "dezembro", isCurrent: false, r: { sales: 0, revenue: 0, opex: 300 }, p: {} });
    assert.equal(empty.verdict, "empty");
    assert.equal(empty.title, "Mês sem vendas");
    assert.equal(empty.lead, `Janeiro não teve vendas. Os custos do mês somam ${brl(300)}.`);
    assert.deepEqual(empty.blocks.map(b => b.costs.map(c => c.key)), [["opex"]]);
    assert.deepEqual(R.monthSummary({ isCurrent: true, monthName: "janeiro", r: { sales: 0 }, p: {} }).blocks, []);
});

test("resumo do mês: \"Outras\" não vira destaque e a sobra some quando saiu a mais", () => {
    const s = R.monthSummary(goodMonth({
        channels: [{ label: "Outras", value: 9000, count: 9, share: 0.6, other: true, members: ["A", "B"] }, { label: "Site", value: 6000, count: 6, share: 0.4, other: false }],
        left: 0, over: 250
    }));
    assert.match(s.blocks.find(b => b.key === "highlights").items[0], /^Site trouxe 40%/);
    const money = s.blocks[0].items.join("\n");
    assert.ok(!money.includes("Ficou na loja"));
    assert.match(s.blocks.find(b => b.key === "attention").items.join("\n"), /Saiu R\$\s250,00 a mais que o dinheiro do mês/);
});
