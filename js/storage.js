/**
 * Persistencia local.
 *
 * localStorage: visitas y catálogo (texto, poco volumen).
 * IndexedDB:    archivos de evidencia (Blobs). No caben en localStorage — el catálogo
 *               de ~11.5k clientes ya ocupa buena parte del límite de ~5MB, y base64
 *               infla los archivos otro ~33%.
 */

import { clave, nombreDB } from './entorno.js';

const CLAVE_VISITAS = clave('visitas');
const CLAVE_CATALOGO = clave('datosPWA');
const CLAVE_BACKUP = clave('visitas_backup_v1');
const CLAVE_VERSION_MODELO = clave('modelo_version');
const VERSION_MODELO = 6;
const CLAVE_ESTRATEGIAS = clave('pdt_estrategias');
const CLAVE_PENDIENTES = clave('pdt_pendientes');

/**
 * Modelo v6.
 *
 * v4 separó el CICLO DE VIDA (un dato: programada → en-proceso → finalizada, o cancelada)
 * de la SALUD del registro (un cálculo: rojo/azul/verde, y solo después del check-in).
 * El estado es una cadena a propósito: agregar uno nuevo no debe obligar a tocar la lógica.
 *
 * v5 agrega el SELLO de guardado a la actividad. Una actividad nace como borrador —todo
 * editable, nada definitivo— y al guardarse queda sellada con quién, cuándo y desde dónde.
 * A partir de ahí es un hecho histórico y ya no se edita: solo admite acciones (evidencia).
 * El sello es la única fuente de verdad del bloqueo; no hay un flag "bloqueada" aparte que
 * pudiera contradecirlo.
 *
 * v6 sube el mismo principio un nivel: la VISITA también nace como borrador. Antes se creaba
 * ya registrada, con la fecha de hoy y un horario por defecto, y bastaba con abrirla sin
 * querer para dejar una visita real en el calendario. Ahora nada existe hasta Guardar visita,
 * y ahí se sellan de paso sus sectores — que a partir de ese momento tampoco se editan.
 *
 * visita = {
 *   id, educador, educador_correo, cliente, hospital,
 *   dia: '2026-07-15', hora_inicio: '09:00', hora_fin: '11:00',
 *   estado: 'programada' | 'en-proceso' | 'finalizada' | 'cancelada',
 *
 *   check_in:  { momento: ISO, lat, lng, precision_m, direccion, usuario, dispositivo },
 *   check_out: { momento: ISO, lat, lng, precision_m, direccion, usuario },
 *   // Ambos son inmutables una vez escritos: son el hecho de haber estado ahí.
 *
 *   reagendas: [{ momento, usuario, motivo, antes: {dia,hora_inicio,hora_fin}, despues: {...} }],
 *   motivo_cancelacion,
 *
 *   borrador: true,                                  // visita en captura; se borra al Guardar
 *
 *   sectores: [{
 *     id, nombre, objetivo, origen: [], solicitado_por,
 *     guardado: { momento, usuario },              // sello del sector; sin él, todavía editable
 *     actividades: [{
 *       id, tipo, area_visitada, creada,
 *       guardada: { momento, usuario, usuario_correo, dispositivo },  // sin él, es borrador
 *       contacto: { nombre, cargo, servicio },     // uno POR ACTIVIDAD, no por visita
 *       materiales: [{ id, material, cantidad, unidad, origen }],
 *       evidencia: { estado, nombre, mime, url }   // se puede cargar DESPUÉS del sello
 *     }]
 *   }],
 *   sincronizado: false
 * }
 */
export const DURACION_POR_DEFECTO_H = 1;

const DB_NOMBRE = nombreDB('visitas-db');
const DB_VERSION = 1;
const STORE_EVIDENCIAS = 'evidencias';

// ---------- ids ----------

export function nuevoId(prefijo) {
    const aleatorio = (crypto.randomUUID)
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    return `${prefijo}-${aleatorio}`;
}

// ---------- visitas ----------

export function leerVisitas() {
    try {
        const crudo = localStorage.getItem(CLAVE_VISITAS);
        return crudo ? JSON.parse(crudo) : [];
    } catch (err) {
        console.error('No se pudieron leer las visitas:', err);
        return [];
    }
}

export function guardarVisitas(visitas) {
    guardarConCuotaSegura(CLAVE_VISITAS, JSON.stringify(visitas));
    // Un evento y no un import de sync.js: ese módulo ya importa este, y llamarlo al revés
    // sería un ciclo. app.js escucha esto para subir solo, sin esperar al botón manual.
    window.dispatchEvent(new CustomEvent('pdt:visitas-guardadas'));
}

function esErrorDeCuota(err) {
    return err instanceof DOMException
        && (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED' || err.code === 22);
}

/**
 * Escribe en localStorage con una salida de emergencia si no cabe.
 *
 * El catálogo (`datosPWA`, ~11.5k clientes) es, con mucho, lo más pesado del presupuesto de
 * ~5MB, y es lo único de lo que vive aquí que es PRESCINDIBLE: se vuelve a descargar de Apps
 * Script en el siguiente ciclo (`descargarCatalogoSiSePuede`, app.js). Una visita capturada,
 * una estrategia, un comentario o un evento no tienen ese respaldo — son el único lugar donde
 * existe ese trabajo. Por eso, si el navegador rechaza una escritura por cuota, se libera el
 * catálogo primero y se reintenta, en vez de dejar que lo que se estaba guardando de verdad
 * se pierda en un `throw` que nadie más abajo espera.
 *
 * No se usa para el catálogo mismo: no hay nada más barato que liberar antes que él, así que
 * si su propia escritura falla por cuota, el error se deja subir tal cual (`guardarCatalogo`
 * ya lo atrapa y lo trata como no crítico).
 */
export function guardarConCuotaSegura(clave, valorSerializado) {
    try {
        localStorage.setItem(clave, valorSerializado);
        return;
    } catch (err) {
        if (!esErrorDeCuota(err) || clave === CLAVE_CATALOGO) throw err;
        console.warn('Cuota de localStorage excedida; se libera espacio prescindible.', err);
    }

    // De lo más barato de recuperar a lo más caro: respaldos de migración, bitácora ya subida y,
    // al final, el catálogo (se vuelve a bajar, pero pesa). Tras cada paso se reintenta: se libera
    // lo mínimo que haga falta, no todo de golpe.
    const pasos = [liberarRespaldos, liberarBitacoraSubida, liberarCatalogo];
    for (const paso of pasos) {
        try { paso(); } catch { /* si un paso falla, se sigue con el siguiente */ }
        try {
            localStorage.setItem(clave, valorSerializado);
            return;
        } catch (err) {
            if (!esErrorDeCuota(err)) throw err;
        }
    }
    localStorage.setItem(clave, valorSerializado); // si esto también falla, se propaga
}

/** Sale de localStorage pero sigue en memoria: liberar espacio no deja sin clientes ni sectores. */
function liberarCatalogo() {
    catalogoEnMemoria = leerCatalogo() ?? catalogoEnMemoria;
    localStorage.removeItem(CLAVE_CATALOGO);
}

/** Respaldos de migraciones viejas (`visitas_backup_v1…`): una copia entera de las visitas cada uno. */
function liberarRespaldos() {
    const claves = [];
    for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(CLAVE_BACKUP)) claves.push(k);
    }
    claves.forEach(k => localStorage.removeItem(k));
}

/**
 * Eventos y comentarios que YA están en el servidor: se queda solo lo reciente. Los pendientes
 * (`sincronizado` falso) no se tocan nunca: son lo único que no existe en otro lado.
 */
function liberarBitacoraSubida() {
    for (const k of [clave('eventos'), clave('comentarios')]) {
        const crudo = localStorage.getItem(k);
        if (!crudo) continue;
        const lista = JSON.parse(crudo);
        if (!Array.isArray(lista)) continue;
        const pendientes = lista.filter(x => !x.sincronizado);
        const subidos = lista.filter(x => x.sincronizado).slice(-200);
        localStorage.setItem(k, JSON.stringify([...subidos, ...pendientes]));
    }
}

export function obtenerVisita(id) {
    return leerVisitas().find(v => v.id === id) || null;
}

/**
 * Aplica un cambio sobre una visita y la marca como pendiente de sincronizar.
 * Todo edit pasa por aquí: si el dirty flag se olvida, el cambio nunca sube.
 */
export function actualizarVisita(id, mutador) {
    const visitas = leerVisitas();
    const visita = visitas.find(v => v.id === id);
    if (!visita) return null;

    mutador(visita);
    visita.sincronizado = false;
    guardarVisitas(visitas);
    return visita;
}

export function agregarVisita(visita) {
    const visitas = leerVisitas();
    visitas.push(visita);
    guardarVisitas(visitas);
    return visita;
}

export function eliminarVisita(id) {
    guardarVisitas(leerVisitas().filter(v => v.id !== id));
}

const normCorreo = (s) => String(s || '').trim().toLowerCase();

/**
 * ¿Tiene esta visita una actividad a medio llenar?
 *
 * `sincronizarVisitas` (sync.js) sube solo las actividades SELLADAS — un borrador es una
 * actividad que se está registrando ahora mismo, y no viaja hasta que alguien presiona
 * "Guardar actividad". Por eso su huella de subida recorta esos borradores tanto del ANTES
 * como del DESPUÉS del POST, y la visita se marca `sincronizado = true` en cuanto lo que SÍ
 * viajó coincide — con el borrador viviendo solo en este teléfono. Eso es correcto para no
 * reenviar de más, pero significa que `sincronizado === true` ya no alcanza para decidir si el
 * espejo puede pisar esta visita: el espejo nunca vio ese borrador, y adoptarlo lo borraría de
 * abajo de la ventana que lo está mostrando.
 */
function tieneActividadesSinSellar(visita) {
    return (visita.sectores || []).some(s => (s.actividades || []).some(a => !a.guardada));
}

/**
 * Adopta en este dispositivo las visitas PROPIAS que trajo el espejo del equipo.
 *
 * Es lo que hace posible seguir trabajando desde otro dispositivo: sin esto, el espejo solo
 * sirve para MIRAR (vive en memoria, `datos.js`), no para editar —una visita ajena a
 * localStorage no aparece en "mis pendientes" ni se puede hacer check-in/out sobre ella.
 *
 * Misma regla que `fusionarEstrategiasEquipo`: el servidor manda, salvo lo que este mismo
 * dispositivo ya haya tocado y todavía no subió (`sincronizado === false`), esté a medio
 * capturar (`borrador === true`), o tenga una actividad sin sellar que el espejo nunca recibió
 * (`tieneActividadesSinSellar`) — nada de eso lo vio el servidor; pisarlo lo borraría.
 * También se respetan las visitas locales de OTRO correo (no debería haberlas, pero adoptar
 * no es el lugar para decidir borrarlas).
 */
export function adoptarVisitasPropias(remotas, correo) {
    const propio = normCorreo(correo);
    if (!propio) return 0;

    const remotasPropias = (remotas || []).filter(v => normCorreo(v.educador_correo) === propio);
    if (remotasPropias.length === 0) return 0;

    const locales = leerVisitas();
    const protegidas = new Set(
        locales
            .filter(v => v.sincronizado === false || v.borrador || tieneActividadesSinSellar(v))
            .map(v => v.id)
    );
    const ajenas = locales.filter(v => normCorreo(v.educador_correo) !== propio);
    const propiasProtegidas = locales.filter(
        v => normCorreo(v.educador_correo) === propio && protegidas.has(v.id)
    );

    // `calendar_pendiente` es local-only (el espejo no lo conoce), así que se pierde en el
    // objeto remoto entero — sin conservarla, un dispositivo que YA sabía que le faltaba
    // reflejar esta visita en Calendar olvida esa deuda al bajar el espejo, y solo el filtro
    // `!calendar_event_id` del reconciliador salva el caso (no lo hace si el remoto sí trae
    // un id de OTRO dispositivo, algo que pisar exprofeso sería incorrecto).
    const locPorId = new Map(locales.map(v => [v.id, v]));
    const adoptadas = remotasPropias
        .filter(v => !protegidas.has(v.id))
        .map(v => {
            const local = locPorId.get(v.id);
            const pendiente = local?.calendar_pendiente && !v.calendar_event_id;
            // El espejo solo guarda cuántas veces se reagendó (`reagendas int`) y devuelve un
            // marcador `{ id }` por cada una, sin el antes/después/motivo. Si lo local trae el
            // detalle real, se conserva: pisarlo lo perdería (y al resubir, para siempre).
            const detalleLocal = Array.isArray(local?.reagendas) && local.reagendas.length > 0
                && local.reagendas.every(r => r && r.antes && r.despues);
            const remotoSinDetalle = !Array.isArray(v.reagendas) || v.reagendas.some(r => !r || !r.antes);
            const conservarReagendas = detalleLocal && remotoSinDetalle
                && local.reagendas.length >= (v.reagendas?.length || 0);
            return {
                ...v,
                sincronizado: true,
                ...(conservarReagendas ? { reagendas: local.reagendas } : {}),
                ...(pendiente ? { calendar_pendiente: true } : {}),
                // Mientras el espejo no devuelva el enlace de seguimiento, no se pierde el local.
                ...(local?.id_visita_origen && !v.id_visita_origen
                    ? { id_visita_origen: local.id_visita_origen, motivo_seguimiento: local.motivo_seguimiento }
                    : {})
            };
        });

    guardarVisitas([...ajenas, ...propiasProtegidas, ...adoptadas]);
    return adoptadas.length;
}

// ---------- estrategias ----------
//
// Cliente × Sector × Grupo de Artículo: qué plan se va a trabajar ahí. Cualquier educador o
// gerente la escribe o la corrige —no hay dueño único, como sí lo hay en una visita—, así que
// no lleva "sello" ni se congela: es una referencia viva que se actualiza en el sitio.

export function leerEstrategias() {
    try {
        const crudo = localStorage.getItem(CLAVE_ESTRATEGIAS);
        const lista = crudo ? JSON.parse(crudo) : [];
        // `productos` era texto libre de uno solo; una estrategia guardada en el teléfono
        // ANTES de este cambio todavía lo trae como string. Se envuelve en un arreglo de un
        // elemento al leerla, para no perder lo ya escrito.
        return lista.map(e => (
            typeof e.productos === 'string'
                ? { ...e, productos: e.productos.trim() ? [e.productos.trim()] : [] }
                : e
        ));
    } catch (err) {
        console.error('No se pudieron leer las estrategias:', err);
        return [];
    }
}

export function guardarEstrategias(estrategias) {
    guardarConCuotaSegura(CLAVE_ESTRATEGIAS, JSON.stringify(estrategias));
}

export function upsertEstrategia(estrategia) {
    const lista = leerEstrategias();
    const i = lista.findIndex(e => e.id === estrategia.id);
    if (i === -1) lista.push(estrategia); else lista[i] = estrategia;
    guardarEstrategias(lista);
    return estrategia;
}

// Las estrategias NO se borran: se archivan (y se pueden desarchivar). Una vez guardada, una
// estrategia es de solo lectura: lo único que cambia es la etapa, el estatus y el archivo.

function actualizarEstrategia(id, mutador) {
    const lista = leerEstrategias();
    const e = lista.find(x => x.id === id);
    if (!e) return null;
    mutador(e);
    e.sincronizado = false;
    guardarEstrategias(lista);
    return e;
}

/** Archiva (o desarchiva) varias estrategias a la vez; `quien` es el nombre de quien lo hace. */
export function archivarEstrategias(ids, archivar, quien = '') {
    const set = new Set(ids);
    const lista = leerEstrategias();
    const ahora = new Date().toISOString();
    let cambiadas = 0;
    for (const e of lista) {
        if (!set.has(e.id) || Boolean(e.archivada) === archivar) continue;
        e.archivada = archivar;
        e.archivada_en = archivar ? ahora : undefined;
        e.archivada_por = archivar ? quien : undefined;
        if (!archivar) {
            // Al desarchivar la estrategia vuelve a estar vigente: ya no tiene desenlace.
            e.desenlace = undefined;
            e.desenlace_comentario = undefined;
            e.desenlace_en = undefined;
            e.desenlace_por = undefined;
        }
        e.actualizado = ahora;
        e.sincronizado = false;
        cambiadas++;
    }
    if (cambiadas) guardarEstrategias(lista);
    return cambiadas;
}

/** Archiva (o desarchiva) un producto dentro de la estrategia; la estrategia sigue activa. */
export function archivarProducto(id, producto, archivar) {
    return actualizarEstrategia(id, (e) => {
        const actuales = new Set(e.productos_archivados || []);
        if (archivar) actuales.add(producto); else actuales.delete(producto);
        e.productos_archivados = [...actuales];
        e.actualizado = new Date().toISOString();
    });
}

/**
 * Registra un avance: cambia etapa y/o estatus y lo anota en la línea de tiempo local, para que
 * se vea al instante aun sin red (el servidor devuelve la línea oficial en la siguiente descarga).
 */
export function moverEtapaEstatus(id, { etapa, estatus, nota = '' }, actor = {}) {
    return actualizarEstrategia(id, (e) => {
        const etapaNueva = etapa ?? e.etapa;
        const estatusNuevo = estatus ?? e.estatus;
        const cambio = etapaNueva !== e.etapa || estatusNuevo !== e.estatus;
        // Una nota sola también es bitácora: "se habló con compras" no mueve etapa ni estatus.
        if (!cambio && !nota.trim()) return;

        e.etapa = etapaNueva || undefined;
        e.estatus = estatusNuevo || undefined;
        e.nota_avance = nota.trim() || undefined;
        e.nota_evento = nota.trim() || undefined;
        e.actualizado = new Date().toISOString();
        e.etapas = [...(e.etapas || []), {
            etapa: etapaNueva, estatus: estatusNuevo, momento: e.actualizado,
            actor_correo: actor.correo, actor_nombre: actor.nombre, nota: nota.trim() || undefined
        }];
    });
}

/**
 * Termina la estrategia: 'finalizado' (se concretó) o 'cerrado' (no se concretó). El comentario es
 * obligatorio —explica cómo se logró o por qué se perdió—, queda en la bitácora y la estrategia
 * se archiva, así que sale de las vigentes. Devuelve null si falta el comentario o el id no existe.
 */
export function cerrarEstrategia(id, desenlace, comentario, actor = {}) {
    const texto = String(comentario || '').trim();
    if (!texto || !['finalizado', 'cerrado'].includes(desenlace)) return null;

    return actualizarEstrategia(id, (e) => {
        const ahora = new Date().toISOString();
        const rotulo = desenlace === 'finalizado' ? 'Finalizada' : 'Cerrada';
        e.desenlace = desenlace;
        e.desenlace_comentario = texto;
        e.desenlace_en = ahora;
        e.desenlace_por = actor.nombre || actor.correo || '';
        e.archivada = true;
        e.archivada_en = ahora;
        e.archivada_por = actor.nombre || actor.correo || '';
        e.nota_evento = `${rotulo}: ${texto}`;
        e.actualizado = ahora;
        e.etapas = [...(e.etapas || []), {
            etapa: e.etapa, estatus: e.estatus, momento: ahora,
            actor_correo: actor.correo, actor_nombre: actor.nombre, nota: e.nota_evento
        }];
    });
}

/** Cambia el valor mensual (solo lo acepta el servidor si quien sube es administrador). */
export function cambiarValorMensual(id, valor, actor = {}) {
    const nuevo = valor === null || valor === undefined || valor === '' ? undefined : Number(valor);
    if (nuevo !== undefined && !Number.isFinite(nuevo)) return null;

    return actualizarEstrategia(id, (e) => {
        // El servidor manda `null` cuando no hay valor; en el teléfono es `undefined`. Son lo mismo.
        const antes = e.valor_mensual ?? undefined;
        if (antes === nuevo) return;
        const mxn = (n) => (n == null ? 'sin valor' : Number(n).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' }));
        const ahora = new Date().toISOString();
        e.valor_mensual = nuevo;
        e.nota_evento = `Valor mensual: ${mxn(antes)} → ${mxn(nuevo)}`;
        e.actualizado = ahora;
        e.etapas = [...(e.etapas || []), {
            etapa: e.etapa, estatus: e.estatus, momento: ahora,
            actor_correo: actor.correo, actor_nombre: actor.nombre, nota: e.nota_evento
        }];
    });
}

/**
 * Mezcla lo que trajo el servidor con lo que hay en el teléfono.
 *
 * El servidor manda: es la referencia compartida por todo el equipo. La única excepción es lo
 * que este mismo dispositivo editó y todavía no ha subido —`sincronizado === false`—, porque
 * eso el servidor ni siquiera lo vio todavía; pisarlo con la versión vieja lo borraría.
 */
export function fusionarEstrategiasEquipo(remotas) {
    const locales = leerEstrategias();
    const pendientes = locales.filter(e => e.sincronizado === false);
    const idsPendientes = new Set(pendientes.map(e => e.id));

    const delServidor = remotas
        .filter(r => !idsPendientes.has(r.id))
        .map(r => ({ ...r, sincronizado: true }));

    guardarEstrategias([...delServidor, ...pendientes]);
}

// ---------- pendientes ----------
//
// Lo que quedó por resolver de una visita: se ofrece al hacer check-out y se sigue viendo
// después como su propia lista. Mismo patrón que Estrategias —sin dueño único formal, cualquiera
// en el equipo puede marcarlo resuelto—, así que se sincroniza igual: por lotes, con lo local
// sin subir (`sincronizado === false`) protegido de que el servidor lo pise.

export function leerPendientes() {
    try {
        const crudo = localStorage.getItem(CLAVE_PENDIENTES);
        return crudo ? JSON.parse(crudo) : [];
    } catch (err) {
        console.error('No se pudieron leer los pendientes:', err);
        return [];
    }
}

export function guardarPendientes(pendientes) {
    guardarConCuotaSegura(CLAVE_PENDIENTES, JSON.stringify(pendientes));
}

export function upsertPendiente(pendiente) {
    const lista = leerPendientes();
    const i = lista.findIndex(p => p.id === pendiente.id);
    if (i === -1) lista.push(pendiente); else lista[i] = pendiente;
    guardarPendientes(lista);
    return pendiente;
}

/**
 * Mezcla lo que trajo el servidor con lo que hay en el teléfono. El servidor manda, salvo lo
 * que este mismo dispositivo editó (creó, o marcó resuelto/reabrió) y todavía no ha subido.
 */
export function fusionarPendientesEquipo(remotos) {
    const locales = leerPendientes();
    const sinSubir = locales.filter(p => p.sincronizado === false);
    const idsSinSubir = new Set(sinSubir.map(p => p.id));

    const delServidor = remotos
        .filter(r => !idsSinSubir.has(r.id))
        .map(r => ({ ...r, sincronizado: true }));

    guardarPendientes([...delServidor, ...sinSubir]);
}

// ---------- catálogo ----------

// Último texto leído y su objeto ya parseado. El catálogo pesa ~1.3 MB y casi cada helper de
// `catalogos.js` lo lee: sin esto, un solo repintado hacía cientos de `JSON.parse` de 1.3 MB
// (~3 ms c/u) y bloqueaba el hilo principal 2-4 s tras cada sincronización. Se valida contra el
// texto crudo —no con una bandera de invalidación— para que un cambio desde otra pestaña, o una
// escritura directa, nunca devuelva datos viejos. Quien llama NO debe mutar el resultado.
let catalogoCrudo = null;
let catalogoParseado = null;
// Solo se llena cuando el catálogo no cabe en localStorage (o se sacó para hacer sitio).
let catalogoEnMemoria = null;

export function leerCatalogo() {
    try {
        const crudo = localStorage.getItem(CLAVE_CATALOGO);
        if (!crudo) { catalogoCrudo = catalogoParseado = null; return catalogoEnMemoria; }
        if (crudo !== catalogoCrudo) {
            catalogoParseado = JSON.parse(crudo);
            catalogoCrudo = crudo;
        }
        return catalogoParseado;
    } catch (err) {
        console.error('No se pudo leer el catálogo:', err);
        return null;
    }
}

export function guardarCatalogo(datos) {
    try {
        localStorage.setItem(CLAVE_CATALOGO, JSON.stringify(datos));
        catalogoEnMemoria = null;
    } catch (err) {
        // No crítico: sin espacio, el catálogo nuevo se usa desde memoria. Nunca a costa de una visita.
        catalogoEnMemoria = datos;
        try { localStorage.removeItem(CLAVE_CATALOGO); } catch { /* se queda el anterior */ }
        console.error('No se pudo guardar el catálogo (posible cuota de localStorage):', err);
    }
}

// ---------- recorridos ----------

/** Aplana el árbol a [{visita, sector, actividad}] — útil para pendientes y sync. */
export function todasLasActividades(visitas = leerVisitas()) {
    const salida = [];
    visitas.forEach(visita => {
        (visita.sectores || []).forEach(sector => {
            (sector.actividades || []).forEach(actividad => {
                salida.push({ visita, sector, actividad });
            });
        });
    });
    return salida;
}

/** Actividades con archivo local esperando señal. La deuda con reglas vive en estado.js. */
export function evidenciasLocales(visitas = leerVisitas()) {
    return todasLasActividades(visitas)
        .filter(({ actividad }) => actividad.evidencia?.estado === 'local');
}

/**
 * Hospitales ya escritos, del más usado al menos.
 *
 * El hospital es texto libre por decisión de producto, y su costo es que "Hosp. Ángeles" y
 * "H. Angeles" se vuelvan dos. Sugerir lo ya escrito no lo impide, pero hace que la
 * escritura converja sola sin obligar a configurar un catálogo.
 */
export function historialHospitales(visitas = leerVisitas()) {
    return historialDeCampo('hospital', visitas);
}

/**
 * Valores ya escritos en un campo de texto libre de la visita, del más usado al menos.
 * Generaliza `historialHospitales`: mismo problema para "zona" y "gerente_marca" —texto
 * libre que conviene sugerir para que converja solo, sin ser un catálogo cerrado.
 */
export function historialDeCampo(campo, visitas = leerVisitas()) {
    const cuenta = new Map();
    visitas.forEach(v => {
        const valor = String(v[campo] || '').trim();
        if (valor) cuenta.set(valor, (cuenta.get(valor) || 0) + 1);
    });
    return Array.from(cuenta.entries())
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .map(([valor]) => valor);
}

// ---------- IndexedDB (archivos de evidencia) ----------

let dbPromesa = null;

function abrirDB() {
    if (dbPromesa) return dbPromesa;

    const promesa = new Promise((resolve, reject) => {
        if (!('indexedDB' in globalThis) || !globalThis.indexedDB) {
            reject(new Error('IndexedDB no disponible'));
            return;
        }

        const solicitud = indexedDB.open(DB_NOMBRE, DB_VERSION);
        solicitud.onupgradeneeded = () => {
            const db = solicitud.result;
            if (!db.objectStoreNames.contains(STORE_EVIDENCIAS)) {
                db.createObjectStore(STORE_EVIDENCIAS);
            }
        };
        solicitud.onsuccess = () => resolve(solicitud.result);
        solicitud.onerror = () => reject(solicitud.error);
    });

    // No memorizar el fallo: si el primer intento falla (arranque, cuota, modo privado),
    // guardar la promesa rechazada dejaría las evidencias inservibles el resto de la sesión
    // aunque IndexedDB ya estuviera disponible.
    promesa.catch(() => { dbPromesa = null; });

    dbPromesa = promesa;
    return dbPromesa;
}

function transaccion(modo, operacion) {
    return abrirDB().then(db => new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_EVIDENCIAS, modo);
        const solicitud = operacion(tx.objectStore(STORE_EVIDENCIAS));
        solicitud.onsuccess = () => resolve(solicitud.result);
        solicitud.onerror = () => reject(solicitud.error);
    }));
}

export function guardarArchivo(idActividad, blob) {
    return transaccion('readwrite', store => store.put(blob, idActividad));
}

export function leerArchivo(idActividad) {
    return transaccion('readonly', store => store.get(idActividad));
}

export function borrarArchivo(idActividad) {
    return transaccion('readwrite', store => store.delete(idActividad));
}

// ---------- migración ----------

/**
 * Migración por saltos. Cada navegador puede venir de una versión distinta, así que se
 * detecta la forma del dato en vez de confiar solo en el número guardado (los primeros
 * usuarios nunca tuvieron `modelo_version`).
 *
 *   v1  filas planas   { fecha, sector, actividad, ... }  -> una fila por sector
 *   v2  árbol          { fecha, sectores: [{ actividades }] }
 *   v3  árbol + rango  { dia, hora_inicio, hora_fin, hospital, ... }
 *   v4  estado como dato + contacto/materiales por actividad
 *   v5  sello de guardado en cada actividad (borrador -> hecho histórico)
 *   v6  la visita nace como borrador; al guardarla se sellan sus sectores
 */
export function migrarSiHaceFalta() {
    if (Number(localStorage.getItem(CLAVE_VERSION_MODELO)) >= VERSION_MODELO) return null;

    const crudo = localStorage.getItem(CLAVE_VISITAS);
    if (!crudo) {
        localStorage.setItem(CLAVE_VERSION_MODELO, String(VERSION_MODELO));
        return null;
    }

    let datos;
    try {
        datos = JSON.parse(crudo);
    } catch (err) {
        console.error('Visitas ilegibles, no se migra nada:', err);
        return null;
    }

    if (!Array.isArray(datos) || datos.length === 0) {
        localStorage.setItem(CLAVE_VERSION_MODELO, String(VERSION_MODELO));
        return null;
    }

    const desde = versionDe(datos[0]);
    if (desde === VERSION_MODELO) {
        localStorage.setItem(CLAVE_VERSION_MODELO, String(VERSION_MODELO));
        return null;
    }

    // Se respalda lo que había ANTES de tocar nada, con la versión de la que venía.
    localStorage.setItem(`${CLAVE_BACKUP}${desde}`, crudo);

    const filasV1 = desde === 1 ? datos.length : 0;
    let visitas = desde === 1 ? migrarV1aV2(datos) : datos;
    if (desde <= 2) visitas = visitas.map(migrarV2aV3);
    if (desde <= 3) visitas = visitas.map(migrarV3aV4);
    if (desde <= 4) visitas = visitas.map(migrarV4aV5);
    visitas = visitas.map(migrarV5aV6);

    guardarVisitas(visitas);
    localStorage.setItem(CLAVE_VERSION_MODELO, String(VERSION_MODELO));

    console.log(`Migradas ${visitas.length} visitas de v${desde} a v${VERSION_MODELO}.`);
    return { desde, visitas: visitas.length, filasV1 };
}

function versionDe(visita) {
    if (!visita || !Array.isArray(visita.sectores)) return 1;   // fila plana
    if (visita.dia === undefined) return 2;                     // árbol con `fecha`
    if (visita.estado === undefined) return 3;                  // v3: el estado se derivaba
    // v5 sella cada actividad. Una visita sin actividades no permite distinguir v4 de v5 por
    // su contenido, pero tampoco hay nada que sellar: se da por migrada.
    const actividades = (visita.sectores || []).flatMap(s => s.actividades || []);
    if (actividades.some(a => !a.guardada)) return 4;
    // v6 sella los sectores. Un borrador no cuenta: sus sectores siguen siendo editables a
    // propósito, así que la falta de sello ahí es el estado correcto, no una versión vieja.
    if (!visita.borrador && (visita.sectores || []).some(s => !s.guardado)) return 5;
    return 6;
}

/**
 * v1 -> v2: agrupa las filas planas del mismo cliente/fecha/educador en una visita.
 *
 * `sincronizado` se respeta en vez de forzarlo: lo que ya subió no se reenvía, y lo que
 * nunca subió (capturado offline) queda pendiente o se perdería, porque sus datos no están
 * en ninguna hoja. Una visita agrupa varias filas, así que solo cuenta como sincronizada
 * si TODAS lo estaban.
 */
function migrarV1aV2(filas) {
    const porVisita = new Map();

    filas.forEach(fila => {
        const clave = [fila.educador, fila.cliente, fila.fecha].join('||');

        if (!porVisita.has(clave)) {
            porVisita.set(clave, {
                id: nuevoId('v'),
                educador: fila.educador || '',
                educador_correo: fila.educador_correo || '',
                cliente: fila.cliente || '',
                fecha: fila.fecha || '',
                sectores: [],
                sincronizado: true,
                migrada: true
            });
        }

        const visita = porVisita.get(clave);
        visita.sincronizado = visita.sincronizado && fila.sincronizado === true;

        const nombreSector = fila.sector || 'Sin sector';
        let sector = visita.sectores.find(s => s.nombre === nombreSector);
        if (!sector) {
            sector = { id: nuevoId('s'), nombre: nombreSector, objetivo: fila.objetivo || '', actividades: [] };
            visita.sectores.push(sector);
        }

        if (fila.actividad) {
            sector.actividades.push({
                id: nuevoId('a'),
                texto: fila.actividad,
                creada: fila.fecha || '',
                // Los datos viejos no conocían el concepto de evidencia. Marcarlas como
                // pendientes llenaría la bandeja de deuda imposible de saldar.
                evidencia: { estado: 'subida', nombre: '', mime: '', url: '' }
            });
        }
    });

    return Array.from(porVisita.values());
}

/**
 * v2 -> v3: parte `fecha` en día + rango y siembra los campos nuevos.
 * No se conoce la duración real de lo ya capturado, así que se asume una hora y se marca
 * `duracion_estimada` para no presentar un dato inventado como si fuera medido.
 */
function migrarV2aV3(visita) {
    const fecha = visita.fecha || '';
    const dia = fecha.slice(0, 10);
    const horaInicio = fecha.slice(11, 16) || '09:00';

    const nueva = {
        ...visita,
        dia,
        hora_inicio: horaInicio,
        hora_fin: sumarHoras(horaInicio, DURACION_POR_DEFECTO_H),
        duracion_estimada: true,
        hospital: visita.hospital || '',
        sectores: (visita.sectores || []).map(sector => ({
            ...sector,
            origen: sector.origen || [],
            solicitado_por: sector.solicitado_por || '',
            actividades: (sector.actividades || []).map(act => ({
                ...act,
                tipo: act.tipo || '',
                materiales: act.materiales || [],
                folio: act.folio || '',
                gerente: act.gerente || ''
            }))
        }))
    };

    // El estado ahora se deriva; conservarlo invitaría a que algo lo leyera por error.
    delete nueva.fecha;
    delete nueva.estado;
    return nueva;
}

/**
 * v3 -> v4: el estado deja de derivarse y pasa a ser un dato.
 *
 * Lo capturado antes de que existiera el check-in no puede inventarse uno: sería afirmar que
 * alguien estuvo en un lugar a una hora, y eso es justo lo que el check-in prueba. Así que
 * las visitas viejas con actividades se dan por finalizadas SIN check-in, y su color queda
 * neutro. Es menos bonito que fabricar el dato, pero es lo único honesto.
 */
function migrarV3aV4(visita) {
    const tieneActividades = (visita.sectores || [])
        .some(s => (s.actividades || []).length > 0);

    const nueva = {
        ...visita,
        estado: visita.cancelada ? 'cancelada' : (tieneActividades ? 'finalizada' : 'programada'),
        reagendas: visita.reagendas || [],
        sectores: (visita.sectores || []).map(sector => ({
            ...sector,
            actividades: (sector.actividades || []).map(act => ({
                ...act,
                area_visitada: act.area_visitada || '',
                contacto: act.contacto || { nombre: '', cargo: '', servicio: '' },
                // `materiales` era una lista de textos; ahora cada uno es un registro con
                // cantidad, unidad y origen. Lo viejo se conserva como nombre.
                materiales: (act.materiales || []).map(m =>
                    typeof m === 'string'
                        ? { id: nuevoId('m'), material: m, cantidad: '', unidad: '', origen: '' }
                        : m
                )
            }))
        }))
    };

    // `folio` y `gerente` vivían en la actividad; ahora el origen es de cada MATERIAL, que es
    // donde de verdad aplica. Si había algo, se arrastra al primer material para no perderlo.
    (nueva.sectores || []).forEach(s => (s.actividades || []).forEach(a => {
        const heredado = [a.folio, a.gerente].filter(Boolean).join(' · ');
        if (heredado && a.materiales.length) {
            a.materiales.forEach(m => { if (!m.origen) m.origen = heredado; });
        }
        delete a.folio;
        delete a.gerente;
        delete a.texto;          // el detalle libre se fue: el tipo + área + contacto lo dicen
    }));

    delete nueva.cancelada;      // ahora vive en `estado`

    delete nueva.duracion_estimada;
    return nueva;
}

/**
 * v4 -> v5: sella las actividades ya capturadas.
 *
 * Todo lo que existía antes de este cambio ya se registró y en su mayoría ya se sincronizó:
 * son hechos, no capturas a medias. Dejarlas como borrador las volvería editables justo
 * cuando la regla nueva dice lo contrario, y además las mostraría con un botón "Guardar" que
 * el educador no tiene por qué volver a presionar.
 *
 * El sello dice `migrada: true` y NO inventa dispositivo: no se sabe desde cuál se capturaron,
 * y rellenarlo con el de hoy sería afirmar algo falso sobre un registro histórico. El momento
 * se toma de `creada` cuando existe; si no, del día de la visita.
 */
function migrarV4aV5(visita) {
    return {
        ...visita,
        sectores: (visita.sectores || []).map(sector => ({
            ...sector,
            solicitado_por: sector.solicitado_por || '',
            actividades: (sector.actividades || []).map(act => {
                if (act.guardada) return act;
                const { borrador, ...resto } = act;
                return {
                    ...resto,
                    guardada: {
                        momento: act.creada || `${visita.dia}T00:00:00.000Z`,
                        usuario: visita.educador || '',
                        usuario_correo: visita.educador_correo || '',
                        dispositivo: '',
                        migrada: true
                    }
                };
            })
        }))
    };
}

/**
 * v5 -> v6: sella los sectores de las visitas que ya existían.
 *
 * Todas ellas se crearon cuando la visita nacía ya registrada, así que sus sectores son
 * definitivos por el mismo argumento que las actividades: ya se usaron, ya se sincronizaron
 * y en muchos casos ya tienen actividades colgando. Dejarlos sin sello los volvería editables
 * justo cuando la regla nueva dice lo contrario.
 *
 * El sello se marca `migrado` y no inventa un momento propio: se usa el de la visita.
 */
function migrarV5aV6(visita) {
    if (visita.borrador) return visita;

    return {
        ...visita,
        sectores: (visita.sectores || []).map(sector => sector.guardado ? sector : ({
            ...sector,
            solicitado_por: sector.solicitado_por || '',
            guardado: {
                momento: visita.dia ? `${visita.dia}T00:00:00.000Z` : '',
                usuario: visita.educador || '',
                migrado: true
            }
        }))
    };
}

/** 'HH:MM' + horas -> 'HH:MM', topado a 23:59 para no saltar de día. */
function sumarHoras(hora, horas) {
    const [hh, mm] = hora.split(':').map(Number);
    const total = Math.min((hh || 0) * 60 + (mm || 0) + horas * 60, 23 * 60 + 59);
    return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}
