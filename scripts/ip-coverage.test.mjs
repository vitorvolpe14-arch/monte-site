// Dias cobertos pelo Relatório de Vendas da InfinitePay: nesses dias o faturamento da Visão geral,
// do Lucro real e do Relatório é o total cobrado no relatório, para bater com o app.
// Rodar: TZ=America/Sao_Paulo node --test scripts/*.test.mjs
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
const t = (d, h) => new Date(`${d}T${h}:00`).getTime();

function load(ctx) {
    vm.createContext(ctx);
    vm.runInContext(["ymd", "fromYmd", "ipCovered", "saleCovered", "saleKey", "paymentLabel", "dashSales"].map(fn).join("\n"), ctx);
    return ctx;
}

// Relatório gerado em 18/12 às 20:01 (como o do dono). A Olist só tem o dia da venda: no último
// dia do relatório, a venda conta como coberta quando o painel já a conhecia antes dele (detail_at).
const until = new Date(t("2026-12-18", "20:01")).toISOString();
const coverage = [{ from: "2019-01-01", to: "2026-12-18", until }];
const olistSale = (id, day, total, detailAt) => ({ source: "olist", time: t(day, "12:00"), total, olist: { id, detail_at: detailAt }, pay: null, items: [] });

test("venda da Olist do último dia, já lida antes do relatório e sem cobrança nele, fica de fora", () => {
    const tx = { data: "2026-12-18", hora: "15:49", meio: "Crédito", tipo: "Link de Pagamento", valor: 479.55, liquido: 445.94, site: false, time: t("2026-12-18", "15:49") };
    const paid = olistSale(258, "2026-12-18", 479.55, new Date(t("2026-12-18", "16:04")).toISOString());
    const noCharge = olistSale(260, "2026-12-18", 479.55, new Date(t("2026-12-18", "19:54")).toISOString());
    const ctx = load({
        ipReport: { coverage, transactions: [tx] },
        window: { InfinitePayReport: {} },
        dashSource: "all",
        dashRows: () => [paid, noCharge],
        ipMatches: () => ({ saleTxs: new Map([["l:258", [tx]]]) })
    });
    const rows = ctx.dashSales("all");
    assert.deepEqual(Array.from(rows, s => s.olist && s.olist.id), [258]);
    assert.equal(rows.reduce((n, s) => n + s.total, 0), 479.55);
    assert.equal(ctx.saleCovered(noCharge), true);
});

test("venda da Olist do último dia lida só depois do relatório continua contando", () => {
    const late = olistSale(261, "2026-12-18", 389, new Date(t("2026-12-18", "21:30")).toISOString());
    const unread = olistSale(262, "2026-12-18", 299, null);
    const next = olistSale(263, "2026-12-19", 449, new Date(t("2026-12-19", "10:00")).toISOString());
    const ctx = load({
        ipReport: { coverage, transactions: [] },
        window: { InfinitePayReport: {} },
        dashSource: "all",
        dashRows: () => [late, unread, next],
        ipMatches: () => ({ saleTxs: new Map() })
    });
    assert.equal(ctx.saleCovered(late), false);
    assert.equal(ctx.saleCovered(unread), false);
    assert.equal(ctx.saleCovered(next), false);
    assert.deepEqual(Array.from(ctx.dashSales("all"), s => s.olist.id), [261, 262, 263]);
});

test("dias antes do último continuam cobertos; pedido do site usa a hora exata", () => {
    const ctx = load({ ipReport: { coverage, transactions: [] }, window: { InfinitePayReport: {} } });
    assert.equal(ctx.saleCovered(olistSale(250, "2026-12-17", 400, null)), true);
    const site = (h) => ({ source: "site", time: t("2026-12-18", h), total: 500, order: { id: "o" + h } });
    assert.equal(ctx.saleCovered(site("19:59")), true);
    assert.equal(ctx.saleCovered(site("20:30")), false);
});
