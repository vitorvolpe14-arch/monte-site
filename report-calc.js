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
            { key: "salecost", label: "Custo por venda", cls: "rp-gray", value: Number(r.saleCost) || 0 },
            { key: "opex", label: "Custos operacionais", cls: "rp-s5", value: Number(r.opex) || 0 }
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

    return { shares, revenueSplit, profitDestination, daily, topProducts, change, parseMonth, shiftMonth, monthKey };
});
