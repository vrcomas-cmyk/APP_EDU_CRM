import { test, describe, beforeEach } from 'vitest';
import assert from 'node:assert/strict';
import { limpiarAlmacen } from './entorno.js';
import { guardarCatalogo, leerCatalogo, guardarConCuotaSegura } from '../js/storage.js';
import { fusionarCatalogo } from '../js/sync.js';
import { sectores } from '../js/catalogos.js';

beforeEach(() => limpiarAlmacen());

describe('el catálogo no deja sin datos para agendar', () => {
    test('lo que no llegó o llegó vacío conserva la copia anterior', () => {
        const r = fusionarCatalogo(
            { clientes: ['A'], sectores: ['GASAS'], materiales: [{ material: 'x' }], sectores_ocultos: ['Z'] },
            { clientes: [], sectores_ocultos: [], faltantes: ['materiales'] }
        );
        assert.deepEqual(r.clientes, ['A']);
        assert.deepEqual(r.sectores, ['GASAS']);
        assert.equal(r.materiales.length, 1);
        assert.deepEqual(r.sectores_ocultos, [], 'lo no esencial sí puede vaciarse');
        assert.equal(r.faltantes, undefined);
    });

    test('sin espacio para guardarlo, se usa desde memoria', () => {
        const real = localStorage.setItem.bind(localStorage);
        localStorage.setItem = () => { throw new DOMException('lleno', 'QuotaExceededError'); };
        try { guardarCatalogo({ sectores: ['GASAS'] }); } finally { localStorage.setItem = real; }
        assert.deepEqual(leerCatalogo(), { sectores: ['GASAS'] });
        guardarCatalogo({ sectores: ['GUANTES'] });
        assert.deepEqual(leerCatalogo(), { sectores: ['GUANTES'] });
    });

    test('sin lista de sectores, salen de los materiales', () => {
        guardarCatalogo({ materiales: [{ material: 'a', sector: 'GASAS' }, { material: 'b', sector: 'GASAS' }] });
        assert.deepEqual(sectores(), ['GASAS']);
    });
});
