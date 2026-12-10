-- Vale-presente da MONTÊ (aplicado no Supabase como a migração "monte_gift_cards").
--
-- Quem compra escolhe R$ 250, R$ 300 ou R$ 400 na página /vale-presente.html e paga pela
-- InfinitePay (order_nsu começando com "VP-"). Com o pagamento confirmado, o servidor gera um
-- código único de 6 dígitos e cria um cupom de valor fixo, uso único, válido por 6 meses
-- (tabela coupons, note "Vale-presente VP-..."). O resgate é o mesmo do cupom: campo
-- "Cupom ou vale-presente" no checkout, com a trava da claim_coupon (cupons.sql).
-- O cartão digital vai por e-mail para quem ganha, com cópia para quem comprou.
--
-- status: pending (aguardando pagamento) → issuing (gerando o código) → paid (código criado)
-- → sent (e-mails enviados). error: a geração falhou e o próximo aviso da InfinitePay tenta
-- de novo. failed: o link de pagamento não abriu.
-- Só o servidor (service_role) lê e grava esta tabela.
-- Para voltar atrás: drop table public.gift_cards;

create table public.gift_cards (
  id bigint generated always as identity primary key,
  order_nsu text not null unique check (order_nsu ~ '^VP-'),
  amount numeric(10,2) not null check (amount in (250, 300, 400)),
  buyer_name text not null,
  buyer_email text not null,
  buyer_phone text,
  recipient_name text not null,
  recipient_email text not null,
  message text check (message is null or char_length(message) <= 300),
  status text not null default 'pending'
    check (status in ('pending', 'issuing', 'paid', 'sent', 'error', 'failed')),
  checkout_url text,
  transaction_nsu text,
  coupon_id bigint references public.coupons(id) on delete set null,
  code text unique check (code is null or code ~ '^[0-9]{6}$'),
  expires_at timestamptz,
  claimed_at timestamptz,
  paid_at timestamptz,
  sent_at timestamptz,
  email_status text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index gift_cards_status_idx on public.gift_cards (status, created_at desc);

alter table public.gift_cards enable row level security;
revoke all on public.gift_cards from public, anon, authenticated;
grant all on public.gift_cards to service_role;
