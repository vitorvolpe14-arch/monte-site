// Relatório do mês: no último dia do mês, às 21h17 de Brasília (o cron "17 */3 * * *" das
// 00h17 UTC), a loja recebe uma notificação no celular e um e-mail com o link para a aba
// Relatório do painel. Os números ficam no painel (os mesmos da Visão geral); o aviso só
// leva ao mês certo. Se o envio das 21h17 falhar, as rodadas da madrugada do dia 1 tentam
// de novo; uma chave no kv garante um aviso por mês.

const { MONTHS } = require("./web-push.js");

const BRASILIA_OFFSET_MS = -3 * 60 * 60 * 1000;

// "AAAA-MM" do mês que deve ser avisado agora, ou null.
function reportMonthDue(now = new Date()) {
    const t = new Date(now.getTime() + BRASILIA_OFFSET_MS);
    const y = t.getUTCFullYear(), m = t.getUTCMonth(), d = t.getUTCDate(), h = t.getUTCHours();
    const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const key = (yy, mm) => yy + "-" + String(mm + 1).padStart(2, "0");
    if (d === lastDay && h >= 21) return key(y, m);
    if (d === 1 && h < 9) return m === 0 ? key(y - 1, 11) : key(y, m - 1);
    return null;
}

function monthLabel(month) {
    const m = /^(\d{4})-(\d{2})$/.exec(String(month || ""));
    return m ? MONTHS[Number(m[2]) - 1] + " de " + m[1] : "";
}

const escapeHtml = value => String(value).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// E-mail para a loja com o link do relatório.
function reportEmail(month, siteUrl) {
    const label = monthLabel(month);
    const url = String(siteUrl || "").replace(/\/+$/, "") + "/admin#relatorio=" + month;
    const lines = [
        "O mês de " + label + " da MONTÊ está fechando.",
        "O relatório tem faturamento, vendas, lucro real, para onde foi o dinheiro, canais, formas de pagamento, bolsas mais vendidas, reposições, custos e retiradas, com gráficos.",
        "Abra no painel (com o seu login) e, se quiser guardar, toque em Salvar em PDF."
    ];
    const html = "<html><body style=\"margin:0;background:#f7f5f2;font-family:Arial,Helvetica,sans-serif;color:#171717;\"><div style=\"max-width:560px;margin:0 auto;padding:32px 18px;\">" +
        "<div style=\"background:#fff;padding:30px 26px;\"><p style=\"margin:0 0 10px;font-size:11px;letter-spacing:2px;color:#777;\">RELATÓRIO DO MÊS</p>" +
        "<h1 style=\"margin:0 0 18px;font-size:22px;font-weight:600;color:#111;\">" + escapeHtml(label.charAt(0).toUpperCase() + label.slice(1)) + "</h1>" +
        lines.map(line => "<p style=\"font-size:15px;line-height:1.7;color:#444;margin:0 0 14px;\">" + escapeHtml(line) + "</p>").join("") +
        "<div style=\"text-align:center;margin:24px 0 6px;\"><a href=\"" + escapeHtml(url) + "\" style=\"display:inline-block;background:#111;color:#fff;text-decoration:none;padding:14px 24px;font-size:12px;letter-spacing:1.5px;\">VER O RELATÓRIO</a></div></div>" +
        "<p style=\"text-align:center;font-size:11px;color:#999;margin:16px 0;\">MONTÊ — Aviso interno para a loja</p></div></body></html>";
    return {
        subject: "MONTÊ — Relatório de " + label,
        text: lines.join("\n\n") + "\n\n" + url,
        html
    };
}

module.exports = { reportMonthDue, monthLabel, reportEmail };
