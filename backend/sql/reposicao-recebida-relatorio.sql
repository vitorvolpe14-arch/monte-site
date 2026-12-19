-- Reposição recebida, custos operacionais sem tipo e aviso do relatório do mês
-- (aplicado no Supabase como a migração "monte_restock_received_report").
--
-- restock_purchases:
--   status "planned" = Pedido feito; "bought" = Recebido (o painel dá entrada no estoque).
--   kit_unit_cost = custo por venda de cada bolsa (embalagem e Uber/motoboy da entrega).
--   discount_percent: desconto da compra em % (discount guarda o valor em reais que ele dá).
--   stock_log: resultado da entrada de cada bolsa no estoque do site e da Olist
--     ([{ i, status: ok|created|error|part|doing|manual, site, olist, sku, msg, at }]).
--   received_at: quando a entrada no estoque terminou.
--   stock_lease_until: trava enquanto uma entrada está em andamento.
--   As reposições já recebidas antes desta mudança ficam marcadas como entrada manual
--   ("manual"): o painel não dá entrada de novo nelas.
-- operating_costs.category passa a ser opcional (o painel não pede mais o tipo).
-- admin_push_subscriptions: novo assunto "report" (relatório do mês), ligado para quem já
-- recebe avisos.

alter table public.restock_purchases
  add column discount_percent numeric(5,2) check (discount_percent >= 0 and discount_percent <= 100),
  add column received_at timestamptz,
  add column stock_log jsonb not null default '[]'::jsonb check (jsonb_typeof(stock_log) = 'array'),
  add column stock_lease_until timestamptz;

update public.restock_purchases r
set stock_log = (
      select coalesce(jsonb_agg(jsonb_build_object('i', e.ord - 1, 'status', 'manual')), '[]'::jsonb)
      from jsonb_array_elements(r.items) with ordinality as e(item, ord)
    ),
    received_at = coalesce(r.updated_at, r.created_at)
where r.status = 'bought';

comment on column public.restock_purchases.status is 'planned = Pedido feito; bought = Recebido (entrada no estoque)';
comment on column public.restock_purchases.kit_unit_cost is 'Custo por venda de cada bolsa: embalagem e Uber/motoboy da entrega';
comment on column public.restock_purchases.discount_percent is 'Desconto da compra em %; discount guarda o valor em reais';
comment on column public.restock_purchases.stock_log is 'Resultado da entrada de cada bolsa no estoque do site e da Olist';

alter table public.operating_costs alter column category drop not null;

alter table public.admin_push_subscriptions drop constraint admin_push_subscriptions_topics_check;
alter table public.admin_push_subscriptions add constraint admin_push_subscriptions_topics_check
  check (topics <@ array['sales', 'pending', 'security', 'report']::text[]);
alter table public.admin_push_subscriptions alter column topics set default array['sales', 'pending', 'security', 'report']::text[];
update public.admin_push_subscriptions
set topics = array_append(topics, 'report')
where cardinality(topics) > 0 and not ('report' = any(topics));
