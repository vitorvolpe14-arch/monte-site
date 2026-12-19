// Quadro "Valor líquido na InfinitePay": cada venda conta uma vez só.
// Rodar: node --test scripts/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const src = readFileSync(new URL("../admin.js", import.meta.url), "utf8");
// Copia uma função de admin.js (do "function nome(" até a chave que fecha).
function fn(name) {
    const start = src.indexOf("function " + name + "(");
    assert.ok(start >= 0, "falta " + name);
    let i = src.indexOf("{", start), depth = 0;
    for (; i < src.length; i++) { if (src[i] === "{") depth++; else if (src[i] === "}" && --depth === 0) break; }
    return src.slice(start, i + 1);
}

function load(ctx) {
    vm.createContext(ctx);
    vm.runInContext(["saleKey", "sumTotal", "sumPay", "netTotals"].map(fn).join("\n"), ctx);
    return ctx;
}

const t = (d, h) => new Date(`${d}T${h}:00`).getTime();

test("venda da Olist do último dia do relatório, já cobrada nele, não conta duas vezes", () => {
    // Relatório gerado em 02/12 às 20:18: a venda 232 da Olist (02/12, R$ 514) já tem a cobrança;
    // o Pix de R$ 219,50 (01/12) não tem venda na Olist; a 233 (03/12) vem depois do relatório.
    const tx514 = { valor: 514, liquido: 477.97, taxa: 36.03, site: false, time: t("2026-12-02", "11:03") };
    const tx219 = { valor: 219.5, liquido: 219.5, taxa: 0, site: false, time: t("2026-12-01", "09:27") };
    const s232 = { source: "olist", time: t("2026-12-02", "12:00"), total: 514, olist: { id: 232 }, pay: { sale: 514, paid: 514, fee: 16.5, net: 497.5, interest: 0, estimated: true } };
    const s233 = { source: "olist", time: t("2026-12-03", "12:00"), total: 508.05, olist: { id: 233 }, pay: { sale: 508.05, paid: 508.05, fee: 15.75, net: 492.3, interest: 0, estimated: true } };
    const until = t("2026-12-02", "20:18");
    const ctx = load({
        dashSource: "all",
        ipReport: { coverage: [{ from: "2019-01-01", to: "2026-12-02", until: new Date(until).toISOString() }] },
        window: { InfinitePayReport: {} },
        dashRows: () => [s232, s233],
        ipTxIn: (a, b) => [tx219, tx514].filter(x => x.time >= a && x.time <= b),
        // Como em admin.js: na Olist (sem detail_at aqui), o último dia só está coberto se o relatório foi do fim do dia.
        saleCovered: s => s.source === "site" ? s.time <= until : s.time < t("2026-12-02", "00:00"),
        ipMatches: () => ({ saleTxs: new Map([["l:232", [tx514]]]) }),
        balancePayments: () => ({ list: [], paid: 0 }),
    });
    const T = ctx.netTotals({ start: t("2026-12-01", "00:00"), end: t("2026-12-05", "23:59") });
    assert.equal(T.sold, 1022.05);
    assert.deepEqual(T.calc.map(s => s.olist.id), [233]);
    assert.equal(T.charged, 219.5 + 514 + 508.05);
    assert.equal(T.fee, 36.03 + 15.75);
    assert.equal(T.net, Math.round((219.5 + 477.97 + 492.3) * 100) / 100);
});
