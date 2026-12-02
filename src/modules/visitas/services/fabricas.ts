/**
 * Cómo nace una visita.
 *
 * Funciones puras: reciben lo que necesitan y devuelven el objeto. No tocan almacenamiento ni
 * generan efectos, para que la regla de qué se copia y qué no pueda probarse sin montar nada.
 */

import type { Visita, Sector, Sesion, DatosGrupo } from '@core/tipos';
import { claveTexto } from '@shared/services/texto';

/** Se inyecta para que estas fábricas sean deterministas en las pruebas. */
export type GeneradorId = (prefijo: string) => string;

export interface DatosNuevaVisita {
    dia?: string;
    hora_inicio?: string;
    hora_fin?: string;
    /** Prellenados al generar la visita desde una Estrategia — igual que arrastrar sobre el
     *  calendario, esto no es un valor por defecto: el clic en la Estrategia ya eligió cliente
     *  y sectores, así que llegan puestos en vez de obligar a repetirlos a mano. */
    cliente?: string;
    zona?: string;
    ejecutivo?: string;
    id_estrategia?: string;
    /** Todas las estrategias que entran a la visita (ver `Visita.ids_estrategias`). */
    ids_estrategias?: string[];
    sectorNombres?: string[];
    /** Objetivo de la visita por sector (nombre → texto), capturado al generarla desde Estrategias. */
    objetivos?: Record<string, string>;
    /** Origen de la actividad por sector (nombre → opciones), capturado al generarla desde Estrategias. */
    origenes?: Record<string, string[]>;
    /** Quién solicita la actividad por sector (nombre → texto). */
    solicitados?: Record<string, string>;
    /** Detalle por grupo de artículo (sector → grupo → datos), solo en sectores con varios. */
    objetivosGrupo?: Record<string, Record<string, DatosGrupo>>;
}

/**
 * Una visita nueva nace como BORRADOR: no existe para nadie hasta que se guarde.
 *
 * Fecha y horario llegan VACÍOS a propósito. Antes se sembraban con hoy y 09:00, y bastaba
 * abrir el formulario sin querer para dejar una cita real en el calendario con una fecha que
 * nadie eligió. Un campo vacío obliga a decidir; uno prellenado se acepta sin leerlo.
 *
 * La excepción es arrastrar sobre el calendario: ahí el gesto YA eligió día y horas, así que
 * llegan puestas. Eso no es un valor por defecto, es lo que el usuario acaba de señalar.
 */
export function nuevaVisita(
    {
        dia = '', hora_inicio = '', hora_fin = '',
        cliente = '', zona, ejecutivo, id_estrategia, ids_estrategias, sectorNombres, objetivos,
        origenes, solicitados, objetivosGrupo
    }: DatosNuevaVisita,
    sesion: Sesion | null,
    nuevoId: GeneradorId
): Visita {
    const ahora = new Date().toISOString();
    const sectores: Sector[] = (sectorNombres || []).map(nombre => ({
        id: nuevoId('s'),
        creado: ahora,
        nombre,
        objetivo: objetivos?.[nombre]?.trim() || '',
        origen: [...(origenes?.[nombre] || [])],
        ...(solicitados?.[nombre]?.trim() ? { solicitado_por: solicitados[nombre]!.trim() } : {}),
        ...(objetivosGrupo?.[nombre] ? { objetivos_grupo: objetivosGrupo[nombre] } : {}),
        actividades: [],
        // Estos vienen de la agenda o de una Estrategia, no se agregaron sobre la marcha.
        programado: true
    }));

    // `id_estrategia` (la primera) se conserva: Sheets, indicadores y visitas ya guardadas lo leen.
    const ids = [...new Set([...(ids_estrategias || []), ...(id_estrategia ? [id_estrategia] : [])])];

    return {
        id: nuevoId('v'),
        // Cuándo se generó el registro: es la fecha de captura, que no se confunde con el día de la
        // visita ni con la fecha del documento.
        creada: ahora,
        educador: sesion?.nombre || '',
        educador_correo: sesion?.correo || '',
        cliente,
        zona,
        ejecutivo,
        id_estrategia: ids[0],
        ...(ids.length ? { ids_estrategias: ids } : {}),
        hospital: '',
        dia, hora_inicio, hora_fin,
        estado: 'programada',
        reagendas: [],
        sectores,
        sincronizado: false,
        borrador: true
    };
}

/**
 * Duplicar copia la ESTRUCTURA, nunca lo que pasó en sitio.
 *
 * Una visita se repite mucho por cliente: mismo hospital, mismos sectores con el mismo
 * objetivo. Eso se copia porque es la plantilla de trabajo.
 *
 * Lo que NO se copia son las actividades, el check-in/out y las evidencias, y no es una
 * omisión por comodidad: son el registro de que alguien estuvo en un lugar a una hora e hizo
 * algo. Arrastrarlos a una visita nueva fabricaría un hecho que no ocurrió, con foto y todo.
 *
 * Los sectores se copian con id NUEVO. Reusar el id haría que ambas visitas apuntaran al mismo
 * sector, y un comentario escrito en una aparecería en la otra.
 */
export function duplicarVisita(
    original: Visita,
    sesion: Sesion | null,
    nuevoId: GeneradorId
): Visita {
    const ahora = new Date().toISOString();
    const sectores: Sector[] = (original.sectores || []).map(s => ({
        id: nuevoId('s'),
        creado: ahora,
        nombre: s.nombre,
        objetivo: s.objetivo || '',
        origen: [...(s.origen || [])],
        solicitado_por: s.solicitado_por || '',
        actividades: []
    }));

    return {
        id: nuevoId('v'),
        // Es un registro NUEVO: su fecha de captura es hoy, no la de la original.
        creada: ahora,
        // El educador es quien duplica, no quien hizo la original: la visita nueva es suya.
        educador: sesion?.nombre || original.educador || '',
        educador_correo: sesion?.correo || original.educador_correo || '',
        cliente: original.cliente || '',
        hospital: original.hospital || '',
        dia: original.dia,
        hora_inicio: original.hora_inicio,
        hora_fin: original.hora_fin,
        estado: 'programada',
        reagendas: [],
        sectores,
        sincronizado: false,
        borrador: true
    };
}

/**
 * Cita de regreso a partir de una visita (p. ej. "recoger una evidencia"): mismo cliente,
 * hospital, sectores y estrategias, enlazada con la original. Fecha y horario van vacíos.
 */
export function crearSeguimiento(
    original: Visita,
    sesion: Sesion | null,
    nuevoId: GeneradorId,
    /** Qué sectores necesitan seguimiento (sin esto, todos) y las estrategias, para vincular solo las suyas. */
    opciones: { sectorIds?: string[]; estrategias?: { id: string; sector?: string }[] } = {}
): Visita {
    const elegidos = (original.sectores || []).filter(s => !opciones.sectorIds || opciones.sectorIds.includes(s.id));
    const nombres = new Set(elegidos.map(s => claveTexto(s.nombre)));
    // Una estrategia sale solo si se sabe que su sector quedó fuera.
    const sectorDe = new Map((opciones.estrategias || []).map(e => [e.id, e.sector]));
    const ids = (original.ids_estrategias?.length ? original.ids_estrategias
        : original.id_estrategia ? [original.id_estrategia] : [])
        .filter(id => !sectorDe.get(id) || nombres.has(claveTexto(sectorDe.get(id))));
    return {
        ...duplicarVisita({ ...original, sectores: elegidos }, sesion, nuevoId),
        dia: '',
        hora_inicio: '',
        hora_fin: '',
        ...(original.tipo ? { tipo: original.tipo, motivo: original.motivo } : {}),
        zona: original.zona,
        ejecutivo: original.ejecutivo,
        ...(original.es_prospecto ? { es_prospecto: true } : {}),
        id_estrategia: ids[0],
        ...(ids.length ? { ids_estrategias: ids } : {}),
        id_visita_origen: original.id,
        motivo_seguimiento: ''
    };
}

/**
 * El sello que se estampa al guardar. Sella la visita y, en el mismo acto, sus sectores: a
 * partir de ese clic objetivo, origen y solicitado_por dejan de editarse.
 */
export function selloDeGuardado(sesion: Sesion | null, ahora: Date = new Date()) {
    return { momento: ahora.toISOString(), usuario: sesion?.nombre || '' };
}

/**
 * Aplica el sello a una visita: le quita el borrador y sella los sectores que no lo estuvieran.
 *
 * Los ya sellados no se tocan. En una visita ya guardada se pueden agregar sectores nuevos, y
 * volver a estampar los viejos reescribiría la fecha en que de verdad se registraron.
 */
export function sellarVisita(visita: Visita, sello: ReturnType<typeof selloDeGuardado>): void {
    delete visita.borrador;
    (visita.sectores || []).forEach(s => {
        if (!s.guardado) s.guardado = { ...sello };
    });
}
