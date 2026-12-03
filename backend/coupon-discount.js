// Desconto do cupom nas peças, em centavos (checkout em backend/server.js; a sacola em
// script.js faz a mesma conta).
//
// Cupom com exclude_sale (marcado no painel) não vale nas peças da SALE: o desconto é
// calculado e dividido só entre as outras peças. Sacola só com peças da SALE não aceita o
// cupom (couponAppliesTo devolve false). Cada peça continua custando pelo menos R$ 1,00.

const COUPON_MIN_UNIT_CENTS = 100;

// Linha da sacola que recebe o desconto do cupom.
function couponEligible(coupon, line) {
    return !(coupon?.exclude_sale && line?.sale);
}

function couponAppliesTo(coupon, lines) {
    return (Array.isArray(lines) ? lines : []).some(line => Number(line.quantity) > 0 && couponEligible(coupon, line));
}

// lines: [{ quantity, unitCents, sale }] (preço já com o Pix, se for o caso).
function couponDiscountCents(coupon, lines) {
    const value = Number(coupon?.discount_value);
    if (!Number.isFinite(value) || value <= 0) return 0;
    const eligible = (Array.isArray(lines) ? lines : []).filter(line => couponEligible(coupon, line));
    const baseCents = eligible.reduce((sum, line) => sum + line.unitCents * line.quantity, 0);
    const units = eligible.reduce((sum, line) => sum + line.quantity, 0);
    if (baseCents <= 0) return 0;
    const raw = coupon.discount_type === "percent"
        ? Math.round(baseCents * Math.min(value, 100) / 100)
        : Math.round(value * 100);
    return Math.max(0, Math.min(raw, baseCents - units * COUPON_MIN_UNIT_CENTS));
}

// Reparte "cents" entre as linhas permitidas (mask), proporcional ao valor de cada uma, sem
// passar da folga de cada linha (room). Devolve centavos inteiros por linha.
function share(lines, cents, mask, room) {
    const totals = lines.map((line, i) => mask[i] ? line.unitCents * line.quantity : 0);
    const sum = totals.reduce((a, b) => a + b, 0);
    const shares = lines.map((line, i) => sum > 0 && mask[i] ? Math.min(room[i], Math.floor(cents * totals[i] / sum)) : 0);
    let left = cents - shares.reduce((a, b) => a + b, 0);
    for (let i = 0; left > 0 && i < lines.length; i++) {
        if (!mask[i]) continue;
        const extra = Math.min(left, room[i] - shares[i]);
        shares[i] += extra;
        left -= extra;
    }
    return shares;
}

// Divide o desconto do cupom (só nas linhas que o cupom aceita) e os centavos extras do Pix
// (em todas) entre as linhas, em centavos inteiros. A InfinitePay cobra quantidade × preço
// unitário: quando o desconto de uma linha não divide igual entre as unidades, ela vira duas
// (parte com 1 centavo a menos) e a soma fecha exatamente o total do pedido.
// Devolve, para cada linha, [{ quantity, unit_cents }].
function splitCouponDiscount(lines, couponCents, coupon = null, extraCents = 0) {
    const room = lines.map(line => Math.max(0, line.quantity * (line.unitCents - COUPON_MIN_UNIT_CENTS)));
    const couponShares = share(lines, couponCents, lines.map(line => couponEligible(coupon, line)), room);
    const afterCoupon = room.map((r, i) => r - couponShares[i]);
    const extraShares = extraCents > 0 ? share(lines, extraCents, lines.map(() => true), afterCoupon) : lines.map(() => 0);
    return lines.map((line, i) => {
        const total = couponShares[i] + extraShares[i];
        const each = Math.floor(total / line.quantity);
        const rest = total % line.quantity;
        return [
            { quantity: rest, unit_cents: line.unitCents - each - 1 },
            { quantity: line.quantity - rest, unit_cents: line.unitCents - each }
        ].filter(part => part.quantity > 0);
    });
}

module.exports = { COUPON_MIN_UNIT_CENTS, couponEligible, couponAppliesTo, couponDiscountCents, splitCouponDiscount };
