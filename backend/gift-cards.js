// Vale-presente da MONTÊ (só digital): valores, código, validade e os e-mails do vale.
// As rotas ficam em backend/server.js (/api/vale-presente/*) e a tabela em backend/sql/vale-presente.sql.
//
// O vale vira um cupom de valor fixo, uso único (coupons.max_uses = 1), válido por 30 dias
// a partir da compra: a sacola e o checkout já conferem e travam o cupom (claim_coupon), então
// o resgate não muda. Desconta das peças (o frete é à parte), numa compra só: se a compra for
// menor que o vale, a diferença não fica de saldo (como o cupom de valor fixo; cada peça custa
// pelo menos R$ 1).
//
// Código: valor + "-" + 5 letras e números sorteados (ex.: 350-K7Q4M), sem o nome de quem ganha.
// Logo depois do pagamento, a página /vale-presente.html?pedido=VP-... mostra o cartão e baixa o
// PDF (backend/gift-card-pdf.js) para quem comprou mandar para quem vai ganhar. O e-mail de quem
// comprou é só a confirmação da compra (sem código); a loja recebe o aviso com o código e o PDF.

const GIFT_CARD_AMOUNTS = Object.freeze([250, 350, 450, 550, 650]);
const GIFT_CARD_VALID_DAYS = 30;
// Sorteio do código: letras e números sem os que se confundem (0 e O, 1, I e L).
const GIFT_CARD_CODE_LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ";
const GIFT_CARD_CODE_DIGITS = "23456789";
const GIFT_CARD_CODE_CHARS = GIFT_CARD_CODE_LETTERS + GIFT_CARD_CODE_DIGITS;
const GIFT_CARD_CODE_RANDOM_LENGTH = 5;
// Código repetido (raro: são uns 28 milhões de combinações para cada valor): sorteia de novo.
const GIFT_CARD_CODE_ATTEMPTS = 5;
const GIFT_CARD_NSU_PREFIX = "VP-";
const GIFT_CARD_MESSAGE_MAX = 300;
const GIFT_CARD_NAME_MAX = 80;
const GIFT_CARD_EMAIL_MAX = 160;
// Fortaleza não tem horário de verão: UTC-3 o ano todo.
const FORTALEZA_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function isGiftCardOrderNsu(value) {
    return typeof value === "string" && value.startsWith(GIFT_CARD_NSU_PREFIX);
}

// randomBytes: crypto.randomBytes (injetado para os testes).
function newGiftCardOrderNsu(randomBytes, now = Date.now()) {
    return GIFT_CARD_NSU_PREFIX + now + "-" + randomBytes(12).toString("hex");
}

// Chave do download do PDF (/api/vale-presente/pdf?chave=...): 24 bytes sorteados (32 caracteres).
// A página de retorno recebe a chave do servidor quando o vale está pago.
function newGiftCardDownloadKey(randomBytes) {
    return randomBytes(24).toString("base64url");
}

function isGiftCardDownloadKey(value) {
    return typeof value === "string" && /^[A-Za-z0-9_-]{32}$/.test(value);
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

const firstName = value => cleanLine(value).split(" ")[0] || "";

// Número de 0 a max-1 sorteado de forma uniforme: descarta o que passa do último múltiplo
// de max para nenhum número sair mais que os outros.
function randomBelow(max, randomBytes) {
    const limit = Math.floor(0x100000000 / max) * max;
    for (let attempt = 0; attempt < 100; attempt++) {
        const value = randomBytes(4).readUInt32BE(0);
        if (value < limit) return value % max;
    }
    throw new Error("Não foi possível sortear o código do vale-presente.");
}

// Código do vale: VALOR + "-" + 5 letras e números sorteados (350-K7Q4M): 8 caracteres divididos
// pelo hífen. Sempre com pelo menos uma letra e um número no sorteio; sem isso, sorteia de novo.
function generateGiftCardCode(amount, randomBytes) {
    for (let attempt = 0; attempt < 100; attempt++) {
        let part = "";
        for (let i = 0; i < GIFT_CARD_CODE_RANDOM_LENGTH; i++) {
            part += GIFT_CARD_CODE_CHARS[randomBelow(GIFT_CARD_CODE_CHARS.length, randomBytes)];
        }
        if (/[A-Z]/.test(part) && /[0-9]/.test(part)) return String(Math.round(Number(amount))) + "-" + part;
    }
    throw new Error("Não foi possível sortear o código do vale-presente.");
}

// Código no formato do vale-presente: um dos valores, "-" e 5 letras e números do sorteio.
const GIFT_CARD_CODE_PATTERN = new RegExp("^(?:" + GIFT_CARD_AMOUNTS.join("|") + ")-(?=.*[A-Z])(?=.*[0-9])[" + GIFT_CARD_CODE_CHARS + "]{" + GIFT_CARD_CODE_RANDOM_LENGTH + "}$");
function isGiftCardCode(code) {
    return typeof code === "string" && GIFT_CARD_CODE_PATTERN.test(code);
}

// Fim do dia (23:59:59 em Fortaleza) 30 dias depois da compra: comprado em 10/12, vale até 09/01.
function giftCardExpiresAt(from = new Date()) {
    const local = new Date(new Date(from).getTime() - FORTALEZA_OFFSET_MS);
    const endOfDay = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), 23, 59, 59);
    return new Date(endOfDay + GIFT_CARD_VALID_DAYS * DAY_MS + FORTALEZA_OFFSET_MS);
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
            recipient: { name: recipientName }
        }
    };
}

// O cartão de um vale pago, para a página de retorno (download do PDF) e para o PDF.
function giftCardViewData(card, now = new Date()) {
    const expired = Boolean(card.expires_at) && new Date(card.expires_at).getTime() < new Date(now).getTime();
    return {
        amount: Number(card.amount),
        to: firstName(card.recipient_name),
        from: firstName(card.buyer_name),
        message: card.message || null,
        code: expired ? null : card.code,
        expires_on: card.expires_at ? formatGiftCardDate(card.expires_at) : null,
        expired
    };
}

// Valor como no cartão impresso: R$ 350,00.
function formatGiftCardValue(amount) {
    return "R$ " + Number(amount || 0).toFixed(2).replace(".", ",");
}

function escapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;").replace(/'/g, "&#039;");
}

const TERMS = "Vale por " + GIFT_CARD_VALID_DAYS + " dias a partir da compra, para as peças da MONTÊ em uma única compra no site; o frete é à parte. " +
    "Se a compra for menor que o vale, a diferença não fica de saldo. " +
    "Não acumula com outro cupom e não é trocado por dinheiro.";
const STORE_WHATSAPP = "(85) 99216-3305";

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

const termsBlock = () => '<p style="margin:24px 0 0;font-size:12px;line-height:1.6;color:#999;">' + escapeHtml(TERMS) + "</p>";

// Resumo da compra (como o comprovante dos pedidos).
function receiptBlock(card, expiresAt) {
    const row = (label, value, strong) =>
        '<tr><td style="padding:9px 0;border-bottom:1px solid #eee;font-size:14px;color:#777;">' + label + "</td>" +
        '<td style="padding:9px 0;border-bottom:1px solid #eee;font-size:14px;text-align:right;color:#171717;">' + (strong ? "<strong>" + value + "</strong>" : value) + "</td></tr>";
    return '<p style="margin:26px 0 6px;font-size:11px;letter-spacing:1.5px;color:#777;">RESUMO DA COMPRA</p>' +
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">' +
        row("Vale-presente MONTÊ (digital)", escapeHtml(formatGiftCardValue(card.amount))) +
        row("Para", escapeHtml(cleanLine(card.recipient_name))) +
        (card.paid_at ? row("Data da compra", escapeHtml(formatGiftCardDate(card.paid_at))) : "") +
        row("Validade", "até " + escapeHtml(formatGiftCardDate(expiresAt)) + " (" + GIFT_CARD_VALID_DAYS + " dias, uso único)") +
        row("Total pago", escapeHtml(formatGiftCardValue(card.amount)), true) +
        "</table>";
}

// E-mail para quem comprou: a confirmação da compra com o vale em PDF anexo (pdfAttached), como
// garantia se a página que abre depois do pagamento for fechada antes de baixar. O código não vai
// no texto do e-mail, só no PDF. Se o PDF não puder ser gerado, o e-mail sai sem o anexo e
// manda baixar na página.
function giftCardBuyerEmail({ card, expiresAt, pdfAttached = false }) {
    const buyer = firstName(card.buyer_name);
    const toFull = cleanLine(card.recipient_name);
    const to = firstName(toFull);
    const amount = formatGiftCardValue(card.amount);
    const html = emailShell("COMPRA CONFIRMADA",
        '<h1 style="margin:0 0 18px;font-size:28px;font-weight:500;">' + escapeHtml(buyer ? "Obrigada, " + buyer + "." : "Obrigada.") + "</h1>" +
        '<p style="font-size:15px;line-height:1.7;color:#555;">Recebemos o pagamento do seu vale-presente MONTÊ de <strong>' + escapeHtml(amount) +
        "</strong> para <strong>" + escapeHtml(toFull) + "</strong>.</p>" +
        '<p style="font-size:15px;line-height:1.7;color:#555;">' +
        (pdfAttached
            ? "O vale em PDF, com o código, está anexo neste e-mail (é o mesmo da página que abriu logo depois do pagamento), para você enviar para "
            : "O vale em PDF, com o código, fica para baixar na página que abriu logo depois do pagamento, para você enviar para ") +
        escapeHtml(to || "quem vai ganhar") + " pelo WhatsApp ou por e-mail.</p>" +
        receiptBlock(card, expiresAt) +
        '<p style="font-size:14px;line-height:1.7;color:#555;margin:24px 0 0;">Precisa de ajuda? Fale com a MONTÊ pelo WhatsApp ' + STORE_WHATSAPP + ".</p>" +
        termsBlock());
    const text = "Compra confirmada. Recebemos o pagamento do seu vale-presente MONTÊ de " + amount + " para " + toFull + ".\n\n" +
        (pdfAttached
            ? "O vale em PDF, com o código, está anexo neste e-mail (é o mesmo da página que abriu logo depois do pagamento).\n\n"
            : "O vale em PDF, com o código, fica para baixar na página que abriu logo depois do pagamento.\n\n") +
        "Validade: até " + formatGiftCardDate(expiresAt) + " (" + GIFT_CARD_VALID_DAYS + " dias, uso único).\nTotal pago: " + amount + "\n\n" +
        "Precisa de ajuda? WhatsApp " + STORE_WHATSAPP + ".\n\n" + TERMS;
    return {
        subject: "Compra confirmada: vale-presente MONTÊ" + (to ? " para " + to : "") + " (" + amount + ")",
        html,
        text
    };
}

// Aviso interno de venda (mesmo destino dos avisos de pedido), com o código e o PDF anexo:
// se quem comprou não baixou o vale, a loja manda.
function giftCardAdminEmail({ card, code, expiresAt }) {
    const amount = formatGiftCardValue(card.amount);
    const html = emailShell("NOVO VALE-PRESENTE",
        '<h1 style="margin:0 0 22px;font-size:28px;font-weight:500;">Pagamento confirmado</h1>' +
        '<div style="padding:18px;background:#f7f5f2;margin-bottom:20px;"><strong style="font-size:20px;">' + escapeHtml(amount) + "</strong><br>" +
        '<span style="font-size:14px;color:#555;">Código: <strong>' + escapeHtml(code) + "</strong> · válido até " + escapeHtml(formatGiftCardDate(expiresAt)) + "</span></div>" +
        '<p style="line-height:1.7;font-size:14px;"><strong>Comprou:</strong> ' + escapeHtml(card.buyer_name) + " — " + escapeHtml(card.buyer_email) +
        (card.buyer_phone ? " — " + escapeHtml(card.buyer_phone) : "") +
        "<br><strong>Para:</strong> " + escapeHtml(card.recipient_name) +
        "<br><strong>Pagamento:</strong> " + escapeHtml(card.order_nsu) + "</p>" +
        '<p style="font-size:13px;line-height:1.6;color:#777;">O vale em PDF está anexo (é o mesmo que quem comprou baixa na página depois do pagamento). O código está na aba Cupons do painel (valor fixo, uso único).</p>');
    const text = "NOVO VALE-PRESENTE MONTÊ\n\nValor: " + amount + "\nCódigo: " + code + "\nVálido até: " + formatGiftCardDate(expiresAt) +
        "\nComprou: " + card.buyer_name + " — " + card.buyer_email + "\nPara: " + card.recipient_name;
    return { subject: "MONTÊ — NOVO VALE-PRESENTE " + amount + " — " + firstName(card.recipient_name), html, text };
}

module.exports = {
    GIFT_CARD_AMOUNTS,
    GIFT_CARD_VALID_DAYS,
    GIFT_CARD_NSU_PREFIX,
    GIFT_CARD_MESSAGE_MAX,
    GIFT_CARD_CODE_ATTEMPTS,
    isGiftCardOrderNsu,
    newGiftCardOrderNsu,
    newGiftCardDownloadKey,
    isGiftCardDownloadKey,
    generateGiftCardCode,
    isGiftCardCode,
    giftCardExpiresAt,
    formatGiftCardDate,
    formatGiftCardAmount,
    formatGiftCardValue,
    validateGiftCardRequest,
    giftCardViewData,
    giftCardBuyerEmail,
    giftCardAdminEmail
};
