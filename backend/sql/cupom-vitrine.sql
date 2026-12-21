-- Cupom da vitrine (aplicado no Supabase como a migração "monte_coupon_show_on_products").
--
-- coupons.show_on_products: com true, o site mostra abaixo do preço de cada peça quanto ela
-- sai no Pix com esse cupom. Marcado no painel (aba Cupons). O servidor manda o
-- cupom em /api/promocoes só enquanto ele vale para qualquer cliente (check_coupon: ativo,
-- dentro da validade e com vagas); com mais de um marcado, vale o mais novo.
-- O MONTE10 (campanha de Natal, 5% nas peças, até 31/12/2026) foi o primeiro: somado aos 5%
-- do Pix, perto de 10% no Pix.
-- Para voltar atrás: alter table public.coupons drop column show_on_products;

alter table public.coupons
  add column if not exists show_on_products boolean not null default false;

update public.coupons set show_on_products = true, updated_at = now() where code = 'MONTE10';
