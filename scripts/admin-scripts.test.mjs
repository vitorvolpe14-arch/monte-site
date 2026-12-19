// Os scripts do painel dividem o mesmo escopo global: um nome declarado em dois deles
// quebra a página ("Identifier ... has already been declared") ou, numa função, troca
// uma pela outra sem aviso. E as Retiradas/Objetivos: o que a tela oferece o servidor aceita.
// Rodar: node --test scripts/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const read = name => readFileSync(new URL("../" + name, import.meta.url), "utf8");
const html = read("admin.html");
const scripts = [...html.matchAll(/<script[^>]*\bsrc="\/?([^"?]+\.js)[^"]*"/g)].map(m => m[1]).filter(s => !/^https?:/.test(s));

// Declarações no começo da linha: no código do painel, o que fica dentro de função vem recuado.
function topLevelNames(src) {
    const names = [];
    for (const line of src.split("\n")) {
        const fn = line.match(/^(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/);
        if (fn) { names.push(fn[1]); continue; }
        const decl = line.match(/^(?:let|const|var|class)\s+(.*)$/);
        if (!decl) continue;
        // "let a = 1, b = [2, 3], c;" → a, b, c (vírgulas só fora de parênteses/colchetes/chaves).
        let depth = 0, cur = "";
        const parts = [];
        for (const ch of decl[1]) {
            if ("([{".includes(ch)) depth++;
            else if (")]}".includes(ch)) depth--;
            if (depth === 0 && ch === ";") break;
            if (depth === 0 && ch === ",") { parts.push(cur); cur = ""; } else cur += ch;
        }
        parts.push(cur);
        for (const p of parts) { const n = p.match(/^\s*([A-Za-z_$][\w$]*)/); if (n) names.push(n[1]); }
    }
    return names;
}

test("nenhum nome global repetido entre os scripts do painel", () => {
    assert.ok(scripts.includes("admin.js") && scripts.includes("admin-costs.js") && scripts.includes("admin-report.js"), "lista de scripts do admin.html");
    const owner = new Map();
    const clashes = [];
    for (const file of scripts) {
        for (const name of new Set(topLevelNames(read(file)))) {
            if (owner.has(name)) clashes.push(`${name}: ${owner.get(name)} e ${file}`);
            else owner.set(name, file);
        }
    }
    assert.deepEqual(clashes, []);
});

test("a busca de nomes acha let, const e function repetidos", () => {
    assert.deepEqual(topLevelNames("let a=1,b=[1,2],c;\nconst d = { e: 1 };\nfunction f(){\n  let g;\n}\nasync function h(){}"), ["a", "b", "c", "d", "f", "h"]);
});

test("retiradas: os tipos da tela são os do servidor e das contas", () => {
    const Costs = require("../backend/costs.js");
    const ProfitCalc = require("../profit-calc.js");
    const select = html.match(/<select id="withdrawKind">([\s\S]*?)<\/select>/);
    assert.ok(select, "campo Para onde vai");
    const kinds = [...select[1].matchAll(/<option value="([^"]+)">([^<]+)<\/option>/g)].map(m => [m[1], m[2]]);
    assert.deepEqual(kinds, [["reinvestimento", "Reinvestimento"], ["guardado", "Guardado"], ["pessoal", "Pessoal"]]);
    assert.deepEqual(Object.entries(ProfitCalc.WITHDRAWAL_KINDS), kinds);
    for (const [kind] of kinds) assert.equal(Costs.sanitizeWithdrawal({ taken_on: "2026-12-18", kind, amount: 10 }).error, undefined, kind);
});

test("objetivos: campos da tela existem e são usados", () => {
    const costs = read("admin-costs.js"), report = read("admin-report.js");
    for (const id of ["withdrawGoal", "withdrawGoalField", "goalNew", "goalForm", "goalName", "goalTarget", "goalDate", "goalError", "goalSave", "goalCancel", "goalDelete", "goalsList"]) {
        assert.match(html, new RegExp(`id="${id}"`), `admin.html sem #${id}`);
        assert.ok(costs.includes(`"${id}"`), `admin-costs.js não usa #${id}`);
    }
    assert.match(html, /id="rpGoals"/);
    assert.ok(report.includes('"rpGoals"'));
    // O campo de objetivo começa escondido: só aparece no "Guardado" com objetivo aberto.
    assert.match(html, /<label class="withdraw-goal" id="withdrawGoalField" hidden>/);
});

test("custo por venda: quadro próprio, fora da Reposição", () => {
    const costs = read("admin-costs.js");
    for (const id of ["saleCostForm", "saleCostAmount", "saleCostSave", "saleCostError", "saleCostStatus"]) {
        assert.match(html, new RegExp(`id="${id}"`), `admin.html sem #${id}`);
        assert.ok(costs.includes(`"${id}"`), `admin-costs.js não usa #${id}`);
    }
    // Saiu da Reposição: não entra mais no custo de cada bolsa.
    assert.doesNotMatch(html, /restockKit/);
    assert.doesNotMatch(costs, /restockKit|kitUnit|kit_unit_cost/);
    // O quadro fica antes dos Custos operacionais.
    assert.ok(html.indexOf('id="saleCostTitle"') < html.indexOf('id="opexTitle"'));
    // Lucro real e Relatório recebem os valores do custo por venda.
    assert.ok(costs.includes("saleCostRates: costsData.saleCost"));
    assert.ok(read("admin-report.js").includes("saleCostRates: costsData.saleCost"));
});

test("saldos conferidos e custos pagos com o reinvestimento", () => {
    const costs = read("admin-costs.js");
    for (const id of ["balanceBox", "balanceForm", "balanceStore", "balanceReinvest", "balanceSave", "balanceCancel", "balanceError", "opexPaidFrom"]) {
        assert.match(html, new RegExp(`id="${id}"`), `admin.html sem #${id}`);
        assert.ok(costs.includes(`"${id}"`), `admin-costs.js não usa #${id}`);
    }
    // O formulário dos saldos só abre pelo botão "Conferir saldos".
    assert.match(html, /<form id="balanceForm"[^>]* hidden>/);
    assert.ok(costs.includes('data-click="editBalances"') && /\beditBalances,/.test(costs));
    assert.ok(costs.includes('"/api/admin/balances"'));
    // O custo vai com "Pago com"; o Relatório e a Reposição usam o mesmo reinvestimento.
    assert.ok(costs.includes('paid_from: $("opexPaidFrom")'));
    assert.ok(read("admin-report.js").includes("fundOf(range)"));
    // A sobra do Relatório é a mesma de "Fica na loja": o saldo conferido, no mês de hoje.
    assert.ok(read("admin-report.js").includes("balancesNow().store"));
});
