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

test("código: valor + hífen + 5 letras e números sorteados, sem o nome", () => {
    const seen = new Set();
    const chars = new Set();
    for (let i = 0; i < 3000; i++) {
        const code = gift.generateGiftCardCode(350, randomBytes);
        assert.match(code, /^350-[A-HJKMNP-Z2-9]{5}$/, code);
        const part = code.slice(4);
        assert.ok(/[A-Z]/.test(part) && /[0-9]/.test(part), "letras e números: " + code);
        assert.equal(code.replace("-", "").length, 8, "8 caracteres além do hífen");
        assert.ok(/^[A-Z0-9_-]{3,30}$/.test(code), "cabe no formato do cupom");
        seen.add(code);
        for (const c of part) chars.add(c);
    }
    assert.ok(seen.size > 2990, "quase nunca repete");
    // Sem os que se confundem (0 e O, 1, I e L); os outros 31 aparecem.
    for (const c of "0O1IL") assert.equal(chars.has(c), false, c);
    assert.equal(chars.size, 31);
    for (const amount of gift.GIFT_CARD_AMOUNTS) {
        assert.match(gift.generateGiftCardCode(amount, randomBytes), new RegExp("^" + amount + "-[A-Z0-9]{5}$"));
    }
    assert.equal(gift.GIFT_CARD_CODE_ATTEMPTS, 5);

    // Sorteio só com letras (ou só números) é descartado e sorteia de novo; o número acima do
    // último múltiplo de 31 também é descartado.
    const values = [0, 1, 2, 3, 4, 0xffffffff, 0, 23, 1, 24, 2];
    const fake = () => { const b = Buffer.alloc(4); b.writeUInt32BE(values.shift()); return b; };
    assert.equal(gift.generateGiftCardCode(250, fake), "250-A2B3C");
    assert.equal(values.length, 0);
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
