-- De onde saiu o dinheiro de cada custo operacional (aplicado no Supabase como a migração
-- "monte_operating_cost_paid_from").
--
-- No dia 15 o dono tira o dinheiro da InfinitePay: uma parte pessoal e o reinvestimento, que vai
-- para o banco dele e paga as bolsas e algumas contas da loja. paid_from diz se o custo saiu do
-- dinheiro da loja (InfinitePay) ou do reinvestimento; o painel desconta do saldo certo.
-- Os custos já lançados ficam como "loja".

alter table public.operating_costs
  add column if not exists paid_from text not null default 'loja'
  constraint operating_costs_paid_from_check check (paid_from in ('loja', 'reinvestimento'));
