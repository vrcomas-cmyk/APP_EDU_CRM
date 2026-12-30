/** Pestaña «Detalle»: una fila por actividad, sector y artículo, con su evidencia. */

import { useEffect, useState } from 'react';
import { leerDetalleActividades, sesionActual } from '@core/puente';
import type { FilaDetalleActividad } from '@core/tipos';
import { urlDeLecturaEvidencia } from '@services/supabase/evidencias';
import { Esqueleto } from '@shared/components/Esqueleto';
import { EstadoVacio } from '@shared/components/EstadoVacio';
import { EstadoError } from '@shared/components/EstadoError';
import { COLUMNAS_DETALLE, esEnlaceWeb } from '../services/exportarExcel';

const TANDA = 100;

export function useDetalle(activo: boolean, desde: string, hasta: string) {
    const [filas, setFilas] = useState<FilaDetalleActividad[]>([]);
    const [cargando, setCargando] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!activo) return;
        let cancelado = false;
        setCargando(true);
        setError(null);
        setFilas([]);

        leerDetalleActividades({ desde, hasta })
            .then(r => {
                if (cancelado) return;
                if (r.status !== 'ok') { setError(r.mensaje || 'No se pudo cargar.'); return; }
                setFilas(r.filas || []);
            })
            .catch(err => { if (!cancelado) setError((err as Error).message); })
            .finally(() => { if (!cancelado) setCargando(false); });

        return () => { cancelado = true; };
    }, [activo, desde, hasta]);

    return { filas, cargando, error };
}

export function Detalle({ filas, cargando, error }: {
    filas: FilaDetalleActividad[]; cargando: boolean; error: string | null;
}) {
    const [visibles, setVisibles] = useState(TANDA);
    useEffect(() => setVisibles(TANDA), [filas]);

    if (error) return <EstadoError queCargaba="el detalle" detalle={error} />;
    if (cargando) return <Esqueleto />;
    if (filas.length === 0) {
        return <EstadoVacio titulo="Nada que mostrar todavía" texto="Prueba ampliar el rango de fechas o quitar filtros." />;
    }

    return (
        <div className="panel-body">
            <div className="tabla-scroll">
                <table className="tabla">
                    <thead>
                        <tr>
                            <th>Evidencia</th>
                            {COLUMNAS_DETALLE.map(([nombre]) => <th key={nombre}>{nombre}</th>)}
                        </tr>
                    </thead>
                    <tbody>
                        {filas.slice(0, visibles).map((f, i) => (
                            <tr key={`${f.id_actividad}-${f.sector}-${f.codigo}-${i}`}>
                                <td><Evidencia fila={f} /></td>
                                {COLUMNAS_DETALLE.map(([nombre, valor]) => <td key={nombre}>{valor(f)}</td>)}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            {filas.length > visibles && (
                <button type="button" className="btn-txt" onClick={() => setVisibles(v => v + TANDA)}>
                    Mostrar más · quedan {filas.length - visibles}
                </button>
            )}
        </div>
    );
}

/** Copia de Drive si ya existe; si no, una URL firmada (pide sesión y permiso). */
function Evidencia({ fila }: { fila: FilaDetalleActividad }) {
    const [fallo, setFallo] = useState(false);

    if (esEnlaceWeb(fila.evidencia_link)) {
        return <a href={fila.evidencia_link} target="_blank" rel="noopener noreferrer">Ver</a>;
    }
    if (!fila.evidencia_archivo) return <>—</>;

    const abrir = () => {
        // La ventana se abre dentro del clic: después de esperar, el navegador la bloquearía.
        const ventana = window.open('', '_blank');
        setFallo(false);
        urlDeLecturaEvidencia(sesionActual()?.sesion_token || '', fila.id_actividad)
            .then(url => {
                if (ventana) { ventana.opener = null; ventana.location.href = url; }
            })
            .catch(() => { ventana?.close(); setFallo(true); });
    };

    return (
        <button type="button" className="btn-txt" onClick={abrir}>
            {fallo ? 'No se pudo abrir · reintentar' : 'Ver'}
        </button>
    );
}
