/** Antes de crear la cita de seguimiento: qué sectores de la visita necesitan regresar. */

import { useState } from 'react';
import type { Visita } from '@core/tipos';

export function ElegirSeguimiento({ visita, onCancelar, onCrear }: {
    visita: Visita;
    onCancelar: () => void;
    onCrear: (sectorIds: string[]) => void;
}) {
    const sectores = visita.sectores || [];
    // Con un solo sector no hay duda; con varios se eligen a propósito.
    const [elegidos, setElegidos] = useState<string[]>(sectores.length === 1 ? [sectores[0]!.id] : []);
    const alternar = (id: string) =>
        setElegidos(x => (x.includes(id) ? x.filter(y => y !== id) : [...x, id]));
    const listo = sectores.length === 0 || elegidos.length > 0;

    return (
        <div className="modal" onClick={(e) => { if (e.target === e.currentTarget) onCancelar(); }}>
            <div className="modal-caja" role="dialog" aria-label="Cita de seguimiento">
                <div className="modal-body">
                    <h3>¿A qué sectores hay que dar seguimiento?</h3>
                    {sectores.length === 0 && <p className="ayuda">Esta visita no tiene sectores.</p>}
                    {sectores.map(s => (
                        <label className="admin-fila" key={s.id}>
                            <input type="checkbox" checked={elegidos.includes(s.id)} onChange={() => alternar(s.id)} />
                            <span>{s.nombre}</span>
                            {s.objetivo && <span className="ayuda">{s.objetivo}</span>}
                        </label>
                    ))}
                    {sectores.length > 1 && (
                        <button type="button" className="btn-txt" onClick={() => setElegidos(sectores.map(s => s.id))}>
                            Seleccionar todos
                        </button>
                    )}
                    <div className="modal-foot">
                        <span style={{ flex: 1 }} />
                        <button type="button" className="btn-txt" onClick={onCancelar}>Cancelar</button>
                        <button type="button" className="btn btn-principal" disabled={!listo} onClick={() => onCrear(elegidos)}>
                            Crear cita
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}
