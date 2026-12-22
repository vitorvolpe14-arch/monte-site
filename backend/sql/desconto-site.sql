-- Desconto do site em todas as peças, sem cupom (painel, aba Promoções). Fica em
-- kv_store_48db9b7e, chave store_benefits, junto do frete grátis e do desconto do Pix:
--   site_discount: { enabled, percent, ends_at }
-- Vale no cartão e no Pix, inclusive na SALE; no Pix soma com o desconto do Pix (5% + 5%).
-- Ligado com 5% até o fim de dezembro de 2026 (31/12 inclusive, 01/01/2027 00:00 de
-- Brasília). Substitui o cupom MONTE10. Para desligar: desmarcar no painel.

update public.kv_store_48db9b7e
set value = value || '{"site_discount": {"enabled": true, "percent": 5, "ends_at": "2027-01-01T03:00:00.000Z"}}'::jsonb
where key = 'store_benefits';
