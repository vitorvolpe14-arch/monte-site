-- Seção "Best sellers" da loja: as bolsas mais vendidas, na mesma conta do painel (Mais vendidas,
-- Site + Olist): pedidos pagos do site, sem os de teste, e vendas da Olist de fora do site nas
-- situações que contam como venda (OLIST_SALE_SITUATIONS, backend/olist-sales.js), só itens com valor.
-- A ordem é pelo valor vendido, como no painel, nos últimos 90 dias; no empate, pelo valor total.
-- Devolve só os ids, em ordem: quantidades e valores não saem do banco. Só o servidor pode chamar.
create or replace function public.best_seller_bags(p_days integer default 90, p_limit integer default 24)
returns table (product_id text)
language sql
stable
set search_path = ''
as $$
  with skus as (
    select upper(p.sku) as sku, p.id::text as pid from public.products p where p.sku <> ''
    union
    select upper(v.sku), v.product_id::text from public.product_variants v where v.sku <> ''
  ), sold as (
    select i.product_id as pid,
           (coalesce(o.paid_at, o.created_at) at time zone 'America/Sao_Paulo')::date as day,
           coalesce(i.total_price, i.unit_price * coalesce(i.quantity, 1)) as total
      from public.orders o
      join public.order_items i on i.order_id = o.id
     where o.status in ('paid', 'processing', 'shipped', 'delivered')
       and not coalesce(o.is_test, false)
       and coalesce(i.total_price, i.unit_price * coalesce(i.quantity, 1)) > 0
    union all
    select k.pid, s.data, (e.item ->> 'valor')::numeric * coalesce((e.item ->> 'quantidade')::numeric, 1)
      from public.olist_sales s
     cross join lateral jsonb_array_elements(case when jsonb_typeof(s.itens) = 'array' then s.itens else '[]'::jsonb end) as e(item)
      join skus k on k.sku = upper(e.item ->> 'sku')
     where not s.from_site
       and s.situacao in (1, 3, 4, 5, 6, 7)
       and (e.item ->> 'valor')::numeric > 0
  )
  select p.id::text
    from sold
    join public.products p on p.id::text = sold.pid
   where p.active and p.category = 'bolsas' and not coalesce(p.is_presale, false)
   group by p.id, p.name
   order by coalesce(sum(sold.total) filter (where sold.day > (now() at time zone 'America/Sao_Paulo')::date - p_days), 0) desc,
            sum(sold.total) desc, p.name
   limit p_limit
$$;

revoke all on function public.best_seller_bags(integer, integer) from public, anon, authenticated;
grant execute on function public.best_seller_bags(integer, integer) to service_role;
