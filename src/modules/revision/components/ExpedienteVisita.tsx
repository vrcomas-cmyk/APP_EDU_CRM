/**
 * El expediente completo de una visita: todos sus sectores, actividades, materiales y
 * evidencias, de solo lectura.
 *
 * Quien revisa "calidad de la visita" o "cumplimiento" mira el ámbito VISITA completo, no una
 * actividad puntual — sin esto solo veía un resumen de tres datos (educador, cliente, fecha) y
 * tenía que calificar sin ver qué se hizo ni si la evidencia respalda lo capturado. Este
 * componente es la misma información que ya trae `item.visita` (el árbol completo llega desde
 * `consultarVisitas()`, incluidas las visitas del equipo); no pide nada nuevo al servidor.
 */

import type { Actividad, Sector, Visita } from '@core/tipos';
import { miniaturaEvidencia, urlEvidencia, fechaCorta } from '@core/puente';
import { hiloComentarios, AMBITOS } from '../../../../js/hilo.js';
import { Seguimiento } from '@modules/visitas/components/Seguimiento';
import { pideOrigen, textoMaterial } from '../services/materiales';
import { NodoVanilla } from '@shared/components/NodoVanilla';

export function ExpedienteVisita({ visita }: { visita: Visita }) {
    const sectores = visita.sectores || [];

    if (sectores.length === 0) {
        return (
            <>
                <Seguimiento visita={visita} />
                <p className="ayuda">Esta visita no tiene sectores registrados.</p>
            </>
        );
    }

    return (
        <div className="expediente">
            <Seguimiento visita={visita} />
            {sectores.map(s => <BloqueSector key={s.id} sector={s} visita={visita} />)}
        </div>
    );
}

/**
 * Las evidencias de la visita a la vista, sin abrir el expediente: quien califica la calidad de
 * una visita (ámbito VISITA) no tiene una actividad concreta y antes solo las veía plegadas.
 * Cada miniatura abre el visor; debajo va a qué actividad y sector pertenece.
 */
export function MiniaturasDeVisita({ visita }: { visita: Visita }) {
    const evidencias = (visita.sectores || []).flatMap(s =>
        (s.actividades || []).filter(a => urlEvidencia(a)).map(a => ({ sector: s.nombre, actividad: a }))
    );
    const sinEvidencia = (visita.sectores || []).reduce(
        (n, s) => n + (s.actividades || []).filter(a => !urlEvidencia(a)).length, 0
    );

    if (evidencias.length === 0 && sinEvidencia === 0) return null;

    return (
        <div className="campo">
            <span className="campo-lbl">
                Evidencias · {evidencias.length}
                {sinEvidencia > 0 ? ` (${sinEvidencia} actividad${sinEvidencia === 1 ? '' : 'es'} sin evidencia)` : ''}
            </span>
            <div className="revision-miniaturas">
                {evidencias.map(({ sector, actividad }) => (
                    <figure className="revision-miniatura" key={actividad.id}>
                        <NodoVanilla clave={actividad.id} construir={() => miniaturaEvidencia(actividad)} />
                        <figcaption>{[actividad.tipo, sector].filter(Boolean).join(' · ')}</figcaption>
                    </figure>
                ))}
            </div>
        </div>
    );
}

function BloqueSector({ sector, visita }: { sector: Sector; visita: Visita }) {
    const actividades = sector.actividades || [];

    return (
        <div className="expediente-sector">
            <p className="expediente-sector-nombre">
                {sector.nombre}
                {sector.objetivo && <span className="expediente-sector-obj"> · {sector.objetivo}</span>}
            </p>

            {actividades.length === 0
                ? <p className="ayuda">Sin actividades registradas.</p>
                : actividades.map(a => <BloqueActividad key={a.id} actividad={a} visita={visita} />)}
        </div>
    );
}

function BloqueActividad({ actividad, visita }: { actividad: Actividad; visita: Visita }) {
    const materiales = actividad.materiales || [];
    const contacto = actividad.contacto;
    const tieneEvidencia = Boolean(urlEvidencia(actividad));

    return (
        <div className="expediente-actividad">
            <div className="expediente-actividad-head">
                <span className="expediente-actividad-tipo">
                    {actividad.tipo || 'Sin tipo'}
                    {actividad.area_visitada && ` · ${actividad.area_visitada}`}
                </span>

                {/* La evidencia se VE, no se describe — igual criterio que en la tarjeta de
                    revisión por actividad. Aquí importa sobre todo para calidad de la visita,
                    que no tenía forma de mostrarla al ser de ámbito VISITA y no actividad. */}
                {tieneEvidencia ? (
                    <NodoVanilla clave={actividad.id} construir={() => miniaturaEvidencia(actividad)} />
                ) : (
                    <span className="pill st-faltan-evidencias">Sin evidencia</span>
                )}
            </div>

            {contacto?.nombre && (
                <p className="expediente-dato">
                    Contacto: {contacto.nombre}{contacto.cargo ? ` (${contacto.cargo})` : ''}
                    {contacto.servicio ? ` · ${contacto.servicio}` : ''}
                </p>
            )}

            {tieneEvidencia && (
                <div className="campo">
                    <span className="campo-lbl">Comentarios de la evidencia</span>
                    <NodoVanilla
                        clave={`evidencia-${actividad.id}`}
                        construir={() => hiloComentarios({
                            ambito: AMBITOS.EVIDENCIA, idAmbito: actividad.id, visita, compacto: true
                        } as never)}
                    />
                </div>
            )}

            {actividad.fecha_documento && (
                <p className="expediente-dato">Fecha del documento: {fechaCorta(actividad.fecha_documento)}</p>
            )}

            {materiales.length > 0 && (
                <div className="expediente-dato">
                    <span>Materiales:</span>
                    <ul className="expediente-materiales">
                        {materiales.map(m => (
                            <li key={m.id}>{textoMaterial(m, pideOrigen(actividad))}</li>
                        ))}
                    </ul>
                </div>
            )}
        </div>
    );
}
