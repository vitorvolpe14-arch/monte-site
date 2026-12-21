-- Barra do topo: acento em "CRÉDITO".
update kv_store_48db9b7e
set value = replace(value::text, 'NO CREDITO', 'NO CRÉDITO')::jsonb
where key = 'store_top_bar' and value::text like '%NO CREDITO%'
returning value;
