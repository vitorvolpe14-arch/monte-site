// Testes do PDF do Relatório (report-pdf.js), montado no painel com a pdf-lib (vendor/).
// Rodar: node --test scripts/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const PDFLib = require("../vendor/pdf-lib-1.17.1.min.js");
const R = require("../report-pdf.js");
const read = name => readFileSync(new URL("../" + name, import.meta.url), "utf8");

const model = (over = {}) => ({
    brand: "MONTÊ",
    title: "Relatório de dezembro de 2026",
    generated: "Gerado em 20/12/2026 às 19:20",
    notes: [{ text: "2 peças vendidas estão sem preço de custo.", alert: true }, { text: "O mês ainda não acabou." }],
    kpis: [
        { label: "Faturamento", value: "R$ 19.375,99", sub: "+65% vs novembro (R$ 11.736,45)", tone: "up" },
        { label: "Lucro real", value: "R$ 10.330,48", sub: "margem de 53%" },
        { label: "Meta do mês", value: "56%", sub: "de R$ 34.378,24", meter: 0.56 }
    ],
    sections: [
        { type: "summary", title: "Resumo de dezembro", hint: "O veredito olha o faturamento e o lucro real contra novembro.", verdict: "good", verdictText: "Mês muito bom até agora",
            lead: "Dezembro (até o dia 20) faturou R$ 19.375,99 em 36 vendas, 65% a mais que novembro no mesmo período.",
            signals: [{ text: "Faturamento +65% vs novembro", tone: "good" }, { text: "Ritmo para 88% da meta", tone: "neutral" }, { text: "Lucro real −12%", tone: "bad" }],
            blocks: [
                { title: "Onde o dinheiro mais foi gasto", costs: [{ name: "Custo das bolsas vendidas", valueText: "R$ 6.100,00", share: 1, sub: "31% do faturamento · +53% vs novembro" }], items: ["Os custos levaram 47% do faturamento."] },
                { title: "Pontos de atenção", attention: true, items: ["2 peças vendidas estão sem preço de custo."] }
            ] },
        { type: "donut", title: "Canais de venda", center: "R$ 19,4 mil", centerSub: "36 vendas", parts: [
            { label: "Site", sub: "20 vendas", valueText: "R$ 11.000,00", pct: "57%", share: 0.57, color: "s1" },
            { label: "Outras", sub: "emoji 😀 e sinal − no texto", valueText: "R$ 8.375,99", pct: "43%", share: 0.43, color: "hatch" }
        ] },
        { type: "donut", title: "Entrega", center: "36", centerSub: "vendas", parts: [{ label: "Retirada", valueText: "36 vendas", pct: "100%", share: 1, color: "s1" }] },
        { type: "donut", title: "Destino do dinheiro", parts: [], empty: "Nada retirado no mês." },
        { type: "columns", title: "Faturamento por dia", items: Array.from({ length: 31 }, (_, i) => ({ label: String(i + 1), value: i % 3 ? 500 * i : 0 })) },
        { type: "columns", title: "Últimos 6 meses", allLabels: true, items: [{ label: "nov", value: 0, muted: true }, { label: "dez", value: 19375.99 }] },
        { type: "rank", title: "Bolsas mais vendidas", items: [{ name: "Bolsa Tiracolo", valueText: "R$ 3.000,00", share: 1, sub: "8 peças" }] },
        { type: "rank", title: "Objetivos", items: [], empty: "Nenhum objetivo em aberto agora." },
        { type: "lists", title: "Reposições, custos e retiradas", blocks: [
            { title: "Custos fixos", totalText: "R$ 500,00", cols: [{ label: "Data", w: 72 }, { label: "Observação" }, { label: "Valor", w: 100, align: "right" }], rows: [["05/12/2026", "Contador", "R$ 500,00"]] },
            { title: "Retiradas", totalText: "R$ 0,00", cols: [{ label: "Data", w: 72 }, { label: "Destino" }, { label: "Valor", w: 100, align: "right" }], rows: [], empty: "Nenhuma retirada em dezembro." }
        ] }
    ],
    ...over
});

test("texto: acentos ficam, o que a Helvetica não tem é trocado", () => {
    assert.equal(R.cleanText("Relatório de março · ação ç ã õ ê — “ok” …"), "Relatório de março · ação ç ã õ ê — “ok” …");
    assert.equal(R.cleanText("▲ 65% e − 3"), "+ 65% e - 3");
    assert.equal(R.cleanText("R$\u00a01.234,56"), "R$\u00a01.234,56");
    assert.equal(R.cleanText("R$\u202f10"), "R$ 10");
    assert.equal(R.cleanText("bolsa 😀"), "bolsa ?");
    assert.equal(R.cleanText("linha\nnova"), "linha nova");
    assert.equal(R.cleanText(null), "");
});

test("monta o PDF do relatório com título e páginas", async () => {
    const bytes = await R.build(PDFLib, model());
    assert.equal(Buffer.from(bytes.slice(0, 5)).toString(), "%PDF-");
    const doc = await PDFLib.PDFDocument.load(bytes);
    assert.ok(doc.getPageCount() >= 1);
    assert.equal(doc.getTitle(), "Relatório de dezembro de 2026");
    const [w, h] = [doc.getPage(0).getWidth(), doc.getPage(0).getHeight()];
    assert.ok(Math.abs(w - 595.28) < 0.1 && Math.abs(h - 841.89) < 0.1, "A4 em pé");
});

test("mês sem nada e tabela comprida (vira mais de uma página)", async () => {
    const empty = await R.build(PDFLib, { title: "Relatório de janeiro de 2027", kpis: [], sections: [
        { type: "donut", title: "Canais", parts: [] }, { type: "columns", title: "Por dia", items: [] }, { type: "rank", title: "Top", items: [] }
    ] });
    assert.equal((await PDFLib.PDFDocument.load(empty)).getPageCount(), 1);
    const rows = Array.from({ length: 120 }, (_, i) => ["01/12/2026", "Reposição " + i, String(i), "R$ 10,00"]);
    const long = await R.build(PDFLib, model({ sections: [{ type: "lists", title: "Listas", blocks: [{ title: "Reposições", totalText: "R$ 1.200,00", cols: [{ label: "Data", w: 72 }, { label: "Situação" }, { label: "Peças", w: 60, align: "right" }, { label: "Total", w: 100, align: "right" }], rows }] }] }));
    assert.ok((await PDFLib.PDFDocument.load(long)).getPageCount() >= 3);
});

test("resumo do mês no PDF: veredito, sinais e blocos compridos passam de página", async () => {
    const items = Array.from({ length: 80 }, (_, i) => `Item ${i + 1} do panorama, com texto comprido o bastante para quebrar em mais de uma linha no PDF do relatório do mês.`);
    const bytes = await R.build(PDFLib, model({ kpis: [], notes: [], sections: [{ type: "summary", title: "Resumo de novembro", verdict: "bad", verdictText: "Mês no prejuízo", lead: "Novembro fechou com prejuízo.", signals: Array.from({ length: 12 }, (_, i) => ({ text: `Sinal número ${i + 1}`, tone: i % 2 ? "bad" : "neutral" })), blocks: [{ title: "Vendas", items }] }] }));
    assert.ok((await PDFLib.PDFDocument.load(bytes)).getPageCount() >= 2);
    const empty = await R.build(PDFLib, model({ kpis: [], notes: [], sections: [{ type: "summary", title: "Resumo de janeiro", verdict: "empty", verdictText: "Mês sem vendas", lead: "Janeiro não teve vendas.", signals: [], blocks: [] }] }));
    assert.equal((await PDFLib.PDFDocument.load(empty)).getPageCount(), 1);
    assert.equal(R.cleanText("R$ 500,00 → R$ 1.790,00"), "R$ 500,00 -> R$ 1.790,00");
});

test("painel: resumo do mês no alto do relatório e no PDF", () => {
    const html = read("admin.html"), report = read("admin-report.js");
    const grid = html.indexOf('class="report-grid"'), summary = html.indexOf('id="rpSummary"'), split = html.indexOf('id="rpSplit"');
    assert.ok(grid > 0 && grid < summary && summary < split, "o resumo é o primeiro quadro do relatório");
    assert.match(report, /ReportCalc\.monthSummary\(/);
    assert.match(report, /sections: \[\s*section\("rpSummary", "rpSummaryTitle", "rpSummaryHint"\)/, "o resumo é a primeira seção do PDF");
});

test("painel: o botão monta o PDF (a impressão do navegador não abre no app do iPhone)", () => {
    const html = read("admin.html"), report = read("admin-report.js");
    assert.match(html, /id="reportPrint"/);
    assert.match(html, /<script src="report-pdf\.js\?v=[^"]+"><\/script>/, "report-pdf.js no admin.html");
    assert.ok(!/reportPrint[^\n]*window\.print/.test(report), "sem window.print no botão");
    assert.match(report, /on\("reportPrint", "click", saveReportPdf\)/);
    const lib = report.match(/s\.src = "\/(vendor\/[^"]+)"/);
    assert.ok(lib && existsSync(new URL("../" + lib[1], import.meta.url)), "a pdf-lib está em vendor/");
});
