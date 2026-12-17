"use strict";

/* =====================================================
   REPASSE DO AVISO DA INFINITEPAY AO AXIS
   A InfinitePay avisa só o endereço que o site passou ao criar o link de pagamento
   (/webhook-infinitepay). Para o Axis (controle financeiro da MONTÊ) também saber da
   venda, o site repassa o mesmo aviso ao endereço do Axis, guardado no segredo
   AXIS_INFINITEPAY_URL (Cloudflare → monte-site → Settings → Variables and secrets).

   - Sem o segredo, nada é repassado.
   - O repasse roda em segundo plano e nunca muda a resposta do site à InfinitePay:
     qualquer erro ou demora do Axis é só registrado (sem o endereço, que tem o token).
   - O Axis confere cada aviso na InfinitePay e ignora repetidos.
   ===================================================== */

const AXIS_FORWARD_TIMEOUT_MS = 5000;

function axisForwardUrl(raw) {
    const value = typeof raw === "string" ? raw.trim() : "";
    if (!value) return null;
    try {
        const url = new URL(value);
        return url.protocol === "https:" ? url.toString() : null;
    } catch {
        return null;
    }
}

/**
 * Envia o aviso ao Axis. Nunca lança erro: devolve { sent, status?, reason? }.
 * @param {unknown} payload corpo do aviso da InfinitePay, como chegou ao site
 * @param {{ url?: string, fetchImpl?: typeof fetch, timeoutMs?: number }} options
 */
async function forwardToAxis(payload, options = {}) {
    const url = axisForwardUrl(options.url);
    if (!url) return { sent: false, reason: options.url ? "endereço inválido" : "sem endereço" };
    const fetchImpl = options.fetchImpl || fetch;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs || AXIS_FORWARD_TIMEOUT_MS);
    try {
        const response = await fetchImpl(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload ?? {}),
            signal: controller.signal
        });
        if (!response.ok) console.warn("Axis: aviso da InfinitePay recusado, status", response.status);
        return { sent: response.ok, status: response.status };
    } catch (error) {
        const reason = error && error.name === "AbortError" ? "tempo esgotado" : "falha de rede";
        console.warn("Axis: aviso da InfinitePay não repassado,", reason);
        return { sent: false, reason };
    } finally {
        clearTimeout(timer);
    }
}

module.exports = { forwardToAxis, axisForwardUrl, AXIS_FORWARD_TIMEOUT_MS };
