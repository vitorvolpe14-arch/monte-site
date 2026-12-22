// Conferência dos custos que o painel manda ao servidor (backend/costs.js).
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const C = require("../backend/costs.js");
const PID = "026df496-6f94-44d8-8a91-39f1bae6ea2a";

test("preço de custo da bolsa", () => {
    assert.deepEqual(C.sanitizeProductCost({ cost_price: 180.456 }), { value: { cost_price: 180.46 } });
    assert.deepEqual(C.sanitizeProductCost({ cost_price: "99.9" }), { value: { cost_price: 99.9 } });
    assert.deepEqual(C.sanitizeProductCost({ cost_price: "" }), { value: null });
    assert.deepEqual(C.sanitizeProductCost({}), { value: null });
    assert.ok(C.sanitizeProductCost({ cost_price: -1 }).error);
    assert.ok(C.sanitizeProductCost({ cost_price: "abc" }).error);
});

const VID = "9f1c2d3e-4b5a-4c6d-8e7f-0a1b2c3d4e5f";

test("reposição válida (pedido feito)", () => {
    const r = C.sanitizeRestock({
        purchased_on: "2026-12-18", status: "planned", supplier: "  Fornecedor   SP ",
        items: [{ product_id: PID, variant_id: VID, color: " Preta ", name: "Bag Escócia", quantity: 2, unit_cost: "180" }, { name: "Bolsa nova", quantity: 1, unit_cost: 150 }],
        discount_percent: "10", freight: 40, kit_unit_cost: 12.5, notes: "pagar no Pix", extra: "ignorado"
    });
    assert.deepEqual(r.value, {
        purchased_on: "2026-12-18", status: "planned", supplier: "",
        items: [
            { product_id: PID, variant_id: VID, color: "Preta", name: "Bag Escócia", quantity: 2, unit_cost: 180 },
            { product_id: null, variant_id: null, color: "", name: "Bolsa nova", quantity: 1, unit_cost: 150, sale_price: null, sku: "" }
        ],
        discount: 51, discount_percent: 10, freight: 40, kit_unit_cost: 12.5, notes: "pagar no Pix"
    });
});

test("reposição recebida pede a cor e, na bolsa nova, o preço de venda", () => {
    const base = { purchased_on: "2026-12-18", status: "bought" };
    assert.match(C.sanitizeRestock({ ...base, items: [{ product_id: PID, name: "Bag Escócia", quantity: 1, unit_cost: 180 }] }).error, /cor/);
    assert.match(C.sanitizeRestock({ ...base, items: [{ name: "Bolsa nova", quantity: 1, unit_cost: 150 }] }).error, /preço de venda/);
    const ok = C.sanitizeRestock({ ...base, items: [{ name: "Bolsa nova", color: "Caramelo", sale_price: "399,90".replace(",", "."), sku: "BN-01", quantity: 3, unit_cost: 150 }] });
    assert.equal(ok.value.items[0].sale_price, 399.9);
    assert.equal(ok.value.items[0].sku, "BN-01");
    assert.match(C.sanitizeRestock({ ...base, items: [{ name: "Bolsa nova", sale_price: 399, sku: "BN 01", quantity: 1, unit_cost: 150 }] }).error, /SKU/);
    // pedido feito ainda não precisa de cor nem de preço de venda
    assert.ok(C.sanitizeRestock({ ...base, status: "planned", items: [{ product_id: PID, name: "Bag Escócia", quantity: 1, unit_cost: 180 }, { name: "Bolsa nova", quantity: 1, unit_cost: 150 }] }).value);
});

test("reposição inválida diz o que falta", () => {
    const base = { purchased_on: "2026-12-18", status: "planned", items: [{ name: "A", quantity: 1, unit_cost: 100 }] };
    assert.ok(C.sanitizeRestock({ ...base, purchased_on: "2026-02-30" }).error);
    assert.ok(C.sanitizeRestock({ ...base, status: "x" }).error);
    assert.ok(C.sanitizeRestock({ ...base, items: [] }).error);
    assert.match(C.sanitizeRestock({ ...base, items: [{ name: "", quantity: 1, unit_cost: 1 }] }).error, /Linha 1/);
    assert.match(C.sanitizeRestock({ ...base, items: [{ name: "A", quantity: 0, unit_cost: 1 }] }).error, /quantidade/);
    assert.match(C.sanitizeRestock({ ...base, items: [{ name: "A", quantity: 1.5, unit_cost: 1 }] }).error, /quantidade/);
    assert.match(C.sanitizeRestock({ ...base, items: [{ name: "A", quantity: 1 }] }).error, /preço de custo/);
    assert.match(C.sanitizeRestock({ ...base, items: [{ product_id: "1;drop", name: "A", quantity: 1, unit_cost: 1 }] }).error, /inválida/);
    assert.match(C.sanitizeRestock({ ...base, discount_percent: "101" }).error, /desconto/i);
    assert.match(C.sanitizeRestock({ ...base, discount: 101 }).error, /desconto/i);
    assert.ok(C.sanitizeRestock({ ...base, freight: -5 }).error);
});

test("depois da entrada no estoque, as bolsas não mudam", () => {
    const a = [{ product_id: PID, variant_id: VID, name: "Bag Escócia", quantity: 2, unit_cost: 180 }];
    assert.ok(C.sameRestockItems(a, [{ ...a[0], unit_cost: 175 }]), "preço pode mudar");
    assert.ok(!C.sameRestockItems(a, [{ ...a[0], quantity: 3 }]));
    assert.ok(!C.sameRestockItems(a, [{ ...a[0], variant_id: PID }]));
    assert.ok(!C.sameRestockItems(a, a.concat(a)));
    const bag = [{ product_id: null, name: "Bolsa nova", quantity: 1, unit_cost: 90, sku: "NOVA-1", color: "Preta" }];
    assert.ok(!C.sameRestockItems(bag, [{ ...bag[0], sku: "NOVA-2" }]), "SKU da bolsa nova não muda");
    assert.ok(!C.sameRestockItems(bag, [{ ...bag[0], color: "Café" }]), "cor da bolsa nova não muda");
    assert.ok(!C.stockStarted({ stock_log: [] }));
    assert.ok(C.stockStarted({ stock_log: [{ i: 0, status: "manual" }] }));
});

test("entrada no estoque: o que falta e o que vai para a Olist", () => {
    const row = { items: [{}, {}, {}], stock_log: [{ i: 0, status: "ok" }, { i: 1, status: "error" }] };
    assert.deepEqual(C.receivePending(row), [2]);
    assert.deepEqual(C.receivePending(row, { retry: true }), [1, 2]);
    assert.deepEqual(C.receivePending({ items: [{}, {}], stock_log: [{ i: 0, status: "part", site: "ok" }, { i: 1, status: "manual" }] }), [0], "parada no meio continua; manual não");
    const settled = C.settleInterrupted([{ i: 0, status: "doing", site: "ok", olist: "" }, { i: 1, status: "ok" }]);
    assert.equal(settled[0].status, "error");
    assert.equal(settled[0].site, "ok");
    assert.equal(settled[0].olist, "unknown");
    assert.match(settled[0].msg, /Confira o estoque/);
    assert.deepEqual(settled[1], { i: 1, status: "ok" });
    assert.equal(C.newBagVariantSku("ONIX-1", "Café com leite"), "ONIX-1-CAFECOMLEITE");
    assert.equal(C.newBagVariantSku("ONIX-1", ""), "ONIX-1");
    assert.deepEqual(C.olistStockEntryBody({ quantity: 3, unitCost: 187.333, restockId: 12 }),
        { tipo: "E", quantidade: 3, precoUnitario: 187.33, observacoes: "Reposição recebida no painel da MONTÊ (nº 12)" });
    assert.equal(C.newBagSku({ name: "Bolsa Ônix Média", color: "Café" }, 12, 0), "BOLSAONIXMEDIA-CAFE-R12");
    assert.equal(C.newBagSku({ name: "" }, 7, 2), "BOLSA-R7-3");
    const simple = C.olistNewProductBody({ name: "Bolsa Ônix", sku: "ONIX-1", salePrice: 399.9, unitCost: 160.5, quantity: 4 });
    assert.deepEqual(simple, { sku: "ONIX-1", descricao: "Bolsa Ônix", tipo: "S", unidade: "UN", precos: { preco: 399.9, precoCusto: 160.5 }, estoque: { controlar: true, inicial: 4 } });
    const withColor = C.olistNewProductBody({ name: "Bolsa Ônix", sku: "ONIX-1", color: "Café", salePrice: 399.9, unitCost: 160.5, quantity: 4 });
    assert.equal(withColor.tipo, "V");
    assert.deepEqual(withColor.grade, ["Cor"]);
    assert.deepEqual(withColor.variacoes, [{ sku: "ONIX-1-CAFE", precos: { preco: 399.9 }, estoque: { inicial: 4 }, grade: [{ chave: "Cor", valor: "Café" }] }]);
    assert.equal(withColor.estoque.inicial, 0);
    assert.equal(C.olistErrorText({ status: 400, data: { mensagem: "Dados inválidos", detalhes: [{ campo: "sku", mensagem: "já existe" }] } }), "Dados inválidos · sku: já existe");
    assert.equal(C.olistErrorText({ status: 503 }), "Olist respondeu 503");
});

test("custo operacional", () => {
    assert.deepEqual(C.sanitizeOperatingCost({ spent_on: "2026-12-10", category: "motoboy", description: " Entrega  Aldeota ", amount: "25.5" }),
        { value: { spent_on: "2026-12-10", category: "motoboy", description: "Entrega Aldeota", amount: 25.5, paid_from: "loja" } });
    // sem tipo: o painel não pede mais
    assert.deepEqual(C.sanitizeOperatingCost({ spent_on: "2026-12-10", amount: "300" }),
        { value: { spent_on: "2026-12-10", category: null, description: "", amount: 300, paid_from: "loja" } });
    // pago com o reinvestimento (o dinheiro já retirado no dia 15)
    assert.equal(C.sanitizeOperatingCost({ spent_on: "2026-12-10", amount: 50, paid_from: "reinvestimento" }).value.paid_from, "reinvestimento");
    assert.equal(C.sanitizeOperatingCost({ spent_on: "2026-12-10", amount: 450, description: "3 bolsas para influenciadoras", paid_from: "marketing" }).value.paid_from, "marketing");
    assert.equal(C.sanitizeOperatingCost({ spent_on: "2026-12-10", amount: 80, description: "conserto da alça", paid_from: "reserva" }).value.paid_from, "reserva");
    assert.ok(C.sanitizeOperatingCost({ spent_on: "2026-12-10", amount: 50, paid_from: "cartao" }).error);
    assert.ok(C.sanitizeOperatingCost({ spent_on: "2026-12-10", category: "festa", amount: 10 }).error);
    assert.ok(C.sanitizeOperatingCost({ spent_on: "2026-12-10", category: "linha", amount: 0 }).error);
    assert.ok(C.sanitizeOperatingCost({ spent_on: "ontem", category: "linha", amount: 5 }).error);
});

test("retirada para reinvestir, guardar ou pessoal", () => {
    assert.deepEqual(C.sanitizeWithdrawal({ taken_on: "2026-12-18", kind: "guardado", description: "  Reserva  de emergência ", amount: "500" }),
        { value: { taken_on: "2026-12-18", kind: "guardado", description: "Reserva de emergência", amount: 500, goal_id: null } });
    assert.equal(C.sanitizeWithdrawal({ taken_on: "2026-12-18", kind: "reinvestimento", amount: 1200.456 }).value.amount, 1200.46);
    assert.deepEqual(C.sanitizeWithdrawal({ taken_on: "2026-12-18", kind: "pessoal", amount: 10 }).value, { taken_on: "2026-12-18", kind: "pessoal", description: "", amount: 10, goal_id: null });
    assert.ok(C.sanitizeWithdrawal({ taken_on: "2026-12-18", kind: "festa", amount: 10 }).error);
    // Objetivo: só no dinheiro guardado.
    assert.equal(C.sanitizeWithdrawal({ taken_on: "2026-12-18", kind: "guardado", amount: 10, goal_id: "7" }).value.goal_id, 7);
    assert.equal(C.sanitizeWithdrawal({ taken_on: "2026-12-18", kind: "guardado", amount: 10, goal_id: "" }).value.goal_id, null);
    assert.equal(C.sanitizeWithdrawal({ taken_on: "2026-12-18", kind: "pessoal", amount: 10, goal_id: 7 }).value.goal_id, null);
    assert.ok(C.sanitizeWithdrawal({ taken_on: "2026-12-18", kind: "guardado", amount: 10, goal_id: "7;drop" }).error);
    assert.ok(C.sanitizeWithdrawal({ taken_on: "2026-12-18", kind: "guardado", amount: 0 }).error);
    assert.ok(C.sanitizeWithdrawal({ taken_on: "2026-02-30", kind: "guardado", amount: 10 }).error);
    assert.ok(C.sanitizeWithdrawal({ taken_on: "2026-12-18", kind: "guardado", amount: 2000000 }).error);
});

test("objetivo do dinheiro guardado", () => {
    assert.deepEqual(C.sanitizeSavingsGoal({ name: "  Máquina   de costura ", target_amount: "4500.5", target_date: "2027-06-30" }),
        { value: { name: "Máquina de costura", target_amount: 4500.5, target_date: "2027-06-30", done_on: null } });
    assert.deepEqual(C.sanitizeSavingsGoal({ name: "Reserva", target_amount: 2000, target_date: "", done_on: "2026-12-19" }).value,
        { name: "Reserva", target_amount: 2000, target_date: null, done_on: "2026-12-19" });
    assert.equal(C.sanitizeSavingsGoal({ name: "x".repeat(80), target_amount: 10 }).value.name.length, 60);
    assert.ok(C.sanitizeSavingsGoal({ name: "  ", target_amount: 10 }).error);
    assert.ok(C.sanitizeSavingsGoal({ name: "Viagem", target_amount: 0 }).error);
    assert.ok(C.sanitizeSavingsGoal({ name: "Viagem", target_amount: 20000000 }).error);
    assert.ok(C.sanitizeSavingsGoal({ name: "Viagem", target_amount: 10, target_date: "2027-02-30" }).error);
    assert.ok(C.sanitizeSavingsGoal({ name: "Viagem", target_amount: 10, done_on: "amanhã" }).error);
});

test("id das linhas", () => {
    assert.equal(C.rowId("12"), "12");
    assert.equal(C.rowId("0"), null);
    assert.equal(C.rowId("1 or 1=1"), null);
});

test("custo por venda: guardado por mês, vale até mudar", () => {
    assert.equal(C.SALE_COST_KEY, "sale_cost");
    assert.deepEqual(C.normalizeSaleCost(null), { rates: {} });
    assert.deepEqual(C.normalizeSaleCost({ rates: { "2026-12": "15.5", "2027-01": 0, "2026-13": 9, "x": 4, "2026-11": -1, "2026-10": 5000 } }), { rates: { "2026-12": 15.5, "2027-01": 0 } });
    assert.deepEqual(C.applySaleCost(null, { month: "2026-12", amount: "15,90" }), { value: { rates: { "2026-12": 15.9 } } });
    assert.deepEqual(C.applySaleCost({ rates: { "2026-11": 12 } }, { month: "2026-12", amount: 15 }).value, { rates: { "2026-11": 12, "2026-12": 15 } });
    // Vazio tira o valor do mês; zero fica guardado (desse mês em diante não há custo).
    assert.deepEqual(C.applySaleCost({ rates: { "2026-11": 12, "2026-12": 15 } }, { month: "2026-12", amount: "" }).value, { rates: { "2026-11": 12 } });
    assert.deepEqual(C.applySaleCost(null, { month: "2026-12", amount: 0 }).value, { rates: { "2026-12": 0 } });
    assert.ok(C.applySaleCost(null, { month: "2026-12", amount: "abc" }).error);
    assert.ok(C.applySaleCost(null, { month: "2026-12", amount: 1500 }).error);
    assert.ok(C.applySaleCost(null, { month: "2026-12", amount: -3 }).error);
    assert.ok(C.applySaleCost(null, { month: "dez", amount: 10 }).error);
});

test("saldos conferidos: fica na loja e reinvestimento", () => {
    assert.equal(C.BALANCES_KEY, "cash_balances");
    assert.deepEqual(C.normalizeBalances(null), {});
    const now = new Date("2026-12-20T02:10:00Z");
    const r = C.applyBalances(null, { store: "2363,22", reinvest: 5244.51 }, now);
    assert.deepEqual(r.value, { store: { amount: 2363.22, at: "2026-12-20T02:10:00.000Z" }, reinvest: { amount: 5244.51, at: "2026-12-20T02:10:00.000Z" } });
    // Só um dos dois: o outro fica como estava.
    const later = new Date("2026-12-22T15:00:00Z");
    assert.deepEqual(C.applyBalances(r.value, { store: 100 }, later).value, { store: { amount: 100, at: "2026-12-22T15:00:00.000Z" }, reinvest: r.value.reinvest });
    assert.ok(C.applyBalances(null, {}, now).error);
    assert.ok(C.applyBalances(null, { store: "abc" }, now).error);
    assert.ok(C.applyBalances(null, { reinvest: -5 }, now).error);
    // O que está guardado, limpo.
    assert.deepEqual(C.normalizeBalances({ store: { amount: "10", at: "x" }, reinvest: { amount: 3, at: "2026-12-20T02:10:00Z" } }), { reinvest: { amount: 3, at: "2026-12-20T02:10:00.000Z" } });
});
