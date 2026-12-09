// Qual preço da Olist o produto do site segue: o do produto pai ou o de cada cor (variação).
//
// Na Olist, o produto pai e cada cor têm um preço. Quando a loja muda o preço do produto pai,
// as cores continuam com o preço antigo (e o contrário também). Vale o que a loja mudou por
// último: cada conferência guarda o preço do pai e de cada cor, e a seguinte compara.
//   - Mudou o pai e as cores não: o produto passa a seguir o pai ("pai").
//   - Mudou alguma cor e o pai não: o produto passa a seguir as cores ("cor").
//   - Nada mudou, ou os dois mudaram: fica como está (null).

function money(value) {
    if (value === null || value === undefined || value === "") return null;
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? n : null;
}

function samePrices(a, b) {
    const same = (x, y) => (x === null && y === null) || (x !== null && y !== null && Math.abs(x - y) < 0.005);
    return same(money(a?.price), money(b?.price)) && same(money(a?.promo), money(b?.promo));
}

// prev e now: { parents: { [id do pai na Olist]: { price, promo } }, colors: [{ sku, price, promo }] }.
function olistPriceSourceChange(prev, now) {
    const before = prev?.parents;
    if (!before || typeof before !== "object") return null;

    const parentChanged = Object.entries(now?.parents || {}).some(([id, prices]) =>
        money(prices?.price) !== null && money(before[id]?.price) !== null && !samePrices(before[id], prices)
    );

    const oldColors = new Map((Array.isArray(prev.colors) ? prev.colors : []).map(c => [String(c?.sku || "").toUpperCase(), c]));
    const colorChanged = (Array.isArray(now?.colors) ? now.colors : []).some(color => {
        const old = oldColors.get(String(color?.sku || "").toUpperCase());
        return money(color?.price) !== null && money(old?.price) !== null && !samePrices(old, color);
    });

    if (parentChanged && !colorChanged) return "pai";
    if (colorChanged && !parentChanged) return "cor";
    return null;
}

module.exports = { olistPriceSourceChange };
