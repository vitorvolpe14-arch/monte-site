/* Página do vale-presente: escolha do valor, dados e pagamento pela InfinitePay.
   Na volta do pagamento (?pedido=VP-...), mostra a confirmação e, com o vale pago, o cartão e o
   botão para baixar o PDF (e enviar pelo WhatsApp ou e-mail). O e-mail é só a confirmação. */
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

  /* Vídeo: toca (sem som) quando aparece na tela e pausa quando sai. Com "reduzir movimento",
     não toca sozinho: mostra os controles. */
  function setupVideos() {
    const videos = document.querySelectorAll(".gift-video");
    if (!videos.length) return;
    const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce || !("IntersectionObserver" in window)) {
      videos.forEach(video => { video.controls = true; });
      return;
    }
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        const video = entry.target;
        if (entry.isIntersecting) {
          video.muted = true;
          const playing = video.play();
          if (playing && playing.catch) playing.catch(() => { video.controls = true; });
        } else {
          video.pause();
        }
      });
    }, { threshold: 0.5 });
    videos.forEach(video => observer.observe(video));
  }
  setupVideos();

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
    amountEl.textContent = moneyCents(amount);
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

    if (card.message) {
      $("resultMessageText").textContent = card.message;
      $("resultFrom").textContent = card.from ? "— " + card.from : "";
      $("resultMessage").hidden = false;
    }

    $("resultBox").hidden = true;
    $("resultReady").hidden = false;
    $("pdfLink").href = status.pdf_url;
    $("copyButton").hidden = !code;
    $("resultNote").textContent = "A confirmação da compra foi para o seu e-mail" +
      (status.buyer_email_hint ? " (" + status.buyer_email_hint + ")" : "") + ". O vale fica só aqui: baixe o PDF antes de fechar a página.";

    if (card.expired) {
      $("title").textContent = "Este vale venceu.";
      $("subtitle").textContent = "O prazo para usar o vale-presente terminou em " + card.expires_on + ".";
      $("pdfLink").hidden = true;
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

  if (orderNsu) {
    form.hidden = true;
    $("giftMedia").hidden = true;
    $("giftCard").hidden = true;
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

  form.addEventListener("change", event => { if (event.target.name === "amount") updateCard(); });
  $("recipientName").addEventListener("input", updateCard);
  $("buyerPhone").addEventListener("input", event => { event.target.value = maskPhone(event.target.value); });
  $("message").addEventListener("input", event => { $("counter").textContent = event.target.value.length + "/300"; });
  fieldIds.forEach(id => $(id).addEventListener("input", () => $(id).closest(".field").classList.remove("invalid")));
  form.addEventListener("submit", submit);
  updateCard();
})();
