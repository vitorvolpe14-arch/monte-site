// PDF do vale-presente: o cartão (preto com dourado) com valor, para quem, código, validade e a
// mensagem de quem comprou. Vai anexo no e-mail de quem comprou, para ela mandar para quem vai
// ganhar (WhatsApp ou e-mail), e também sai pelo link REVELAR CÓDIGO (/api/vale-presente/pdf).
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
        lib.colors = { INK: hex("#0b0b0b"), GOLD: hex("#c9a45c"), GOLD_SOFT: hex("#6b5a37"), IVORY: hex("#f5efe6"), MUTED: hex("#a79f95") };
    }
    return lib;
}

// Logo MONTÊ (o mesmo desenho de vale-presente.html), viewBox "8 -90.3 402.4 91.8", base em y = 0.
const LOGO_PATH = "M22.5 0L8.0 0L8.0-72.6L12.6-72.6L40.8-41.2L69.0-72.6L73.5-72.6L73.5 0L59.0 0L59.1-39.9L40.8-20.7L22.5-39.9L22.5 0Z M107.9-22.3Q105.5-29.0 105.5-35.9Q105.5-42.8 107.9-49.4Q110.3-56.0 114.8-61.2Q119.2-66.4 126.4-69.5Q133.6-72.7 142.5-72.7Q151.4-72.7 158.6-69.5Q165.8-66.4 170.2-61.2Q174.7-56.0 177.1-49.4Q179.5-42.8 179.5-35.9Q179.5-29.0 177.1-22.3Q174.7-15.7 170.2-10.5Q165.8-5.4 158.6-2.2Q151.4 1.0 142.5 1.0Q133.6 1.0 126.4-2.2Q119.2-5.4 114.8-10.5Q110.3-15.7 107.9-22.3ZM122.4-44.0Q121.0-40.0 121.0-35.9Q121.0-31.8 122.4-27.8Q123.8-23.8 126.4-20.7Q129.0-17.6 133.1-15.7Q137.3-13.8 142.5-13.8Q147.7-13.8 151.8-15.7Q156.0-17.6 158.6-20.7Q161.2-23.8 162.6-27.8Q164.0-31.8 164.0-35.9Q164.0-40.0 162.6-44.0Q161.2-48.0 158.6-51.1Q156.0-54.2 151.8-56.1Q147.7-58.0 142.5-58.0Q137.3-58.0 133.1-56.1Q129.0-54.2 126.4-51.1Q123.8-48.0 122.4-44.0Z M225.6 0L211.3 0L211.3-73.0L215.1-73.0L251.2-31.0L251.2-71.4L265.6-71.4L265.6 1.5L261.8 1.5L225.6-38.9L225.6 0Z M312.0-57.2L294.2-57.2L294.2-71.4L344.1-71.4L344.1-57.2L326.3-57.2L326.3 0L312.0 0L312.0-57.2Z M388.1-76.9L373.2-76.9L387.1-90.3L396.2-90.3L410.3-76.9L395.3-76.9L391.6-81.4L388.1-76.9ZM410.4 0L373.4 0L373.4-71.5L409.2-71.5L409.2-57.2L387.7-57.2L387.7-42.9L406.5-42.9L406.5-28.6L387.7-28.6L387.7-14.3L410.4-14.3L410.4 0Z";
const LOGO_X0 = 8;
const LOGO_WIDTH = 402.4;
const LOGO_TOP = 90.3;

const W = 480;
const H = 720;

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

// { amount: "R$ 350", to, from, message, code, expiresOn: "09/01/2027", date, siteLabel }.
// Devolve os bytes do PDF (Uint8Array). O mesmo vale gera sempre o mesmo arquivo (data fixa,
// nomes das fontes sem sorteio): um reenvio do e-mail não muda o anexo.
async function giftCardPdf({ amount, to, from, message, code, expiresOn, date = new Date(0), siteLabel = "oficialmontee.com.br" }) {
    const { PDFDocument, fontkit, FONTS, colors } = pdfLib();
    const { INK, GOLD, GOLD_SOFT, IVORY, MUTED } = colors;
    const doc = await PDFDocument.create({ updateMetadata: false });
    doc.registerFontkit(fontkit);
    const bytes = base64 => Uint8Array.from(Buffer.from(base64, "base64"));
    const serif = await doc.embedFont(bytes(FONTS.playfairItalic), { subset: true, customName: "MONTEA+PlayfairDisplay-Italic" });
    const sans = await doc.embedFont(bytes(FONTS.dmSans), { subset: true, customName: "MONTEB+DMSans-Regular" });
    const sansMedium = await doc.embedFont(bytes(FONTS.dmSansMedium), { subset: true, customName: "MONTEC+DMSans-Medium" });

    doc.setTitle("Vale-presente MONTÊ" + (to ? " para " + to : ""));
    doc.setAuthor("MONTÊ");
    doc.setCreator("MONTÊ — oficialmontee.com.br");
    doc.setProducer("MONTÊ");
    doc.setCreationDate(new Date(date));
    doc.setModificationDate(new Date(date));

    const page = doc.addPage([W, H]);
    page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: INK });

    // Moldura dourada fina com os cantos marcados (como a carta do site).
    const inset = 20;
    page.drawRectangle({ x: inset, y: inset, width: W - inset * 2, height: H - inset * 2, borderColor: GOLD_SOFT, borderWidth: 0.8 });
    const corner = 24;
    const o = inset - 5;
    page.drawLine({ start: { x: o, y: H - o }, end: { x: o + corner, y: H - o }, thickness: 0.9, color: GOLD });
    page.drawLine({ start: { x: o, y: H - o }, end: { x: o, y: H - o - corner }, thickness: 0.9, color: GOLD });
    page.drawLine({ start: { x: W - o, y: o }, end: { x: W - o - corner, y: o }, thickness: 0.9, color: GOLD });
    page.drawLine({ start: { x: W - o, y: o }, end: { x: W - o, y: o + corner }, thickness: 0.9, color: GOLD });

    // Logo
    const logoWidth = 150;
    const scale = logoWidth / LOGO_WIDTH;
    const logoTop = H - 72;
    // drawSvgPath põe o y = 0 do desenho (a base das letras) no y informado, com o y do SVG para baixo.
    page.drawSvgPath(LOGO_PATH, { x: W / 2 - (LOGO_X0 + LOGO_WIDTH / 2) * scale, y: logoTop - LOGO_TOP * scale, scale, color: GOLD });
    page.drawLine({ start: { x: W / 2 - 20, y: H - 130 }, end: { x: W / 2 + 20, y: H - 130 }, thickness: 0.8, color: GOLD });

    drawCentered(page, "VALE-PRESENTE", { y: H - 156, font: sansMedium, size: 8.5, color: GOLD, spacing: 3.4 });

    const toName = fitToFont(to, serif);
    if (toName) drawCentered(page, "para " + toName, { y: H - 202, font: serif, size: 21, color: MUTED });
    drawCentered(page, fitToFont(amount, serif), { y: H - 268, font: serif, size: 66, color: GOLD });

    // Código numa caixa
    drawCentered(page, "CÓDIGO", { y: H - 312, font: sansMedium, size: 8, color: MUTED, spacing: 3 });
    const codeText = fitToFont(code, sansMedium);
    // Código comprido (nome longo): a letra diminui até caber na caixa.
    let codeSize = 24;
    let codeSpacing = 2.4;
    while (codeSize > 11 && spacedWidth(codeText, sansMedium, codeSize, codeSpacing) > W - 140) {
        codeSize -= 1;
        codeSpacing = codeSize / 10;
    }
    const codeWidth = spacedWidth(codeText, sansMedium, codeSize, codeSpacing);
    const boxWidth = Math.min(W - 100, Math.max(220, codeWidth + 56));
    page.drawRectangle({ x: W / 2 - boxWidth / 2, y: H - 372, width: boxWidth, height: 48, borderColor: GOLD, borderWidth: 0.8 });
    drawCentered(page, codeText, { y: H - 356 + (24 - codeSize) * 0.35, font: sansMedium, size: codeSize, color: IVORY, spacing: codeSpacing });

    drawCentered(page, "Válido até " + expiresOn + "  ·  uso único", { y: H - 396, font: sans, size: 9.5, color: MUTED, spacing: 0.4 });

    // Mensagem de quem comprou (opcional)
    const note = fitToFont(message, serif);
    if (note) {
        page.drawLine({ start: { x: W / 2 - 20, y: H - 424 }, end: { x: W / 2 + 20, y: H - 424 }, thickness: 0.8, color: GOLD_SOFT });
        // Até 6 linhas na letra maior; até 7 na menor (sem passar do COMO USAR). Muitas quebras de
        // linha viram espaço; o que ainda sobrar termina em "…".
        let size = 14.5;
        let lead = 21;
        let lines = wrapLines(note, serif, size, W - 120);
        if (lines.length > 6) { size = 12.5; lead = 17.5; lines = wrapLines(note, serif, size, W - 110); }
        if (lines.length > 7) lines = wrapLines(note.replace(/\n+/g, " "), serif, size, W - 110);
        if (lines.length > 7) {
            lines = lines.slice(0, 7);
            lines[6] = lines[6].replace(/\s*\S*$/, "") + "…";
        }
        let y = H - 452;
        for (const line of lines) {
            if (line) drawCentered(page, line, { y, font: serif, size, color: IVORY });
            y -= lead;
        }
        const fromName = fitToFont(from, sansMedium);
        if (fromName) drawCentered(page, "— " + fromName.toUpperCase(), { y: y - 6, font: sansMedium, size: 8.5, color: GOLD, spacing: 2 });
    }

    // Como usar e condições
    drawCentered(page, "COMO USAR", { y: 118, font: sansMedium, size: 7.5, color: GOLD, spacing: 2.6 });
    const how = "Escolha suas peças em " + siteLabel + " e, na finalização, digite o código no campo \"Cupom ou vale-presente\".";
    let y = 102;
    for (const line of wrapLines(how, sans, 9, W - 120)) {
        drawCentered(page, line, { y, font: sans, size: 9, color: MUTED });
        y -= 13;
    }
    const terms = "Uma única compra no site, nas peças; o frete é à parte. Se a compra for menor que o vale, a diferença não fica de saldo. Não acumula com outro cupom e não é trocado por dinheiro.";
    y -= 6;
    for (const line of wrapLines(terms, sans, 7, W - 120)) {
        drawCentered(page, line, { y, font: sans, size: 7, color: GOLD_SOFT });
        y -= 10;
    }

    return doc.save();
}

// Nome do arquivo: vale-presente-MONTE-BIA350-47.pdf
function giftCardPdfFilename(code) {
    return "vale-presente-MONTE-" + String(code || "").replace(/[^A-Za-z0-9-]/g, "") + ".pdf";
}

module.exports = { giftCardPdf, giftCardPdfFilename };
