/* =====================================================
   RELATÓRIO DO MÊS DA MONTÊ — contas puras (sem tela).
   Usado pela aba Relatório do painel (admin-report.js) e pelos testes.
   As vendas são as mesmas da Visão geral (site + Olist + InfinitePay, dashSales("all")) e o
   lucro é o mesmo do Lucro real (profit-calc.js): o relatório só organiza o mês em partes.
===================================================== */
(function (root, factory) {
    const api = factory();
    if (typeof module === "object" && module.exports) module.exports = api;
    else root.ReportCalc = api;
})(typeof self !== "undefined" ? self : this, function () {
    const cents = v => Math.round((Number(v) || 0) * 100);
    const reais = c => Math.round(c) / 100;

    // Partes de um todo para o gráfico em rosca: as `max` maiores e o resto em "Outras".
    // A ordem das partes (e a cor de cada uma) segue `order` (nomes conhecidos primeiro) e depois
    // o nome, não o tamanho: a mesma forma de pagamento fica com a mesma cor de um mês para o outro.
    // rows: [{ label, value, count }] (labels repetidos são somados).
    function shares(rows, { max = 5, order = [], otherLabel = "Outras" } = {}) {
        const map = new Map();
        (Array.isArray(rows) ? rows : []).forEach(r => {
            const label = String((r && r.label) || "Não informado");
            const x = map.get(label) || { label, c: 0, count: 0 };
            x.c += Math.max(0, cents(r && r.value));
            x.count += Math.max(0, Number(r && r.count) || 0);
            map.set(label, x);
        });
        const all = [...map.values()].filter(x => x.c > 0 || x.count > 0);
        const totalC = all.reduce((t, x) => t + x.c, 0);
        const byValue = all.slice().sort((a, b) => b.c - a.c || b.count - a.count || a.label.localeCompare(b.label, "pt-BR"));
        // São só 5 cores: da sexta parte em diante, tudo vai para "Outras" (hachurado). Se sobrar
        // uma parte só, ela fica com o próprio nome, mas hachurada, para não repetir uma cor.
        const keep = byValue.length <= max ? byValue : byValue.slice(0, max);
        const rest = byValue.slice(keep.length);
        const rank = label => { const i = order.indexOf(label); return i < 0 ? order.length : i; };
        keep.sort((a, b) => rank(a.label) - rank(b.label) || a.label.localeCompare(b.label, "pt-BR"));
        const parts = keep.map(x => ({ label: x.label, value: reais(x.c), count: x.count, share: totalC ? x.c / totalC : 0, other: false }));
        if (rest.length) {
            const c = rest.reduce((t, x) => t + x.c, 0), count = rest.reduce((t, x) => t + x.count, 0);
            const single = rest.length === 1;
            parts.push({ label: single ? rest[0].label : otherLabel, value: reais(c), count, share: totalC ? c / totalC : 0, other: true, members: single ? [] : rest.map(x => x.label) });
        }
        return { total: reais(totalC), parts };
    }

    // Para onde foi o faturamento do mês (profit-calc.profitReport): custo das bolsas, taxas,
    // frete, custo por venda, custos operacionais e o lucro. Com prejuízo, o lucro sai da
    // rosca e vira `loss`. `cls` é a cor da parte na rosca (o custo por venda usa o cinza).
    function revenueSplit(r) {
        const rows = [
            { key: "profit", label: "Lucro real", cls: "rp-s1", value: Math.max(0, Number(r.profit) || 0) },
            { key: "cogs", label: "Custo das bolsas vendidas", cls: "rp-s2", value: Number(r.cogs) || 0 },
            { key: "fees", label: "Taxas das maquininhas e do site", cls: "rp-s3", value: Number(r.fees) || 0 },
            { key: "freight", label: "Frete dos Correios", cls: "rp-s4", value: Number(r.freight) || 0 },
            { key: "salecost", label: "Custo variável", cls: "rp-gray", value: Number(r.saleCost) || 0 },
            { key: "opex", label: "Custos fixos", cls: "rp-s5", value: Number(r.opex) || 0 }
        ];
        const totalC = rows.reduce((t, x) => t + cents(x.value), 0);
        return {
            total: reais(totalC),
            loss: Number(r.profit) < 0 ? reais(-cents(r.profit)) : 0,
            parts: rows.map(x => ({ ...x, share: totalC ? cents(x.value) / totalC : 0 }))
        };
    }

    // Destino do dinheiro do mês (profit-calc: cash, sem o custo das bolsas, que são compradas com o
    // reinvestimento): reinvestimento, guardado, pessoal e o que fica na loja. short = parte das
    // reposições que o reinvestimento não cobriu (saiu do dinheiro da loja).
    // left = o que sobra de verdade na conta (saldo conferido, já sem as retiradas): quando vem,
    // vale no lugar da estimativa pelas vendas do mês e não há parte "short".
    function profitDestination(r, short = 0, left = null) {
        const k = r.withdrawnByKind || {};
        const known = left !== null && left !== undefined && Number.isFinite(Number(left));
        const baseC = Math.max(0, cents(r.cash));
        const reinvestC = cents(k.reinvestimento), savedC = cents(k.guardado), personalC = cents(k.pessoal);
        const shortC = known ? 0 : Math.max(0, cents(short));
        const outC = reinvestC + savedC + personalC + shortC;
        const leftC = known ? Math.max(0, cents(left)) : Math.max(0, baseC - outC);
        const totalC = outC + leftC;
        const part = (key, label, c) => ({ key, label, value: reais(c), share: totalC ? c / totalC : 0 });
        return {
            total: reais(totalC),
            over: known ? reais(Math.max(0, -cents(left))) : reais(Math.max(0, outC - baseC)),
            parts: [part("reinvest", "Reinvestimento", reinvestC), part("saved", "Guardado", savedC), part("personal", "Pessoal", personalC)]
                .concat(shortC ? [part("short", "Reposição além do reinvestimento", shortC)] : [], [part("left", "Sobra do mês", leftC)])
        };
    }

    // Vendas por dia do mês: [{ day: "AAAA-MM-DD", value, count }], com os dias sem venda.
    function daily(sales, from, to) {
        const out = [], index = new Map();
        const start = new Date(from + "T12:00:00"), end = new Date(to + "T12:00:00");
        for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
            const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
            index.set(day, out.length);
            out.push({ day, c: 0, count: 0 });
        }
        (Array.isArray(sales) ? sales : []).forEach(s => {
            const i = index.get(s && s.day);
            if (i === undefined) return;
            out[i].c += cents(s.total);
            out[i].count++;
        });
        return out.map(x => ({ day: x.day, value: reais(x.c), count: x.count }));
    }

    // Bolsas mais vendidas do mês, pelo faturamento: [{ key, name, qty, value }].
    function topProducts(sales, limit = 8) {
        const map = new Map();
        (Array.isArray(sales) ? sales : []).forEach(s => (Array.isArray(s && s.items) ? s.items : []).forEach(i => {
            const key = String(i.product_id || i.key || i.name || "—");
            const x = map.get(key) || { key, name: String(i.name || "Produto"), qty: 0, c: 0 };
            x.qty += Math.max(0, Number(i.qty) || 0);
            x.c += Math.max(0, cents(i.total));
            map.set(key, x);
        }));
        return [...map.values()]
            .sort((a, b) => b.c - a.c || b.qty - a.qty || a.name.localeCompare(b.name, "pt-BR"))
            .slice(0, limit)
            .map(x => ({ key: x.key, name: x.name, qty: x.qty, value: reais(x.c) }));
    }

    // Variação de um mês para o outro (0,12 = +12%). null sem base para comparar.
    function change(cur, prev) {
        const p = Number(prev) || 0;
        if (p <= 0) return null;
        return (Number(cur) || 0) / p - 1;
    }

    // "AAAA-MM" → { y, m } (m de 0 a 11). Inválido: null.
    function parseMonth(key) {
        const m = /^(\d{4})-(\d{2})$/.exec(String(key || ""));
        if (!m) return null;
        const y = Number(m[1]), mo = Number(m[2]) - 1;
        return y >= 2020 && y <= 2100 && mo >= 0 && mo <= 11 ? { y, m: mo } : null;
    }
    const shiftMonth = ({ y, m }, n) => { const t = y * 12 + m + n; return { y: Math.floor(t / 12), m: ((t % 12) + 12) % 12 }; };
    const monthKey = ({ y, m }) => `${y}-${String(m + 1).padStart(2, "0")}`;

    /* ---------- Resumo do mês ----------
       O veredito (muito bom, bom, na média, fraco ou no prejuízo), os sinais que levaram a ele e um
       panorama em texto: vendas, para onde foi o dinheiro, destaques e pontos de atenção.
       x: { monthName, prevName, isCurrent, day, daysInMonth, forecast (mês de hoje, no ritmo; ou null),
            r, p (profitReport do mês e do anterior, até o mesmo dia no mês de hoje), goal,
            months: [{ revenue }] (6 meses, o último é este), bestDay: { label, value, count },
            daysWithSales, daysCount, channels, payments (partes de shares), top (topProducts),
            opexItems: [{ label, value, paidFrom }], restock: { total, count }, left, over }
       Sinais: faturamento contra o mês anterior (±10%), margem (≥ 30% boa, < 15% fraca), lucro
       contra o mês anterior (±10%) e a meta (batida, ou no mês de hoje a previsão no ritmo). */
    const brl = v => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(v) || 0);
    const pct = v => (v * 100).toLocaleString("pt-BR", { maximumFractionDigits: Math.abs(v) > 0 && Math.abs(v) < 0.1 ? 1 : 0 }) + "%";
    const int = v => new Intl.NumberFormat("pt-BR").format(Number(v) || 0);
    const pl = (n, one, many) => (Number(n) === 1 ? one : many);
    const signed = v => (v >= 0 ? "+" : "−") + pct(Math.abs(v));
    const cap = t => String(t || "").charAt(0).toUpperCase() + String(t || "").slice(1);
    const joinList = list => list.length <= 1 ? list.join("") : list.slice(0, -1).join(", ") + " e " + list[list.length - 1];
    const COST_LABELS = { cogs: "Custo das bolsas vendidas", fees: "Taxas das maquininhas e do site", freight: "Frete dos Correios", salecost: "Custo variável", opex: "Custos fixos" };
    const COST_FIELDS = { cogs: "cogs", fees: "fees", freight: "freight", salecost: "saleCost", opex: "opex" };
    const MONEY_TITLE = "Onde o dinheiro mais foi gasto";
    const PAID_LABELS = { loja: "dinheiro da loja", reinvestimento: "reinvestimento", marketing: "marketing", reserva: "reserva" };

    function monthSummary(x) {
        const r = x.r || {}, p = x.p || {}, cur = !!x.isCurrent;
        const name = x.monthName || "o mês", Name = cap(name), prevName = x.prevName || "o mês anterior";
        const samePeriod = cur ? " no mesmo período" : "";
        const revenue = Number(r.revenue) || 0;
        const ofRevenue = v => (revenue > 0 ? v / revenue : 0);

        // Gastos do mês, do maior para o menor, com o valor do mês anterior.
        const costs = Object.keys(COST_LABELS)
            .map(key => ({ key, label: COST_LABELS[key], value: Number(r[COST_FIELDS[key]]) || 0, prev: Number(p[COST_FIELDS[key]]) || 0 }))
            .filter(c => c.value > 0)
            .sort((a, b) => b.value - a.value)
            .map(c => ({ ...c, share: ofRevenue(c.value) }));
        const costTotal = costs.reduce((t, c) => t + c.value, 0);

        // Previsão do mês de hoje no ritmo de até agora (a mesma da meta na Visão geral).
        const forecast = cur && Number(x.forecast) > 0 ? Number(x.forecast) : null;
        const goal = Number(x.goal) || 0;

        if (!(r.sales > 0)) {
            return {
                verdict: "empty", title: cur ? "Sem vendas até agora" : "Mês sem vendas",
                lead: `${Name} ${cur ? "ainda não teve vendas" : "não teve vendas"}.${costTotal ? ` Os custos do mês somam ${brl(costTotal)}.` : ""}`,
                signals: [], costs,
                blocks: costs.length ? [{ key: "money", title: MONEY_TITLE, costs, items: [] }] : []
            };
        }

        // Sinais e veredito
        const signals = [];
        let score = 0;
        const add = (s, text) => { score += s; signals.push({ text, tone: s > 0 ? "good" : s < 0 ? "bad" : "neutral" }); };
        const revCh = change(revenue, p.revenue);
        if (revCh !== null) add(revCh >= 0.1 ? 1 : revCh <= -0.1 ? -1 : 0, `Faturamento ${signed(revCh)} vs ${prevName}`);
        if (r.profit < 0) add(-2, `Prejuízo de ${brl(-r.profit)}`);
        else if (r.margin !== null && r.margin !== undefined) add(r.margin >= 0.3 ? 1 : r.margin < 0.15 ? -1 : 0, `Margem de ${pct(r.margin)}`);
        const profitCh = p.profit > 0 && r.profit >= 0 ? change(r.profit, p.profit) : null;
        if (profitCh !== null) add(profitCh >= 0.1 ? 1 : profitCh <= -0.1 ? -1 : 0, `Lucro real ${signed(profitCh)}`);
        if (goal > 0) {
            if (!cur) add(revenue >= goal ? 1 : revenue / goal < 0.8 ? -1 : 0, revenue >= goal ? "Meta batida" : `${pct(revenue / goal)} da meta`);
            else if (revenue >= goal) add(1, "Meta já batida");
            else if (forecast !== null) add(forecast >= goal ? 1 : forecast / goal < 0.8 ? -1 : 0, forecast >= goal ? "No ritmo de bater a meta" : `Ritmo para ${pct(forecast / goal)} da meta`);
        }
        let verdict, title;
        if (r.profit < 0) { verdict = "bad"; title = "Mês no prejuízo"; }
        else if (score >= 3) { verdict = "good"; title = "Mês muito bom"; }
        else if (score >= 2) { verdict = "good"; title = "Mês bom"; }
        else if (score <= -2) { verdict = "bad"; title = "Mês fraco"; }
        else { verdict = "ok"; title = "Mês na média"; }
        if (cur) title += " até agora";

        // Resumo em duas ou três frases
        const ticket = revenue / r.sales, prevTicket = p.sales ? p.revenue / p.sales : 0;
        let lead = `${Name}${cur ? ` (até o dia ${x.day})` : ""} faturou ${brl(revenue)} em ${int(r.sales)} ${pl(r.sales, "venda", "vendas")}`;
        if (revCh !== null) lead += `, ${pct(Math.abs(revCh))} ${revCh >= 0 ? "a mais" : "a menos"} que ${prevName}${samePeriod}`;
        lead += r.profit >= 0 ? `, e deixou ${brl(r.profit)} de lucro real (margem de ${pct(r.margin || 0)}).` : `, e fechou com prejuízo de ${brl(-r.profit)}.`;
        if (costs.length) lead += ` O dinheiro foi mais para ${costs[0].label.toLowerCase()}: ${brl(costs[0].value)}, ${pct(costs[0].share)} do faturamento.`;
        if (forecast !== null) lead += ` No ritmo de até agora, ${name} fecha perto de ${brl(forecast)}.`;

        // Vendas
        const sales = [`${int(r.sales)} ${pl(r.sales, "venda", "vendas")} e ${int(r.pieces)} ${pl(r.pieces, "peça", "peças")}, com ticket médio de ${brl(ticket)}.`];
        if (revCh !== null) {
            const parts = [`faturamento ${signed(revCh)} (de ${brl(p.revenue)} para ${brl(revenue)})`];
            const salesCh = change(r.sales, p.sales), ticketCh = change(ticket, prevTicket);
            if (salesCh !== null) parts.push(`vendas ${signed(salesCh)}`);
            if (ticketCh !== null) parts.push(`ticket médio ${signed(ticketCh)}`);
            sales.push(`Contra ${prevName}${cur ? " até o mesmo dia" : ""}: ${joinList(parts)}.`);
        }
        if (goal > 0) {
            if (revenue >= goal) sales.push(`Meta de ${brl(goal)} ${cur ? "já batida" : "batida"}: ${pct(revenue / goal)}.`);
            else if (cur) {
                const daysLeft = Math.max(1, (Number(x.daysInMonth) || 30) - (Number(x.day) || 1) + 1);
                sales.push(`Meta de ${brl(goal)}: ${pct(revenue / goal)} até agora. Faltam ${brl(goal - revenue)}, ${brl((goal - revenue) / daysLeft)} por dia nos ${daysLeft} ${pl(daysLeft, "dia", "dias")} que faltam, contando hoje.`);
            } else sales.push(`Ficou em ${pct(revenue / goal)} da meta de ${brl(goal)}: faltaram ${brl(goal - revenue)}.`);
        }
        const before = (x.months || []).slice(0, -1).map(m => Number(m.revenue) || 0).filter(v => v > 0);
        const ref = cur ? forecast : revenue;
        if (before.length >= 2 && ref !== null) {
            const avg = before.reduce((t, v) => t + v, 0) / before.length;
            const lead6 = cur ? "No ritmo atual, seria" : "Foi";
            if (ref > Math.max(...before)) sales.push(`${lead6} o melhor faturamento dos últimos 6 meses (a média dos meses anteriores é ${brl(avg)}).`);
            else sales.push(`${cur ? "No ritmo atual, fica" : "Ficou"} ${pct(Math.abs(ref / avg - 1))} ${ref >= avg ? "acima" : "abaixo"} da média dos meses anteriores (${brl(avg)}).`);
        }
        if (x.daysCount) sales.push(`Vendeu em ${int(x.daysWithSales)} de ${int(x.daysCount)} dias${x.bestDay ? `; o melhor dia foi ${x.bestDay.label}, com ${brl(x.bestDay.value)} (${int(x.bestDay.count)} ${pl(x.bestDay.count, "venda", "vendas")})` : ""}.`);

        // Para onde foi o dinheiro
        const money = [];
        if (costs.length) money.push(`Os custos levaram ${pct(ofRevenue(costTotal))} do faturamento (${brl(costTotal)}); o maior foi ${costs[0].label.toLowerCase()}.`);
        const byLabel = new Map();
        (x.opexItems || []).forEach(o => { const k = String(o.label || "Outros"); byLabel.set(k, (byLabel.get(k) || 0) + (Number(o.value) || 0)); });
        const topOpex = [...byLabel.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
        if (topOpex.length) money.push(`Nos custos fixos, o que mais pesou: ${joinList(topOpex.map(([k, v]) => `${k} (${brl(v)})`))}.`);
        const paid = {};
        (x.opexItems || []).forEach(o => { const k = PAID_LABELS[o.paidFrom] ? o.paidFrom : "loja"; paid[k] = (paid[k] || 0) + (Number(o.value) || 0); });
        const paidParts = Object.keys(PAID_LABELS).filter(k => paid[k] > 0).map(k => `${PAID_LABELS[k]} ${brl(paid[k])}`);
        if (paidParts.length > 1) money.push(`Custos fixos pagos com: ${joinList(paidParts)}.`);
        const opexCh = p.opex > 0 ? change(r.opex, p.opex) : null;
        if (opexCh !== null && opexCh <= -0.2) money.push(`Os custos fixos caíram ${pct(-opexCh)} contra ${prevName}${samePeriod}.`);
        if (x.restock && x.restock.total > 0) money.push(`Reposições (pagas com o reinvestimento): ${brl(x.restock.total)} em ${int(x.restock.count)} ${pl(x.restock.count, "compra", "compras")}.`);
        const k = r.withdrawnByKind || {};
        if (r.withdrawn > 0) {
            const kinds = [["pessoal", "pessoal"], ["guardado", "guardado"], ["reinvestimento", "reinvestimento"]].filter(([key]) => k[key] > 0).map(([key, label]) => `${label} ${brl(k[key])}`);
            money.push(`Retiradas: ${brl(r.withdrawn)}${kinds.length ? ` (${joinList(kinds)})` : ""}.`);
        }
        const left = x.left === null || x.left === undefined ? NaN : Number(x.left);
        if (Number.isFinite(left) && (left > 0 || !(Number(x.over) > 0))) money.push(`Ficou na loja (sobra do mês): ${brl(left)}.`);

        // Destaques
        const highlights = [];
        // "Outras" (várias juntas) não é um canal nem uma forma de pagamento: fica de fora.
        const byValue = list => (list || []).filter(c => c.value > 0 && !(c.other && (c.members || []).length)).slice().sort((a, b) => b.value - a.value);
        const ch = byValue(x.channels);
        if (ch.length) highlights.push(`${ch[0].label} trouxe ${pct(ch[0].share)} do faturamento (${brl(ch[0].value)}, ${int(ch[0].count)} ${pl(ch[0].count, "venda", "vendas")})${ch[1] ? `; depois, ${ch[1].label} com ${pct(ch[1].share)}` : ""}.`);
        const pay = byValue(x.payments);
        if (pay.length) highlights.push(`${pay[0].label} foi a forma de pagamento que mais rendeu: ${pct(pay[0].share)} do faturamento (${int(pay[0].count)} ${pl(pay[0].count, "venda", "vendas")}).`);
        const top = x.top || [];
        if (top.length) highlights.push(`Bolsa mais vendida: ${top[0].name}, ${int(top[0].qty)} ${pl(top[0].qty, "peça", "peças")} e ${brl(top[0].value)} (${pct(ofRevenue(top[0].value))} do faturamento).`);
        if (top.length >= 3) highlights.push(`As 3 mais vendidas somaram ${pct(ofRevenue(top.slice(0, 3).reduce((t, b) => t + b.value, 0)))} do faturamento.`);

        // Pontos de atenção
        const attention = [];
        const missing = (r.missing || []).reduce((t, m) => t + (Number(m.qty) || 0), 0);
        if (missing) attention.push(`${int(missing)} ${pl(missing, "peça vendida está", "peças vendidas estão")} sem preço de custo: o lucro real está maior do que é até cadastrar em Produtos.`);
        if (r.profit < 0) attention.push(`Os custos passaram do faturamento: prejuízo de ${brl(-r.profit)}.`);
        if (revCh !== null && revCh <= -0.1) attention.push(`O faturamento caiu ${pct(-revCh)} contra ${prevName}${samePeriod}.`);
        const ticketCh = change(ticket, prevTicket);
        if (ticketCh !== null && ticketCh <= -0.15) attention.push(`O ticket médio caiu ${pct(-ticketCh)}: as vendas foram de valor menor.`);
        const fees = costs.find(c => c.key === "fees");
        if (fees && fees.share >= 0.06) attention.push(`As taxas levaram ${pct(fees.share)} do faturamento (${brl(fees.value)}).`);
        if (opexCh !== null && opexCh >= 0.2) attention.push(`Os custos fixos subiram ${pct(opexCh)} contra ${prevName}${samePeriod} (de ${brl(p.opex)} para ${brl(r.opex)}).`);
        if (cur && goal > 0 && revenue < goal && forecast !== null && forecast < goal) attention.push(`No ritmo atual, ${name} fecha ${brl(goal - forecast)} abaixo da meta.`);
        if (Number(x.over) > 0) attention.push(`Saiu ${brl(x.over)} a mais que o dinheiro do mês (retiradas e reposições).`);

        const blocks = [
            { key: "money", title: MONEY_TITLE, costs, items: money },
            { key: "sales", title: "Vendas", items: sales },
            { key: "highlights", title: "Destaques", items: highlights },
            { key: "attention", title: "Pontos de atenção", items: attention }
        ];
        return { verdict, title, lead, signals, costs, blocks: blocks.filter(b => b.items.length || (b.costs && b.costs.length)) };
    }

    return { shares, revenueSplit, profitDestination, daily, topProducts, change, parseMonth, shiftMonth, monthKey, monthSummary };
});
