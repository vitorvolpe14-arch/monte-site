// O × de excluir foto fica por cima da miniatura. O visual do painel (admin-axis.css) põe
// position:relative em todo botão; sem a regra própria, o × ia para o fluxo e sumia (largura 0).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../admin-axis.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

test("o botão de excluir foto continua sobre a miniatura, nas telas e nos modais", () => {
    const override = css.match(/([^{}]*button\.image-remove[^{}]*)\{[^{}]*position:absolute[^{}]*\}/);
    assert.ok(override, "falta a regra que mantém button.image-remove com position:absolute");
    assert.match(override[1], /html\[data-theme\] \.app button\.image-remove/);
    assert.match(override[1], /html\[data-theme\] \.modal button\.image-remove/);
});
