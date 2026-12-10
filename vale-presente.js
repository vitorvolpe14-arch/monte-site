/* Página do vale-presente: escolha do valor, dados e pagamento pela InfinitePay.
   Na volta do pagamento (?pedido=VP-...), mostra se o e-mail já foi enviado.
   No link do e-mail (?revelar=...), mostra o cartão com o código escondido e o botão REVELAR CÓDIGO. */
(function () {
  "use strict";

  const $ = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const orderNsu = params.get("pedido") || "";
  const revealToken = params.get("revelar") || "";
  const form = $("giftForm");
  const payButton = $("payButton");
  const formError = $("formError");
  const money = value => "R$ " + Number(value || 0).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
  const WHATSAPP = "(85) 99216-3305";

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

  // Nome no código, como o servidor faz (backend/gift-cards.js, giftCardCodeName).
  function codeName(value) {
    const letters = firstName(value).normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase()
      .replace(/[^A-Z]/g, "").slice(0, 8);
    return letters || "NOME";
  }

  /* Prévia do cartão */
  function updateCard() {
    const amount = selectedAmount();
    const amountEl = $("cardAmount");
    amountEl.textContent = money(amount);
    amountEl.classList.remove("bump");
    void amountEl.offsetWidth;
    amountEl.classList.add("bump");
    setTimeout(() => amountEl.classList.remove("bump"), 350);
    payButton.textContent = "PAGAR " + money(amount);
    const name = firstName($("recipientName").value);
    $("cardTo").textContent = name ? "para " + name : "para alguém especial";
    $("cardCode").textContent = codeName(name) + amount + "-••";
  }

  /* WhatsApp: (85) 99999-9999 enquanto digita */
  function maskPhone(value) {
    const d = String(value || "").replace(/\D/g, "").slice(0, 11);
    if (d.length <= 2) return d ? "(" + d : "";
    if (d.length <= 7) return "(" + d.slice(0, 2) + ") " + d.slice(2);
    return "(" + d.slice(0, 2) + ") " + d.slice(2, 7) + "-" + d.slice(7);
  }

  const fieldIds = ["recipientName", "message", "buyerName", "buyerEmail", "buyerPhone"];

  function clearErrors() {
    formError.hidden = true;
    formError.textContent = "";
    fieldIds.forEach(id => $(id).closest(".field").classList.remove("invalid"));
  }

  function showError(message, field) {
    formError.textContent = message || "Não foi possível abrir o pagamento agora. Tente de novo.";
    formError.hidden = false;
    if (field && $(field)) {
      $(field).closest(".field").classList.add("invalid");
      $(field).focus();
    } else {
      formError.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }

  // Conferência rápida no navegador (o servidor confere de novo).
  function localCheck(data) {
    const email = v => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
    if (data.recipient.name.length < 2) return ["Informe o nome de quem vai ganhar.", "recipientName"];
    if (data.buyer.name.length < 2) return ["Informe o seu nome.", "buyerName"];
    if (!email(data.buyer.email)) return ["Confira o seu e-mail. Ex.: nome@gmail.com", "buyerEmail"];
    if (data.buyer.phone.replace(/\D/g, "").length !== 11) return ["Informe seu WhatsApp com DDD e 9 dígitos. Ex.: (85) 99999-9999.", "buyerPhone"];
    return null;
  }

  async function submit(event) {
    event.preventDefault();
    clearErrors();
    const data = {
      amount: selectedAmount(),
      message: $("message").value.trim(),
      recipient: { name: $("recipientName").value.trim() },
      buyer: { name: $("buyerName").value.trim(), email: $("buyerEmail").value.trim(), phone: $("buyerPhone").value.trim() }
    };
    const problem = localCheck(data);
    if (problem) return showError(problem[0], problem[1]);

    payButton.disabled = true;
    payButton.textContent = "ABRINDO O PAGAMENTO…";
    try {
      const response = await fetch("/api/vale-presente/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data)
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body.success || !body.url) {
        showError(body.message, body.field);
        return;
      }
      location.href = body.url;
      return;
    } catch {
      showError("Sem conexão agora. Confira a internet e tente de novo.");
    } finally {
      if (!document.hidden) {
        payButton.disabled = false;
        payButton.textContent = "PAGAR " + money(selectedAmount());
      }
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
      renderStatus(body.gift_card);
      if (body.gift_card.status !== "sent" && polls < 40) setTimeout(checkStatus, polls < 10 ? 3000 : 8000);
    } catch (error) {
      if (polls < 5) { setTimeout(checkStatus, 4000); return; }
      $("kicker").textContent = "VALE-PRESENTE";
      $("title").textContent = "Não encontramos este vale.";
      $("subtitle").textContent = error.message + " Se você pagou, fale com a MONTÊ pelo WhatsApp " + WHATSAPP + ".";
    }
  }

  function renderStatus(card) {
    const name = card.recipient_name || "quem você vai presentear";
    const email = card.buyer_email_hint ? " (" + card.buyer_email_hint + ")" : "";
    $("resultAmount").textContent = money(card.amount);
    if (card.status === "sent") {
      $("kicker").textContent = "PAGAMENTO CONFIRMADO";
      $("title").textContent = "Vale-presente pronto.";
      $("subtitle").textContent = "Obrigada! O cartão para " + name + " já está no seu e-mail.";
      $("resultLabel").textContent = "VALE-PRESENTE PARA " + name.toUpperCase();
      $("resultText").textContent = "Enviamos para o seu e-mail" + email + " o resumo da compra e o cartão em PDF, " +
        "pronto para você enviar para " + name + " pelo WhatsApp ou por e-mail. Não chegou? Confira a caixa de spam.";
    } else {
      setPending($("kicker"), "PAGAMENTO EM CONFIRMAÇÃO");
      $("title").textContent = "Quase lá.";
      $("subtitle").textContent = "Assim que a InfinitePay confirmar o pagamento, o cartão em PDF chega no seu e-mail e esta página se atualiza sozinha.";
      $("resultLabel").textContent = "VALE-PRESENTE";
      $("resultText").textContent = card.status === "paid"
        ? "Pagamento confirmado. Estamos enviando o vale para o seu e-mail."
        : "Aguardando a confirmação do pagamento.";
    }
  }

  /* Link do e-mail: REVELAR CÓDIGO */
  let revealedCode = "";

  async function loadReveal() {
    try {
      const response = await fetch("/api/vale-presente/revelar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: revealToken }),
        cache: "no-store"
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body.success) throw new Error(body.message || "Vale-presente não encontrado. Confira o link do e-mail.");
      renderReveal(body.gift_card);
    } catch (error) {
      $("giftCard").hidden = true;
      $("reveal").hidden = true;
      $("kicker").textContent = "VALE-PRESENTE";
      $("title").textContent = "Não encontramos este vale.";
      $("subtitle").textContent = error.message + " Precisa de ajuda? Fale com a MONTÊ pelo WhatsApp " + WHATSAPP + ".";
    }
  }

  function renderReveal(card) {
    $("kicker").textContent = "VALE-PRESENTE";
    $("cardAmount").textContent = money(card.amount);
    $("cardTo").textContent = card.to ? "para " + card.to : "para você";
    $("cardValid").textContent = card.expires_on ? (card.expired ? "Venceu em " : "Válido até ") + card.expires_on + " · uso único" : "";
    $("cardValid").hidden = !card.expires_on;
    $("giftCard").classList.add("is-live");
    $("giftCard").hidden = false;
    $("reveal").hidden = false;

    if (card.message) {
      $("revealMessageText").textContent = card.message;
      $("revealFrom").textContent = card.from ? "— " + card.from : "";
      $("revealMessage").hidden = false;
    }

    if (card.expired || !card.code) {
      $("title").textContent = "Este vale venceu.";
      $("subtitle").textContent = "O prazo para usar o vale-presente terminou" + (card.expires_on ? " em " + card.expires_on : "") + ".";
      $("cardCode").textContent = "VENCIDO";
      $("revealButton").hidden = true;
      return;
    }

    revealedCode = card.code;
    $("title").textContent = card.to ? "Para " + card.to + ", com carinho." : "Um presente para você.";
    $("subtitle").textContent = "Um vale-presente MONTÊ de " + money(card.amount) + (card.from ? ", de " + card.from : "") +
      ". Toque no botão para revelar o código.";
    $("cardCode").textContent = "• • • • • •";
    $("cardCode").classList.add("concealed");
  }

  function reveal() {
    if (!revealedCode) return;
    const codeEl = $("cardCode");
    codeEl.textContent = revealedCode;
    codeEl.classList.remove("concealed");
    codeEl.classList.add("revealed");
    $("giftCard").classList.add("is-revealed");
    $("revealButton").hidden = true;
    $("revealAfter").hidden = false;
    $("subtitle").textContent = "Use o código abaixo na finalização da compra, no site da MONTÊ.";
    $("copyButton").focus({ preventScroll: true });
  }

  async function copyCode() {
    const button = $("copyButton");
    try {
      await navigator.clipboard.writeText(revealedCode);
      button.textContent = "CÓDIGO COPIADO";
    } catch {
      // Sem acesso à área de transferência: seleciona o código para copiar à mão.
      const range = document.createRange();
      range.selectNodeContents($("cardCode"));
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      button.textContent = "SELECIONADO: COPIE O CÓDIGO";
    }
    setTimeout(() => { button.textContent = "COPIAR CÓDIGO"; }, 2500);
  }

  if (revealToken) {
    form.hidden = true;
    $("giftCard").hidden = true;
    setPending($("kicker"), "ABRINDO O VALE");
    $("title").textContent = "Um momento…";
    $("subtitle").textContent = "";
    $("revealButton").addEventListener("click", reveal);
    $("copyButton").addEventListener("click", copyCode);
    $("pdfLink").href = "/api/vale-presente/pdf?revelar=" + encodeURIComponent(revealToken);
    loadReveal();
    return;
  }

  if (orderNsu) {
    form.hidden = true;
    $("giftCard").hidden = true;
    $("result").hidden = false;
    setPending($("kicker"), "PAGAMENTO EM CONFIRMAÇÃO");
    $("title").textContent = "Um momento…";
    $("subtitle").textContent = "Estamos conferindo o seu pagamento.";
    $("resultAmount").textContent = "";
    checkStatus();
    return;
  }

  form.addEventListener("change", event => { if (event.target.name === "amount") updateCard(); });
  $("recipientName").addEventListener("input", updateCard);
  $("buyerPhone").addEventListener("input", event => { event.target.value = maskPhone(event.target.value); });
  $("message").addEventListener("input", event => { $("counter").textContent = event.target.value.length + "/300"; });
  fieldIds.forEach(id => $(id).addEventListener("input", () => $(id).closest(".field").classList.remove("invalid")));
  form.addEventListener("submit", submit);
  updateCard();
})();
