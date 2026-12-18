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

test("reposição válida", () => {
    const r = C.sanitizeRestock({
        purchased_on: "2026-12-18", status: "planned", supplier: "  Fornecedor   SP ",
        items: [{ product_id: PID, name: "Bag Escócia", quantity: 2, unit_cost: "180" }, { name: "Bolsa nova", quantity: 1, unit_cost: 150 }],
        discount: 51, freight: 40, kit_unit_cost: 12.5, notes: "pagar no Pix", extra: "ignorado"
    });
    assert.deepEqual(r.value, {
        purchased_on: "2026-12-18", status: "planned", supplier: "Fornecedor SP",
        items: [{ product_id: PID, name: "Bag Escócia", quantity: 2, unit_cost: 180 }, { product_id: null, name: "Bolsa nova", quantity: 1, unit_cost: 150 }],
        discount: 51, freight: 40, kit_unit_cost: 12.5, notes: "pagar no Pix"
    });
});

test("reposição inválida diz o que falta", () => {
    const base = { purchased_on: "2026-12-18", status: "bought", items: [{ name: "A", quantity: 1, unit_cost: 100 }] };
    assert.ok(C.sanitizeRestock({ ...base, purchased_on: "2026-02-30" }).error);
    assert.ok(C.sanitizeRestock({ ...base, status: "x" }).error);
    assert.ok(C.sanitizeRestock({ ...base, items: [] }).error);
    assert.match(C.sanitizeRestock({ ...base, items: [{ name: "", quantity: 1, unit_cost: 1 }] }).error, /Linha 1/);
    assert.match(C.sanitizeRestock({ ...base, items: [{ name: "A", quantity: 0, unit_cost: 1 }] }).error, /quantidade/);
    assert.match(C.sanitizeRestock({ ...base, items: [{ name: "A", quantity: 1.5, unit_cost: 1 }] }).error, /quantidade/);
    assert.match(C.sanitizeRestock({ ...base, items: [{ name: "A", quantity: 1 }] }).error, /preço de custo/);
    assert.match(C.sanitizeRestock({ ...base, items: [{ product_id: "1;drop", name: "A", quantity: 1, unit_cost: 1 }] }).error, /inválida/);
    assert.match(C.sanitizeRestock({ ...base, discount: 101 }).error, /desconto/i);
    assert.ok(C.sanitizeRestock({ ...base, freight: -5 }).error);
});

test("custo operacional", () => {
    assert.deepEqual(C.sanitizeOperatingCost({ spent_on: "2026-12-10", category: "motoboy", description: " Entrega  Aldeota ", amount: "25.5" }),
        { value: { spent_on: "2026-12-10", category: "motoboy", description: "Entrega Aldeota", amount: 25.5 } });
    assert.ok(C.sanitizeOperatingCost({ spent_on: "2026-12-10", category: "festa", amount: 10 }).error);
    assert.ok(C.sanitizeOperatingCost({ spent_on: "2026-12-10", category: "linha", amount: 0 }).error);
    assert.ok(C.sanitizeOperatingCost({ spent_on: "ontem", category: "linha", amount: 5 }).error);
});

test("retirada para reinvestir ou guardar", () => {
    assert.deepEqual(C.sanitizeWithdrawal({ taken_on: "2026-12-18", kind: "guardado", description: "  Reserva  de emergência ", amount: "500" }),
        { value: { taken_on: "2026-12-18", kind: "guardado", description: "Reserva de emergência", amount: 500 } });
    assert.equal(C.sanitizeWithdrawal({ taken_on: "2026-12-18", kind: "reinvestimento", amount: 1200.456 }).value.amount, 1200.46);
    assert.ok(C.sanitizeWithdrawal({ taken_on: "2026-12-18", kind: "pessoal", amount: 10 }).error);
    assert.ok(C.sanitizeWithdrawal({ taken_on: "2026-12-18", kind: "guardado", amount: 0 }).error);
    assert.ok(C.sanitizeWithdrawal({ taken_on: "2026-02-30", kind: "guardado", amount: 10 }).error);
    assert.ok(C.sanitizeWithdrawal({ taken_on: "2026-12-18", kind: "guardado", amount: 2000000 }).error);
});

test("id das linhas", () => {
    assert.equal(C.rowId("12"), "12");
    assert.equal(C.rowId("0"), null);
    assert.equal(C.rowId("1 or 1=1"), null);
});
