// Testes das vendas do site que a Olist ainda não baixou (backend/olist-stock-waiting.js).
// Rodar: node --test scripts/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { olistWaitingSales } = require("../backend/olist-stock-waiting.js");

test("sem venda do site aguardando, nada a descontar", () => {
    assert.equal(olistWaitingSales({ sold: 0, available: 3, reserved: 0, prev: { olist: 3, sold: 1, pend: 1 } }), 0);
});

test("sem conferência anterior: desconta a venda, menos o reservado (como antes)", () => {
    assert.equal(olistWaitingSales({ sold: 1, available: 2, reserved: 0, prev: null }), 1);
    assert.equal(olistWaitingSales({ sold: 2, available: 2, reserved: 1, prev: null }), 1);
    assert.equal(olistWaitingSales({ sold: 1, available: 2, reserved: 3, prev: null }), 0);
    // Conferência no formato antigo (sem "sold") ou que deu erro (sem "olist").
    assert.equal(olistWaitingSales({ sold: 1, available: 1, reserved: 0, prev: { olist: 1, pend: 1 } }), 1);
    assert.equal(olistWaitingSales({ sold: 1, available: 1, reserved: 0, prev: { olist: null, sold: 1, pend: 0 } }), 1);
});

test("venda nova que a Olist ainda não baixou: desconta", () => {
    assert.equal(olistWaitingSales({ sold: 1, available: 2, reserved: 0, prev: { olist: 2, sold: 0, pend: 0 } }), 1);
});

test("Bag Cambridge caramelo: a Olist já baixou a venda (2 → 1), o site não desconta de novo", () => {
    assert.equal(olistWaitingSales({ sold: 1, available: 1, reserved: 0, prev: { olist: 2, sold: 0, pend: 0 } }), 0);
});

test("a Olist baixa depois: para de descontar na conferência seguinte", () => {
    assert.equal(olistWaitingSales({ sold: 1, available: 1, reserved: 0, prev: { olist: 2, sold: 1, pend: 1 } }), 0);
});

test("venda já baixada na Olist continua baixada nas conferências seguintes", () => {
    assert.equal(olistWaitingSales({ sold: 1, available: 1, reserved: 0, prev: { olist: 1, sold: 1, pend: 0 } }), 0);
});

test("reposição na Olist não conta como venda baixada", () => {
    assert.equal(olistWaitingSales({ sold: 1, available: 5, reserved: 0, prev: { olist: 2, sold: 1, pend: 1 } }), 1);
});

test("duas vendas e a Olist baixou uma", () => {
    assert.equal(olistWaitingSales({ sold: 2, available: 2, reserved: 0, prev: { olist: 3, sold: 0, pend: 0 } }), 1);
    assert.equal(olistWaitingSales({ sold: 2, available: 1, reserved: 0, prev: { olist: 2, sold: 2, pend: 1 } }), 0);
});

test("venda nova quando outra já estava baixada", () => {
    assert.equal(olistWaitingSales({ sold: 2, available: 1, reserved: 0, prev: { olist: 1, sold: 1, pend: 0 } }), 1);
});

test("pedido enviado sai da lista e leva a parte dele", () => {
    assert.equal(olistWaitingSales({ sold: 1, available: 3, reserved: 0, prev: { olist: 3, sold: 2, pend: 2 } }), 1);
    assert.equal(olistWaitingSales({ sold: 0, available: 1, reserved: 0, prev: { olist: 1, sold: 1, pend: 1 } }), 0);
});

test("reservado na Olist é venda registrada lá (nunca desconta mais que vendido − reservado)", () => {
    assert.equal(olistWaitingSales({ sold: 1, available: 2, reserved: 1, prev: { olist: 2, sold: 1, pend: 1 } }), 0);
});

test("nunca negativo nem maior que o vendido", () => {
    assert.equal(olistWaitingSales({ sold: 1, available: 0, reserved: 0, prev: { olist: 5, sold: 0, pend: 0 } }), 0);
    assert.equal(olistWaitingSales({ sold: 1, available: 2, reserved: 0, prev: { olist: 2, sold: 1, pend: 4 } }), 1);
});

// ---- Venda do site fora da Olist (Bag Paris vinho, pedidos 0104 e 0107, dez/2026) ----
const { siteSaleKind } = require("../backend/olist-stock-waiting.js");
const NOW = Date.parse("2026-12-12T12:44:00Z");
const order = extra => ({ status: "paid", stock_decremented: true, created_at: "2026-12-12T01:49:12Z", olist_order_id: 375000000, olist_synced_at: "2026-12-12T01:55:00Z", ...extra });

test("pedido pago ou em preparação dos últimos dias: aguarda a Olist (como antes)", () => {
    assert.equal(siteSaleKind(order({ status: "paid" }), NOW), "waiting");
    assert.equal(siteSaleKind(order({ status: "processing" }), NOW), "waiting");
});

test("pedido entregue que chegou à Olist há tempo: não entra na conta (como antes)", () => {
    assert.equal(siteSaleKind(order({ status: "delivered" }), NOW), null);
    assert.equal(siteSaleKind(order({ status: "shipped" }), NOW), null);
});

test("pedido 0104: entregue sem ter chegado à Olist continua descontado", () => {
    const o = order({ status: "delivered", olist_order_id: null, olist_synced_at: null });
    assert.equal(siteSaleKind(o, NOW), "unsent");
    assert.equal(siteSaleKind({ ...o, status: "processing" }, NOW), "unsent");
    // A Olist ainda conta 1 vinho: o site fica com 0.
    const notSent = 1;
    const waiting = olistWaitingSales({ sold: 0, available: 1, reserved: 0, prev: { olist: 1, sold: 1, pend: 1 } });
    assert.equal(Math.max(0, 1 - waiting - notSent), 0);
});

test("pedido fora da Olist conta até 30 dias", () => {
    const o = order({ status: "delivered", olist_order_id: null, created_at: "2026-11-01T00:00:00Z" });
    assert.equal(siteSaleKind(o, NOW), null);
    assert.equal(siteSaleKind({ ...o, created_at: "2026-11-20T00:00:00Z" }, NOW), "unsent");
});

test("pedido entregue que acabou de chegar à Olist: aguarda ela baixar a peça", () => {
    const o = order({ status: "delivered", olist_synced_at: "2026-12-12T12:00:00Z" });
    assert.equal(siteSaleKind(o, NOW), "waiting");
    // Na conferência seguinte é venda nova; a Olist ainda não baixou: desconta.
    assert.equal(olistWaitingSales({ sold: 1, available: 1, reserved: 0, prev: { olist: 1, sold: 0, pend: 0 } }), 1);
    // A Olist baixou (1 → 0): para de descontar.
    assert.equal(olistWaitingSales({ sold: 1, available: 0, reserved: 0, prev: { olist: 1, sold: 1, pend: 1 } }), 0);
});

test("pedido sem baixa no site, expirado ou cancelado não entra", () => {
    assert.equal(siteSaleKind(order({ stock_decremented: false }), NOW), null);
    assert.equal(siteSaleKind(order({ status: "expired", olist_order_id: null }), NOW), null);
    assert.equal(siteSaleKind(order({ status: "cancelled", olist_order_id: null }), NOW), null);
    assert.equal(siteSaleKind(null, NOW), null);
});
