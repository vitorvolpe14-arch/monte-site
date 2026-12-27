// Pausa nas entregas do fim do ano: de 30/12/2026 a 03/01/2027 a MONTÊ não faz entregas, e elas
// voltam ao normal em 04/01. Os avisos do site aparecem até a pausa acabar; quem compra durante a
// pausa vê o prazo contado a partir da volta. Depois de "ends_at" tudo some sozinho.
// Próxima pausa: basta trocar as datas aqui (meia-noite em Fortaleza = 03:00 UTC).
const DELIVERY_PAUSE = Object.freeze({
    starts_at: "2026-12-30T03:00:00.000Z",
    ends_at: "2027-01-04T03:00:00.000Z",
    from: "30/12",
    until: "03/01",
    resumes: "04/01"
});

// A pausa que o site anuncia agora (antes e durante), ou null depois que ela acaba.
function announcedDeliveryPause(now = Date.now(), pause = DELIVERY_PAUSE) {
    return now < Date.parse(pause.ends_at) ? pause : null;
}

// Pedido pago (ou, sem pagamento ainda, feito) durante a pausa.
function orderInDeliveryPause(order, pause = DELIVERY_PAUSE) {
    const time = Date.parse(order?.paid_at || order?.created_at);
    return time >= Date.parse(pause.starts_at) && time < Date.parse(pause.ends_at);
}

// "1 dia útil" vira "1 dia útil a partir de 04/01" no pedido feito durante a pausa.
function deliveryDaysWithPause(days, order, pause = DELIVERY_PAUSE) {
    if (!orderInDeliveryPause(order, pause)) return days;
    return (days ? days + " " : "") + "a partir de " + pause.resumes;
}

// Frase para a cliente no pedido feito durante a pausa ("" nos outros).
function deliveryPauseNote(days, order, pause = DELIVERY_PAUSE) {
    if (!orderInDeliveryPause(order, pause)) return "";
    return "Não fazemos entregas de " + pause.from + " a " + pause.until + ". O prazo do seu pedido" +
        (days ? " (" + days + ")" : "") + " conta a partir de " + pause.resumes + ".";
}

// Aviso para a barra do topo.
const deliveryPauseBarText = pause => "SEM ENTREGAS DE " + pause.from + " A " + pause.until + ". VOLTAM DIA " + pause.resumes;

module.exports = { DELIVERY_PAUSE, announcedDeliveryPause, orderInDeliveryPause, deliveryDaysWithPause, deliveryPauseNote, deliveryPauseBarText };
