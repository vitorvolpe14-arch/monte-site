-- Menos permissões no banco (30/12/2026).
--
-- O site e o painel falam com o Supabase só pelo servidor (service_role). As contas públicas
-- (anon, authenticated) só precisam ler produtos e cores; a RLS já barrava a gravação, e aqui a
-- permissão sai também: se um dia alguém criar uma política errada, ninguém de fora grava.
revoke insert, update, delete, truncate, references, trigger on public.products from anon, authenticated;
revoke insert, update, delete, truncate, references, trigger on public.product_variants from anon, authenticated;
