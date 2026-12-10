-- Vale-presente da MONTÊ, só digital (aplicado no Supabase como as migrações
-- "monte_gift_cards", "monte_gift_cards_v2", "monte_gift_cards_v3_reveal",
-- "monte_gift_cards_v4_short_code" e "monte_gift_cards_v5_download_key"; este arquivo já é o
-- resultado de todas).
--
-- Quem compra escolhe R$ 250, 350, 450, 550 ou 650 na página /vale-presente.html e paga pela
-- InfinitePay (order_nsu começando com "VP-"). Com o pagamento confirmado, o servidor gera o
-- código (valor + "-" + 5 letras e números sorteados, ex.: 350-K7Q4M; os vales vendidos antes
-- de 10/12/2026 têm o código antigo com o nome, ex.: BIA350-47; se o código já existir, sorteia
-- de novo) e cria um cupom de valor fixo,
-- uso único, válido por 30 dias a partir da compra (tabela coupons, note "Vale-presente
-- VP-..."). O resgate é o mesmo do cupom: campo "Cupom ou vale-presente" no checkout, com a
-- trava da claim_coupon (cupons.sql).
--
-- A página de retorno (/vale-presente.html?pedido=VP-...) mostra o cartão e baixa o PDF
-- (/api/vale-presente/pdf?chave=<reveal_token>). O e-mail de quem comprou é só a confirmação da
-- compra; a loja recebe o código e o PDF. recipient_email ficou da primeira versão e não é usado.
--
-- status: pending (aguardando pagamento) → issuing (gerando o código) → paid (código criado)
-- → sent (e-mails enviados). error: a geração falhou e o próximo aviso da InfinitePay tenta
-- de novo. failed: o link de pagamento não abriu.
-- Só o servidor (service_role) lê e grava esta tabela.
-- Para voltar atrás: drop table public.gift_cards;

create table public.gift_cards (
  id bigint generated always as identity primary key,
  order_nsu text not null unique check (order_nsu ~ '^VP-'),
  amount numeric(10,2) not null check (amount in (250, 350, 450, 550, 650)),
  buyer_name text not null,
  buyer_email text not null,
  buyer_phone text,
  recipient_name text not null,
  recipient_email text,
  message text check (message is null or char_length(message) <= 300),
  status text not null default 'pending'
    check (status in ('pending', 'issuing', 'paid', 'sent', 'error', 'failed')),
  checkout_url text,
  transaction_nsu text,
  coupon_id bigint references public.coupons(id) on delete set null,
  code text unique check (code is null or code ~ '^[A-Z]{1,8}[0-9]{3}-[0-9]{2,4}$'),
  expires_at timestamptz,
  claimed_at timestamptz,
  paid_at timestamptz,
  sent_at timestamptz,
  email_status text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  reveal_token text not null unique check (reveal_token ~ '^[A-Za-z0-9_-]{32}$')
);
create index gift_cards_status_idx on public.gift_cards (status, created_at desc);

alter table public.gift_cards enable row level security;
revoke all on public.gift_cards from public, anon, authenticated;
grant all on public.gift_cards to service_role;
