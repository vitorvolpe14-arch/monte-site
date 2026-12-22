/* =====================================================
   CUSTOS DA MONTÊ — conferência do que o painel manda ao servidor.
   Preço de custo de cada bolsa (product_costs), reposições (restock_purchases), custos
   operacionais (operating_costs), retiradas (profit_withdrawals) e objetivos do dinheiro
   guardado (savings_goals). Tabelas em backend/sql/custos-reposicao.sql, backend/sql/retiradas.sql
   e backend/sql/retiradas-pessoal-objetivos.sql.
   Funções puras: devolvem { value } pronto para o banco ou { error } para a tela.
===================================================== */
const { OPERATING_CATEGORIES, WITHDRAWAL_KINDS, restockSummary, discountFromPercent } = require("../profit-calc.js");
const { isGoalMonth } = require("./monthly-goals.js");

const MAX_MONEY = 1000000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(v) { return UUID.test(String(v || "")); }

// Dia "AAAA-MM-DD" que existe no calendário, de 2020 a 2100.
function isDay(v) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v || ""));
    if (!m) return false;
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    if (y < 2020 || y > 2100) return false;
    const t = new Date(Date.UTC(y, mo - 1, d));
    return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

// Valor em reais (número ou texto "180.5"), 2 casas, de 0 até max. Inválido: null.
function moneyValue(v, max = MAX_MONEY) {
    if (v === null || v === undefined || v === "") return null;
    const n = typeof v === "number" ? v : Number(String(v).replace(",", "."));
    if (!Number.isFinite(n) || n < 0 || n > max) return null;
    return Math.round(n * 100) / 100;
}

function text(v, max) { return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max); }

// Preço de custo de uma bolsa. Vazio tira o custo.
function sanitizeProductCost(body) {
    const raw = body && body.cost_price;
    if (raw === null || raw === undefined || raw === "") return { value: null };
    const v = moneyValue(raw);
    if (v === null) return { error: "Preço de custo inválido." };
    return { value: { cost_price: v } };
}

// SKU que a loja digita para uma bolsa nova (vai para a Olist): letras, números e - _ . /
const SKU = /^[A-Za-z0-9][A-Za-z0-9._\-/]{0,59}$/;

// Reposição. status: "planned" = Pedido feito; "bought" = Recebido (dá entrada no estoque).
// Cada bolsa: do catálogo (product_id + variant_id da cor) ou nova (nome, preço de venda,
// cor e SKU opcionais), com a quantidade e o preço do fornecedor. Desconto em % sobre as
// bolsas; frete da compra. kit_unit_cost é uma coluna antiga que não entra mais na conta: o
// custo por venda (embalagem e entrega) agora é separado (sale_cost, logo abaixo).
function sanitizeRestock(body) {
    const b = body || {};
    if (!isDay(b.purchased_on)) return { error: "Informe a data da compra." };
    const status = b.status === "bought" ? "bought" : b.status === "planned" ? "planned" : null;
    if (!status) return { error: "Diga se o pedido foi feito ou se a reposição já foi recebida." };
    const list = Array.isArray(b.items) ? b.items : [];
    if (!list.length) return { error: "Coloque pelo menos uma bolsa na reposição." };
    if (list.length > 100) return { error: "Uma reposição tem no máximo 100 linhas." };
    const items = [];
    for (const [i, raw] of list.entries()) {
        const it = raw || {};
        const name = text(it.name, 80);
        if (!name) return { error: `Linha ${i + 1}: escolha a bolsa ou escreva o nome.` };
        const productId = it.product_id ? String(it.product_id) : null;
        if (productId && !isUuid(productId)) return { error: `Linha ${i + 1}: bolsa inválida.` };
        const variantId = productId && it.variant_id ? String(it.variant_id) : null;
        if (variantId && !isUuid(variantId)) return { error: `${name}: cor inválida.` };
        if (productId && !variantId && status === "bought") return { error: `${name}: escolha a cor, para dar entrada no estoque.` };
        const quantity = Number(it.quantity);
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) return { error: `Linha ${i + 1}: quantidade de 1 a 999.` };
        const unit = moneyValue(it.unit_cost);
        if (unit === null) return { error: `Linha ${i + 1}: informe o preço de custo da bolsa.` };
        const item = { product_id: productId, variant_id: variantId, color: text(it.color, 40), name, quantity, unit_cost: unit };
        if (!productId) {
            const salePrice = it.sale_price === null || it.sale_price === undefined || it.sale_price === "" ? null : moneyValue(it.sale_price);
            if (salePrice === null && it.sale_price !== null && it.sale_price !== undefined && it.sale_price !== "") return { error: `${name}: preço de venda inválido.` };
            if (status === "bought" && !(salePrice > 0)) return { error: `${name}: informe o preço de venda, para cadastrar a bolsa na Olist e no site.` };
            const sku = text(it.sku, 60);
            if (sku && !SKU.test(sku)) return { error: `${name}: o SKU usa só letras, números e - _ . /` };
            item.sale_price = salePrice;
            item.sku = sku;
        }
        items.push(item);
    }
    const subtotal = restockSummary({ items }).subtotal;
    let discount, discountPercent = null;
    if (b.discount_percent !== undefined && b.discount_percent !== null && b.discount_percent !== "") {
        const d = discountFromPercent(String(b.discount_percent), subtotal);
        if (d.error) return { error: d.error };
        discount = d.value;
        discountPercent = d.percent;
    } else {
        discount = moneyValue(b.discount ?? 0, 10000000);
        if (discount === null) return { error: "Desconto inválido." };
        if (discount > subtotal) return { error: "O desconto é maior que o valor das bolsas." };
    }
    const freight = moneyValue(b.freight ?? 0), saleCost = moneyValue(b.kit_unit_cost ?? 0, 100000);
    if (freight === null) return { error: "Frete inválido." };
    if (saleCost === null) return { error: "Custo variável inválido." };
    return {
        value: {
            purchased_on: b.purchased_on, status, supplier: "", items,
            discount, discount_percent: discountPercent, freight, kit_unit_cost: saleCost, notes: text(b.notes, 300)
        }
    };
}

// Depois da entrada no estoque, as bolsas e as quantidades ficam como estão (o estoque da Olist
// e do site já mudou); preço, desconto, frete e observação ainda mudam.
const itemKey = i => [i && i.product_id || "", i && i.variant_id || "", text(i && i.name, 80), Number(i && i.quantity) || 0, text(i && i.sku, 60), text(i && i.color, 40)].join("|");
function sameRestockItems(a, b) {
    const x = Array.isArray(a) ? a : [], y = Array.isArray(b) ? b : [];
    return x.length === y.length && x.every((item, i) => itemKey(item) === itemKey(y[i]));
}

// A entrada no estoque já começou: as bolsas da reposição não mudam mais.
function stockStarted(row) {
    return Array.isArray(row && row.stock_log) && row.stock_log.length > 0;
}

// Bolsas da reposição que ainda faltam dar entrada (stock_log guarda o resultado de cada uma).
// "part": parou no meio (limite da Olist ou conexão expirada) e continua sozinha.
// retry: as que deram erro também.
function receivePending(row, { retry = false } = {}) {
    const items = Array.isArray(row && row.items) ? row.items : [];
    const log = new Map((Array.isArray(row && row.stock_log) ? row.stock_log : []).map(e => [Number(e && e.i), e]));
    return items.map((_, i) => i).filter(i => {
        const e = log.get(i);
        return !e || e.status === "part" || (retry && e.status === "error");
    });
}

// Uma entrada interrompida no meio (o servidor caiu entre a Olist e a gravação) vira erro:
// a Olist pode ou não ter recebido; a loja confere antes de tentar de novo.
const INTERRUPTED = "A entrada foi interrompida. Confira o estoque dessa bolsa na Olist e no site antes de tentar de novo.";
function settleInterrupted(log) {
    return (Array.isArray(log) ? log : []).map(e => e && e.status === "doing"
        ? { ...e, status: "error", msg: INTERRUPTED, olist: e.olist === "ok" ? "ok" : "unknown" }
        : e);
}

// SKU da cor de uma bolsa nova (produto com variação na Olist): SKU-COR.
function newBagVariantSku(sku, color) {
    const c = String(color || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, "").slice(0, 12);
    return c ? (sku + "-" + c).slice(0, 60) : sku;
}

// SKU para uma bolsa nova sem SKU digitado: letras do nome + a cor + o número da reposição.
function newBagSku(item, restockId, index) {
    const clean = v => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, "");
    const base = (clean(item && item.name).slice(0, 14) || "BOLSA") + (item && item.color ? "-" + clean(item.color).slice(0, 10) : "");
    return (base + "-R" + restockId + (index ? "-" + (index + 1) : "")).slice(0, 60);
}

// Corpo da entrada de estoque na Olist (POST /estoque/{idProduto}, tipo "E" = entrada).
function olistStockEntryBody({ quantity, unitCost, restockId }) {
    return {
        tipo: "E",
        quantidade: Number(quantity),
        precoUnitario: Math.round(Number(unitCost || 0) * 100) / 100,
        observacoes: "Reposição recebida no painel da MONTÊ (nº " + restockId + ")"
    };
}

// Corpo do cadastro de uma bolsa nova na Olist (POST /produtos). Com cor: produto com
// variação (grade "Cor"), como as bolsas da loja; sem cor: produto simples. O estoque já
// entra com a quantidade recebida. O site traz a bolsa da Olist sozinho, oculta até ativar.
function olistNewProductBody({ name, sku, color, salePrice, unitCost, quantity }) {
    const precos = { preco: Number(salePrice), precoCusto: Math.round(Number(unitCost || 0) * 100) / 100 };
    const body = { sku, descricao: name, tipo: color ? "V" : "S", unidade: "UN", precos, estoque: { controlar: true, inicial: color ? 0 : Number(quantity) } };
    if (color) {
        body.grade = ["Cor"];
        body.variacoes = [{ sku: newBagVariantSku(sku, color), precos: { preco: Number(salePrice) }, estoque: { inicial: Number(quantity) }, grade: [{ chave: "Cor", valor: color }] }];
    }
    return body;
}

// Mensagem curta de um erro da Olist ({ mensagem, detalhes: [{ campo, mensagem }] }).
function olistErrorText(error) {
    const d = error && error.data;
    const parts = [];
    if (d && typeof d === "object") {
        if (d.mensagem) parts.push(String(d.mensagem));
        (Array.isArray(d.detalhes) ? d.detalhes : []).slice(0, 3).forEach(x => { if (x && x.mensagem) parts.push((x.campo ? x.campo + ": " : "") + x.mensagem); });
    }
    const t = parts.join(" · ") || (error && error.status ? "Olist respondeu " + error.status : "Falha na Olist");
    return t.replace(/\s+/g, " ").slice(0, 200);
}

// loja: dinheiro da InfinitePay; reinvestimento: o dinheiro das bolsas; marketing: bolsas enviadas
// para influenciadoras; reserva: bolsa danificada, sacola rasgada, conserto, pagos com o dinheiro
// guardado. Marketing e reserva não saem da loja nem do reinvestimento: só entram no lucro como custo.
const PAID_FROM = ["loja", "reinvestimento", "marketing", "reserva"];
function sanitizeOperatingCost(body) {
    const b = body || {};
    if (!isDay(b.spent_on)) return { error: "Informe a data do gasto." };
    // O tipo é opcional (o painel não pede mais); quando vem, tem que ser um dos conhecidos.
    const hasCategory = b.category !== undefined && b.category !== null && b.category !== "";
    if (hasCategory && !Object.prototype.hasOwnProperty.call(OPERATING_CATEGORIES, b.category)) return { error: "Tipo de custo inválido." };
    const amount = moneyValue(b.amount);
    if (amount === null || amount <= 0) return { error: "Informe o valor do custo." };
    // De onde saiu o dinheiro: da loja (InfinitePay) ou do reinvestimento (já retirado no dia 15).
    const paidFrom = b.paid_from === undefined || b.paid_from === null || b.paid_from === "" ? "loja" : b.paid_from;
    if (!PAID_FROM.includes(paidFrom)) return { error: "Diga se o custo saiu da loja, do reinvestimento, do marketing ou da reserva." };
    return { value: { spent_on: b.spent_on, category: hasCategory ? b.category : null, description: text(b.description, 120), amount, paid_from: paidFrom } };
}

// Retirada do lucro: para reinvestir, guardar ou uso pessoal. O dinheiro guardado pode ir
// para um objetivo (goal_id); nas outras retiradas, o objetivo fica vazio.
function sanitizeWithdrawal(body) {
    const b = body || {};
    if (!isDay(b.taken_on)) return { error: "Informe a data da retirada." };
    if (!Object.prototype.hasOwnProperty.call(WITHDRAWAL_KINDS, b.kind)) return { error: "Diga se a retirada é para reinvestir, para guardar ou pessoal." };
    const amount = moneyValue(b.amount);
    if (amount === null || amount <= 0) return { error: "Informe o valor da retirada." };
    const rawGoal = b.goal_id === null || b.goal_id === undefined || b.goal_id === "" ? null : b.goal_id;
    const goal = b.kind === "guardado" && rawGoal !== null ? rowId(rawGoal) : null;
    if (b.kind === "guardado" && rawGoal !== null && !goal) return { error: "Objetivo inválido. Atualize a página." };
    return { value: { taken_on: b.taken_on, kind: b.kind, description: text(b.description, 120), amount, goal_id: goal ? Number(goal) : null } };
}

// Objetivo do dinheiro guardado: nome, quanto juntar e, se quiser, até quando. done_on marca o
// objetivo concluído (o dinheiro já foi usado).
const MAX_GOAL = 10000000;
function sanitizeSavingsGoal(body) {
    const b = body || {};
    const name = text(b.name, 60);
    if (!name) return { error: "Dê um nome ao objetivo." };
    const target = moneyValue(b.target_amount, MAX_GOAL);
    if (target === null || target <= 0) return { error: "Informe quanto você quer juntar." };
    const day = v => (v === null || v === undefined || v === "" ? null : v);
    const date = day(b.target_date), done = day(b.done_on);
    if (date !== null && !isDay(date)) return { error: "Data do objetivo inválida." };
    if (done !== null && !isDay(done)) return { error: "Data de conclusão inválida." };
    return { value: { name, target_amount: target, target_date: date, done_on: done } };
}

// Custo por venda (painel, Financeiro → "Custo variável"): quanto sai a cada venda, como a
// embalagem e o Uber ou motoboy da entrega. Fica no kv_store, na chave "sale_cost", como
// { rates: { "2026-12": 15 } }: o valor vale do mês dele em diante, até mudar. As contas do mês
// (contador, plano da Olist) ficam em Custos operacionais.
const SALE_COST_KEY = "sale_cost";
const MAX_SALE_COST = 1000;
function normalizeSaleCost(stored) {
    const rates = {};
    const source = stored && typeof stored === "object" && stored.rates && typeof stored.rates === "object" ? stored.rates : {};
    Object.keys(source).sort().forEach(month => {
        const value = moneyValue(source[month], MAX_SALE_COST);
        if (isGoalMonth(month) && value !== null) rates[month] = value;
    });
    return { rates };
}

// Pedido do painel { month, amount } → novos valores, ou { error }. amount vazio tira o valor
// do mês (volta a valer o do mês anterior); zero diz que, desse mês em diante, não há custo.
function applySaleCost(stored, body) {
    const month = body && body.month;
    if (!isGoalMonth(month)) return { error: "Mês inválido." };
    const raw = body.amount;
    const remove = raw === null || raw === undefined || raw === "";
    const value = remove ? null : moneyValue(raw, MAX_SALE_COST);
    if (!remove && value === null) return { error: "Informe o custo variável por venda em reais, até R$ 1.000." };
    const rates = { ...normalizeSaleCost(stored).rates };
    if (remove) delete rates[month];
    else rates[month] = value;
    return { value: normalizeSaleCost({ rates }) };
}

// Saldos conferidos (painel, Retiradas → "Conferir saldos"): quanto há de verdade no dinheiro da
// loja (InfinitePay) e no reinvestimento num momento. Daí em diante o painel soma o líquido das
// vendas e desconta retiradas, reposições e custos. Fica no kv_store, na chave "cash_balances",
// como { store: { amount, at }, reinvest: { amount, at } } (at = quando foi conferido).
const BALANCES_KEY = "cash_balances";
const MAX_BALANCE = 10000000;
function balanceEntry(v) {
    if (!v || typeof v !== "object") return null;
    const amount = moneyValue(v.amount, MAX_BALANCE), at = Date.parse(v.at);
    return amount === null || !Number.isFinite(at) ? null : { amount, at: new Date(at).toISOString() };
}
function normalizeBalances(stored) {
    const s = stored && typeof stored === "object" ? stored : {};
    const out = {};
    const store = balanceEntry(s.store), reinvest = balanceEntry(s.reinvest);
    if (store) out.store = store;
    if (reinvest) out.reinvest = reinvest;
    return out;
}
// Pedido do painel { store, reinvest } (reais) → saldos conferidos agora, ou { error }.
function applyBalances(stored, body, now = new Date()) {
    const b = body || {};
    const next = normalizeBalances(stored), at = now.toISOString();
    const fields = [["store", "Fica na loja"], ["reinvest", "Reinvestimento"]];
    let changed = false;
    for (const [key, label] of fields) {
        if (b[key] === undefined || b[key] === null || b[key] === "") continue;
        const amount = moneyValue(b[key], MAX_BALANCE);
        if (amount === null) return { error: `${label}: informe o valor em reais.` };
        next[key] = { amount, at };
        changed = true;
    }
    if (!changed) return { error: "Informe pelo menos um dos saldos." };
    return { value: next };
}

// Id numérico das linhas (reposição, custo operacional e retirada).
function rowId(v) {
    const s = String(v || "");
    return /^[1-9]\d{0,15}$/.test(s) ? s : null;
}

module.exports = {
    isUuid, isDay, moneyValue, sanitizeProductCost, sanitizeRestock, sanitizeOperatingCost, sanitizeWithdrawal, sanitizeSavingsGoal, rowId,
    sameRestockItems, stockStarted, receivePending, settleInterrupted, newBagSku, newBagVariantSku,
    olistStockEntryBody, olistNewProductBody, olistErrorText,
    SALE_COST_KEY, normalizeSaleCost, applySaleCost, BALANCES_KEY, normalizeBalances, applyBalances
};
