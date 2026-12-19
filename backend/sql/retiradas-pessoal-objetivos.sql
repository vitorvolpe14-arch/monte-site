-- Retirada pessoal e objetivos do dinheiro guardado (aplicado no Supabase como a migração
-- "monte_withdrawal_personal_goals").
--
-- profit_withdrawals.kind ganha "pessoal": dinheiro que o dono tira da loja para uso pessoal.
-- savings_goals: o que o dono quer alcançar com o dinheiro guardado (nome, valor e, se quiser,
--   uma data). Cada retirada "guardado" pode apontar para um objetivo (goal_id); o painel soma
--   o que já foi guardado para cada um. done_on: objetivo concluído (o dinheiro já foi usado).
-- Só o servidor (service_role) lê e escreve.

create table public.savings_goals (
  id bigint generated always as identity primary key,
  name text not null check (length(btrim(name)) between 1 and 60),
  target_amount numeric(12,2) not null check (target_amount > 0 and target_amount <= 10000000),
  target_date date,
  done_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.savings_goals enable row level security;
revoke all on public.savings_goals from public, anon, authenticated;
grant all on public.savings_goals to service_role;

alter table public.profit_withdrawals drop constraint profit_withdrawals_kind_check;
alter table public.profit_withdrawals add constraint profit_withdrawals_kind_check
  check (kind in ('reinvestimento', 'guardado', 'pessoal'));

-- Objetivo apagado: o que foi guardado para ele continua como guardado, sem objetivo.
alter table public.profit_withdrawals add column goal_id bigint references public.savings_goals (id) on delete set null;
alter table public.profit_withdrawals add constraint profit_withdrawals_goal_kind_check
  check (goal_id is null or kind = 'guardado');
create index profit_withdrawals_goal_id_idx on public.profit_withdrawals (goal_id) where goal_id is not null;

comment on table public.savings_goals is 'Objetivos do dinheiro guardado da MONTÊ (painel). Só o servidor lê e escreve.';
comment on column public.savings_goals.done_on is 'Dia em que o objetivo foi concluído (dinheiro usado); o guardado dele sai do total guardado.';
comment on column public.profit_withdrawals.goal_id is 'Objetivo para o qual o dinheiro foi guardado (só em kind = guardado).';
