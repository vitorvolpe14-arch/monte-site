/* Página do vale-presente: escolha do valor, dados e pagamento pela InfinitePay.
   Na volta do pagamento (?pedido=VP-...), mostra se o cartão já foi enviado. */
(function () {
  "use strict";

  const $ = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const orderNsu = params.get("pedido") || "";
  const form = $("giftForm");
  const payButton = $("payButton");
  const formError = $("formError");
  const money = value => "R$ " + Number(value || 0).toLocaleString("pt-BR", { maximumFractionDigits: 2 });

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
    amountEl.textContent = money(amount);
    amountEl.classList.remove("bump");
    void amountEl.offsetWidth;
    amountEl.classList.add("bump");
    setTimeout(() => amountEl.classList.remove("bump"), 350);
    payButton.textContent = "PAGAR " + money(amount);
    const name = firstName($("recipientName").value);
    $("cardTo").textContent = name ? "para " + name : "para alguém especial";
  }

  /* WhatsApp: (85) 99999-9999 enquanto digita */
  function maskPhone(value) {
    const d = String(value || "").replace(/\D/g, "").slice(0, 11);
    if (d.length <= 2) return d ? "(" + d : "";
    if (d.length <= 7) return "(" + d.slice(0, 2) + ") " + d.slice(2);
    return "(" + d.slice(0, 2) + ") " + d.slice(2, 7) + "-" + d.slice(7);
  }

  const fieldIds = ["recipientName", "recipientEmail", "message", "buyerName", "buyerEmail", "buyerPhone"];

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
    if (!email(data.recipient.email)) return ["Confira o e-mail de quem vai ganhar. Ex.: nome@gmail.com", "recipientEmail"];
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
      recipient: { name: $("recipientName").value.trim(), email: $("recipientEmail").value.trim() },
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
      $("subtitle").textContent = error.message + " Se você pagou, fale com a MONTÊ pelo WhatsApp (85) 99216-3305.";
    }
  }

  function renderStatus(card) {
    const name = card.recipient_name || "quem você presenteou";
    $("resultAmount").textContent = money(card.amount);
    if (card.status === "sent") {
      $("kicker").textContent = "PAGAMENTO CONFIRMADO";
      $("title").textContent = "Presente enviado.";
      $("subtitle").textContent = "Obrigada! O cartão com o código já está a caminho.";
      $("resultLabel").textContent = "VALE-PRESENTE ENVIADO";
      $("resultText").textContent = "Enviamos o cartão para " + name + (card.recipient_email_hint ? " (" + card.recipient_email_hint + ")" : "") +
        ". Você também recebeu uma cópia por e-mail, com o mesmo código.";
    } else {
      setPending($("kicker"), "PAGAMENTO EM CONFIRMAÇÃO");
      $("title").textContent = "Quase lá.";
      $("subtitle").textContent = "Assim que a InfinitePay confirmar o pagamento, o cartão vai para " + name + " e esta página se atualiza sozinha.";
      $("resultLabel").textContent = "VALE-PRESENTE";
      $("resultText").textContent = card.status === "paid"
        ? "Pagamento confirmado. Estamos enviando o cartão por e-mail."
        : "Aguardando a confirmação do pagamento.";
    }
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
