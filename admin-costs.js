/* =====================================================
   CUSTOS DA MONTÊ NO PAINEL — aba Financeiro e Produtos.
   · Produtos: preço de custo (o que a loja paga ao fornecedor), só no painel.
   · Lucro real do mês: faturamento − taxas − frete repassado − custo das bolsas vendidas
     − custo variável − custos fixos (contas em profit-calc.js).
   · Reposição: as bolsas pedidas ao fornecedor (Pedido feito → Recebido), com desconto em % e
     frete; mostra o custo real de cada bolsa. Ao receber, o servidor dá entrada no estoque da
     Olist e do site.
   · Custo variável (por venda): embalagem e Uber/motoboy de cada venda, um valor por venda que vale do mês
     salvo em diante (kv_store "sale_cost").
   · Custos fixos (operacionais): as contas do mês, como contador, plano da Olist, tecidos, linha… (só
     data, valor e observação).
   · Retiradas: o que sai do dinheiro do mês para reinvestir, guardar ou pessoal (não é custo).
     O reinvestimento paga as reposições (ProfitCalc.reinvestFund): elas não saem da loja.
   · Objetivos: o que o dono quer alcançar com o dinheiro guardado.
   Usa as funções do admin.js ($, api, money, moneyHtml, esc, setHTML, products, dashSales).
===================================================== */
let costsData = { loaded: false, error: "", productCosts: {}, restocks: [], operating: [], withdrawals: [], goals: [], saleCost: {}, balances: {} };
let profitMonth = null;
let profitLast = null; // conta do Lucro real do mês na tela (as Retiradas mostram o destino dela)
let restockEditing = null;
let restockStatus = "planned";
let restockShowAll = false;
let saleCostFilled = null; // mês cujo valor já está no campo do Custo variável (não apaga o que está sendo digitado)

const costDay = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const costDayBr = v => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || "")); return m ? `${m[3]}/${m[2]}/${m[1]}` : "—"; };
const moneyInput = v => Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const costPct = v => (v * 100).toLocaleString("pt-BR", { maximumFractionDigits: Math.abs(v) < 0.1 ? 1 : 0 }) + "%";
const capFirst = t => t.charAt(0).toUpperCase() + t.slice(1);
// Dinheiro do reinvestimento no mês do painel (paga as reposições e os custos lançados como
// pagos com ele).
function fundOf(range) { return ProfitCalc.reinvestFund({ withdrawals: costsData.withdrawals, restocks: costsData.restocks, operatingCosts: costsData.operating, from: range.from, to: range.to }); }
// Saldos de agora, a partir dos valores conferidos pelo dono (Retiradas › Conferir saldos).
function balancesNow() {
    return ProfitCalc.balances({ balances: costsData.balances, sales: profitSales(), refunds: returnedPayments(), withdrawals: costsData.withdrawals, restocks: costsData.restocks, operatingCosts: costsData.operating, saleCostRates: costsData.saleCost });
}
// Pix devolvido às clientes, pelo extrato da InfinitePay (ipReport.returned, em admin.js).
function returnedPayments() {
    const list = typeof ipReport === "object" && ipReport ? ipReport.returned || [] : [];
    return list.map(t => ({ paid: Number(t.time), time: Number(t.returned), net: Number(t.liquido || 0) }));
}

async function loadCosts() {
    try {
        const d = await api("/api/admin/costs");
        const map = {};
        (d.product_costs || []).forEach(r => { map[r.product_id] = Number(r.cost_price); });
        costsData = { loaded: true, error: "", productCosts: map, restocks: d.restocks || [], operating: d.operating_costs || [], withdrawals: d.withdrawals || [], goals: d.goals || [], saleCost: (d.sale_cost && d.sale_cost.rates) || {}, balances: d.balances || {} };
        saleCostFilled = null;
    } catch (e) {
        costsData = { ...costsData, loaded: true, error: e.message };
    }
    if (typeof renderProducts === "function" && $("productsGrid") && Array.isArray(products) && products.length) renderProducts();
    renderCosts();
}

function renderCosts() {
    renderProfit();
    if (typeof renderIpImport === "function") renderIpImport();
    renderRestockList();
    renderSaleCost();
    renderOpex();
    renderWithdrawals();
    renderGoals();
    if (typeof renderReport === "function") renderReport();
}

/* ---------- Preço de custo no produto ---------- */
function productCostOf(id) {
    const v = costsData.productCosts[id];
    return Number.isFinite(v) ? v : null;
}
function productCostHtml(p) {
    if (!costsData.loaded || costsData.error) return "";
    const c = productCostOf(p.id);
    if (c === null) return '<div class="admin-product-cost is-missing">Sem preço de custo</div>';
    const price = Number(p.sale_price || p.price || 0);
    const margin = price ? Math.round((price - c) / price * 100) : null;
    return `<div class="admin-product-cost">Custo ${esc(money(c))}${margin !== null ? ` · margem ${margin}%` : ""}</div>`;
}
function fillProductCost(p) {
    const input = $("productCostPrice");
    if (!input) return;
    const v = p ? productCostOf(p.id) : null;
    input.value = v === null ? "" : String(v);
    updateProductCostHint();
}
function updateProductCostHint() {
    const hint = $("productCostHint"), input = $("productCostPrice");
    if (!hint || !input) return;
    const raw = input.value.trim(), cost = Number(raw);
    const sale = $("productSalePrice") && $("productSalePrice").value, price = Number(sale || ($("productPrice") && $("productPrice").value) || 0);
    if (costsData.error) { hint.textContent = "Os custos não carregaram; atualize a página antes de mudar o preço de custo."; return; }
    if (raw === "" || !price || !(cost >= 0)) { hint.textContent = "O preço de custo não aparece no site. Com ele, o painel calcula o lucro real de cada venda."; return; }
    const m = price - cost;
    hint.textContent = `Margem: ${money(m)} por peça (${Math.round(m / price * 100)}% do preço${sale ? " promocional" : ""}). Desconto e frete entram pela Reposição; embalagem e entrega, pelo Custo variável.`;
}
async function saveProductCost(pid) {
    const input = $("productCostPrice");
    if (!input || costsData.error) return;
    const raw = input.value.trim();
    const next = raw === "" ? null : Math.round(Number(raw) * 100) / 100;
    if (raw !== "" && !(next >= 0)) throw new Error("Preço de custo inválido.");
    if (next === productCostOf(pid)) return;
    await api("/api/admin/product-costs/" + encodeURIComponent(pid), { method: "PUT", body: JSON.stringify({ cost_price: next }) });
    if (next === null) delete costsData.productCosts[pid];
    else costsData.productCosts[pid] = next;
    renderCosts();
}

/* ---------- Lucro real ---------- */
// As mesmas vendas do faturamento da Visão geral (site + Olist), com o líquido, o frete dos
// Correios cobrado no site (vai para a etiqueta) e as peças de cada venda (presentes inclusos).
function profitSales() {
    const list = typeof dashSales === "function" ? dashSales("all") : [];
    return list.map(s => {
        const o = s.order;
        const net = s.txs ? s.txs.reduce((n, t) => n + Number(t.liquido || 0), 0) : s.pay ? Number(s.pay.net) : Number(s.total || 0);
        const monte = o && (/^monte-/.test(String(o.shipping_service_id || "")) || /entrega mont/i.test(String(o.shipping_service_name || "")));
        const freight = o && !monte && Number(o.shipping) > 0 ? Number(o.shipping) : 0;
        let items = Array.isArray(s.items) ? s.items : [];
        if (o && Array.isArray(o.order_items) && o.order_items.length) items = o.order_items.map(i => ({ product_id: i.product_id, name: i.product_name || "Produto", qty: Number(i.quantity || 1) }));
        return { day: ProfitCalc.dayKey(s.time), time: Number(s.time), total: Number(s.total || 0), net, estimated: !s.txs && !!(s.pay && s.pay.estimated && s.pay.fee > 0), freight, hasItems: s.hasItems !== false, items };
    });
}

function renderProfit() {
    const box = $("profitBody");
    if (!box || !window.ProfitCalc) return;
    const now = new Date();
    if (!profitMonth) profitMonth = { y: now.getFullYear(), m: now.getMonth() };
    const range = ProfitCalc.monthRange(profitMonth.y, profitMonth.m);
    const month = new Date(profitMonth.y, profitMonth.m, 1).toLocaleDateString("pt-BR", { month: "long" });
    const isCurrent = profitMonth.y === now.getFullYear() && profitMonth.m === now.getMonth();
    const label = $("profitMonthLabel");
    if (label) label.textContent = capFirst(month) + " de " + profitMonth.y;
    const next = $("profitNext");
    if (next) next.disabled = isCurrent;
    if (!costsData.loaded) { setHTML(box, '<p class="field-help">Carregando os custos…</p>'); return; }
    if (costsData.error) {
        setHTML(box, `<p class="error">Não foi possível carregar os custos: ${esc(costsData.error)}</p><button type="button" class="secondary small-button" data-click="retryCosts">Tentar de novo</button>`);
        return;
    }
    const sales = profitSales();
    const restocks = restocksForCost();
    const resolver = ProfitCalc.costResolver({ productCosts: costsData.productCosts, restocks });
    const r = ProfitCalc.profitReport({ sales, operatingCosts: costsData.operating, restocks, withdrawals: costsData.withdrawals, resolver, saleCostRates: costsData.saleCost, from: range.from, to: range.to });
    profitLast = { key: range.key, report: r };
    const estimated = sales.some(s => s.day >= range.from && s.day <= range.to && s.estimated);
    const bar = v => r.revenue > 0 ? `<span class="pl-bar"><i data-w="${Math.min(100, Math.max(0, v / r.revenue * 100)).toFixed(2)}"></i></span>` : "";
    const line = (cls, name, sub, value, sign) => `<li class="profit-line ${cls}"><div class="pl-text"><span class="pl-name">${esc(name)}</span>${sub ? `<small>${esc(sub)}</small>` : ""}</div><b class="pl-value">${sign}${moneyHtml(value)}</b>${cls === "is-total" ? "" : bar(value)}</li>`;
    const lines = [
        line("is-plus", "Faturamento", `${fmtInt(r.sales)} ${plural(r.sales, "venda", "vendas")}`, r.revenue, ""),
        line("is-minus", "Taxas", estimated ? "em parte estimadas" : "", r.fees, "− "),
        r.freight > 0 ? line("is-minus", "Frete dos Correios", "", r.freight, "− ") : "",
        line("is-minus", "Custo das bolsas vendidas", r.pieces ? (r.piecesCosted === r.pieces ? `${fmtInt(r.pieces)} ${plural(r.pieces, "peça", "peças")}` : `${fmtInt(r.piecesCosted)} de ${fmtInt(r.pieces)} peças com custo`) : "", r.cogs, "− "),
        line("is-minus", "Custo variável", saleCostSub(r), r.saleCost, "− "),
        line("is-minus", "Custos fixos", r.opexCount ? `${fmtInt(r.opexCount)} ${plural(r.opexCount, "lançamento", "lançamentos")}` : "", r.opex, "− "),
        line("is-total", "Lucro real", "", r.profit, "")
    ].join("");
    const notes = [];
    if (r.missing.length) {
        const n = r.missing.reduce((t, x) => t + x.qty, 0);
        const names = r.missing.slice(0, 4).map(x => `${x.name}${x.qty > 1 ? ` (${x.qty})` : ""}`).join(", ") + (r.missing.length > 4 ? ` e mais ${r.missing.length - 4}` : "");
        notes.push(`<p class="profit-note is-alert"><strong>${fmtInt(n)} ${plural(n, "peça sem", "peças sem")} preço de custo:</strong> ${esc(names)}. <button type="button" class="link-button" data-click="goTo" data-args='["products"]'>Cadastrar</button></p>`);
    }
    if (r.salesNoItems) notes.push(`<p class="profit-note">${fmtInt(r.salesNoItems)} ${plural(r.salesNoItems, "venda sem as peças: o custo das bolsas dela não entrou.", "vendas sem as peças: o custo das bolsas delas não entrou.")}</p>`);
    setHTML(box, `<div class="profit-figure"><span class="profit-label">Lucro real de ${esc(month)}${isCurrent ? " até hoje" : ""}</span><strong class="profit-value${r.profit < 0 ? " is-neg" : ""}">${moneyHtml(r.profit)}</strong><span class="profit-margin">${r.margin === null ? "sem vendas no mês" : `margem de ${esc(costPct(r.margin))}`}</span></div>
<ul class="profit-lines">${lines}</ul>${notes.length ? `<div class="profit-notes">${notes.join("")}</div>` : ""}`);
    box.querySelectorAll("[data-w]").forEach(el => { el.style.width = Number(el.dataset.w) + "%"; });
}

// Linha do custo por venda no Lucro real: vendas × valor, ou o aviso de que falta o valor.
function saleCostSub(r) {
    if (!r.saleCostSet) return r.sales ? "não definido" : "";
    return `${fmtInt(r.sales)} ${plural(r.sales, "venda", "vendas")}${r.saleCostUnit !== null ? ` × ${money(r.saleCostUnit)}` : ""}`;
}

/* ---------- Reposição ---------- */
// Pedido feito → Recebido. Ao receber, o servidor dá entrada de cada bolsa no estoque do site
// e da Olist (bolsa nova: cadastro na Olist, o site traz oculta) e guarda o resultado em stock_log.
const restockLocks = new WeakMap(); // linha do formulário → bolsa como está no banco (entrada já feita)
let restockReceiving = null;        // { id, text } enquanto o painel dá entrada no estoque

const restockNumber = v => Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
function restockSorted() {
    return costsData.restocks.slice().sort((a, b) =>
        (a.status === b.status ? 0 : a.status === "planned" ? -1 : 1) ||
        (a.purchased_on < b.purchased_on ? 1 : a.purchased_on > b.purchased_on ? -1 : 0) || Number(b.id) - Number(a.id));
}
const restockLog = r => new Map((Array.isArray(r && r.stock_log) ? r.stock_log : []).map(e => [Number(e && e.i), e]));
const restockStarted = r => Array.isArray(r && r.stock_log) && r.stock_log.length > 0;
// Situação da entrada no estoque: planned (pedido feito), pending (falta dar entrada), error,
// manual (recebida antes da entrada automática) ou done.
function restockEntry(r) {
    const items = Array.isArray(r.items) ? r.items : [], log = restockLog(r);
    const st = { total: items.length, pending: 0, errors: 0, manual: 0 };
    items.forEach((_, i) => {
        const e = log.get(i);
        if (!e || e.status === "part" || e.status === "doing") st.pending++;
        else if (e.status === "error") st.errors++;
        else if (e.status === "manual") st.manual++;
    });
    st.state = r.status !== "bought" ? "planned" : st.pending ? "pending" : st.errors ? "error" : st.manual === st.total ? "manual" : "done";
    return st;
}
// Bolsas novas da reposição já cadastradas (Olist → site): o custo delas vale pela bolsa do site com o mesmo SKU.
function restocksForCost() {
    const bySku = typeof productsBySku === "function" && Array.isArray(products) && products.length ? productsBySku() : null;
    if (!bySku) return costsData.restocks;
    return costsData.restocks.map(r => {
        if (!(r.items || []).some(i => !i.product_id)) return r;
        const log = restockLog(r);
        return { ...r, items: r.items.map((it, i) => {
            if (it.product_id) return it;
            const sku = (log.get(i) && log.get(i).sku) || it.sku;
            const p = sku ? bySku.get(String(sku).toUpperCase()) : null;
            return p ? { ...it, product_id: p.id } : it;
        }) };
    });
}
function restockTable(s) {
    const items = s.items.filter(i => i.quantity);
    const label = i => esc(i.name || "—") + (i.color ? ` <small>${esc(i.color)}</small>` : "");
    const parts = i => [`fornecedor ${money(i.unit_cost)}`, i.discountUnit ? `desconto − ${money(i.discountUnit)}` : "", i.freightUnit ? `frete + ${money(i.freightUnit)}` : ""].filter(Boolean).join(" · ");
    const rows = `<ul class="cost-rows">${items.map(i => `<li class="cost-row"><span class="cost-row-title">${label(i)} <small>× ${fmtInt(i.quantity)}</small></span><b class="cost-row-value">${esc(money(i.realUnit))}</b><span class="cost-row-sub">${esc(parts(i))}</span></li>`).join("")}</ul>`;
    return `${rows}<div class="table-wrap cost-wide"><table class="table restock-real"><thead><tr><th>Bolsa</th><th>Qtd.</th><th>Fornecedor</th><th>Desconto</th><th>Frete</th><th>Custo real</th></tr></thead><tbody>${items.map(i => `<tr><td>${label(i)}</td><td>${fmtInt(i.quantity)}</td><td>${esc(money(i.unit_cost))}</td><td>${i.discountUnit ? "− " + esc(money(i.discountUnit)) : "—"}</td><td>${i.freightUnit ? "+ " + esc(money(i.freightUnit)) : "—"}</td><td><strong>${esc(money(i.realUnit))}</strong></td></tr>`).join("")}</tbody></table></div>`;
}
// O que aconteceu com cada bolsa na entrada no estoque.
function restockEntryText(e, item) {
    if (!e) return { text: "Aguardando a entrada no estoque.", cls: "is-wait" };
    if (e.status === "manual") return { text: "Recebida antes da entrada automática: o estoque foi lançado à mão.", cls: "" };
    if (e.status === "part" || e.status === "doing") return { text: e.site === "ok" ? "Entrou no site; falta a Olist." : "Aguardando a entrada no estoque.", cls: "is-wait" };
    if (e.status === "error") return { text: e.msg || "Não deu certo.", cls: "is-error" };
    if (e.status === "created") {
        const bySku = typeof productsBySku === "function" && Array.isArray(products) ? productsBySku() : null;
        const p = bySku && e.sku ? bySku.get(String(e.sku).toUpperCase()) : null;
        return { text: p ? `Cadastrada na Olist e no site (SKU ${e.sku})${p.active ? "." : ": está oculta, confira as fotos e ative em Produtos."}` : `Cadastrada na Olist (SKU ${e.sku}). Aparece no site, oculta, em alguns minutos: confira as fotos e ative em Produtos.`, cls: "is-ok" };
    }
    if (e.olist === "ok") return { text: "Entrou no estoque do site e da Olist.", cls: "is-ok" };
    if (e.olist === "not_found") return { text: `Entrou só no site: o SKU ${e.sku} não está na Olist.`, cls: "is-warn" };
    return { text: e.sku ? "Entrou só no site (a Olist não está conectada aqui)." : "Entrou só no site: essa cor não tem SKU para achar na Olist.", cls: "is-warn" };
}
function restockEntryList(r) {
    const log = restockLog(r);
    return `<ul class="restock-entry">${(r.items || []).map((it, i) => {
        const t = restockEntryText(log.get(i), it);
        return `<li class="${t.cls}"><span class="re-name">${esc(it.name || "—")}${it.color ? ` <small>${esc(it.color)}</small>` : ""} <small>× ${fmtInt(it.quantity)}</small></span><span class="re-text">${esc(t.text)}</span></li>`;
    }).join("")}</ul>`;
}
function renderRestockList() {
    const box = $("restockList"), add = $("restockNew");
    if (!box) return;
    if (add) add.hidden = !!restockEditing || !costsData.loaded || !!costsData.error;
    const fundBox = $("restockFund");
    if (fundBox) {
        const ready = costsData.loaded && !costsData.error, now = new Date();
        const b = ready ? balancesNow().reinvest : null, f = ready && !b ? fundOf(ProfitCalc.monthRange(now.getFullYear(), now.getMonth())) : null;
        fundBox.textContent = b ? (b.amount >= 0 ? `Reinvestimento: ${money(b.amount)} para bolsas` : `Reinvestimento: faltam ${money(-b.amount)}`)
            : !f ? "" : f.left > 0 ? `Reinvestimento: sobra ${money(f.left)} para bolsas` : f.left < 0 ? `Reinvestimento: faltaram ${money(-f.left)}, que saíram da loja` : f.used ? "Reinvestimento: todo usado em reposições" : "";
        fundBox.hidden = !fundBox.textContent;
    }
    if (!costsData.loaded || costsData.error) { setHTML(box, ""); return; }
    const list = restockSorted();
    if (!list.length) {
        setHTML(box, restockEditing ? "" : '<p class="field-help opex-empty">Nenhuma reposição ainda.</p>');
        return;
    }
    const shown = restockShowAll ? list : list.slice(0, 6);
    const cards = shown.map(r => {
        const s = ProfitCalc.restockSummary(r), st = restockEntry(r), planned = st.state === "planned";
        const busy = restockReceiving && restockReceiving.id === String(r.id);
        const args = esc(JSON.stringify([String(r.id)]));
        const parts = [`bolsas ${money(s.subtotal)}`];
        if (s.discount) parts.push(`desconto${Number(r.discount_percent) ? ` ${restockNumber(r.discount_percent)}%` : ""} − ${money(s.discount)}`);
        if (s.freight) parts.push(`frete + ${money(s.freight)}`);
        const chip = planned ? '<span class="chip chip-presale">Pedido feito</span>'
            : `<span class="chip">Recebida</span>${st.state === "pending" ? '<span class="chip chip-low">Entrada pendente</span>' : st.state === "error" ? '<span class="chip chip-low">Entrada com erro</span>' : ""}`;
        const actions = busy ? `<p class="restock-progress" role="status">${esc(restockReceiving.text)}</p>`
            : `<button type="button" class="secondary small-button" data-click="editRestock" data-args="${args}">Editar</button>` +
              (planned ? `<button type="button" class="small-button" data-click="markRestockBought" data-args="${args}">Marcar como recebida</button>` : "") +
              (st.state === "pending" ? `<button type="button" class="small-button" data-click="receiveRestock" data-args="${args}">Continuar a entrada</button>` : "") +
              (st.state === "error" ? `<button type="button" class="small-button" data-click="retryRestock" data-args="${args}">Tentar de novo</button>` : "");
        const entry = planned ? "" : `<details class="help-more"${st.state === "error" || st.state === "pending" ? " open" : ""}><summary>Entrada no estoque</summary>${restockEntryList(r)}</details>`;
        return `<article class="restock-card${planned ? " is-planned" : ""}">
<div class="restock-card-head"><div class="restock-card-title"><strong>${esc(costDayBr(r.purchased_on))}</strong>${chip}</div>
<div class="restock-card-total"><span>${moneyHtml(s.total)}</span><small>${fmtInt(s.pieces)} ${plural(s.pieces, "peça", "peças")}</small></div></div>
<p class="restock-card-sub">${esc(parts.join(" · "))}${r.notes ? ` · ${esc(r.notes)}` : ""}</p>
${entry}<details class="help-more"><summary>Custo real de cada bolsa</summary>${restockTable(s)}</details>
<div class="restock-card-actions">${actions}</div>
</article>`;
    }).join("");
    const more = list.length > 6 ? `<button type="button" class="link-button restock-more" data-click="toggleRestockAll">${restockShowAll ? "Mostrar menos" : `Ver todas as reposições (${fmtInt(list.length)})`}</button>` : "";
    setHTML(box, cards + more);
}

function productsForRestock() {
    return (Array.isArray(products) ? products : []).slice().sort((a, b) => (a.active === b.active ? 0 : a.active ? -1 : 1) || String(a.name).localeCompare(String(b.name), "pt-BR"));
}
const variantsOf = p => (p && Array.isArray(p.product_variants) ? p.product_variants : []).filter(v => v && v.id);
function restockEditingRow() {
    return restockEditing && restockEditing !== "new" ? costsData.restocks.find(x => String(x.id) === restockEditing) || null : null;
}
function setRestockStatus(status) {
    restockStatus = status === "bought" ? "bought" : "planned";
    document.querySelectorAll(".restock-status [data-status]").forEach(b => {
        const on = b.dataset.status === restockStatus;
        b.classList.toggle("active", on);
        b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    const help = $("restockStatusHelp"), r = restockEditingRow();
    if (help) help.textContent = restockStarted(r)
        ? "Já deu entrada no estoque: bolsas e quantidades não mudam."
        : restockStatus === "bought"
            ? "Ao salvar, as bolsas entram no estoque da Olist e do site."
            : "";
    const save = $("restockSave");
    if (save) save.textContent = restockStatus === "bought" && !(r && r.status === "bought") ? "Salvar e dar entrada no estoque" : "Salvar reposição";
}
function restockField(cls, label, input) {
    const l = document.createElement("label");
    l.className = cls;
    const span = document.createElement("span");
    span.textContent = label;
    l.append(span, input);
    return l;
}
function fillRestockColors(sel, p, current) {
    sel.replaceChildren();
    const vs = variantsOf(p);
    if (!p) { sel.add(new Option("Escolha a bolsa antes", "")); sel.disabled = true; return; }
    sel.disabled = false;
    sel.add(new Option(vs.length ? "Escolha a cor…" : "Sem cores cadastradas", ""));
    vs.forEach(v => sel.add(new Option((v.color || "Única") + (v.active === false ? " (inativa)" : ""), String(v.id))));
    const active = vs.filter(v => v.active !== false);
    if (current && vs.some(v => String(v.id) === String(current))) sel.value = String(current);
    else if (active.length === 1) sel.value = String(active[0].id);
}
function addRestockRow(item = {}, locked = false) {
    const list = $("restockItems");
    if (!list) return;
    const row = document.createElement("div");
    row.className = "restock-item";
    const sel = document.createElement("select");
    sel.className = "ri-select";
    sel.add(new Option("Escolha a bolsa…", ""));
    productsForRestock().forEach(p => sel.add(new Option(p.name + (p.active ? "" : " (inativa)"), String(p.id))));
    sel.add(new Option("Bolsa nova (ainda não está no site)", "__other"));
    const color = document.createElement("select");
    color.className = "ri-color-select";
    const name = document.createElement("input");
    name.className = "ri-name-input"; name.maxLength = 80; name.placeholder = "Nome da bolsa";
    const qty = document.createElement("input");
    qty.className = "ri-qty-input"; qty.type = "number"; qty.min = "1"; qty.max = "999"; qty.step = "1"; qty.value = String(item.quantity || 1);
    const cost = document.createElement("input");
    cost.className = "ri-cost-input"; cost.inputMode = "decimal"; cost.placeholder = "0,00";
    if (item.unit_cost !== undefined && item.unit_cost !== null && item.unit_cost !== "") cost.value = moneyInput(item.unit_cost);
    const total = document.createElement("span");
    total.className = "ri-total";
    const remove = document.createElement("button");
    remove.type = "button"; remove.className = "secondary small-button ri-remove"; remove.textContent = "Tirar"; remove.setAttribute("aria-label", "Tirar esta bolsa da reposição");
    // Bolsa nova: cor, preço de venda e SKU para o cadastro na Olist.
    const newColor = document.createElement("input");
    newColor.className = "ri-new-color"; newColor.maxLength = 40; newColor.placeholder = "Opcional"; newColor.value = item.product_id ? "" : item.color || "";
    const sale = document.createElement("input");
    sale.className = "ri-sale-input"; sale.inputMode = "decimal"; sale.placeholder = "0,00";
    if (item.sale_price) sale.value = moneyInput(item.sale_price);
    const sku = document.createElement("input");
    sku.className = "ri-sku-input"; sku.maxLength = 60; sku.placeholder = "Criado sozinho"; sku.value = item.sku || ""; sku.autocapitalize = "characters";
    const extra = document.createElement("div");
    extra.className = "ri-new";
    const extraHelp = document.createElement("p");
    extraHelp.className = "field-help ri-new-help";
    extraHelp.textContent = "Ao receber, a bolsa é cadastrada na Olist com esse estoque e aparece no site oculta, para você conferir as fotos e ativar em Produtos.";
    extra.append(restockField("ri-new-field", "Cor", newColor), restockField("ri-new-field", "Preço de venda (R$)", sale), restockField("ri-new-field", "SKU (opcional)", sku), extraHelp);
    const nameField = restockField("ri-name", "Nome", name), colorField = restockField("ri-color", "Cor", color);
    row.append(restockField("ri-product", "Bolsa", sel), colorField, nameField, restockField("ri-qty", "Qtd.", qty), restockField("ri-cost", "Preço de custo (R$)", cost), total, remove, extra);
    const known = item.product_id && productsForRestock().some(p => String(p.id) === String(item.product_id));
    if (known) sel.value = String(item.product_id);
    else if (item.name) { sel.value = "__other"; name.value = item.name; }
    const product = () => sel.value && sel.value !== "__other" ? productsForRestock().find(p => String(p.id) === sel.value) : null;
    const sync = () => {
        const other = sel.value === "__other";
        nameField.hidden = !other;
        extra.hidden = !other;
        colorField.hidden = other;
        row.classList.toggle("is-new", other);
    };
    fillRestockColors(color, product(), item.variant_id);
    sync();
    sel.addEventListener("change", () => {
        sync();
        fillRestockColors(color, product(), null);
        if (sel.value === "__other") name.focus();
        else if (sel.value && (!cost.value || cost.dataset.auto === "1")) {
            const c = productCostOf(sel.value);
            cost.value = c === null ? "" : moneyInput(c);
            cost.dataset.auto = c === null ? "" : "1";
        }
        updateRestockPreview();
    });
    cost.addEventListener("input", () => { cost.dataset.auto = ""; updateRestockPreview(); });
    [qty, name, sale, sku, newColor].forEach(el => el.addEventListener("input", updateRestockPreview));
    color.addEventListener("change", updateRestockPreview);
    remove.addEventListener("click", () => {
        row.remove();
        if (!list.querySelector(".restock-item")) addRestockRow();
        updateRestockPreview();
    });
    if (locked) {
        restockLocks.set(row, item);
        row.classList.add("is-locked");
        [sel, color, name, qty, newColor, sale, sku].forEach(el => { el.disabled = true; });
        remove.hidden = true;
    }
    list.append(row);
}
// Lê o formulário. strict: para salvar (diz o que falta); sem strict: para a prévia (ignora o incompleto).
function readRestockForm(strict) {
    const rows = [...document.querySelectorAll("#restockItems .restock-item")];
    const items = [];
    let skipped = 0;
    const receiving = restockStatus === "bought";
    for (const [i, row] of rows.entries()) {
        const rawCost = row.querySelector(".ri-cost-input").value.trim();
        const cost = ProfitCalc.parseMoney(rawCost);
        const line = row.querySelector(".ri-total");
        const orig = restockLocks.get(row);
        if (orig) {
            if (line) line.textContent = cost !== null ? money(cost * Number(orig.quantity)) : "";
            if (cost === null) { if (strict) return { error: `${orig.name}: informe o preço de custo.` }; skipped++; continue; }
            items.push({ ...orig, unit_cost: cost });
            continue;
        }
        const sel = row.querySelector(".ri-select").value;
        const p = sel && sel !== "__other" ? productsForRestock().find(x => String(x.id) === sel) : null;
        const name = p ? p.name : sel === "__other" ? row.querySelector(".ri-name-input").value.trim() : "";
        const q = Number(row.querySelector(".ri-qty-input").value);
        if (line) line.textContent = cost !== null && q > 0 ? money(cost * q) : "";
        if (!sel && !rawCost) continue;
        if (!name) { if (strict) return { error: `Linha ${i + 1}: escolha a bolsa ou escreva o nome.` }; skipped++; continue; }
        if (!Number.isInteger(q) || q < 1 || q > 999) { if (strict) return { error: `${name}: quantidade de 1 a 999.` }; skipped++; continue; }
        if (cost === null) { if (strict) return { error: `${name}: informe o preço de custo.` }; skipped++; continue; }
        const item = { product_id: p ? p.id : null, variant_id: null, color: "", name, quantity: q, unit_cost: cost };
        if (p) {
            const v = variantsOf(p).find(x => String(x.id) === row.querySelector(".ri-color-select").value);
            if (v) { item.variant_id = v.id; item.color = v.color || ""; }
            else if (strict && receiving) return { error: `${name}: escolha a cor, para dar entrada no estoque.` };
        } else {
            const rawSale = row.querySelector(".ri-sale-input").value.trim();
            const salePrice = rawSale ? ProfitCalc.parseMoney(rawSale) : null;
            if (strict && rawSale && salePrice === null) return { error: `${name}: preço de venda inválido.` };
            if (strict && receiving && !(salePrice > 0)) return { error: `${name}: informe o preço de venda, para cadastrar a bolsa na Olist e no site.` };
            item.color = row.querySelector(".ri-new-color").value.trim();
            item.sale_price = salePrice;
            item.sku = row.querySelector(".ri-sku-input").value.trim().toUpperCase();
            if (strict && item.sku && !/^[A-Z0-9][A-Z0-9._\-/]{0,59}$/.test(item.sku)) return { error: `${name}: o SKU usa só letras, números e - _ . /` };
        }
        items.push(item);
    }
    if (strict && !items.length) return { error: "Coloque pelo menos uma bolsa na reposição." };
    const subtotal = ProfitCalc.restockSummary({ items }).subtotal;
    const disc = ProfitCalc.discountFromPercent($("restockDiscount").value, subtotal);
    if (disc.error && strict) return { error: disc.error };
    const extra = (id, label) => {
        const raw = $(id).value.trim();
        if (!raw) return 0;
        const v = ProfitCalc.parseMoney(raw);
        if (v === null && strict) throw new Error(`${label} inválido.`);
        return v || 0;
    };
    let freight;
    try { freight = extra("restockFreight", "Frete"); }
    catch (e) { return { error: e.message }; }
    if (strict && !$("restockDate").value) return { error: "Informe a data da compra." };
    return {
        value: {
            purchased_on: $("restockDate").value, status: restockStatus, items,
            discount: disc.error ? 0 : disc.value, discount_percent: disc.error ? 0 : disc.percent,
            freight, notes: $("restockNotes").value.trim()
        },
        percent: disc.error ? 0 : disc.percent,
        skipped
    };
}
function updateRestockPreview() {
    const box = $("restockPreview");
    if (!box) return;
    const r = readRestockForm(false), v = r.value;
    if (!v || !v.items.length) { setHTML(box, ""); return; }
    const pending = r.skipped ? `<p class="field-help restock-pending">${fmtInt(r.skipped)} ${plural(r.skipped, "bolsa ainda sem preço de custo ou quantidade: ela não entrou na conta.", "bolsas ainda sem preço de custo ou quantidade: elas não entraram na conta.")}</p>` : "";
    const s = ProfitCalc.restockSummary(v);
    const row = (label, value, sign = "", cls = "") => `<div class="${cls}"><span>${esc(label)}</span><b>${sign}${moneyHtml(value)}</b></div>`;
    setHTML(box, `<div class="restock-sum">${row(`Bolsas (${fmtInt(s.pieces)} ${plural(s.pieces, "peça", "peças")})`, s.subtotal)}${s.discount ? row(`Desconto (${restockNumber(r.percent)}%)`, s.discount, "− ") : ""}${s.freight ? row("Frete", s.freight, "+ ") : ""}${row("Total da compra", s.total, "", "is-total")}</div>${pending}
<h3 class="restock-subtitle">Custo real de cada bolsa</h3>${restockTable(s)}`);
}
function openRestockForm(id, opts = {}) {
    const form = $("restockForm");
    if (!form) return;
    const r = id ? costsData.restocks.find(x => String(x.id) === String(id)) : null;
    restockEditing = r ? String(r.id) : "new";
    form.hidden = false;
    $("restockDate").value = !r ? costDay(new Date()) : r.purchased_on;
    const locked = restockStarted(r);
    $("restockItems").replaceChildren();
    (r && r.items.length ? r.items : [{}]).forEach(item => addRestockRow(item, locked));
    $("restockAddItem").hidden = locked;
    document.querySelectorAll(".restock-status [data-status]").forEach(b => { b.disabled = locked; });
    setRestockStatus(opts.status || (r ? r.status : "planned"));
    const sub = r ? ProfitCalc.restockSummary(r).subtotal : 0;
    const pct = r ? (r.discount_percent !== null && r.discount_percent !== undefined ? Number(r.discount_percent) : sub && Number(r.discount) ? Math.round(Number(r.discount) / sub * 10000) / 100 : 0) : 0;
    $("restockDiscount").value = pct ? restockNumber(pct) : "";
    $("restockFreight").value = r && Number(r.freight) ? moneyInput(r.freight) : "";
    $("restockNotes").value = r ? r.notes || "" : "";
    $("restockDelete").hidden = !r;
    $("restockError").textContent = opts.message || "";
    $("restockError").classList.toggle("is-info", !!opts.message);
    updateRestockPreview();
    renderRestockList();
    form.scrollIntoView({ block: "start", behavior: "smooth" });
    const first = form.querySelector(".ri-select");
    if (first && !r) first.focus();
}
function closeRestockForm() {
    restockEditing = null;
    const form = $("restockForm");
    if (form) form.hidden = true;
    renderRestockList();
}
function putRestockRow(row) {
    if (row) costsData.restocks = costsData.restocks.filter(x => String(x.id) !== String(row.id)).concat(row);
}
async function saveRestock(e) {
    e.preventDefault();
    const err = $("restockError"), button = $("restockSave");
    err.classList.remove("is-info");
    const r = readRestockForm(true);
    if (r.error) { err.textContent = r.error; return; }
    err.textContent = "";
    button.disabled = true;
    try {
        const editing = restockEditing && restockEditing !== "new" ? restockEditing : null;
        const d = await api(editing ? "/api/admin/restocks/" + encodeURIComponent(editing) : "/api/admin/restocks", { method: editing ? "PUT" : "POST", body: JSON.stringify(r.value) });
        putRestockRow(d.row);
        closeRestockForm();
        renderCosts();
        if (d.row && d.row.status === "bought" && restockEntry(d.row).state === "pending") receiveRestock(d.row.id);
    } catch (ex) { err.textContent = ex.message; }
    finally { button.disabled = false; }
}
// Dá entrada no estoque: o servidor faz um pouco por vez; o painel chama até terminar.
async function receiveRestock(id, retry = false) {
    if (restockReceiving) return;
    restockReceiving = { id: String(id), text: "Dando entrada no estoque da Olist e do site…" };
    renderRestockList();
    let first = true, message = "";
    try {
        for (let round = 0; round < 40; round++) {
            let d;
            try {
                d = await api("/api/admin/restocks/" + encodeURIComponent(id) + "/receive", { method: "POST", body: JSON.stringify({ retry: retry && first }) });
            } catch (ex) {
                // Outra aba (ou a chamada anterior) ainda está dando entrada: espera e confere de novo.
                if (ex.status === 409 && /Já estou/.test(ex.message) && round < 39) { await new Promise(r => setTimeout(r, 5000)); continue; }
                throw ex;
            }
            first = false;
            putRestockRow(d.row);
            if (d.done || d.stopped) { message = d.message || ""; break; }
            restockReceiving.text = `Dando entrada no estoque… ${fmtInt(Math.max(0, d.total - d.left))} de ${fmtInt(d.total)} ${plural(d.total, "bolsa", "bolsas")}`;
            renderRestockList();
            if (d.wait) await new Promise(r => setTimeout(r, d.wait * 1000));
        }
    } catch (ex) { message = ex.message; }
    restockReceiving = null;
    renderCosts();
    if (message) alert(message);
}
async function deleteRestock() {
    if (!restockEditing || restockEditing === "new") return;
    const r = restockEditingRow();
    const text = restockStarted(r)
        ? "Apagar esta reposição? O estoque que já entrou na Olist e no site continua como está; só o custo dela deixa de entrar no lucro."
        : "Apagar esta reposição? O custo das bolsas dela deixa de entrar no lucro.";
    if (!confirm(text)) return;
    try {
        await api("/api/admin/restocks/" + encodeURIComponent(restockEditing), { method: "DELETE" });
        costsData.restocks = costsData.restocks.filter(x => String(x.id) !== String(restockEditing));
        closeRestockForm();
        renderCosts();
    } catch (ex) { $("restockError").textContent = ex.message; }
}

/* ---------- Custo variável (por venda) ---------- */
// Um valor por venda (embalagem e Uber/motoboy da entrega), guardado no mês do Lucro real na
// tela; vale desse mês em diante até mudar (o primeiro valor vale também para os meses antes).
const saleCostMonthName = key => { const [y, m] = key.split("-").map(Number); return new Date(y, m - 1, 1).toLocaleDateString("pt-BR", { month: "long" }) + " de " + y; };
function saleCostRange() {
    const now = new Date(), pm = profitMonth || { y: now.getFullYear(), m: now.getMonth() };
    return ProfitCalc.monthRange(pm.y, pm.m);
}
function renderSaleCost() {
    const box = $("saleCostStatus"), form = $("saleCostForm"), input = $("saleCostAmount");
    if (!box) return;
    const ready = costsData.loaded && !costsData.error;
    if (form) form.hidden = !ready;
    if (!ready) { setHTML(box, ""); return; }
    const range = saleCostRange(), rates = costsData.saleCost || {};
    const rate = ProfitCalc.saleCostRate(rates, range.from);
    if (input && saleCostFilled !== range.key && document.activeElement !== input) {
        input.value = rate === null ? "" : moneyInput(rate);
        saleCostFilled = range.key;
    }
    const month = saleCostMonthName(range.key);
    const keys = Object.keys(rates).sort();
    if (rate === null) {
        setHTML(box, `<p class="field-help sale-cost-empty">Sem valor definido.</p>`);
        return;
    }
    const r = profitLast && profitLast.key === range.key ? profitLast.report : null;
    const from = keys.filter(k => k <= range.key).pop();
    const since = from && from !== range.key ? `Desde ${saleCostMonthName(from)}.` : "";
    const total = r ? `<div class="opex-summary"><div class="opex-total"><span>${esc(capFirst(month))} · ${fmtInt(r.sales)} ${plural(r.sales, "venda", "vendas")} × ${esc(money(rate))}</span><strong>${moneyHtml(r.saleCost)}</strong></div></div>` : "";
    setHTML(box, `${total}${since ? `<p class="field-help">${esc(since)}</p>` : ""}`);
}
async function saveSaleCost(e) {
    e.preventDefault();
    const err = $("saleCostError"), button = $("saleCostSave"), input = $("saleCostAmount");
    const range = saleCostRange(), raw = input.value.trim();
    const own = Object.prototype.hasOwnProperty.call(costsData.saleCost || {}, range.key);
    let amount;
    if (!raw) {
        if (!own) { err.textContent = "Informe o valor por venda."; return; }
        if (!confirm(`Tirar o custo variável de ${saleCostMonthName(range.key)}? Volta a valer o valor do mês anterior, se houver.`)) return;
        amount = "";
    } else {
        amount = ProfitCalc.parseMoney(raw);
        if (amount === null || amount < 0) { err.textContent = "Valor por venda inválido."; return; }
    }
    err.textContent = "";
    button.disabled = true;
    try {
        const d = await api("/api/admin/sale-cost", { method: "PUT", body: JSON.stringify({ month: range.key, amount }) });
        costsData.saleCost = d.rates || {};
        saleCostFilled = null;
        input.blur();
        renderCosts();
    } catch (ex) { err.textContent = ex.message; }
    finally { button.disabled = false; }
}

/* ---------- Custos fixos (operacionais) ---------- */
// Só a data, o valor e uma observação opcional (contador, plano da Olist, tecidos, linha…).
function renderOpex() {
    const box = $("opexList"), form = $("opexForm");
    if (!box) return;
    if (form) form.hidden = !costsData.loaded || !!costsData.error;
    if (!costsData.loaded || costsData.error) { setHTML(box, ""); return; }
    const now = new Date(), pm = profitMonth || { y: now.getFullYear(), m: now.getMonth() };
    const range = ProfitCalc.monthRange(pm.y, pm.m);
    const month = new Date(pm.y, pm.m, 1).toLocaleDateString("pt-BR", { month: "long" });
    const date = $("opexDate");
    if (date && !date.value) date.value = costDay(now);
    const list = costsData.operating.filter(o => o.spent_on >= range.from && o.spent_on <= range.to)
        .sort((a, b) => (a.spent_on < b.spent_on ? 1 : a.spent_on > b.spent_on ? -1 : 0) || Number(b.id) - Number(a.id));
    if (!list.length) { setHTML(box, `<p class="field-help opex-empty">Nenhum custo lançado em ${esc(month)} de ${pm.y}.</p>`); return; }
    const total = list.reduce((t, o) => t + Number(o.amount), 0);
    const title = o => o.description || ProfitCalc.OPERATING_CATEGORIES[o.category] || "Custo fixo";
    const paid = o => o.paid_from === "reinvestimento" ? "Reinvestimento" : o.paid_from === "marketing" ? "Marketing" : o.paid_from === "reserva" ? "Reserva" : "Loja";
    const del = o => `<button type="button" class="secondary small-button" data-click="deleteOpex" data-args="${esc(JSON.stringify([String(o.id)]))}" aria-label="${esc(`Apagar o custo de ${money(o.amount)} de ${costDayBr(o.spent_on)}`)}">Apagar</button>`;
    setHTML(box, `<div class="opex-summary"><div class="opex-total"><span>Total de ${esc(month)} · ${fmtInt(list.length)} ${plural(list.length, "lançamento", "lançamentos")}</span><strong>${moneyHtml(total)}</strong></div></div>
<ul class="cost-rows">${list.map(o => `<li class="cost-row"><span class="cost-row-title">${esc(title(o))}</span><b class="cost-row-value">${esc(money(o.amount))}</b><span class="cost-row-sub">${esc(costDayBr(o.spent_on))}${o.paid_from === "reinvestimento" ? " · reinvestimento" : o.paid_from === "marketing" ? " · marketing" : o.paid_from === "reserva" ? " · reserva" : ""}</span>${del(o)}</li>`).join("")}</ul>
<div class="table-wrap cost-wide"><table class="table opex-table"><thead><tr><th>Data</th><th>Observação</th><th>Pago com</th><th>Valor</th><th></th></tr></thead><tbody>${list.map(o => `<tr><td>${esc(costDayBr(o.spent_on))}</td><td>${esc(o.description || "—")}</td><td>${esc(paid(o))}</td><td>${esc(money(o.amount))}</td><td>${del(o)}</td></tr>`).join("")}</tbody></table></div>`);
}
async function saveOpex(e) {
    e.preventDefault();
    const err = $("opexError"), button = $("opexSave");
    const amount = ProfitCalc.parseMoney($("opexAmount").value);
    if (!$("opexDate").value) { err.textContent = "Informe a data do gasto."; return; }
    if (!amount) { err.textContent = "Informe o valor do custo."; return; }
    err.textContent = "";
    button.disabled = true;
    try {
        const d = await api("/api/admin/operating-costs", { method: "POST", body: JSON.stringify({ spent_on: $("opexDate").value, description: $("opexDescription").value.trim(), amount, paid_from: $("opexPaidFrom") ? $("opexPaidFrom").value : "loja" }) });
        if (d.row) costsData.operating = costsData.operating.concat(d.row);
        $("opexDescription").value = "";
        $("opexAmount").value = "";
        const day = d.row && d.row.spent_on;
        if (day) { const [y, m] = day.split("-").map(Number); profitMonth = { y, m: m - 1 }; }
        renderCosts();
        $("opexAmount").focus();
    } catch (ex) { err.textContent = ex.message; }
    finally { button.disabled = false; }
}
async function deleteOpex(id) {
    const o = costsData.operating.find(x => String(x.id) === String(id));
    if (!o || !confirm(`Apagar o custo de ${money(o.amount)}${o.description ? ` (${o.description})` : ""} de ${costDayBr(o.spent_on)}?`)) return;
    try {
        await api("/api/admin/operating-costs/" + encodeURIComponent(id), { method: "DELETE" });
        costsData.operating = costsData.operating.filter(x => String(x.id) !== String(id));
        renderCosts();
    } catch (ex) { $("opexError").textContent = ex.message; }
}

/* ---------- Retiradas: o destino do lucro ---------- */
function renderWithdrawals() {
    const box = $("withdrawList"), split = $("withdrawSplit"), form = $("withdrawForm");
    if (!box) return;
    const ready = costsData.loaded && !costsData.error;
    if (form) form.hidden = !ready;
    renderBalances(ready);
    if (!ready) { setHTML(box, ""); if (split) setHTML(split, ""); return; }
    const now = new Date(), pm = profitMonth || { y: now.getFullYear(), m: now.getMonth() };
    const range = ProfitCalc.monthRange(pm.y, pm.m);
    const month = new Date(pm.y, pm.m, 1).toLocaleDateString("pt-BR", { month: "long" });
    const date = $("withdrawDate");
    if (date && !date.value) date.value = costDay(now);
    fillWithdrawGoals();
    const r = profitLast && profitLast.key === range.key ? profitLast.report : null;
    if (split && r && r.withdrawn > 0) {
        // O que saiu da loja no mês, por destino.
        const k = r.withdrawnByKind, base = r.withdrawn;
        const seg = (cls, v) => v > 0 ? `<i class="${cls}" data-w="${Math.min(100, v / base * 100).toFixed(2)}"></i>` : "";
        const item = (cls, name, v) => `<li class="wd-item ${cls}"><span class="wd-dot"></span><span class="wd-name">${esc(name)}</span><b>${moneyHtml(v)}</b></li>`;
        setHTML(split, `<div class="wd-split"><div class="wd-head"><span>Retirado em ${esc(month)}</span><strong>${moneyHtml(r.withdrawn)}</strong></div>
<span class="wd-bar">${seg("is-reinvest", k.reinvestimento)}${seg("is-saved", k.guardado)}${seg("is-personal", k.pessoal)}</span>
<ul class="wd-items">${item("is-reinvest", "Reinvestimento", k.reinvestimento)}${item("is-saved", "Guardado", k.guardado)}${item("is-personal", "Pessoal", k.pessoal)}</ul></div>`);
        split.querySelectorAll("[data-w]").forEach(el => { el.style.width = Number(el.dataset.w) + "%"; });
    } else if (split) setHTML(split, "");
    const list = costsData.withdrawals.filter(w => w.taken_on >= range.from && w.taken_on <= range.to)
        .sort((a, b) => (a.taken_on < b.taken_on ? 1 : a.taken_on > b.taken_on ? -1 : 0) || Number(b.id) - Number(a.id));
    if (!list.length) { setHTML(box, `<p class="field-help opex-empty">Nenhuma retirada lançada em ${esc(month)} de ${pm.y}.</p>`); return; }
    const kind = withdrawalLabel;
    const del = w => `<button type="button" class="secondary small-button" data-click="deleteWithdrawal" data-args="${esc(JSON.stringify([String(w.id)]))}" aria-label="${esc(`Apagar a retirada de ${money(w.amount)} de ${costDayBr(w.taken_on)}`)}">Apagar</button>`;
    setHTML(box, `<ul class="cost-rows">${list.map(w => `<li class="cost-row"><span class="cost-row-title">${esc(w.description || kind(w))}</span><b class="cost-row-value">${esc(money(w.amount))}</b><span class="cost-row-sub">${esc(costDayBr(w.taken_on))}${w.description ? ` · ${esc(kind(w))}` : ""}</span>${del(w)}</li>`).join("")}</ul>
<div class="table-wrap cost-wide"><table class="table opex-table"><thead><tr><th>Data</th><th>Para onde vai</th><th>Descrição</th><th>Valor</th><th></th></tr></thead><tbody>${list.map(w => `<tr><td>${esc(costDayBr(w.taken_on))}</td><td>${esc(kind(w))}</td><td>${esc(w.description || "—")}</td><td>${esc(money(w.amount))}</td><td>${del(w)}</td></tr>`).join("")}</tbody></table></div>`);
}
// Saldos de agora: "Fica na loja" (o líquido das vendas depois de conferido, menos o que saiu) e
// "Reinvestimento" (o que sobra para bolsas e contas pagas com ele).
let balanceEditing = false;
function renderBalances(ready) {
    const box = $("balanceBox"), form = $("balanceForm");
    if (!box) return;
    if (!ready) { setHTML(box, ""); if (form) form.hidden = true; return; }
    if (form) form.hidden = !balanceEditing;
    const b = balancesNow();
    const when = x => { const d = new Date(x.at); return isNaN(d) ? "" : d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }); };
    const card = (cls, name, x, sub) => `<div class="balance-card ${cls}"><span>${esc(name)}</span><strong>${x ? moneyHtml(x.amount) : "—"}</strong><small>${[].concat(sub).map(esc).join("<br>")}</small></div>`;
    // O que mudou desde a conferência, para o valor do cartão bater com o que foi informado.
    const line = (sign, v, label) => (v > 0.005 ? `${sign}\u00a0${money(v)} ${label}` : "");
    const storeSub = !b.store ? "não conferido" : [`conferido em ${when(b.store)}`, line("+", b.store.sales, "de vendas"), line("−", b.store.out, "de saídas"), line("−", b.store.refunds, "devolvidos a clientes")].filter(Boolean);
    // Reinvestimento: o banco conferido menos os custos fixos da loja do mês (pedido do dono).
    const reinvestSub = !b.reinvest ? "não conferido" : [`conferido em ${when(b.reinvest)}`, line("+", b.reinvest.in, "de retiradas"), line("−", b.reinvest.fixed, "de custos fixos do mês"), line("−", b.reinvest.out - b.reinvest.fixed, "de reposições e custos")].filter(Boolean);
    setHTML(box, `<div class="balance-cards">${card("is-store", "Fica na loja", b.store, storeSub)}${card("is-reinvest", "Reinvestimento", b.reinvest, reinvestSub)}</div>
${balanceEditing ? "" : `<button type="button" class="secondary small-button balance-edit" data-click="editBalances">Conferir saldos</button>`}`);
}
function editBalances() {
    const b = balancesNow();
    $("balanceStore").value = b.store ? moneyInput(b.store.amount) : "";
    // O campo pede o valor do banco: o do cartão com os custos fixos do mês de volta.
    $("balanceReinvest").value = b.reinvest ? moneyInput(b.reinvest.amount + b.reinvest.fixed) : "";
    $("balanceError").textContent = "";
    balanceEditing = true;
    renderBalances(true);
    $("balanceStore").focus();
}
function cancelBalances() { balanceEditing = false; renderBalances(costsData.loaded && !costsData.error); }
async function saveBalances(e) {
    e.preventDefault();
    const err = $("balanceError"), button = $("balanceSave");
    const raw = { store: $("balanceStore").value.trim(), reinvest: $("balanceReinvest").value.trim() };
    const store = raw.store ? ProfitCalc.parseMoney(raw.store) : null, reinvest = raw.reinvest ? ProfitCalc.parseMoney(raw.reinvest) : null;
    if (raw.store && store === null) { err.textContent = "Fica na loja: informe o valor em reais."; return; }
    if (raw.reinvest && reinvest === null) { err.textContent = "Reinvestimento: informe o valor em reais."; return; }
    if (store === null && reinvest === null) { err.textContent = "Informe pelo menos um dos saldos."; return; }
    err.textContent = "";
    button.disabled = true;
    try {
        const d = await api("/api/admin/balances", { method: "PUT", body: JSON.stringify({ store, reinvest }) });
        costsData.balances = d.balances || {};
        balanceEditing = false;
        renderCosts();
    } catch (ex) { err.textContent = ex.message; }
    finally { button.disabled = false; }
}
// "Guardado · Máquina de costura": o tipo da retirada e, no guardado, o objetivo.
function withdrawalLabel(w) {
    const base = ProfitCalc.WITHDRAWAL_KINDS[w.kind] || "Retirada";
    const goal = w.goal_id ? costsData.goals.find(g => String(g.id) === String(w.goal_id)) : null;
    return goal ? `${base} · ${goal.name}` : base;
}
// Objetivo no formulário da retirada: só no "Guardado" e só com objetivos em aberto.
function fillWithdrawGoals(selected) {
    const field = $("withdrawGoalField"), select = $("withdrawGoal"), form = $("withdrawForm"), kind = $("withdrawKind");
    if (!field || !select || !kind) return;
    const open = costsData.goals.filter(g => !g.done_on);
    const keep = selected !== undefined ? String(selected || "") : select.value;
    select.textContent = "";
    select.append(new Option("Sem objetivo", ""));
    open.forEach(g => select.append(new Option(g.name, String(g.id))));
    select.value = open.some(g => String(g.id) === keep) ? keep : "";
    const show = kind.value === "guardado" && open.length > 0;
    field.hidden = !show;
    if (form) form.classList.toggle("has-goal", show);
}
async function saveWithdrawal(e) {
    e.preventDefault();
    const err = $("withdrawError"), button = $("withdrawSave");
    const amount = ProfitCalc.parseMoney($("withdrawAmount").value);
    if (!$("withdrawDate").value) { err.textContent = "Informe a data da retirada."; return; }
    if (!amount) { err.textContent = "Informe o valor da retirada."; return; }
    err.textContent = "";
    button.disabled = true;
    try {
        const kind = $("withdrawKind").value, goal = kind === "guardado" && $("withdrawGoal") ? $("withdrawGoal").value : "";
        const d = await api("/api/admin/withdrawals", { method: "POST", body: JSON.stringify({ taken_on: $("withdrawDate").value, kind, description: $("withdrawDescription").value.trim(), amount, goal_id: goal || null }) });
        if (d.row) costsData.withdrawals = costsData.withdrawals.concat(d.row);
        $("withdrawDescription").value = "";
        $("withdrawAmount").value = "";
        const day = d.row && d.row.taken_on;
        if (day) { const [y, m] = day.split("-").map(Number); profitMonth = { y, m: m - 1 }; }
        renderCosts();
        $("withdrawAmount").focus();
    } catch (ex) { err.textContent = ex.message; }
    finally { button.disabled = false; }
}
async function deleteWithdrawal(id) {
    const w = costsData.withdrawals.find(x => String(x.id) === String(id));
    if (!w || !confirm(`Apagar a retirada de ${money(w.amount)} (${withdrawalLabel(w)}) de ${costDayBr(w.taken_on)}?`)) return;
    try {
        await api("/api/admin/withdrawals/" + encodeURIComponent(id), { method: "DELETE" });
        costsData.withdrawals = costsData.withdrawals.filter(x => String(x.id) !== String(id));
        renderCosts();
    } catch (ex) { $("withdrawError").textContent = ex.message; }
}

/* ---------- Objetivos do dinheiro guardado ---------- */
let savingsGoalEditing = null;
const goalMonthBr = key => { const [y, m] = String(key || "").split("-").map(Number); return y && m ? new Date(y, m - 1, 1).toLocaleDateString("pt-BR", { month: "long", year: "numeric" }) : ""; };
const goalById = id => costsData.goals.find(g => String(g.id) === String(id)) || null;
const goalSaved = id => { const x = ProfitCalc.goalsSummary(costsData.goals, costsData.withdrawals, costDay(new Date())).goals.find(g => String(g.id) === String(id)); return x ? x.saved : 0; };

function renderGoals() {
    const box = $("goalsList"), newBtn = $("goalNew");
    if (!box) return;
    const ready = costsData.loaded && !costsData.error;
    if (newBtn) newBtn.hidden = !ready || !$("goalForm").hidden;
    if (!ready) { setHTML(box, ""); return; }
    const sum = ProfitCalc.goalsSummary(costsData.goals, costsData.withdrawals, costDay(new Date()));
    const subs = [];
    if (sum.open.length) subs.push(`${money(sum.inGoals)} nos objetivos`, `${money(sum.loose)} sem objetivo`);
    if (sum.used) subs.push(`${money(sum.used)} já usados em objetivos concluídos`);
    const head = sum.saved || sum.used || sum.goals.length
        ? `<div class="goals-summary"><div class="opex-total"><span>Guardado agora</span><strong>${moneyHtml(sum.saved)}</strong></div>${subs.length ? `<p class="field-help">${esc(subs.join(" · "))}</p>` : ""}</div>` : "";
    const card = g => {
        const pct = Math.floor(g.share * 100);
        const args = esc(JSON.stringify([String(g.id)]));
        const chip = g.reached ? '<span class="goal-chip is-reached">Alcançado</span>' : g.late ? '<span class="goal-chip is-late">Prazo passou</span>' : "";
        const plan = [];
        if (g.reached) plan.push("Você já juntou o valor. Quando usar o dinheiro, toque em Concluir.");
        else {
            if (g.perMonth !== null) plan.push(`Para chegar até ${costDayBr(g.target_date)}, guarde ${money(g.perMonth)} por mês (${g.monthsLeft} ${plural(g.monthsLeft, "mês", "meses")}).`);
            else if (g.late) plan.push(`A data (${costDayBr(g.target_date)}) passou e faltam ${money(g.left)}. Edite para escolher outra.`);
            if (g.eta) plan.push(`No ritmo de ${money(g.pace)} por mês, você chega lá em ${goalMonthBr(g.eta)}.`);
            else if (!g.saved) plan.push('Ainda sem dinheiro guardado para ele. Lance uma retirada "Guardado" e escolha este objetivo.');
        }
        return `<article class="goal-card${g.reached ? " is-reached" : ""}">
<div class="goal-card-head"><h3 class="goal-title">${esc(g.name)}</h3>${chip}</div>
<div class="goal-amounts"><strong>${moneyHtml(g.saved)}</strong><span>de ${esc(money(g.target))}</span></div>
<span class="goal-meter" role="img" aria-label="${esc(`${pct}% juntado de ${money(g.target)}`)}"><i data-w="${(g.share * 100).toFixed(2)}"></i></span>
<p class="goal-meta"><b>${pct}%</b>${g.reached ? "" : ` · faltam ${esc(money(g.left))}`}${g.target_date ? ` · até ${esc(costDayBr(g.target_date))}` : ""}</p>
${plan.length ? `<p class="goal-plan">${esc(plan.join(" "))}</p>` : ""}
<div class="goal-actions">${g.reached ? "" : `<button type="button" class="small-button" data-click="saveForGoal" data-args="${args}">Guardar para ele</button>`}<button type="button" class="secondary small-button" data-click="editGoal" data-args="${args}">Editar</button><button type="button" class="secondary small-button" data-click="finishGoal" data-args="${args}">Concluir</button></div>
</article>`;
    };
    const open = sum.open.slice().sort((a, b) => Number(a.reached) - Number(b.reached) || (a.target_date || "9999").localeCompare(b.target_date || "9999") || Number(a.id) - Number(b.id));
    const empty = sum.goals.length ? "" : '<p class="field-help opex-empty">Nenhum objetivo ainda.</p>';
    const doneList = sum.done.length ? `<details class="help-more goals-done"><summary>Concluídos (${fmtInt(sum.done.length)})</summary><ul class="goals-done-list">${sum.done.map(g => `<li><div><strong>${esc(g.name)}</strong><small>${esc(money(g.saved))} de ${esc(money(g.target))} · concluído em ${esc(costDayBr(g.done_on))}</small></div><button type="button" class="secondary small-button" data-click="reopenGoal" data-args="${esc(JSON.stringify([String(g.id)]))}">Reabrir</button></li>`).join("")}</ul></details>` : "";
    setHTML(box, `${head}${open.length ? `<div class="goals-grid">${open.map(card).join("")}</div>` : sum.goals.length ? '<p class="field-help opex-empty">Todos os objetivos foram concluídos.</p>' : ""}${empty}${doneList}`);
    box.querySelectorAll("[data-w]").forEach(el => { el.style.width = Number(el.dataset.w) + "%"; });
}
function openSavingsGoalForm(id) {
    const form = $("goalForm");
    if (!form) return;
    const g = id ? goalById(id) : null;
    savingsGoalEditing = g ? String(g.id) : null;
    $("goalName").value = g ? g.name : "";
    $("goalTarget").value = g ? moneyInput(g.target_amount) : "";
    $("goalDate").value = g && g.target_date ? g.target_date : "";
    $("goalError").textContent = "";
    $("goalDelete").hidden = !g;
    $("goalSave").textContent = g ? "Salvar objetivo" : "Criar objetivo";
    form.hidden = false;
    $("goalNew").hidden = true;
    form.scrollIntoView({ block: "nearest" });
    $("goalName").focus({ preventScroll: true });
}
function closeSavingsGoalForm() {
    const form = $("goalForm");
    if (form) form.hidden = true;
    savingsGoalEditing = null;
    const b = $("goalNew");
    if (b) b.hidden = false;
}
async function putGoal(g, patch) {
    const body = { name: g.name, target_amount: Number(g.target_amount), target_date: g.target_date || null, done_on: g.done_on || null, ...patch };
    const d = await api("/api/admin/savings-goals/" + encodeURIComponent(g.id), { method: "PUT", body: JSON.stringify(body) });
    if (d.row) costsData.goals = costsData.goals.map(x => String(x.id) === String(g.id) ? d.row : x);
    return d;
}
async function saveGoal(e) {
    e.preventDefault();
    const err = $("goalError"), button = $("goalSave");
    const name = $("goalName").value.trim(), target = ProfitCalc.parseMoney($("goalTarget").value);
    if (!name) { err.textContent = "Dê um nome ao objetivo."; return; }
    if (!target) { err.textContent = "Informe quanto você quer juntar."; return; }
    err.textContent = "";
    button.disabled = true;
    try {
        const cur = savingsGoalEditing ? goalById(savingsGoalEditing) : null;
        const fields = { name, target_amount: target, target_date: $("goalDate").value || null };
        if (cur) await putGoal(cur, fields);
        else {
            const d = await api("/api/admin/savings-goals", { method: "POST", body: JSON.stringify({ ...fields, done_on: null }) });
            if (d.row) costsData.goals = costsData.goals.concat(d.row);
        }
        closeSavingsGoalForm();
        renderCosts();
    } catch (ex) { err.textContent = ex.message; }
    finally { button.disabled = false; }
}
async function deleteGoal() {
    const g = savingsGoalEditing ? goalById(savingsGoalEditing) : null;
    if (!g) return;
    const saved = goalSaved(g.id);
    if (!confirm(`Apagar o objetivo "${g.name}"?${saved ? ` Os ${money(saved)} guardados para ele continuam como guardado, sem objetivo.` : ""}`)) return;
    try {
        await api("/api/admin/savings-goals/" + encodeURIComponent(g.id), { method: "DELETE" });
        costsData.goals = costsData.goals.filter(x => String(x.id) !== String(g.id));
        costsData.withdrawals = costsData.withdrawals.map(w => String(w.goal_id) === String(g.id) ? { ...w, goal_id: null } : w);
        closeSavingsGoalForm();
        renderCosts();
    } catch (ex) { $("goalError").textContent = ex.message; }
}
async function finishGoal(id) {
    const g = goalById(id);
    if (!g) return;
    const saved = goalSaved(id);
    if (!confirm(`Concluir "${g.name}"? Use quando já tiver usado o dinheiro${saved ? `: os ${money(saved)} guardados para ele saem do total guardado` : ""}. Dá para reabrir depois.`)) return;
    try { await putGoal(g, { done_on: costDay(new Date()) }); renderCosts(); }
    catch (ex) { alert(ex.message); }
}
async function reopenGoal(id) {
    const g = goalById(id);
    if (!g) return;
    try { await putGoal(g, { done_on: null }); renderCosts(); }
    catch (ex) { alert(ex.message); }
}
// "Guardar para ele": prepara a retirada "Guardado" com o objetivo escolhido.
function saveForGoal(id) {
    const kind = $("withdrawKind"), form = $("withdrawForm");
    if (!kind || !form) return;
    kind.value = "guardado";
    fillWithdrawGoals(String(id));
    form.scrollIntoView({ block: "center", behavior: "smooth" });
    $("withdrawAmount").focus({ preventScroll: true });
}

(function () {
    const on = (id, ev, fn) => { const el = $(id); if (el) el.addEventListener(ev, fn); };
    on("productCostPrice", "input", updateProductCostHint);
    on("productPrice", "input", updateProductCostHint);
    on("productSalePrice", "input", updateProductCostHint);
    on("profitPrev", "click", () => { const n0 = new Date(), p = profitMonth || { y: n0.getFullYear(), m: n0.getMonth() }; profitMonth = p.m ? { y: p.y, m: p.m - 1 } : { y: p.y - 1, m: 11 }; renderCosts(); });
    on("profitNext", "click", () => { const now = new Date(), p = profitMonth || { y: now.getFullYear(), m: now.getMonth() }; if (p.y === now.getFullYear() && p.m === now.getMonth()) return; profitMonth = p.m === 11 ? { y: p.y + 1, m: 0 } : { y: p.y, m: p.m + 1 }; renderCosts(); });
    on("restockNew", "click", () => openRestockForm(null));
    on("restockAddItem", "click", () => { addRestockRow(); const rows = document.querySelectorAll("#restockItems .ri-select"); if (rows.length) rows[rows.length - 1].focus(); });
    on("restockCancel", "click", closeRestockForm);
    on("restockDelete", "click", deleteRestock);
    on("restockForm", "submit", saveRestock);
    ["restockDiscount", "restockFreight"].forEach(id => on(id, "input", updateRestockPreview));
    document.querySelectorAll(".restock-status [data-status]").forEach(b => b.addEventListener("click", () => setRestockStatus(b.dataset.status)));
    on("saleCostForm", "submit", saveSaleCost);
    on("opexForm", "submit", saveOpex);
    // O exemplo da observação acompanha o "Pago com" (na reserva: bolsa danificada, sacola rasgada, conserto).
    on("opexPaidFrom", "change", () => {
        const desc = $("opexDescription");
        if (desc) desc.placeholder = $("opexPaidFrom").value === "reserva" ? "Ex.: bolsa danificada, sacola rasgada, conserto" : $("opexPaidFrom").value === "marketing" ? "Ex.: 3 bolsas para influenciadoras" : "Ex.: contador de dezembro";
    });
    on("withdrawForm", "submit", saveWithdrawal);
    on("balanceForm", "submit", saveBalances);
    on("balanceCancel", "click", cancelBalances);
    on("withdrawKind", "change", () => fillWithdrawGoals());
    on("goalNew", "click", () => openSavingsGoalForm(null));
    on("goalCancel", "click", closeSavingsGoalForm);
    on("goalDelete", "click", deleteGoal);
    on("goalForm", "submit", saveGoal);
    if (window.registerClickActions) window.registerClickActions({
        retryCosts: () => { costsData.loaded = false; renderCosts(); loadCosts(); },
        editRestock: id => openRestockForm(id),
        markRestockBought: id => openRestockForm(id, { status: "bought", message: "Confira as cores, as quantidades que chegaram, o desconto e o frete. Ao salvar, o painel dá entrada no estoque da Olist e do site." }),
        receiveRestock: id => receiveRestock(id),
        retryRestock: id => { if (confirm("Tentar de novo as bolsas que deram erro? Se alguma entrada foi interrompida, confira antes o estoque dela na Olist, para não entrar duas vezes.")) receiveRestock(id, true); },
        toggleRestockAll: () => { restockShowAll = !restockShowAll; renderRestockList(); },
        deleteOpex,
        deleteWithdrawal,
        editBalances,
        editGoal: id => openSavingsGoalForm(id),
        finishGoal,
        reopenGoal,
        saveForGoal
    });
})();
