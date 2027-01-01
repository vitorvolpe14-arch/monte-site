// Cópia dos dados públicos no Cloudflare KV (backend/public-snapshot.js) e os banners que só
// baixam quando vão aparecer. Rodar: node --test scripts/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";

const require = createRequire(import.meta.url);
Object.assign(process.env, {
    NODE_ENV: "test", SUPABASE_URL: "https://supabase.test", SUPABASE_SERVICE_ROLE_KEY: "service-role-test",
    INFINITEPAY_HANDLE: "monte-teste", SITE_URL: "https://loja.test", PUBLIC_SITE_URL: "https://loja.test"
});
const script = readFileSync(new URL("../script.js", import.meta.url), "utf8");

const FIRST = "/assets/banners/primeiro-full.webp", SECOND = "/assets/banners/segundo-full.webp";
const kv = {
    store_benefits: { pix_discount: { enabled: true, percent: 5 }, free_shipping: { enabled: true, min_subtotal: 599 } },
    store_top_bar: { messages: ["AVISO DO PAINEL"] },
    site_carousel_images: { images: [FIRST, SECOND], sizes: { [FIRST]: [2560, 1536], [SECOND]: [2560, 1280] } }
};
let price = 499, calls = [], bestSellers = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, options = {}) => {
    const url = String(input?.url || input);
    if (!url.startsWith("https://supabase.test/")) return realFetch(input, options);
    calls.push(url);
    const json = body => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    const key = Object.keys(kv).find(name => url.includes("key=eq." + name));
    if (key) return json([{ key, value: kv[key] }]);
    if (url.includes("/rpc/best_seller_bags")) return json(bestSellers);
    if (url.includes("/products?")) return json([{ id: "p1", name: "Bolsa", price, active: true, images: [], images_original: ["segredo"], product_variants: [] }]);
    return json([]);
};

// KV de mentira, compartilhado por "instâncias" diferentes do servidor.
function fakeKv() {
    const store = new Map();
    return { store, reads: 0, async get(key) { this.reads++; return store.has(key) ? JSON.parse(store.get(key)) : null; }, async put(key, value) { store.set(key, value); }, async delete(key) { store.delete(key); } };
}
async function instance(kvStore) {
    delete require.cache[require.resolve("../backend/server.js")];
    const server = require("../backend/server.js");
    server.setStoreKv(kvStore);
    const http = server.app.listen(0);
    await new Promise(resolve => http.once("listening", resolve));
    const base = "http://127.0.0.1:" + http.address().port;
    return { server, close: () => http.close(), get: async path => { const r = await realFetch(base + path); return path.startsWith("/api") ? r.json() : r.text(); } };
}

test("instância nova abre a loja pela cópia, sem ir ao Supabase; o checkout relê o preço", async () => {
    const store = fakeKv();
    const cron = await instance(store);
    await cron.server.refreshPublicSnapshot();
    cron.close();
    assert.equal(store.store.size, 1);
    assert.ok(![...store.store.values()][0].includes("segredo"), "a cópia só leva o que já é público");

    const fresh = await instance(store);
    try {
        calls = [];
        const home = await fresh.get("/");
        assert.deepEqual(calls, []);
        assert.equal(store.reads, 1);
        assert.ok(home.includes("AVISO DO PAINEL") && home.includes('"name":"Bolsa"') && home.includes(FIRST));
        assert.equal((await fresh.get("/api/promocoes")).top_bar.text, "AVISO DO PAINEL");
        assert.deepEqual(calls, []);
        price = 450;
        assert.equal((await fresh.get("/api/catalogo")).products[0].price, 450);
        assert.equal(calls.length, 1);
    } finally { fresh.close(); price = 499; }
});

test("cópia velha, ausente ou com o KV fora do ar: a loja abre pelo Supabase", async () => {
    const old = fakeKv();
    old.store.set("loja:dados-publicos:v1", JSON.stringify({ at: Date.now() - 16 * 60 * 1000, data: { catalog: [{ id: "x", name: "Antiga" }] } }));
    const broken = { get: async () => { throw new Error("fora do ar"); }, put: async () => {}, delete: async () => {} };
    const slow = { get: () => new Promise(() => {}), put: async () => {}, delete: async () => {} };
    for (const store of [old, fakeKv(), broken, slow, null]) {
        const site = await instance(store);
        try {
            const home = await site.get("/");
            assert.ok(home.includes('"name":"Bolsa"') && !home.includes("Antiga"));
        } finally { site.close(); }
    }
});

test("só o primeiro banner baixa na abertura, com as larguras certas", async () => {
    const site = await instance(null);
    try {
        const home = await site.get("/");
        const srcset = path => path.replace("-full", "-small") + " 1200w, " + path + " 2560w";
        assert.ok(home.includes('<link rel="preload" as="image" href="' + FIRST + '" imagesrcset="' + srcset(FIRST) + '" imagesizes="100vw" fetchpriority="high">'));
        assert.ok(home.includes('<img src="' + FIRST + '" srcset="' + srcset(FIRST) + '" sizes="100vw" width="2560" height="1536" fetchpriority="high"'));
        assert.ok(home.includes('<img data-src="' + SECOND + '" data-srcset="' + srcset(SECOND) + '" sizes="100vw" width="2560" height="1280" decoding'));
        assert.ok(!home.includes(' src="' + SECOND));
    } finally { site.close(); }
});

test("o banner seguinte é buscado antes da troca, e todos quando a visitante mexe no carrossel", () => {
    const code = script.slice(script.indexOf("let carouselSlides=[];"), script.indexOf('document.addEventListener("DOMContentLoaded",loadHomepageCarousel);'));
    const images = [0, 1, 2].map(i => {
        const dataset = i ? { src: "/b" + i + ".webp", srcset: "/b" + i + "-small.webp 1200w" } : {};
        return { dataset, src: i ? "" : "/b0.webp", removeAttribute(name) { delete dataset[name === "data-src" ? "src" : "srcset"]; } };
    });
    const slides = images.map(image => ({ classList: { add() {}, remove() {} }, querySelector: () => image.dataset.src ? image : null }));
    const listeners = {}, timers = [];
    const container = { querySelectorAll: () => slides, closest: () => ({ addEventListener: (type, fn) => { listeners[type] = fn; } }) };
    const context = { document: { getElementById: () => null, querySelectorAll: () => [] }, setInterval: () => 1, clearInterval() {}, clearTimeout() {}, setTimeout: (fn, ms) => { timers.push([fn, ms]); }, escapeHTML: String, currentSlide: 0 };
    vm.runInNewContext(code + "\nthis.start=setupCarousel;this.next=nextSlide;", context);
    context.start(container);
    assert.deepEqual(images.map(i => i.src), ["/b0.webp", "", ""]);
    assert.equal(timers[0][1], 13000);
    timers[0][0]();
    assert.deepEqual(images.map(i => i.src), ["/b0.webp", "/b1.webp", ""]);
    assert.equal(images[1].srcset, "/b1-small.webp 1200w");
    listeners.touchstart();
    assert.equal(images[2].src, "/b2.webp");
});

test("best sellers: a página leva só os ids, em ordem; a vitrine pula as esgotadas e some vazia", async () => {
    bestSellers = [{ product_id: "b" }, { product_id: "a" }];
    const site = await instance(null);
    try {
        assert.ok((await site.get("/")).includes('<script id="bestSellersData" type="application/json">["b","a"]</script>'));
    } finally { site.close(); bestSellers = []; }

    const code = script.slice(script.indexOf("function renderBestSellers("), script.indexOf("function renderBestPage("));
    const section = {};
    const context = { bestSellerIds: ["b", "x", "a", "c"], BEST_SELLERS_MAX: 9, bestProducts: [], currentBestIndex: 0, renderBestPage() {}, document: { getElementById: () => section } };
    vm.runInNewContext(code, context);
    const bag = (id, stock, category = "bolsas") => ({ id, stock, category });
    context.renderBestSellers([bag("a", 2), bag("b", 1), bag("c", 0), bag("d", 5)]);
    assert.deepEqual([...context.bestProducts].map(p => p.id), ["b", "a"]);
    assert.equal(section.hidden, false);
    context.renderBestSellers([bag("d", 5)]);
    assert.equal(section.hidden, true);
});
