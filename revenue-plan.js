/* =====================================================
   PROJEÇÃO DO ANO DA MONTÊ — contas puras (sem tela).
   Usado pela aba Financeiro do painel (admin-plan.js) e pelos testes.
   · O dono diz quanto quer faturar nos 6 primeiros meses e em 12 meses, a partir de um mês.
   · A projeção mês a mês cresce aos poucos (a mesma porcentagem todo mês) a partir do que a loja
     já fatura: a média dos últimos 3 meses fechados com vendas. São duas fases: uma taxa nos
     6 primeiros meses (que soma a meta dos 6 meses) e outra nos 6 seguintes (que soma o resto
     da meta do ano). Sem a meta dos 6 meses, uma taxa só para os 12 meses.
   · Os valores são em reais inteiros; o último mês de cada fase acerta os centavos, para a soma
     bater com a meta.
   · O faturamento é o mesmo da Visão geral (site + Olist + InfinitePay, dashSales("all")).
===================================================== */
(function (root, factory) {
    const api = factory();
    if (typeof module === "object" && module.exports) module.exports = api;
    else root.RevenuePlan = api;
})(typeof self !== "undefined" ? self : this, function () {
    const DAY_MS = 24 * 60 * 60 * 1000;
    const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
    const cents = v => Math.round((Number(v) || 0) * 100);
    const reais = c => Math.round(c) / 100;
    const pad = n => String(n).padStart(2, "0");

    // "AAAA-MM" de um ano e mês (mês de 0 a 11).
    const monthKey = (y, m) => `${y}-${pad(m + 1)}`;
    function parseKey(key) {
        const x = MONTH_RE.exec(String(key || ""));
        return x ? { y: Number(x[1]), m: Number(x[2]) - 1 } : null;
    }
    function shiftKey(key, n) {
        const p = parseKey(key);
        if (!p) return null;
        const d = new Date(p.y, p.m + n, 1);
        return monthKey(d.getFullYear(), d.getMonth());
    }
    const keyOf = date => monthKey(date.getFullYear(), date.getMonth());

    // Faturamento de cada mês: sales [{ time, total }] → { "2026-11": 1234.5 }.
    function monthlyTotals(sales) {
        const map = {};
        (Array.isArray(sales) ? sales : []).forEach(s => {
            const t = Number(s && s.time);
            if (!Number.isFinite(t)) return;
            const k = keyOf(new Date(t));
            map[k] = (map[k] || 0) + cents(s.total);
        });
        Object.keys(map).forEach(k => { map[k] = reais(map[k]); });
        return map;
    }

    // Ponto de partida: média dos últimos `count` meses fechados antes do começo da projeção
    // (ou antes do mês de hoje, o que vier primeiro), só com os meses que tiveram venda.
    function baseFrom(totals, startKey, nowKey, count = 3) {
        const limit = startKey < nowKey ? startKey : nowKey;
        const months = [];
        let c = 0;
        for (let i = 1; i <= count; i++) {
            const k = shiftKey(limit, -i);
            const v = cents(totals && totals[k]);
            if (v > 0) { months.unshift(k); c += v; }
        }
        return { value: months.length ? reais(Math.round(c / months.length)) : 0, months };
    }

    // Fator r (1,05 = cresce 5% ao mês) para n meses, a partir de `from`, somarem `total`:
    // from·r + from·r² + … + from·rⁿ = total. Sem solução (valores zerados): null.
    function growthFactor(from, n, total) {
        if (!(from > 0) || !(total > 0) || !(n > 0)) return null;
        const sum = r => { let s = 0, p = 1; for (let i = 0; i < n; i++) { p *= r; s += from * p; } return s; };
        let lo = 0, hi = 2;
        while (sum(hi) < total && hi < 1e6) hi *= 2;
        for (let i = 0; i < 200; i++) {
            const mid = (lo + hi) / 2;
            if (sum(mid) < total) lo = mid; else hi = mid;
        }
        return (lo + hi) / 2;
    }

    // Arredonda os meses de uma fase para reais inteiros; o último acerta a soma (em centavos).
    function roundPhase(values, totalC) {
        const out = values.map(v => Math.max(100, Math.round(v / 100) * 100));
        const diff = totalC - out.reduce((t, v) => t + v, 0);
        out[out.length - 1] += diff;
        return out;
    }

    // Projeção: { start: "AAAA-MM", half (meta dos 6 primeiros meses, opcional), year (meta dos
    // 12 meses), base (faturamento de um mês hoje) } → { months: [{ key, target }], growth, … }
    // ou { error }.
    function buildPlan({ start, half, year, base } = {}) {
        if (!parseKey(start)) return { error: "Escolha o mês em que a projeção começa." };
        const yearC = cents(year);
        const halfC = half === null || half === undefined || half === "" ? 0 : cents(half);
        if (!(yearC > 0)) return { error: "Informe quanto quer faturar no ano." };
        if (halfC < 0) return { error: "A meta dos 6 primeiros meses precisa ser maior que zero." };
        if (halfC && halfC >= yearC) return { error: "A meta do ano precisa ser maior que a dos 6 primeiros meses." };
        const baseC = Math.max(0, cents(base));
        // Sem vendas para servir de ponto de partida: a primeira fase fica igual todo mês.
        const fromC = baseC > 0 ? baseC : (halfC ? halfC / 6 : yearC / 12);
        let values, growth;
        if (halfC) {
            const r1 = growthFactor(fromC, 6, halfC);
            const first = Array.from({ length: 6 }, (_, i) => fromC * Math.pow(r1, i + 1));
            const r2 = growthFactor(first[5], 6, yearC - halfC);
            const second = Array.from({ length: 6 }, (_, i) => first[5] * Math.pow(r2, i + 1));
            values = roundPhase(first, halfC).concat(roundPhase(second, yearC - halfC));
            growth = [r1 - 1, r2 - 1];
        } else {
            const r = growthFactor(fromC, 12, yearC);
            values = roundPhase(Array.from({ length: 12 }, (_, i) => fromC * Math.pow(r, i + 1)), yearC);
            growth = [r - 1];
        }
        // Meta muito abaixo do que a loja já fatura: o acerto dos centavos deixaria um mês zerado.
        if (values.some(c => !(c > 0))) return { error: "A meta está muito abaixo do que a loja já fatura: confira os valores." };
        return {
            start,
            half: halfC ? reais(halfC) : null,
            year: reais(yearC),
            base: reais(baseC),
            growth,
            months: values.map((c, i) => ({ key: shiftKey(start, i), target: reais(c) }))
        };
    }

    // Acompanhamento: a projeção com o faturamento de cada mês (totals) até agora.
    // Mês em andamento: o realizado até agora, o esperado até hoje (meta × parte do mês que passou)
    // e, a partir do 3º dia, a previsão do mês no ritmo de até agora.
    function track(plan, totals, now) {
        const nowKey = keyOf(now);
        const months = (plan && Array.isArray(plan.months) ? plan.months : []);
        let cumTargetC = 0, cumActualC = 0;
        const rows = months.map((m, i) => {
            const targetC = cents(m.target);
            const state = m.key < nowKey ? "past" : m.key === nowKey ? "current" : "future";
            const actualC = state === "future" ? 0 : cents(totals && totals[m.key]);
            cumTargetC += targetC;
            cumActualC += actualC;
            const row = {
                i, key: m.key, state,
                target: reais(targetC),
                actual: reais(actualC),
                diff: state === "future" ? null : reais(actualC - targetC),
                cumTarget: reais(cumTargetC),
                cumActual: state === "future" ? null : reais(cumActualC),
                expected: state === "past" ? reais(targetC) : 0,
                forecast: null
            };
            if (state === "current") {
                const p = parseKey(m.key), start = new Date(p.y, p.m, 1).getTime();
                const days = new Date(p.y, p.m + 1, 0).getDate();
                const elapsed = Math.min(days, Math.max(0, (now.getTime() - start) / DAY_MS));
                row.expected = reais(Math.round(targetC * elapsed / days));
                if (elapsed >= 3) row.forecast = reais(Math.round(actualC / elapsed * days));
            }
            return row;
        });
        const summary = (from, to, targetValue) => {
            const list = rows.slice(from, to);
            if (!list.length) return null;
            const targetC = targetValue !== undefined ? cents(targetValue) : list.reduce((t, r) => t + cents(r.target), 0);
            const actualC = list.reduce((t, r) => t + cents(r.actual), 0);
            const expectedC = list.reduce((t, r) => t + cents(r.expected), 0);
            const open = list.filter(r => r.state !== "past");
            const remainingC = Math.max(0, targetC - actualC);
            return {
                from: list[0].key, to: list[list.length - 1].key,
                target: reais(targetC),
                actual: reais(actualC),
                percent: targetC ? actualC / targetC : 0,
                expected: reais(expectedC),
                diff: reais(actualC - expectedC),
                remaining: reais(remainingC),
                monthsLeft: open.length,
                // O que falta, dividido pelos meses que faltam (o de hoje conta).
                perMonth: open.length ? reais(Math.ceil(remainingC / open.length)) : 0,
                started: list[0].state !== "future",
                done: !open.length,
                reached: targetC > 0 && actualC >= targetC
            };
        };
        return {
            rows,
            current: rows.find(r => r.state === "current") || null,
            half: plan && plan.half ? summary(0, 6, plan.half) : null,
            year: summary(0, 12, plan ? plan.year : undefined),
            started: rows.length > 0 && rows[0].state !== "future",
            ended: rows.length > 0 && rows[rows.length - 1].state === "past"
        };
    }

    return { DAY_MS, monthKey, parseKey, shiftKey, keyOf, monthlyTotals, baseFrom, growthFactor, buildPlan, track };
});
