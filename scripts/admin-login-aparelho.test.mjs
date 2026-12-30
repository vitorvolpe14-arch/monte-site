// Login do painel: aviso quando a senha certa é usada em um aparelho novo (backend/server.js).
// Rodar: node --test scripts/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { scryptSync } from "node:crypto";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const PASSWORD = "senha-de-teste";
Object.assign(process.env, {
    NODE_ENV: "test", SUPABASE_URL: "https://supabase.test", SUPABASE_SERVICE_ROLE_KEY: "service-role-test",
    INFINITEPAY_HANDLE: "monte-teste", SITE_URL: "https://loja.test", PUBLIC_SITE_URL: "https://loja.test",
    ADMIN_EMAIL: "painel@loja.test", ADMIN_PASSWORD_HASH: "sal:" + scryptSync(PASSWORD, "sal", 32).toString("hex"),
    RESEND_API_KEY: "re_teste", RESEND_FROM_EMAIL: "loja@loja.test", ORDER_NOTIFICATION_EMAILS: "dona@loja.test"
});
const emails = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, options = {}) => {
    const url = String(input?.url || input);
    const json = body => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    if (url.startsWith("https://supabase.test/")) return json([]);
    if (url === "https://api.resend.com/emails") { emails.push(JSON.parse(options.body)); return json({ id: "1" }); }
    return realFetch(input, options);
};
const server = require("../backend/server.js").app.listen(0);
await new Promise(resolve => server.once("listening", resolve));
test.after(() => server.close());
const base = "http://127.0.0.1:" + server.address().port;
const wait = () => new Promise(resolve => setTimeout(resolve, 50));
const login = (password, cookie = "") => realFetch(base + "/api/admin/login", {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": "Mozilla/5.0 (iPhone)", ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify({ email: "painel@loja.test", password })
});

test("aparelho novo avisa a loja; o mesmo aparelho, não; cookie inventado avisa", async () => {
    const first = await login(PASSWORD);
    assert.equal(first.status, 200);
    await wait();
    assert.equal(emails.length, 1);
    assert.match(emails[0].subject, /Novo acesso ao painel/);
    assert.match(emails[0].text, /iPhone/);
    assert.ok(!emails[0].text.includes(PASSWORD));

    const cookies = first.headers.getSetCookie();
    const session = cookies.find(c => c.startsWith("monte_admin_session=")), device = cookies.find(c => c.startsWith("monte_admin_device="));
    for (const cookie of [session, device]) for (const flag of ["HttpOnly", "Secure", "SameSite=Lax"]) assert.ok(cookie.includes(flag));
    assert.match(device, /Path=\/api\/admin;/);

    assert.equal((await login(PASSWORD, device.split(";")[0])).status, 200);
    await wait();
    assert.equal(emails.length, 1);

    await login(PASSWORD, "monte_admin_device=inventado.assinatura");
    await wait();
    assert.equal(emails.length, 2);
});

test("o cookie do aparelho não abre o painel, e senha errada não ganha cookie", async () => {
    const device = (await login(PASSWORD)).headers.getSetCookie().find(c => c.startsWith("monte_admin_device=")).split(";")[0];
    const asSession = device.replace("monte_admin_device=", "monte_admin_session=");
    for (const cookie of [device, asSession]) assert.equal((await realFetch(base + "/api/admin/orders", { headers: { Cookie: cookie } })).status, 401);
    const wrong = await login("errada");
    assert.equal(wrong.status, 401);
    assert.deepEqual(wrong.headers.getSetCookie(), []);
});
