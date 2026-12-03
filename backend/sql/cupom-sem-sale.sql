-- Cupom que não vale nas peças da SALE (aplicado no Supabase como a migração "monte_coupon_exclude_sale").
--
-- coupons.exclude_sale: com true, o desconto do cupom é calculado só sobre as peças fora da
-- SALE; sacola só com peças da SALE não aceita o cupom. Marcado no painel (aba Cupons).
-- check_coupon passa a devolver o campo para a sacola e o checkout.
-- O MIRELA10 (influenciadora, criado em 03/12/2026) foi criado para não valer na SALE.
-- Para voltar atrás: alter table public.coupons drop column exclude_sale; e a check_coupon de cupons.sql.

alter table public.coupons
  add column if not exists exclude_sale boolean not null default false;

create or replace function public.check_coupon(p_code text, p_cpf text default null, p_email text default null)
returns jsonb
language plpgsql
stable
set search_path to 'public'
as $function$
declare
  v_coupon public.coupons%rowtype;
  v_reason text;
begin
  select * into v_coupon from public.coupons where code = upper(trim(p_code));
  v_reason := public.coupon_block_reason(v_coupon, p_cpf, p_email);
  if v_reason is not null then
    return jsonb_build_object('ok', false, 'reason', v_reason);
  end if;
  return jsonb_build_object(
    'ok', true,
    'coupon', jsonb_build_object(
      'id', v_coupon.id,
      'code', v_coupon.code,
      'discount_type', v_coupon.discount_type,
      'discount_value', v_coupon.discount_value,
      'exclude_sale', v_coupon.exclude_sale
    )
  );
end;
$function$;

update public.coupons set exclude_sale = true, updated_at = now() where code = 'MIRELA10';
