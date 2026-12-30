import { describe, test } from 'vitest';
import assert from 'node:assert/strict';
import { libroExcelDeActividades, libroExcelDeDetalle } from '../src/modules/reporteActividades/services/exportarExcel';
import type { FilaDetalleActividad, FilaReporteActividad } from '../src/core/tipos';

const fila: FilaReporteActividad = {
    id_visita: 'v-1', id_actividad: 'a-1', jefe_correo: 'gerencia@degasa.com', jefe: 'Gerencia',
    educador_correo: 'ana@degasa.com', educador: 'Ana', tipo: 'Capacitación', sector: 'GASAS',
    cliente: 'Hospital Uno', hospital: 'Hospital Uno', fecha: '2026-09-10', mes: '2026-09',
    hora_inicio: '09:00', hora_fin: '10:00', estado_visita: 'finalizada', area_visitada: 'Urgencias',
    contacto_nombre: 'Dra. Pérez', contacto_cargo: 'Jefa', contacto_servicio: 'Compras',
    evidencia_estado: 'subida', evidencia_url: 'https://drive.google.com/file/d/abc/view'
};

describe('exportación del reporte de actividades', () => {
    test('genera un libro que conserva toda la fila y enlaza la evidencia', async () => {
        const contenido = await libroExcelDeActividades([fila]).text();

        assert.match(contenido, /ID actividad/);
        assert.match(contenido, /Capacitación/);
        assert.match(contenido, /href="https:\/\/drive\.google\.com\/file\/d\/abc\/view"/);
        assert.match(contenido, /Link evidencia/);
    });

    test('escapa datos de captura para que no cambien la estructura del libro', async () => {
        const contenido = await libroExcelDeActividades([{ ...fila, cliente: '<script>alert(1)</script>' }]).text();

        assert.ok(!contenido.includes('<script>'));
        assert.match(contenido, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    });
});

const detalle: FilaDetalleActividad = {
    no_doc: 100, id_actividad: 'a-1', fecha_carga: '2026-12-29', fecha_documento: '2026-12-03',
    educador: 'Ana', educador_correo: 'ana@ejemplo.com', tipo: 'Capacitación', sector: 'GASAS',
    no_cliente: 'PROSPECTO', razon_social: 'Actualizar BD Clientes', hospital: 'Hospital Uno',
    grupo_articulo: 'GASAS', codigo: 'No Aplica', articulo: 'No Encontrado', resultado: 'No Aplica',
    folio: 'No Aplica', contacto_nombre: '=1+1', contacto_cargo: 'Jefa', contacto_servicio: 'Compras',
    gerencia_marca: '', id: 'PROSPECTOGASAS', gerente_sector: 'Gerencia', id_cliente: 'x',
    id_articulo: 'x', id_cliente_articulo: 'x', id_cliente_articulo_periodo: 'x',
    id_directorio: 'No Encontrado', of_vtas: '000', oficina_ventas: 'CASA MATRIZ', zona: '019',
    grupo_clientes: 'HOSPITALES', region: 'CSR',
    evidencia_link: 'https://drive.google.com/file/d/abc/view', evidencia_archivo: true
};

describe('exportación del detalle', () => {
    test('trae las columnas en el orden del registro, más el link', async () => {
        const contenido = await libroExcelDeDetalle([detalle]).text();
        const titulos = [...contenido.matchAll(/<th>(.*?)<\/th>/g)].map(m => m[1]);

        assert.equal(titulos.length, 35);
        assert.deepEqual(titulos.slice(0, 4), ['No. Doc.', 'F. Carga', 'Año Carga', 'Mes Carga']);
        assert.deepEqual(titulos.slice(-2), ['Región', 'Link evidencia']);
        assert.match(contenido, />29\/12\/2026</);
        assert.match(contenido, /href="https:\/\/drive\.google\.com\/file\/d\/abc\/view"/);
        assert.match(contenido, /mso-number-format:'\\@'">019</);
    });

    test('sin copia en Drive lo dice y no inventa un enlace', async () => {
        const contenido = await libroExcelDeDetalle([{ ...detalle, evidencia_link: 'storage:a-1.jpg' }]).text();

        assert.match(contenido, /Pendiente de copia/);
        assert.ok(!contenido.includes('href='));
    });
});
