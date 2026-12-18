-- Retiradas do lucro da MONTÊ no painel (aplicado no Supabase como a migração "monte_profit_withdrawals").
--
-- profit_withdrawals: o que sai do lucro da loja e para onde vai.
--   kind "reinvestimento": dinheiro tirado para reinvestir; "guardado": dinheiro guardado (reserva).
--   Retirada não é custo: o lucro real do mês não muda; o painel mostra quanto do lucro já teve
--   destino e quanto ainda sobra.
-- Só o servidor (service_role) lê e escreve.

create table public.profit_withdrawals (
  id bigint generated always as identity primary key,
  taken_on date not null,
  kind text not null check (kind in ('reinvestimento', 'guardado')),
  description text not null default '' check (length(description) <= 120),
  amount numeric(12,2) not null check (amount > 0 and amount <= 1000000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index profit_withdrawals_taken_on_idx on public.profit_withdrawals (taken_on desc);

alter table public.profit_withdrawals enable row level security;
revoke all on public.profit_withdrawals from public, anon, authenticated;
grant all on public.profit_withdrawals to service_role;
