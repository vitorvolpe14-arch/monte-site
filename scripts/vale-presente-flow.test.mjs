// Compra do vale-presente de ponta a ponta, com Supabase, InfinitePay e Resend simulados:
// checkout → aviso de pagamento → cupom BIA350-NN (valor fixo, uso único, 30 dias) → e-mail para quem
// comprou com o código escondido → página REVELAR CÓDIGO.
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
    amount: 350,
    message: "Feliz aniversário, Bia!",
    buyer: { name: "Ana Souza", email: "ana@exemplo.com", phone: "(85) 99999-1234" },
    recipient: { name: "Bia Lima" }
};

test("vale-presente: compra, pagamento, código com o nome, e-mail para quem comprou e REVELAR CÓDIGO", async () => {
    await withServer(async base => {
        const bad = await call(base, "/api/vale-presente/checkout", { ...form, amount: 300 });
        assert.equal(bad.status, 400);
        assert.equal(bad.body.field, "amount");

        const checkout = await call(base, "/api/vale-presente/checkout", form);
        assert.equal(checkout.status, 200, JSON.stringify(checkout.body));
        assert.match(checkout.body.url, /^https:\/\/checkout\.infinitepay\.io\//);
        const nsu = checkout.body.order_nsu;
        assert.match(nsu, /^VP-/);
        const link = links.at(-1);
        assert.equal(link.order_nsu, nsu);
        assert.deepEqual(link.items, [{ quantity: 1, price: 35000, description: "Vale-presente MONTÊ R$ 350" }]);
        assert.equal(link.customer.phone_number, "(85) 99999-1234");
        assert.match(link.redirect_url, /\/vale-presente\.html\?pedido=VP-/);
        const card = db.gift_cards[0];
        assert.equal(card.status, "pending");
        assert.equal(card.recipient_email, undefined);
        assert.match(card.reveal_token, /^[A-Za-z0-9_-]{32}$/);
        assert.equal(JSON.stringify(checkout.body).includes(card.reveal_token), false, "o link de revelar só vai no e-mail");

        // Antes do pagamento, o link de revelar não abre nada.
        const early = await call(base, "/api/vale-presente/revelar", { token: card.reveal_token });
        assert.equal(early.status, 404);

        const pending = await call(base, "/api/vale-presente/status?pedido=" + encodeURIComponent(nsu));
        assert.equal(pending.body.gift_card.status, "pending");

        const hook = { order_nsu: nsu, transaction_nsu: "tx-1", invoice_slug: "slug-1", status: "paid" };
        const paid = await call(base, "/webhook-infinitepay", hook);
        assert.equal(paid.status, 200, JSON.stringify(paid.body));

        assert.equal(card.status, "sent");
        assert.match(card.code, /^BIA350-[0-9]{2}$/);
        const coupon = db.coupons.find(c => c.id === card.coupon_id);
        assert.equal(coupon.code, card.code);
        assert.equal(coupon.discount_type, "fixed");
        assert.equal(coupon.discount_value, 350);
        assert.equal(coupon.max_uses, 1);
        assert.equal(coupon.exclude_sale, false);
        const days = (new Date(coupon.expires_at) - Date.now()) / 86400000;
        assert.ok(days > 29.9 && days < 31.1, "validade: " + days);

        // E-mail para quem comprou (sem o código, com o botão) e aviso para a loja (com o código).
        assert.equal(sent.length, 2);
        assert.deepEqual(sent.map(m => m.to[0]), ["ana@exemplo.com", "dono@exemplo.com"]);
        const [buyerMail, adminMail] = sent;
        assert.equal(buyerMail.html.includes(card.code), false, "o código fica escondido no e-mail");
        assert.equal(buyerMail.text.includes(card.code), false);
        assert.ok(buyerMail.html.includes("https://loja.test/vale-presente.html?revelar=" + card.reveal_token));
        assert.match(buyerMail.html, /REVELAR CÓDIGO/);
        assert.ok(adminMail.html.includes(card.code));
        // O cartão em PDF vai anexo para quem comprou (e para a loja).
        for (const mail of sent) {
            assert.equal(mail.attachments?.length, 1);
            assert.equal(mail.attachments[0].filename, "vale-presente-MONTE-" + card.code + ".pdf");
            assert.equal(Buffer.from(mail.attachments[0].content, "base64").subarray(0, 5).toString(), "%PDF-");
        }

        // Aviso repetido: nada muda (nem cupom novo, nem e-mail novo).
        const again = await call(base, "/webhook-infinitepay", hook);
        assert.equal(again.status, 200);
        assert.equal(again.body.already_processed, true);
        assert.equal(db.coupons.length, 1);
        assert.equal(sent.length, 2);

        const done = await call(base, "/api/vale-presente/status?pedido=" + encodeURIComponent(nsu));
        assert.equal(done.body.gift_card.status, "sent");
        assert.equal(done.body.gift_card.recipient_name, "Bia");
        assert.equal(done.body.gift_card.buyer_email_hint, "a•••@exemplo.com");
        assert.equal(JSON.stringify(done.body).includes(card.code), false, "a página de retorno não mostra o código");

        // Link do e-mail: mostra o cartão e o código.
        const shown = await call(base, "/api/vale-presente/revelar", { token: card.reveal_token });
        assert.equal(shown.status, 200, JSON.stringify(shown.body));
        assert.deepEqual(
            { ...shown.body.gift_card, expires_on: undefined },
            { amount: 350, to: "Bia", from: "Ana", message: "Feliz aniversário, Bia!", code: card.code, expires_on: undefined, expired: false }
        );
        assert.match(shown.body.gift_card.expires_on, /^\d{2}\/\d{2}\/\d{4}$/);

        for (const token of ["", "x".repeat(32), card.reveal_token.slice(0, 31), { token: card.reveal_token }]) {
            const wrong = await call(base, "/api/vale-presente/revelar", { token });
            assert.equal(wrong.status, 404, JSON.stringify(token));
        }

        // BAIXAR PDF na página: o mesmo arquivo do anexo.
        const pdf = await realFetch(base + "/api/vale-presente/pdf?revelar=" + card.reveal_token);
        assert.equal(pdf.status, 200);
        assert.equal(pdf.headers.get("content-type"), "application/pdf");
        assert.match(pdf.headers.get("content-disposition"), /vale-presente-MONTE-BIA350-\d{2}\.pdf/);
        assert.ok(Buffer.from(await pdf.arrayBuffer()).equals(Buffer.from(buyerMail.attachments[0].content, "base64")));
        const noPdf = await realFetch(base + "/api/vale-presente/pdf?revelar=" + "y".repeat(32));
        assert.equal(noPdf.status, 404);

        // Vencido: a página avisa e não mostra o código.
        const realExpiry = card.expires_at;
        card.expires_at = new Date(Date.now() - 60000).toISOString();
        const expired = await call(base, "/api/vale-presente/revelar", { token: card.reveal_token });
        assert.equal(expired.body.gift_card.expired, true);
        assert.equal(expired.body.gift_card.code, null);
        card.expires_at = realExpiry;
    });
});

test("vale-presente: cupom criado num aviso que caiu é reaproveitado (sem segundo código)", async () => {
    await withServer(async base => {
        const checkout = await call(base, "/api/vale-presente/checkout", { ...form, amount: 250 });
        const nsu = checkout.body.order_nsu;
        const card = db.gift_cards.find(c => c.order_nsu === nsu);
        // Simula: o cupom foi criado, mas o vale ficou "issuing" (a execução caiu há 5 minutos).
        db.coupons.push({ id: nextId++, code: "BIA250-77", discount_type: "fixed", discount_value: 250, max_uses: 1, note: "Vale-presente " + nsu, expires_at: "2027-01-10T02:59:59Z" });
        Object.assign(card, { status: "issuing", claimed_at: new Date(Date.now() - 5 * 60000).toISOString() });
        const before = sent.length;

        const paid = await call(base, "/webhook-infinitepay", { order_nsu: nsu, transaction_nsu: "tx-2", invoice_slug: "slug-2" });
        assert.equal(paid.status, 200, JSON.stringify(paid.body));
        assert.equal(card.code, "BIA250-77");
        assert.equal(card.status, "sent");
        assert.equal(db.coupons.filter(c => c.note === "Vale-presente " + nsu).length, 1);
        assert.equal(sent.length - before, 2);
    });
});

test("vale-presente: com todos os BIA450-00 a 99 ocupados, o código ganha 3 números", async () => {
    await withServer(async base => {
        const checkout = await call(base, "/api/vale-presente/checkout", { ...form, amount: 450 });
        const nsu = checkout.body.order_nsu;
        for (let i = 0; i < 100; i++) db.coupons.push({ id: nextId++, code: "BIA450-" + String(i).padStart(2, "0"), note: "ocupado" });
        const paid = await call(base, "/webhook-infinitepay", { order_nsu: nsu, transaction_nsu: "tx-3", invoice_slug: "slug-3" });
        assert.equal(paid.status, 200, JSON.stringify(paid.body));
        const card = db.gift_cards.find(c => c.order_nsu === nsu);
        assert.match(card.code, /^BIA450-[0-9]{3}$/);
        assert.equal(new Set(db.coupons.map(c => c.code)).size, db.coupons.length, "códigos repetidos");
        assert.equal(card.status, "sent");
    });
});
