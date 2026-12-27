// Testes do desconto do site em todas as peças, sem cupom (painel, aba Promoções): no cartão e
// no Pix, somando com o desconto do Pix. A sacola (script.js) precisa fazer a mesma conta que o
// servidor, que é quem define o valor cobrado.
// Rodar: node --test scripts/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";

const require = createRequire(import.meta.url);
const { couponDiscountCents, splitCouponDiscount } = require("../backend/coupon-discount.js");
const { infinitePayPixQuote } = require("../backend/pix-discount.js");

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const site = read("../script.js");
const server = read("../backend/server.js");

// Texto de uma função, da palavra "function" até a chave que a fecha.
function functionSource(text, name) {
    const start = text.indexOf(`function ${name}(`);
    assert.ok(start > -1, `não achei ${name}`);
    let paren = 0, close = -1;
    for (let i = text.indexOf("(", start); i < text.length; i++) {
        if (text[i] === "(") paren++;
        else if (text[i] === ")" && --paren === 0) { close = i; break; }
    }
    let depth = 0;
    for (let i = text.indexOf("{", close); i < text.length; i++) {
        if (text[i] === "{") depth++;
        else if (text[i] === "}" && --depth === 0) return text.slice(start, i + 1);
    }
    throw new Error(`função ${name} sem fim`);
}
const snippet = (text, pattern) => text.match(pattern)[0];

// Totais da sacola do site, com o desconto do site e o do Pix em %.
function siteTotals({ cart, method, site: sitePercent, pix, shipping = 0, coupon = null }) {
    const context = {
        cart, appliedCoupon: coupon, SITE_DISCOUNT_PERCENT: sitePercent, PIX_DISCOUNT_PERCENT: pix,
        COUPON_MIN_UNIT_CENTS: 100, selectedPaymentMethod: method,
        getShippingValue: () => shipping,
        getCartSubtotal: () => cart.reduce((sum, item) => sum + item.price * item.quantity, 0),
        couponEligibleItem: () => true,
        document: { querySelector: () => null }
    };
    vm.runInNewContext(["discountedUnitCents", "infinitePayPixTotalCents", "checkoutTotals"]
        .map(name => functionSource(site, name)).join("\n") +
        "\nthis.totals = checkoutTotals(getCartSubtotal(), selectedPaymentMethod);", context);
    return context.totals;
}

// A conta do /api/criar-checkout, em centavos.
function serverCents({ cart, method, site: sitePercent, pix, shipping = 0, coupon = null }) {
    const unit = (price, percent) => Math.round(Math.round(price * 100) * (100 - percent) / 100);
    const shippingCents = Math.round(shipping * 100);
    const priceFor = (payment, extra = 0) => {
        const lines = cart.map(item => ({ quantity: item.quantity, sale: false, unitCents: unit(item.price, sitePercent + (payment === "pix" ? pix : 0)) }));
        const couponCents = coupon ? couponDiscountCents(coupon, lines) : 0;
        const split = coupon || extra > 0 ? splitCouponDiscount(lines, couponCents, coupon, extra)
            : lines.map(l => [{ quantity: l.quantity, unit_cents: l.unitCents }]);
        return split.flat().reduce((sum, part) => sum + part.quantity * part.unit_cents, 0) + shippingCents;
    };
    const card = priceFor("credit_card");
    if (method !== "pix") return card;
    const pixCents = priceFor("pix");
    const quote = infinitePayPixQuote(card, pixCents);
    if (quote.cents < pixCents && priceFor("pix", pixCents - quote.cents) === quote.cents) return quote.cents;
    return pixCents;
}

const BAG = [{ price: 499, quantity: 1 }];

test("bolsa de R$ 499,00: R$ 474,05 no cartão (5%) e R$ 449,07 no Pix (10%)", () => {
    const card = siteTotals({ cart: BAG, method: "credit_card", site: 5, pix: 5 });
    assert.equal(card.total, 474.05);
    assert.equal(card.siteDiscount, 24.95);
    assert.equal(card.pixDiscount, 0);
    // R$ 449,10 é o 10% cheio; a InfinitePay corta os centavos e a cliente ganha 3 a mais.
    const pix = siteTotals({ cart: BAG, method: "pix", site: 5, pix: 5 });
    assert.equal(pix.total, 449.07);
    assert.equal(pix.siteDiscount, 24.95);
    assert.equal(pix.pixDiscount, 24.98);
});

test("sem o desconto do site, tudo como antes: só o Pix", () => {
    assert.equal(siteTotals({ cart: BAG, method: "credit_card", site: 0, pix: 5 }).total, 499);
    assert.equal(siteTotals({ cart: BAG, method: "pix", site: 0, pix: 5 }).total, 474.05);
});

test("sacola do site e servidor cobram o mesmo, com frete e cupom", () => {
    const carts = [BAG, [{ price: 509, quantity: 1 }, { price: 179, quantity: 2 }], [{ price: 259.9, quantity: 3 }], [{ price: 1299, quantity: 1 }, { price: 89.9, quantity: 1 }]];
    const coupons = [null, { discount_type: "percent", discount_value: 5 }, { discount_type: "fixed", discount_value: 150 }];
    for (const cart of carts) for (const coupon of coupons) for (const shipping of [0, 15, 38.9]) {
        for (const [sitePercent, pix] of [[5, 5], [0, 5], [5, 0], [10, 7.5]]) for (const method of ["pix", "credit_card"]) {
            const options = { cart, method, site: sitePercent, pix, shipping, coupon };
            assert.equal(Math.round(siteTotals(options).total * 100), serverCents(options),
                `${method} site ${sitePercent} pix ${pix} frete ${shipping} ${JSON.stringify(coupon)} ${JSON.stringify(cart)}`);
        }
    }
});

test("servidor: desconto do site desligado, no prazo e vencido", () => {
    const context = {};
    vm.runInNewContext([
        snippet(server, /const STORE_BENEFITS_DEFAULT = \{[\s\S]*?\n\};/).replace("process.env.FREE_SHIPPING_MIN || 599", "599"),
        snippet(server, /const SITE_DISCOUNT_MAX_PERCENT = \d+;/),
        functionSource(server, "normalizeStoreBenefits"),
        functionSource(server, "sitePercentOf"),
        "this.normalize = normalizeStoreBenefits; this.percent = sitePercentOf;"
    ].join("\n"), context);
    const { normalize, percent } = context;
    assert.equal(percent(normalize({})), 0, "sem nada salvo, desligado");
    const saved = normalize({ site_discount: { enabled: true, percent: 5, ends_at: "2026-12-31T03:00:00Z" } });
    assert.equal(percent(saved, Date.parse("2026-12-30T12:00:00Z")), 5);
    assert.equal(percent(saved, Date.parse("2026-12-31T03:00:00Z")), 0, "acabou");
    assert.equal(percent(normalize({ site_discount: { enabled: true, percent: 5 } })), 5, "sem data de fim");
    assert.equal(percent(normalize({ site_discount: { enabled: false, percent: 5 } })), 0);
    assert.equal(normalize({ site_discount: { enabled: true, percent: 90 } }).site_discount.percent, 5, "percentual absurdo não vale");
});

test("servidor e loja: o desconto entra no checkout e chega ao site já conferido", () => {
    assert.match(server, /unitCents: pixDiscountedUnitCents\(item\.price, sitePercent \+ \(method === "pix" \? pixPercent : 0\)\)/);
    assert.match(server, /site_discount: \{ enabled: sitePercent > 0, percent: sitePercent, ends_at: sitePercent > 0 \? stored\.site_discount\.ends_at : null \}/);
    // Sem cupom da vitrine: o valor abaixo do preço é o do Pix, sem "com cupom".
    assert.doesNotMatch(site, /showcaseCoupon|com\\u00a0cupom/);
    assert.match(functionSource(site, "createProductCard"), /\$\{pixPriceSlot\(product\)\}/);
    assert.match(functionSource(site, "refreshPriceLines"), /no\\u00a0Pix/);
});

test("painel, página do pedido e SQL", () => {
    const admin = read("../admin.js");
    const adminHtml = read("../admin.html");
    for (const id of ["benefitSiteOn", "benefitSitePercent", "benefitSiteEnds"]) assert.match(adminHtml, new RegExp(`id="${id}"`));
    assert.match(admin, /site_discount:\{enabled:\$\("benefitSiteOn"\)\.checked/);
    assert.doesNotMatch(admin + adminHtml, /couponShowOnProducts|show_on_products/);
    assert.match(read("../minhas-compras.js"), /<p>Desconto <strong>/);
    assert.match(read("../index.html"), /<dt id="noteDiscountLabel">/);
    assert.match(read("../backend/sql/desconto-site.sql"), /"site_discount": \{"enabled": true, "percent": 5/);
});
