// Produtos novos da Olist → site (ocultos até a loja conferir e ativar no painel).
//
// A rodada automática lê a lista de produtos da Olist em páginas. Um produto ativo da Olist
// cujo SKU (e o de nenhuma das cores) ainda não está no site entra numa fila; cada execução
// importa um da fila: nome, preço/promoção, cores (grade "Cor"), estoque, medidas e fotos.
// O produto é criado DESATIVADO, para a loja conferir fotos e categoria e ativar no painel;
// depois de ativo, preço, cores e estoque seguem a Olist pela conferência de sempre.
//
// Na primeira leitura, os produtos que já estavam na Olist e não estão no site ficam
// "conhecidos" e não são importados (a antiga sincronização de catálogo trouxe produtos que
// a loja apagou), menos os cadastrados nos últimos RECENT_DAYS dias. Um produto importado e
// depois apagado no painel também não volta.

const RECENT_DAYS = 14;

function text(value) {
    return value === undefined || value === null ? "" : String(value).trim();
}

function skuKey(value) {
    return text(value).toUpperCase();
}

// Data da Olist ("2026-12-01 10:20:30", "01/12/2026" ou ISO) em milissegundos; null se não der.
function parseOlistDate(value) {
    const raw = text(value);
    if (!raw) return null;
    const br = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2})(?::(\d{2}))?)?/);
    if (br) {
        const [, d, m, y, hh = "00", mm = "00", ss = "00"] = br;
        const ms = Date.parse(`${y}-${m}-${d}T${hh}:${mm}:${ss}-03:00`);
        return Number.isFinite(ms) ? ms : null;
    }
    const iso = raw.replace(" ", "T");
    const ms = Date.parse(/[zZ]|[+-]\d{2}:?\d{2}$/.test(iso) || !/T\d/.test(iso) ? iso : iso + "-03:00");
    return Number.isFinite(ms) ? ms : null;
}

const isActive = item => text(item?.situacao).toUpperCase() === "A";
// Simples ("S") ou com variações ("V"). Kits, fabricados e matérias-primas ficam de fora.
const isSellable = item => {
    const tipo = text(item?.tipo).toUpperCase();
    return !tipo || tipo === "S" || tipo === "V";
};

function normalizeState(value) {
    const v = value && typeof value === "object" ? value : {};
    return {
        baseline_done: Boolean(v.baseline_done),
        known: Array.isArray(v.known) ? v.known.map(String) : [],
        queue: Array.isArray(v.queue) ? v.queue.map(String) : [],
        offset: Number(v.offset) || 0,
        scan_started_at: v.scan_started_at || null,
        last_scan_at: v.last_scan_at || null,
        imported: Array.isArray(v.imported) ? v.imported : [],
        skipped: Array.isArray(v.skipped) ? v.skipped : [],
        attempts: v.attempts && typeof v.attempts === "object" ? { ...v.attempts } : {},
        lease_until: Number(v.lease_until) || 0
    };
}

// Uma página da lista da Olist: o que entra na fila e o que passa a ser conhecido.
function classifyListPage(items, { state, siteSkus, now = Date.now() }) {
    const known = new Set(state.known);
    const queued = new Set(state.queue);
    const toQueue = [];
    const toKnow = [];
    for (const item of Array.isArray(items) ? items : []) {
        const id = text(item?.id);
        if (!id || known.has(id) || queued.has(id)) continue;
        if (!isActive(item)) continue; // inativo agora: pode ser ativado depois
        const sku = skuKey(item.sku || item.codigo);
        if (!isSellable(item) || (sku && siteSkus.has(sku))) { toKnow.push(id); continue; }
        if (!state.baseline_done) {
            const created = parseOlistDate(item.dataCriacao || item.data_criacao);
            if (!(created && now - created <= RECENT_DAYS * 24 * 60 * 60 * 1000)) { toKnow.push(id); continue; }
        }
        toQueue.push(id);
    }
    return { toQueue, toKnow };
}

// Nome da cor de uma variação da Olist: grade "Cor"; senão o fim da descrição ("Bag X - Café").
function variationColor(variation, parentName) {
    const grade = Array.isArray(variation?.grade) ? variation.grade : [];
    const cor = grade.find(g => /^cor/i.test(text(g?.chave))) || (grade.length === 1 ? grade[0] : null);
    let value = text(cor?.valor);
    if (!value) {
        const desc = text(variation?.descricao);
        const base = text(parentName);
        if (desc && base && desc.toLowerCase().startsWith(base.toLowerCase())) {
            value = desc.slice(base.length).replace(/^[\s\-–:/]+/, "").trim();
        }
    }
    return value ? value.charAt(0).toUpperCase() + value.slice(1) : "";
}

function money(value) {
    if (value === null || value === undefined || value === "") return null;
    const n = typeof value === "number" ? value : Number(String(value).trim().replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", "."));
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

function pricesOf(item) {
    const price = money(item?.precos?.preco ?? item?.preco);
    const promo = money(item?.precos?.precoPromocional ?? item?.precoPromocional);
    return { price, promo: price && promo && promo < price - 0.004 ? promo : null };
}

function categoryFor(detail) {
    const raw = [detail?.categoria?.caminhoCompleto, detail?.categoria?.nome, detail?.descricao]
        .map(text).join(" ").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    if (/\bcinto/.test(raw)) return "cintos";
    if (/acessori|charm|corrente|chaveiro|alca\b/.test(raw)) return "acessorios";
    return "bolsas";
}

// Descrição da Olist (pode vir em HTML) como texto simples.
function plainText(value) {
    return text(value)
        .replace(/<\s*br\s*\/?>/gi, "\n")
        .replace(/<\/\s*(p|div|li|h\d)\s*>/gi, "\n")
        .replace(/<[^>]*>/g, "")
        .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#39;/g, "'")
        .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n")
        .trim()
        .slice(0, 4000);
}

function positive(value) {
    const n = Number(String(value ?? "").replace(",", "."));
    return Number.isFinite(n) && n > 0 ? n : null;
}

function imageUrls(detail) {
    const sources = [detail?.anexos, detail?.imagens, detail?.imagensExternas, detail?.fotos];
    const urls = [];
    for (const source of sources) {
        const list = Array.isArray(source) ? source : (source && typeof source === "object" ? Object.values(source) : []);
        for (const entry of list) {
            const url = text(typeof entry === "string" ? entry : (entry?.url || entry?.link || entry?.anexo || entry?.imagem));
            if (/^https:\/\//i.test(url) && !urls.includes(url)) urls.push(url);
        }
    }
    return urls;
}

// Produto do site a partir do detalhe da Olist. null quando não dá para criar (sem nome,
// sem preço ou sem SKU nas cores).
function productFromOlistDetail(detail) {
    const name = text(detail?.descricao || detail?.nome);
    if (!name) return { error: "sem_nome" };
    const variations = (Array.isArray(detail?.variacoes) ? detail.variacoes : []).filter(v => text(v?.sku));
    const own = pricesOf(detail);
    const varPrices = variations.map(pricesOf).filter(p => p.price);
    const prices = own.price ? own : (varPrices[0] || { price: null, promo: null });
    if (!prices.price) return { error: "sem_preco" };

    let variants;
    if (variations.length) {
        const used = new Set();
        variants = variations.map((v, i) => {
            let color = variationColor(v, name) || "Cor " + (i + 1);
            while (used.has(color.toLowerCase())) color += " " + (i + 1);
            used.add(color.toLowerCase());
            return { sku: text(v.sku), color, olist_id: Number(v.id) || null };
        });
    } else {
        const sku = text(detail?.sku || detail?.codigo);
        if (!sku) return { error: "sem_sku" };
        variants = [{ sku, color: "Única", olist_id: Number(detail?.id) || null }];
    }

    const dims = detail?.dimensoes || {};
    return {
        product: {
            name,
            sku: text(detail?.sku || detail?.codigo) || null,
            category: categoryFor(detail),
            price: prices.price,
            sale_price: prices.promo,
            is_sale: Boolean(prices.promo),
            is_new: false,
            is_presale: false,
            active: false,
            description: plainText(detail?.descricaoComplementar),
            images: [],
            shipping_weight_kg: positive(dims.pesoBruto ?? detail?.pesoBruto ?? dims.pesoLiquido ?? detail?.pesoLiquido),
            shipping_height_cm: positive(dims.altura ?? detail?.altura),
            shipping_width_cm: positive(dims.largura ?? detail?.largura),
            shipping_length_cm: positive(dims.comprimento ?? detail?.comprimento)
        },
        variants,
        images: imageUrls(detail)
    };
}

module.exports = {
    RECENT_DAYS,
    parseOlistDate,
    normalizeState,
    classifyListPage,
    variationColor,
    productFromOlistDetail,
    categoryFor,
    plainText
};
