-- Dois banners novos no fim do carrossel do topo ("It-bag energy." e "New year, new bag.").
-- Aplicar DEPOIS do merge, com os arquivos de assets/banners já no ar. Rodar de novo não repete.
-- Para tirar ou mudar a ordem: painel > Banners.
update kv_store_48db9b7e
set value = value
    || jsonb_build_object(
        'images', (value->'images') || '["/assets/banners/it-bag-energy-full.webp", "/assets/banners/new-year-new-bag-full.webp"]'::jsonb,
        'sizes', coalesce(value->'sizes', '{}'::jsonb) || '{"/assets/banners/it-bag-energy-full.webp": [2400, 960], "/assets/banners/new-year-new-bag-full.webp": [2400, 960]}'::jsonb,
        'updated_at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
where key = 'site_carousel_images'
  and not (value->'images' ?| array['/assets/banners/it-bag-energy-full.webp', '/assets/banners/new-year-new-bag-full.webp'])
returning value->'images' as images;
