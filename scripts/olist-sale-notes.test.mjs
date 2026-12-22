// Avisos da Visão geral sobre as vendas lançadas há pouco na Olist (olistSaleNotes, em admin.js).
// Caso real (22/12/2026): a loja vendeu R$ 489,05 em 21/12 (3x, sem lançar na Olist) e de novo em
// 22/12 (à vista, nº 262). O painel ligou a 262 à cobrança de 21/12 e a venda do dia 22 sumiu das
// contas até o relatório novo, sem dizer nada.
// Rodar: TZ=America/Sao_Paulo node --test scripts/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const R = createRequire(import.meta.url)("../infinitepay-report.js");
const src = readFileSync(new URL("../admin.js", import.meta.url), "utf8");
// Copia uma função de admin.js (do "function nome(" até a chave que fecha).
function fn(name) {
    const start = src.indexOf("function " + name + "(");
    assert.ok(start >= 0, "falta " + name);
    let i = src.indexOf("{", start), depth = 0;
    for (; i < src.length; i++) { if (src[i] === "{") depth++; else if (src[i] === "}" && --depth === 0) break; }
    return src.slice(start, i + 1);
}
const NOW = Date.parse("2026-12-22T12:20:00-03:00");
const charge = (data, hora, valor) => {
    const t = { data, hora, valor, liquido: valor, parcelas: 3, meio: "Crédito", tipo: "Link de Pagamento", identificador: data + hora };
    return { ...t, time: R.txTime(t), site: false };
};
const sale = (numero, data, total, parcelas = 3) => ({ pagamento_info: { parcelas }, id: numero, numero, data, total, situacao: 1, origem: 1, itens: [{ sku: "X", descricao: "Bag", valor: total, quantidade: 1 }], pagamento: "INFINITY CREDITO-DEBITO", detail_at: data + "T18:00:00.000Z" });

function load({ transactions = [], olistSales = [], until = "2026-12-21T15:53:25.000Z", to = "2026-12-21", dashSource = "all" }) {
    const ctx = {
        window: { InfinitePayReport: R }, orders: [], products: [], olistSales, olistSaleSituations: [1, 3, 4, 5, 6, 7], dashSource, ipMatchCache: null, DAY_MS: 86400000,
        ipReport: { transactions, coverage: [{ from: "2019-01-01", to, until }] },
        money: v => "R$ " + Number(v).toFixed(2).replace(".", ",")
    };
    vm.createContext(ctx);
    vm.runInContext('const SALE_STATUSES=["paid","processing","shipped","delivered"];' + ["isTestOrder", "realOrders", "saleTime", "realSales", "soldItems", "paymentLabel", "olistChannel", "siteSaleRows", "productsBySku", "olistSaleRows", "dashRows", "dashSales", "saleKey", "ymd", "fromYmd", "ymdBr", "ipCovered", "saleCovered", "ipMatches", "olistSaleNotes"].map(fn).join("\n"), ctx);
    return ctx;
}

test("venda lançada na Olist um dia depois do pagamento: conta uma vez só, no dia do pagamento, e o painel avisa", () => {
    const ctx = load({ transactions: [charge("2026-12-21", "12:40", 489.05)], olistSales: [sale(262, "2026-12-22", 489.05)] });
    const rows = ctx.dashSales("all");
    assert.equal(rows.length, 1);
    assert.equal(rows[0].total, 489.05);
    assert.equal(ctx.ymd(rows[0].time), "2026-12-21");
    assert.equal(rows[0].items.length, 1, "a bolsa entra na conta");
    const notes = Array.from(ctx.olistSaleNotes(NOW));
    assert.equal(notes.length, 1);
    assert.match(notes[0], /nº 262/);
    assert.match(notes[0], /R\$ 489,05/);
    assert.match(notes[0], /21\/12\/2026, às 12:40/);
});

test("venda nova de mesmo valor, com outras parcelas, conta no dia dela mesmo antes do relatório novo", () => {
    const ctx = load({ transactions: [charge("2026-12-21", "12:40", 489.05)], olistSales: [sale(262, "2026-12-22", 489.05, 1)] });
    const rows = ctx.dashSales("all");
    assert.deepEqual(Array.from(rows, s => [ctx.ymd(s.time), s.source, s.total]).sort(), [["2026-12-21", "infinitepay", 489.05], ["2026-12-22", "olist", 489.05]]);
    assert.equal(ctx.olistSaleNotes(NOW).length, 0);
});

test("outra venda do mesmo valor: o relatório novo separa as duas e o aviso some", () => {
    const ctx = load({
        transactions: [charge("2026-12-21", "12:40", 489.05), charge("2026-12-22", "11:20", 489.05)],
        olistSales: [sale(262, "2026-12-22", 489.05)],
        to: "2026-12-22", until: "2026-12-22T21:00:00.000Z"
    });
    const rows = ctx.dashSales("all");
    assert.deepEqual(Array.from(rows, s => [ctx.ymd(s.time), s.source]).sort(), [["2026-12-21", "infinitepay"], ["2026-12-22", "olist"]]);
    assert.equal(ctx.olistSaleNotes(NOW).length, 0);
});

test("venda da Olist sem cobrança no relatório: o painel avisa que ela ficou fora da conta", () => {
    const ctx = load({ olistSales: [sale(260, "2026-12-18", 479.55), sale(200, "2026-12-01", 300)] });
    const notes = Array.from(ctx.olistSaleNotes(NOW));
    assert.equal(notes.length, 1, "só as vendas dos últimos 7 dias");
    assert.match(notes[0], /nº 260/);
    assert.match(notes[0], /não entrou/);
});

test("venda contada normalmente não gera aviso; em \"Site\", nenhum aviso da Olist", () => {
    const same = load({ transactions: [charge("2026-12-20", "10:00", 500)], olistSales: [sale(261, "2026-12-20", 500), sale(263, "2026-12-22", 389)] });
    assert.equal(same.olistSaleNotes(NOW).length, 0);
    const site = load({ transactions: [charge("2026-12-21", "12:40", 489.05)], olistSales: [sale(262, "2026-12-22", 489.05)], dashSource: "site" });
    assert.equal(site.olistSaleNotes(NOW).length, 0);
});

test("venda paga por Pix e devolvida: sai das contas e o painel pede para cancelar na Olist", () => {
    const pix = (data, hora, valor) => ({ ...charge(data, hora, valor), parcelas: 1, meio: "Pix", tipo: "Conta Inteligente", returned: Date.parse("2026-12-22T09:32:00-03:00") });
    const s = { ...sale(260, "2026-12-18", 479.55, 1), pagamento: "INFINITY PIX", itens: [{ sku: "X", descricao: "Bag", valor: 489, quantidade: 1 }] };
    const ctx = load({ olistSales: [s] });
    ctx.ipReport.returned = [pix("2026-12-10", "15:43", 247.28), pix("2026-12-18", "19:48", 244.5), pix("2026-12-18", "19:53", 244.5)];
    assert.equal(ctx.dashSales("all").length, 0);
    const notes = Array.from(ctx.olistSaleNotes(NOW));
    assert.equal(notes.length, 1);
    assert.match(notes[0], /nº 260/);
    assert.match(notes[0], /devolvido à cliente/);
    assert.match(notes[0], /Cancele a venda na Olist/);
});
