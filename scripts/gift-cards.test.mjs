// Testes do vale-presente (backend/gift-cards.js).
// Rodar: node --test scripts/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";

const require = createRequire(import.meta.url);
const gift = require("../backend/gift-cards.js");

const valid = {
    amount: 300,
    message: "Feliz aniversário!\nCom amor, Ana",
    buyer: { name: "Ana Souza", email: "Ana@Exemplo.com ", phone: "(85) 99999-1234" },
    recipient: { name: " Bia  Lima ", email: "bia@exemplo.com" }
};

test("só os valores R$ 250, 300 e 400", () => {
    assert.deepEqual([...gift.GIFT_CARD_AMOUNTS], [250, 300, 400]);
    for (const amount of [250, 300, 400, "400"]) {
        assert.equal(gift.validateGiftCardRequest({ ...valid, amount }).ok, true, String(amount));
    }
    for (const amount of [0, 100, 299, 500, "abc", null]) {
        const result = gift.validateGiftCardRequest({ ...valid, amount });
        assert.equal(result.ok, false);
        assert.equal(result.field, "amount");
    }
});

test("dados do formulário limpos e conferidos", () => {
    const result = gift.validateGiftCardRequest(valid);
    assert.equal(result.ok, true);
    assert.equal(result.data.amount, 300);
    assert.equal(result.data.buyer.email, "ana@exemplo.com");
    assert.equal(result.data.buyer.phoneDigits, "85999991234");
    assert.equal(result.data.recipient.name, "Bia Lima");
    assert.equal(result.data.message, "Feliz aniversário!\nCom amor, Ana");

    assert.equal(gift.validateGiftCardRequest({ ...valid, recipient: { ...valid.recipient, email: "bia@gmailcom" } }).field, "recipientEmail");
    assert.equal(gift.validateGiftCardRequest({ ...valid, recipient: { ...valid.recipient, name: "B" } }).field, "recipientName");
    assert.equal(gift.validateGiftCardRequest({ ...valid, buyer: { ...valid.buyer, phone: "8533334444" } }).field, "buyerPhone");
    assert.equal(gift.validateGiftCardRequest({ ...valid, buyer: { ...valid.buyer, email: { x: 1 } } }).field, "buyerEmail");
    assert.equal(gift.validateGiftCardRequest({ ...valid, message: "x".repeat(301) }).field, "message");
    assert.equal(gift.validateGiftCardRequest({ ...valid, message: { texto: "oi" } }).field, "message");
    assert.equal(gift.validateGiftCardRequest({ ...valid, message: "" }).data.message, null);
    assert.equal(gift.validateGiftCardRequest(null).ok, false);
});

test("código de 6 dígitos, sem zero na frente e sorteado de forma uniforme", () => {
    const seen = new Set();
    for (let i = 0; i < 5000; i++) {
        const code = gift.generateGiftCardCode(randomBytes);
        assert.match(code, /^[1-9][0-9]{5}$/);
        seen.add(code);
    }
    assert.ok(seen.size > 4900, "códigos demais repetidos: " + seen.size);

    // Número acima do último múltiplo de 900000 é descartado (sorteia de novo).
    const values = [0xffffffff, 899999];
    const fake = () => { const b = Buffer.alloc(4); b.writeUInt32BE(values.shift()); return b; };
    assert.equal(gift.generateGiftCardCode(fake), "999999");
});

test("pedido do vale começa com VP- e não se confunde com o pedido de peças", () => {
    const nsu = gift.newGiftCardOrderNsu(randomBytes, 1765370000000);
    assert.match(nsu, /^VP-1765370000000-[0-9a-f]{24}$/);
    assert.equal(gift.isGiftCardOrderNsu(nsu), true);
    assert.equal(gift.isGiftCardOrderNsu("MONTE-1765370000000-abc"), false);
    assert.equal(gift.isGiftCardOrderNsu(undefined), false);
});

test("validade de 6 meses, até o fim do dia em Fortaleza", () => {
    // 10/12/2026 às 08:30 em Fortaleza (11:30 UTC) → 10/06/2027 23:59:59 em Fortaleza.
    const expires = gift.giftCardExpiresAt(new Date("2026-12-10T11:30:00Z"));
    assert.equal(expires.toISOString(), "2027-06-11T02:59:59.000Z");
    assert.equal(gift.formatGiftCardDate(expires), "10/06/2027");
    // 31/08 → 28/02 (fevereiro não tem 31).
    assert.equal(gift.formatGiftCardDate(gift.giftCardExpiresAt(new Date("2027-08-31T15:00:00Z"))), "29/02/2028");
    assert.equal(gift.formatGiftCardDate(gift.giftCardExpiresAt(new Date("2026-08-31T15:00:00Z"))), "28/02/2027");
    // 22h em Fortaleza do dia 31/12 ainda é dia 31 (já é 01/01 em UTC).
    assert.equal(gift.formatGiftCardDate(gift.giftCardExpiresAt(new Date("2027-01-01T01:00:00Z"))), "30/06/2027");
});

test("e-mail de quem ganha traz valor, código, validade, mensagem e como usar", () => {
    const card = {
        order_nsu: "VP-1-abc", amount: 400, buyer_name: "Ana Souza", buyer_email: "ana@exemplo.com",
        recipient_name: "Bia Lima", recipient_email: "bia@exemplo.com", message: "Feliz <b>aniversário</b>\nbeijos"
    };
    const mail = gift.giftCardRecipientEmail({ card, code: "482913", expiresAt: "2027-06-11T02:59:59Z", siteUrl: "https://oficialmontee.com.br" });
    assert.match(mail.subject, /Ana enviou um vale-presente MONTÊ de R\$ 400/);
    assert.match(mail.html, /482913/);
    assert.match(mail.html, /R\$ 400/);
    assert.match(mail.html, /10\/06\/2027/);
    assert.match(mail.html, /Cupom ou vale-presente/);
    assert.match(mail.html, /Feliz &lt;b&gt;aniversário&lt;\/b&gt;<br>beijos/);
    assert.doesNotMatch(mail.html, /<b>aniversário/);
    assert.match(mail.html, /oficialmontee\.com\.br/);
    assert.match(mail.text, /Código: 482913/);

    const buyer = gift.giftCardBuyerEmail({ card, code: "482913", expiresAt: "2027-06-11T02:59:59Z", siteUrl: "https://oficialmontee.com.br" });
    assert.match(buyer.html, /bia@exemplo\.com/);
    assert.match(buyer.html, /482913/);
    const admin = gift.giftCardAdminEmail({ card, code: "482913", expiresAt: "2027-06-11T02:59:59Z" });
    assert.match(admin.subject, /NOVO VALE-PRESENTE R\$ 400/);
});
