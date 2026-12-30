// Limites de pedidos na borda, página sem a chamada das estatísticas e o endereço sempre em https
// (backend/edge-limits.mjs, backend/store-page.mjs, backend/worker.mjs, wrangler.jsonc).
// Rodar: node --test scripts/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { limitFor, visitorKey, rateLimited } from "../backend/edge-limits.mjs";
import { withoutBeacon, acceptedEncoding } from "../backend/store-page.mjs";

const read = name => readFileSync(new URL("../" + name, import.meta.url), "utf8");

test("cada endereço cai no limite certo, e o aviso de pagamento nunca é barrado", () => {
    assert.equal(limitFor("/webhook-infinitepay"), null);
    assert.equal(limitFor("/media/product-images/a.webp"), null);
    assert.equal(limitFor("/api/admin/login"), "LIMITE_LOGIN");
    for (const path of ["/api/criar-checkout", "/api/cupom", "/api/clientes/buscar", "/api/minhas-compras", "/api/frete/cotacao", "/s/abc"]) assert.equal(limitFor(path), "LIMITE_SENSIVEL", path);
    for (const path of ["/", "/sale", "/api/catalogo", "/api/admin/orders", "/api/analytics/hit"]) assert.equal(limitFor(path), "LIMITE_GERAL", path);
    // O Express aceita maiúsculas e barra no fim: o limite também.
    assert.equal(limitFor("/API/Admin/Login/"), "LIMITE_LOGIN");
    assert.equal(limitFor("/api//cupom"), "LIMITE_SENSIVEL");
});

test("IPv6 conta por casa (/64); IPv4, pelo endereço", () => {
    assert.equal(visitorKey("203.0.113.9"), "203.0.113.9");
    assert.equal(visitorKey("2001:0db8:0001:0002:aaaa::1"), visitorKey("2001:db8:1:2:bbbb:cccc:0:9"));
    assert.equal(visitorKey("2001:db8::1"), "2001:db8:0:0::/64");
    assert.notEqual(visitorKey("2001:db8:1:2::1"), visitorKey("2001:db8:1:3::1"));
    assert.equal(visitorKey(null), "");
});

test("passou do limite: 429; contagem fora do ar ou sem endereço: a visitante passa", async () => {
    const request = new Request("https://oficialmontee.com.br/api/cupom", { method: "POST", headers: { "cf-connecting-ip": "203.0.113.9" } });
    const env = success => ({ LIMITE_SENSIVEL: { limit: async ({ key }) => { assert.equal(key, "203.0.113.9"); return { success }; } } });
    assert.equal(await rateLimited(request, env(true)), null);
    const blocked = await rateLimited(request, env(false));
    assert.equal(blocked.status, 429);
    assert.equal(blocked.headers.get("retry-after"), "60");
    assert.equal((await blocked.json()).success, false);
    assert.equal(await rateLimited(request, { LIMITE_SENSIVEL: { limit: async () => { throw new Error("fora do ar"); } } }), null);
    assert.equal(await rateLimited(request, {}), null);
    assert.equal(await rateLimited(new Request("https://oficialmontee.com.br/api/cupom"), env(false)), null);
});

test("wrangler.jsonc tem os três limites e a cópia dos dados que o servidor usa", () => {
    const config = vm.runInNewContext("(" + read("wrangler.jsonc") + ")");
    assert.deepEqual([...config.ratelimits.map(l => l.name)].sort(), ["LIMITE_GERAL", "LIMITE_LOGIN", "LIMITE_SENSIVEL"]);
    for (const limit of config.ratelimits) assert.ok([10, 60].includes(limit.simple.period));
    assert.equal(new Set(config.ratelimits.map(l => l.namespace_id)).size, 3);
    assert.equal(config.kv_namespaces[0].binding, "LOJA_KV");
    assert.match(read("backend/worker.mjs"), /setStoreKv\(env\.LOJA_KV\)/);
});

test("página sai com no-transform e compactada; o resto não muda", async () => {
    const page = (headers = {}) => new Response("<html></html>", { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache", "Content-Security-Policy": "x", ...headers } });
    const ask = accept => new Request("https://oficialmontee.com.br/", { headers: accept ? { "accept-encoding": accept } : {} });
    const out = withoutBeacon(ask("gzip, deflate, br, zstd"), page());
    assert.equal(out.headers.get("cache-control"), "no-cache, no-transform");
    assert.equal(out.headers.get("content-encoding"), "br");
    assert.equal(out.headers.get("content-security-policy"), "x");
    assert.equal(withoutBeacon(ask("gzip"), page()).headers.get("content-encoding"), "gzip");
    assert.equal(withoutBeacon(ask("br;q=0, identity"), page()).headers.get("content-encoding"), null);
    const json = new Response("{}", { headers: { "Content-Type": "application/json" } });
    assert.equal(withoutBeacon(ask("br"), json), json);
    const encoded = page({ "Content-Encoding": "gzip" });
    assert.equal(withoutBeacon(ask("br"), encoded), encoded);
    // O navegador de verdade vem em request.cf: o Accept-Encoding do Worker é o da Cloudflare.
    assert.equal(acceptedEncoding({ cf: { clientAcceptEncoding: "gzip" }, headers: new Headers({ "accept-encoding": "br" }) }), "gzip");
});

test("http, www e o endereço de teste levam ao site em https; pagamento (POST) segue", () => {
    const source = read("backend/worker.mjs");
    const code = source.slice(source.indexOf('const SITE_HOST'), source.indexOf("export default"));
    const redirect = vm.runInNewContext(code + "\nredirectToSite", { URL, Response: { redirect: (url, status) => ({ url, status }) } });
    const go = (url, method = "GET") => redirect({ url, method });
    for (const url of ["http://oficialmontee.com.br/sale?x=1", "https://www.oficialmontee.com.br/sale?x=1", "http://www.oficialmontee.com.br/sale?x=1", "https://monte-site.exemplo.workers.dev/sale?x=1"]) {
        assert.equal(go(url).url, "https://oficialmontee.com.br/sale?x=1", url);
        assert.equal(go(url).status, 301);
    }
    assert.equal(go("https://oficialmontee.com.br/"), null);
    assert.equal(go("http://oficialmontee.com.br/webhook-infinitepay", "POST"), null);
    assert.equal(go("http://localhost:8787/"), null);
});
