-- Cupom da vitrine (aplicado no Supabase como a migração "monte_coupon_show_on_products").
--
-- A coluna coupons.show_on_products não é mais usada: o valor no Pix abaixo de cada peça vem
-- agora do desconto automático do site (backend/sql/desconto-site.sql), sem cupom.
-- Para remover: alter table public.coupons drop column show_on_products;

alter table public.coupons
  add column if not exists show_on_products boolean not null default false;
