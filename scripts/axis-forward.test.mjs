// Testes do repasse do aviso da InfinitePay ao Axis (backend/axis-forward.js).
// Rodar: node --test scripts/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { forwardToAxis, axisForwardUrl } = require("../backend/axis-forward.js");

const aviso = { order_nsu: "MONTE-1", transaction_nsu: "abc", invoice_slug: "xyz", amount: 49059 };
const AXIS = "https://finance-hub-worker.exemplo.workers.dev/infinitepay/token-de-teste";

test("sem segredo: não repassa nem chama a rede", async () => {
    let calls = 0;
    const r = await forwardToAxis(aviso, { url: "", fetchImpl: async () => { calls++; } });
    assert.deepEqual(r, { sent: false, reason: "sem endereço" });
    assert.equal(calls, 0);
});

test("endereço sem https é ignorado", async () => {
    assert.equal(axisForwardUrl("http://exemplo.com/x"), null);
    assert.equal(axisForwardUrl("não é endereço"), null);
    const r = await forwardToAxis(aviso, { url: "http://exemplo.com/x", fetchImpl: async () => assert.fail() });
    assert.equal(r.sent, false);
});

test("repassa o mesmo aviso em JSON por POST", async () => {
    let seen;
    const r = await forwardToAxis(aviso, {
        url: AXIS,
        fetchImpl: async (url, init) => {
            seen = { url, init };
            return new Response('{"ok":true}', { status: 200 });
        }
    });
    assert.deepEqual(r, { sent: true, status: 200 });
    assert.equal(seen.url, AXIS);
    assert.equal(seen.init.method, "POST");
    assert.equal(seen.init.headers["Content-Type"], "application/json");
    assert.deepEqual(JSON.parse(seen.init.body), aviso);
});

test("Axis fora do ar: não lança erro", async () => {
    const r = await forwardToAxis(aviso, { url: AXIS, fetchImpl: async () => { throw new TypeError("fetch failed"); } });
    assert.deepEqual(r, { sent: false, reason: "falha de rede" });
});

test("Axis recusa: não lança erro e informa o status", async () => {
    const r = await forwardToAxis(aviso, { url: AXIS, fetchImpl: async () => new Response("{}", { status: 404 }) });
    assert.deepEqual(r, { sent: false, status: 404 });
});

test("Axis lento: desiste no tempo limite", async () => {
    const started = Date.now();
    const r = await forwardToAxis(aviso, {
        url: AXIS,
        timeoutMs: 50,
        fetchImpl: (url, init) => new Promise((_, reject) => {
            init.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
        })
    });
    assert.deepEqual(r, { sent: false, reason: "tempo esgotado" });
    assert.ok(Date.now() - started < 2000);
});
