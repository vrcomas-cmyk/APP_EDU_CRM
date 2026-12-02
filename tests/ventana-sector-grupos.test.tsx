// @vitest-environment happy-dom
import { test, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { limpiarAlmacen } from './entorno.js';
import { agregarVisita, leerVisitas, guardarEstrategias } from '../js/storage.js';
import { visita, sector } from './ayuda/fixtures.js';
import { VentanaSector } from '../src/modules/sectores/components/VentanaSector';

beforeEach(() => limpiarAlmacen());
afterEach(() => cleanup());

test('un sector con dos grupos de artículo pide los datos de cada uno', () => {
    guardarEstrategias([
        { id: 'e1', cliente: 'C1', sector: 'SUTURAS', grupo_articulo: 'Nylon' },
        { id: 'e2', cliente: 'C1', sector: 'SUTURAS', grupo_articulo: 'Seda' }
    ]);
    const s = sector({ nombre: 'Suturas', objetivo: '', origen: [], solicitado_por: '', guardado: undefined });
    const v = agregarVisita(visita({ cliente: 'C1', ids_estrategias: ['e1', 'e2'], sectores: [s] }));

    render(<VentanaSector visitaId={v.id} sectorId={s.id} avisar={() => {}} alCambiar={() => {}} onCerrar={() => {}} />);

    expect(screen.getAllByText('Objetivo de la visita *')).toHaveLength(2);
    expect(screen.getAllByText('Solicitado por *')).toHaveLength(2);
    expect(screen.getAllByText('Origen de la actividad *')).toHaveLength(2);

    fireEvent.change(screen.getAllByPlaceholderText('¿Qué se busca lograr en esta visita?')[1]!, { target: { value: 'vender' } });
    const guardado = (leerVisitas() as any[]).find(x => x.id === v.id).sectores[0];
    expect(guardado.objetivos_grupo.Seda.objetivo).toBe('vender');
});
