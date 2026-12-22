// Vendas do site que a Olist ainda não baixou, de uma cor (sincronização Olist → site).
//
// O estoque do site é o disponível na Olist menos as vendas do site que a Olist ainda não
// registrou. A venda do site fica na lista (sold) até o pedido ser enviado ou passar uma
// semana, mas a Olist costuma baixar a peça poucos minutos depois da venda. Descontar a
// venda de novo deixava o site com uma peça a menos que a Olist até o envio.
//
// Por isso cada conferência guarda o que viu (olist = disponível, sold = vendas do site na
// lista, pend = quantas dessas ainda não estavam baixadas) e a seguinte compara: o quanto o
// disponível da Olist caiu desde então é venda do site que a Olist baixou. Reposição na
// Olist (o disponível sobe) não conta como baixa. Sem conferência anterior, vale a regra
// segura: desconta todas as vendas do site, menos as reservadas na Olist.

function count(value) {
    const n = Number(value);
    return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
}

function known(value) {
    return value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value));
}

function olistWaitingSales({ sold, available, reserved = 0, prev = null } = {}) {
    const total = count(sold);
    if (!total) return 0;
    let waiting = total;
    if (prev && known(prev.olist) && known(prev.sold)) {
        // As que já aguardavam (um pedido que saiu da lista leva a parte dele), mais as
        // vendas novas, menos o que a Olist baixou desde a última conferência.
        const before = Math.min(count(prev.pend), count(prev.sold), total);
        const fresh = Math.max(0, total - count(prev.sold));
        const dropped = Math.max(0, count(prev.olist) - count(available));
        waiting = Math.max(0, before + fresh - dropped);
    }
    // O que a Olist reservou também já está registrado lá.
    return Math.min(waiting, Math.max(0, total - count(reserved)));
}

// Como cada venda paga do site entra na conta do estoque (sincronização Olist → site):
// - "unsent": o pedido não chegou à Olist (o envio falhou e a loja já mudou o status, por
//   exemplo para enviado ou entregue). A Olist não baixou a peça, então a venda é descontada
//   sempre, até o pedido chegar lá ou passar UNSENT_DAYS. Foi o que deixou a Bag Paris vinho
//   à venda de novo em 12/12/2026 (pedido 0104 recusado pela Olist com limite de chamadas,
//   depois marcado como entregue: o site voltou a mostrar a peça que a Olist ainda contava).
// - "waiting": pedido pago ou em preparação dos últimos RECENT_DAYS, ou que acabou de chegar
//   à Olist (até JUST_SENT_HOURS). Passa por olistWaitingSales, que para de descontar quando
//   a Olist baixa a peça.
// - null: não entra na conta (a Olist já tem o pedido e o estoque dela já vale).
const DAY_MS = 24 * 60 * 60 * 1000;
const SALE_STATUSES = ["paid", "processing", "shipped", "delivered"];
const RECENT_DAYS = 7;
const UNSENT_DAYS = 30;
const JUST_SENT_HOURS = 2;

function siteSaleKind(order, now = Date.now()) {
    if (!order || order.stock_decremented !== true) return null;
    const status = String(order.status || "").toLowerCase();
    if (!SALE_STATUSES.includes(status)) return null;
    const age = now - Date.parse(order.created_at || "");
    if (!Number.isFinite(age)) return null;
    if (!known(order.olist_order_id)) return age <= UNSENT_DAYS * DAY_MS ? "unsent" : null;
    if ((status === "paid" || status === "processing") && age <= RECENT_DAYS * DAY_MS) return "waiting";
    const sentAgo = now - Date.parse(order.olist_synced_at || "");
    if (Number.isFinite(sentAgo) && sentAgo <= JUST_SENT_HOURS * 60 * 60 * 1000) return "waiting";
    return null;
}

module.exports = { olistWaitingSales, siteSaleKind, SALE_STATUSES, UNSENT_DAYS };
