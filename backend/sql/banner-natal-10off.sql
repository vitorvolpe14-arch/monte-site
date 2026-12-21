-- Banner de Natal do topo sem o cupom (o desconto do site é automático): a primeira foto do
-- carrossel passa a ser assets/banners/natal-10off.webp, publicada junto com o site.
-- Aplicar DEPOIS do merge, para o arquivo já estar no ar.
-- A foto anterior continua no bucket; para voltar, ponha o endereço dela em images[0]:
-- https://uvrhougaurupvkxmezwy.supabase.co/storage/v1/object/public/product-images/carousel/1797429154917-2c263a845a-image.webp
-- "share" (prévia do link) era da foto antiga; o painel gera outra ao ser aberto.
update kv_store_48db9b7e
set value = jsonb_set(
      jsonb_set(value - 'share', '{images,0}', '"/assets/banners/natal-10off.webp"'),
      '{sizes,/assets/banners/natal-10off.webp}', '[2880,1440]')
    || jsonb_build_object('updated_at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
where key = 'site_carousel_images'
  and value->'images'->>0 = 'https://uvrhougaurupvkxmezwy.supabase.co/storage/v1/object/public/product-images/carousel/1797429154917-2c263a845a-image.webp'
returning value->'images' as images;
