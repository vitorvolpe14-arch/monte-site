// Visão geral do painel: a meta do mês (quanto a loja quer faturar, site + Olist).
// Quanto já vendeu, quanto o ritmo da meta pedia até agora, quanto falta por dia e onde o mês
// fecha se continuar assim. Roda no navegador (painel) e no Node (testes).
(function (root) {
    "use strict";

    const DAY_MS = 24 * 60 * 60 * 1000;
    const cents = v => Math.round(Number(v || 0) * 100);
    const pad = n => String(n).padStart(2, "0");

    // O mês de uma data: chave "AAAA-MM", início e fim (no fuso do navegador) e quantos dias tem.
    function monthInfo(now) {
        const y = now.getFullYear(), m = now.getMonth();
        return { key: `${y}-${pad(m + 1)}`, start: new Date(y, m, 1).getTime(), end: new Date(y, m + 1, 1).getTime(), days: new Date(y, m + 1, 0).getDate() };
    }

    // sales: [{ time, total }] (as mesmas vendas do faturamento); target: meta em reais; now: agora.
    // O ritmo da meta é uma reta: zero no começo do mês e a meta no último instante do mês.
    function goalProgress(sales, target, now) {
        const month = monthInfo(now), today = now.getDate();
        const daily = new Array(month.days).fill(0);
        (sales || []).forEach(s => {
            const t = Number(s && s.time);
            if (!(t >= month.start && t < month.end) || t > now.getTime() + DAY_MS) return;
            daily[new Date(t).getDate() - 1] += cents(s.total);
        });
        // Acumulado no fim de cada dia, até hoje (venda com data à frente de hoje não entra).
        const cumulative = [];
        let acc = 0;
        for (let i = 0; i < today; i++) { acc += daily[i]; cumulative.push(acc / 100); }
        const actual = acc / 100;
        const goal = Math.max(0, cents(target) / 100);
        // Dias corridos do mês até agora, com as horas de hoje (no mínimo 1, para a previsão do dia 1º não explodir).
        const elapsed = Math.min(month.days, Math.max(0, (now.getTime() - month.start) / DAY_MS));
        const expected = goal ? Math.round(goal * elapsed / month.days * 100) / 100 : 0;
        const projection = Math.round(actual / Math.max(1, elapsed) * month.days * 100) / 100;
        const remaining = Math.max(0, Math.round((goal - actual) * 100) / 100);
        const daysLeft = month.days - today + 1; // hoje ainda conta
        return {
            month: month.key,
            days: month.days,
            today,
            elapsed,
            goal,
            actual,
            daily: daily.slice(0, today).map(c => c / 100),
            cumulative,
            percent: goal ? actual / goal * 100 : 0,
            expected,
            // Positivo: à frente do ritmo da meta; negativo: atrás.
            diff: Math.round((actual - expected) * 100) / 100,
            remaining,
            daysLeft,
            perDay: daysLeft > 0 ? Math.ceil(remaining / daysLeft * 100) / 100 : remaining,
            projection,
            // Com menos de 3 dias corridos a previsão ainda é chute: o painel não mostra.
            hasProjection: elapsed >= 3,
            reached: goal > 0 && actual >= goal
        };
    }

    // Meta até o fim do dia "day" (1 a days) pelo ritmo da meta.
    function goalUntilDay(goal, day, days) {
        return Math.round(goal * Math.min(days, Math.max(0, day)) / days * 100) / 100;
    }

    const api = { DAY_MS, monthInfo, goalProgress, goalUntilDay };
    if (typeof module === "object" && module.exports) module.exports = api;
    else root.GoalPace = api;
})(typeof self !== "undefined" ? self : this);
