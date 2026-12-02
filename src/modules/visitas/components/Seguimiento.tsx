/** El enlace entre una visita y sus citas de seguimiento, visible desde los dos lados. */

import { consultarVisitas, fechaCorta } from '@core/puente';
import type { Visita } from '@core/tipos';

const rotulo = (v: Visita) => (v.dia ? fechaCorta(v.dia) : 'sin fecha');

export function Seguimiento({ visita, editar, onAbrir }: {
    visita: Visita;
    /** Sin ellos es de solo lectura (expediente de revisión). */
    editar?: (mutador: (v: Visita) => void) => void;
    onAbrir?: (id: string) => void;
}) {
    const todas = consultarVisitas();
    const origen = todas.find(v => v.id === visita.id_visita_origen);
    const siguientes = todas.filter(v => v.id_visita_origen === visita.id && !v.borrador);
    if (!visita.id_visita_origen && siguientes.length === 0) return null;

    const abrir = (id: string) => onAbrir && (
        <button type="button" className="btn-txt" onClick={() => onAbrir(id)}>Abrir</button>
    );

    return (
        <div className="campo">
            <span className="campo-lbl">Seguimiento</span>
            {visita.id_visita_origen && (
                <p className="ayuda">
                    Cita de seguimiento de la visita {origen ? `del ${rotulo(origen)}` : 'original'}.{' '}
                    {origen && abrir(origen.id)}
                </p>
            )}
            {visita.id_visita_origen && (editar ? (
                <input
                    type="text" className="inp" aria-label="Motivo del seguimiento"
                    placeholder="¿Para qué se regresa? (p. ej. recoger una evidencia)"
                    value={visita.motivo_seguimiento || ''}
                    onChange={(e) => editar(v => { v.motivo_seguimiento = e.target.value; })}
                />
            ) : (
                <p className="ayuda">Motivo: {visita.motivo_seguimiento || 'sin capturar'}</p>
            ))}
            {siguientes.map(s => (
                <p className="ayuda" key={s.id}>
                    Seguimiento {rotulo(s)}{s.motivo_seguimiento ? `: ${s.motivo_seguimiento}` : ''}{' '}
                    {abrir(s.id)}
                </p>
            ))}
        </div>
    );
}
