-- Bag Escócia e Bag Genebra passam a seguir o preço do produto pai da Olist (aplicado em 09/12/2026).
--
-- A loja mudou o preço das duas na Olist para R$ 499, mas a mudança foi feita no produto pai e
-- as cores (variações) continuaram com o preço antigo (Escócia R$ 529, Genebra R$ 519). O site
-- seguia o preço das cores e não mudou. Com os produtos nesta lista, o site usa o preço do pai.
-- Daqui em diante a sincronização faz isso sozinha: quando o preço do produto pai muda na Olist e
-- o das cores não, o produto entra nesta lista (ver backend/olist-price-source.js).

update public.kv_store_48db9b7e
set value = jsonb_build_object(
        'product_ids', (
            select jsonb_agg(distinct id)
            from jsonb_array_elements_text(
                coalesce(value->'product_ids', '[]'::jsonb) ||
                '["026df496-6f94-44d8-8a91-39f1bae6ea2a", "0fa62d6c-ad1f-4266-a897-747fa334e42f"]'::jsonb
            ) as ids(id)
        ),
        'names', (
            select jsonb_agg(distinct name order by name)
            from jsonb_array_elements_text(
                coalesce(value->'names', '[]'::jsonb) || '["Bag Escócia", "Bag Genebra"]'::jsonb
            ) as names(name)
        ),
        'updated_at', now()
    )
where key = 'olist_parent_price_products';
