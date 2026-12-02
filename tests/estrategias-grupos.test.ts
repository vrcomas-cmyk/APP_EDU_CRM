import { describe, test, expect } from 'vitest';
import { sectoresACapturar, datosPorGrupo, aplicarDatosPorGrupo, gruposIncompletos } from '../src/modules/estrategias/services/capturaSector';
import { estrategiasDeSector } from '../src/modules/sectores/validators/requisitos';
import type { Estrategia, Sector } from '../src/core/tipos';

const estr = (id: string, sector: string, grupo: string) => ({ id, cliente: 'C', sector, grupo_articulo: grupo }) as Estrategia;

describe('sector escrito distinto', () => {
    test('SUTURAS y "Suturas " son el mismo sector', () => {
        const lista = [estr('1', 'SUTURAS', 'Nylon'), estr('2', 'Suturas ', 'Seda')];
        expect(estrategiasDeSector({ ids_estrategias: ['1', '2'] }, lista, 'Suturas')).toHaveLength(2);
        expect(sectoresACapturar(lista)).toEqual([{ sector: 'SUTURAS', grupos: ['Nylon', 'Seda'] }]);
    });
});

describe('captura por grupo en la visita', () => {
    const grupos = ['Nylon', 'Seda'];

    test('reconstruye el detalle desde el consolidado', () => {
        const d = datosPorGrupo({ objetivo: 'Nylon: probar; Seda: vender', origen: ['X'], solicitado_por: 'Ana' }, grupos);
        expect(d.Nylon!.objetivo).toBe('probar');
        expect(d.Seda!.objetivo).toBe('vender');
        expect(gruposIncompletos(d)).toEqual([]);
    });

    test('guarda detalle y consolidado, y dice qué grupo falta', () => {
        const s = { id: 's', nombre: 'SUTURAS', objetivo: '', origen: [], actividades: [] } as unknown as Sector;
        const d = datosPorGrupo(s, grupos);
        aplicarDatosPorGrupo(s, grupos, { ...d, Nylon: { objetivo: 'probar', origen: ['X'], solicitado: 'Ana' } });
        expect(s.objetivo).toBe('probar');
        expect(s.solicitado_por).toBe('Ana');
        expect(gruposIncompletos(datosPorGrupo(s, grupos))).toEqual(['Seda']);
    });
});
