/* =====================================================
   PROJEÇÃO DO SEMESTRE DA MONTÊ — contas puras (sem tela).
   Usado pela aba Financeiro do painel (admin-plan.js) e pelos testes.
   · O dono escolhe o semestre (primeiro: janeiro a junho; segundo: julho a dezembro) e diz quanto
     quer faturar nele. Cada semestre tem a sua projeção. O painel divide o semestre em
     dois trimestres e em meses, crescendo aos poucos (a mesma porcentagem todo mês) a partir do
     que a loja já fatura: a média dos últimos 3 meses fechados com vendas.
   · Cada mês pode ser trocado à mão: os trimestres e o semestre são sempre a soma dos meses.
   · Na divisão automática os valores são em reais inteiros; o último mês acerta os centavos, para
     a soma bater com a meta do semestre.
   · O faturamento é o mesmo da Visão geral (site + Olist + InfinitePay, dashSales("all")).
===================================================== */
(function (root, factory) {
    const api = factory();
    if (typeof module === "object" && module.exports) module.exports = api;
    else root.RevenuePlan = api;
})(typeof self !== "undefined" ? self : this, function () {
    const DAY_MS = 24 * 60 * 60 * 1000;
    const PLAN_MONTHS = 6;   // semestre
    const QUARTER = 3;       // meses de cada trimestre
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

    // Semestres: "2027-1" (janeiro a junho) e "2027-2" (julho a dezembro).
    const SEMESTER_RE = /^(\d{4})-([12])$/;
    function parseSemester(key) {
        const x = SEMESTER_RE.exec(String(key || ""));
        return x ? { y: Number(x[1]), h: Number(x[2]) } : null;
    }
    // Semestre de um mês ("2027-08" → "2027-2").
    function semesterOf(key) {
        const p = parseKey(key);
        return p ? `${p.y}-${p.m < 6 ? 1 : 2}` : null;
    }
    // Primeiro mês do semestre ("2027-2" → "2027-07").
    function semesterStart(key) {
        const p = parseSemester(key);
        return p ? monthKey(p.y, p.h === 1 ? 0 : 6) : null;
    }
    function shiftSemester(key, n) {
        const start = semesterStart(key);
        return start ? semesterOf(shiftKey(start, n * PLAN_MONTHS)) : null;
    }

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

    // Crescimento médio por mês do primeiro ao último valor (0,031 = 3,1% ao mês).
    function averageGrowth(values) {
        const v = (values || []).map(Number);
        const a = v[0], b = v[v.length - 1];
        return v.length > 1 && a > 0 && b > 0 ? Math.pow(b / a, 1 / (v.length - 1)) - 1 : 0;
    }

    // Projeção a partir dos valores de cada mês (os 6 do semestre, em reais): os trimestres e o
    // semestre são a soma dos meses. → { start, half, quarters, base, months } ou { error }.
    function planFromMonths({ start, values, base } = {}) {
        if (!parseKey(start)) return { error: "Escolha o mês em que a projeção começa." };
        if (!Array.isArray(values) || values.length !== PLAN_MONTHS) return { error: "Informe os 6 meses do semestre." };
        const c = values.map(cents);
        const bad = c.findIndex(x => !(x > 0));
        if (bad >= 0) return { error: "Todo mês precisa de um valor maior que zero.", month: bad };
        const sum = list => list.reduce((t, x) => t + x, 0);
        return {
            start,
            half: reais(sum(c)),
            quarters: [reais(sum(c.slice(0, QUARTER))), reais(sum(c.slice(QUARTER)))],
            base: reais(Math.max(0, cents(base))),
            months: c.map((x, i) => ({ key: shiftKey(start, i), target: reais(x) }))
        };
    }

    // Divisão automática: { start, half (meta do semestre), base (faturamento de um mês hoje) } →
    // a projeção, com os meses crescendo a mesma porcentagem (growth) a partir da base.
    function buildPlan({ start, half, base } = {}) {
        if (!parseKey(start)) return { error: "Escolha o mês em que a projeção começa." };
        const halfC = cents(half);
        if (!(halfC > 0)) return { error: "Informe quanto quer faturar no semestre." };
        const baseC = Math.max(0, cents(base));
        // Sem vendas para servir de ponto de partida: o mesmo valor todo mês.
        const fromC = baseC > 0 ? baseC : halfC / PLAN_MONTHS;
        const r = growthFactor(fromC, PLAN_MONTHS, halfC);
        const raw = Array.from({ length: PLAN_MONTHS }, (_, i) => fromC * Math.pow(r, i + 1));
        const values = raw.map(v => Math.max(100, Math.round(v / 100) * 100));
        values[PLAN_MONTHS - 1] += halfC - values.reduce((t, v) => t + v, 0);
        // Meta muito abaixo do que a loja já fatura: o acerto dos centavos deixaria um mês zerado.
        if (values.some(c => !(c > 0))) return { error: "A meta está muito abaixo do que a loja já fatura: confira os valores." };
        const plan = planFromMonths({ start, values: values.map(reais), base: reais(baseC) });
        return { ...plan, growth: r - 1 };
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
        const summary = (from, to) => {
            const list = rows.slice(from, to);
            if (!list.length) return null;
            const targetC = list.reduce((t, r) => t + cents(r.target), 0);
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
            quarters: [summary(0, QUARTER), summary(QUARTER, PLAN_MONTHS)].filter(Boolean),
            half: summary(0, PLAN_MONTHS),
            started: rows.length > 0 && rows[0].state !== "future",
            ended: rows.length > 0 && rows[rows.length - 1].state === "past"
        };
    }

    return { DAY_MS, PLAN_MONTHS, QUARTER, monthKey, parseKey, shiftKey, keyOf, parseSemester, semesterOf, semesterStart, shiftSemester, monthlyTotals, baseFrom, growthFactor, averageGrowth, planFromMonths, buildPlan, track };
});
