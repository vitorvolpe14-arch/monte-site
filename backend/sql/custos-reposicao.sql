-- Custos da MONTÊ no painel (aplicado no Supabase como a migração "monte_costs_restock").
--
-- product_costs: preço de custo de cada bolsa, o que a loja paga ao fornecedor. Fica fora da
--   tabela products de propósito: o catálogo público lê products inteiro (select=*), e o custo
--   nunca pode ir para o site.
-- restock_purchases: reposições (compras do fornecedor). Cada uma tem as bolsas (items), o
--   desconto da compra, o frete e o kit de embalagem por bolsa. status "planned" é a lista do
--   que a loja vai comprar; "bought" é a compra feita, que dá o custo real de cada bolsa.
--   items: [{ "product_id": uuid ou null (bolsa ainda fora do catálogo), "name": texto,
--            "quantity": 1 a 999, "unit_cost": preço do fornecedor por unidade }]
-- operating_costs: custos da operação lançados no painel (tecidos, linha, motoboy, impostos, outros).
-- Só o servidor (service_role) lê e escreve.

create table public.product_costs (
  product_id uuid primary key references public.products(id) on delete cascade,
  cost_price numeric(12,2) not null check (cost_price >= 0 and cost_price <= 1000000),
  updated_at timestamptz not null default now()
);

create table public.restock_purchases (
  id bigint generated always as identity primary key,
  purchased_on date not null,
  status text not null default 'planned' check (status in ('planned', 'bought')),
  supplier text not null default '' check (length(supplier) <= 80),
  items jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 100),
  discount numeric(12,2) not null default 0 check (discount >= 0 and discount <= 10000000),
  freight numeric(12,2) not null default 0 check (freight >= 0 and freight <= 1000000),
  kit_unit_cost numeric(12,2) not null default 0 check (kit_unit_cost >= 0 and kit_unit_cost <= 100000),
  notes text not null default '' check (length(notes) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index restock_purchases_purchased_on_idx on public.restock_purchases (purchased_on desc);

create table public.operating_costs (
  id bigint generated always as identity primary key,
  spent_on date not null,
  category text not null check (category in ('tecidos', 'linha', 'motoboy', 'impostos', 'outros')),
  description text not null default '' check (length(description) <= 120),
  amount numeric(12,2) not null check (amount > 0 and amount <= 1000000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index operating_costs_spent_on_idx on public.operating_costs (spent_on desc);

alter table public.product_costs enable row level security;
alter table public.restock_purchases enable row level security;
alter table public.operating_costs enable row level security;
revoke all on public.product_costs, public.restock_purchases, public.operating_costs from public, anon, authenticated;
grant all on public.product_costs, public.restock_purchases, public.operating_costs to service_role;
