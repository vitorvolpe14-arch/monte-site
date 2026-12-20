/* =====================================================
   PDF DO RELATÓRIO DO MÊS — montado no próprio painel (sem impressão do navegador).
   No app do painel instalado na tela de início do iPhone, a impressão do navegador
   (window.print) não faz nada; por isso o "Salvar em PDF" do Relatório monta o arquivo aqui,
   com a biblioteca pdf-lib (vendor/pdf-lib-1.17.1.min.js, carregada só quando precisa).
   build(PDFLib, model) → Promise<Uint8Array>. O model vem do admin-report.js (os mesmos números
   da tela, já em texto) e tem:
     { title, brand, generated, notes: [{ text, alert }],
       kpis: [{ label, value, sub, tone: "up"|"down"|null, meter: 0…1|null }],
       sections: [{ title, hint, type, … }] }
   Tipos de seção: "summary" (resumo do mês: verdict "good"|"ok"|"bad"|"empty", verdictText,
   lead, signals: [{ text, tone }], blocks: [{ title, attention, costs: [{ name, valueText, share,
   sub }], items: [texto] }]), "donut" (parts: [{ label, sub, valueText, share, color }], center,
   centerSub, empty, after), "columns" (items: [{ label, value, muted }], allLabels, empty), "rank"
   (items: [{ name, valueText, share, sub }], empty) e "lists" (blocks: [{ title, totalText,
   cols: [{ label, w, align }], rows: [[…]], empty }]).
   A4 em pé, fonte Helvetica (acentos do português ok; o que a fonte não tem vira "?").
   Funciona no navegador (global ReportPdf) e no Node (testes).
===================================================== */
(function (root, factory) {
    const api = factory();
    if (typeof module === "object" && module.exports) module.exports = api;
    else root.ReportPdf = api;
})(typeof self !== "undefined" ? self : this, function () {
    const PW = 595.28, PH = 841.89, M = 36, CW = PW - 2 * M, FOOT = 26;
    const COLORS = {
        ink: "#101010", ink2: "#555555", grid: "#e4e4de", axis: "#c9c9c2", surface: "#f0f0eb",
        good: "#2c6a12", critical: "#c0271c", muted: "#c9c9c2", goodSoft: "#e2f0d9", badSoft: "#f7e0de",
        s1: "#4cb91f", s2: "#257de0", s3: "#f47230", s4: "#6a4ce2", s5: "#ee7fac", gray: "#a3a3a3", hatch: "#cfcfc8"
    };

    // Texto que a Helvetica (WinAnsi) consegue escrever: troca o que dá e põe "?" no resto.
    const WIN_EXTRA = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ";
    const SWAP = { "\u2212": "-", "\u2010": "-", "\u2011": "-", "\u2012": "-", "\u25b2": "+", "\u25bc": "-", "\u2192": "->", "\u2009": " ", "\u202f": " ", "\u2007": " ", "\u200b": "", "\t": " ", "\n": " ", "\r": " " };
    const winOk = ch => { const c = ch.codePointAt(0); return (c >= 32 && c <= 126) || (c >= 160 && c <= 255) || WIN_EXTRA.includes(ch); };
    function cleanText(s) {
        let out = "";
        for (const ch of String(s == null ? "" : s).normalize("NFC")) {
            const swapped = SWAP[ch] !== undefined ? SWAP[ch] : ch;
            if (swapped === "" || winOk(swapped)) { out += swapped; continue; }
            const base = swapped.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
            out += base && [...base].every(winOk) ? base : "?";
        }
        return out;
    }

    const hex = (PDFLib, h) => { const n = parseInt(h.slice(1), 16); return PDFLib.rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255); };
    function niceStep(max, ticks) {
        const raw = max / ticks, mag = Math.pow(10, Math.floor(Math.log10(raw || 1))), n = raw / mag;
        return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
    }
    const axisMoney = v => v >= 10000 ? (v / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " mil" : v.toLocaleString("pt-BR", { maximumFractionDigits: 0 });
    const shortMoney = v => v >= 10000 ? "R$ " + (v / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " mil" : "R$ " + v.toLocaleString("pt-BR", { maximumFractionDigits: 0 });
    // Anel da rosca em coordenadas de SVG (y para baixo), de a0 a a1 (radianos).
    function arcPath(cx, cy, R, r, a0, a1) {
        const large = a1 - a0 > Math.PI ? 1 : 0;
        const pt = (rad, ang) => `${(cx + rad * Math.cos(ang)).toFixed(2)} ${(cy + rad * Math.sin(ang)).toFixed(2)}`;
        return `M${pt(R, a0)} A${R} ${R} 0 ${large} 1 ${pt(R, a1)} L${pt(r, a1)} A${r} ${r} 0 ${large} 0 ${pt(r, a0)} Z`;
    }
    const roundRect = (w, h, r) => `M${r} 0 H${w - r} Q${w} 0 ${w} ${r} V${h - r} Q${w} ${h} ${w - r} ${h} H${r} Q0 ${h} 0 ${h - r} V${r} Q0 0 ${r} 0 Z`;

    async function build(PDFLib, model) {
        const m = model || {};
        const doc = await PDFLib.PDFDocument.create();
        const title = cleanText(m.title || "Relatório");
        doc.setTitle(title);
        doc.setAuthor(cleanText(m.brand || "MONTÊ"));
        doc.setCreator("Painel MONTÊ");
        doc.setLanguage("pt-BR");
        const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
        const bold = await doc.embedFont(PDFLib.StandardFonts.HelveticaBold);
        const C = {};
        Object.keys(COLORS).forEach(k => { C[k] = hex(PDFLib, COLORS[k]); });
        const color = k => C[k] || C.gray;

        let page = null, y = 0;
        const pages = [];
        const newPage = () => { page = doc.addPage([PW, PH]); pages.push(page); y = M; };
        const room = () => PH - M - FOOT - y;
        const ensure = h => { if (h > room()) newPage(); };

        // Escrita com y medido de cima (linha de base).
        const width = (s, f, size) => f.widthOfTextAtSize(cleanText(s), size);
        const text = (s, x, base, { size = 9.5, f = font, c = "ink", align = "left", maxW = 0 } = {}) => {
            let t = cleanText(s);
            if (maxW > 0 && f.widthOfTextAtSize(t, size) > maxW) {
                while (t.length > 1 && f.widthOfTextAtSize(t + "…", size) > maxW) t = t.slice(0, -1);
                t = t.trimEnd() + "…";
            }
            const w = f.widthOfTextAtSize(t, size);
            const xx = align === "right" ? x - w : align === "center" ? x - w / 2 : x;
            if (t) page.drawText(t, { x: xx, y: PH - base, size, font: f, color: color(c) });
            return w;
        };
        const wrap = (s, f, size, maxW) => {
            const words = cleanText(s).split(" ").filter(Boolean), lines = [];
            let cur = "";
            words.forEach(w => {
                const next = cur ? cur + " " + w : w;
                if (!cur || f.widthOfTextAtSize(next, size) <= maxW) cur = next;
                else { lines.push(cur); cur = w; }
            });
            if (cur) lines.push(cur);
            return lines.length ? lines : [""];
        };
        const rect = (x, top, w, h, c) => page.drawRectangle({ x, y: PH - top - h, width: w, height: h, color: color(c) });
        const rounded = (x, top, w, h, r, c) => page.drawSvgPath(roundRect(w, h, Math.min(r, w / 2, h / 2)), { x, y: PH - top, color: color(c) });
        const line = (x1, y1, x2, y2, c = "grid", t = 0.6) => page.drawLine({ start: { x: x1, y: PH - y1 }, end: { x: x2, y: PH - y2 }, thickness: t, color: color(c) });

        newPage();

        // Cabeçalho
        text(m.brand || "MONTÊ", M, y + 10, { size: 10, f: bold, c: "ink2" });
        text(title, M, y + 36, { size: 20, f: bold });
        if (m.generated) text(m.generated, M, y + 52, { size: 9, c: "ink2" });
        y += 66;

        // Avisos (peças sem custo, mês em andamento, InfinitePay)
        (m.notes || []).forEach(n => {
            const lines = wrap(n.text, font, 9.5, CW - 24);
            const h = lines.length * 13 + 12;
            ensure(h + 6);
            rounded(M, y, CW, h, 8, "surface");
            lines.forEach((l, i) => text(l, M + 12, y + 18 + i * 13, { c: n.alert ? "critical" : "ink" }));
            y += h + 6;
        });

        // Números do mês: 3 por linha
        const kpis = m.kpis || [];
        if (kpis.length) {
            y += 8;
            const cols = 3, gap = 8, tw = (CW - gap * (cols - 1)) / cols;
            for (let i = 0; i < kpis.length; i += cols) {
                const row = kpis.slice(i, i + cols).map(k => ({ ...k, subLines: k.sub ? wrap(k.sub, font, 8.5, tw - 24).slice(0, 2) : [] }));
                const th = 50 + Math.max(...row.map(k => k.subLines.length)) * 11 + (row.some(k => k.meter != null) ? 10 : 0);
                ensure(th + gap);
                row.forEach((k, j) => {
                    const x = M + j * (tw + gap);
                    rounded(x, y, tw, th, 8, "surface");
                    text(k.label, x + 12, y + 18, { size: 9, c: "ink2", maxW: tw - 24 });
                    text(k.value, x + 12, y + 40, { size: 16, f: bold, maxW: tw - 24 });
                    k.subLines.forEach((l, li) => text(l, x + 12, y + 55 + li * 11, { size: 8.5, c: k.tone === "up" ? "good" : k.tone === "down" ? "critical" : "ink2" }));
                    if (k.meter != null) {
                        const my = y + 55 + k.subLines.length * 11 - 4;
                        rounded(x + 12, my, tw - 24, 4, 2, "grid");
                        const fw = Math.max(0, Math.min(1, k.meter)) * (tw - 24);
                        if (fw > 0) rounded(x + 12, my, fw, 4, 2, "s1");
                    }
                });
                y += th + gap;
            }
        }

        // Seções
        const sectionHead = (s, minContent) => {
            const hintLines = s.hint ? wrap(s.hint, font, 9, CW) : [];
            ensure(34 + hintLines.length * 12 + minContent);
            y += 10;
            line(M, y, M + CW, y, "grid", 0.8);
            y += 20;
            text(s.title, M, y, { size: 12.5, f: bold });
            hintLines.forEach(l => { y += 12; text(l, M, y, { size: 9, c: "ink2" }); });
            y += 12;
        };
        const emptyLine = msg => { ensure(18); text(msg, M, y + 10, { c: "ink2" }); y += 18; };

        const drawDonut = s => {
            const shown = (s.parts || []).filter(p => p.share > 0);
            if (!shown.length) { sectionHead(s, 18); emptyLine(s.empty || "Nada no mês."); return; }
            const D = 112, R = D / 2, r = R * 0.68, lx = M + D + 26, lw = CW - D - 26;
            const rows = (s.parts || []).map(p => ({ ...p, h: p.sub ? 26 : 16 }));
            const legendH = rows.reduce((t, p) => t + p.h, 0);
            const h = Math.max(D, legendH) + (s.after ? 18 : 0);
            sectionHead(s, Math.min(h, 300));
            const top = y;
            let a = -Math.PI / 2;
            shown.forEach(p => {
                const c = color(p.color);
                if (p.share >= 0.9999) {
                    page.drawSvgPath(`M0 ${R} a${R} ${R} 0 1 0 ${2 * R} 0 a${R} ${R} 0 1 0 ${-2 * R} 0 Z M${R - r} ${R} a${r} ${r} 0 1 1 ${2 * r} 0 a${r} ${r} 0 1 1 ${-2 * r} 0 Z`, { x: M, y: PH - top, color: c });
                    return;
                }
                const b = a + p.share * Math.PI * 2;
                // Fio branco entre as partes, como na tela.
                const opts = { x: M, y: PH - top, color: c };
                if (shown.length > 1) { opts.borderColor = PDFLib.rgb(1, 1, 1); opts.borderWidth = 0.8; }
                page.drawSvgPath(arcPath(R, R, R, r, a, b), opts);
                a = b;
            });
            text(s.center || "", M + R, top + R + 2, { size: 11, f: bold, align: "center", maxW: r * 2 - 8 });
            text(s.centerSub || "", M + R, top + R + 14, { size: 7.5, c: "ink2", align: "center", maxW: r * 2 - 8 });
            let ly = top + 4;
            const valueX = lx + lw - 46, pctX = lx + lw;
            rows.forEach(p => {
                rounded(lx, ly + 2, 8, 8, 2, p.color);
                text(p.label, lx + 14, ly + 9.5, { size: 9.5, f: bold, maxW: valueX - lx - 14 - 92 });
                if (p.sub) text(p.sub, lx + 14, ly + 21, { size: 8, c: "ink2", maxW: valueX - lx - 14 - 8 });
                text(p.valueText || "", valueX, ly + 9.5, { size: 9.5, f: bold, align: "right" });
                text(p.pct || "", pctX, ly + 9.5, { size: 9, c: "ink2", align: "right" });
                ly += p.h;
            });
            y = top + Math.max(D, legendH) + 6;
            if (s.after) { text(s.after, M, y + 10, { c: "critical", maxW: CW }); y += 18; }
        };

        const drawColumns = s => {
            const items = s.items || [];
            if (!items.length || !items.some(i => i.value > 0)) { sectionHead(s, 18); emptyLine(s.empty || "Sem vendas no mês."); return; }
            const H = 150, padL = 44, labelsH = 14;
            sectionHead(s, H + labelsH);
            const top = y + 12, plotH = H - 12, base = top + plotH, plotW = CW - padL;
            const max = Math.max(0, ...items.map(i => i.value)), step = Math.max(1, Math.ceil(niceStep(max || 10, 4))), topV = Math.max(step, Math.ceil((max || 1) / step) * step);
            const yy = v => base - (v / topV) * plotH;
            for (let v = 0; v <= topV + 0.001; v += step) {
                line(M + padL, yy(v), M + CW, yy(v), v === 0 ? "axis" : "grid", v === 0 ? 0.8 : 0.5);
                text(axisMoney(v), M + padL - 6, yy(v) + 3, { size: 7.5, c: "ink2", align: "right" });
            }
            const slot = plotW / items.length, bw = Math.max(2, Math.min(28, slot * 0.62));
            const every = s.allLabels ? 1 : Math.max(1, Math.ceil(items.length / 16));
            const showValues = items.length <= 12;
            items.forEach((it, i) => {
                const cx = M + padL + slot * i + slot / 2;
                if (it.value > 0) {
                    const h = Math.max(1, base - yy(it.value));
                    rect(cx - bw / 2, base - h, bw, h, it.muted ? "muted" : "s1");
                    if (showValues) text(shortMoney(it.value), cx, base - h - 4, { size: 7, c: "ink2", align: "center" });
                }
                if ((items.length - 1 - i) % every === 0) text(it.label, cx, base + 11, { size: 7.5, c: "ink2", align: "center" });
            });
            y = base + labelsH + 4;
        };

        const rankRow = it => {
            ensure(32);
            const vw = width(it.valueText || "", bold, 9.5);
            text(it.name, M, y + 10, { size: 9.5, maxW: CW - vw - 16 });
            text(it.valueText || "", M + CW, y + 10, { size: 9.5, f: bold, align: "right" });
            rounded(M, y + 14, CW, 5, 2.5, "grid");
            const fw = Math.max(0, Math.min(1, it.share || 0)) * CW;
            if (fw > 0) rounded(M, y + 14, Math.max(fw, 5), 5, 2.5, "s1");
            if (it.sub) text(it.sub, M, y + 29, { size: 8, c: "ink2", maxW: CW });
            y += it.sub ? 36 : 26;
        };
        const drawRank = s => {
            const items = s.items || [];
            if (!items.length) { sectionHead(s, 18); emptyLine(s.empty || "Nada no mês."); return; }
            sectionHead(s, 32);
            items.forEach(rankRow);
        };

        // Resumo do mês: etiqueta do veredito, frase de resumo, sinais e os blocos do panorama.
        const toneColor = t => (t === "good" ? "good" : t === "bad" ? "critical" : "gray");
        const drawSummary = s => {
            const leadLines = s.lead ? wrap(s.lead, font, 10.5, CW) : [];
            sectionHead(s, 34 + Math.min(4, leadLines.length) * 15);
            if (s.verdictText) {
                const tone = s.verdict === "good" ? "good" : s.verdict === "bad" ? "bad" : "neutral";
                const w = width(s.verdictText, bold, 11) + 34;
                rounded(M, y, w, 22, 11, tone === "good" ? "goodSoft" : tone === "bad" ? "badSoft" : "surface");
                page.drawCircle({ x: M + 13, y: PH - (y + 11), size: 3.5, color: color(toneColor(tone)) });
                text(s.verdictText, M + 22, y + 15, { size: 11, f: bold, c: tone === "good" ? "good" : tone === "bad" ? "critical" : "ink" });
                y += 32;
            }
            leadLines.forEach(l => { ensure(15); text(l, M, y + 11, { size: 10.5 }); y += 15; });
            const signals = s.signals || [];
            if (signals.length) {
                y += 6;
                ensure(22);
                let x = M;
                signals.forEach(g => {
                    const w = Math.min(CW, width(g.text, font, 9) + 28);
                    if (x > M && x + w > M + CW) { x = M; y += 24; ensure(22); }
                    rounded(x, y, w, 19, 9.5, "surface");
                    page.drawCircle({ x: x + 10, y: PH - (y + 9.5), size: 3, color: color(toneColor(g.tone)) });
                    text(g.text, x + 18, y + 13, { size: 9, maxW: w - 24 });
                    x += w + 6;
                });
                y += 24;
            }
            (s.blocks || []).forEach(b => {
                ensure(46);
                y += 12;
                text(b.title, M, y + 11, { size: 10.5, f: bold, c: b.attention ? "critical" : "ink" });
                y += 20;
                (b.costs || []).forEach(rankRow);
                (b.items || []).forEach(t => {
                    const lines = wrap(t, font, 9.5, CW - 12);
                    ensure(lines.length * 13 + 4);
                    page.drawCircle({ x: M + 3, y: PH - (y + 6.5), size: 1.6, color: color("ink2") });
                    lines.forEach((l, i) => text(l, M + 12, y + 10 + i * 13, { size: 9.5 }));
                    y += lines.length * 13 + 4;
                });
            });
        };

        const drawLists = s => {
            sectionHead(s, 40);
            (s.blocks || []).forEach((b, bi) => {
                ensure(40);
                if (bi) y += 8;
                text(b.title, M, y + 11, { size: 10.5, f: bold });
                text(b.totalText || "", M + CW, y + 11, { size: 10.5, f: bold, align: "right" });
                y += 18;
                const rows = b.rows || [];
                if (!rows.length) { text(b.empty || "Nada no mês.", M, y + 10, { c: "ink2" }); y += 18; return; }
                const cols = b.cols || [];
                const fixed = cols.reduce((t, c) => t + (c.w || 0), 0), flex = cols.filter(c => !c.w).length;
                const widths = cols.map(c => c.w || (CW - fixed) / Math.max(1, flex));
                const head = () => {
                    let x = M;
                    cols.forEach((c, i) => { text(String(c.label).toUpperCase(), c.align === "right" ? x + widths[i] - 4 : x + 4, y + 10, { size: 7.5, f: bold, c: "ink2", align: c.align === "right" ? "right" : "left", maxW: widths[i] - 8 }); x += widths[i]; });
                    y += 15;
                    line(M, y, M + CW, y, "axis", 0.6);
                };
                head();
                rows.forEach(row => {
                    if (17 > room()) { newPage(); head(); }
                    let x = M;
                    cols.forEach((c, i) => { text(row[i] == null ? "" : row[i], c.align === "right" ? x + widths[i] - 4 : x + 4, y + 12, { size: 9, align: c.align === "right" ? "right" : "left", maxW: widths[i] - 8 }); x += widths[i]; });
                    y += 17;
                    line(M, y, M + CW, y, "grid", 0.5);
                });
                y += 4;
            });
        };

        const draw = { summary: drawSummary, donut: drawDonut, columns: drawColumns, rank: drawRank, lists: drawLists };
        (m.sections || []).forEach(s => { if (draw[s.type]) draw[s.type](s); });

        // Rodapé de todas as páginas
        pages.forEach((p, i) => {
            page = p;
            line(M, PH - M + 4, M + CW, PH - M + 4, "grid", 0.5);
            text(`${m.brand || "MONTÊ"} · ${title}`, M, PH - M + 16, { size: 7.5, c: "ink2", maxW: CW - 80 });
            text(`Página ${i + 1} de ${pages.length}`, M + CW, PH - M + 16, { size: 7.5, c: "ink2", align: "right" });
        });
        return doc.save();
    }

    return { build, cleanText, niceStep };
});
