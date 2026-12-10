// Vale-presente da MONTÊ: valores, código de 6 dígitos, validade e os e-mails do cartão digital.
// As rotas ficam em backend/server.js (/api/vale-presente/*) e a tabela em backend/sql/vale-presente.sql.
//
// O vale vira um cupom de valor fixo, uso único (coupons.max_uses = 1), válido por 6 meses:
// a sacola e o checkout já conferem e travam o cupom (claim_coupon), então o resgate não muda.
// Desconta das peças (o frete é à parte), numa compra só: se a compra for menor que o vale,
// a diferença não fica de saldo (como o cupom de valor fixo; cada peça custa pelo menos R$ 1).

const GIFT_CARD_AMOUNTS = Object.freeze([250, 300, 400]);
const GIFT_CARD_VALID_MONTHS = 6;
const GIFT_CARD_NSU_PREFIX = "VP-";
const GIFT_CARD_MESSAGE_MAX = 300;
const GIFT_CARD_NAME_MAX = 80;
const GIFT_CARD_EMAIL_MAX = 160;
// Fortaleza não tem horário de verão: UTC-3 o ano todo.
const FORTALEZA_OFFSET_MS = 3 * 60 * 60 * 1000;

function isGiftCardOrderNsu(value) {
    return typeof value === "string" && value.startsWith(GIFT_CARD_NSU_PREFIX);
}

// randomBytes: crypto.randomBytes (injetado para os testes).
function newGiftCardOrderNsu(randomBytes, now = Date.now()) {
    return GIFT_CARD_NSU_PREFIX + now + "-" + randomBytes(12).toString("hex");
}

// Código de 6 dígitos, de 100000 a 999999 (sem zero na frente, que some quando alguém
// digita o código numa planilha). Sorteio uniforme: descarta os números acima do último
// múltiplo de 900000 para nenhum código sair mais que os outros.
function generateGiftCardCode(randomBytes) {
    const range = 900000;
    const limit = Math.floor(0x100000000 / range) * range;
    for (let attempt = 0; attempt < 100; attempt++) {
        const value = randomBytes(4).readUInt32BE(0);
        if (value < limit) return String(100000 + (value % range));
    }
    throw new Error("Não foi possível sortear o código do vale-presente.");
}

// Fim do dia (23:59:59 em Fortaleza) do mesmo dia, 6 meses depois. Dia que não existe no mês
// final (31/08 → fevereiro) vira o último dia do mês.
function giftCardExpiresAt(from = new Date()) {
    const local = new Date(new Date(from).getTime() - FORTALEZA_OFFSET_MS);
    const months = local.getUTCMonth() + GIFT_CARD_VALID_MONTHS;
    const year = local.getUTCFullYear() + Math.floor(months / 12);
    const month = months % 12;
    const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const day = Math.min(local.getUTCDate(), lastDay);
    return new Date(Date.UTC(year, month, day, 23, 59, 59) + FORTALEZA_OFFSET_MS);
}

// dd/mm/aaaa em Fortaleza.
function formatGiftCardDate(value) {
    const local = new Date(new Date(value).getTime() - FORTALEZA_OFFSET_MS);
    const pad = n => String(n).padStart(2, "0");
    return pad(local.getUTCDate()) + "/" + pad(local.getUTCMonth() + 1) + "/" + local.getUTCFullYear();
}

function formatGiftCardAmount(amount) {
    const value = Number(amount);
    return "R$ " + (Number.isInteger(value) ? String(value) : value.toFixed(2).replace(".", ","));
}

// Texto de uma linha: sem caracteres de controle e com os espaços juntos.
function cleanLine(value) {
    if (typeof value !== "string" && typeof value !== "number") return "";
    return String(value).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
}

// Mensagem: mantém as quebras de linha (no máximo duas seguidas).
function cleanMessage(value) {
    if (typeof value !== "string") return "";
    return value
        .replace(/\r\n?/g, "\n")
        .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ")
        .split("\n").map(line => line.replace(/\s+/g, " ").trim()).join("\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
}

const defaultIsEmail = value => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);
const defaultMobileDigits = value => {
    let digits = String(value || "").replace(/\D/g, "");
    if (digits.length === 13 && digits.startsWith("55")) digits = digits.slice(2);
    return digits.length === 11 && digits[2] === "9" ? digits : null;
};

// Dados do formulário. Devolve { ok: true, data } ou { ok: false, field, message }.
// isEmail e mobileDigits: as mesmas conferências do checkout (backend/server.js).
function validateGiftCardRequest(body, { isEmail = defaultIsEmail, mobileDigits = defaultMobileDigits } = {}) {
    const b = body && typeof body === "object" ? body : {};
    const buyer = b.buyer && typeof b.buyer === "object" ? b.buyer : {};
    const recipient = b.recipient && typeof b.recipient === "object" ? b.recipient : {};
    const fail = (field, message) => ({ ok: false, field, message });

    const amount = Number(b.amount);
    if (!GIFT_CARD_AMOUNTS.includes(amount)) return fail("amount", "Escolha o valor do vale-presente.");

    const recipientName = cleanLine(recipient.name);
    if (recipientName.length < 2 || recipientName.length > GIFT_CARD_NAME_MAX) {
        return fail("recipientName", "Informe o nome de quem vai ganhar.");
    }
    const recipientEmail = cleanLine(recipient.email).toLowerCase();
    if (recipientEmail.length > GIFT_CARD_EMAIL_MAX || !isEmail(recipientEmail)) {
        return fail("recipientEmail", "Confira o e-mail de quem vai ganhar. Ex.: nome@gmail.com");
    }

    if (b.message !== undefined && b.message !== null && typeof b.message !== "string") {
        return fail("message", "Confira a mensagem.");
    }
    const message = cleanMessage(b.message || "");
    if (message.length > GIFT_CARD_MESSAGE_MAX) {
        return fail("message", "A mensagem pode ter até " + GIFT_CARD_MESSAGE_MAX + " caracteres.");
    }

    const buyerName = cleanLine(buyer.name);
    if (buyerName.length < 2 || buyerName.length > GIFT_CARD_NAME_MAX) {
        return fail("buyerName", "Informe o seu nome.");
    }
    const buyerEmail = cleanLine(buyer.email).toLowerCase();
    if (buyerEmail.length > GIFT_CARD_EMAIL_MAX || !isEmail(buyerEmail)) {
        return fail("buyerEmail", "Confira o seu e-mail. Ex.: nome@gmail.com");
    }
    const phoneDigits = typeof buyer.phone === "string" || typeof buyer.phone === "number" ? mobileDigits(String(buyer.phone)) : null;
    if (!phoneDigits) {
        return fail("buyerPhone", "Informe seu WhatsApp com DDD e 9 dígitos. Ex.: (85) 99999-9999.");
    }

    return {
        ok: true,
        data: {
            amount,
            message: message || null,
            buyer: { name: buyerName, email: buyerEmail, phoneDigits },
            recipient: { name: recipientName, email: recipientEmail }
        }
    };
}

function escapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;").replace(/'/g, "&#039;");
}

const firstName = value => cleanLine(value).split(" ")[0] || "";

const TERMS = "Vale para as peças da MONTÊ em uma única compra no site; o frete é à parte. " +
    "Se a compra for menor que o vale, a diferença não fica de saldo. " +
    "Não acumula com outro cupom e não é trocado por dinheiro.";

// Moldura dos e-mails da loja (a mesma dos e-mails de pedido).
function emailShell(kicker, inner) {
    return '<html><body style="margin:0;background:#f7f5f2;font-family:Arial,Helvetica,sans-serif;color:#171717;">' +
        '<div style="max-width:620px;margin:0 auto;padding:40px 20px;">' +
        '<div style="background:#111;color:#fff;text-align:center;padding:24px 20px;letter-spacing:6px;font-size:24px;">MONTÊ</div>' +
        '<div style="background:#fff;padding:38px 30px;">' +
        '<p style="margin:0 0 12px;font-size:12px;letter-spacing:2px;color:#777;">' + kicker + "</p>" +
        inner +
        "</div>" +
        '<p style="text-align:center;font-size:11px;color:#999;margin:20px 0;">MONTÊ — Bolsas e acessórios</p>' +
        "</div></body></html>";
}

// O cartão: preto com dourado, como a embalagem da loja.
function cardBlock({ amount, code, expiresAt, toName }) {
    return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:26px 0;background:#0b0b0b;border-collapse:collapse;">' +
        '<tr><td style="padding:8px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #c9a45c;border-collapse:collapse;">' +
        '<tr><td style="padding:34px 22px 30px;text-align:center;">' +
        '<div style="font-size:10px;letter-spacing:6px;color:#c9a45c;">VALE-PRESENTE</div>' +
        '<div style="margin:16px 0 0;font-family:Georgia,\'Times New Roman\',serif;font-size:26px;letter-spacing:10px;color:#f5efe6;">MONTÊ</div>' +
        '<div style="width:54px;height:1px;margin:18px auto;background:#c9a45c;line-height:1px;font-size:1px;">&nbsp;</div>' +
        (toName ? '<div style="font-family:Georgia,\'Times New Roman\',serif;font-style:italic;font-size:16px;color:#a79f95;">para ' + escapeHtml(toName) + "</div>" : "") +
        '<div style="margin:8px 0 18px;font-family:Georgia,\'Times New Roman\',serif;font-style:italic;font-size:46px;line-height:1.1;color:#c9a45c;">' + escapeHtml(formatGiftCardAmount(amount)) + "</div>" +
        '<div style="font-size:10px;letter-spacing:4px;color:#a79f95;">CÓDIGO</div>' +
        '<div style="margin:8px 0 0;font-family:\'Courier New\',Courier,monospace;font-size:34px;font-weight:bold;letter-spacing:10px;color:#f5efe6;">' + escapeHtml(code) + "</div>" +
        '<div style="margin:20px 0 0;font-size:11px;letter-spacing:1px;color:#a79f95;">Válido até ' + escapeHtml(formatGiftCardDate(expiresAt)) + " · uso único</div>" +
        "</td></tr></table></td></tr></table>";
}

function messageBlock(message, fromName) {
    if (!message) return "";
    const lines = escapeHtml(message).replace(/\n/g, "<br>");
    return '<div style="margin:0 0 26px;padding:20px 22px;background:#f7f5f2;border-left:2px solid #c9a45c;">' +
        '<p style="margin:0 0 10px;font-size:11px;letter-spacing:1.5px;color:#777;">MENSAGEM' + (fromName ? " DE " + escapeHtml(fromName.toUpperCase()) : "") + "</p>" +
        '<p style="margin:0;font-family:Georgia,\'Times New Roman\',serif;font-style:italic;font-size:17px;line-height:1.6;color:#171717;">' + lines + "</p></div>";
}

function stepsBlock(siteUrl) {
    const site = escapeHtml(String(siteUrl || "").replace(/^https?:\/\//, "").replace(/\/$/, ""));
    return '<p style="margin:0 0 6px;font-size:11px;letter-spacing:1.5px;color:#777;">COMO USAR</p>' +
        '<ol style="margin:8px 0 0;padding-left:20px;font-size:15px;line-height:1.8;color:#555;">' +
        "<li>Escolha suas peças em <strong>" + site + "</strong>.</li>" +
        "<li>Na finalização, digite o código no campo <strong>Cupom ou vale-presente</strong> e toque em APLICAR.</li>" +
        "<li>O valor do vale sai do total das peças.</li></ol>";
}

function buttonBlock(siteUrl, label) {
    return '<div style="text-align:center;margin:30px 0;"><a href="' + escapeHtml(siteUrl) + '" style="display:inline-block;background:#111;color:#fff;text-decoration:none;padding:15px 26px;font-size:13px;letter-spacing:1.5px;">' + label + "</a></div>";
}

const termsBlock = () => '<p style="margin:24px 0 0;font-size:12px;line-height:1.6;color:#999;">' + escapeHtml(TERMS) + "</p>";

// E-mail para quem ganha o vale.
function giftCardRecipientEmail({ card, code, expiresAt, siteUrl }) {
    const to = firstName(card.recipient_name);
    const from = firstName(card.buyer_name);
    const amount = formatGiftCardAmount(card.amount);
    const html = emailShell("VALE-PRESENTE",
        '<h1 style="margin:0 0 18px;font-size:28px;font-weight:500;">' + escapeHtml(to ? to + ", você ganhou um presente." : "Você ganhou um presente.") + "</h1>" +
        '<p style="font-size:15px;line-height:1.7;color:#555;">' + escapeHtml(cleanLine(card.buyer_name)) + " enviou para você um vale-presente MONTÊ de <strong>" + escapeHtml(amount) + "</strong>.</p>" +
        cardBlock({ amount: card.amount, code, expiresAt, toName: to }) +
        messageBlock(card.message, from) +
        stepsBlock(siteUrl) +
        buttonBlock(siteUrl, "ESCOLHER MEU PRESENTE") +
        termsBlock());
    const text = "Você ganhou um vale-presente MONTÊ de " + amount + ", enviado por " + cleanLine(card.buyer_name) + ".\n\n" +
        "Código: " + code + "\nVálido até " + formatGiftCardDate(expiresAt) + " (uso único).\n" +
        (card.message ? "\nMensagem de " + from + ":\n" + card.message + "\n" : "") +
        "\nComo usar: escolha suas peças em " + siteUrl + " e, na finalização, digite o código no campo \"Cupom ou vale-presente\".\n\n" + TERMS;
    return {
        subject: (from ? from + " enviou" : "Você ganhou") + " um vale-presente MONTÊ de " + amount,
        html,
        text
    };
}

// Cópia para quem comprou (com o código, caso precise reenviar).
function giftCardBuyerEmail({ card, code, expiresAt, siteUrl }) {
    const buyer = firstName(card.buyer_name);
    const to = cleanLine(card.recipient_name);
    const amount = formatGiftCardAmount(card.amount);
    const html = emailShell("VALE-PRESENTE ENVIADO",
        '<h1 style="margin:0 0 18px;font-size:28px;font-weight:500;">' + escapeHtml(buyer ? "Obrigada, " + buyer + "." : "Obrigada.") + "</h1>" +
        '<p style="font-size:15px;line-height:1.7;color:#555;">Seu pagamento foi confirmado e o vale-presente de <strong>' + escapeHtml(amount) +
        "</strong> foi enviado para <strong>" + escapeHtml(to) + "</strong> (" + escapeHtml(card.recipient_email) + ").</p>" +
        '<p style="font-size:15px;line-height:1.7;color:#555;">Esta é a sua cópia do cartão. Se o e-mail não chegar para quem ganhou, é só repassar o código.</p>' +
        cardBlock({ amount: card.amount, code, expiresAt, toName: firstName(to) }) +
        messageBlock(card.message, buyer) +
        termsBlock());
    const text = "Seu vale-presente MONTÊ de " + amount + " foi enviado para " + to + " (" + card.recipient_email + ").\n\n" +
        "Código: " + code + "\nVálido até " + formatGiftCardDate(expiresAt) + " (uso único).\n\n" + TERMS;
    return { subject: "MONTÊ — Vale-presente enviado para " + firstName(to), html, text };
}

// Aviso interno de venda (mesmo destino dos avisos de pedido).
function giftCardAdminEmail({ card, code, expiresAt }) {
    const amount = formatGiftCardAmount(card.amount);
    const html = emailShell("NOVO VALE-PRESENTE",
        '<h1 style="margin:0 0 22px;font-size:28px;font-weight:500;">Pagamento confirmado</h1>' +
        '<div style="padding:18px;background:#f7f5f2;margin-bottom:20px;"><strong style="font-size:20px;">' + escapeHtml(amount) + "</strong><br>" +
        '<span style="font-size:14px;color:#555;">Código: <strong>' + escapeHtml(code) + "</strong> · válido até " + escapeHtml(formatGiftCardDate(expiresAt)) + "</span></div>" +
        '<p style="line-height:1.7;font-size:14px;"><strong>Comprou:</strong> ' + escapeHtml(card.buyer_name) + " — " + escapeHtml(card.buyer_email) +
        (card.buyer_phone ? " — " + escapeHtml(card.buyer_phone) : "") +
        "<br><strong>Ganha:</strong> " + escapeHtml(card.recipient_name) + " — " + escapeHtml(card.recipient_email) +
        "<br><strong>Pagamento:</strong> " + escapeHtml(card.order_nsu) + "</p>" +
        '<p style="font-size:13px;line-height:1.6;color:#777;">O código está na aba Cupons do painel (valor fixo, uso único).</p>');
    const text = "NOVO VALE-PRESENTE MONTÊ\n\nValor: " + amount + "\nCódigo: " + code + "\nVálido até: " + formatGiftCardDate(expiresAt) +
        "\nComprou: " + card.buyer_name + " — " + card.buyer_email + "\nGanha: " + card.recipient_name + " — " + card.recipient_email;
    return { subject: "MONTÊ — NOVO VALE-PRESENTE " + amount + " — " + firstName(card.recipient_name), html, text };
}

module.exports = {
    GIFT_CARD_AMOUNTS,
    GIFT_CARD_VALID_MONTHS,
    GIFT_CARD_NSU_PREFIX,
    GIFT_CARD_MESSAGE_MAX,
    isGiftCardOrderNsu,
    newGiftCardOrderNsu,
    generateGiftCardCode,
    giftCardExpiresAt,
    formatGiftCardDate,
    formatGiftCardAmount,
    validateGiftCardRequest,
    giftCardRecipientEmail,
    giftCardBuyerEmail,
    giftCardAdminEmail
};
