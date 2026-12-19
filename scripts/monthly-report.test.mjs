// Aviso do relatório do mês (backend/monthly-report.js e o texto da notificação).
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const R = require("../backend/monthly-report.js");
const P = require("../backend/web-push.js");

test("o aviso sai no último dia do mês, à noite (Brasília)", () => {
    // 31/12 às 21h17 de Brasília = 01/01 00h17 UTC
    assert.equal(R.reportMonthDue(new Date("2027-01-01T00:17:00Z")), "2026-12");
    // 30/11 às 21h17
    assert.equal(R.reportMonthDue(new Date("2026-12-01T00:17:00Z")), "2026-11");
    // 28/02/2027 (não bissexto) e 29/02/2028 (bissexto)
    assert.equal(R.reportMonthDue(new Date("2027-03-01T00:17:00Z")), "2027-02");
    assert.equal(R.reportMonthDue(new Date("2028-03-01T00:17:00Z")), "2028-02");
    assert.equal(R.reportMonthDue(new Date("2027-02-28T00:17:00Z")), null, "27/02 à noite ainda não é o último dia");
    // Mesmo último dia, mas à tarde: ainda não
    assert.equal(R.reportMonthDue(new Date("2026-12-31T18:17:00Z")), null);
    // Rodadas da madrugada do dia 1 tentam de novo o mês que passou
    assert.equal(R.reportMonthDue(new Date("2027-01-01T06:17:00Z")), "2026-12");
    assert.equal(R.reportMonthDue(new Date("2027-01-01T12:17:00Z")), null);
    // Meio do mês: nada
    assert.equal(R.reportMonthDue(new Date("2026-12-15T00:17:00Z")), null);
});

test("e-mail e notificação levam à aba Relatório do mês", () => {
    const mail = R.reportEmail("2026-12", "https://oficialmontee.com.br/");
    assert.equal(mail.subject, "MONTÊ — Relatório de dezembro de 2026");
    assert.match(mail.text, /https:\/\/oficialmontee\.com\.br\/admin#relatorio=2026-12$/);
    assert.match(mail.html, /href="https:\/\/oficialmontee\.com\.br\/admin#relatorio=2026-12"/);
    assert.match(mail.html, /Dezembro de 2026/);
    const push = P.reportPushMessage("2026-12");
    assert.equal(push.title, "Relatório de dezembro de 2026");
    assert.equal(push.url, "/admin#relatorio=2026-12");
    assert.equal(push.tag, "relatorio-2026-12");
    assert.ok(P.PUSH_TOPICS.includes("report"));
    assert.deepEqual(P.cleanTopics(["report", "x"]), ["report"]);
});
