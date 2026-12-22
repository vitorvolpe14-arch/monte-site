// Envio automático dos pedidos do site para a Olist (runPendingOlistSync), com Supabase e Olist simulados.
// Caso real (MONTÊ-0111, 18/12/2026): a primeira tentativa deu "Olist API 429" e, antes da nova
// tentativa, a loja passou o pedido para "Em separação". O reenvio só olhava pedidos "paid" e o
// pedido nunca chegou à Olist.
// Rodar: node --test scripts/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

Object.assign(process.env, {
    NODE_ENV: "test",
    SUPABASE_URL: "https://supabase.test",
    SUPABASE_SERVICE_ROLE_KEY: "service-role-test",
    OLIST_TOKEN: "olist-token-test",
    SITE_URL: "https://loja.test",
    PUBLIC_SITE_URL: "https://loja.test"
});

const db = { orders: [] };
const olistPosts = [];

// Só os filtros que o envio automático usa: status (eq / in) e id (eq).
function matches(row, key, value) {
    if (key !== "status" && key !== "id") return true;
    const [op, ...rest] = value.split(".");
    const expected = decodeURIComponent(rest.join("."));
    if (op === "eq") return String(row[key]) === expected;
    if (op === "in") return expected.slice(1, -1).split(",").includes(String(row[key]));
    return true;
}

function json(status, body) {
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function supabase(url, options) {
    const u = new URL(url);
    const table = db[u.pathname.replace("/rest/v1/", "")];
    if (!table) return json(200, []);
    const rows = table.filter(row => [...u.searchParams.entries()].every(([k, v]) => matches(row, k, v)));
    const method = (options.method || "GET").toUpperCase();
    if (method === "PATCH") rows.forEach(row => Object.assign(row, JSON.parse(options.body)));
    return json(200, rows);
}

function olist(url, options) {
    const u = new URL(url);
    const path = u.pathname.replace("/public-api/v3", "");
    const method = (options.method || "GET").toUpperCase();
    if (path === "/pedidos" && method === "POST") {
        olistPosts.push(JSON.parse(options.body));
        return json(200, { id: 900000 + olistPosts.length, numeroPedido: 256 + olistPosts.length });
    }
    if (path === "/pedidos") return json(200, { itens: [] });
    if (path === "/produtos") return json(200, { itens: [{ id: 55, sku: u.searchParams.get("codigo") }] });
    if (path === "/contatos") return json(200, { itens: [{ id: 77, cpfCnpj: "123.456.789-09" }] });
    if (path === "/formas-recebimento") return json(200, { itens: [{ id: 5, nome: "Cartão de crédito" }] });
    return json(404, { mensagem: "não simulado: " + path });
}

const realFetch = globalThis.fetch;
globalThis.fetch = async (input, options = {}) => {
    const url = String(input?.url || input);
    if (url.startsWith("https://supabase.test/")) return supabase(url, options);
    if (url.startsWith("https://api.tiny.com.br/")) return olist(url, options);
    return realFetch(input, options);
};

const { runPendingOlistSync, syncPaidOrderToOlist } = require("../backend/server.js");

const HOUR_AGO = new Date(Date.now() - 60 * 60 * 1000).toISOString();

function stuckOrder(id, status) {
    return {
        id,
        order_code: String(id).padStart(4, "0"),
        order_nsu: "MONTE-1797593798235-teste" + id,
        status,
        approval_status: null,
        payment_method: "credit_card",
        total: 508.05,
        shipping: 15,
        paid_at: HOUR_AGO,
        updated_at: HOUR_AGO,
        customer_name: "Cliente Teste",
        customer_cpf: "12345678909",
        customer_address: { street: "Rua A", number: "1", neighborhood: "Centro", city: "Fortaleza", cep: "60000-000", state: "CE" },
        items: [{ sku: "MUNCH-3", variant_sku: "MUNCH-3", name: "Bag Munique", quantity: 1, price: 519 }],
        olist_order_id: null,
        olist_sync_status: "error",
        olist_sync_error: "Olist API 429"
    };
}

test("pedido que falhou na Olist e já está em separação é reenviado", async () => {
    db.orders = [stuckOrder(124, "processing")];
    olistPosts.length = 0;

    await runPendingOlistSync();

    assert.equal(olistPosts.length, 1, "o pedido deveria ter sido criado na Olist");
    assert.equal(olistPosts[0].ecommerce.numeroPedidoEcommerce, "MONTE-1797593798235-teste124");
    const order = db.orders[0];
    assert.equal(order.olist_sync_status, "completed");
    assert.equal(order.olist_order_id, 900001);
    assert.equal(order.olist_sync_error, null);
    // A loja continua vendo o pedido como "em separação".
    assert.equal(order.status, "processing");
});

test("pedido já enviado ou entregue não é reenviado sozinho (a loja pode ter lançado à mão)", async () => {
    db.orders = [stuckOrder(201, "shipped"), stuckOrder(202, "delivered")];
    olistPosts.length = 0;

    await runPendingOlistSync();

    assert.equal(olistPosts.length, 0);
    assert.deepEqual(db.orders.map(o => o.olist_sync_status), ["error", "error"]);
});

test("pedido entregue que falhou: só vai para a Olist quando a loja manda", async () => {
    db.orders = [stuckOrder(203, "delivered")];
    db.olist_sales = [];
    olistPosts.length = 0;

    await assert.rejects(syncPaidOrderToOlist(db.orders[0]), /OLIST_ORDER_NOT_PAID/);
    assert.equal(olistPosts.length, 0);

    await syncPaidOrderToOlist(db.orders[0], { late: true });
    assert.equal(olistPosts.length, 1);
    assert.equal(db.orders[0].olist_sync_status, "completed");
    assert.equal(db.orders[0].status, "delivered");

    // Já está na Olist: mandar de novo não cria outro.
    await assert.rejects(syncPaidOrderToOlist(db.orders[0], { late: true }), /OLIST_ORDER_NOT_PAID/);
    assert.equal(olistPosts.length, 1);
});

test("pedido entregue com uma venda igual lançada à mão na Olist não é lançado de novo", async () => {
    db.orders = [stuckOrder(204, "delivered")];
    db.olist_sales = [{ numero: 175, total: 508.05 }];
    olistPosts.length = 0;

    await assert.rejects(syncPaidOrderToOlist(db.orders[0], { late: true }), /nº 175/);
    assert.equal(olistPosts.length, 0);
});
