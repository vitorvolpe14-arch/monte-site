// Com o desconto do site ligado, a sacola não aceita cupom: qualquer código mostra que o desconto
// já está ativo. O vale-presente (já pago) continua valendo, e sem o desconto do site tudo volta.
// Rodar: node --test scripts/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";

const require = createRequire(import.meta.url);
Object.assign(process.env, {
    NODE_ENV: "test", SUPABASE_URL: "https://supabase.test", SUPABASE_SERVICE_ROLE_KEY: "service-role-test",
    INFINITEPAY_HANDLE: "monte-teste", SITE_URL: "https://loja.test", PUBLIC_SITE_URL: "https://loja.test"
});
const { isGiftCardCode, generateGiftCardCode, GIFT_CARD_AMOUNTS } = require("../backend/gift-cards.js");
const MESSAGE = "Você já está com o desconto ativo no site: 10% no Pix ou 5% no crédito, sem precisar colocar cupom";

let benefits, calls;
const coupons = {
    PARCEIRA10: { id: 3, code: "PARCEIRA10", discount_type: "percent", discount_value: 5, exclude_sale: false },
    "350-K7Q4M": { id: 9, code: "350-K7Q4M", discount_type: "fixed", discount_value: 350, exclude_sale: false }
};
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, options = {}) => {
    const url = String(input?.url || input);
    if (!url.startsWith("https://supabase.test/")) return realFetch(input, options);
    calls.push((options.method || "GET") + " " + decodeURIComponent(url.split("/rest/v1/")[1]));
    const json = body => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    if (url.includes("key=eq.store_benefits")) return json([{ value: benefits }]);
    if (url.includes("rpc/check_coupon")) {
        const coupon = coupons[JSON.parse(options.body).p_code];
        return json(coupon ? { ok: true, coupon } : { ok: false, reason: "invalid" });
    }
    return json([]);
};

// Servidor novo a cada teste (os benefícios ficam 30 s em memória).
async function post(path, body, site, pix = { enabled: true, percent: 5 }) {
    benefits = { site_discount: site, pix_discount: pix };
    calls = [];
    delete require.cache[require.resolve("../backend/server.js")];
    const loaded = require("../backend/server.js");
    const server = (loaded?.app || loaded).listen(0);
    await new Promise(resolve => server.once("listening", resolve));
    try {
        const r = await realFetch("http://127.0.0.1:" + server.address().port + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        return { status: r.status, body: await r.json() };
    } finally { server.close(); }
}
const on = { enabled: true, percent: 5, ends_at: null };

test("qualquer cupom, ativo, inventado ou curto demais, mostra que o desconto já está ativo", async () => {
    for (const code of ["PARCEIRA10", "parceira 10", "NAOEXISTE", "X", "cupom!"]) {
        const r = await post("/api/cupom", { code }, on);
        assert.equal(r.status, 400, code);
        assert.deepEqual([r.body.message, r.body.site_discount, r.body.coupon], [MESSAGE, true, undefined], code);
        assert.ok(!calls.some(c => c.includes("coupon_fail_ip") && c.startsWith("POST")), "não conta como tentativa errada");
    }
});

test("a mensagem acompanha as porcentagens do painel", async () => {
    assert.match((await post("/api/cupom", { code: "ABC" }, { ...on, percent: 7.5 })).body.message, /: 12,5% no Pix ou 7,5% no crédito, sem precisar colocar cupom$/);
    assert.match((await post("/api/cupom", { code: "ABC" }, on, { enabled: false, percent: 5 })).body.message, /desconto ativo no site: 5%, sem precisar colocar cupom$/);
});

test("vale-presente continua valendo; código de vale errado diz que é inválido", async () => {
    const ok = await post("/api/cupom", { code: "350-k7q4m" }, on);
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.coupon.code, "350-K7Q4M");
    const wrong = await post("/api/cupom", { code: "350-K7Q4N" }, on);
    assert.equal(wrong.body.message, "Cupom inválido.");
    for (const amount of GIFT_CARD_AMOUNTS) for (let i = 0; i < 50; i++) assert.ok(isGiftCardCode(generateGiftCardCode(amount, randomBytes)));
    for (const code of ["MONTE10", "350-MONTE", "100-K7Q4M", "350K7Q4M", "", null]) assert.equal(isGiftCardCode(code), false, String(code));
});

test("sem o desconto do site, desligado ou depois da data de fim, o cupom vale", async () => {
    for (const site of [{ ...on, enabled: false }, { ...on, ends_at: "2026-01-01T03:00:00.000Z" }]) {
        const ok = await post("/api/cupom", { code: "PARCEIRA10" }, site);
        assert.equal(ok.status, 200, JSON.stringify(ok.body));
        assert.equal(ok.body.coupon.code, "PARCEIRA10");
        assert.equal((await post("/api/cupom", { code: "NAOEXISTE" }, site)).body.message, "Cupom inválido.");
    }
});

test("o checkout também recusa o cupom, sem criar pedido", async () => {
    const r = await post("/api/criar-checkout", {
        items: [{ id: "11111111-1111-4111-8111-111111111111", name: "Bolsa", quantity: 1, price: 489 }], payment_method: "pix", coupon_code: "PARCEIRA10", shipping_service_id: "monte-fortaleza",
        customer: { name: "Ana Souza", email: "ana@exemplo.com", phone: "(85) 99999-1234", cpf: "52998224725", address: { cep: "60000-000", street: "Rua A", number: "1", neighborhood: "Centro", city: "Fortaleza", state: "CE" } }
    }, on);
    assert.equal(r.status, 400);
    assert.deepEqual([r.body.coupon_invalid, r.body.site_discount, r.body.message], [true, true, MESSAGE]);
    assert.ok(!calls.some(c => c.startsWith("POST orders") || c.includes("check_coupon")));
});

test("sacola: mostra a mensagem sem marcar erro e limpa o campo, para a compra seguir", async () => {
    const script = readFileSync(new URL("../script.js", import.meta.url), "utf8");
    const start = script.indexOf("async function applyCoupon(");
    const source = script.slice(start, script.indexOf("\n}\n", start) + 3);
    const shown = [], input = { value: "monte10", focus() {} }, button = {};
    const context = {
        appliedCoupon: null, updatePaymentSummary() {}, couponFitsCart: () => true, COUPON_ONLY_SALE_MESSAGE: "",
        renderCouponStatus: (...args) => shown.push(args),
        document: { getElementById: id => id === "couponCode" ? input : id === "couponApply" ? button : null },
        fetch: async () => ({ ok: false, json: async () => ({ success: false, site_discount: true, message: MESSAGE }) })
    };
    vm.runInNewContext(source, context);
    assert.equal(await context.applyCoupon(), false);
    assert.deepEqual([...shown.at(-1)], [0, MESSAGE, false]);
    assert.equal(input.value, "");
});
