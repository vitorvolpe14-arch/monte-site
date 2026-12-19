/* =====================================================
   CUSTOS E LUCRO REAL DA MONTÊ — contas puras (sem tela).
   Usado pelo painel (admin-costs.js), pelo servidor (backend/costs.js) e pelos testes.

   Reposição (compra do fornecedor):
     subtotal = soma de quantidade × preço de custo de cada bolsa
     total    = subtotal − desconto + frete (o que se paga ao fornecedor e à transportadora)
     custo real de cada bolsa = preço de custo − parte do desconto + parte do frete
       + custo por venda (embalagem e Uber/motoboy da entrega, por bolsa)
       · o desconto vem em % da compra
       · o desconto é dividido pelo valor (bolsa mais cara leva mais desconto, como um "10%")
       · o frete é dividido igual entre as peças
   Lucro real do mês (pelas bolsas vendidas):
     faturamento − taxas da maquininha − frete dos Correios repassado
       − custo das bolsas vendidas − custos operacionais
   O que foi gasto em reposição não sai do lucro na hora: vira custo quando a bolsa é vendida.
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
    const WITHDRAWAL_KINDS = { reinvestimento: "Reinvestimento", guardado: "Guardado" };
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
    // kit_unit_cost é o CUSTO POR VENDA (embalagem e Uber/motoboy da entrega), por bolsa: não é
    // pago ao fornecedor, então não entra no total; entra no custo real de cada bolsa (realUnit).
    function restockSummary(r) {
        const items = restockItems(r);
        const pieces = items.reduce((n, i) => n + i.quantity, 0);
        const subC = items.reduce((n, i) => n + i.quantity * cents(i.unit_cost), 0);
        const discC = Math.min(Math.max(0, cents(r && r.discount)), subC);
        const freightC = Math.max(0, cents(r && r.freight)), kitC = Math.max(0, cents(r && r.kit_unit_cost));
        const freightUnitC = pieces ? freightC / pieces : 0;
        const lines = items.map(i => {
            const unitC = cents(i.unit_cost);
            const discUnitC = subC ? discC * unitC / subC : 0;
            const realC = Math.round(unitC - discUnitC + freightUnitC + kitC);
            return { ...i, discountUnit: reais(discUnitC), freightUnit: reais(freightUnitC), kitUnit: reais(kitC), realUnit: reais(realC), lineTotal: reais(realC * i.quantity) };
        });
        return {
            pieces, subtotal: reais(subC), discount: reais(discC), freight: reais(freightC),
            kitUnit: reais(kitC), kit: reais(kitC * pieces),
            total: reais(subC - discC + freightC),
            items: lines
        };
    }

    const dayOf = v => String(v || "").slice(0, 10);

    // Custo de uma bolsa vendida num dia:
    //  1) a reposição comprada mais recente até o dia da venda (a mais antiga, se a venda veio antes
    //     da primeira reposição);
    //  2) sem reposição recebida: o preço de custo do produto + o custo por venda da última reposição;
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
        const withKit = bought.filter(b => cents(b.s.kitUnit) > 0);
        const kitC = withKit.length ? cents(withKit[withKit.length - 1].s.kitUnit) : 0;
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
            return { cost: reais(cents(c) + kitC), source: "produto", kit: reais(kitC) };
        };
        resolve.kitUnit = reais(kitC);
        return resolve;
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
    function profitReport({ sales = [], operatingCosts = [], restocks = [], withdrawals = [], resolver, from, to } = {}) {
        const resolve = resolver || costResolver({ restocks });
        const inRange = d => d >= from && d <= to;
        let revenueC = 0, feesC = 0, freightC = 0, cogsC = 0, pieces = 0, piecesCosted = 0, salesNoItems = 0, count = 0, feesUnknown = 0;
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
        let opexC = 0, opexCount = 0;
        operatingCosts.forEach(o => {
            if (!inRange(dayOf(o.spent_on))) return;
            const c = cents(o.amount);
            opexC += c;
            opexCount++;
            const k = OPERATING_CATEGORIES[o.category] ? o.category : "outros";
            byCat[k] += c;
        });
        let boughtC = 0, plannedC = 0;
        restocks.forEach(r => {
            const t = cents(restockSummary(r).total);
            if (r.status === "bought" && inRange(dayOf(r.purchased_on))) boughtC += t;
            else if (r.status === "planned") plannedC += t;
        });
        const profitC = revenueC - feesC - freightC - cogsC - opexC;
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
            missing: [...missing.entries()].map(([name, qty]) => ({ name, qty })).sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name, "pt-BR")),
            opex: reais(opexC), opexCount, opexByCategory: byCat,
            profit: reais(profitC), margin: revenueC ? profitC / revenueC : null,
            restockBought: reais(boughtC), restockPlanned: reais(plannedC),
            withdrawn: reais(withdrawnC), withdrawnByKind: byKind, leftover: reais(profitC - withdrawnC)
        };
    }

    return { OPERATING_CATEGORIES, WITHDRAWAL_KINDS, parseMoney, discountFromInput, discountFromPercent, restockItems, restockSummary, costResolver, monthRange, dayKey, profitReport };
});
