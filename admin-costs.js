/* =====================================================
   CUSTOS DA MONTÊ NO PAINEL — Visão geral e Produtos.
   · Produtos: preço de custo (o que a loja paga ao fornecedor), só no painel.
   · Lucro real do mês: faturamento − taxas − frete repassado − custo das bolsas vendidas
     − custos operacionais (contas em profit-calc.js).
   · Reposição: as bolsas que vou comprar do fornecedor, com desconto, frete e kit de
     embalagem; mostra o custo real de cada bolsa.
   · Custos operacionais: tecidos, linha, motoboy, impostos, outros.
   · Retiradas: o que sai do lucro para reinvestir ou para guardar (não é custo).
   Usa as funções do admin.js ($, api, money, moneyHtml, esc, setHTML, products, dashSales).
===================================================== */
let costsData = { loaded: false, error: "", productCosts: {}, restocks: [], operating: [], withdrawals: [] };
let profitMonth = null;
let profitLast = null; // conta do Lucro real do mês na tela (as Retiradas mostram o destino dela)
let restockEditing = null;
let restockStatus = "planned";
let restockShowAll = false;

const costDay = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const costDayBr = v => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || "")); return m ? `${m[3]}/${m[2]}/${m[1]}` : "—"; };
const moneyInput = v => Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const costPct = v => (v * 100).toLocaleString("pt-BR", { maximumFractionDigits: Math.abs(v) < 0.1 ? 1 : 0 }) + "%";
const capFirst = t => t.charAt(0).toUpperCase() + t.slice(1);
// Quanto do lucro do mês ainda não teve destino (negativo: saiu mais que o lucro). Prejuízo não se divide.
const profitLeft = r => Math.round((Math.max(r.profit, 0) - r.withdrawn) * 100) / 100;

async function loadCosts() {
    try {
        const d = await api("/api/admin/costs");
        const map = {};
        (d.product_costs || []).forEach(r => { map[r.product_id] = Number(r.cost_price); });
        costsData = { loaded: true, error: "", productCosts: map, restocks: d.restocks || [], operating: d.operating_costs || [], withdrawals: d.withdrawals || [] };
    } catch (e) {
        costsData = { ...costsData, loaded: true, error: e.message };
    }
    if (typeof renderProducts === "function" && $("productsGrid") && Array.isArray(products) && products.length) renderProducts();
    renderCosts();
}

function renderCosts() {
    renderProfit();
    renderRestockList();
    renderOpex();
    renderWithdrawals();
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
    hint.textContent = `Margem: ${money(m)} por peça (${Math.round(m / price * 100)}% do preço${sale ? " promocional" : ""}). Desconto, frete e kit de embalagem entram pela Reposição.`;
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
        return { day: ProfitCalc.dayKey(s.time), total: Number(s.total || 0), net, estimated: !s.txs && !!(s.pay && s.pay.estimated && s.pay.fee > 0), freight, hasItems: s.hasItems !== false, items };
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
    const resolver = ProfitCalc.costResolver({ productCosts: costsData.productCosts, restocks: costsData.restocks });
    const r = ProfitCalc.profitReport({ sales, operatingCosts: costsData.operating, restocks: costsData.restocks, withdrawals: costsData.withdrawals, resolver, from: range.from, to: range.to });
    profitLast = { key: range.key, report: r };
    const estimated = sales.some(s => s.day >= range.from && s.day <= range.to && s.estimated);
    const bar = v => r.revenue > 0 ? `<span class="pl-bar"><i data-w="${Math.min(100, Math.max(0, v / r.revenue * 100)).toFixed(2)}"></i></span>` : "";
    const line = (cls, name, sub, value, sign) => `<li class="profit-line ${cls}"><div class="pl-text"><span class="pl-name">${esc(name)}</span>${sub ? `<small>${esc(sub)}</small>` : ""}</div><b class="pl-value">${sign}${moneyHtml(value)}</b>${cls === "is-total" ? "" : bar(value)}</li>`;
    const cats = Object.entries(r.opexByCategory).filter(([, v]) => v > 0).map(([k, v]) => `${ProfitCalc.OPERATING_CATEGORIES[k]} ${money(v)}`).join(" · ");
    const lines = [
        line("is-plus", "Faturamento", `site + Olist · ${fmtInt(r.sales)} ${plural(r.sales, "venda", "vendas")}`, r.revenue, ""),
        line("is-minus", "Taxas das maquininhas e do site", estimated ? "o que a InfinitePay desconta (estimado onde não há relatório)" : "o que a InfinitePay desconta de cada venda", r.fees, "− "),
        r.freight > 0 ? line("is-minus", "Frete dos Correios", "cobrado das clientes do site e pago na etiqueta", r.freight, "− ") : "",
        line("is-minus", "Custo das bolsas vendidas", r.pieces ? `${fmtInt(r.piecesCosted)} de ${fmtInt(r.pieces)} ${plural(r.pieces, "peça", "peças")} com custo · com desconto, frete e kit` : "nenhuma peça vendida", r.cogs, "− "),
        line("is-minus", "Custos operacionais", cats || "nenhum custo lançado no mês", r.opex, "− "),
        line("is-total", "Lucro real", r.margin === null ? "" : `margem de ${costPct(r.margin)} do faturamento`, r.profit, "")
    ].join("");
    const notes = [];
    if (r.missing.length) {
        const n = r.missing.reduce((t, x) => t + x.qty, 0);
        const names = r.missing.slice(0, 4).map(x => `${x.name}${x.qty > 1 ? ` (${x.qty})` : ""}`).join(", ") + (r.missing.length > 4 ? ` e mais ${r.missing.length - 4}` : "");
        notes.push(`<p class="profit-note is-alert"><strong>${fmtInt(n)} ${plural(n, "peça vendida está", "peças vendidas estão")} sem preço de custo</strong> e não ${plural(n, "entrou", "entraram")} no custo: ${esc(names)}. O lucro real fica maior do que é até você cadastrar. <button type="button" class="link-button" data-click="goTo" data-args='["products"]'>Cadastrar em Produtos</button></p>`);
    }
    if (r.salesNoItems) notes.push(`<p class="profit-note">${fmtInt(r.salesNoItems)} ${plural(r.salesNoItems, "venda está", "vendas estão")} sem as peças (da Olist ainda importando, ou cobrança da InfinitePay sem venda registrada): o custo das bolsas ${plural(r.salesNoItems, "dela", "delas")} não entrou.</p>`);
    if (r.restockBought || r.restockPlanned) {
        const parts = [];
        if (r.restockBought) parts.push(`Reposição comprada em ${month}: <strong>${esc(money(r.restockBought))}</strong>. Ela não sai do lucro de uma vez: cada bolsa vira custo quando é vendida.`);
        if (r.restockPlanned) parts.push(`Para comprar (reposição planejada): <strong>${esc(money(r.restockPlanned))}</strong>.`);
        notes.push(`<p class="profit-note">${parts.join(" ")}</p>`);
    }
    if (r.withdrawn) {
        const k = r.withdrawnByKind;
        const parts = [k.reinvestimento ? `<strong>${esc(money(k.reinvestimento))}</strong> para reinvestir` : "", k.guardado ? `<strong>${esc(money(k.guardado))}</strong> guardados` : ""].filter(Boolean).join(" e ");
        const left = profitLeft(r);
        notes.push(`<p class="profit-note">Retiradas em ${esc(month)}: ${parts}. ${left >= 0 ? `Ainda sem destino: <strong>${esc(money(left))}</strong>.` : r.profit > 0 ? `Saiu <strong>${esc(money(-left))}</strong> a mais que o lucro do mês.` : "Como o mês está sem lucro, elas saíram do caixa da loja."}</p>`);
    }
    setHTML(box, `<div class="profit-figure"><span class="profit-label">Lucro real de ${esc(month)}${isCurrent ? " até hoje" : ""}</span><strong class="profit-value${r.profit < 0 ? " is-neg" : ""}">${moneyHtml(r.profit)}</strong><span class="profit-margin">${r.margin === null ? "sem vendas no mês" : `margem de ${esc(costPct(r.margin))} sobre ${esc(money(r.revenue))} de faturamento`}</span></div>
<ul class="profit-lines">${lines}</ul>${notes.length ? `<div class="profit-notes">${notes.join("")}</div>` : ""}`);
    box.querySelectorAll("[data-w]").forEach(el => { el.style.width = Number(el.dataset.w) + "%"; });
}

/* ---------- Reposição ---------- */
function restockSorted() {
    return costsData.restocks.slice().sort((a, b) =>
        (a.status === b.status ? 0 : a.status === "planned" ? -1 : 1) ||
        (a.purchased_on < b.purchased_on ? 1 : a.purchased_on > b.purchased_on ? -1 : 0) || Number(b.id) - Number(a.id));
}
function restockTable(s) {
    const items = s.items.filter(i => i.quantity);
    const parts = i => [`fornecedor ${money(i.unit_cost)}`, i.discountUnit ? `desconto − ${money(i.discountUnit)}` : "", i.freightUnit ? `frete + ${money(i.freightUnit)}` : "", i.kitUnit ? `kit + ${money(i.kitUnit)}` : ""].filter(Boolean).join(" · ");
    const rows = `<ul class="cost-rows">${items.map(i => `<li class="cost-row"><span class="cost-row-title">${esc(i.name || "—")} <small>× ${fmtInt(i.quantity)}</small></span><b class="cost-row-value">${esc(money(i.realUnit))}</b><span class="cost-row-sub">${esc(parts(i))}</span></li>`).join("")}</ul>`;
    return `${rows}<div class="table-wrap cost-wide"><table class="table restock-real"><thead><tr><th>Bolsa</th><th>Qtd.</th><th>Fornecedor</th><th>Desconto</th><th>Frete</th><th>Kit</th><th>Custo real</th></tr></thead><tbody>${items.map(i => `<tr><td>${esc(i.name || "—")}</td><td>${fmtInt(i.quantity)}</td><td>${esc(money(i.unit_cost))}</td><td>${i.discountUnit ? "− " + esc(money(i.discountUnit)) : "—"}</td><td>${i.freightUnit ? "+ " + esc(money(i.freightUnit)) : "—"}</td><td>${i.kitUnit ? "+ " + esc(money(i.kitUnit)) : "—"}</td><td><strong>${esc(money(i.realUnit))}</strong></td></tr>`).join("")}</tbody></table></div>`;
}
function renderRestockList() {
    const box = $("restockList"), add = $("restockNew");
    if (!box) return;
    if (add) add.hidden = !!restockEditing || !costsData.loaded || !!costsData.error;
    if (!costsData.loaded || costsData.error) { setHTML(box, ""); return; }
    const list = restockSorted();
    if (!list.length) {
        setHTML(box, restockEditing ? "" : '<div class="goal-empty"><p><strong>Nenhuma reposição ainda.</strong> Clique em Nova reposição e coloque as bolsas que vai comprar do fornecedor.</p></div>');
        return;
    }
    const shown = restockShowAll ? list : list.slice(0, 6);
    const cards = shown.map(r => {
        const s = ProfitCalc.restockSummary(r), planned = r.status === "planned";
        const parts = [`bolsas ${money(s.subtotal)}`];
        if (s.discount) parts.push(`desconto − ${money(s.discount)}`);
        if (s.freight) parts.push(`frete + ${money(s.freight)}`);
        if (s.kit) parts.push(`kit + ${money(s.kit)}`);
        return `<article class="restock-card${planned ? " is-planned" : ""}">
<div class="restock-card-head"><div class="restock-card-title"><strong>${esc(costDayBr(r.purchased_on))}${r.supplier ? " · " + esc(r.supplier) : ""}</strong><span class="chip${planned ? " chip-presale" : ""}">${planned ? "Vou comprar" : "Comprada"}</span></div>
<div class="restock-card-total"><span>${moneyHtml(s.total)}</span><small>${fmtInt(s.pieces)} ${plural(s.pieces, "peça", "peças")}</small></div></div>
<p class="restock-card-sub">${esc(parts.join(" · "))}${r.notes ? ` · ${esc(r.notes)}` : ""}</p>
<details class="help-more"><summary>Custo real de cada bolsa</summary>${restockTable(s)}</details>
<div class="restock-card-actions"><button type="button" class="secondary small-button" data-click="editRestock" data-args="${esc(JSON.stringify([String(r.id)]))}">Editar</button>${planned ? `<button type="button" class="small-button" data-click="markRestockBought" data-args="${esc(JSON.stringify([String(r.id)]))}">Marcar como comprada</button>` : ""}</div>
</article>`;
    }).join("");
    const more = list.length > 6 ? `<button type="button" class="link-button restock-more" data-click="toggleRestockAll">${restockShowAll ? "Mostrar menos" : `Ver todas as reposições (${fmtInt(list.length)})`}</button>` : "";
    setHTML(box, cards + more);
}

function productsForRestock() {
    return (Array.isArray(products) ? products : []).slice().sort((a, b) => (a.active === b.active ? 0 : a.active ? -1 : 1) || String(a.name).localeCompare(String(b.name), "pt-BR"));
}
function setRestockStatus(status) {
    restockStatus = status === "bought" ? "bought" : "planned";
    document.querySelectorAll(".restock-status [data-status]").forEach(b => {
        const on = b.dataset.status === restockStatus;
        b.classList.toggle("active", on);
        b.setAttribute("aria-pressed", on ? "true" : "false");
    });
}
function restockField(cls, label, input) {
    const l = document.createElement("label");
    l.className = cls;
    const span = document.createElement("span");
    span.textContent = label;
    l.append(span, input);
    return l;
}
function addRestockRow(item = {}) {
    const list = $("restockItems");
    if (!list) return;
    const row = document.createElement("div");
    row.className = "restock-item";
    const sel = document.createElement("select");
    sel.className = "ri-select";
    sel.add(new Option("Escolha a bolsa…", ""));
    productsForRestock().forEach(p => sel.add(new Option(p.name + (p.active ? "" : " (inativa)"), String(p.id))));
    sel.add(new Option("Outra bolsa (fora do catálogo)", "__other"));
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
    const nameField = restockField("ri-name", "Nome", name);
    row.append(restockField("ri-product", "Bolsa", sel), nameField, restockField("ri-qty", "Qtd.", qty), restockField("ri-cost", "Preço de custo (R$)", cost), total, remove);
    const known = item.product_id && productsForRestock().some(p => String(p.id) === String(item.product_id));
    if (known) sel.value = String(item.product_id);
    else if (item.name) { sel.value = "__other"; name.value = item.name; }
    nameField.hidden = sel.value !== "__other";
    sel.addEventListener("change", () => {
        nameField.hidden = sel.value !== "__other";
        if (sel.value === "__other") name.focus();
        else if (sel.value && (!cost.value || cost.dataset.auto === "1")) {
            const c = productCostOf(sel.value);
            cost.value = c === null ? "" : moneyInput(c);
            cost.dataset.auto = c === null ? "" : "1";
        }
        updateRestockPreview();
    });
    cost.addEventListener("input", () => { cost.dataset.auto = ""; updateRestockPreview(); });
    [qty, name].forEach(el => el.addEventListener("input", updateRestockPreview));
    remove.addEventListener("click", () => {
        row.remove();
        if (!list.querySelector(".restock-item")) addRestockRow();
        updateRestockPreview();
    });
    list.append(row);
}
// Lê o formulário. strict: para salvar (diz o que falta); sem strict: para a prévia (ignora o incompleto).
function readRestockForm(strict) {
    const rows = [...document.querySelectorAll("#restockItems .restock-item")];
    const items = [];
    let skipped = 0;
    for (const [i, row] of rows.entries()) {
        const sel = row.querySelector(".ri-select").value;
        const p = sel && sel !== "__other" ? productsForRestock().find(x => String(x.id) === sel) : null;
        const name = p ? p.name : sel === "__other" ? row.querySelector(".ri-name-input").value.trim() : "";
        const rawCost = row.querySelector(".ri-cost-input").value.trim();
        const cost = ProfitCalc.parseMoney(rawCost), q = Number(row.querySelector(".ri-qty-input").value);
        const line = row.querySelector(".ri-total");
        if (line) line.textContent = cost !== null && q > 0 ? money(cost * q) : "";
        if (!sel && !rawCost) continue;
        if (!name) { if (strict) return { error: `Linha ${i + 1}: escolha a bolsa ou escreva o nome.` }; skipped++; continue; }
        if (!Number.isInteger(q) || q < 1 || q > 999) { if (strict) return { error: `${name}: quantidade de 1 a 999.` }; skipped++; continue; }
        if (cost === null) { if (strict) return { error: `${name}: informe o preço de custo.` }; skipped++; continue; }
        items.push({ product_id: p ? p.id : null, name, quantity: q, unit_cost: cost });
    }
    if (strict && !items.length) return { error: "Coloque pelo menos uma bolsa na reposição." };
    const subtotal = ProfitCalc.restockSummary({ items }).subtotal;
    const disc = ProfitCalc.discountFromInput($("restockDiscount").value, subtotal);
    if (disc.error && strict) return { error: disc.error };
    const extra = (id, label) => {
        const raw = $(id).value.trim();
        if (!raw) return 0;
        const v = ProfitCalc.parseMoney(raw);
        if (v === null && strict) throw new Error(`${label} inválido.`);
        return v || 0;
    };
    let freight, kit;
    try { freight = extra("restockFreight", "Frete"); kit = extra("restockKit", "Valor do kit de embalagem"); }
    catch (e) { return { error: e.message }; }
    if (strict && !$("restockDate").value) return { error: "Informe a data da compra." };
    return {
        value: {
            purchased_on: $("restockDate").value, status: restockStatus, supplier: $("restockSupplier").value.trim(), items,
            discount: disc.error ? 0 : disc.value, freight, kit_unit_cost: kit, notes: $("restockNotes").value.trim()
        },
        percent: disc.percent,
        skipped
    };
}
function updateRestockPreview() {
    const box = $("restockPreview");
    if (!box) return;
    const r = readRestockForm(false), v = r.value;
    if (!v || !v.items.length) { setHTML(box, '<p class="field-help">Escolha as bolsas e o preço de custo para ver o total da compra e o custo real de cada bolsa.</p>'); return; }
    const pending = r.skipped ? `<p class="field-help restock-pending">${fmtInt(r.skipped)} ${plural(r.skipped, "bolsa ainda sem preço de custo ou quantidade: ela não entrou na conta.", "bolsas ainda sem preço de custo ou quantidade: elas não entraram na conta.")}</p>` : "";
    const s = ProfitCalc.restockSummary(v);
    const row = (label, value, sign = "", cls = "") => `<div class="${cls}"><span>${esc(label)}</span><b>${sign}${moneyHtml(value)}</b></div>`;
    setHTML(box, `<div class="restock-sum">${row(`Bolsas (${fmtInt(s.pieces)} ${plural(s.pieces, "peça", "peças")})`, s.subtotal)}${s.discount ? row(`Desconto${r.percent !== undefined ? ` (${r.percent.toLocaleString("pt-BR")}%)` : ""}`, s.discount, "− ") : ""}${s.freight ? row("Frete", s.freight, "+ ") : ""}${s.kit ? row(`Kit de embalagem (${fmtInt(s.pieces)} × ${money(s.kitUnit)})`, s.kit, "+ ") : ""}${row("Total da compra", s.total, "", "is-total")}</div>${pending}
<h3 class="restock-subtitle">Custo real de cada bolsa</h3>${restockTable(s)}`);
}
function openRestockForm(id, opts = {}) {
    const form = $("restockForm");
    if (!form) return;
    const r = id ? costsData.restocks.find(x => String(x.id) === String(id)) : null;
    restockEditing = r ? String(r.id) : "new";
    form.hidden = false;
    $("restockDate").value = opts.today || !r ? costDay(new Date()) : r.purchased_on;
    $("restockSupplier").value = r ? r.supplier || "" : "";
    setRestockStatus(opts.status || (r ? r.status : "planned"));
    $("restockItems").replaceChildren();
    (r && r.items.length ? r.items : [{}]).forEach(addRestockRow);
    const lastKit = ProfitCalc.costResolver({ restocks: costsData.restocks }).kitUnit;
    $("restockDiscount").value = r && Number(r.discount) ? moneyInput(r.discount) : "";
    $("restockFreight").value = r && Number(r.freight) ? moneyInput(r.freight) : "";
    $("restockKit").value = r ? (Number(r.kit_unit_cost) ? moneyInput(r.kit_unit_cost) : "") : (lastKit ? moneyInput(lastKit) : "");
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
        if (d.row) costsData.restocks = costsData.restocks.filter(x => String(x.id) !== String(d.row.id)).concat(d.row);
        closeRestockForm();
        renderCosts();
    } catch (ex) { err.textContent = ex.message; }
    finally { button.disabled = false; }
}
async function deleteRestock() {
    if (!restockEditing || restockEditing === "new") return;
    if (!confirm("Apagar esta reposição? O custo das bolsas dela deixa de entrar no lucro.")) return;
    try {
        await api("/api/admin/restocks/" + encodeURIComponent(restockEditing), { method: "DELETE" });
        costsData.restocks = costsData.restocks.filter(x => String(x.id) !== String(restockEditing));
        closeRestockForm();
        renderCosts();
    } catch (ex) { $("restockError").textContent = ex.message; }
}

/* ---------- Custos operacionais ---------- */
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
    const byCat = {};
    let total = 0;
    list.forEach(o => { byCat[o.category] = (byCat[o.category] || 0) + Number(o.amount); total += Number(o.amount); });
    const chips = Object.keys(ProfitCalc.OPERATING_CATEGORIES).filter(k => byCat[k]).map(k => `<span class="opex-chip"><span>${esc(ProfitCalc.OPERATING_CATEGORIES[k])}</span><b>${esc(money(byCat[k]))}</b></span>`).join("");
    setHTML(box, `<div class="opex-summary"><div class="opex-total"><span>Total de ${esc(month)}</span><strong>${moneyHtml(total)}</strong></div><div class="opex-chips">${chips}</div></div>
<ul class="cost-rows">${list.map(o => {
        const cat = ProfitCalc.OPERATING_CATEGORIES[o.category] || "Outros";
        return `<li class="cost-row"><span class="cost-row-title">${esc(o.description || cat)}</span><b class="cost-row-value">${esc(money(o.amount))}</b><span class="cost-row-sub">${esc(costDayBr(o.spent_on))}${o.description ? ` · ${esc(cat)}` : ""}</span><button type="button" class="secondary small-button" data-click="deleteOpex" data-args="${esc(JSON.stringify([String(o.id)]))}" aria-label="${esc(`Apagar o custo de ${money(o.amount)} de ${costDayBr(o.spent_on)}`)}">Apagar</button></li>`;
    }).join("")}</ul>
<div class="table-wrap cost-wide"><table class="table opex-table"><thead><tr><th>Data</th><th>Tipo</th><th>Descrição</th><th>Valor</th><th></th></tr></thead><tbody>${list.map(o => `<tr><td>${esc(costDayBr(o.spent_on))}</td><td>${esc(ProfitCalc.OPERATING_CATEGORIES[o.category] || "Outros")}</td><td>${esc(o.description || "—")}</td><td>${esc(money(o.amount))}</td><td><button type="button" class="secondary small-button" data-click="deleteOpex" data-args="${esc(JSON.stringify([String(o.id)]))}" aria-label="${esc(`Apagar o custo de ${money(o.amount)} de ${costDayBr(o.spent_on)}`)}">Apagar</button></td></tr>`).join("")}</tbody></table></div>`);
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
        const d = await api("/api/admin/operating-costs", { method: "POST", body: JSON.stringify({ spent_on: $("opexDate").value, category: $("opexCategory").value, description: $("opexDescription").value.trim(), amount }) });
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
    if (!o || !confirm(`Apagar o custo de ${money(o.amount)} (${ProfitCalc.OPERATING_CATEGORIES[o.category] || "Outros"}) de ${costDayBr(o.spent_on)}?`)) return;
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
    if (!ready) { setHTML(box, ""); if (split) setHTML(split, ""); return; }
    const now = new Date(), pm = profitMonth || { y: now.getFullYear(), m: now.getMonth() };
    const range = ProfitCalc.monthRange(pm.y, pm.m);
    const month = new Date(pm.y, pm.m, 1).toLocaleDateString("pt-BR", { month: "long" });
    const date = $("withdrawDate");
    if (date && !date.value) date.value = costDay(now);
    const r = profitLast && profitLast.key === range.key ? profitLast.report : null;
    if (split && r) {
        const k = r.withdrawnByKind, base = Math.max(r.profit, r.withdrawn, 0);
        const seg = (cls, v) => base > 0 && v > 0 ? `<i class="${cls}" data-w="${Math.min(100, v / base * 100).toFixed(2)}"></i>` : "";
        const item = (cls, name, v) => `<li class="wd-item ${cls}"><span class="wd-dot"></span><span class="wd-name">${esc(name)}</span><b>${moneyHtml(v)}</b></li>`;
        const left = profitLeft(r);
        let note = "";
        if (r.profit <= 0 && r.withdrawn) note = `<p class="field-help is-alert">Sem lucro em ${esc(month)} até agora: as retiradas saíram do caixa da loja.</p>`;
        else if (left < 0) note = `<p class="field-help is-alert">Saiu ${esc(money(-left))} a mais que o lucro real de ${esc(month)}.</p>`;
        setHTML(split, `<div class="wd-split"><div class="wd-head"><span>Lucro real de ${esc(month)}</span><strong>${moneyHtml(r.profit)}</strong></div>
<span class="wd-bar">${seg("is-reinvest", k.reinvestimento)}${seg("is-saved", k.guardado)}</span>
<ul class="wd-items">${item("is-reinvest", "Reinvestimento", k.reinvestimento)}${item("is-saved", "Guardado", k.guardado)}${item("is-left", left < 0 ? "Acima do lucro" : "Ainda sem destino", Math.abs(left))}</ul>${note}</div>`);
        split.querySelectorAll("[data-w]").forEach(el => { el.style.width = Number(el.dataset.w) + "%"; });
    } else if (split) setHTML(split, "");
    const list = costsData.withdrawals.filter(w => w.taken_on >= range.from && w.taken_on <= range.to)
        .sort((a, b) => (a.taken_on < b.taken_on ? 1 : a.taken_on > b.taken_on ? -1 : 0) || Number(b.id) - Number(a.id));
    if (!list.length) { setHTML(box, `<p class="field-help opex-empty">Nenhuma retirada lançada em ${esc(month)} de ${pm.y}.</p>`); return; }
    const kind = w => ProfitCalc.WITHDRAWAL_KINDS[w.kind] || "Retirada";
    const del = w => `<button type="button" class="secondary small-button" data-click="deleteWithdrawal" data-args="${esc(JSON.stringify([String(w.id)]))}" aria-label="${esc(`Apagar a retirada de ${money(w.amount)} de ${costDayBr(w.taken_on)}`)}">Apagar</button>`;
    setHTML(box, `<ul class="cost-rows">${list.map(w => `<li class="cost-row"><span class="cost-row-title">${esc(w.description || kind(w))}</span><b class="cost-row-value">${esc(money(w.amount))}</b><span class="cost-row-sub">${esc(costDayBr(w.taken_on))}${w.description ? ` · ${esc(kind(w))}` : ""}</span>${del(w)}</li>`).join("")}</ul>
<div class="table-wrap cost-wide"><table class="table opex-table"><thead><tr><th>Data</th><th>Para onde vai</th><th>Descrição</th><th>Valor</th><th></th></tr></thead><tbody>${list.map(w => `<tr><td>${esc(costDayBr(w.taken_on))}</td><td>${esc(kind(w))}</td><td>${esc(w.description || "—")}</td><td>${esc(money(w.amount))}</td><td>${del(w)}</td></tr>`).join("")}</tbody></table></div>`);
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
        const d = await api("/api/admin/withdrawals", { method: "POST", body: JSON.stringify({ taken_on: $("withdrawDate").value, kind: $("withdrawKind").value, description: $("withdrawDescription").value.trim(), amount }) });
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
    if (!w || !confirm(`Apagar a retirada de ${money(w.amount)} (${ProfitCalc.WITHDRAWAL_KINDS[w.kind] || "Retirada"}) de ${costDayBr(w.taken_on)}?`)) return;
    try {
        await api("/api/admin/withdrawals/" + encodeURIComponent(id), { method: "DELETE" });
        costsData.withdrawals = costsData.withdrawals.filter(x => String(x.id) !== String(id));
        renderCosts();
    } catch (ex) { $("withdrawError").textContent = ex.message; }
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
    ["restockDiscount", "restockFreight", "restockKit"].forEach(id => on(id, "input", updateRestockPreview));
    document.querySelectorAll(".restock-status [data-status]").forEach(b => b.addEventListener("click", () => setRestockStatus(b.dataset.status)));
    on("opexForm", "submit", saveOpex);
    on("withdrawForm", "submit", saveWithdrawal);
    if (window.registerClickActions) window.registerClickActions({
        retryCosts: () => { costsData.loaded = false; renderCosts(); loadCosts(); },
        editRestock: id => openRestockForm(id),
        markRestockBought: id => openRestockForm(id, { status: "bought", today: true, message: "Confira a data, o desconto e o frete que você pagou e salve." }),
        toggleRestockAll: () => { restockShowAll = !restockShowAll; renderRestockList(); },
        deleteOpex,
        deleteWithdrawal
    });
})();
