// Entrada da loja no Cloudflare Workers: o mesmo app Express do Render (server.js),
// atendido pelo httpServerHandler, e as tarefas periódicas pelos Cron Triggers.
// As páginas, o CSS, o JS e as fotos saem direto dos assets (veja wrangler.jsonc).
import { env } from "cloudflare:workers";
import * as cloudflareWorkers from "cloudflare:workers";
import { httpServerHandler } from "cloudflare:node";
import server from "./server.js";
import { rateLimited } from "./edge-limits.mjs";
import { withoutBeacon } from "./store-page.mjs";

const { app, runScheduledTask, setSiteAssets, setStoreKv, setBackgroundRunner, serveMediaRequest } = server;

// Páginas sem ".html" no endereço (/, /admin, /pagamento-sucesso) são lidas dos assets.
setSiteAssets(env.ASSETS);

// Cópia dos dados públicos da loja, para a página não esperar o Supabase (public-snapshot.js).
setStoreKv(env.LOJA_KV);

// Tarefas que seguem depois da resposta (ex.: enviar o pedido pago à Olist) usam o
// waitUntil da requisição em andamento; sem ele o Cloudflare as cancela.
setBackgroundRunner(cloudflareWorkers.waitUntil);

app.listen(3000);
const http = httpServerHandler({ port: 3000 });

// www, o endereço de teste (*.workers.dev) e o acesso sem cadeado (http) levam ao domínio da
// loja em https. Só GET/HEAD: os avisos de pagamento (POST) de checkouts antigos continuam
// sendo atendidos.
const SITE_HOST = "oficialmontee.com.br";

function redirectToSite(request) {
    if (request.method !== "GET" && request.method !== "HEAD") return null;
    const url = new URL(request.url);
    const otherAddress = url.hostname === "www." + SITE_HOST || url.hostname.endsWith(".workers.dev");
    const insecure = url.hostname === SITE_HOST && url.protocol === "http:";
    if (!otherAddress && !insecure) return null;
    return Response.redirect("https://" + SITE_HOST + url.pathname + url.search, 301);
}

export default {
    async fetch(request, env, ctx) {
        const redirect = redirectToSite(request);
        if (redirect) return redirect;
        // Fotos (/media/...) saem do cache da Cloudflare, sem passar pelo Express.
        const media = await serveMediaRequest(request, ctx);
        if (media) return media;
        return (await rateLimited(request, env)) || withoutBeacon(request, await http.fetch(request, env, ctx));
    },
    scheduled(controller, env, ctx) {
        ctx.waitUntil(runScheduledTask(controller.cron));
    }
};
