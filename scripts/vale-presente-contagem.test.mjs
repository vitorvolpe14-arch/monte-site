// Testes da contagem anônima do vale-presente: avisos aceitos pelo servidor
// (backend/anonymous-visits.js), números do painel, a seção e os links da home (script.js) e a
// página do vale (vale-presente.js).
// Rodar: node --test scripts/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const require = createRequire(import.meta.url);
const A = require("../backend/anonymous-visits.js");

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
const now = new Date("2026-12-12T15:00:00Z");

test("servidor: seção vista, clique (com qual link) e página do vale; nada mais é guardado", () => {
    assert.deepEqual(A.anonymousHits({ event: "gift_seen", ref: "l.instagram.com", ua: IPHONE, headers: {} }, now), [{ day: "2026-12-12", event: "gift_seen", source: "-", device: "mobile" }]);
    assert.deepEqual(A.anonymousHits({ event: "gift_page", ua: IPHONE, headers: {} }, now), [{ day: "2026-12-12", event: "gift_page", source: "-", device: "mobile" }]);
    for (const link of ["vitrine", "menu", "rodape", "outros"]) {
        assert.deepEqual(A.anonymousHits({ event: "gift_click", link, ua: IPHONE, headers: {} }, now), [{ day: "2026-12-12", event: "gift_click", source: link, device: "mobile" }]);
    }
    assert.equal(A.anonymousHits({ event: "gift_click", link: "texto-qualquer", ua: IPHONE, headers: {} }, now)[0].source, "outros", "texto livre não é guardado");
    assert.equal(A.anonymousHits({ event: "gift_click", ua: IPHONE, headers: {} }, now)[0].source, "outros");
    assert.equal(A.anonymousHits({ event: "gift_seen", ua: IPHONE, headers: { dnt: "1" } }, now), null, "Não rastrear vale aqui também");
    assert.equal(A.anonymousHits({ event: "gift_seen", ua: "Googlebot/2.1", headers: {} }, now), null, "robô não conta");
});

test("o banco aceita os avisos do vale (backend/sql/visitas-anonimas.sql)", () => {
    const sql = readFileSync(new URL("../backend/sql/visitas-anonimas.sql", import.meta.url), "utf8");
    for (const event of A.HIT_EVENTS) assert.match(sql, new RegExp(`'${event}'`), `falta ${event} no check da tabela`);
    for (const link of A.GIFT_LINKS) assert.match(link, /^[a-z-]{1,20}$/, "a origem cabe no check da coluna source");
});

test("painel: números do vale desde que a contagem começou, compras de vale nos mesmos dias", () => {
    const rows = [
        { day: "2026-12-12", event: "gift_seen", source: "-", device: "mobile", hits: 80 },
        { day: "2026-12-12", event: "gift_seen", source: "-", device: "desktop", hits: 20 },
        { day: "2026-12-12", event: "gift_click", source: "vitrine", device: "mobile", hits: 9 },
        { day: "2026-12-12", event: "gift_click", source: "menu", device: "mobile", hits: 3 },
        { day: "2026-12-13", event: "gift_click", source: "rodape", device: "desktop", hits: 1 },
        { day: "2026-12-13", event: "gift_page", source: "-", device: "mobile", hits: 15 },
        { day: "2026-12-12", event: "visit", source: "instagram", device: "mobile", hits: 300 }
    ];
    const cards = [
        { amount: "650.00", status: "pending", created_at: "2026-12-10T12:42:34Z", paid_at: null },
        { amount: "350.00", status: "pending", created_at: "2026-12-12T18:00:00Z", paid_at: null },
        { amount: "450.00", status: "sent", created_at: "2026-12-13T14:00:00Z", paid_at: "2026-12-13T14:03:00Z" }
    ];
    const stats = A.giftCardStats(rows, cards, { since: "2026-12-12", periodFrom: "2026-11-14", to: "2026-12-13" });
    assert.equal(stats.from, "2026-12-12", "começou no meio do período");
    assert.equal(stats.seen, 100);
    assert.equal(stats.clicks, 13);
    assert.deepEqual(stats.clicksBy, { vitrine: 9, menu: 3, rodape: 1, outros: 0 });
    assert.equal(stats.pageOpens, 15);
    assert.equal(stats.started, 2, "o vale de 10/12 (antes da contagem) fica de fora");
    assert.equal(stats.paid, 1);
    assert.equal(stats.paidValue, 450);
    assert.equal(A.giftCardStats(rows, cards, { since: null, periodFrom: "2026-11-14" }), null, "sem contagem do vale: null");
    assert.equal(A.giftCardStats(rows, cards, { since: "2026-12-01", periodFrom: "2026-12-13", to: "2026-12-13" }).from, "2026-12-13", "começou antes: vale o período");
});

// Texto de um trecho do script.js, da primeira linha que começa com `start` até a chave que fecha.
function blockSource(source, start) {
    const at = source.indexOf(start);
    assert.ok(at > -1, `não achei ${start}`);
    let depth = 0;
    for (let i = source.indexOf("{", at); i < source.length; i++) {
        if (source[i] === "{") depth++;
        else if (source[i] === "}" && --depth === 0) return source.slice(at, i + 1);
    }
    throw new Error(`${start} sem fim`);
}

// Link de mentira: o href e os blocos da página em volta dele.
function link(href, inside = []) {
    return { getAttribute: name => (name === "href" ? href : null), closest: selector => (inside.includes(selector) ? {} : null) };
}

function homePage({ hasSection = true } = {}) {
    const source = readFileSync(new URL("../script.js", import.meta.url), "utf8");
    const sent = [], listeners = [], observers = [];
    const context = {
        URL, location: { href: "https://oficialmontee.com.br/", origin: "https://oficialmontee.com.br" },
        countAnonymously: (event, extra = {}) => sent.push({ event, ...extra }),
        window: {},
        document: {
            querySelector: selector => (hasSection && selector === "#vale-presente .gift-showcase-copy" ? { id: "copy" } : null),
            addEventListener: (type, fn) => listeners.push({ type, fn })
        }
    };
    context.window.IntersectionObserver = class {
        constructor(fn, options) { this.fn = fn; this.options = options; this.watching = []; this.off = false; observers.push(this); }
        observe(el) { this.watching.push(el); }
        disconnect() { this.off = true; }
    };
    context.IntersectionObserver = context.window.IntersectionObserver;
    const start = source.indexOf("const GIFT_PAGE_PATH");
    vm.runInNewContext(source.slice(start, source.indexOf("\n", start)) + "\n" + blockSource(source, "function giftLinkPlace(") + "\n" + blockSource(source, "(function countGiftCard()") + ")();\nthis.giftLinkPlace = giftLinkPlace;", context);
    const click = target => listeners.filter(l => l.type === "click").forEach(l => l.fn({ target: { closest: () => target } }));
    return { sent, observers, click, place: context.giftLinkPlace };
}

test("home: a seção do vale na tela conta uma vez só", () => {
    const page = homePage();
    assert.equal(page.observers.length, 1);
    assert.deepEqual(page.observers[0].watching, [{ id: "copy" }], "observa o título e o botão da seção");
    assert.equal(page.observers[0].options.threshold, 0.5);
    page.observers[0].fn([{ isIntersecting: false }]);
    assert.deepEqual(page.sent, [], "ainda fora da tela");
    page.observers[0].fn([{ isIntersecting: true }]);
    assert.deepEqual(page.sent, [{ event: "gift_seen" }]);
    assert.equal(page.observers[0].off, true, "depois de contar, para de observar");
    assert.deepEqual(homePage({ hasSection: false }).observers, [], "sem a seção na página, nada a observar");
});

test("home: toques nos links do vale contam com o lugar do link; outros links não", () => {
    const page = homePage();
    page.click(link("/vale-presente.html", [".gift-showcase"]));
    page.click(link("/vale-presente.html", [".main-navigation"]));
    page.click(link("/vale-presente", [".footer"]));
    page.click(link("https://oficialmontee.com.br/vale-presente.html?valor=450", []));
    page.click(link("/sale", [".main-navigation"]));
    page.click(link("https://outro-site.com/vale-presente.html", []));
    page.click(null);
    assert.deepEqual(page.sent, [
        { event: "gift_click", link: "vitrine" },
        { event: "gift_click", link: "menu" },
        { event: "gift_click", link: "rodape" },
        { event: "gift_click", link: "outros" }
    ]);
});

test("os links do vale na home ficam na seção, no menu e no rodapé", () => {
    const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
    const at = (open, close) => html.slice(html.indexOf(open), html.indexOf(close, html.indexOf(open)));
    assert.match(at('<section id="vale-presente" class="gift-showcase"', "</section>"), /class="gift-showcase-copy[^"]*"[\s\S]*href="\/vale-presente\.html"/);
    assert.match(at('<nav class="main-navigation"', "</nav>"), /href="\/vale-presente\.html"/);
    assert.match(at('<footer class="footer"', "</footer>"), /href="\/vale-presente\.html"/);
});

// Página do vale: só o trecho da contagem, com a página de mentira.
function giftPage({ search = "", referrer = "", navType = "navigate", optOut = false, dnt = false } = {}) {
    const source = readFileSync(new URL("../vale-presente.js", import.meta.url), "utf8");
    const start = source.indexOf("  function countAnonymously(");
    const end = source.indexOf("  if (orderNsu) {", start);
    assert.ok(start > -1 && end > start, "trecho da contagem em vale-presente.js");
    const posts = [];
    const params = new URLSearchParams(search);
    const context = {
        URL, URLSearchParams, params, orderNsu: params.get("pedido") || "",
        location: { hostname: "www.oficialmontee.com.br" },
        navigator: { doNotTrack: dnt ? "1" : null },
        localStorage: { getItem: key => (optOut && key === "monte_nao_contar" ? "1" : null) },
        performance: { getEntriesByType: () => [{ type: navType }] },
        document: { readyState: "complete", referrer },
        fetch: (url, options) => { posts.push({ url, options, body: JSON.parse(options.body) }); return Promise.resolve(); }
    };
    context.window = context;
    vm.runInNewContext(source.slice(start, end), context);
    return posts;
}

test("página do vale: entrada de fora conta a visita (com a origem) e a página do vale", () => {
    const posts = giftPage({ search: "?utm_source=ig", referrer: "https://l.instagram.com/" });
    assert.deepEqual(posts.map(p => p.body), [{ event: "visit", ref: "l.instagram.com", utm: "ig" }, { event: "gift_page" }]);
    assert.ok(posts.every(p => p.url === "/api/analytics/hit" && p.options.credentials === "omit" && p.options.keepalive), "sem cookies, como na loja");
});

test("página do vale: vinda da loja é outra página; recarregar e a volta do pagamento não contam como página do vale", () => {
    assert.deepEqual(giftPage({ referrer: "https://oficialmontee.com.br/" }).map(p => p.body.event), ["page_view", "gift_page"]);
    assert.deepEqual(giftPage({ referrer: "https://oficialmontee.com.br/vale-presente.html", navType: "reload" }).map(p => p.body.event), ["page_view"]);
    assert.deepEqual(giftPage({ navType: "back_forward" }).map(p => p.body.event), ["page_view"]);
    assert.deepEqual(giftPage({ search: "?pedido=VP-123", referrer: "https://checkout.infinitepay.io/" }).map(p => p.body.event), ["page_view"], "a volta do pagamento não é entrada nova");
});

test("página do vale: \"Não contar minhas visitas\" e \"Não rastrear\" não contam nada", () => {
    assert.deepEqual(giftPage({ optOut: true }), []);
    assert.deepEqual(giftPage({ dnt: true }), []);
});

test("painel: o quadro do vale-presente existe e é desenhado com os números do servidor", () => {
    const html = readFileSync(new URL("../admin.html", import.meta.url), "utf8");
    assert.match(html, /id="analyticsGiftPanel"/);
    assert.match(html, /id="analyticsGift"/);
    assert.match(html, /id="analyticsGiftHint"/);
    const admin = readFileSync(new URL("../admin.js", import.meta.url), "utf8");
    assert.match(admin, /renderGiftCard\(analyticsData\.giftCard/);
    const server = readFileSync(new URL("../backend/server.js", import.meta.url), "utf8");
    assert.match(server, /anonymous,giftCard,generatedAt/);
    assert.match(server, /link:safeString\(b\.link\)/, "o clique manda qual link foi");
});
