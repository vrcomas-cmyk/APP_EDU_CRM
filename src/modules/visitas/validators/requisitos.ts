/**
 * Qué exige una visita para poder existir.
 *
 * Vive aparte del componente a propósito: es la regla de negocio que decide si el botón
 * Guardar se habilita, y necesita poder probarse sin montar una pantalla.
 *
 * El orden de la lista importa. Se lee tal cual en el pie del formulario —"Falta Cliente ·
 * Hospital · Fecha"— así que sigue el orden en que aparecen los campos: una lista que salta
 * de arriba abajo obliga a buscar cada cosa.
 */

import type { Visita } from '@core/tipos';
import { esVisitaCliente, clientesEnMisZonas, esRequeridoEn, leerEstrategias, sectores, estadoCatalogo } from '@core/puente';
import { idsEstrategiasDe } from '@modules/estrategias/services/vinculo';

/**
 * Lo que se exige POR DEFECTO. Hospital, Motivo y "Al menos un sector" los puede cambiar
 * Administración (Formularios → Visita); Educador, Cliente, Fecha y Horario no: los necesitan
 * la agenda y los reportes.
 */
export const CAMPOS_REQUERIDOS = [
    'Educador', 'Cliente', 'Hospital', 'Fecha', 'Hora de inicio', 'Hora de término',
    'Al menos un sector'
] as const;

/** Lo mismo, para una visita administrativa o de evento: Cliente/Hospital/Sector no aplican
 *  —no hay a quién visitar—, y en su lugar el motivo es lo que dice qué es. */
export const CAMPOS_REQUERIDOS_NO_CLIENTE = [
    'Educador', 'Motivo', 'Fecha', 'Hora de inicio', 'Hora de término'
] as const;

const lleno = (v: string | undefined) => Boolean(v && v.trim());

/**
 * Lo que falta para poder guardar. Devuelve `[]` cuando ya se puede.
 *
 * Se devuelve la LISTA y no un booleano porque el pie la muestra: un botón gris sin explicar
 * por qué se interpreta como que la app está rota, y el usuario deja de intentarlo.
 */
export function faltaParaGuardar(visita: Visita): string[] {
    const falta: string[] = [];
    const cliente = esVisitaCliente(visita);

    if (!lleno(visita.educador)) falta.push('Educador');

    if (cliente) {
        if (!lleno(visita.cliente)) {
            falta.push('Cliente');
        } else if (!visita.es_prospecto) {
            // Solo se puede guardar con un cliente del catálogo o marcado como prospecto — un
            // texto escrito a medias que no coincide con ninguno no basta. Si el catálogo
            // todavía no cargó (`length === 0`, típico sin conexión en el primer arranque) no
            // se bloquea: no hay nada honesto contra qué comparar, y negar el guardado por una
            // descarga pendiente sería peor que dejar pasar el dato tal cual se escribió.
            const catalogo = clientesEnMisZonas();
            if (catalogo.length > 0 && !catalogo.includes(visita.cliente!)) {
                falta.push('Cliente (elige uno del catálogo o marca "Es un prospecto")');
            }
        }
        if (esRequeridoEn('visita', 'hospital') && !lleno(visita.hospital)) falta.push('Hospital');
    } else {
        // Nada que visitar: lo que identifica el bloque es por qué existe, no a quién.
        if (esRequeridoEn('visita', 'motivo') && !lleno(visita.motivo)) falta.push('Motivo');
    }

    if (!visita.dia) falta.push('Fecha');
    if (!visita.hora_inicio) falta.push('Hora de inicio');
    if (!visita.hora_fin) falta.push('Hora de término');

    // El horario no solo tiene que estar: tiene que tener sentido.
    //
    // El formulario ya impide teclear un fin anterior al inicio, pero un rango puede llegar
    // YA invertido desde fuera —el calendario lo producía al arrastrar contra el borde
    // inferior de la rejilla— y entonces esa validación nunca llega a correr. Comprobarlo
    // aquí lo cubre venga de donde venga.
    if (visita.hora_inicio && visita.hora_fin && visita.hora_fin <= visita.hora_inicio) {
        falta.push('Un horario válido (el término debe ser posterior al inicio)');
    }

    // Solo la visita a cliente exige sector: una administrativa o de evento nace con el suyo
    // propio al guardar (ver `sellarVisita`), sin catálogo que elegir.
    // Si la descarga falló y no hay ni un sector que elegir, no se exige: la cita se puede agendar
    // y el sector se agrega cuando cargue el catálogo.
    const sinSectoresQueElegir = Boolean(estadoCatalogo().error) && sectores().length === 0;
    if (cliente && esRequeridoEn('visita', 'sectores') && !(visita.sectores || []).length && !sinSectoresQueElegir) {
        falta.push('Al menos un sector');
    }

    // Una visita generada desde una Estrategia no se guarda con un sector sin objetivo: sin él
    // no queda claro qué se iba a lograr, que es justo para lo que se creó la visita.
    const ids = idsEstrategiasDe(visita);
    if (cliente && ids.length) {
        const sectoresDeEstrategia = new Set(
            leerEstrategias().filter(e => ids.includes(e.id)).map(e => e.sector).filter(Boolean)
        );
        for (const s of visita.sectores || []) {
            if (!sectoresDeEstrategia.has(s.nombre)) continue;
            if (!lleno(s.objetivo)) falta.push(`Objetivo de la visita (${s.nombre})`);
            if (!(s.origen || []).length) falta.push(`Origen de la actividad (${s.nombre})`);
            if (!lleno(s.solicitado_por)) falta.push(`Solicitado por (${s.nombre})`);
        }
    }

    return falta;
}

export function sePuedeGuardar(visita: Visita): boolean {
    return faltaParaGuardar(visita).length === 0;
}

/**
 * ¿Hay algo capturado que se perdería al descartar?
 *
 * Se pregunta antes de cerrar un borrador. No incluye al educador: viene de la sesión, no lo
 * escribió nadie, y preguntar por él haría que un formulario recién abierto y vacío pidiera
 * confirmación para cerrarse — que es cómo se enseña a la gente a decir que sí sin leer.
 */
export function tieneCapturaPerdible(visita: Visita): boolean {
    return Boolean(
        lleno(visita.cliente) ||
        lleno(visita.hospital) ||
        lleno(visita.motivo) ||
        visita.dia ||
        (visita.sectores || []).length
    );
}
