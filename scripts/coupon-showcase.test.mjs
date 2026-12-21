// Testes do valor no Pix com o cupom da vitrine abaixo do preço de cada peça (script.js): a conta é a
// mesma do checkout (desconto do Pix por unidade, cupom depois dele, centavos da InfinitePay) e
// a linha só aparece com o cupom que o servidor manda em /api/promocoes.
// Rodar: node --test scripts/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";

const require = createRequire(import.meta.url);
const { couponDiscountCents } = require("../backend/coupon-discount.js");
const { infinitePayPixQuote } = require("../backend/pix-discount.js");

const source = readFileSync(new URL("../script.js", import.meta.url), "utf8");
const server = readFileSync(new URL("../backend/server.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../style.css", import.meta.url), "utf8");
const admin = readFileSync(new URL("../admin.js", import.meta.url), "utf8");
const adminHtml = readFileSync(new URL("../admin.html", import.meta.url), "utf8");
const sql = readFileSync(new URL("../backend/sql/cupom-vitrine.sql", import.meta.url), "utf8");

// Texto de uma função do script.js, da palavra "function" até a chave que a fecha.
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

const context = { COUPON_MIN_UNIT_CENTS: 100 };
vm.runInNewContext(
    functionSource(source, "infinitePayPixTotalCents") + "\n" + functionSource(source, "couponShowcaseCents") +
    "\nthis.couponShowcaseCents = couponShowcaseCents;",
    context
);
const showcase = (price, coupon, options) => context.couponShowcaseCents(price, coupon, options);

const MONTE10 = { code: "MONTE10", discount_type: "percent", discount_value: 5, exclude_sale: false };

// O que o servidor cobra no Pix por uma peça sozinha na sacola, sem frete
// (backend/coupon-discount.js e backend/pix-discount.js): 5% por unidade e o cupom depois.
function serverPixCents(price, coupon, pixPercent) {
    const unit = Math.round(price * 100);
    const link = unit - couponDiscountCents(coupon, [{ quantity: 1, unitCents: unit, sale: false }]);
    if (!(pixPercent > 0)) return link;
    const pixBase = Math.round(unit * (100 - pixPercent) / 100);
    const pix = pixBase - couponDiscountCents(coupon, [{ quantity: 1, unitCents: pixBase, sale: false }]);
    return infinitePayPixQuote(link, pix).cents;
}

test("bolsa de R$ 489,00 com o MONTE10: R$ 441,28 no Pix (perto de 10%)", () => {
    assert.equal(showcase(489, MONTE10, { pixPercent: 5 }), 44128);
    // O Pix sai com quase 10% (9,76%) de desconto: o cupom vale sobre o preço já com o Pix.
    assert.ok(Math.abs((48900 - 44128) / 48900 - 0.0976) < 0.0005);
});

test("mesma conta do servidor em vários preços, cupons e percentuais do Pix", () => {
    const coupons = [
        MONTE10,
        { code: "DEZ", discount_type: "percent", discount_value: 10 },
        { code: "CINQUENTA", discount_type: "fixed", discount_value: 50 }
    ];
    for (let cents = 4990; cents < 200000; cents += 1373) {
        for (const coupon of coupons) {
            for (const pixPercent of [0, 5, 7.5]) {
                const price = cents / 100;
                assert.equal(showcase(price, coupon, { pixPercent }), serverPixCents(price, coupon, pixPercent),
                    `${price} ${coupon.code} Pix ${pixPercent}%`);
            }
        }
    }
});

test("sem desconto do Pix, é o preço com o cupom", () => {
    assert.equal(showcase(489, MONTE10, { pixPercent: 0 }), 46455);
});

test("cupom que não vale na SALE não aparece nas peças da SALE", () => {
    const noSale = { ...MONTE10, exclude_sale: true };
    assert.equal(showcase(299, noSale, { sale: true, pixPercent: 5 }), null);
    assert.ok(showcase(299, noSale, { sale: false, pixPercent: 5 }));
    assert.ok(showcase(299, MONTE10, { sale: true, pixPercent: 5 }), "cupom sem a restrição vale na SALE");
});

test("cupom de valor fixo: a peça continua custando pelo menos R$ 1,00", () => {
    const big = { code: "VALE", discount_type: "fixed", discount_value: 500 };
    assert.equal(showcase(120, big, { pixPercent: 0 }), 100);
    assert.equal(showcase(1, big, { pixPercent: 0 }), null);
    assert.equal(showcase(0, MONTE10, { pixPercent: 5 }), null);
});

test("sem cupom ou cupom sem desconto: nada", () => {
    assert.equal(showcase(489, null, { pixPercent: 5 }), null);
    assert.equal(showcase(489, { code: "X", discount_type: "percent", discount_value: 0 }, { pixPercent: 5 }), null);
});

test("site: a linha fica abaixo do preço no cartão da peça e na página da bolsa, e vem do /api/promocoes", () => {
    const card = functionSource(source, "createProductCard");
    assert.ok(card.indexOf('couponPriceSlot(product, "product-coupon-price")') > card.indexOf('<div class="product-price">'));
    assert.match(card, /refreshCouponPrices\(card\)/);
    const modal = functionSource(source, "openProductModal");
    assert.ok(modal.indexOf("modal-coupon-price") > modal.indexOf("modal-installments"));
    const promos = functionSource(source, "loadStorePromotions");
    assert.match(promos, /showcaseCoupon = body\?\.coupon\?\.code \? body\.coupon : null;/);
    assert.match(promos, /refreshCouponPrices\(\)/);
    // A linha nasce escondida e só aparece preenchida: pequena (11px), em preto forte
    // (branco no fundo preto da SALE), só com o valor no Pix.
    assert.match(functionSource(source, "couponPriceSlot"), / hidden>/);
    assert.match(css, /\.coupon-price\[hidden\] \{ display: none; \}/);
    assert.match(css, /\.coupon-price \{[^}]*font-size: 11px;[^}]*color: #000;/);
    assert.match(css, /\.sale-section \.coupon-price \{ color: #fff; \}/);
    assert.doesNotMatch(functionSource(source, "refreshCouponPrices"), /cartão|showcaseCoupon\.code/);
    // Sem o código, mas a linha diz que o valor é com cupom (só o Pix não chega nele).
    assert.match(functionSource(source, "refreshCouponPrices"), /com\\u00a0cupom/);
});

test("servidor: manda só o cupom marcado que vale agora, sem o id", () => {
    const loader = functionSource(server, "loadShowcaseCoupon");
    assert.match(loader, /show_on_products=eq\.true&active=eq\.true/);
    assert.match(loader, /checkCoupon\(row\.code\)/);
    assert.match(loader, /publicCoupon\(result\.coupon\)/);
    assert.match(server, /storeTopBar\(\), showcaseCoupon\(\)\]\)/);
    assert.match(server, /coupon,\s*promotions:/);
    // Salvar, editar ou excluir cupom no painel atualiza a vitrine.
    assert.equal((server.match(/publicCache\.delete\("showcase_coupon"\)/g) || []).length, 3);
    assert.match(server, /coupon\.show_on_products = b\.show_on_products === true/);
});

test("painel: marcar o cupom da vitrine e a coluna no banco", () => {
    assert.match(adminHtml, /id="couponShowOnProducts" type="checkbox"/);
    assert.match(admin, /show_on_products:\$\("couponShowOnProducts"\)\.checked/);
    assert.match(admin, /\$\("couponShowOnProducts"\)\.checked=!!c\.show_on_products/);
    assert.match(sql, /add column if not exists show_on_products boolean not null default false/);
});
