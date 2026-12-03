// Testes dos produtos novos da Olist → site (backend/olist-new-products.js).
// Rodar: node --test scripts/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { parseOlistDate, normalizeState, classifyListPage, productFromOlistDetail, variationColor, plainText } = require("../backend/olist-new-products.js");

const NOW = Date.parse("2026-12-03T12:00:00-03:00");

test("datas da Olist em formatos diferentes", () => {
    assert.equal(parseOlistDate("2026-12-01 10:00:00"), Date.parse("2026-12-01T10:00:00-03:00"));
    assert.equal(parseOlistDate("01/12/2026"), Date.parse("2026-12-01T00:00:00-03:00"));
    assert.equal(parseOlistDate("2026-12-01T13:00:00Z"), Date.parse("2026-12-01T13:00:00Z"));
    assert.equal(parseOlistDate(""), null);
    assert.equal(parseOlistDate("ontem"), null);
});

test("primeira leitura: só produtos recentes entram na fila; os antigos ficam conhecidos", () => {
    const state = normalizeState({});
    const items = [
        { id: 1, sku: "NOVA01", situacao: "A", tipo: "V", dataCriacao: "2026-12-01 09:00:00" },
        { id: 2, sku: "VELHA01", situacao: "A", tipo: "S", dataCriacao: "2025-03-01 09:00:00" },
        { id: 3, sku: "SEMDATA", situacao: "A", tipo: "S" },
        { id: 4, sku: "NOSITE", situacao: "A", tipo: "S", dataCriacao: "2026-12-02 09:00:00" },
        { id: 5, sku: "INATIVA", situacao: "I", tipo: "S", dataCriacao: "2026-12-02 09:00:00" },
        { id: 6, sku: "KIT01", situacao: "A", tipo: "K", dataCriacao: "2026-12-02 09:00:00" }
    ];
    const r = classifyListPage(items, { state, siteSkus: new Set(["NOSITE"]), now: NOW });
    assert.deepEqual(r.toQueue, ["1"]);
    assert.deepEqual(r.toKnow.sort(), ["2", "3", "4", "6"]);
});

test("depois da primeira leitura: todo produto ativo novo entra, mesmo sem data", () => {
    const state = normalizeState({ baseline_done: true, known: ["2"], queue: ["7"] });
    const items = [
        { id: 2, sku: "VELHA01", situacao: "A" },
        { id: 7, sku: "NAFILA", situacao: "A" },
        { id: 8, sku: "NOVO", situacao: "A" },
        { id: 9, sku: "JASITE", situacao: "A" }
    ];
    const r = classifyListPage(items, { state, siteSkus: new Set(["JASITE"]), now: NOW });
    assert.deepEqual(r.toQueue, ["8"]);
    assert.deepEqual(r.toKnow, ["9"]);
});

test("produto com cores vira produto oculto com uma cor por variação", () => {
    const r = productFromOlistDetail({
        id: 100, descricao: "Bag Lisboa", sku: "LISBOA", tipo: "V",
        precos: { preco: 499, precoPromocional: 399 },
        descricaoComplementar: "<p>Couro legítimo</p><p>Alça&nbsp;regulável</p>",
        dimensoes: { pesoBruto: 0.8, altura: 25, largura: 30, comprimento: 12 },
        categoria: { nome: "Bolsas" },
        anexos: [{ url: "https://s3.example.com/a.jpg" }, { url: "https://s3.example.com/a.jpg" }, { url: "http://inseguro/b.jpg" }],
        variacoes: [
            { id: 101, sku: "LISBOA-CAF", grade: [{ chave: "Cor", valor: "café" }] },
            { id: 102, sku: "LISBOA-PRE", descricao: "Bag Lisboa - Preto", grade: [] },
            { id: 103, sku: "", grade: [{ chave: "Cor", valor: "Sem SKU" }] }
        ]
    });
    assert.equal(r.product.name, "Bag Lisboa");
    assert.equal(r.product.active, false);
    assert.equal(r.product.price, 499);
    assert.equal(r.product.sale_price, 399);
    assert.equal(r.product.is_sale, true);
    assert.equal(r.product.category, "bolsas");
    assert.equal(r.product.description, "Couro legítimo\nAlça regulável");
    assert.equal(r.product.shipping_weight_kg, 0.8);
    assert.deepEqual(r.variants, [
        { sku: "LISBOA-CAF", color: "Café", olist_id: 101 },
        { sku: "LISBOA-PRE", color: "Preto", olist_id: 102 }
    ]);
    assert.deepEqual(r.images, ["https://s3.example.com/a.jpg"]);
});

test("produto simples vira uma cor 'Única'; cinto vai para cintos", () => {
    const r = productFromOlistDetail({ id: 200, descricao: "Cinto Roma", sku: "ROMA", tipo: "S", precos: { preco: "269,00" } });
    assert.equal(r.product.category, "cintos");
    assert.equal(r.product.price, 269);
    assert.equal(r.product.sale_price, null);
    assert.deepEqual(r.variants, [{ sku: "ROMA", color: "Única", olist_id: 200 }]);
});

test("sem preço ou sem SKU não cria", () => {
    assert.equal(productFromOlistDetail({ id: 1, descricao: "Bag X", sku: "X" }).error, "sem_preco");
    assert.equal(productFromOlistDetail({ id: 1, descricao: "Bag X", precos: { preco: 10 } }).error, "sem_sku");
    assert.equal(productFromOlistDetail({ id: 1, precos: { preco: 10 }, sku: "X" }).error, "sem_nome");
});

test("cor pela grade ou pelo fim da descrição", () => {
    assert.equal(variationColor({ grade: [{ chave: "Cor", valor: "caramelo" }] }, "Bag Y"), "Caramelo");
    assert.equal(variationColor({ descricao: "Bag Y - off white" }, "Bag Y"), "Off white");
    assert.equal(variationColor({ descricao: "Outra coisa" }, "Bag Y"), "");
});

test("texto da descrição sem HTML", () => {
    assert.equal(plainText("Linha 1<br>Linha 2 &amp; mais"), "Linha 1\nLinha 2 & mais");
});
