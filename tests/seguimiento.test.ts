import { test, expect } from 'vitest';
import { crearSeguimiento } from '../src/modules/visitas/services/fabricas';
import { visita, sector } from './ayuda/fixtures.js';

test('la cita de seguimiento queda enlazada, con los mismos sectores y sin fecha', () => {
    const original = visita({ id: 'v1', cliente: 'C', ids_estrategias: ['e1'], sectores: [sector({ nombre: 'GASAS' })] });
    let n = 0;
    const s = crearSeguimiento(original as never, null, (p: string) => `${p}-${++n}`);
    expect(s.id_visita_origen).toBe('v1');
    expect(s.ids_estrategias).toEqual(['e1']);
    expect(s.sectores!.map(x => x.nombre)).toEqual(['GASAS']);
    expect(s.sectores![0]!.actividades).toEqual([]);
    expect([s.dia, s.hora_inicio, s.hora_fin]).toEqual(['', '', '']);
    expect(s.borrador).toBe(true);
});

test('solo pasan los sectores elegidos y sus estrategias', () => {
    const original = visita({
        id: 'v2', ids_estrategias: ['e1', 'e2'],
        sectores: [sector({ id: 'a', nombre: 'GASAS' }), sector({ id: 'b', nombre: 'SUTURAS' })]
    });
    let n = 0;
    const s = crearSeguimiento(original as never, null, (p: string) => `${p}-${++n}`, {
        sectorIds: ['b'], estrategias: [{ id: 'e1', sector: 'GASAS' }, { id: 'e2', sector: 'Suturas' }]
    });
    expect(s.sectores!.map(x => x.nombre)).toEqual(['SUTURAS']);
    expect(s.ids_estrategias).toEqual(['e2']);
    expect(s.id_estrategia).toBe('e2');
});
