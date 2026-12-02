/** Dice qué catálogos faltan o se están cargando, y deja pedirlos de nuevo sin salir del formulario. */

import { descargarCatalogo, estadoCatalogo, sectores, clientesDelCatalogo } from '@core/puente';
import { useVersionCatalogo } from '@shared/hooks/useVersionCatalogo';

export function AvisoCatalogo() {
    useVersionCatalogo();
    const { cargando, error, faltantes } = estadoCatalogo();
    const sin = [
        clientesDelCatalogo().length === 0 && 'clientes',
        sectores().length === 0 && 'sectores'
    ].filter(Boolean);

    if (!cargando && !error && faltantes.length === 0 && sin.length === 0) return null;

    const texto = cargando
        ? (sin.length ? `Cargando ${sin.join(' y ')}…` : 'Actualizando catálogos…')
        : sin.length
            ? `Todavía no se han cargado: ${sin.join(' y ')}.`
            : 'No se pudo actualizar todo el catálogo; se usa la copia guardada.';

    return (
        <p className="ayuda aviso-catalogo" role="status">
            {texto}{' '}
            {!cargando && (
                <button type="button" className="btn-txt" onClick={() => { descargarCatalogo().catch(() => {}); }}>
                    Reintentar
                </button>
            )}
        </p>
    );
}
