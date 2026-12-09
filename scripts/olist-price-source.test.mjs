// Testes de qual preço da Olist o produto segue: o do produto pai ou o das cores
// (backend/olist-price-source.js). Rodar: node --test scripts/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { olistPriceSourceChange } = require("../backend/olist-price-source.js");

const conf = (parents, colors) => ({ parents, colors });

test("sem conferência anterior, nada muda", () => {
    assert.equal(olistPriceSourceChange(null, conf({ 1: { price: 499, promo: null } }, [{ sku: "A", price: 529, promo: null }])), null);
    // Conferência no formato antigo (sem "parents"): não dá para saber o que mudou.
    assert.equal(olistPriceSourceChange({ parent: { price: 529 }, colors: [{ sku: "A", price: 529 }] },
        conf({ 1: { price: 499, promo: null } }, [{ sku: "A", price: 529, promo: null }])), null);
});

test("nada mudou na Olist: nada muda", () => {
    const now = conf({ 1: { price: 499, promo: null } }, [{ sku: "A", price: 529, promo: null }]);
    assert.equal(olistPriceSourceChange(now, now), null);
});

test("Bag Escócia: a loja mudou o preço do produto pai (529 → 499) e as cores ficaram em 529: segue o pai", () => {
    const prev = conf({ 1: { price: 529, promo: null } }, [{ sku: "SKOTLAND-1", price: 529, promo: null }, { sku: "SKOTLAND-2", price: 529, promo: null }]);
    const now = conf({ 1: { price: 499, promo: null } }, [{ sku: "SKOTLAND-1", price: 529, promo: null }, { sku: "SKOTLAND-2", price: 529, promo: null }]);
    assert.equal(olistPriceSourceChange(prev, now), "pai");
});

test("promoção criada só no produto pai: segue o pai", () => {
    const prev = conf({ 1: { price: 499, promo: null } }, [{ sku: "A", price: 499, promo: null }]);
    const now = conf({ 1: { price: 499, promo: 399 } }, [{ sku: "A", price: 499, promo: null }]);
    assert.equal(olistPriceSourceChange(prev, now), "pai");
});

test("a loja mudou o preço de uma cor e o pai ficou igual: segue as cores", () => {
    const prev = conf({ 1: { price: 399, promo: null } }, [{ sku: "A", price: 399, promo: null }, { sku: "B", price: 399, promo: null }]);
    const now = conf({ 1: { price: 399, promo: null } }, [{ sku: "A", price: 449, promo: null }, { sku: "B", price: 399, promo: null }]);
    assert.equal(olistPriceSourceChange(prev, now), "cor");
});

test("pai e cores mudaram juntos: nada muda (os dois dizem a mesma coisa)", () => {
    const prev = conf({ 1: { price: 529, promo: null } }, [{ sku: "A", price: 529, promo: null }]);
    const now = conf({ 1: { price: 499, promo: null } }, [{ sku: "A", price: 499, promo: null }]);
    assert.equal(olistPriceSourceChange(prev, now), null);
});

test("cor sem preço próprio na Olist, ou cor nova na conferência, não conta como mudança da cor", () => {
    const prev = conf({ 1: { price: 529, promo: null } }, [{ sku: "A", price: null, promo: null }]);
    const now = conf({ 1: { price: 499, promo: null } }, [{ sku: "A", price: null, promo: null }, { sku: "B", price: 529, promo: null }]);
    assert.equal(olistPriceSourceChange(prev, now), "pai");
});

test("produto pai sem preço (ou que não estava na conferência anterior) não conta como mudança do pai", () => {
    const prev = conf({ 1: { price: 499, promo: null } }, [{ sku: "A", price: 529, promo: null }]);
    assert.equal(olistPriceSourceChange(prev, conf({ 1: { price: null, promo: null } }, [{ sku: "A", price: 529, promo: null }])), null);
    assert.equal(olistPriceSourceChange(prev, conf({ 2: { price: 399, promo: null } }, [{ sku: "A", price: 529, promo: null }])), null);
});

test("centavos de diferença por arredondamento não contam", () => {
    const prev = conf({ 1: { price: 499, promo: null } }, [{ sku: "A", price: 529, promo: null }]);
    const now = conf({ 1: { price: 499.001, promo: null } }, [{ sku: "A", price: "529.00", promo: null }]);
    assert.equal(olistPriceSourceChange(prev, now), null);
});
