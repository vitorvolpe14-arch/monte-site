// O vale-presente saiu do site: sem seção, links nem página de compra, e o servidor não vende.
// Rodar: node --test scripts/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
Object.assign(process.env, {
    NODE_ENV: "test", SUPABASE_URL: "https://supabase.test", SUPABASE_SERVICE_ROLE_KEY: "service-role-test",
    INFINITEPAY_HANDLE: "monte-teste", SITE_URL: "https://loja.test", PUBLIC_SITE_URL: "https://loja.test"
});
delete process.env.GIFT_CARD_SALES_OPEN;
const root = new URL("../", import.meta.url);
const calls = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, options = {}) => {
    const url = String(input?.url || input);
    if (url.startsWith("http://127.0.0.1:")) return realFetch(input, options);
    calls.push((options.method || "GET") + " " + url);
    return new Response("[]", { status: 200, headers: { "Content-Type": "application/json" } });
};

test("nenhuma página, estilo ou foto do vale-presente no site", () => {
    const pages = readdirSync(root).filter(name => /\.(html|css|js|xml|txt)$/.test(name));
    for (const name of pages) {
        assert.doesNotMatch(readFileSync(new URL(name, root), "utf8"), /vale-presente|gift-showcase/i, name);
        assert.doesNotMatch(name, /^vale-presente/);
    }
    assert.deepEqual(readdirSync(new URL("assets/", root)).filter(name => name.startsWith("vale-presente")), []);
    assert.ok(existsSync(new URL("index.html", root)));
});

test("endereço antigo leva para a loja e a compra está fechada", async () => {
    const loaded = require("../backend/server.js");
    const server = (loaded?.app || loaded).listen(0);
    await new Promise(resolve => server.once("listening", resolve));
    const base = "http://127.0.0.1:" + server.address().port;
    try {
        for (const path of ["/vale-presente", "/vale-presente/", "/vale-presente.html", "/vale-presente?utm_source=instagram"]) {
            const res = await realFetch(base + path, { redirect: "manual" });
            assert.deepEqual([res.status, res.headers.get("location")], [302, "/"], path);
        }
        const sale = await realFetch(base + "/api/vale-presente/checkout", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ amount: 350, message: "", buyer: { name: "Ana Souza", email: "ana@exemplo.com", phone: "(85) 99999-1234" }, recipient: { name: "Bia Lima" } })
        });
        assert.equal(sale.status, 410);
        assert.match((await sale.json()).message, /não está mais à venda/);
        assert.ok(!calls.some(c => /gift_cards|infinitepay/.test(c)), "não cria vale nem link de pagamento");
    } finally { server.close(); }
});
