// Vale-presente da MONTÊ (só digital): valores, código, validade e os e-mails do vale.
// As rotas ficam em backend/server.js (/api/vale-presente/*) e a tabela em backend/sql/vale-presente.sql.
//
// O vale vira um cupom de valor fixo, uso único (coupons.max_uses = 1), válido por 30 dias
// a partir da compra: a sacola e o checkout já conferem e travam o cupom (claim_coupon), então
// o resgate não muda. Desconta das peças (o frete é à parte), numa compra só: se a compra for
// menor que o vale, a diferença não fica de saldo (como o cupom de valor fixo; cada peça custa
// pelo menos R$ 1).
//
// Código: primeiro nome de quem ganha + valor + "-" + 2 números sorteados (ex.: BIA350-47).
// O e-mail vai para quem comprou: resumo da compra, o cartão em PDF anexo (backend/gift-card-pdf.js),
// para ela mandar para quem vai ganhar, e um botão REVELAR CÓDIGO que abre
// /vale-presente.html?revelar=<token> (no corpo do e-mail o código fica escondido).

const GIFT_CARD_AMOUNTS = Object.freeze([250, 350, 450, 550, 650]);
const GIFT_CARD_VALID_DAYS = 30;
// Nome no código: até 8 letras, para o código ficar curto (no máximo 14 caracteres, como
// GABRIELA350-47; "Alexandra" vira ALEXANDR).
const GIFT_CARD_CODE_NAME_MAX = 8;
// Código repetido: 8 tentativas com 2 números, 8 com 3 e 8 com 4.
const GIFT_CARD_CODE_ATTEMPTS = 24;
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

// Chave do link REVELAR CÓDIGO: 24 bytes sorteados (32 caracteres). Quem tem o link vê o código.
function newGiftCardRevealToken(randomBytes) {
    return randomBytes(24).toString("base64url");
}

function isGiftCardRevealToken(value) {
    return typeof value === "string" && /^[A-Za-z0-9_-]{32}$/.test(value);
}

function giftCardRevealUrl(siteUrl, token) {
    return String(siteUrl || "").replace(/\/$/, "") + "/vale-presente.html?revelar=" + encodeURIComponent(token);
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

// Primeiro nome de quem ganha, sem acento, em maiúsculas e só com letras
// ("Ágata Lima" → "AGATA", "Maria-Clara" → "MARIACLA"), até 8 letras. Sem letras, "MONTE".
function giftCardCodeName(recipientName) {
    const letters = firstName(recipientName).normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase()
        .replace(/[^A-Z]/g, "").slice(0, GIFT_CARD_CODE_NAME_MAX);
    return letters || "MONTE";
}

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

// Código do vale: NOME + VALOR + "-" + números sorteados (BIA350-47).
// attempt: tentativa, quando o código já existe: 2 números nas 8 primeiras, depois 3, depois 4.
function generateGiftCardCode(recipientName, amount, randomBytes, attempt = 0) {
    const digits = attempt < 8 ? 2 : attempt < 16 ? 3 : 4;
    const number = String(randomBelow(10 ** digits, randomBytes)).padStart(digits, "0");
    return giftCardCodeName(recipientName) + String(Math.round(Number(amount))) + "-" + number;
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

// O que a página REVELAR CÓDIGO mostra (só de um vale pago).
function giftCardRevealData(card, now = new Date()) {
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

function escapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;").replace(/'/g, "&#039;");
}

const TERMS = "Vale por " + GIFT_CARD_VALID_DAYS + " dias a partir da compra, para as peças da MONTÊ em uma única compra no site; o frete é à parte. " +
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

// O cartão: preto com dourado, como a embalagem da loja. O código aparece como pontinhos: ele
// só é mostrado na página, ao tocar em REVELAR CÓDIGO.
function cardBlock({ amount, expiresAt, toName }) {
    return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:26px 0;background:#0b0b0b;border-collapse:collapse;">' +
        '<tr><td style="padding:8px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #c9a45c;border-collapse:collapse;">' +
        '<tr><td style="padding:34px 22px 30px;text-align:center;">' +
        '<div style="font-size:10px;letter-spacing:6px;color:#c9a45c;">VALE-PRESENTE</div>' +
        '<div style="margin:16px 0 0;font-family:Georgia,\'Times New Roman\',serif;font-size:26px;letter-spacing:10px;color:#f5efe6;">MONTÊ</div>' +
        '<div style="width:54px;height:1px;margin:18px auto;background:#c9a45c;line-height:1px;font-size:1px;">&nbsp;</div>' +
        (toName ? '<div style="font-family:Georgia,\'Times New Roman\',serif;font-style:italic;font-size:16px;color:#a79f95;">para ' + escapeHtml(toName) + "</div>" : "") +
        '<div style="margin:8px 0 18px;font-family:Georgia,\'Times New Roman\',serif;font-style:italic;font-size:46px;line-height:1.1;color:#c9a45c;">' + escapeHtml(formatGiftCardAmount(amount)) + "</div>" +
        '<div style="font-size:10px;letter-spacing:4px;color:#a79f95;">CÓDIGO</div>' +
        '<div style="margin:8px 0 0;font-family:\'Courier New\',Courier,monospace;font-size:28px;font-weight:bold;letter-spacing:6px;color:#5f584f;">• • • • • • • •</div>' +
        '<div style="margin:20px 0 0;font-size:11px;letter-spacing:1px;color:#a79f95;">Válido até ' + escapeHtml(formatGiftCardDate(expiresAt)) + " · uso único</div>" +
        "</td></tr></table></td></tr></table>";
}

function stepsBlock(siteUrl, toName) {
    const site = escapeHtml(String(siteUrl || "").replace(/^https?:\/\//, "").replace(/\/$/, ""));
    const who = toName ? escapeHtml(toName) : "Quem ganhou";
    return '<p style="margin:0 0 6px;font-size:11px;letter-spacing:1.5px;color:#777;">COMO USAR</p>' +
        '<ol style="margin:8px 0 0;padding-left:20px;font-size:15px;line-height:1.8;color:#555;">' +
        "<li>" + who + " escolhe as peças em <strong>" + site + "</strong>.</li>" +
        "<li>Na finalização, digita o código no campo <strong>Cupom ou vale-presente</strong> e toca em APLICAR.</li>" +
        "<li>O valor do vale sai do total das peças.</li></ol>";
}

function buttonBlock(url, label) {
    return '<div style="text-align:center;margin:30px 0;"><a href="' + escapeHtml(url) + '" style="display:inline-block;background:#111;color:#fff;text-decoration:none;padding:16px 30px;font-size:13px;letter-spacing:2px;">' + label + "</a></div>";
}

const termsBlock = () => '<p style="margin:24px 0 0;font-size:12px;line-height:1.6;color:#999;">' + escapeHtml(TERMS) + "</p>";

const money2 = value => "R$ " + Number(value || 0).toFixed(2).replace(".", ",");

// Resumo da compra (como o comprovante dos pedidos).
function receiptBlock(card, expiresAt) {
    const row = (label, value, strong) =>
        '<tr><td style="padding:9px 0;border-bottom:1px solid #eee;font-size:14px;color:#777;">' + label + "</td>" +
        '<td style="padding:9px 0;border-bottom:1px solid #eee;font-size:14px;text-align:right;color:#171717;">' + (strong ? "<strong>" + value + "</strong>" : value) + "</td></tr>";
    return '<p style="margin:26px 0 6px;font-size:11px;letter-spacing:1.5px;color:#777;">RESUMO DA COMPRA</p>' +
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">' +
        row("Vale-presente MONTÊ (digital)", escapeHtml(money2(card.amount))) +
        row("Para", escapeHtml(cleanLine(card.recipient_name))) +
        (card.paid_at ? row("Data da compra", escapeHtml(formatGiftCardDate(card.paid_at))) : "") +
        row("Validade", "até " + escapeHtml(formatGiftCardDate(expiresAt)) + " (" + GIFT_CARD_VALID_DAYS + " dias, uso único)") +
        row("Total pago", escapeHtml(money2(card.amount)), true) +
        "</table>";
}

// E-mail para quem comprou: resumo da compra, o cartão em PDF anexo (para mandar para quem vai
// ganhar) e o botão REVELAR CÓDIGO (o código não aparece no corpo do e-mail).
// hasPdf: false quando o PDF não pôde ser gerado (o e-mail sai mesmo assim, com o botão).
function giftCardBuyerEmail({ card, expiresAt, revealUrl, siteUrl, hasPdf = true }) {
    const buyer = firstName(card.buyer_name);
    const toFull = cleanLine(card.recipient_name);
    const to = firstName(toFull);
    const amount = formatGiftCardAmount(card.amount);
    const intro = hasPdf
        ? "Seu pagamento foi confirmado. O vale-presente para <strong>" + escapeHtml(toFull) + "</strong> está no <strong>PDF em anexo</strong>: é só baixar e enviar para " + escapeHtml(to || "quem vai ganhar") + " pelo WhatsApp ou por e-mail."
        : "Seu pagamento foi confirmado. O vale-presente para <strong>" + escapeHtml(toFull) + "</strong> está pronto: toque em REVELAR CÓDIGO para ver o cartão e baixar o PDF para enviar para " + escapeHtml(to || "quem vai ganhar") + ".";
    const html = emailShell("COMPRA CONFIRMADA",
        '<h1 style="margin:0 0 18px;font-size:28px;font-weight:500;">' + escapeHtml(buyer ? "Obrigada, " + buyer + "." : "Obrigada.") + "</h1>" +
        '<p style="font-size:15px;line-height:1.7;color:#555;">' + intro + "</p>" +
        receiptBlock(card, expiresAt) +
        cardBlock({ amount: card.amount, expiresAt, toName: to }) +
        '<p style="font-size:15px;line-height:1.7;color:#555;">Aqui o código fica escondido. Se preferir revelar junto com ' +
        escapeHtml(to || "quem vai ganhar") + ", na hora de presentear, toque no botão (a página também tem o PDF para baixar).</p>" +
        buttonBlock(revealUrl, "REVELAR CÓDIGO") +
        stepsBlock(siteUrl, to) +
        termsBlock());
    const text = "Seu pagamento foi confirmado. Vale-presente MONTÊ de " + amount + " para " + toFull + ".\n" +
        (hasPdf ? "O cartão está no PDF em anexo, para você enviar pelo WhatsApp ou por e-mail.\n" : "") +
        "\nPara ver o código (e baixar o PDF), abra: " + revealUrl + "\n" +
        "Válido até " + formatGiftCardDate(expiresAt) + " (uso único).\nTotal pago: " + money2(card.amount) + "\n\n" +
        "Como usar: escolher as peças em " + siteUrl + " e, na finalização, digitar o código no campo \"Cupom ou vale-presente\".\n\n" + TERMS;
    return {
        subject: "Compra confirmada: vale-presente MONTÊ" + (to ? " para " + to : "") + " (" + amount + ")",
        html,
        text
    };
}

// Aviso interno de venda (mesmo destino dos avisos de pedido), com o código à vista.
function giftCardAdminEmail({ card, code, expiresAt }) {
    const amount = formatGiftCardAmount(card.amount);
    const html = emailShell("NOVO VALE-PRESENTE",
        '<h1 style="margin:0 0 22px;font-size:28px;font-weight:500;">Pagamento confirmado</h1>' +
        '<div style="padding:18px;background:#f7f5f2;margin-bottom:20px;"><strong style="font-size:20px;">' + escapeHtml(amount) + "</strong><br>" +
        '<span style="font-size:14px;color:#555;">Código: <strong>' + escapeHtml(code) + "</strong> · válido até " + escapeHtml(formatGiftCardDate(expiresAt)) + "</span></div>" +
        '<p style="line-height:1.7;font-size:14px;"><strong>Comprou:</strong> ' + escapeHtml(card.buyer_name) + " — " + escapeHtml(card.buyer_email) +
        (card.buyer_phone ? " — " + escapeHtml(card.buyer_phone) : "") +
        "<br><strong>Para:</strong> " + escapeHtml(card.recipient_name) +
        "<br><strong>Pagamento:</strong> " + escapeHtml(card.order_nsu) + "</p>" +
        '<p style="font-size:13px;line-height:1.6;color:#777;">Quem comprou recebeu o resumo da compra, o cartão em PDF (o mesmo deste e-mail) e o botão para revelar o código. O código está na aba Cupons do painel (valor fixo, uso único).</p>');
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
    newGiftCardRevealToken,
    isGiftCardRevealToken,
    giftCardRevealUrl,
    giftCardCodeName,
    generateGiftCardCode,
    giftCardExpiresAt,
    formatGiftCardDate,
    formatGiftCardAmount,
    validateGiftCardRequest,
    giftCardRevealData,
    giftCardBuyerEmail,
    giftCardAdminEmail
};
