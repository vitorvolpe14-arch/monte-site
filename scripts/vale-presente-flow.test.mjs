// Compra do vale-presente de ponta a ponta, com Supabase, InfinitePay e Resend simulados:
// checkout → aviso de pagamento → cupom de 6 dígitos (valor fixo, uso único, 6 meses) → e-mails.
// Rodar: node --test scripts/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

Object.assign(process.env, {
    NODE_ENV: "test",
    SUPABASE_URL: "https://supabase.test",
    SUPABASE_SERVICE_ROLE_KEY: "service-role-test",
    INFINITEPAY_HANDLE: "monte-teste",
    INFINITEPAY_API_KEY: "",
    RESEND_API_KEY: "re_test",
    RESEND_FROM_EMAIL: "loja@exemplo.com",
    RESEND_FROM_NAME: "MONTÊ",
    ORDER_NOTIFICATION_EMAILS: "dono@exemplo.com",
    SITE_URL: "https://loja.test",
    PUBLIC_SITE_URL: "https://loja.test"
});

// Banco simulado: só o que as rotas do vale usam (filtros eq, is.null, in e o "or" da reserva).
const db = { gift_cards: [], coupons: [] };
const sent = [];
const links = [];
let nextId = 1;

function matches(row, key, value) {
    if (key === "select" || key === "limit" || key === "order") return true;
    if (key === "or") {
        const inner = value.slice(1, -1);
        const stale = inner.match(/claimed_at\.lt\.([^)]+)\)/);
        const list = (inner.match(/status\.in\.\(([^)]*)\)/) || [])[1]?.split(",") || [];
        return list.includes(row.status) ||
            (row.status === "issuing" && stale && new Date(row.claimed_at) < new Date(decodeURIComponent(stale[1])));
    }
    const [op, ...rest] = value.split(".");
    const expected = decodeURIComponent(rest.join("."));
    if (op === "eq") return String(row[key]) === expected;
    if (op === "is") return expected === "null" ? row[key] == null : true;
    if (op === "in") return expected.slice(1, -1).split(",").includes(String(row[key]));
    return true;
}

function supabase(url, options) {
    const u = new URL(url);
    const path = u.pathname.replace("/rest/v1/", "");
    const table = db[path.split("?")[0]];
    const method = (options.method || "GET").toUpperCase();
    const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    if (!table) return json(200, []);
    const filters = [...u.searchParams.entries()];
    const rows = table.filter(row => filters.every(([k, v]) => matches(row, k, v)));
    if (method === "GET") return json(200, rows);
    if (method === "POST") {
        const body = JSON.parse(options.body);
        if (path === "coupons" && db.coupons.some(c => c.code === body.code)) {
            return json(409, { code: "23505", message: 'duplicate key value violates unique constraint "coupons_code_key"' });
        }
        const row = { id: nextId++, created_at: new Date().toISOString(), ...body };
        table.push(row);
        return json(201, [row]);
    }
    if (method === "PATCH") {
        const body = JSON.parse(options.body);
        rows.forEach(row => Object.assign(row, body));
        return json(200, rows);
    }
    return json(200, []);
}

const realFetch = globalThis.fetch;
globalThis.fetch = async (input, options = {}) => {
    const url = String(input?.url || input);
    if (url.startsWith("https://supabase.test/")) return supabase(url, options);
    if (url.includes("infinitepay.io") && url.includes("payment_check")) {
        const body = JSON.parse(options.body);
        const card = db.gift_cards.find(c => c.order_nsu === body.order_nsu);
        return new Response(JSON.stringify({ success: true, paid: true, amount: Math.round(Number(card.amount) * 100), paid_amount: Math.round(Number(card.amount) * 100), capture_method: "pix" }), { status: 200 });
    }
    if (url.includes("infinitepay")) {
        links.push(JSON.parse(options.body));
        return new Response(JSON.stringify({ url: "https://checkout.infinitepay.io/monte-teste/abc" }), { status: 200 });
    }
    if (url === "https://api.resend.com/emails") {
        sent.push({ ...JSON.parse(options.body), key: options.headers?.["Idempotency-Key"] });
        return new Response(JSON.stringify({ id: "email-" + sent.length }), { status: 200 });
    }
    return realFetch(input, options);
};

const loaded = require("../backend/server.js");
const app = loaded?.app || loaded;

async function withServer(fn) {
    const server = app.listen(0);
    await new Promise(resolve => server.once("listening", resolve));
    const base = "http://127.0.0.1:" + server.address().port;
    try { return await fn(base); } finally { server.close(); }
}

const call = (base, path, body) => realFetch(base + path, body === undefined ? {} : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
}).then(async r => ({ status: r.status, body: await r.json() }));

const form = {
    amount: 300,
    message: "Feliz aniversário, Bia!",
    buyer: { name: "Ana Souza", email: "ana@exemplo.com", phone: "(85) 99999-1234" },
    recipient: { name: "Bia Lima", email: "bia@exemplo.com" }
};

test("vale-presente: compra, pagamento, código único e e-mails", async () => {
    await withServer(async base => {
        const bad = await call(base, "/api/vale-presente/checkout", { ...form, amount: 500 });
        assert.equal(bad.status, 400);
        assert.equal(bad.body.field, "amount");

        const checkout = await call(base, "/api/vale-presente/checkout", form);
        assert.equal(checkout.status, 200, JSON.stringify(checkout.body));
        assert.match(checkout.body.url, /^https:\/\/checkout\.infinitepay\.io\//);
        const nsu = checkout.body.order_nsu;
        assert.match(nsu, /^VP-/);
        const link = links.at(-1);
        assert.equal(link.order_nsu, nsu);
        assert.deepEqual(link.items, [{ quantity: 1, price: 30000, description: "Vale-presente MONTÊ R$ 300" }]);
        assert.equal(link.customer.phone_number, "(85) 99999-1234");
        assert.match(link.redirect_url, /\/vale-presente\.html\?pedido=VP-/);
        assert.equal(db.gift_cards[0].status, "pending");

        const pending = await call(base, "/api/vale-presente/status?pedido=" + encodeURIComponent(nsu));
        assert.equal(pending.body.gift_card.status, "pending");

        const hook = { order_nsu: nsu, transaction_nsu: "tx-1", invoice_slug: "slug-1", status: "paid" };
        const paid = await call(base, "/webhook-infinitepay", hook);
        assert.equal(paid.status, 200, JSON.stringify(paid.body));

        const card = db.gift_cards[0];
        assert.equal(card.status, "sent");
        assert.match(card.code, /^[1-9][0-9]{5}$/);
        const coupon = db.coupons.find(c => c.id === card.coupon_id);
        assert.equal(coupon.code, card.code);
        assert.equal(coupon.discount_type, "fixed");
        assert.equal(coupon.discount_value, 300);
        assert.equal(coupon.max_uses, 1);
        assert.equal(coupon.exclude_sale, false);
        const days = (new Date(coupon.expires_at) - Date.now()) / 86400000;
        assert.ok(days > 178 && days < 186, "validade: " + days);

        assert.equal(sent.length, 3);
        assert.deepEqual(sent.map(m => m.to[0]), ["bia@exemplo.com", "ana@exemplo.com", "dono@exemplo.com"]);
        for (const mail of sent) assert.ok(mail.html.includes(card.code));

        // Aviso repetido: nada muda (nem cupom novo, nem e-mail novo).
        const again = await call(base, "/webhook-infinitepay", hook);
        assert.equal(again.status, 200);
        assert.equal(again.body.already_processed, true);
        assert.equal(db.coupons.length, 1);
        assert.equal(sent.length, 3);

        const done = await call(base, "/api/vale-presente/status?pedido=" + encodeURIComponent(nsu));
        assert.equal(done.body.gift_card.status, "sent");
        assert.equal(done.body.gift_card.recipient_name, "Bia");
        assert.equal(done.body.gift_card.recipient_email_hint, "b•••@exemplo.com");
        assert.equal(JSON.stringify(done.body).includes(card.code), false, "a página não mostra o código");
    });
});

test("vale-presente: cupom criado num aviso que caiu é reaproveitado (sem segundo código)", async () => {
    await withServer(async base => {
        const checkout = await call(base, "/api/vale-presente/checkout", { ...form, amount: 250 });
        const nsu = checkout.body.order_nsu;
        const card = db.gift_cards.find(c => c.order_nsu === nsu);
        // Simula: o cupom foi criado, mas o vale ficou "issuing" (a execução caiu há 5 minutos).
        db.coupons.push({ id: nextId++, code: "777777", discount_type: "fixed", discount_value: 250, max_uses: 1, note: "Vale-presente " + nsu, expires_at: "2027-06-11T02:59:59Z" });
        Object.assign(card, { status: "issuing", claimed_at: new Date(Date.now() - 5 * 60000).toISOString() });
        const before = sent.length;

        const paid = await call(base, "/webhook-infinitepay", { order_nsu: nsu, transaction_nsu: "tx-2", invoice_slug: "slug-2" });
        assert.equal(paid.status, 200, JSON.stringify(paid.body));
        assert.equal(card.code, "777777");
        assert.equal(card.status, "sent");
        assert.equal(db.coupons.filter(c => c.note === "Vale-presente " + nsu).length, 1);
        assert.equal(sent.length - before, 3);
    });
});

test("vale-presente: código repetido sorteia outro", async () => {
    await withServer(async base => {
        const checkout = await call(base, "/api/vale-presente/checkout", { ...form, amount: 400 });
        const nsu = checkout.body.order_nsu;
        // Todos os códigos de 100000 a 100099 "ocupados" não atrapalham: o sorteio é de 900 mil.
        for (let i = 0; i < 100; i++) db.coupons.push({ id: nextId++, code: String(100000 + i), note: "ocupado" });
        const paid = await call(base, "/webhook-infinitepay", { order_nsu: nsu, transaction_nsu: "tx-3", invoice_slug: "slug-3" });
        assert.equal(paid.status, 200, JSON.stringify(paid.body));
        const card = db.gift_cards.find(c => c.order_nsu === nsu);
        assert.equal(new Set(db.coupons.map(c => c.code)).size, db.coupons.length, "códigos repetidos");
        assert.equal(card.status, "sent");
    });
});
