-- Banner de Natal com "10% OFF NO PIX" e "5% OFF NO CARTÃO": troca a primeira foto do
-- carrossel (depois de banner-natal-10off.sql) por assets/banners/natal-pix-cartao.webp.
-- Aplicar DEPOIS do merge, para o arquivo já estar no ar.
-- Só troca se a primeira foto ainda for a anterior (não desfaz uma mudança feita no painel).
update kv_store_48db9b7e
set value = jsonb_set(
      jsonb_set(value - 'share', '{images,0}', '"/assets/banners/natal-pix-cartao.webp"'),
      '{sizes,/assets/banners/natal-pix-cartao.webp}', '[2880,1440]')
    || jsonb_build_object('updated_at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
where key = 'site_carousel_images'
  and value->'images'->>0 = '/assets/banners/natal-10off.webp'
returning value->'images' as images;
