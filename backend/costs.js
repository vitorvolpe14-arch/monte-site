/* =====================================================
   CUSTOS DA MONTÊ — conferência do que o painel manda ao servidor.
   Preço de custo de cada bolsa (product_costs), reposições (restock_purchases), custos
   operacionais (operating_costs) e retiradas (profit_withdrawals). Tabelas em
   backend/sql/custos-reposicao.sql e backend/sql/retiradas.sql.
   Funções puras: devolvem { value } pronto para o banco ou { error } para a tela.
===================================================== */
const { OPERATING_CATEGORIES, WITHDRAWAL_KINDS, restockSummary } = require("../profit-calc.js");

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

function sanitizeRestock(body) {
    const b = body || {};
    if (!isDay(b.purchased_on)) return { error: "Informe a data da compra." };
    const status = b.status === "bought" ? "bought" : b.status === "planned" ? "planned" : null;
    if (!status) return { error: "Diga se a compra já foi feita ou se ainda vai comprar." };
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
        const quantity = Number(it.quantity);
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) return { error: `Linha ${i + 1}: quantidade de 1 a 999.` };
        const unit = moneyValue(it.unit_cost);
        if (unit === null) return { error: `Linha ${i + 1}: informe o preço de custo da bolsa.` };
        items.push({ product_id: productId, name, quantity, unit_cost: unit });
    }
    const discount = moneyValue(b.discount ?? 0, 10000000), freight = moneyValue(b.freight ?? 0), kit = moneyValue(b.kit_unit_cost ?? 0, 100000);
    if (discount === null) return { error: "Desconto inválido." };
    if (freight === null) return { error: "Frete inválido." };
    if (kit === null) return { error: "Valor do kit de embalagem inválido." };
    const subtotal = restockSummary({ items }).subtotal;
    if (discount > subtotal) return { error: "O desconto é maior que o valor das bolsas." };
    return {
        value: {
            purchased_on: b.purchased_on, status, supplier: text(b.supplier, 80), items,
            discount, freight, kit_unit_cost: kit, notes: text(b.notes, 300)
        }
    };
}

function sanitizeOperatingCost(body) {
    const b = body || {};
    if (!isDay(b.spent_on)) return { error: "Informe a data do gasto." };
    if (!Object.prototype.hasOwnProperty.call(OPERATING_CATEGORIES, b.category)) return { error: "Escolha o tipo do custo." };
    const amount = moneyValue(b.amount);
    if (amount === null || amount <= 0) return { error: "Informe o valor do custo." };
    return { value: { spent_on: b.spent_on, category: b.category, description: text(b.description, 120), amount } };
}

// Retirada do lucro: para reinvestir ou para guardar.
function sanitizeWithdrawal(body) {
    const b = body || {};
    if (!isDay(b.taken_on)) return { error: "Informe a data da retirada." };
    if (!Object.prototype.hasOwnProperty.call(WITHDRAWAL_KINDS, b.kind)) return { error: "Diga se a retirada é para reinvestir ou para guardar." };
    const amount = moneyValue(b.amount);
    if (amount === null || amount <= 0) return { error: "Informe o valor da retirada." };
    return { value: { taken_on: b.taken_on, kind: b.kind, description: text(b.description, 120), amount } };
}

// Id numérico das linhas (reposição, custo operacional e retirada).
function rowId(v) {
    const s = String(v || "");
    return /^[1-9]\d{0,15}$/.test(s) ? s : null;
}

module.exports = { isUuid, isDay, moneyValue, sanitizeProductCost, sanitizeRestock, sanitizeOperatingCost, sanitizeWithdrawal, rowId };
