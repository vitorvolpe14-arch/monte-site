// Cópia pronta dos dados públicos da loja (catálogo, banners, avisos, promoções e benefícios)
// no Cloudflare KV, que responde perto da visitante.
//
// O Worker roda em várias instâncias e cada uma começa sem nada na memória: a primeira visita de
// cada instância esperava 4 ou 5 leituras no Supabase antes de a página começar a chegar. Com a
// cópia, é uma leitura só. O cron refaz a cópia a cada 5 minutos e qualquer mudança do painel ou
// da conferência com a Olist a apaga na hora; sem ela (ou com ela velha), vale o Supabase.
//
// É só para mostrar a loja: preço, estoque, cupom e benefícios do checkout são sempre lidos no
// Supabase (server.js, cachedPublic com fresh).
const SNAPSHOT_KEY = "loja:dados-publicos:v1";
const SNAPSHOT_MAX_AGE_MS = 15 * 60 * 1000;
// Se o KV demorar mais que isto, a página segue pelo Supabase.
const SNAPSHOT_READ_TIMEOUT_MS = 700;

async function readSnapshot(kv, now = Date.now()) {
    let timer;
    const timeout = new Promise(resolve => { timer = setTimeout(resolve, SNAPSHOT_READ_TIMEOUT_MS, null); });
    try {
        const saved = await Promise.race([kv.get(SNAPSHOT_KEY, { type: "json", cacheTtl: 30 }), timeout]);
        const age = now - Number(saved?.at);
        if (!saved?.data || typeof saved.data !== "object" || !(age >= -60 * 1000 && age < SNAPSHOT_MAX_AGE_MS)) return null;
        return saved.data;
    } finally {
        clearTimeout(timer);
    }
}

async function writeSnapshot(kv, data, at = Date.now()) {
    await kv.put(SNAPSHOT_KEY, JSON.stringify({ at, data }), { expirationTtl: 60 * 60 });
}

async function dropSnapshot(kv) {
    await kv.delete(SNAPSHOT_KEY);
}

module.exports = { SNAPSHOT_KEY, SNAPSHOT_MAX_AGE_MS, readSnapshot, writeSnapshot, dropSnapshot };
