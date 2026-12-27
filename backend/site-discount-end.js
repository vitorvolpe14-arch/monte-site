// O que anuncia o desconto do site e precisa sair quando ele acaba.

// Banners do carrossel que falam do desconto: só aparecem enquanto ele está valendo.
const SITE_DISCOUNT_BANNERS = new Set(["/assets/banners/natal-pix-cartao.webp"]);

const percentText = value => String(Number(Number(value).toFixed(2))).replace(".", ",") + "%";

// Avisos da barra do topo depois da data de fim do desconto: o que anuncia no Pix o total antigo
// ("10% OFF NO PIX E 5% OFF NO CRÉDITO") vira só o desconto do Pix que continua ("5% OFF NO PIX").
// Aviso salvo no painel depois do fim fica como foi escrito.
function topBarAfterSiteDiscount(topBar, benefits, now = Date.now()) {
    const site = benefits?.site_discount;
    const end = Date.parse(site?.ends_at);
    if (!(end <= now) || Date.parse(topBar?.updated_at) >= end) return topBar;
    const pix = benefits.pix_discount?.enabled ? Number(benefits.pix_discount.percent) : 0;
    const total = percentText(pix + Number(site.percent)).slice(0, -1);
    const old = new RegExp("(^|[^\\d,.])" + total + "\\s*%");
    const messages = [...new Set((topBar?.messages || [])
        .map(text => old.test(text) && /\bPIX\b/i.test(text) ? (pix > 0 ? percentText(pix) + " OFF NO PIX" : "") : text)
        .filter(Boolean))];
    return { ...topBar, messages, text: messages[0] || null };
}

module.exports = { SITE_DISCOUNT_BANNERS, topBarAfterSiteDiscount };
