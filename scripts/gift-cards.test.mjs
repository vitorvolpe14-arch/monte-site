// Testes do vale-presente (backend/gift-cards.js).
// Rodar: node --test scripts/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";

const require = createRequire(import.meta.url);
const gift = require("../backend/gift-cards.js");

const valid = {
    amount: 350,
    message: "Feliz aniversário!\nCom amor, Ana",
    buyer: { name: "Ana Souza", email: "Ana@Exemplo.com ", phone: "(85) 99999-1234" },
    recipient: { name: " Bia  Lima " }
};

test("só os valores R$ 250, 350, 450, 550 e 650", () => {
    assert.deepEqual([...gift.GIFT_CARD_AMOUNTS], [250, 350, 450, 550, 650]);
    for (const amount of [250, 350, 450, 550, 650, "650"]) {
        assert.equal(gift.validateGiftCardRequest({ ...valid, amount }).ok, true, String(amount));
    }
    for (const amount of [0, 100, 300, 400, 500, 700, "abc", null]) {
        const result = gift.validateGiftCardRequest({ ...valid, amount });
        assert.equal(result.ok, false);
        assert.equal(result.field, "amount");
    }
});

test("dados do formulário limpos e conferidos (sem e-mail de quem ganha)", () => {
    const result = gift.validateGiftCardRequest(valid);
    assert.equal(result.ok, true);
    assert.equal(result.data.amount, 350);
    assert.equal(result.data.buyer.email, "ana@exemplo.com");
    assert.equal(result.data.buyer.phoneDigits, "85999991234");
    assert.deepEqual(result.data.recipient, { name: "Bia Lima" });
    assert.equal(result.data.message, "Feliz aniversário!\nCom amor, Ana");

    assert.equal(gift.validateGiftCardRequest({ ...valid, recipient: { name: "B" } }).field, "recipientName");
    assert.equal(gift.validateGiftCardRequest({ ...valid, buyer: { ...valid.buyer, phone: "8533334444" } }).field, "buyerPhone");
    assert.equal(gift.validateGiftCardRequest({ ...valid, buyer: { ...valid.buyer, email: { x: 1 } } }).field, "buyerEmail");
    assert.equal(gift.validateGiftCardRequest({ ...valid, buyer: { ...valid.buyer, email: "ana@gmailcom" } }).field, "buyerEmail");
    assert.equal(gift.validateGiftCardRequest({ ...valid, message: "x".repeat(301) }).field, "message");
    assert.equal(gift.validateGiftCardRequest({ ...valid, message: { texto: "oi" } }).field, "message");
    assert.equal(gift.validateGiftCardRequest({ ...valid, message: "" }).data.message, null);
    assert.equal(gift.validateGiftCardRequest(null).ok, false);
});

test("código: primeiro nome de quem ganha + valor + 2 números", () => {
    assert.equal(gift.giftCardCodeName("Bia Lima"), "BIA");
    assert.equal(gift.giftCardCodeName("  ágata   souza"), "AGATA");
    assert.equal(gift.giftCardCodeName("Gabriela Souza"), "GABRIELA");
    assert.equal(gift.giftCardCodeName("Conceição"), "CONCEICA");
    assert.equal(gift.giftCardCodeName("Maria-Clara Dias"), "MARIACLA");
    assert.equal(gift.giftCardCodeName("Alexandra"), "ALEXANDR");
    assert.equal(gift.giftCardCodeName("123"), "MONTE");

    const seen = new Set();
    for (let i = 0; i < 3000; i++) {
        const code = gift.generateGiftCardCode("Bia Lima", 350, randomBytes);
        assert.match(code, /^BIA350-[0-9]{2}$/);
        seen.add(code);
    }
    assert.equal(seen.size, 100, "os 100 finais saem");

    // Código curto: no máximo 14 caracteres com 2 números (GABRIELA350-47).
    assert.match(gift.generateGiftCardCode("Maximilianoaugusto Ferreira", 650, randomBytes), /^MAXIMILI650-[0-9]{2}$/);
    assert.ok(gift.generateGiftCardCode("Maximilianoaugusto", 650, randomBytes).length <= 14);

    // Depois de 8 tentativas repetidas, 3 números; depois de 16, 4. Cabe no limite do cupom (30).
    assert.match(gift.generateGiftCardCode("Bia", 650, randomBytes, 8), /^BIA650-[0-9]{3}$/);
    assert.match(gift.generateGiftCardCode("Bia", 650, randomBytes, 16), /^BIA650-[0-9]{4}$/);
    const longest = gift.generateGiftCardCode("Maximilianoaugustoferreira", 650, randomBytes, 23);
    assert.ok(longest.length <= 16 && /^[A-Z0-9_-]{3,30}$/.test(longest), longest);
    assert.equal(gift.GIFT_CARD_CODE_ATTEMPTS, 24);

    // Número acima do último múltiplo de 100 é descartado (sorteia de novo); zero à esquerda fica.
    const values = [0xffffffff, 7];
    const fake = () => { const b = Buffer.alloc(4); b.writeUInt32BE(values.shift()); return b; };
    assert.equal(gift.generateGiftCardCode("Bia", 250, fake), "BIA250-07");
});

test("pedido do vale começa com VP- e a chave do download do PDF tem 32 caracteres", () => {
    const nsu = gift.newGiftCardOrderNsu(randomBytes, 1765370000000);
    assert.match(nsu, /^VP-1765370000000-[0-9a-f]{24}$/);
    assert.equal(gift.isGiftCardOrderNsu(nsu), true);
    assert.equal(gift.isGiftCardOrderNsu("MONTE-1765370000000-abc"), false);
    assert.equal(gift.isGiftCardOrderNsu(undefined), false);

    const key = gift.newGiftCardDownloadKey(randomBytes);
    assert.equal(gift.isGiftCardDownloadKey(key), true, key);
    assert.equal(gift.isGiftCardDownloadKey(key + "a"), false);
    assert.equal(gift.isGiftCardDownloadKey("../" + key.slice(3)), false);
    assert.equal(gift.isGiftCardDownloadKey(null), false);
});

test("validade de 30 dias a partir da compra, até o fim do dia em Fortaleza", () => {
    // 10/12/2026 às 08:30 em Fortaleza (11:30 UTC) → 09/01/2027 23:59:59 em Fortaleza.
    const expires = gift.giftCardExpiresAt(new Date("2026-12-10T11:30:00Z"));
    assert.equal(expires.toISOString(), "2027-01-10T02:59:59.000Z");
    assert.equal(gift.formatGiftCardDate(expires), "09/01/2027");
    // 22h em Fortaleza do dia 31/12 ainda é dia 31 (já é 01/01 em UTC) → 30/01.
    assert.equal(gift.formatGiftCardDate(gift.giftCardExpiresAt(new Date("2027-01-01T01:00:00Z"))), "30/01/2027");
    // Fevereiro: 01/02/2027 → 03/03/2027.
    assert.equal(gift.formatGiftCardDate(gift.giftCardExpiresAt(new Date("2027-02-01T15:00:00Z"))), "03/03/2027");
});

const card = {
    order_nsu: "VP-1-abc", amount: 450, buyer_name: "Ana Souza", buyer_email: "ana@exemplo.com", buyer_phone: "(85) 99999-1234",
    recipient_name: "Bia Lima", message: "Feliz <b>aniversário</b>\nbeijos", code: "BIA450-47",
    expires_at: "2027-01-10T02:59:59Z"
};

test("e-mail de quem comprou: confirmação da compra com o PDF anexo (o código só no PDF, sem link)", () => {
    const attached = gift.giftCardBuyerEmail({ card: { ...card, paid_at: "2026-12-10T12:20:00Z" }, code: card.code, expiresAt: card.expires_at, pdfAttached: true });
    assert.match(attached.html, /está anexo neste e-mail/);
    assert.match(attached.text, /está anexo neste e-mail/);
    assert.doesNotMatch(attached.html + attached.text + attached.subject, /BIA450-47/, "o código vai no PDF, não no texto");
    assert.doesNotMatch(attached.html, /href=/);

    // Sem o PDF (falhou ao gerar): manda baixar na página.
    const mail = gift.giftCardBuyerEmail({ card: { ...card, paid_at: "2026-12-10T12:20:00Z" }, code: card.code, expiresAt: card.expires_at });
    assert.doesNotMatch(mail.html, /anexo/);
    assert.match(mail.subject, /Compra confirmada: vale-presente MONTÊ para Bia \(R\$ 450,00\)/);
    assert.doesNotMatch(mail.html + mail.text + mail.subject, /BIA450-47/);
    assert.doesNotMatch(mail.html, /href=/);
    assert.match(mail.html, /COMPRA CONFIRMADA/);
    assert.match(mail.html, /RESUMO DA COMPRA/);
    assert.match(mail.html, /Total pago/);
    assert.match(mail.html, /R\$ 450,00/);
    assert.match(mail.html, /Bia Lima/);
    assert.match(mail.html, /10\/12\/2026/);
    assert.match(mail.html, /até 09\/01\/2027 \(30 dias, uso único\)/);
    assert.match(mail.html, /baixar na página/);
    assert.match(mail.html, /99216-3305/);
    assert.doesNotMatch(mail.html, /aniversário/, "a mensagem vai no PDF, não no e-mail");

    const admin = gift.giftCardAdminEmail({ card, code: card.code, expiresAt: card.expires_at });
    assert.match(admin.subject, /NOVO VALE-PRESENTE R\$ 450,00 — Bia/);
    assert.match(admin.html, /BIA450-47/);
    assert.match(admin.html, /ana@exemplo\.com/);
    assert.match(admin.html, /PDF está anexo/);
});

test("cartão para a página e o PDF: dados do vale; vencido não mostra o código", () => {
    const now = new Date("2026-12-20T12:00:00Z");
    assert.deepEqual(gift.giftCardViewData(card, now), {
        amount: 450, to: "Bia", from: "Ana", message: card.message, code: "BIA450-47", expires_on: "09/01/2027", expired: false
    });
    const later = gift.giftCardViewData(card, new Date("2027-01-10T03:00:00Z"));
    assert.equal(later.expired, true);
    assert.equal(later.code, null);
    assert.equal(gift.formatGiftCardValue(350), "R$ 350,00");
});

test("PDF do cartão: valor, para quem, código, validade e mensagem; sempre o mesmo arquivo", async () => {
    const { giftCardPdf, giftCardPdfFilename } = require("../backend/gift-card-pdf.js");
    const args = { amount: "R$ 450,00", to: "Bia", from: "Ana", code: "BIA450-47", expiresOn: "09/01/2027", message: "Feliz aniversário! 🎉\nbeijos", date: "2026-12-10T12:00:00Z" };
    const first = Buffer.from(await giftCardPdf(args));
    const second = Buffer.from(await giftCardPdf(args));
    assert.equal(first.subarray(0, 5).toString(), "%PDF-");
    assert.ok(first.equals(second), "o mesmo vale gera o mesmo PDF (o reenvio do e-mail não muda o anexo)");
    assert.ok(first.length < 60000, "PDF pequeno: " + first.length);
    // Sem mensagem e com nome comprido também gera.
    const plain = await giftCardPdf({ ...args, message: null, to: "Maximilianoaugusto" });
    assert.ok(plain.length > 1000);
    assert.equal(giftCardPdfFilename("BIA450-47"), "vale-presente-MONTE-BIA450-47.pdf");
});
