/** Objetivo, solicitante y origen de UN grupo de artículo. Lo comparten "Generar visita" y la ventana de sector. */

import type { DatosGrupo } from '@core/tipos';

export function CapturaGrupo({ grupo, datos: d, previo, origenes, conTitulo, referencias, onCambio }: {
    grupo: string;
    datos: DatosGrupo;
    /** Lo capturado en el grupo anterior, para poder repetirlo. */
    previo?: DatosGrupo;
    origenes: string[];
    conTitulo: boolean;
    /** Objetivos de las estrategias de este grupo, como contexto. */
    referencias: { id: string; texto: string }[];
    onCambio: (cambio: Partial<DatosGrupo>) => void;
}) {
    const hayPrevio = !!previo && (!!previo.objetivo || previo.origen.length > 0 || !!previo.solicitado);
    return (
        <div className="sub-grupo">
            {conTitulo && (
                <div className="admin-fila">
                    <span className="campo-lbl">Grupo de artículo: {grupo || 'sin grupo'}</span>
                    <span style={{ flex: 1 }} />
                    {previo && (
                        <button
                            type="button" className="btn-txt" disabled={!hayPrevio}
                            title="Copia objetivo, solicitado por y origen del grupo anterior"
                            onClick={() => onCambio({
                                objetivo: previo.objetivo, origen: [...previo.origen], solicitado: previo.solicitado
                            })}
                        >
                            Repetir lo del grupo anterior
                        </button>
                    )}
                </div>
            )}
            {referencias.map(r => <p className="ayuda" key={r.id}>Objetivo de la estrategia: {r.texto}</p>)}

            <label className="campo">
                <span className="campo-lbl">Objetivo de la visita *</span>
                <input
                    type="text" className="inp" placeholder="¿Qué se busca lograr en esta visita?"
                    value={d.objetivo} onChange={(ev) => onCambio({ objetivo: ev.target.value })}
                />
            </label>
            <label className="campo">
                <span className="campo-lbl">Solicitado por *</span>
                <input
                    type="text" className="inp" placeholder="Nombre de quien pidió la actividad"
                    value={d.solicitado} onChange={(ev) => onCambio({ solicitado: ev.target.value })}
                />
            </label>
            <div className="campo">
                <span className="campo-lbl">Origen de la actividad *</span>
                <div className="chips">
                    {origenes.map(o => {
                        const activo = d.origen.includes(o);
                        return (
                            <button
                                key={o} type="button" aria-pressed={activo}
                                className={'chip' + (activo ? ' on' : '')}
                                onClick={() => onCambio({ origen: activo ? d.origen.filter(x => x !== o) : [...d.origen, o] })}
                            >
                                {o}
                            </button>
                        );
                    })}
                </div>
            </div>
        </div>
    );
}
