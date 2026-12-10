// PDF do vale-presente, no padrão do cartão impresso da MONTÊ: papel creme, moldura dourada fina
// com os cantos em degrau, "GIFT / VALE PRESENTE / R$ 350,00" e "Montê" em bordô. Além disso:
// para quem, código, validade e a mensagem de quem comprou.
// Quem comprou baixa o PDF na página logo depois do pagamento (/api/vale-presente/pdf) e manda
// para quem vai ganhar (WhatsApp ou e-mail). A loja recebe o mesmo PDF no aviso de venda.
// Feito com pdf-lib (JavaScript puro: roda no Render e no Cloudflare Workers) e as fontes do site
// (backend/gift-card-pdf-fonts.js, gerado por scripts/gift-card-pdf-fonts.py).

// As bibliotecas (e as fontes) só carregam no primeiro PDF: o resto do servidor não espera por
// elas ao iniciar (no Worker, cada início conta).
let lib = null;
function pdfLib() {
    if (!lib) {
        lib = { ...require("pdf-lib"), fontkit: require("@pdf-lib/fontkit"), FONTS: require("./gift-card-pdf-fonts.js") };
        const { rgb } = lib;
        const hex = value => rgb(parseInt(value.slice(1, 3), 16) / 255, parseInt(value.slice(3, 5), 16) / 255, parseInt(value.slice(5, 7), 16) / 255);
        lib.colors = {
            PAPER: hex("#f7f3ed"), // papel creme
            GOLD: hex("#b4925a"), // moldura
            INK: hex("#2b2220"), // texto principal (quase preto, puxado para o marrom)
            MUTED: hex("#8a7d74"), // textos de apoio
            WINE: hex("#6d2234") // "Montê"
        };
    }
    return lib;
}

const W = 620;
const H = 700;

// Só os caracteres que a fonte tem (emoji e outros somem), com os espaços juntos.
function fitToFont(text, font) {
    const supported = new Set(font.getCharacterSet());
    return String(text || "")
        .replace(/[“”]/g, '"').replace(/[‘’]/g, "'")
        .split("\n")
        .map(line => Array.from(line).filter(ch => supported.has(ch.codePointAt(0))).join("").replace(/\s+/g, " ").trim())
        .join("\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
}

// Quebra o texto em linhas de até maxWidth (respeita as quebras de linha da mensagem).
function wrapLines(text, font, size, maxWidth) {
    const lines = [];
    for (const paragraph of text.split("\n")) {
        if (!paragraph) { lines.push(""); continue; }
        let line = "";
        for (const word of paragraph.split(" ")) {
            const candidate = line ? line + " " + word : word;
            if (!line || font.widthOfTextAtSize(candidate, size) <= maxWidth) {
                line = candidate;
            } else {
                lines.push(line);
                line = word;
            }
            // Palavra sozinha maior que a linha: corta.
            while (font.widthOfTextAtSize(line, size) > maxWidth && line.length > 1) {
                let cut = line.length - 1;
                while (cut > 1 && font.widthOfTextAtSize(line.slice(0, cut), size) > maxWidth) cut--;
                lines.push(line.slice(0, cut));
                line = line.slice(cut);
            }
        }
        lines.push(line);
    }
    return lines;
}

function spacedWidth(text, font, size, spacing) {
    return font.widthOfTextAtSize(text, size) + spacing * Math.max(0, Array.from(text).length - 1);
}

// Texto centralizado em x, com espaçamento entre as letras.
function drawCentered(page, text, { y, font, size, color, spacing = 0, x = W / 2 }) {
    const { setCharacterSpacing } = pdfLib();
    const width = spacedWidth(text, font, size, spacing);
    if (spacing) page.pushOperators(setCharacterSpacing(spacing));
    page.drawText(text, { x: x - width / 2, y, size, font, color });
    if (spacing) page.pushOperators(setCharacterSpacing(0));
    return width;
}

// Moldura do cartão: uma linha fina em volta e, em cada canto, duas linhas paralelas que dobram
// o canto com um quadradinho em degrau (como no cartão impresso).
function drawFrame(page, color) {
    const m = 26;
    const line = (x1, y1, x2, y2, thickness = 0.7) => page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness, color });
    page.drawRectangle({ x: m, y: m, width: W - m * 2, height: H - m * 2, borderColor: color, borderWidth: 0.7 });
    const corners = [[m, H - m, 1, -1], [W - m, H - m, -1, -1], [m, m, 1, 1], [W - m, m, -1, 1]];
    for (const [cx, cy, sx, sy] of corners) {
        // Duas linhas por dentro, de cada lado do canto.
        for (const [offset, length] of [[6, 96], [11, 82]]) {
            line(cx + sx * offset, cy + sy * offset, cx + sx * (offset + length), cy + sy * offset);
            line(cx + sx * offset, cy + sy * offset, cx + sx * offset, cy + sy * (offset + length));
        }
        // Quadradinho em degrau, saindo um pouco da moldura.
        const s = 9;
        line(cx - sx * 4, cy + sy * s, cx + sx * s, cy + sy * s);
        line(cx + sx * s, cy - sy * 4, cx + sx * s, cy + sy * s);
    }
}

// { amount: "R$ 350,00", to, from, message, code, expiresOn: "09/01/2027", date, siteLabel }.
// Devolve os bytes do PDF (Uint8Array). O mesmo vale gera sempre o mesmo arquivo (data fixa,
// nomes das fontes sem sorteio).
async function giftCardPdf({ amount, to, from, message, code, expiresOn, date = new Date(0), siteLabel = "oficialmontee.com.br" }) {
    const { PDFDocument, fontkit, FONTS, colors } = pdfLib();
    const { PAPER, GOLD, INK, MUTED, WINE } = colors;
    const doc = await PDFDocument.create({ updateMetadata: false });
    doc.registerFontkit(fontkit);
    const bytes = base64 => Uint8Array.from(Buffer.from(base64, "base64"));
    // Números "retos" (lnum), como no cartão impresso: R$ 350,00 com todos os algarismos da mesma altura.
    const serif = await doc.embedFont(bytes(FONTS.playfair), { subset: true, customName: "MONTEA+PlayfairDisplay-Regular", features: { lnum: true } });
    const serifItalic = await doc.embedFont(bytes(FONTS.playfairItalic), { subset: true, customName: "MONTEB+PlayfairDisplay-Italic", features: { lnum: true } });
    const sans = await doc.embedFont(bytes(FONTS.dmSans), { subset: true, customName: "MONTEC+DMSans-Regular" });
    const sansMedium = await doc.embedFont(bytes(FONTS.dmSansMedium), { subset: true, customName: "MONTED+DMSans-Medium" });

    doc.setTitle("Vale-presente MONTÊ" + (to ? " para " + to : ""));
    doc.setAuthor("MONTÊ");
    doc.setCreator("MONTÊ — oficialmontee.com.br");
    doc.setProducer("MONTÊ");
    doc.setCreationDate(new Date(date));
    doc.setModificationDate(new Date(date));

    const page = doc.addPage([W, H]);
    page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: PAPER });
    drawFrame(page, GOLD);

    // GIFT / VALE PRESENTE / R$ 350,00 (como no cartão impresso)
    drawCentered(page, "GIFT", { y: H - 120, font: serif, size: 15, color: INK, spacing: 3 });
    drawCentered(page, "VALE PRESENTE", { y: H - 162, font: serif, size: 31, color: INK, spacing: 2.2 });
    drawCentered(page, fitToFont(amount, serif), { y: H - 248, font: serif, size: 68, color: INK });

    const toName = fitToFont(to, serifItalic);
    if (toName) drawCentered(page, "para " + toName, { y: H - 294, font: serifItalic, size: 20, color: MUTED });

    // Código numa caixa (a letra diminui se o código for comprido)
    drawCentered(page, "CÓDIGO", { y: H - 336, font: sansMedium, size: 8, color: MUTED, spacing: 3 });
    const codeText = fitToFont(code, sansMedium);
    let codeSize = 22;
    let codeSpacing = 2.4;
    while (codeSize > 11 && spacedWidth(codeText, sansMedium, codeSize, codeSpacing) > W - 200) {
        codeSize -= 1;
        codeSpacing = codeSize / 10;
    }
    const codeWidth = spacedWidth(codeText, sansMedium, codeSize, codeSpacing);
    const boxWidth = Math.min(W - 160, Math.max(230, codeWidth + 60));
    page.drawRectangle({ x: W / 2 - boxWidth / 2, y: H - 396, width: boxWidth, height: 46, borderColor: GOLD, borderWidth: 0.8 });
    drawCentered(page, codeText, { y: H - 380 + (22 - codeSize) * 0.35, font: sansMedium, size: codeSize, color: INK, spacing: codeSpacing });

    drawCentered(page, "Válido até " + expiresOn + "  ·  uso único", { y: H - 420, font: sans, size: 9.5, color: MUTED, spacing: 0.4 });

    // Mensagem de quem comprou (opcional): até 4 linhas na letra maior, 5 na menor; muitas quebras
    // de linha viram espaço e o que ainda sobrar termina em "…".
    const note = fitToFont(message, serifItalic);
    if (note) {
        page.drawLine({ start: { x: W / 2 - 22, y: H - 446 }, end: { x: W / 2 + 22, y: H - 446 }, thickness: 0.7, color: GOLD });
        const width = W - 180;
        let size = 14.5;
        let lead = 20;
        let lines = wrapLines(note, serifItalic, size, width);
        if (lines.length > 4) { size = 12.5; lead = 17; lines = wrapLines(note, serifItalic, size, width); }
        if (lines.length > 5) lines = wrapLines(note.replace(/\n+/g, " "), serifItalic, size, width);
        if (lines.length > 5) {
            lines = lines.slice(0, 5);
            lines[4] = lines[4].replace(/\s*\S*$/, "") + "…";
        }
        let y = H - 474;
        for (const line of lines) {
            if (line) drawCentered(page, line, { y, font: serifItalic, size, color: INK });
            y -= lead;
        }
        const fromName = fitToFont(from, sansMedium);
        if (fromName) drawCentered(page, "— " + fromName.toUpperCase(), { y: y - 4, font: sansMedium, size: 8.5, color: WINE, spacing: 2 });
    }

    // Montê em bordô e, bem pequeno, como usar.
    drawCentered(page, "Montê", { y: 100, font: serif, size: 21, color: WINE });
    const how = "Use em " + siteLabel + ": na finalização da compra, digite o código no campo \"Cupom ou vale-presente\".";
    let y = 76;
    for (const line of wrapLines(how, sans, 8, W - 170)) {
        drawCentered(page, line, { y, font: sans, size: 8, color: MUTED });
        y -= 11;
    }
    const terms = "Uma única compra no site, nas peças; o frete é à parte. Se a compra for menor que o vale, a diferença não fica de saldo. Não acumula com outro cupom.";
    for (const line of wrapLines(terms, sans, 6.5, W - 170)) {
        drawCentered(page, line, { y, font: sans, size: 6.5, color: MUTED });
        y -= 9;
    }

    return doc.save();
}

// Nome do arquivo: vale-presente-MONTE-BIA350-47.pdf
function giftCardPdfFilename(code) {
    return "vale-presente-MONTE-" + String(code || "").replace(/[^A-Za-z0-9-]/g, "") + ".pdf";
}

module.exports = { giftCardPdf, giftCardPdfFilename };
