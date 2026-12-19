-- Custo de marketing nos custos operacionais (aplicado no Supabase como a migração
-- "monte_operating_cost_paid_from_marketing").
--
-- Bolsas enviadas para influenciadoras divulgarem a MONTÊ. O valor lançado já inclui a quantidade
-- de bolsas e o custo de venda (embalagem, envio). Não sai do dinheiro da loja nem do
-- reinvestimento: entra no lucro real como custo, mas não desconta nenhum saldo.
-- paid_from passa a aceitar 'marketing', além de 'loja' e 'reinvestimento'.

alter table public.operating_costs drop constraint if exists operating_costs_paid_from_check;
alter table public.operating_costs
  add constraint operating_costs_paid_from_check check (paid_from in ('loja', 'reinvestimento', 'marketing'));
