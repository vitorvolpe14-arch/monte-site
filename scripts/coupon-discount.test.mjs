// Testes do desconto do cupom (backend/coupon-discount.js), com o cupom que não vale na SALE.
// Rodar: node --test scripts/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { couponAppliesTo, couponDiscountCents, splitCouponDiscount } = require("../backend/coupon-discount.js");

const total = split => split.flat().reduce((sum, part) => sum + part.quantity * part.unit_cents, 0);
const mirela = { discount_type: "percent", discount_value: 5, exclude_sale: true };
const comum = { discount_type: "percent", discount_value: 5, exclude_sale: false };

test("cupom comum desconta em todas as peças, como antes", () => {
    const lines = [{ quantity: 1, unitCents: 49900, sale: false }, { quantity: 1, unitCents: 29900, sale: true }];
    assert.equal(couponDiscountCents(comum, lines), 3990);
    const split = splitCouponDiscount(lines, 3990, comum);
    assert.equal(total(split), 79800 - 3990);
});

test("cupom que não vale na SALE desconta só as peças fora da SALE", () => {
    const lines = [{ quantity: 1, unitCents: 49900, sale: false }, { quantity: 2, unitCents: 29900, sale: true }];
    const cents = couponDiscountCents(mirela, lines);
    assert.equal(cents, 2495);
    const split = splitCouponDiscount(lines, cents, mirela);
    assert.deepEqual(split[1], [{ quantity: 2, unit_cents: 29900 }]);
    assert.equal(total(split), 49900 + 59800 - 2495);
});

test("valor fixo não passa do valor das peças fora da SALE", () => {
    const fixo = { discount_type: "fixed", discount_value: 100, exclude_sale: true };
    const lines = [{ quantity: 1, unitCents: 5000, sale: false }, { quantity: 1, unitCents: 29900, sale: true }];
    assert.equal(couponDiscountCents(fixo, lines), 4900);
});

test("sacola só com peças da SALE: o cupom não vale", () => {
    const lines = [{ quantity: 1, unitCents: 29900, sale: true }];
    assert.equal(couponAppliesTo(mirela, lines), false);
    assert.equal(couponDiscountCents(mirela, lines), 0);
    assert.equal(couponAppliesTo(comum, lines), true);
    assert.equal(couponAppliesTo(mirela, [...lines, { quantity: 1, unitCents: 100, sale: false }]), true);
});

test("centavos extras do Pix vão para todas as peças, o cupom só para as fora da SALE", () => {
    const lines = [{ quantity: 1, unitCents: 47405, sale: false }, { quantity: 1, unitCents: 28405, sale: true }];
    const cents = couponDiscountCents(mirela, lines);
    const split = splitCouponDiscount(lines, cents, mirela, 3);
    assert.equal(total(split), 47405 + 28405 - cents - 3);
    assert.ok(split[1][0].unit_cents >= 28405 - 3);
});
