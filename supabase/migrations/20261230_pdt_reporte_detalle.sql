-- Detalle descargable de actividades: consecutivo «No. Doc.» y una fila por sector y material.
--
-- ⚠ Proyecto COMPARTIDO: todo lleva prefijo `pdt_` y es ADITIVO.
--
-- ⚠ ANTES DE APLICAR: escribe abajo (v_inicio) el primer «No. Doc.» de la app, el siguiente al
--   último de tu registro actual. Mientras siga en null, la migración se detiene sin cambiar nada.
--
-- El consecutivo va en su propia tabla: `pdt_espejo_guardar` borra y reinserta las actividades en
-- cada guardado de la visita, así que una columna en `pdt_actividades` se renumeraría.

begin;

create sequence if not exists pdt_no_doc_seq;

do $$
declare
    v_inicio bigint := 1;   -- ← primer «No. Doc.»
begin
    if to_regclass('public.pdt_actividad_folio') is not null then return; end if;
    if v_inicio is null then
        raise exception 'Falta v_inicio: escribe el primer «No. Doc.» en esta migración.';
    end if;
    perform setval('pdt_no_doc_seq', v_inicio, false);
end $$;

create table if not exists pdt_actividad_folio (
    id_actividad text primary key,
    no_doc       bigint not null unique
);
alter table pdt_actividad_folio enable row level security;

create or replace function pdt_asignar_no_doc()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
    -- El `if` evita gastar un número en cada reinserción (dejaría huecos).
    if new.guardada_momento is not null
       and not exists (select 1 from pdt_actividad_folio where id_actividad = new.id) then
        insert into pdt_actividad_folio (id_actividad, no_doc)
        values (new.id, nextval('pdt_no_doc_seq'))
        on conflict (id_actividad) do nothing;
    end if;
    return new;
end;
$$;
revoke execute on function pdt_asignar_no_doc() from public, anon, authenticated;

drop trigger if exists trg_pdt_no_doc on pdt_actividades;
create trigger trg_pdt_no_doc after insert or update of guardada_momento on pdt_actividades
    for each row execute function pdt_asignar_no_doc();

-- Las actividades que ya existen se numeran en el orden en que se cargaron.
do $$
declare
    r record;
begin
    for r in
        select a.id from pdt_actividades a
        where a.guardada_momento is not null
          and not exists (select 1 from pdt_actividad_folio f where f.id_actividad = a.id)
        order by a.guardada_momento, a.id
    loop
        insert into pdt_actividad_folio (id_actividad, no_doc) values (r.id, nextval('pdt_no_doc_seq'));
    end loop;
end $$;

-- Mismo alcance que `pdt_reporte_actividades`, evaluado sector por sector.
create or replace function pdt_reporte_detalle(
    p_correo text, p_desde date default null, p_hasta date default null,
    p_todas boolean default false
)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
    with mis_sectores as (
        select sector from pdt_sectores_de_gerente(p_correo)
    ), base as (
        select a.id as id_actividad, a.id_visita, a.tipo, s.nombre as sector,
               v.cliente, v.hospital, coalesce(v.es_prospecto, false) as es_prospecto,
               v.educador, v.educador_correo,
               a.contacto_nombre, a.contacto_cargo, a.contacto_servicio,
               coalesce(nullif(a.resultado_seguimiento, ''), a.resultado) as resultado,
               (a.guardada_momento at time zone 'America/Mexico_City')::date as fecha_carga,
               coalesce(a.fecha_documento, v.dia) as fecha_documento,
               pdt_jefe_de_en_fecha(v.educador_correo, coalesce(a.fecha_documento, v.dia)) as jefe_correo,
               a.evidencia_url
        from pdt_actividades a
        join pdt_visitas v on v.id = a.id_visita
        join pdt_sectores s on s.id_visita = a.id_visita
             and (s.id = a.id_sector or s.id = any(coalesce(a.sectores_ids, '{}'::text[])))
        where a.guardada_momento is not null
    ), visibles as (
        select b.* from base b
        where (p_todas or lower(trim(b.educador_correo)) = lower(trim(p_correo)) or
              (b.jefe_correo = lower(trim(p_correo)) and exists (select 1 from mis_sectores ms where ms.sector = b.sector)))
          and (p_desde is null or b.fecha_documento >= p_desde)
          and (p_hasta is null or b.fecha_documento <= p_hasta)
    )
    select coalesce(jsonb_agg(jsonb_build_object(
        'no_doc', f.no_doc, 'id_actividad', x.id_actividad,
        'fecha_carga', to_char(x.fecha_carga, 'YYYY-MM-DD'),
        'fecha_documento', to_char(x.fecha_documento, 'YYYY-MM-DD'),
        'educador', x.educador, 'educador_correo', x.educador_correo, 'tipo', x.tipo,
        'cliente', x.cliente, 'hospital', x.hospital, 'es_prospecto', x.es_prospecto,
        'sector', x.sector, 'material', m.material, 'folio', m.origen, 'resultado', x.resultado,
        'contacto_nombre', x.contacto_nombre, 'contacto_cargo', x.contacto_cargo,
        'contacto_servicio', x.contacto_servicio,
        'gerencia_marca', ju.nombre,
        'gerente_sector', (
            select string_agg(coalesce(u.nombre, gs.gerente_correo), ', ' order by gs.gerente_correo)
            from pdt_gerente_sector gs
            left join pdt_usuarios u on lower(trim(u.correo)) = lower(trim(gs.gerente_correo))
            where gs.sector = x.sector),
        'evidencia_link', coalesce(e.drive_url,
                                   case when x.evidencia_url ~* '^https?://' then x.evidencia_url end),
        'evidencia_archivo', (e.ruta is not null)
    ) order by f.no_doc, x.sector, m.material), '[]'::jsonb)
    from visibles x
    left join pdt_actividad_folio f on f.id_actividad = x.id_actividad
    left join pdt_materiales m on m.id_actividad = x.id_actividad
    left join pdt_evidencias e on e.id = x.id_actividad and e.eliminada_en is null
    left join pdt_usuarios ju on lower(trim(ju.correo)) = x.jefe_correo
$$;

revoke execute on function pdt_reporte_detalle(text, date, date, boolean) from public, anon, authenticated;
grant execute on function pdt_reporte_detalle(text, date, date, boolean) to service_role;

commit;
