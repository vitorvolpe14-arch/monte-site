// Contas de custo e lucro real da MONTÊ (profit-calc.js).
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const P = require("../profit-calc.js");

test("valor digitado em reais", () => {
    assert.equal(P.parseMoney("1.250,50"), 1250.5);
    assert.equal(P.parseMoney("R$ 180"), 180);
    assert.equal(P.parseMoney("99.90"), 99.9);
    assert.equal(P.parseMoney("abc"), null);
    assert.equal(P.parseMoney(""), null);
});

test("desconto em porcentagem ou em reais", () => {
    assert.deepEqual(P.discountFromInput("10%", 1500), { value: 150, percent: 10 });
    assert.deepEqual(P.discountFromInput("7,5 %", 1000), { value: 75, percent: 7.5 });
    assert.deepEqual(P.discountFromInput("150,00", 1500), { value: 150 });
    assert.deepEqual(P.discountFromInput("", 1500), { value: 0 });
    assert.ok(P.discountFromInput("2000", 1500).error, "maior que o valor das bolsas");
    assert.ok(P.discountFromInput("120%", 1500).error);
    assert.ok(P.discountFromInput("dez", 1500).error);
});

test("desconto da reposição em porcentagem", () => {
    assert.deepEqual(P.discountFromPercent("10", 510), { value: 51, percent: 10 });
    assert.deepEqual(P.discountFromPercent("7,5%", 200), { value: 15, percent: 7.5 });
    assert.deepEqual(P.discountFromPercent("", 510), { value: 0, percent: 0 });
    assert.ok(P.discountFromPercent("120", 510).error);
    assert.ok(P.discountFromPercent("dez", 510).error);
    assert.ok(P.discountFromPercent("-5", 510).error);
});

test("reposição: total e custo real de cada bolsa", () => {
    const s = P.restockSummary({
        items: [
            { product_id: "a", name: "Bag Paris", quantity: 2, unit_cost: 200 },
            { product_id: "b", name: "Bolsa Viena", quantity: 1, unit_cost: 100 }
        ],
        // kit_unit_cost de reposições antigas: o custo por venda agora é separado e não entra aqui
        discount: 50, freight: 30, kit_unit_cost: 12
    });
    assert.equal(s.pieces, 3);
    assert.equal(s.subtotal, 500);
    assert.equal(s.total, 480); // 500 − 50 + 30
    assert.equal(s.kit, undefined);
    const [paris, viena] = s.items;
    // desconto pelo valor: 50 × 200/500 = 20 por Paris; 50 × 100/500 = 10 na Viena; frete 10 por peça
    assert.equal(paris.realUnit, 190); // 200 − 20 + 10
    assert.equal(viena.realUnit, 100); // 100 − 10 + 10
    assert.equal(paris.lineTotal + viena.lineTotal, s.total);
});

test("reposição sem desconto e frete: custo real é o do fornecedor", () => {
    const s = P.restockSummary({ items: [{ name: "Bolsa nova", quantity: 3, unit_cost: 99.9 }] });
    assert.equal(s.total, 299.7);
    assert.equal(s.items[0].realUnit, 99.9);
});

test("desconto nunca passa do subtotal", () => {
    const s = P.restockSummary({ items: [{ name: "X", quantity: 1, unit_cost: 100 }], discount: 500 });
    assert.equal(s.discount, 100);
    assert.equal(s.total, 0);
});

test("custo da bolsa vendida: reposição comprada até o dia da venda", () => {
    const resolve = P.costResolver({
        productCosts: { a: 150 },
        restocks: [
            { status: "bought", purchased_on: "2026-10-05", items: [{ product_id: "a", name: "A", quantity: 1, unit_cost: 180 }], kit_unit_cost: 10 },
            { status: "bought", purchased_on: "2026-12-01", items: [{ product_id: "a", name: "A", quantity: 1, unit_cost: 200 }], kit_unit_cost: 10 },
            { status: "planned", purchased_on: "2026-12-20", items: [{ product_id: "a", name: "A", quantity: 5, unit_cost: 50 }] }
        ]
    });
    assert.deepEqual(resolve("a", "2026-11-10"), { cost: 180, source: "reposicao", day: "2026-10-05" });
    assert.deepEqual(resolve("a", "2026-12-15"), { cost: 200, source: "reposicao", day: "2026-12-01" });
    // venda antes da primeira reposição: usa a mais antiga
    assert.equal(resolve("a", "2026-09-01").cost, 180);
});

test("sem reposição: preço de custo do produto (o custo por venda é separado)", () => {
    const resolve = P.costResolver({
        productCosts: { b: 120, c: 0 },
        restocks: [
            { status: "bought", purchased_on: "2026-11-01", items: [{ product_id: "a", name: "A", quantity: 1, unit_cost: 100 }], kit_unit_cost: 15 },
            { status: "bought", purchased_on: "2026-12-01", items: [{ product_id: "a", name: "A", quantity: 1, unit_cost: 100 }], kit_unit_cost: 0 }
        ]
    });
    assert.deepEqual(resolve("b", "2026-12-10"), { cost: 120, source: "produto" });
    assert.equal(resolve("c", "2026-12-10").cost, 0, "custo zero é custo informado");
    assert.equal(resolve("z", "2026-12-10"), null);
    assert.equal(resolve(null, "2026-12-10"), null);
});

test("mesma bolsa duas vezes na compra: custo médio pela quantidade", () => {
    const resolve = P.costResolver({
        restocks: [{ status: "bought", purchased_on: "2026-12-01", items: [
            { product_id: "a", name: "A preta", quantity: 1, unit_cost: 100 },
            { product_id: "a", name: "A caramelo", quantity: 3, unit_cost: 140 }
        ] }]
    });
    assert.equal(resolve("a", "2026-12-02").cost, 130);
});

test("lucro real do mês pelas bolsas vendidas", () => {
    const resolver = P.costResolver({ productCosts: { a: 200, b: 100 } });
    const r = P.profitReport({
        from: "2026-12-01", to: "2026-12-31", resolver,
        sales: [
            { day: "2026-12-02", total: 520, net: 500, freight: 20, hasItems: true, items: [{ product_id: "a", name: "A", qty: 1 }] },
            { day: "2026-12-03", total: 300, net: null, freight: 0, hasItems: true, items: [{ product_id: "b", name: "B", qty: 2 }] },
            { day: "2026-12-04", total: 250, net: 240, hasItems: true, items: [{ product_id: "x", name: "Cinto sem custo", qty: 1 }] },
            { day: "2026-12-05", total: 400, net: 400, hasItems: false, items: [] },
            { day: "2026-11-30", total: 999, net: 999, hasItems: true, items: [{ product_id: "a", name: "A", qty: 1 }] }
        ],
        operatingCosts: [
            { spent_on: "2026-12-10", category: "tecidos", amount: 80 },
            { spent_on: "2026-12-11", category: "motoboy", amount: 25.5 },
            { spent_on: "2026-11-11", category: "motoboy", amount: 1000 }
        ],
        restocks: [
            { status: "bought", purchased_on: "2026-12-06", items: [{ name: "A", quantity: 2, unit_cost: 200 }], freight: 20 },
            { status: "planned", purchased_on: "2027-01-10", items: [{ name: "B", quantity: 1, unit_cost: 100 }] }
        ]
    });
    assert.equal(r.sales, 4);
    assert.equal(r.revenue, 1470);
    assert.equal(r.fees, 30);
    assert.equal(r.feesUnknown, 1);
    assert.equal(r.freight, 20);
    assert.equal(r.cogs, 400); // A 200 + B 2 × 100
    assert.equal(r.pieces, 4);
    assert.equal(r.piecesCosted, 3);
    assert.deepEqual(r.missing, [{ name: "Cinto sem custo", qty: 1 }]);
    assert.equal(r.salesNoItems, 1);
    assert.equal(r.opex, 105.5);
    assert.equal(r.opexByCategory.tecidos, 80);
    assert.equal(r.opexByCategory.motoboy, 25.5);
    assert.equal(r.profit, 914.5); // 1470 − 30 − 20 − 400 − 105,50
    assert.ok(Math.abs(r.margin - 914.5 / 1470) < 1e-9);
    assert.equal(r.restockBought, 420);
    assert.equal(r.restockPlanned, 100);
});

test("custo por venda: valor do mês, vale até mudar", () => {
    const rates = { "2026-11": 12, "2026-12": 15.5, "2027-02": 0 };
    assert.equal(P.saleCostRate(rates, "2026-11-30"), 12);
    assert.equal(P.saleCostRate(rates, "2026-12-01"), 15.5);
    assert.equal(P.saleCostRate(rates, "2027-01-20"), 15.5, "mês sem valor: o último antes dele");
    assert.equal(P.saleCostRate(rates, "2027-02-10"), 0, "zero é zero");
    assert.equal(P.saleCostRate(rates, "2026-06-10"), 12, "antes do primeiro valor: o primeiro");
    assert.equal(P.saleCostRate({}, "2026-12-01"), null);
    assert.equal(P.saleCostRate(null, "2026-12-01"), null);
});

test("lucro real: custo por venda em linha própria, vendas × valor", () => {
    const resolver = P.costResolver({ productCosts: { a: 200 } });
    const sales = [
        { day: "2026-12-02", total: 500, net: 480, freight: 0, hasItems: true, items: [{ product_id: "a", name: "A", qty: 1 }] },
        { day: "2026-12-03", total: 300, net: 300, freight: 0, hasItems: false, items: [] },   // Pix sem venda registrada: também é venda
        { day: "2026-11-28", total: 999, net: 999, freight: 0, hasItems: false, items: [] }
    ];
    const r = P.profitReport({ from: "2026-12-01", to: "2026-12-31", resolver, sales, saleCostRates: { "2026-11": 12, "2026-12": 15 } });
    assert.equal(r.sales, 2);
    assert.equal(r.saleCost, 30);
    assert.equal(r.saleCostUnit, 15);
    assert.equal(r.saleCostSet, true);
    assert.equal(r.cogs, 200, "o custo por venda não entra no custo das bolsas");
    assert.equal(r.profit, 550); // 800 − 20 − 200 − 30
    // Período com dois valores: soma venda a venda, sem um valor único.
    const two = P.profitReport({ from: "2026-11-01", to: "2026-12-31", resolver, sales, saleCostRates: { "2026-11": 12, "2026-12": 15 } });
    assert.equal(two.saleCost, 42);
    assert.equal(two.saleCostUnit, null);
    // Sem valor definido: zero, e o painel avisa.
    const none = P.profitReport({ from: "2026-12-01", to: "2026-12-31", resolver, sales });
    assert.equal(none.saleCost, 0);
    assert.equal(none.saleCostSet, false);
    assert.equal(none.profit, 580);
});

test("mês sem vendas: lucro negativo com os custos, margem sem número", () => {
    const r = P.profitReport({ from: "2026-12-01", to: "2026-12-31", sales: [], operatingCosts: [{ spent_on: "2026-12-01", category: "linha", amount: 30 }] });
    assert.equal(r.profit, -30);
    assert.equal(r.margin, null);
});

test("dias do mês", () => {
    const m = P.monthRange(2026, 1);
    assert.equal(m.key, "2026-02");
    assert.equal(m.from, "2026-02-01");
    assert.equal(m.to, "2026-02-28");
    assert.equal(P.dayKey(new Date(2026, 11, 18, 23, 30).getTime()), "2026-12-18");
});

test("retiradas dividem o lucro sem mudar o lucro real", () => {
    const r = P.profitReport({
        sales: [{ day: "2026-12-05", total: 1000, net: 950, freight: 0, hasItems: false }],
        operatingCosts: [{ spent_on: "2026-12-06", category: "linha", amount: 50 }],
        withdrawals: [
            { taken_on: "2026-12-10", kind: "guardado", amount: 300 },
            { taken_on: "2026-12-11", kind: "reinvestimento", amount: "100.50" },
            { taken_on: "2026-11-30", kind: "guardado", amount: 999 },      // outro mês
            { taken_on: "2026-12-12", kind: "festa", amount: 77 },          // tipo que não existe
            { taken_on: "2026-12-13", kind: "pessoal", amount: 150 }
        ],
        from: "2026-12-01", to: "2026-12-31"
    });
    assert.equal(r.profit, 900);
    assert.equal(r.withdrawn, 550.5);
    assert.deepEqual(r.withdrawnByKind, { reinvestimento: 100.5, guardado: 300, pessoal: 150 });
    assert.equal(r.leftover, 349.5);
    const over = P.profitReport({ sales: [], withdrawals: [{ taken_on: "2026-12-10", kind: "reinvestimento", amount: 200 }], from: "2026-12-01", to: "2026-12-31" });
    assert.equal(over.profit, 0);
    assert.equal(over.leftover, -200);
});

test("dinheiro do mês: as retiradas saem do que as vendas deixaram, sem o custo das bolsas", () => {
    const resolver = P.costResolver({ productCosts: { a: 200 } });
    const r = P.profitReport({
        sales: [{ day: "2026-12-05", total: 1000, net: 950, freight: 30, hasItems: true, items: [{ product_id: "a", name: "A", qty: 1 }] }],
        operatingCosts: [{ spent_on: "2026-12-06", amount: 100 }],
        saleCostRates: { "2026-12": 20 },
        withdrawals: [{ taken_on: "2026-12-15", kind: "reinvestimento", amount: 500 }, { taken_on: "2026-12-15", kind: "pessoal", amount: 200 }],
        restocks: [{ status: "planned", purchased_on: "2026-12-18", items: [{ product_id: "a", name: "A", quantity: 2, unit_cost: 200 }], freight: 20 }],
        resolver, from: "2026-12-01", to: "2026-12-31"
    });
    assert.equal(r.profit, 600);   // 1000 − 50 − 30 − 200 − 20 − 100
    assert.equal(r.cash, 800);     // sem o custo das bolsas: elas são compradas com o reinvestimento
    assert.equal(r.cashLeft, 100); // 800 − 500 − 200; a reposição (420) não sai daqui
});

test("reinvestimento paga as reposições: o que sobra passa para o mês seguinte", () => {
    const withdrawals = [
        { taken_on: "2026-11-15", kind: "reinvestimento", amount: 1000 },
        { taken_on: "2026-12-15", kind: "reinvestimento", amount: 7487 },
        { taken_on: "2026-12-15", kind: "pessoal", amount: 6000 },
        { taken_on: "2027-01-15", kind: "reinvestimento", amount: 500 }   // depois do mês
    ];
    const restocks = [
        { status: "bought", purchased_on: "2026-11-20", items: [{ name: "A", quantity: 5, unit_cost: 160 }] },                    // 800
        { status: "planned", purchased_on: "2026-12-18", items: [{ name: "Louvre", quantity: 6, unit_cost: 130 }], freight: 65.9 } // 845,90
    ];
    assert.deepEqual(P.reinvestFund({ withdrawals, restocks, from: "2026-11-01", to: "2026-11-30" }), { carried: 0, added: 1000, used: 800, left: 200 });
    assert.deepEqual(P.reinvestFund({ withdrawals, restocks, from: "2026-12-01", to: "2026-12-31" }), { carried: 200, added: 7487, used: 845.9, left: 6841.1 });
    // Reposição maior que o reinvestimento: o que faltou saiu do dinheiro da loja e não vira dívida no mês seguinte.
    const short = P.reinvestFund({ withdrawals: [], restocks, from: "2026-12-01", to: "2026-12-31" });
    assert.deepEqual(short, { carried: 0, added: 0, used: 845.9, left: -845.9 });
    assert.deepEqual(P.reinvestFund({ from: "2026-12-01", to: "2026-12-31" }), { carried: 0, added: 0, used: 0, left: 0 });
});

test("custos pagos com o reinvestimento: saem do reinvestimento, não do dinheiro do mês", () => {
    const r = P.profitReport({
        sales: [{ day: "2026-12-05", total: 1000, net: 950, freight: 0, hasItems: false }],
        operatingCosts: [{ spent_on: "2026-12-06", amount: 100 }, { spent_on: "2026-12-16", amount: 40, paid_from: "reinvestimento" }],
        from: "2026-12-01", to: "2026-12-31"
    });
    assert.equal(r.opex, 140, "no lucro real entram todos");
    assert.equal(r.profit, 810);
    assert.equal(r.cash, 850, "só o pago pela loja sai do dinheiro do mês");
    const fund = P.reinvestFund({ withdrawals: [{ taken_on: "2026-12-15", kind: "reinvestimento", amount: 500 }], operatingCosts: [{ spent_on: "2026-12-16", amount: 40, paid_from: "reinvestimento" }, { spent_on: "2026-12-16", amount: 99 }], from: "2026-12-01", to: "2026-12-31" });
    assert.deepEqual(fund, { carried: 0, added: 500, used: 40, left: 460 });
});

test("marketing (bolsas para influenciadoras): pesa no lucro real, não sai da loja nem do reinvestimento", () => {
    const operatingCosts = [
        { spent_on: "2026-12-06", amount: 100 },                                    // loja
        { spent_on: "2026-12-16", amount: 40, paid_from: "reinvestimento" },
        { spent_on: "2026-12-17", amount: 300, paid_from: "marketing" }
    ];
    const r = P.profitReport({ sales: [{ day: "2026-12-05", total: 1000, net: 950, freight: 0, hasItems: false }], operatingCosts, from: "2026-12-01", to: "2026-12-31" });
    assert.equal(r.opex, 440, "os três entram nos custos operacionais");
    assert.equal(r.opexMarketing, 300);
    assert.equal(r.profit, 510, "e pesam no lucro real");
    assert.equal(r.cash, 850, "mas só o custo da loja sai do dinheiro do mês");
    assert.deepEqual(P.reinvestFund({ operatingCosts, from: "2026-12-01", to: "2026-12-31" }), { carried: 0, added: 0, used: 40, left: -40 }, "nem do reinvestimento");
    const at = "2026-12-19T02:10:00.000Z";
    const b = P.balances({ balances: { store: { amount: 1000, at }, reinvest: { amount: 1000, at } }, operatingCosts: operatingCosts.map(o => ({ ...o, spent_on: "2026-12-22" })) });
    assert.equal(b.store.amount, 1000, "os custos fixos não saem do Fica na loja");
    assert.equal(b.reinvest.amount, 860, "saem do reinvestimento: R$ 100 da loja e R$ 40 do reinvestimento (o marketing/reserva não)");
});

test("reserva (bolsa danificada, sacola rasgada, conserto): pesa no lucro real, não sai da loja nem do reinvestimento", () => {
    const operatingCosts = [
        { spent_on: "2026-12-06", amount: 100 },                                    // loja
        { spent_on: "2026-12-16", amount: 40, paid_from: "reinvestimento" },
        { spent_on: "2026-12-17", amount: 80, paid_from: "reserva", description: "conserto da alça" }
    ];
    const r = P.profitReport({ sales: [{ day: "2026-12-05", total: 1000, net: 950, freight: 0, hasItems: false }], operatingCosts, from: "2026-12-01", to: "2026-12-31" });
    assert.equal(r.opex, 220, "os três entram nos custos fixos");
    assert.equal(r.opexReserve, 80);
    assert.equal(r.profit, 730, "e pesam no lucro real");
    assert.equal(r.cash, 850, "mas só o custo da loja sai do dinheiro do mês");
    assert.deepEqual(P.reinvestFund({ operatingCosts, from: "2026-12-01", to: "2026-12-31" }), { carried: 0, added: 0, used: 40, left: -40 }, "nem do reinvestimento");
    const at = "2026-12-19T02:10:00.000Z";
    const b = P.balances({ balances: { store: { amount: 1000, at }, reinvest: { amount: 1000, at } }, operatingCosts: operatingCosts.map(o => ({ ...o, spent_on: "2026-12-22" })) });
    assert.equal(b.store.amount, 1000, "os custos fixos não saem do Fica na loja");
    assert.equal(b.reinvest.amount, 860, "saem do reinvestimento: R$ 100 da loja e R$ 40 do reinvestimento (o marketing/reserva não)");
});

test("saldos conferidos: a partir do valor real, soma o líquido das vendas e desconta o que sai", () => {
    const at = "2026-12-20T02:10:00.000Z"; // 19/12 às 23:10 em Fortaleza
    const balances = { store: { amount: 2363.22, at }, reinvest: { amount: 5244.51, at } };
    const t = s => new Date(s).getTime();
    const sales = [
        { time: t("2026-12-19T20:00:00-03:00"), net: 999 },   // antes de conferir: já está no saldo
        { time: t("2026-12-21T10:00:00-03:00"), net: 470.3, freight: 25 },   // etiqueta dos Correios
        { time: t("2026-12-22T15:00:00-03:00"), net: 412.8 }
    ];
    const withdrawals = [
        { taken_on: "2026-12-15", kind: "pessoal", amount: 6000 },                                            // antes
        { taken_on: "2026-12-19", kind: "guardado", amount: 50, created_at: "2026-12-20T03:00:00Z" },          // mesmo dia, lançada depois
        { taken_on: "2026-12-23", kind: "reinvestimento", amount: 300 }
    ];
    const restocks = [{ status: "planned", purchased_on: "2026-12-18", items: [{ name: "A", quantity: 6, unit_cost: 130 }] }, { status: "planned", purchased_on: "2026-12-24", items: [{ name: "B", quantity: 1, unit_cost: 200 }] }];
    const operatingCosts = [
        { spent_on: "2026-12-08", amount: 389, created_at: "2026-12-21T12:00:00Z" },                          // lançado depois, mas de antes
        { spent_on: "2026-12-22", amount: 60, paid_from: "loja" },
        { spent_on: "2026-12-22", amount: 80, paid_from: "reinvestimento" }
    ];
    const b = P.balances({ balances, sales, withdrawals, restocks, operatingCosts, saleCostRates: { "2026-12": 15 } });
    // Loja: 2.363,22 + 470,30 + 412,80 − 50 (guardado) − 300 (reinvestimento) − 25 (frete) − 2 × 15 (custo por venda) = 2.841,32
    assert.deepEqual(b.store, { amount: 2841.32, checked: 2363.22, at, sales: 883.1, out: 405, refunds: 0 });
    // Reinvestimento: 5.244,51 + 300 − 200 (reposição) − 80 − 60 (custo fixo da loja) = 5.204,51. O de
    // 08/12, de antes do dia conferido, já tinha saído do banco.
    assert.deepEqual(b.reinvest, { amount: 5204.51, checked: 5244.51, at, in: 300, out: 340, fixed: 60 });
    assert.equal(P.balances({ balances: {}, sales }).store, null);
});

test("saldos conferidos: o que já estava lançado ao conferir não conta de novo (retirada marcada para o fim do mês)", () => {
    // Conferido em 21/12 às 13:10 (Fortaleza): a retirada de R$ 1.500 para 31/12 já existia.
    const at = "2026-12-21T16:10:51.043Z";
    const balances = { store: { amount: 3680.94, at }, reinvest: { amount: 7328.51, at } };
    const t = s => new Date(s).getTime();
    const planned = { taken_on: "2026-12-31", kind: "reinvestimento", amount: 1500, created_at: "2026-12-19T02:37:06.255Z" };
    const before = P.balances({ balances, withdrawals: [planned], sales: [{ time: t("2026-12-21T12:40:00-03:00"), net: 454.77 }], saleCostRates: { "2026-12": 17.5 } });
    assert.equal(before.store.amount, 3680.94, "logo depois de conferir, o cartão mostra o que foi informado");
    assert.equal(before.reinvest.amount, 7328.51);
    // Lançada depois de conferir, a retirada do fim do mês sai da loja e entra no reinvestimento.
    const later = P.balances({ balances, withdrawals: [planned, { ...planned, amount: 200, created_at: "2026-12-21T17:00:00Z" }, { taken_on: "2026-12-20", kind: "pessoal", amount: 90, created_at: "2026-12-21T17:05:00Z" }] });
    assert.equal(later.store.amount, 3480.94, "só a de R$ 200 (a de 20/12, de antes do dia conferido, já estava no saldo)");
    assert.equal(later.reinvest.amount, 7528.51);
    // Custos fixos lançados antes de conferir já saíram do banco: o cartão mostra o valor informado, que
    // é o que há para reinvestir (pedido do dono, 22/12). Só os lançados depois são descontados.
    const operatingCosts = [
        { spent_on: "2026-12-08", amount: 593.93, paid_from: "loja", created_at: "2026-12-18T21:30:05Z" },
        { spent_on: "2026-12-08", amount: 389, paid_from: "loja", created_at: "2026-12-18T21:34:34Z" },
        { spent_on: "2026-12-08", amount: 299, paid_from: "loja", created_at: "2026-12-18T21:36:04Z" },
        { spent_on: "2026-12-08", amount: 300, paid_from: "loja", created_at: "2026-12-18T21:36:25Z" },
        { spent_on: "2026-12-08", amount: 577.29, paid_from: "loja", created_at: "2026-12-18T22:18:05Z" },
        { spent_on: "2026-12-19", amount: 100, paid_from: "reinvestimento", created_at: "2026-12-19T11:44:18Z" },
        { spent_on: "2026-12-19", amount: 120, paid_from: "reinvestimento", created_at: "2026-12-19T15:52:46Z" },
        { spent_on: "2026-12-19", amount: 1500, paid_from: "marketing", created_at: "2026-12-19T15:58:43Z" },
        { spent_on: "2026-11-08", amount: 700, paid_from: "loja", created_at: "2026-11-20T10:00:00Z" }
    ];
    const costs = P.balances({ balances, withdrawals: [planned], operatingCosts });
    assert.equal(costs.reinvest.amount, 7328.51, "o valor do banco, sem descontar de novo os custos de dezembro já pagos");
    assert.equal(costs.reinvest.fixed, 0);
    const paid = P.balances({ balances, operatingCosts: [...operatingCosts, { spent_on: "2026-12-22", amount: 80, paid_from: "loja", created_at: "2026-12-22T12:00:00Z" }] });
    assert.equal(paid.reinvest.amount, 7248.51, "o custo fixo lançado depois de conferir sai");
    assert.equal(paid.reinvest.fixed, 80);
    assert.equal(costs.store.amount, 3680.94, "o Fica na loja não muda");
    const jan = P.balances({ balances, operatingCosts: [{ spent_on: "2027-01-08", amount: 400, paid_from: "loja", created_at: "2027-01-08T12:00:00Z" }] });
    assert.equal(jan.reinvest.amount, 6928.51, "custo fixo do mês seguinte também sai do reinvestimento");
    // Venda depois de conferir continua somando.
    const sale = P.balances({ balances, sales: [{ time: t("2026-12-21T15:00:00-03:00"), net: 454.77 }], saleCostRates: { "2026-12": 17.5 } });
    assert.equal(sale.store.amount, 4118.21);
});

test("objetivos: o que foi guardado, quanto falta, por mês até a data e ritmo", () => {
    const goals = [
        { id: 1, name: "Máquina", target_amount: 5000, target_date: "2027-05-31" },
        { id: 2, name: "Reserva", target_amount: 1000 },
        { id: 3, name: "Viagem", target_amount: 800, done_on: "2026-11-30" },
        { id: 4, name: "Vitrine", target_amount: 600, target_date: "2026-10-31" },
        { id: 5, name: "Novo", target_amount: 300 }
    ];
    const withdrawals = [
        { kind: "guardado", goal_id: 1, amount: 1000, taken_on: "2026-11-05" },
        { kind: "guardado", goal_id: "1", amount: "500", taken_on: "2026-12-05" },
        { kind: "guardado", goal_id: null, amount: 200, taken_on: "2026-12-06" },
        { kind: "guardado", goal_id: 99, amount: 50, taken_on: "2026-12-06" },     // objetivo apagado
        { kind: "guardado", goal_id: 3, amount: 800, taken_on: "2026-10-01" },
        { kind: "guardado", goal_id: 2, amount: 1000, taken_on: "2026-12-10" },
        { kind: "guardado", goal_id: 4, amount: 100, taken_on: "2026-09-10" },
        { kind: "pessoal", amount: 300, taken_on: "2026-12-01" },
        { kind: "reinvestimento", amount: 900, taken_on: "2026-12-01" }
    ];
    const s = P.goalsSummary(goals, withdrawals, "2026-12-19");
    const [maq, res, via, vit, novo] = s.goals;
    assert.deepEqual([maq.saved, maq.left, maq.share, maq.reached], [1500, 3500, 0.3, false]);
    // dez, jan, fev, mar, abr, mai: 6 meses; 3500 ÷ 6 = 583,33… arredonda para cima.
    assert.deepEqual([maq.monthsLeft, maq.perMonth], [6, 583.34]);
    // 1500 em 2 meses (nov e dez) = 750/mês; faltam 3500 → 5 meses → maio de 2027.
    assert.deepEqual([maq.pace, maq.eta], [750, "2027-05"]);
    assert.deepEqual([res.reached, res.left, res.share, res.perMonth, res.eta], [true, 0, 1, null, null]);
    assert.equal(via.done, true);
    assert.deepEqual([vit.late, vit.perMonth, vit.left], [true, null, 500]);
    assert.deepEqual([novo.saved, novo.pace, novo.eta], [0, null, null]);
    assert.deepEqual(s.open.map(g => g.id), [1, 2, 4, 5]);
    assert.deepEqual(s.done.map(g => g.id), [3]);
    // Guardado agora: objetivos em aberto (1500 + 1000 + 100) + sem objetivo (200 + 50); o da viagem já foi usado.
    assert.deepEqual([s.inGoals, s.loose, s.saved, s.used], [2600, 250, 2850, 800]);
    assert.deepEqual(P.goalsSummary([], [], "2026-12-19"), { goals: [], open: [], done: [], saved: 0, inGoals: 0, loose: 0, used: 0 });
});

test("saldos: Pix devolvido depois de conferir sai do Fica na loja, uma vez só", () => {
    const at = "2026-12-21T16:10:51.043Z", ms = Date.parse, balances = { store: { amount: 3680.94, at } };
    const back = ms("2026-12-22T09:32:00-03:00");
    const refunds = [
        { paid: ms("2026-12-10T15:43:00-03:00"), time: back, net: 247.28 },
        { paid: ms("2026-12-18T19:48:00-03:00"), time: back, net: 244.5 },
        // Devolvido antes de conferir: já estava no valor informado.
        { paid: ms("2026-12-18T19:53:00-03:00"), time: ms("2026-12-18T19:56:00-03:00"), net: 244.5 },
        // Pago e devolvido depois de conferir: a venda nem entrou.
        { paid: ms("2026-12-22T08:00:00-03:00"), time: back, net: 100 }
    ];
    const b = P.balances({ balances, refunds });
    assert.equal(b.store.amount, 3189.16);
    assert.equal(b.store.refunds, 491.78);
    assert.equal(P.balances({ balances }).store.refunds, 0);
});
