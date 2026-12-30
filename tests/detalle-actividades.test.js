import { describe, test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const contexto = vm.createContext({});
vm.runInContext(readFileSync(new URL('../apps-script/Codigo.gs', import.meta.url), 'utf8'), contexto);

const catalogos = {
    materiales: [{ 'Material y Nombre': '900 GASA DE PRUEBA', Material: '900',
        'Texto breve de material': 'GASA DE PRUEBA', 'Descr. Grupo de Art.': 'COMPRESAS' }],
    clientes: [{ 'N° Cliente y Razon Social': '100 CLIENTE FICTICIO', Cliente: '100',
        'Nombre 1': 'CLIENTE FICTICIO', 'Gpo. vendedores': '19', 'Grupo Cliente': '15' }],
    ejecutivos: [{ Zona: '019', 'Gpo Cte': '15', 'Cod Of Vtas': '000', 'Oficina Ventas': 'CASA MATRIZ',
        'Grupo Cliente': 'DISTRIBUIDOR', 'Región': 'CENTRO' }]
};

const completar = (fila) => contexto.completarDetalle([fila], catalogos)[0];

describe('cruce del detalle con los catálogos', () => {
    test('completa artículo, cliente y ejecutivo', () => {
        const r = completar({ cliente: '100 CLIENTE FICTICIO', sector: 'GASAS',
            material: '900 GASA DE PRUEBA', fecha_documento: '2026-12-03' });

        assert.equal(r.codigo, '900');
        assert.equal(r.grupo_articulo, 'COMPRESAS');
        assert.equal(r.zona, '019');
        assert.equal(r.grupo_clientes, 'DISTRIBUIDOR');
        assert.equal(r.id_cliente_articulo_periodo, '1009002026');
    });

    test('un prospecto sin material usa los textos del registro', () => {
        const r = completar({ cliente: 'Prospecto', es_prospecto: true, sector: 'GASAS',
            material: null, fecha_documento: '2026-12-03' });

        assert.equal(r.no_cliente, 'PROSPECTO');
        assert.equal(r.id, 'PROSPECTOGASAS');
        assert.equal(r.id_articulo, 'No Aplica No Encontrado');
        assert.equal(r.grupo_articulo, 'GASAS');
        assert.equal(r.region, 'No Encontrado');
    });
});
