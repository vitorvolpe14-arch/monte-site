// Venda excluída na Olist (syncOlistSales), com Supabase e Olist simulados.
// Caso real (22/12/2026): a loja devolveu o Pix da venda nº 260 e excluiu a venda na Olist. A lista da
// Olist deixou de trazer a 260, mas o painel continuou com ela como venda faturada.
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

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
let rows, kv, listed, details, asked;

function supabase(url, options) {
    const u = new URL(url), table = u.pathname.replace("/rest/v1/", ""), method = (options.method || "GET").toUpperCase();
    if (table === "kv_store_48db9b7e") {
        if (method === "POST") { const r = JSON.parse(options.body); kv[r.key] = r.value; return json(200, []); }
        const key = (u.searchParams.get("key") || "").replace("eq.", "");
        return json(200, kv[key] ? [{ key, value: kv[key] }] : []);
    }
    if (table !== "olist_sales") return json(200, []);
    if (method === "POST") {
        JSON.parse(options.body).forEach(r => { const old = rows.find(x => x.id === r.id); if (old) Object.assign(old, r); else rows.push({ detail_at: null, ...r }); });
        return json(200, []);
    }
    const test1 = (row, k, v) => {
        const [op, ...rest] = v.split("."), x = rest.join(".");
        if (op === "eq") return String(row[k]) === x;
        if (op === "is") return row[k] === null || row[k] === undefined;
        if (op === "gte") return row[k] >= Number(x);
        if (op === "lte") return row[k] <= Number(x);
        if (op === "in") return x.slice(1, -1).split(",").includes(String(row[k]));
        throw new Error("filtro não simulado: " + v);
    };
    return json(200, rows.filter(r => [...u.searchParams].every(([k, v]) => ["select", "order", "limit"].includes(k) || test1(r, k, v))));
}
function olist(url) {
    const path = new URL(url).pathname.replace("/public-api/v3", "");
    if (path === "/pedidos") return json(200, { itens: listed, paginacao: { total: listed.length } });
    const id = Number(path.replace("/pedidos/", ""));
    asked.push(id);
    const d = details[id];
    return d ? json(d.status || 200, d) : json(404, { mensagem: "Pedido não encontrado" });
}
globalThis.fetch = async (input, options = {}) => {
    const url = String(input?.url || input);
    if (url.startsWith("https://supabase.test/")) return supabase(url, options);
    if (url.startsWith("https://api.tiny.com.br/")) return olist(url);
    throw new Error("chamada não simulada: " + url);
};
const { syncOlistSales } = require("../backend/server.js");
const { olistPageRange } = require("../backend/olist-sales.js");

const order = n => ({ id: 1000 + n, numeroPedido: n, dataCriacao: "2026-12-18", situacao: 1, valor: "479.55" });
const stored = (n, extra) => ({ id: 1000 + n, numero: n, data: "2026-12-18", situacao: 1, total: 479.55, from_site: false, detail_at: "2026-12-18T20:00:00Z", ...extra });
function reset() {
    kv = { olist_sales_sync: { full_at: Date.now(), cursor: null } };
    rows = [stored(200), stored(258), stored(259), stored(260), stored(261), stored(262)];
    listed = [262, 261, 259, 258].map(order);
    details = {}; asked = [];
}
const situacao = n => rows.find(r => r.numero === n).situacao;

test("venda excluída na Olist deixa de contar", async () => {
    reset();
    await syncOlistSales({ calls: 40, fresh: true });
    assert.deepEqual(asked, [1260], "só pergunta pela que sumiu no meio da lista (a 200 é de outra página)");
    assert.equal(situacao(260), 2);
    assert.deepEqual([200, 258, 259, 261, 262].map(situacao), [1, 1, 1, 1, 1]);
    asked = [];
    await syncOlistSales({ calls: 40, fresh: true });
    assert.deepEqual(asked, [], "não pergunta de novo");
});

test("a venda mais nova excluída também", async () => {
    reset();
    listed = [261, 260, 259, 258].map(order);
    await syncOlistSales({ calls: 40, fresh: true });
    assert.equal(situacao(262), 2);
});

test("fora da lista, mas ainda na Olist: continua contando, com a situação de lá", async () => {
    reset();
    details[1260] = { id: 1260, situacao: 5 };
    await syncOlistSales({ calls: 40, fresh: true });
    assert.equal(situacao(260), 5);
});

test("falha da Olist na conferência não tira a venda nem para a leitura", async () => {
    reset();
    details[1260] = { status: 500, mensagem: "erro interno" };
    await syncOlistSales({ calls: 40, fresh: true });
    assert.equal(situacao(260), 1);
    assert.equal(kv.olist_sales_sync.last_error, null);
});

test("a lista vazia não tira venda nenhuma", async () => {
    reset();
    listed = [];
    await syncOlistSales({ calls: 40, fresh: true });
    assert.deepEqual(asked, []);
    assert.deepEqual(rows.map(r => r.situacao), [1, 1, 1, 1, 1, 1]);
});

test("se a venda voltar para a lista, volta a contar", async () => {
    reset();
    await syncOlistSales({ calls: 40, fresh: true });
    listed = [262, 261, 260, 259, 258].map(order);
    await syncOlistSales({ calls: 40, fresh: true });
    assert.equal(situacao(260), 1);
});

test("faixa de pedidos coberta pela página lida", () => {
    assert.equal(olistPageRange([], true), null);
    assert.deepEqual(olistPageRange([{ id: 9 }, { id: 5 }], true), { from: 5, to: null });
    assert.deepEqual(olistPageRange([{ id: 9 }, { id: 5 }], false), { from: 5, to: 9 });
});
