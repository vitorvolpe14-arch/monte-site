// Páginas montadas pelo servidor (/, /sale, /novidades...) sem a chamada das estatísticas da
// Cloudflare que ela mesma coloca no HTML.
//
// Essa chamada é barrada pela política de segurança (ela rodaria sem a permissão da visitante) e
// deixava um erro no console de toda visita. Com "no-transform" a Cloudflare não mexe na página.
// Quem permite as estatísticas continua contando: o script.js usa a configuração que está no
// index.html (meta monte-cf-analytics) e o endereço fixo liberado (loadCloudflareAnalytics).
//
// "no-transform" também desliga a compactação da Cloudflare; por isso a página sai compactada
// daqui: com o cabeçalho Content-Encoding, o Workers compacta o corpo ao enviar.
export function withoutBeacon(request, response) {
    const isHtml = /^text\/html\b/i.test(response.headers.get("content-type") || "");
    if (!isHtml || response.headers.has("content-encoding")) return response;
    const headers = new Headers(response.headers);
    const control = headers.get("cache-control");
    if (!/\bno-transform\b/i.test(control || "")) headers.set("Cache-Control", (control ? control + ", " : "") + "no-transform");
    const encoding = response.status === 200 && response.body ? acceptedEncoding(request) : "";
    if (encoding) {
        headers.set("Content-Encoding", encoding);
        headers.append("Vary", "Accept-Encoding");
        headers.delete("Content-Length");
    }
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

// O Accept-Encoding que chega ao Worker é da Cloudflare; o do navegador vem em request.cf.
export function acceptedEncoding(request) {
    const accepts = String(request.cf?.clientAcceptEncoding ?? request.headers.get("accept-encoding") ?? "").toLowerCase();
    const allowed = name => accepts.split(",").some(part => {
        const [encoding, ...params] = part.trim().split(";").map(text => text.trim());
        return encoding === name && !params.some(param => /^q=0(\.0+)?$/.test(param));
    });
    return allowed("br") ? "br" : allowed("gzip") ? "gzip" : "";
}
