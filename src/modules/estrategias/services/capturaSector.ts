/**
 * Captura de "Generar visita" por sector y grupo de artículo.
 *
 * Cada sector seleccionado tiene su propia tarjeta; si trabaja varios grupos de artículo, cada
 * grupo lleva su objetivo, solicitante y origen (con la opción de copiar el del grupo anterior).
 * La visita guarda UN objetivo / solicitante / origen por sector, así que al final se consolidan.
 * Funciones puras: sin almacenamiento ni React, para probar las reglas solas.
 */

import type { DatosGrupo, Estrategia, Sector } from '@core/tipos';
import { claveTexto } from '@shared/services/texto';

export type { DatosGrupo };

export const GRUPO_VACIO: DatosGrupo = { objetivo: '', origen: [], solicitado: '' };

/** Sin grupo de artículo el sector es una sola unidad de captura: la clave termina en '|'. */
export const claveGrupo = (sector: string, grupo?: string) => `${sector}|${grupo || ''}`;

export interface SectorACapturar {
    sector: string;
    /** Grupos distintos de las estrategias elegidas ('' = estrategia sin grupo). */
    grupos: string[];
}

export function sectoresACapturar(seleccionadas: Estrategia[]): SectorACapturar[] {
    // Variantes de escritura del mismo sector son una sola tarjeta; se conserva el primer nombre.
    const mapa = new Map<string, { sector: string; grupos: Set<string> }>();
    for (const e of seleccionadas) {
        if (!e.sector) continue;
        const k = claveTexto(e.sector);
        const previo = mapa.get(k) ?? { sector: e.sector, grupos: new Set<string>() };
        previo.grupos.add(e.grupo_articulo || '');
        mapa.set(k, previo);
    }
    return [...mapa.values()].map(({ sector, grupos }) => ({ sector, grupos: [...grupos] }));
}

const completo = (d?: DatosGrupo) =>
    !!d && d.objetivo.trim() !== '' && d.origen.length > 0 && d.solicitado.trim() !== '';

/** Un sector está completo cuando TODOS sus grupos tienen objetivo, origen y solicitado por. */
export function sectorCompleto(s: SectorACapturar, datos: Record<string, DatosGrupo>): boolean {
    return s.grupos.every(g => completo(datos[claveGrupo(s.sector, g)]));
}

/** Lo que falta, por sector: `[]` cuando ya se puede generar. */
export function faltantes(sectores: SectorACapturar[], datos: Record<string, DatosGrupo>): string[] {
    return sectores.filter(s => !sectorCompleto(s, datos)).map(s => s.sector);
}

const unicos = (xs: string[]) => [...new Set(xs.map(x => x.trim()).filter(Boolean))];

/**
 * Consolida lo capturado por grupo en lo que guarda la visita por sector. Con más de un grupo el
 * objetivo se antepone con el nombre del grupo; si es el mismo texto para todos, se escribe una vez.
 */
export function consolidarPorSector(sectores: SectorACapturar[], datos: Record<string, DatosGrupo>) {
    const objetivos: Record<string, string> = {};
    const origenes: Record<string, string[]> = {};
    const solicitados: Record<string, string> = {};

    for (const { sector, grupos } of sectores) {
        const filas = grupos.map(g => ({ grupo: g, d: datos[claveGrupo(sector, g)] ?? GRUPO_VACIO }));
        const textos = unicos(filas.map(f => f.d.objetivo));

        objetivos[sector] = filas.length === 1 || textos.length <= 1
            ? (textos[0] ?? '')
            : filas.filter(f => f.d.objetivo.trim())
                .map(f => (f.grupo ? `${f.grupo}: ${f.d.objetivo.trim()}` : f.d.objetivo.trim()))
                .join('; ');
        origenes[sector] = unicos(filas.flatMap(f => f.d.origen));
        solicitados[sector] = unicos(filas.map(f => f.d.solicitado)).join(', ');
    }
    return { objetivos, origenes, solicitados };
}

/**
 * Lo capturado por grupo en un sector ya creado. Si la visita no trae el detalle (anterior a esto,
 * o bajada del servidor, que solo guarda el consolidado) se reconstruye desde el consolidado:
 * "GRUPO: texto; …" se reparte, y un texto único vale para todos.
 */
export function datosPorGrupo(
    sector: Pick<Sector, 'objetivo' | 'origen' | 'solicitado_por' | 'objetivos_grupo'>,
    grupos: string[]
): Record<string, DatosGrupo> {
    const total = sector.objetivo || '';
    const tramos = total.split('; ');
    const repartido = grupos.some(g => g && tramos.some(t => t.startsWith(`${g}: `)));
    return Object.fromEntries(grupos.map(g => {
        const guardado = sector.objetivos_grupo?.[g];
        if (guardado) return [g, guardado];
        if (sector.objetivos_grupo) return [g, GRUPO_VACIO];
        const propio = tramos.find(t => g && t.startsWith(`${g}: `));
        return [g, {
            objetivo: repartido ? (propio?.slice(g.length + 2) ?? '') : total,
            origen: [...(sector.origen || [])],
            solicitado: sector.solicitado_por || ''
        }];
    }));
}

/** Guarda el detalle por grupo y actualiza el consolidado que leen Sheets y el resto de la app. */
export function aplicarDatosPorGrupo(sector: Sector, grupos: string[], porGrupo: Record<string, DatosGrupo>): void {
    const datos = Object.fromEntries(grupos.map(g => [claveGrupo(sector.nombre, g), porGrupo[g] ?? GRUPO_VACIO]));
    const c = consolidarPorSector([{ sector: sector.nombre, grupos }], datos);
    sector.objetivos_grupo = porGrupo;
    sector.objetivo = c.objetivos[sector.nombre] ?? '';
    sector.origen = c.origenes[sector.nombre] ?? [];
    sector.solicitado_por = c.solicitados[sector.nombre] ?? '';
}

/** Grupos de un sector a los que les falta algún dato. */
export function gruposIncompletos(porGrupo: Record<string, DatosGrupo>): string[] {
    return Object.entries(porGrupo).filter(([, d]) => !completo(d)).map(([g]) => g || 'sin grupo');
}
