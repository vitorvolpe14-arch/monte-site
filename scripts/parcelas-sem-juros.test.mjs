// Parcelas sem juros: o número que o site mostra é o mesmo que vai no link da InfinitePay.
// Rodar: node --test scripts/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const site = read("script.js"), server = read("backend/server.js");
const count = text => Number(text.match(/const INTEREST_FREE_INSTALLMENTS = (\d+);/)[1]);

test("site, página e link de pagamento combinam em 5x", () => {
    assert.equal(count(site), 5);
    assert.equal(count(server), 5);
    assert.match(server, /const linkOptions = INFINITEPAY_API_KEY \? \{[^;]*assured_installments: INTEREST_FREE_INSTALLMENTS,/);
    assert.match(read("index.html"), /id="cardInstallments">5x sem juros · até 10x</);
});

test("a parcela mostrada nunca passa do total", () => {
    const source = site.slice(site.indexOf("const INTEREST_FREE_INSTALLMENTS"), site.indexOf("function shippingPriceFor("));
    const context = { formatPrice: value => value.toFixed(2) };
    vm.runInNewContext(source + "\nthis.text = installmentText;", context);
    assert.equal(context.text(474.05), "5x de 94.81 sem\u00a0juros");
    assert.equal(context.text(499), "5x de 99.80 sem\u00a0juros");
    assert.equal(context.text(100.04), "5x de 20.00 sem\u00a0juros");
});

test("venda em 5x sem juros: a taxa de 5x sai da loja no líquido", () => {
    const { infinitePayNet } = createRequire(import.meta.url)("../backend/infinitepay-fees.js");
    const n = infinitePayNet({
        status: "paid", total: 474.05, paid_at: "2026-12-30T15:00:00Z",
        payments: [{ status: "paid", capture_method: "credit_card", installments: 5, amount: 474.05, paid_amount: 474.05 }]
    });
    assert.deepEqual([n.installments, n.interest, n.fee_percent, n.fee, n.net], [5, 0, 8.8, 41.71, 432.34]);
});
