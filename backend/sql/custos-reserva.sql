-- Reserva nos custos operacionais (aplicado no Supabase como a migração
-- "monte_operating_cost_paid_from_reserva").
--
-- Custos pagos com o dinheiro guardado (a reserva): bolsa danificada, sacola rasgada, conserto e
-- coisas assim. Como o marketing, não sai do dinheiro da loja nem do reinvestimento: entra no
-- lucro real como custo, mas não desconta "Fica na loja" nem "Reinvestimento".
-- paid_from passa a aceitar 'reserva', além de 'loja', 'reinvestimento' e 'marketing'.

alter table public.operating_costs drop constraint if exists operating_costs_paid_from_check;
alter table public.operating_costs
  add constraint operating_costs_paid_from_check check (paid_from in ('loja', 'reinvestimento', 'marketing', 'reserva'));
