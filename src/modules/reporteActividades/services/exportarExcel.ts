import type { FilaDetalleActividad, FilaReporteActividad } from '@core/tipos';

const COLUMNAS: Array<[string, keyof FilaReporteActividad]> = [
    ['ID visita', 'id_visita'], ['ID actividad', 'id_actividad'], ['Fecha', 'fecha'],
    ['Mes', 'mes'], ['Educador clínico', 'educador'], ['Correo educador', 'educador_correo'],
    ['Gerencia Marca', 'jefe'], ['Correo gerencia', 'jefe_correo'], ['Cliente', 'cliente'],
    ['Hospital', 'hospital'], ['Sector', 'sector'], ['Actividad', 'tipo'],
    ['Área visitada', 'area_visitada'], ['Contacto', 'contacto_nombre'],
    ['Cargo contacto', 'contacto_cargo'], ['Servicio contacto', 'contacto_servicio'],
    ['Hora inicio', 'hora_inicio'], ['Hora fin', 'hora_fin'], ['Estado visita', 'estado_visita'],
    ['Estado evidencia', 'evidencia_estado'], ['Link evidencia', 'evidencia_url']
];

function escaparHtml(valor: unknown): string {
    return String(valor ?? '')
        .replace(/&/g, '&amp;').replace(/</g, '&lt;')
        .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Documento HTML con extensión .xls: Excel lo abre como libro y conserva los enlaces. */
export function libroExcelDeActividades(filas: FilaReporteActividad[]): Blob {
    const encabezados = COLUMNAS.map(([nombre]) => `<th>${escaparHtml(nombre)}</th>`).join('');
    const cuerpo = filas.map(fila => `<tr>${COLUMNAS.map(([, clave]) => {
        const valor = fila[clave];
        if (clave === 'evidencia_url' && typeof valor === 'string' && /^https?:\/\//i.test(valor)) {
            const seguro = escaparHtml(valor);
            return `<td><a href="${seguro}">${seguro}</a></td>`;
        }
        return `<td>${escaparHtml(valor)}</td>`;
    }).join('')}</tr>`).join('');

    const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><table><thead><tr>${encabezados}</tr></thead><tbody>${cuerpo}</tbody></table></body></html>`;
    return new Blob(['\uFEFF', html], { type: 'application/vnd.ms-excel;charset=utf-8' });
}

function guardarArchivo(libro: Blob, nombre: string, fecha: Date): void {
    const enlace = document.createElement('a');
    enlace.href = URL.createObjectURL(libro);
    enlace.download = `${nombre}-${fecha.toISOString().slice(0, 10)}.xls`;
    enlace.click();
    URL.revokeObjectURL(enlace.href);
}

export function descargarReporteExcel(filas: FilaReporteActividad[], fecha = new Date()): void {
    guardarArchivo(libroExcelDeActividades(filas), 'reporte-actividades', fecha);
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const diaMesAnio = (f: string) => (f ? f.slice(0, 10).split('-').reverse().join('/') : '');
const anio = (f: string) => (f || '').slice(0, 4);
const mes = (f: string) => MESES[Number((f || '').slice(5, 7)) - 1] || '';

type Columna = [string, (f: FilaDetalleActividad) => string | number | null];

/** Las columnas del detalle, en el orden del registro. La tabla en pantalla usa las mismas. */
export const COLUMNAS_DETALLE: Columna[] = [
    ['No. Doc.', f => f.no_doc],
    ['F. Carga', f => diaMesAnio(f.fecha_carga)],
    ['Año Carga', f => anio(f.fecha_carga)],
    ['Mes Carga', f => mes(f.fecha_carga)],
    ['Educador Clínico', f => f.educador],
    ['Actividad', f => f.tipo],
    ['F. Documento', f => diaMesAnio(f.fecha_documento)],
    ['Año Doc', f => anio(f.fecha_documento)],
    ['Mes Doc', f => mes(f.fecha_documento)],
    ['No. Cliente', f => f.no_cliente],
    ['Razón Social', f => f.razon_social],
    ['Hospital', f => f.hospital],
    ['Sector', f => f.sector],
    ['Grupo Artículo', f => f.grupo_articulo],
    ['Código', f => f.codigo],
    ['Artículo', f => f.articulo],
    ['Resultado', f => f.resultado],
    ['Folio', f => f.folio],
    ['Contacto Responsable', f => f.contacto_nombre],
    ['Cargo', f => f.contacto_cargo],
    ['Servicio', f => f.contacto_servicio],
    ['Gerencia Marca', f => f.gerencia_marca],
    ['ID', f => f.id],
    ['G. Marca x Sector', f => f.gerente_sector],
    ['ID Cliente', f => f.id_cliente],
    ['ID Artículo', f => f.id_articulo],
    ['ID Cliente - Articulo', f => f.id_cliente_articulo],
    ['ID Cliente - Articulo - Periodo', f => f.id_cliente_articulo_periodo],
    ['ID Directorio', f => f.id_directorio],
    ['Of Vtas', f => f.of_vtas],
    ['Oficina Ventas', f => f.oficina_ventas],
    ['Zona', f => f.zona],
    ['Grupo Clientes', f => f.grupo_clientes],
    ['Región', f => f.region]
];

export const esEnlaceWeb = (url: string) => /^https?:\/\//i.test(url || '');

export function libroExcelDeDetalle(filas: FilaDetalleActividad[]): Blob {
    const encabezados = [...COLUMNAS_DETALLE.map(([n]) => n), 'Link evidencia']
        .map(n => `<th>${escaparHtml(n)}</th>`).join('');
    const cuerpo = filas.map(f => {
        // `mso-number-format:'@'` = texto: Excel no le quita los ceros a "000" ni evalúa fórmulas.
        const celdas = COLUMNAS_DETALLE
            .map(([, valor]) => `<td style="mso-number-format:'\\@'">${escaparHtml(valor(f))}</td>`).join('');
        const link = esEnlaceWeb(f.evidencia_link)
            ? `<a href="${escaparHtml(f.evidencia_link)}">${escaparHtml(f.evidencia_link)}</a>`
            : f.evidencia_archivo ? 'Pendiente de copia' : 'Sin evidencia';
        return `<tr>${celdas}<td>${link}</td></tr>`;
    }).join('');

    const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><table><thead><tr>${encabezados}</tr></thead><tbody>${cuerpo}</tbody></table></body></html>`;
    return new Blob(['\uFEFF', html], { type: 'application/vnd.ms-excel;charset=utf-8' });
}

export function descargarDetalleExcel(filas: FilaDetalleActividad[], fecha = new Date()): void {
    guardarArchivo(libroExcelDeDetalle(filas), 'detalle-actividades', fecha);
}
