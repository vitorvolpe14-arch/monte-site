// Pausa nas entregas (30/12 a 03/01) e fim do desconto do site (31/12 à meia-noite, em Fortaleza):
// contagem na página, banner e aviso que saem sozinhos, e o Pix de volta aos 5%.
// Rodar: node --test scripts/*.test.mjs
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";

const require = createRequire(import.meta.url);
Object.assign(process.env, {
    NODE_ENV: "test", SUPABASE_URL: "https://supabase.test", SUPABASE_SERVICE_ROLE_KEY: "service-role-test",
    INFINITEPAY_HANDLE: "monte-teste", SITE_URL: "https://loja.test", PUBLIC_SITE_URL: "https://loja.test"
});
const pause = require("../backend/delivery-pause.js");
const { topBarAfterSiteDiscount } = require("../backend/site-discount-end.js");
const script = readFileSync(new URL("../script.js", import.meta.url), "utf8");

const BANNER = "/assets/banners/natal-pix-cartao.webp";
const OTHER = "/assets/bordeaux-collection-1-2000.webp";
const ENDS = "2027-01-01T03:00:00.000Z";
const kv = {
    store_benefits: { pix_discount: { enabled: true, percent: 5 }, free_shipping: { enabled: true, min_subtotal: 599 }, site_discount: { enabled: true, ends_at: ENDS, percent: 5 } },
    store_top_bar: { messages: ["10% OFF NO PIX E 5% OFF NO CRÉDITO", "GANHE FRETE GRÁTIS NAS COMPRAS ACIMA DE R$ 599"] },
    site_carousel_images: { images: [BANNER, OTHER], sizes: { [BANNER]: [2880, 1440], [OTHER]: [2000, 1000] } }
};
let orders = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, options = {}) => {
    const url = String(input?.url || input);
    if (!url.startsWith("https://supabase.test/")) return realFetch(input, options);
    const json = body => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    const key = Object.keys(kv).find(name => url.includes("key=eq." + name));
    if (key) return json([{ key, value: kv[key] }]);
    if (url.includes("/orders?")) return json(orders);
    return json([]);
};

// Um servidor só, com o relógio andando: confere também que a memória de 30/60 s não segura a virada.
async function at(times, visit) {
    delete require.cache[require.resolve("../backend/server.js")];
    const loaded = require("../backend/server.js");
    const server = (loaded?.app || loaded).listen(0);
    await new Promise(resolve => server.once("listening", resolve));
    const base = "http://127.0.0.1:" + server.address().port;
    const get = async path => { const r = await realFetch(base + path); return path.startsWith("/api") ? r.json() : r.text(); };
    mock.timers.enable({ apis: ["Date"], now: Date.parse(times[0]) });
    try {
        const out = [];
        for (const time of times) { mock.timers.setTime(Date.parse(time)); out.push(await visit(get)); }
        return out;
    } finally { mock.timers.reset(); server.close(); }
}

test("à meia-noite do dia 31 saem o desconto, a contagem, o banner e o aviso; o Pix volta a 5%", async () => {
    const [before, after, back] = await at(["2027-01-01T02:59:59.000Z", ENDS, "2027-01-04T03:00:00.000Z"], async get => ({
        api: await get("/api/promocoes"), slides: (await get("/api/carousel")).images, home: await get("/"), sale: await get("/sale")
    }));
    const pauseText = "SEM ENTREGAS DE 30/12 A 03/01. VOLTAM DIA 04/01", shipping = kv.store_top_bar.messages[1];

    assert.deepEqual(before.api.benefits.site_discount, { enabled: true, percent: 5, ends_at: ENDS });
    assert.deepEqual(before.api.top_bar.messages, [...kv.store_top_bar.messages, pauseText]);
    assert.deepEqual(before.slides, [BANNER, OTHER]);
    for (const page of [before.home, before.sale]) assert.ok(page.includes('id="discountCountdown" data-ends-at="' + ENDS + '"'));

    assert.deepEqual(after.api.benefits.site_discount, { enabled: false, percent: 0, ends_at: null });
    assert.deepEqual(after.api.benefits.pix_discount, { enabled: true, percent: 5 });
    assert.deepEqual(after.api.top_bar.messages, ["5% OFF NO PIX", shipping, pauseText]);
    assert.deepEqual(after.slides, [OTHER]);
    assert.ok(after.home.includes('id="discountCountdown" hidden'));
    assert.ok(!after.home.includes(BANNER) && !after.home.includes("10% OFF"));

    assert.equal(after.api.delivery_pause.resumes, "04/01");
    assert.equal(back.api.delivery_pause, null);
    assert.deepEqual(back.api.top_bar.messages, ["5% OFF NO PIX", shipping]);
});

test("aviso da barra: só o do desconto que acabou muda, e o que for salvo depois fica", () => {
    const now = Date.parse(ENDS);
    const bar = (messages, extra = {}, benefits = kv.store_benefits) => topBarAfterSiteDiscount({ messages, ...extra }, benefits, now).messages;
    assert.deepEqual(bar(["PIX COM 10% DE DESCONTO", "10% off no pix", "CUPOM ANA 10%", "110% PIX"]), ["5% OFF NO PIX", "CUPOM ANA 10%", "110% PIX"]);
    assert.deepEqual(bar(["10% OFF NO PIX"], { updated_at: "2026-12-30T10:00:00Z" }), ["5% OFF NO PIX"]);
    assert.deepEqual(bar(["10% OFF NO PIX"], { updated_at: "2027-01-05T10:00:00Z" }), ["10% OFF NO PIX"]);
    const noEnd = { ...kv.store_benefits, site_discount: { enabled: true, percent: 5, ends_at: null } };
    assert.deepEqual(bar(["10% OFF NO PIX"], {}, noEnd), ["10% OFF NO PIX"]);
});

test("pedido feito na pausa: o prazo conta a partir de 04/01", () => {
    const text = paid_at => pause.deliveryDaysWithPause("1 dia útil", { paid_at });
    assert.equal(text("2026-12-30T02:59:59Z"), "1 dia útil");
    assert.equal(text("2026-12-30T03:00:00Z"), "1 dia útil a partir de 04/01");
    assert.equal(text("2027-01-04T02:59:59Z"), "1 dia útil a partir de 04/01");
    assert.equal(text("2027-01-04T03:00:00Z"), "1 dia útil");
    assert.equal(pause.deliveryDaysWithPause("", { created_at: "2026-12-31T12:00:00Z" }), "a partir de 04/01");
    assert.equal(pause.deliveryPauseNote("3 dias úteis", { paid_at: "2027-01-02T12:00:00Z" }), "Não fazemos entregas de 30/12 a 03/01. O prazo do seu pedido (3 dias úteis) conta a partir de 04/01.");
    assert.equal(pause.deliveryPauseNote("3 dias úteis", { paid_at: "2027-01-05T12:00:00Z" }), "");
});

test("Minhas compras mostra o aviso só enquanto o pedido não saiu", async () => {
    const note = async (status, paid_at) => {
        orders = [{ id: "1", order_nsu: "x", order_code: "0120", status, paid_at, shipping_delivery_days: 1, order_items: [] }];
        return (await at(["2026-12-31T12:00:00Z"], get => get("/api/minhas-compras?order_nsu=0120&email=ana@exemplo.com")))[0].order.delivery_note;
    };
    assert.match(await note("paid", "2026-12-31T11:00:00Z"), /\(1 dia útil\) conta a partir de 04\/01\.$/);
    assert.equal(await note("shipped", "2026-12-31T11:00:00Z"), null);
    assert.equal(await note("paid", "2026-12-28T11:00:00Z"), null);
});

test("checkout: opções de frete e aviso antes, durante e depois da pausa", () => {
    const source = script.slice(script.indexOf("// Comprando durante a pausa das entregas"), script.indexOf("async function updateShipping()"));
    const view = (now, presale = false, option = { id: "monte-fortaleza", name: "Entrega MONTÊ", price: 15, delivery_days: 1 }) => {
        const notice = { hidden: true, html: "" }, lines = [];
        const context = {
            deliveryPause: pause.DELIVERY_PAUSE, shippingOptions: [option], selectedShippingOption: null, PRESALE_MIN_BUSINESS_DAYS: 10,
            cartHasPresale: () => presale, escapeHTML: String, formatPrice: String, setHTML: (el, html) => { el.html = html; },
            Date: { now: () => Date.parse(now), parse: Date.parse },
            document: {
                getElementById: id => id === "deliveryPauseNotice" ? notice : { replaceChildren() {}, appendChild: el => lines.push(el.html.match(/<small>(.*?)<\/small>/)[1]) },
                createElement: () => ({ dataset: {}, addEventListener() {} })
            }
        };
        vm.runInNewContext(source + "\nrenderShippingOptions(); renderDeliveryPauseNotice();", context);
        return [lines[0], notice.hidden, notice.html];
    };
    const before = view("2026-12-29T12:00:00Z");
    assert.deepEqual(before.slice(0, 2), ["1 dia útil", false]);
    assert.match(before[2], /Sem entregas de 30\/12 a 03\/01.*voltam ao normal em 04\/01/);
    assert.equal(view("2026-12-31T12:00:00Z")[0], "1 dia útil a partir de 04/01");
    assert.equal(view("2026-12-31T12:00:00Z", true)[0], "Pré-venda: entrega em 10 dias úteis a partir de 04/01");
    assert.equal(view("2026-12-31T12:00:00Z", false, { id: 2, name: "SEDEX", price: 30 })[0], "Envio a partir de 04/01");
    assert.deepEqual(view("2027-01-04T03:00:00Z").slice(0, 2), ["1 dia útil", true]);
});

test("e-mail da compra leva o prazo da pausa só para quem comprou nela", async () => {
    const server = readFileSync(new URL("../backend/server.js", import.meta.url), "utf8");
    const from = server.indexOf("function shippingDaysText("), to = server.indexOf("async function sendOrderConfirmationEmail(");
    const source = server.slice(from, server.indexOf("// \"SEDEX", from)) + server.slice(to, server.indexOf("\nfunction trackingStatusLabel", to));
    const send = async paid_at => {
        let body;
        await vm.runInNewContext(source + "\nsendOrderConfirmationEmail(order)", {
            ...pause, order: { order_nsu: "x", order_code: "0120", customer_email: "ana@exemplo.com", customer_name: "Ana", total: 100, shipping_delivery_days: 1, paid_at },
            RESEND_API_KEY: "k", RESEND_FROM_EMAIL: "loja@loja.test", RESEND_FROM_NAME: "MONTÊ", PUBLIC_SITE_URL: "https://loja.test", PRESALE_MIN_BUSINESS_DAYS: 10,
            safeString: v => String(v ?? "").trim(), escapeEmailHtml: String, formatOrderCode: v => "MONTÊ-" + v, orderHasPresale: () => false, orderGiftItems: () => [],
            fetch: async (url, options) => { body = JSON.parse(options.body); return new Response("{}", { status: 200 }); }
        });
        return body;
    };
    const during = await send("2026-12-31T12:00:00Z"), after = await send("2027-01-04T12:00:00Z");
    for (const text of [during.html, during.text]) assert.match(text, /Entrega:.*Não fazemos entregas de 30\/12 a 03\/01\. O prazo do seu pedido \(1 dia útil\) conta a partir de 04\/01\./);
    for (const text of [after.html, after.text]) assert.doesNotMatch(text, /Entrega:|30\/12/);
});

test("páginas de vitrine (Sale, Coleção...) também mostram a contagem", () => {
    const css = readFileSync(new URL("../style.css", import.meta.url), "utf8");
    for (const id of ["sale", "novidades", "colecao", "cintos-acessorios"]) assert.ok(css.includes(`html.page-${id} main#inicio > :not(#${id}):not(.discount-countdown)`), id);
});
