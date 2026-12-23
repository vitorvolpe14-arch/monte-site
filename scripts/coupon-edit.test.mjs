// Editar um cupom no painel, mesmo depois de usado: código, tipo e valor mudam para as próximas
// compras, e o que já foi usado (pedido e desconto de cada cliente) fica como estava.
// Rodar: node --test scripts/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";

const require = createRequire(import.meta.url);
const HASH = "hash-de-teste", SECRET = "segredo-de-teste", ROLE = "service-role-test", EMAIL = "dono@exemplo.com";

Object.assign(process.env, {
    NODE_ENV: "test",
    SUPABASE_URL: "https://supabase.test",
    SUPABASE_SERVICE_ROLE_KEY: ROLE,
    ADMIN_EMAIL: EMAIL,
    ADMIN_PASSWORD_HASH: HASH,
    ADMIN_SESSION_SECRET: SECRET,
    SITE_URL: "https://loja.test",
    PUBLIC_SITE_URL: "https://loja.test"
});

let coupons, writes;
function reset() {
    writes = [];
    coupons = [
        { id: 3, code: "PARCEIRA10", discount_type: "percent", discount_value: 5, max_uses: 300, starts_at: null, expires_at: null, active: true, exclude_sale: true, coupon_redemptions: [{ id: 1 }, { id: 2 }] },
        { id: 6, code: "OUTRO10", discount_type: "percent", discount_value: 5, max_uses: 300, starts_at: null, expires_at: null, active: true, exclude_sale: false, coupon_redemptions: [] }
    ];
}

const realFetch = globalThis.fetch;
globalThis.fetch = async (input, options = {}) => {
    const url = String(input?.url || input);
    if (!url.startsWith("https://supabase.test/")) return realFetch(input, options);
    const u = new URL(url), table = u.pathname.replace("/rest/v1/", ""), method = (options.method || "GET").toUpperCase();
    const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    if (method !== "GET") writes.push({ table, method, body: options.body ? JSON.parse(options.body) : null });
    if (table !== "coupons") return json(200, []);
    const id = (u.searchParams.get("id") || "").replace("eq.", "");
    const rows = coupons.filter(c => !id || String(c.id) === id);
    if (method === "PATCH") {
        const body = JSON.parse(options.body);
        if (body.code && coupons.some(c => c.code === body.code && !rows.includes(c))) {
            return json(409, { code: "23505", message: 'duplicate key value violates unique constraint "coupons_code_key"' });
        }
        rows.forEach(row => Object.assign(row, body));
    }
    return json(200, rows);
};

const loaded = require("../backend/server.js");
const app = loaded?.app || loaded;

// Sessão do painel assinada como o servidor assina.
function adminCookie() {
    const key = crypto.createHash("sha256").update("monte-signing:" + SECRET + ":" + HASH + ":" + ROLE).digest();
    const payload = Buffer.from(JSON.stringify({ purpose: "admin", email: EMAIL, ep: 0, exp: Date.now() + 60000, n: "x" })).toString("base64url");
    return "monte_admin_session=" + payload + "." + crypto.createHmac("sha256", key).update(payload).digest("base64url");
}

async function patch(id, body, headers = { Cookie: adminCookie() }) {
    const server = app.listen(0);
    await new Promise(resolve => server.once("listening", resolve));
    try {
        const r = await realFetch("http://127.0.0.1:" + server.address().port + "/api/admin/coupons/" + id, {
            method: "PATCH", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body)
        });
        return { status: r.status, body: await r.json() };
    } finally { server.close(); }
}

test("cupom já usado: muda código, tipo e valor, sem mexer no que já foi usado", async () => {
    reset();
    const r = await patch(3, { code: "parceira 15", discount_type: "fixed", discount_value: 15, max_uses: 200, active: true });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual([coupons[0].code, coupons[0].discount_type, coupons[0].discount_value, coupons[0].max_uses], ["PARCEIRA15", "fixed", 15, 200]);
    assert.deepEqual(writes.map(w => w.table), ["coupons"], "não grava em pedidos nem no histórico de usos");
    assert.equal(coupons[0].coupon_redemptions.length, 2);
});

test("continua recusando código repetido, desconto inválido e quem não entrou no painel", async () => {
    reset();
    const repeated = await patch(3, { code: "OUTRO10", discount_type: "percent", discount_value: 5 });
    assert.equal(repeated.status, 409);
    assert.match(repeated.body.message, /Já existe um cupom/);
    assert.equal((await patch(3, { code: "PARCEIRA10", discount_type: "percent", discount_value: 101 })).status, 400);
    assert.equal((await patch(3, { code: "PARCEIRA10", discount_type: "percent", discount_value: 0 })).status, 400);
    assert.equal((await patch(3, { code: "NOVO10" }, {})).status, 401);
    assert.equal(coupons[0].code, "PARCEIRA10");
});

test("painel: abre os campos liberados, avisa que já foi usado e envia código e desconto ao salvar", async () => {
    const admin = readFileSync(new URL("../admin.js", import.meta.url), "utf8");
    const html = readFileSync(new URL("../admin.html", import.meta.url), "utf8");
    const line = start => admin.split("\n").find(l => l.startsWith(start));
    const save = admin.slice(admin.indexOf("async function saveCoupon("), admin.indexOf("async function toggleCoupon("));
    const els = {}, sent = [];
    const context = {
        coupons: [{ id: 3, code: "PARCEIRA10", discount_type: "percent", discount_value: "5.00", max_uses: 300, active: true, exclude_sale: true, note: "Influenciadora", coupon_redemptions: [{ id: 1 }] },
            { id: 6, code: "OUTRO10", discount_type: "percent", discount_value: "5.00", max_uses: 1, active: true, coupon_redemptions: [] }],
        $: id => {
            assert.ok(html.includes(`id="${id}"`), "não existe no painel: " + id);
            return els[id] ||= { value: "", checked: false, disabled: false, textContent: "", hidden: false, classList: { add() {}, remove() {}, toggle() {} }, reset() {}, scrollIntoView() {} };
        },
        openDrawer() {}, closeDrawer() {}, loadCoupons: async () => {},
        api: async (path, options) => { sent.push({ path, method: options.method, body: JSON.parse(options.body) }); }
    };
    vm.runInNewContext([line("function couponLocalInput("), line("function couponIso("), line("function updateCouponValueLabel("), line("function resetCouponForm("), line("function editCoupon("), save].join("\n"), context);

    context.editCoupon(3);
    for (const id of ["couponCodeInput", "couponType", "couponValue"]) assert.equal(els[id].disabled, false, id);
    assert.equal(els.couponUsedNote.hidden, false);
    assert.equal(els.couponFormError.textContent, "", "não é um erro");

    els.couponCodeInput.value = "parceira15"; els.couponValue.value = "15";
    await context.saveCoupon({ preventDefault() {} });
    assert.equal(sent[0].path, "/api/admin/coupons/3");
    assert.equal(sent[0].method, "PATCH");
    assert.deepEqual([sent[0].body.code, sent[0].body.discount_type, sent[0].body.discount_value], ["PARCEIRA15", "percent", 15]);
    assert.equal(els.couponUsedNote.hidden, true, "o aviso some ao fechar a edição");

    context.editCoupon(6);
    assert.equal(els.couponUsedNote.hidden, true, "sem uso, sem aviso");
});
