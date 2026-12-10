// Carrega o servidor (backend/server.js) e confere que as rotas do vale-presente existem.
// Rodar: node --test scripts/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

test("o servidor carrega com as rotas do vale-presente", () => {
    process.env.NODE_ENV = process.env.NODE_ENV || "test";
    process.env.PORT = process.env.PORT || "0";
    const loaded = require("../backend/server.js");
    const app = loaded?.app || loaded;
    const stack = app?._router?.stack || [];
    const routes = stack.filter(layer => layer.route).map(layer => Object.keys(layer.route.methods)[0] + " " + layer.route.path);
    assert.ok(routes.includes("post /api/vale-presente/checkout"), "falta POST /api/vale-presente/checkout");
    assert.ok(routes.includes("get /api/vale-presente/status"), "falta GET /api/vale-presente/status");
    assert.ok(!routes.includes("post /api/vale-presente/revelar"), "o REVELAR CÓDIGO saiu (o e-mail é só a confirmação)");
    assert.ok(routes.includes("get /api/vale-presente/pdf"), "falta GET /api/vale-presente/pdf");
    assert.ok(routes.includes("post /webhook-infinitepay"));
    const server = loaded?.server;
    if (server?.close) server.close();
});
