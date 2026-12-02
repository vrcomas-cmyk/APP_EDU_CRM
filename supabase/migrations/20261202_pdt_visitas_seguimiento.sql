-- Cita de seguimiento: una visita puede apuntar a la que la originó.
-- Las funciones se parchan sobre su definición viva (igual que 20260930c).

alter table pdt_visitas add column if not exists id_visita_origen text;
alter table pdt_visitas add column if not exists motivo_seguimiento text;

do $$
declare
    f record;
    d text;
begin
    select pg_get_functiondef(p.oid) into d
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = 'pdt_espejo_guardar';

    if d not like '%id_visita_origen%' then
        d := replace(d, 'notas, id_estrategia,', 'notas, id_visita_origen, motivo_seguimiento, id_estrategia,');
        d := replace(d, 'v->>''notas'', v->>''id_estrategia'',',
            'v->>''notas'', v->>''id_visita_origen'', v->>''motivo_seguimiento'', v->>''id_estrategia'',');
        d := replace(d, 'id_estrategia = excluded.id_estrategia,',
            'id_estrategia = excluded.id_estrategia, id_visita_origen = excluded.id_visita_origen, '
            || 'motivo_seguimiento = excluded.motivo_seguimiento,');
        if d not like '%id_visita_origen = excluded.id_visita_origen%'
           or d not like '%v->>''motivo_seguimiento''%' then
            raise exception 'pdt_espejo_guardar: no se pudo parchar (la definición cambió)';
        end if;
        execute d;
    end if;

    for f in
        select p.oid
          from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public' and p.proname = 'pdt_visitas_en_alcance'
    loop
        d := pg_get_functiondef(f.oid);
        if d not like '%id_visita_origen%' then
            d := replace(d, '''id_estrategia'', v.id_estrategia,',
                '''id_visita_origen'', v.id_visita_origen, ''motivo_seguimiento'', v.motivo_seguimiento, '
                || '''id_estrategia'', v.id_estrategia,');
            if d not like '%id_visita_origen%' then
                raise exception 'pdt_visitas_en_alcance: no se pudo parchar (la definición cambió)';
            end if;
            execute d;
        end if;
    end loop;
end $$;
