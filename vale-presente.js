/* Página do vale-presente de Natal: escolha do valor, dados e pagamento pela InfinitePay.
   Na volta do pagamento (?pedido=VP-...), mostra a confirmação e, com o vale pago, o cartão e o
   botão para baixar o PDF (e enviar pelo WhatsApp ou e-mail). O mesmo PDF vai anexo no e-mail
   de confirmação de quem comprou. */
(function () {
  "use strict";

  const $ = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const orderNsu = params.get("pedido") || "";
  const form = $("giftForm");
  const payButton = $("payButton");
  const formError = $("formError");
  const money = value => "R$ " + Number(value || 0).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
  const moneyCents = value => "R$ " + Number(value || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const WHATSAPP = "(85) 99216-3305";
  const AMOUNTS = ["250", "350", "450", "550", "650"];
  const CHECKOUT_TIMEOUT_MS = 30000;

  function selectedAmount() {
    const checked = form.querySelector('input[name="amount"]:checked');
    return checked ? Number(checked.value) : 0;
  }

  // Selo "em confirmação" (bolinha pulsando) antes do texto, sem innerHTML.
  function setPending(el, text) {
    const dot = document.createElement("span");
    dot.className = "dot";
    dot.setAttribute("aria-hidden", "true");
    el.replaceChildren(dot, document.createTextNode(text));
  }

  function firstName(value) {
    return String(value || "").trim().split(/\s+/)[0] || "";
  }

  /* Prévia do cartão */
  function updateCard() {
    const amount = selectedAmount();
    const amountEl = $("cardAmount");
    amountEl.textContent = moneyCents(amount);
    amountEl.classList.remove("bump");
    void amountEl.offsetWidth;
    amountEl.classList.add("bump");
    setTimeout(() => amountEl.classList.remove("bump"), 350);
    if (!paying) payButton.textContent = "PAGAR " + money(amount);
    $("summaryAmount").textContent = moneyCents(amount);
    const name = firstName($("recipientName").value);
    $("cardTo").textContent = name ? "para " + name : "para alguém especial";
    // Código como o servidor gera (backend/gift-cards.js): valor + "-" + 5 letras e números.
    $("cardCode").textContent = amount + "-•••••";
  }

  /* WhatsApp: (85) 99999-9999 enquanto digita */
  function maskPhone(value) {
    let d = String(value || "").replace(/\D/g, "");
    // Colado ou preenchido pelo celular com o +55 do Brasil: fica só DDD + número.
    if (d.length === 13 && d.startsWith("55")) d = d.slice(2);
    d = d.replace(/^0+/, "").slice(0, 11);
    if (d.length <= 2) return d ? "(" + d : "";
    if (d.length <= 7) return "(" + d.slice(0, 2) + ") " + d.slice(2);
    return "(" + d.slice(0, 2) + ") " + d.slice(2, 7) + "-" + d.slice(7);
  }

  const fieldIds = ["recipientName", "message", "buyerName", "buyerEmail", "buyerPhone"];

  function fieldMsg(id) {
    return $(id).closest(".field").querySelector(".field-msg");
  }

  function clearFieldError(id) {
    $(id).closest(".field").classList.remove("invalid");
    $(id).removeAttribute("aria-invalid");
    const msg = fieldMsg(id);
    msg.hidden = true;
    msg.textContent = "";
  }

  function markField(id, message) {
    $(id).closest(".field").classList.add("invalid");
    $(id).setAttribute("aria-invalid", "true");
    const msg = fieldMsg(id);
    msg.textContent = message;
    msg.hidden = false;
  }

  function clearErrors() {
    formError.hidden = true;
    formError.textContent = "";
    fieldIds.forEach(clearFieldError);
  }

  // Erro de um campo aparece embaixo dele (no celular, um aviso só perto do botão ficava fora da tela).
  function showError(message, field) {
    const text = message || "Não foi possível abrir o pagamento agora. Tente de novo.";
    if (field && fieldIds.includes(field)) {
      markField(field, text);
      $(field).focus({ preventScroll: true });
      $(field).closest(".field").scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    formError.textContent = text;
    formError.hidden = false;
    const target = field === "amount" ? form.querySelector(".amounts") : formError;
    target.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  let paying = false;

  function setPaying(on) {
    paying = on;
    payButton.disabled = on;
    payButton.setAttribute("aria-busy", on ? "true" : "false");
    payButton.textContent = on ? "ABRINDO O PAGAMENTO…" : "PAGAR " + money(selectedAmount());
  }

  // Conferência rápida no navegador (o servidor confere de novo).
  const isEmail = v => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
  const checks = {
    recipientName: v => v.trim().length < 2 ? "Informe o nome de quem vai ganhar." : "",
    buyerName: v => v.trim().length < 2 ? "Informe o seu nome." : "",
    buyerEmail: v => !isEmail(v.trim()) ? "Confira o seu e-mail. Ex.: nome@gmail.com" : "",
    buyerPhone: v => v.replace(/\D/g, "").length !== 11 ? "Informe seu WhatsApp com DDD e 9 dígitos. Ex.: (85) 99999-9999." : ""
  };

  function localCheck() {
    if (!selectedAmount()) return ["Escolha o valor do vale-presente.", "amount"];
    for (const id of Object.keys(checks)) {
      const problem = checks[id]($(id).value);
      if (problem) return [problem, id];
    }
    return null;
  }

  async function submit(event) {
    event.preventDefault();
    if (paying) return;
    clearErrors();
    const problem = localCheck();
    if (problem) return showError(problem[0], problem[1]);
    const data = {
      amount: selectedAmount(),
      message: $("message").value.trim(),
      recipient: { name: $("recipientName").value.trim() },
      buyer: { name: $("buyerName").value.trim(), email: $("buyerEmail").value.trim(), phone: $("buyerPhone").value.trim() }
    };

    setPaying(true);
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), CHECKOUT_TIMEOUT_MS) : 0;
    try {
      const response = await fetch("/api/vale-presente/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
        signal: controller ? controller.signal : undefined
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body.success || !body.url) {
        const message = response.status === 429
          ? "Muitas tentativas seguidas. Espere um minuto e tente de novo."
          : body.message;
        throw Object.assign(new Error(message || ""), { field: body.field, fromServer: true });
      }
      // O botão fica "abrindo" até a página da InfinitePay abrir (evita dois links de pagamento).
      location.assign(body.url);
    } catch (error) {
      setPaying(false);
      if (error && error.fromServer) showError(error.message, error.field);
      else if (error && error.name === "AbortError") showError("A InfinitePay demorou para responder. Tente de novo.");
      else showError("Sem conexão agora. Confira a internet e tente de novo.");
    } finally {
      clearTimeout(timer);
    }
  }

  /* Volta do pagamento */
  let polls = 0;
  async function checkStatus() {
    polls += 1;
    const query = new URLSearchParams({ pedido: orderNsu });
    // Na primeira consulta, os dados do retorno da InfinitePay confirmam o pagamento
    // mesmo se o aviso dela ainda não chegou.
    if (polls === 1) {
      ["transaction_nsu", "slug"].forEach(key => { if (params.get(key)) query.set(key, params.get(key)); });
    }
    try {
      const response = await fetch("/api/vale-presente/status?" + query.toString(), { cache: "no-store" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body.success) throw new Error(body.message || "Vale-presente não encontrado.");
      const card = body.gift_card;
      if (card.card && card.pdf_url) {
        renderReady(card);
        return;
      }
      renderPending(card);
      if (polls < 40) setTimeout(checkStatus, polls < 10 ? 3000 : 8000);
    } catch (error) {
      if (polls < 5) { setTimeout(checkStatus, 4000); return; }
      $("kicker").textContent = "VALE-PRESENTE";
      $("title").textContent = "Não encontramos este vale.";
      $("subtitle").textContent = error.message + " Se você pagou, fale com a MONTÊ pelo WhatsApp " + WHATSAPP + ".";
    }
  }

  function renderPending(card) {
    const name = card.recipient_name || "quem você vai presentear";
    setPending($("kicker"), "PAGAMENTO EM CONFIRMAÇÃO");
    $("title").textContent = "Quase lá.";
    $("subtitle").textContent = "Assim que a InfinitePay confirmar o pagamento, o vale para " + name + " fica pronto aqui para baixar em PDF. Esta página se atualiza sozinha.";
    $("resultLabel").textContent = "VALE-PRESENTE";
    $("resultAmount").textContent = moneyCents(card.amount);
    $("resultText").textContent = "Aguardando a confirmação do pagamento.";
  }

  let shareFile = null;
  let code = "";

  function renderReady(status) {
    const card = status.card;
    const name = card.to || status.recipient_name || "quem vai ganhar";
    code = card.code || "";
    $("kicker").textContent = "PAGAMENTO CONFIRMADO";
    $("title").textContent = "Vale-presente pronto.";
    $("subtitle").textContent = "Baixe o PDF e envie para " + name + " pelo WhatsApp ou por e-mail.";

    $("cardAmount").textContent = moneyCents(card.amount);
    $("cardTo").textContent = card.to ? "para " + card.to : "";
    $("cardCode").textContent = code || "VENCIDO";
    $("cardValid").textContent = card.expires_on ? (card.expired ? "Venceu em " : "Válido até ") + card.expires_on + " · uso único" : "";
    $("cardValid").hidden = !card.expires_on;
    $("giftCard").classList.add("is-live");
    $("giftCard").hidden = false;
    $("giftCard").closest(".card-stage").hidden = false;

    if (card.message) {
      $("resultMessageText").textContent = card.message;
      $("resultFrom").textContent = card.from ? "— " + card.from : "";
      $("resultMessage").hidden = false;
    }

    $("resultBox").hidden = true;
    $("resultReady").hidden = false;
    $("pdfLink").href = status.pdf_url;
    $("copyButton").hidden = !code;
    $("resultNote").textContent = "O vale em PDF também vai para o seu e-mail" +
      (status.buyer_email_hint ? " (" + status.buyer_email_hint + ")" : "") + ", junto com a confirmação da compra.";

    if (card.expired) {
      $("title").textContent = "Este vale venceu.";
      $("subtitle").textContent = "O prazo para usar o vale-presente terminou em " + card.expires_on + ".";
      $("pdfLink").hidden = true;
      $("resultTerms").hidden = true;
      return;
    }
    prepareShare(status.pdf_url, code);
  }

  // Celular: o botão ENVIAR abre o compartilhar do aparelho com o PDF (WhatsApp, e-mail...).
  // O arquivo é baixado antes, para o toque abrir o compartilhar na hora.
  async function prepareShare(url, codeText) {
    if (!navigator.canShare || !window.File) return;
    try {
      const probe = new File(["%PDF"], "teste.pdf", { type: "application/pdf" });
      if (!navigator.canShare({ files: [probe] })) return;
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) return;
      const blob = await response.blob();
      shareFile = new File([blob], "vale-presente-MONTE-" + codeText + ".pdf", { type: "application/pdf" });
      $("shareButton").hidden = false;
    } catch {
      // Sem compartilhar: fica o botão de baixar.
    }
  }

  async function share() {
    if (!shareFile) return;
    try {
      await navigator.share({ files: [shareFile], title: "Vale-presente MONTÊ" });
    } catch {
      // Cancelado pela pessoa ou sem permissão: nada a fazer.
    }
  }

  async function copyCode() {
    const button = $("copyButton");
    try {
      await navigator.clipboard.writeText(code);
      button.textContent = "Código copiado";
    } catch {
      // Sem acesso à área de transferência: seleciona o código para copiar à mão.
      const range = document.createRange();
      range.selectNodeContents($("cardCode"));
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      button.textContent = "Código selecionado: copie";
    }
    setTimeout(() => { button.textContent = "Copiar só o código"; }, 2500);
  }

  /* Contagem anônima de visitas, a mesma da loja (script.js e backend/anonymous-visits.js): sem
     cookies e sem código de identificação, o servidor só soma 1 no total do dia. Conta a página
     como entrada no site ou outra página e, ao abrir a página para comprar (sem recarregar, voltar
     ou a volta do pagamento), como página do vale aberta. Não conta quem pediu "Não contar minhas
     visitas" (monte_nao_contar) nem com o "Não rastrear" ou o Global Privacy Control ligados. */
  function countAnonymously(event, extra) {
    let off = navigator.globalPrivacyControl === true || navigator.doNotTrack === "1" || window.doNotTrack === "1";
    try { off = off || localStorage.getItem("monte_nao_contar") === "1"; } catch {}
    if (off) return;
    try {
      fetch("/api/analytics/hit", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "omit", keepalive: true, body: JSON.stringify(Object.assign({ event }, extra || {})) }).catch(() => {});
    } catch {}
  }
  function countThisPage() {
    const nav = window.performance && performance.getEntriesByType ? performance.getEntriesByType("navigation")[0] : null;
    const again = !!nav && (nav.type === "reload" || nav.type === "back_forward");
    let ref = "";
    try { ref = document.referrer ? new URL(document.referrer).hostname.replace(/^www\./, "") : ""; } catch {}
    const own = location.hostname.replace(/^www\./, "");
    // A volta do pagamento (?pedido=) vem da InfinitePay: é outra página, não uma entrada nova.
    if (ref === own || again || orderNsu) countAnonymously("page_view");
    else {
      let utm = "";
      try { utm = (params.get("utm_source") || "").slice(0, 40); } catch {}
      countAnonymously("visit", { ref, utm });
    }
    if (!again && !orderNsu) countAnonymously("gift_page");
  }
  if (document.readyState === "complete") countThisPage();
  else window.addEventListener("load", countThisPage, { once: true });

  if (orderNsu) {
    form.hidden = true;
    document.body.classList.add("is-result");
    $("giftCard").closest(".card-stage").hidden = true;
    $("result").hidden = false;
    setPending($("kicker"), "PAGAMENTO EM CONFIRMAÇÃO");
    $("title").textContent = "Um momento…";
    $("subtitle").textContent = "Estamos conferindo o seu pagamento.";
    $("resultAmount").textContent = "";
    $("shareButton").addEventListener("click", share);
    $("copyButton").addEventListener("click", copyCode);
    checkStatus();
    return;
  }

  // Valor vindo de um link (vale-presente.html?valor=450).
  const presetAmount = params.get("valor") || "";
  if (AMOUNTS.includes(presetAmount)) {
    const input = form.querySelector('input[name="amount"][value="' + presetAmount + '"]');
    if (input) input.checked = true;
  }

  form.addEventListener("change", event => {
    if (event.target.name === "amount") {
      formError.hidden = true;
      updateCard();
    }
  });
  $("recipientName").addEventListener("input", updateCard);
  $("buyerPhone").addEventListener("input", event => { event.target.value = maskPhone(event.target.value); });
  $("message").addEventListener("input", event => { $("counter").textContent = event.target.value.length + "/300"; });
  fieldIds.forEach(id => $(id).addEventListener("input", () => clearFieldError(id)));
  // Ao sair de um campo já preenchido, avisa na hora se algo está errado (sem esperar o PAGAR).
  Object.keys(checks).forEach(id => $(id).addEventListener("blur", () => {
    const value = $(id).value;
    if (!value.trim()) return;
    const problem = checks[id](value);
    if (problem) markField(id, problem);
  }));
  form.addEventListener("submit", submit);
  // Voltou da InfinitePay pelo "voltar": a página pode vir da memória com o botão travado.
  window.addEventListener("pageshow", event => { if (event.persisted) setPaying(false); });
  updateCard();
})();
