/* =====================================================
   VISUAL DO AXIS NO PAINEL — o que o CSS sozinho não faz (veja admin-axis.css)
   1) Animação "bolha": ao soltar um botão, uma onda sai do centro.
   2) Títulos grandes: a última palavra em 600 ("Boa <b>tarde.</b>").
   3) Botões, selos e títulos de tabela em letra normal: o painel escreve
      "SALVAR CUPOM" e "PAGO"; aqui vira "Salvar cupom" e "Pago", como no Axis. Siglas (SMS, PDF, SKU) e nomes (Olist, Pix,
      InfinitePay) ficam certos; palavras com número (MONTÊ-0128) não mudam.
===================================================== */
(function () {
    "use strict";

    // 1) Onda do centro ao soltar o botão (o CSS desliga com "reduzir movimento").
    document.addEventListener("pointerup", event => {
        const el = event.target instanceof Element ? event.target.closest("button,.upload-file-button") : null;
        if (!el || el.disabled || el.classList.contains("link-button")) return;
        el.classList.remove("rippling");
        void el.offsetWidth;
        el.classList.add("rippling");
        el.addEventListener("animationend", () => el.classList.remove("rippling"), { once: true });
    });

    // 2) Última palavra do título em 600.
    function boldLastWord(el) {
        if (!el || el.querySelector(".w-strong")) return;
        const text = el.textContent.trim(), i = text.lastIndexOf(" ");
        const head = i > 0 ? text.slice(0, i + 1) : "", last = i > 0 ? text.slice(i + 1) : text;
        el.textContent = head;
        const strong = document.createElement("span");
        strong.className = "w-strong";
        strong.textContent = last;
        el.append(strong);
    }

    // 3) Texto de botão, selo e título de tabela em MAIÚSCULAS → letra normal.
    const KEEP = { SMS: "SMS", PDF: "PDF", SKU: "SKU", SKUS: "SKUs", CSV: "CSV", CPF: "CPF", CEP: "CEP", OK: "OK", MONTÊ: "MONTÊ", OLIST: "Olist", PIX: "Pix", INFINITEPAY: "InfinitePay", WHATSAPP: "WhatsApp", PDV: "PDV" };
    function sentenceCase(text) {
        let first = true;
        return text.replace(/[^\s()]+/g, word => {
            const bare = word.replace(/[^A-Za-zÀ-ÖØ-Þ]/g, "");
            let out;
            if (/\d/.test(word) || !bare) out = word;
            else if (KEEP[bare]) out = word.replace(bare, KEEP[bare]);
            else out = word.toLocaleLowerCase("pt-BR");
            if (first && bare) {
                first = false;
                if (!KEEP[bare] && !/\d/.test(word)) out = out.replace(/\p{L}/u, c => c.toLocaleUpperCase("pt-BR"));
            }
            return out;
        });
    }
    const SKIP = ".link-button,.coupon-code,.nav-badge,[data-keep-case]";
    function fixButton(el) {
        if (!(el instanceof Element) || el.matches(SKIP)) return;
        el.childNodes.forEach(node => {
            if (node.nodeType !== Node.TEXT_NODE) return;
            const text = node.nodeValue;
            if (!/\p{Lu}.*\p{Lu}/u.test(text) || /\p{Ll}/u.test(text)) return;
            const next = sentenceCase(text);
            if (next !== text) node.nodeValue = next;
        });
    }
    const BUTTONS = "button,.upload-file-button,.secondary-link,a.sms-recharge,th,.badge,.chip";
    function fixAll(root) {
        if (!(root instanceof Element)) return;
        if (root.matches(BUTTONS)) fixButton(root);
        root.querySelectorAll(BUTTONS).forEach(fixButton);
    }

    function start() {
        document.querySelectorAll(".section-head h1,.auth-card h1,#welcomeTitle").forEach(boldLastWord);
        fixAll(document.body);
        new MutationObserver(list => {
            list.forEach(m => {
                if (m.type === "characterData") {
                    const el = m.target.parentElement;
                    if (el && el.matches(BUTTONS)) fixButton(el);
                    return;
                }
                if (m.target instanceof Element && m.target.matches(BUTTONS)) fixButton(m.target);
                m.addedNodes.forEach(node => fixAll(node));
            });
        }).observe(document.body, { childList: true, subtree: true, characterData: true });
    }

    window.AxisLook = { boldLastWord, sentenceCase };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
    else start();
})();
