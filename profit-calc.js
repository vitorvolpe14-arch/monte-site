/* =====================================================
   CUSTOS E LUCRO REAL DA MONTÊ — contas puras (sem tela).
   Usado pelo painel (admin-costs.js), pelo servidor (backend/costs.js) e pelos testes.

   Reposição (compra do fornecedor):
     subtotal = soma de quantidade × preço de custo de cada bolsa
     total    = subtotal − desconto + frete (o que se paga ao fornecedor e à transportadora)
     custo real de cada bolsa = preço de custo − parte do desconto + parte do frete
       · o desconto vem em % da compra
       · o desconto é dividido pelo valor (bolsa mais cara leva mais desconto, como um "10%")
       · o frete é dividido igual entre as peças
   Lucro real do mês (pelas bolsas vendidas):
     faturamento − taxas da maquininha − frete dos Correios repassado
       − custo das bolsas vendidas − custo variável − custos fixos (operacionais)
     custo variável (por venda) = número de vendas × valor por venda (embalagem e Uber/motoboy da entrega),
       com o valor de cada mês (saleCostRate: vale até mudar)
   O que foi gasto em reposição não sai do lucro na hora: vira custo quando a bolsa é vendida.
   Retiradas (reinvestimento, guardado e pessoal) não são custo; o guardado pode ir para um
   objetivo (goalsSummary).
   Tudo é contado em centavos para não errar nas somas.
===================================================== */
(function (root, factory) {
    const api = factory();
    if (typeof module === "object" && module.exports) module.exports = api;
    else root.ProfitCalc = api;
})(typeof self !== "undefined" ? self : this, function () {
    "use strict";

    const OPERATING_CATEGORIES = { tecidos: "Tecidos", linha: "Linha", motoboy: "Motoboy", impostos: "Impostos", outros: "Outros" };
    // Retiradas: o destino do lucro. Não são custo, então não mudam o lucro real.
    const WITHDRAWAL_KINDS = { reinvestimento: "Reinvestimento", guardado: "Guardado", pessoal: "Pessoal" };
    const cents = v => Math.round(Number(v || 0) * 100);
    const reais = c => Math.round(c) / 100;

    // Valor digitado em reais: "25.000,00", "25000", "25000,5" ou "25000.50". Inválido: null.
    function parseMoney(text) {
        let t = String(text ?? "").replace(/R\$|\s/gi, "");
        if (!t) return null;
        if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
        else if (!/^\d+\.\d{1,2}$/.test(t)) t = t.replace(/\./g, "");
        return /^\d+(\.\d+)?$/.test(t) ? Math.round(Number(t) * 100) / 100 : null;
    }

    // Desconto da compra: "10%" (do subtotal) ou em reais ("150,00"). Vazio: sem desconto.
    function discountFromInput(text, subtotal) {
        const t = String(text ?? "").trim();
        if (!t) return { value: 0 };
        const pct = /^(\d+(?:[.,]\d+)?)\s*%$/.exec(t);
        if (pct) {
            const p = Number(pct[1].replace(",", "."));
            if (!(p >= 0 && p <= 100)) return { error: "A porcentagem do desconto vai de 0% a 100%." };
            return { value: reais(cents(subtotal) * p / 100), percent: p };
        }
        const v = parseMoney(t);
        if (v === null) return { error: "Desconto inválido. Use reais (150,00) ou porcentagem (10%)." };
        if (cents(v) > cents(subtotal)) return { error: "O desconto é maior que o valor das bolsas." };
        return { value: v };
    }

    // Desconto da reposição em porcentagem ("10", "10,5" ou "10%"), sobre o valor das bolsas.
    function discountFromPercent(text, subtotal) {
        const t = String(text ?? "").trim().replace(/\s*%$/, "");
        if (!t) return { value: 0, percent: 0 };
        const p = Number(t.replace(",", "."));
        if (!/^\d+(?:[.,]\d{1,2})?$/.test(t) || !(p >= 0 && p <= 100)) return { error: "O desconto vai de 0% a 100%." };
        return { value: reais(cents(subtotal) * p / 100), percent: p };
    }

    function restockItems(r) {
        return (Array.isArray(r && r.items) ? r.items : []).map(i => ({
            product_id: i && i.product_id ? String(i.product_id) : null,
            name: String((i && i.name) || "").trim(),
            color: String((i && i.color) || "").trim(),
            quantity: Math.max(0, Math.round(Number(i && i.quantity) || 0)),
            unit_cost: Math.max(0, Number(i && i.unit_cost) || 0)
        }));
    }

    // Contas de uma reposição: totais e o custo real de cada bolsa.
    // Reposição: "Total da compra" é o que se paga ao fornecedor (bolsas − desconto + frete).
    // O custo por venda (embalagem e entrega) é separado (saleCostRate): o kit_unit_cost de
    // reposições antigas não entra mais aqui.
    function restockSummary(r) {
        const items = restockItems(r);
        const pieces = items.reduce((n, i) => n + i.quantity, 0);
        const subC = items.reduce((n, i) => n + i.quantity * cents(i.unit_cost), 0);
        const discC = Math.min(Math.max(0, cents(r && r.discount)), subC);
        const freightC = Math.max(0, cents(r && r.freight));
        const freightUnitC = pieces ? freightC / pieces : 0;
        const lines = items.map(i => {
            const unitC = cents(i.unit_cost);
            const discUnitC = subC ? discC * unitC / subC : 0;
            const realC = Math.round(unitC - discUnitC + freightUnitC);
            return { ...i, discountUnit: reais(discUnitC), freightUnit: reais(freightUnitC), realUnit: reais(realC), lineTotal: reais(realC * i.quantity) };
        });
        return {
            pieces, subtotal: reais(subC), discount: reais(discC), freight: reais(freightC),
            total: reais(subC - discC + freightC),
            items: lines
        };
    }

    const dayOf = v => String(v || "").slice(0, 10);

    // Custo de uma bolsa vendida num dia:
    //  1) a reposição comprada mais recente até o dia da venda (a mais antiga, se a venda veio antes
    //     da primeira reposição);
    //  2) sem reposição recebida: o preço de custo do produto;
    //  3) sem nada: null (a bolsa fica na lista "sem preço de custo").
    function costResolver({ productCosts = {}, restocks = [] } = {}) {
        const bought = restocks.filter(r => r && r.status === "bought")
            .map(r => ({ day: dayOf(r.purchased_on), s: restockSummary(r) }))
            .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
        const byProduct = new Map();
        bought.forEach(b => {
            const per = new Map();
            b.s.items.forEach(i => {
                if (!i.product_id || !i.quantity) return;
                const x = per.get(i.product_id) || { q: 0, c: 0 };
                x.q += i.quantity; x.c += cents(i.realUnit) * i.quantity;
                per.set(i.product_id, x);
            });
            per.forEach((x, pid) => {
                const list = byProduct.get(pid) || [];
                list.push({ day: b.day, unit: reais(x.c / x.q) });
                byProduct.set(pid, list);
            });
        });
        const resolve = (productId, day) => {
            if (!productId) return null;
            const list = byProduct.get(String(productId));
            if (list && list.length) {
                let pick = null;
                for (const x of list) if (x.day <= day) pick = x;
                pick = pick || list[0];
                return { cost: pick.unit, source: "reposicao", day: pick.day };
            }
            const c = productCosts[String(productId)];
            if (c === null || c === undefined || c === "" || !Number.isFinite(Number(c))) return null;
            return { cost: reais(cents(c)), source: "produto" };
        };
        return resolve;
    }

    // Custo por venda (embalagem e Uber/motoboy da entrega) no dia de uma venda. rates: { "2026-12": 15 },
    // o valor salvo em cada mês. Vale até mudar: o mês sem valor usa o último antes dele; antes do
    // primeiro valor, o primeiro. Sem nenhum valor: null (o painel avisa que falta definir).
    function saleCostRate(rates, day) {
        const keys = rates && typeof rates === "object" ? Object.keys(rates).filter(k => /^\d{4}-\d{2}$/.test(k) && Number.isFinite(Number(rates[k]))).sort() : [];
        if (!keys.length) return null;
        const month = dayOf(day).slice(0, 7);
        let pick = keys[0];
        for (const k of keys) if (k <= month) pick = k;
        return reais(cents(rates[pick]));
    }

    // Dias de um mês (local): { key: "2026-12", from: "2026-12-01", to: "2026-12-31" }.
    function monthRange(year, monthIndex) {
        const first = new Date(year, monthIndex, 1), last = new Date(year, monthIndex + 1, 0);
        const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        return { key: ymd(first).slice(0, 7), from: ymd(first), to: ymd(last), start: first.getTime(), end: new Date(year, monthIndex + 1, 1).getTime() - 1 };
    }
    function dayKey(time) {
        const d = new Date(time);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    }

    // Lucro real de um período (from/to: "AAAA-MM-DD", com os dois dias).
    // sales: [{ day, total, net (null: taxa desconhecida), freight (frete repassado), hasItems,
    //          items: [{ product_id, name, qty }] }]
    // withdrawals: [{ taken_on, kind, amount }] — o que saiu do lucro (reinvestir ou guardar).
    //   leftover = lucro real − retiradas: o que ainda não teve destino (negativo: retirou mais que o lucro).
    function profitReport({ sales = [], operatingCosts = [], restocks = [], withdrawals = [], resolver, saleCostRates = null, from, to } = {}) {
        const resolve = resolver || costResolver({ restocks });
        const inRange = d => d >= from && d <= to;
        let revenueC = 0, feesC = 0, freightC = 0, cogsC = 0, pieces = 0, piecesCosted = 0, salesNoItems = 0, count = 0, feesUnknown = 0;
        let saleCostC = 0, saleCostSet = false;
        const saleCostUnits = new Set();
        const missing = new Map();
        sales.forEach(s => {
            const day = dayOf(s.day);
            if (!inRange(day)) return;
            count++;
            const totalC = cents(s.total);
            revenueC += totalC;
            if (s.net === null || s.net === undefined) feesUnknown++;
            else feesC += Math.max(0, totalC - cents(s.net));
            freightC += Math.max(0, cents(s.freight));
            const rate = saleCostRate(saleCostRates, day);
            if (rate !== null) { saleCostC += cents(rate); saleCostSet = true; saleCostUnits.add(cents(rate)); }
            const items = Array.isArray(s.items) ? s.items : [];
            if (!s.hasItems || !items.length) { salesNoItems++; return; }
            items.forEach(i => {
                const qty = Math.max(0, Math.round(Number(i.qty) || 0));
                if (!qty) return;
                pieces += qty;
                const c = resolve(i.product_id, day);
                if (c) { cogsC += cents(c.cost) * qty; piecesCosted += qty; return; }
                const name = String(i.name || "Produto");
                missing.set(name, (missing.get(name) || 0) + qty);
            });
        });
        const byCat = {};
        Object.keys(OPERATING_CATEGORIES).forEach(k => { byCat[k] = 0; });
        let opexC = 0, opexCount = 0, opexReinvestC = 0, opexMarketingC = 0, opexReserveC = 0;
        operatingCosts.forEach(o => {
            if (!inRange(dayOf(o.spent_on))) return;
            const c = cents(o.amount);
            opexC += c;
            opexCount++;
            if (o.paid_from === "reinvestimento") opexReinvestC += c;
            else if (o.paid_from === "marketing") opexMarketingC += c;
            else if (o.paid_from === "reserva") opexReserveC += c;
            const k = OPERATING_CATEGORIES[o.category] ? o.category : "outros";
            byCat[k] += c;
        });
        let boughtC = 0, plannedC = 0;
        restocks.forEach(r => {
            const t = cents(restockSummary(r).total);
            if (r.status === "bought" && inRange(dayOf(r.purchased_on))) boughtC += t;
            else if (r.status === "planned") plannedC += t;
        });
        const profitC = revenueC - feesC - freightC - cogsC - saleCostC - opexC;
        // Dinheiro do mês: o que as vendas deixaram depois das taxas, do frete, do custo por venda e
        // dos custos pagos pela loja. É dele que saem as retiradas. O custo das bolsas e os custos
        // pagos com o reinvestimento não entram: saem do reinvestimento (reinvestFund). O marketing
        // (bolsas enviadas para influenciadoras) e a reserva (bolsa danificada, sacola rasgada, conserto,
        // pagos com o dinheiro guardado) não saem de nenhum dos dois: só pesam no lucro real.
        const cashC = revenueC - feesC - freightC - saleCostC - (opexC - opexReinvestC - opexMarketingC - opexReserveC);
        Object.keys(byCat).forEach(k => { byCat[k] = reais(byCat[k]); });
        const byKind = {};
        Object.keys(WITHDRAWAL_KINDS).forEach(k => { byKind[k] = 0; });
        let withdrawnC = 0;
        withdrawals.forEach(w => {
            if (!inRange(dayOf(w.taken_on)) || !WITHDRAWAL_KINDS[w.kind]) return;
            const c = cents(w.amount);
            withdrawnC += c;
            byKind[w.kind] += c;
        });
        Object.keys(byKind).forEach(k => { byKind[k] = reais(byKind[k]); });
        return {
            sales: count, revenue: reais(revenueC), fees: reais(feesC), feesUnknown, freight: reais(freightC),
            cogs: reais(cogsC), pieces, piecesCosted, salesNoItems,
            saleCost: reais(saleCostC), saleCostSet, saleCostUnit: saleCostUnits.size === 1 ? reais([...saleCostUnits][0]) : null,
            missing: [...missing.entries()].map(([name, qty]) => ({ name, qty })).sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name, "pt-BR")),
            opex: reais(opexC), opexCount, opexByCategory: byCat, opexReinvest: reais(opexReinvestC), opexMarketing: reais(opexMarketingC), opexReserve: reais(opexReserveC),
            profit: reais(profitC), margin: revenueC ? profitC / revenueC : null,
            restockBought: reais(boughtC), restockPlanned: reais(plannedC),
            withdrawn: reais(withdrawnC), withdrawnByKind: byKind, leftover: reais(profitC - withdrawnC),
            cash: reais(cashC), cashLeft: reais(cashC - withdrawnC)
        };
    }

    // Objetivos do dinheiro guardado. Cada retirada "guardado" com goal_id soma no objetivo; a que
    // não tem objetivo (ou cujo objetivo foi apagado) fica "sem objetivo". Objetivo concluído: o
    // dinheiro dele já foi usado e sai do total guardado.
    //   por mês até a data = o que falta ÷ meses até o mês da data (o mês atual incluso)
    //   ritmo = o que já foi guardado ÷ meses desde a primeira retirada para ele (o atual incluso)
    //   previsão = mês atual + (o que falta ÷ ritmo), arredondado para cima
    const monthIndex = day => { const m = /^(\d{4})-(\d{2})/.exec(String(day || "")); return m ? Number(m[1]) * 12 + Number(m[2]) - 1 : null; };
    const monthKeyOf = i => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
    function goalsSummary(goals = [], withdrawals = [], today = "") {
        const now = monthIndex(today);
        const byId = new Map();
        (goals || []).forEach(g => byId.set(String(g.id), { c: 0, first: null }));
        let looseC = 0;
        (withdrawals || []).forEach(w => {
            if (!w || w.kind !== "guardado") return;
            const c = cents(w.amount);
            if (!(c > 0)) return;
            const x = w.goal_id === null || w.goal_id === undefined ? null : byId.get(String(w.goal_id));
            if (!x) { looseC += c; return; }
            x.c += c;
            const d = dayOf(w.taken_on);
            if (d && (!x.first || d < x.first)) x.first = d;
        });
        const list = (goals || []).map(g => {
            const x = byId.get(String(g.id));
            const targetC = cents(g.target_amount), savedC = x.c, leftC = Math.max(0, targetC - savedC);
            const reached = targetC > 0 && savedC >= targetC;
            const out = {
                id: g.id, name: String(g.name || ""), target: reais(targetC), saved: reais(savedC), left: reais(leftC),
                share: targetC ? Math.min(1, savedC / targetC) : 0, reached, done: !!g.done_on, done_on: g.done_on || null,
                target_date: g.target_date || null, monthsLeft: null, perMonth: null, late: false, pace: null, eta: null
            };
            if (reached || out.done || now === null) return out;
            if (g.target_date) {
                const n = monthIndex(g.target_date) - now + 1;
                if (n >= 1) { out.monthsLeft = n; out.perMonth = reais(Math.ceil(leftC / n)); }
                else out.late = true;
            }
            if (savedC > 0 && x.first) {
                const paceC = savedC / Math.max(1, now - monthIndex(x.first) + 1);
                out.pace = reais(Math.round(paceC));
                out.eta = monthKeyOf(now + Math.ceil(leftC / paceC));
            }
            return out;
        });
        const open = list.filter(g => !g.done), done = list.filter(g => g.done);
        const inGoalsC = open.reduce((t, g) => t + cents(g.saved), 0);
        return {
            goals: list, open, done,
            saved: reais(inGoalsC + looseC), inGoals: reais(inGoalsC), loose: reais(looseC),
            used: reais(done.reduce((t, g) => t + cents(g.saved), 0))
        };
    }

    // Dinheiro do reinvestimento: no dia 15 o dono tira o reinvestimento para o banco dele e paga
    // as bolsas do fornecedor com ele. Cada reposição (pedido feito ou recebida) sai desse dinheiro,
    // nunca do dinheiro da loja. O que sobra passa para o mês seguinte; o que faltou saiu do
    // dinheiro da loja e não vira dívida. carried = o que veio dos meses antes; left < 0 = faltou.
    function reinvestFund({ withdrawals = [], restocks = [], operatingCosts = [], from, to } = {}) {
        const events = [];
        operatingCosts.forEach(o => { if (o && o.paid_from === "reinvestimento") events.push({ day: dayOf(o.spent_on), c: -cents(o.amount) }); });
        withdrawals.forEach(w => { if (w && w.kind === "reinvestimento") events.push({ day: dayOf(w.taken_on), c: cents(w.amount) }); });
        restocks.forEach(r => { if (r && (r.status === "bought" || r.status === "planned")) events.push({ day: dayOf(r.purchased_on), c: -cents(restockSummary(r).total) }); });
        const before = new Map();
        events.forEach(e => { if (e.day && e.day < from) before.set(e.day.slice(0, 7), (before.get(e.day.slice(0, 7)) || 0) + e.c); });
        let carriedC = 0;
        [...before.keys()].sort().forEach(m => { carriedC = Math.max(0, carriedC + before.get(m)); });
        let addedC = 0, usedC = 0;
        events.forEach(e => { if (e.day >= from && e.day <= to) { if (e.c > 0) addedC += e.c; else usedC -= e.c; } });
        return { carried: reais(carriedC), added: reais(addedC), used: reais(usedC), left: reais(carriedC + addedC - usedC) };
    }

    // Saldos conferidos: o dono informa quanto há de verdade no dinheiro da loja (InfinitePay) e
    // no reinvestimento (o banco da loja); daí em diante a loja soma o líquido de cada venda e
    // desconta as retiradas; o reinvestimento soma as retiradas de reinvestimento e desconta as
    // reposições e os custos fixos pagos com ele.
    // Os custos fixos pagos pela loja (Simples, Olist, contabilidade, tráfego, envios…) saem do
    // reinvestimento, não do "Fica na loja": o cartão mostra o banco já sem os custos fixos do mês.
    // Por isso eles contam desde o dia 1º do mês conferido, mesmo os lançados antes de conferir
    // (pedido do dono). Marketing e reserva não saem de nenhum dos dois.
    // Para o resto, contam os lançamentos com data de depois do dia
    // conferido, ou do mesmo dia e lançados depois de conferir. O que já estava lançado quando o
    // dono conferiu (até com data à frente, como uma retirada marcada para o fim do mês) já está no
    // valor que ele informou: não conta de novo.
    // Cada venda nova soma o líquido (InfinitePay) e desconta o frete dos Correios e o custo por
    // venda (embalagem, Uber/motoboy), que a loja paga. As bolsas não entram: saem do reinvestimento.
    // sales: [{ time, net, freight }]. Sem saldo conferido: null.
    // refunds: [{ paid, time, net }], Pix devolvido à cliente. A venda sai das contas; o dinheiro dela só
    // sai do "Fica na loja" se já estava no valor conferido (paga antes de conferir, devolvida depois).
    function balances({ balances: b = {}, sales = [], refunds = [], withdrawals = [], restocks = [], operatingCosts = [], saleCostRates = null } = {}) {
        const after = cp => {
            const at = Date.parse(cp.at), day = dayKey(at);
            return (d, created) => {
                const x = dayOf(d), made = created ? Date.parse(created) : NaN;
                if (Number.isFinite(made) && made <= at) return false;
                return x > day || (x === day && Number.isFinite(made));
            };
        };
        let store = null, reinvest = null;
        if (b && b.store) {
            const at = Date.parse(b.store.at), late = after(b.store);
            let salesC = 0, outC = 0, backC = 0;
            sales.forEach(s => {
                if (!(Number(s.time) > at)) return;
                salesC += cents(s.net);
                outC += Math.max(0, cents(s.freight));
                const rate = saleCostRate(saleCostRates, dayKey(Number(s.time)));
                if (rate !== null) outC += cents(rate);
            });
            withdrawals.forEach(w => { if (w && WITHDRAWAL_KINDS[w.kind] && late(w.taken_on, w.created_at)) outC += cents(w.amount); });
            refunds.forEach(f => { if (f && Number(f.paid) <= at && Number(f.time) > at) backC += cents(f.net); });
            store = { amount: reais(cents(b.store.amount) + salesC - outC - backC), checked: reais(cents(b.store.amount)), at: b.store.at, sales: reais(salesC), out: reais(outC), refunds: reais(backC) };
        }
        if (b && b.reinvest) {
            const late = after(b.reinvest), monthStart = dayKey(Date.parse(b.reinvest.at)).slice(0, 8) + "01";
            const storeCost = o => o.paid_from !== "reinvestimento" && o.paid_from !== "marketing" && o.paid_from !== "reserva";
            let inC = 0, outC = 0, fixedC = 0;
            withdrawals.forEach(w => { if (w && w.kind === "reinvestimento" && late(w.taken_on, w.created_at)) inC += cents(w.amount); });
            restocks.forEach(r => { if (r && (r.status === "bought" || r.status === "planned") && late(r.purchased_on, r.created_at)) outC += cents(restockSummary(r).total); });
            operatingCosts.forEach(o => {
                if (!o) return;
                if (o.paid_from === "reinvestimento") { if (late(o.spent_on, o.created_at)) outC += cents(o.amount); }
                else if (storeCost(o) && dayOf(o.spent_on) >= monthStart) { outC += cents(o.amount); fixedC += cents(o.amount); }
            });
            // fixed: os custos fixos da loja que saíram do valor do banco (parte de out).
            reinvest = { amount: reais(cents(b.reinvest.amount) + inC - outC), checked: reais(cents(b.reinvest.amount)), at: b.reinvest.at, in: reais(inC), out: reais(outC), fixed: reais(fixedC) };
        }
        return { store, reinvest };
    }

    return { OPERATING_CATEGORIES, WITHDRAWAL_KINDS, parseMoney, discountFromInput, discountFromPercent, restockItems, restockSummary, costResolver, saleCostRate, monthRange, dayKey, profitReport, reinvestFund, balances, goalsSummary };
});
