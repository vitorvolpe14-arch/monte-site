// Limite de pedidos por endereço de internet, na borda da Cloudflare (wrangler.jsonc, "ratelimits").
//
// Os limites do server.js (createRateLimiter) contam na memória de cada instância, e o Worker roda
// em várias: um robô distribuía os pedidos entre elas. Estes contam por ponto da Cloudflare e barram
// antes de o servidor trabalhar. São folgados de propósito: operadoras de celular colocam muitas
// clientes no mesmo endereço, e quem compra não pode ser barrada.
const LOGIN = "LIMITE_LOGIN";         // 10 por minuto: senha do painel
const SENSITIVE = "LIMITE_SENSIVEL";  // 40 por minuto: checkout, cupom, CPF, pedido, frete, e-mail
const GENERAL = "LIMITE_GERAL";       // 600 por minuto: todo o resto que passa pelo servidor

const SENSITIVE_PATHS = /^\/api\/(criar-checkout|cupom|clientes\/|minhas-compras|pedido-confirmacao|vale-presente\/|frete\/|newsletter|lembrete-sacola\/)|^\/s\//;

// Qual limite vale para o endereço; null = sem limite aqui. O aviso de pagamento da InfinitePay
// fica de fora (uma venda não pode ser barrada; ele é conferido com a própria InfinitePay) e as
// fotos também (saem do cache da Cloudflare).
export function limitFor(pathname) {
    // "/API/Cupom" e "/api//cupom" chegam na mesma rota do Express.
    const path = pathname.toLowerCase().replace(/\/{2,}/g, "/");
    if (path === "/webhook-infinitepay" || path.startsWith("/media/")) return null;
    if (/^\/api\/admin\/login\/?$/.test(path)) return LOGIN;
    return SENSITIVE_PATHS.test(path) ? SENSITIVE : GENERAL;
}

// Em IPv6 cada casa ou celular recebe um bloco inteiro (/64): conta o bloco, não o endereço.
export function visitorKey(ip) {
    const text = String(ip || "").trim().toLowerCase();
    if (!text.includes(":")) return text;
    const [head, tail = ""] = text.split("::");
    const left = head ? head.split(":") : [];
    const right = tail ? tail.split(":") : [];
    const full = text.includes("::") ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right] : left;
    return full.slice(0, 4).map(part => part.replace(/^0+(?=.)/, "")).join(":") + "::/64";
}

// Resposta 429, ou null para seguir. Se a contagem falhar, a visitante passa.
export async function rateLimited(request, env) {
    const name = limitFor(new URL(request.url).pathname);
    const binding = name && env[name];
    const key = visitorKey(request.headers.get("cf-connecting-ip"));
    if (!binding || !key) return null;
    try {
        const { success } = await binding.limit({ key });
        if (success) return null;
    } catch (error) {
        console.warn("Limite na borda indisponível:", error.message);
        return null;
    }
    return new Response(JSON.stringify({ success: false, message: "Muitas solicitações. Aguarde alguns instantes e tente novamente." }), {
        status: 429,
        headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Retry-After": "60",
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff"
        }
    });
}
